
import type { PoolClient } from "pg";

import { pool } from "../../config/db.js";
import { AppError } from "../../utils/app-error.js";

import type {
  BidCommand,
  BidOutcome,
} from "./bids.types.js";

interface AuctionState {
  id: string;
  current_price_paise: string | number;
  minimum_increment_paise: string | number;
  current_leader_id: string | null;
  start_time: Date;
  end_time: Date;
  status: "SCHEDULED" | "OPEN" | "CLOSING" | "CLOSED";
  version: string | number;
}

async function saveIdempotencyResult(
  client: PoolClient,
  command: BidCommand,
  outcome: BidOutcome
) {
  await client.query(
    `INSERT INTO idempotency_records (
       auction_id,
       bidder_id,
       idempotency_key,
       status,
       response_payload
     )
     VALUES ($1, $2, $3, $4, $5)`,
    [
      command.auctionId,
      command.bidderId,
      command.idempotencyKey,
      outcome.accepted ? "ACCEPTED" : "REJECTED",
      JSON.stringify(outcome),
    ]
  );
}

async function processOneBid(
  client: PoolClient,
  command: BidCommand,
  auction: AuctionState
): Promise<BidOutcome> {

  // 1. Check whether this logical request was processed before.
  const existing = await client.query(
    `SELECT response_payload
     FROM idempotency_records
     WHERE auction_id = $1
       AND bidder_id = $2
       AND idempotency_key = $3`,
    [
      command.auctionId,
      command.bidderId,
      command.idempotencyKey,
    ]
  );

  if (existing.rows.length > 0) {
    return existing.rows[0].response_payload as BidOutcome;
  }

  const currentPrice = Number(auction.current_price_paise);
  const increment = Number(auction.minimum_increment_paise);
  let version = Number(auction.version);

  const startTime = new Date(auction.start_time).getTime();
  const endTime = new Date(auction.end_time).getTime();
  const admittedTime = command.admittedAt.getTime();

  // 2. Check auction start and end time.
  let rejectionMessage: string | null = null;

  if (admittedTime < startTime) {
    rejectionMessage = "Auction has not started";
  } else if (admittedTime > endTime) {
    rejectionMessage = "Auction has ended";
  } else if (
    auction.status !== "OPEN" &&
    auction.status !== "SCHEDULED" &&
    auction.status !== "CLOSING"
  ) {
    rejectionMessage = "Auction is not accepting bids";
  }

  // A scheduled auction becomes open when its first eligible
  // bid reaches the processor after the scheduled start time.
  if (!rejectionMessage && auction.status === "SCHEDULED") {
    await client.query(
      `UPDATE auctions
       SET status = 'OPEN'
       WHERE id = $1`,
      [auction.id]
    );

    auction.status = "OPEN";
  }

  // 3. Check minimum bid amount.
  const minimumRequired = currentPrice + increment;

  if (
    !rejectionMessage &&
    command.amountPaise < minimumRequired
  ) {
    rejectionMessage =
      `Bid must be at least ${minimumRequired} paise`;
  }

  // 4. Save rejected result too, so retries get the same answer.
  if (rejectionMessage) {
    const outcome: BidOutcome = {
      accepted: false,
      message: rejectionMessage,
      minimumRequiredPaise: minimumRequired,
      currentPricePaise: currentPrice,
    };

    await saveIdempotencyResult(client, command, outcome);

    return outcome;
  }

  // 5. Accept the bid and advance the auction version.
  version += 1;

  const updateResult = await client.query(
    `UPDATE auctions
     SET current_price_paise = $1,
         current_leader_id = $2,
         version = $3
     WHERE id = $4
     RETURNING version`,
    [
      command.amountPaise,
      command.bidderId,
      version,
      auction.id,
    ]
  );

  const acceptedSequence = Number(updateResult.rows[0].version);

  // Keep the in-memory state current for the next bid in this batch.
  auction.current_price_paise = command.amountPaise;
  auction.current_leader_id = command.bidderId;
  auction.version = acceptedSequence;

  // 6. Save permanent bid history.
  const bidResult = await client.query(
    `INSERT INTO bids (
       auction_id,
       bidder_id,
       amount_paise,
       accepted_sequence
     )
     VALUES ($1, $2, $3, $4)
     RETURNING id, accepted_at`,
    [
      command.auctionId,
      command.bidderId,
      command.amountPaise,
      acceptedSequence,
    ]
  );

  const bid = bidResult.rows[0];

  // 7. Construct the result.
  const outcome: BidOutcome = {
    accepted: true,
    message: "Bid accepted",
    bid: {
      id: bid.id,
      auctionId: command.auctionId,
      bidderId: command.bidderId,
      amountPaise: command.amountPaise,
      acceptedSequence,
      acceptedAt: bid.accepted_at,
    },
    auction: {
      currentPricePaise: command.amountPaise,
      currentLeaderId: command.bidderId,
      version: acceptedSequence,
    },
  };

  // 8. Save idempotency result.
  await saveIdempotencyResult(client, command, outcome);

  // 9. Save notification event in the same transaction.
  await client.query(
    `INSERT INTO outbox_events (
       auction_id,
       auction_version,
       event_type,
       payload
     )
     VALUES ($1, $2, $3, $4)`,
    [
      command.auctionId,
      acceptedSequence,
      "BID_ACCEPTED",
      JSON.stringify({
        auctionId: command.auctionId,
        bidId: bid.id,
        bidderId: command.bidderId,
        amountPaise: command.amountPaise,
        currentPricePaise: command.amountPaise,
        acceptedSequence,
      }),
    ]
  );

  return outcome;
}

export async function processBidBatch(
  auctionId: string,
  commands: BidCommand[]
): Promise<BidOutcome[]> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    // Lock the auction so another transaction cannot modify
    // its state while this batch is being processed.
    const auctionResult = await client.query(
      `SELECT
         id,
         current_price_paise,
         minimum_increment_paise,
         current_leader_id,
         start_time,
         end_time,
         status,
         version
       FROM auctions
       WHERE id = $1
       FOR UPDATE`,
      [auctionId]
    );

    if (auctionResult.rows.length === 0) {
      throw new AppError("Auction not found", 404);
    }

    const auction = auctionResult.rows[0] as AuctionState;;
if (!auction) {
  throw new AppError("Auction not found", 404);
}

    // Evaluate each command in its original queue order.
    const outcomes: BidOutcome[] = [];

    for (const command of commands) {
      const outcome = await processOneBid(
        client,
        command,
        auction
      );

      outcomes.push(outcome);
    }

    // All bids in this batch are now committed atomically.
    await client.query("COMMIT");

    return outcomes;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}
