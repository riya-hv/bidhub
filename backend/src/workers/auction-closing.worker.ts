
import { pool } from "../config/db.js";

import {
  stopAuctionAdmissions,
  waitForAuctionQueueToDrain,
} from "../modules/bids/bids.queue.js";

const POLL_INTERVAL_MS = 1000;
const BATCH_SIZE = 25;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Find expired auctions and atomically move them into CLOSING.
 * Also picks up CLOSING auctions left behind by a previous process crash.
 */
async function claimExpiredAuctions(): Promise<string[]> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<{ id: string }>(
      `SELECT id
       FROM auctions
       WHERE (
         status IN ('OPEN', 'SCHEDULED')
         AND end_time <= NOW()
       )
       OR status = 'CLOSING'
       ORDER BY end_time ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED`,
      [BATCH_SIZE]
    );

    const auctionIds = result.rows.map((row) => row.id);

    for (const auctionId of auctionIds) {
      await client.query(
        `UPDATE auctions
         SET status = 'CLOSING'
         WHERE id = $1
           AND status IN ('OPEN', 'SCHEDULED')`,
        [auctionId]
      );
    }

    await client.query("COMMIT");

    return auctionIds;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Finalize one auction after its in-memory bid queue has drained.
 */
async function finalizeAuction(auctionId: string): Promise<void> {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const result = await client.query<{
      id: string;
      current_price_paise: string | number;
      current_leader_id: string | null;
      winner_id: string | null;
      version: string | number;
      status: string;
    }>(
      `SELECT
         id,
         current_price_paise,
         current_leader_id,
         winner_id,
         version,
         status
       FROM auctions
       WHERE id = $1
       FOR UPDATE`,
      [auctionId]
    );

    const auction = result.rows[0];

    if (!auction || auction.status === "CLOSED") {
      await client.query("COMMIT");
      return;
    }

    if (auction.status !== "CLOSING") {
      await client.query("COMMIT");
      return;
    }

    const finalVersion = Number(auction.version) + 1;
    const winnerId = auction.current_leader_id;

    await client.query(
      `UPDATE auctions
       SET status = 'CLOSED',
           winner_id = $1,
           version = $2
       WHERE id = $3`,
      [winnerId, finalVersion, auctionId]
    );

    // Publish the final result through the transactional outbox.
    await client.query(
      `INSERT INTO outbox_events (
         auction_id,
         auction_version,
         event_type,
         payload
       )
       VALUES ($1, $2, $3, $4)`,
      [
        auctionId,
        finalVersion,
        "AUCTION_ENDED",
        JSON.stringify({
          auctionId,
          winnerId,
          finalPricePaise: Number(auction.current_price_paise),
          auctionVersion: finalVersion,
        }),
      ]
    );

    await client.query("COMMIT");

    console.log(
      `Auction ${auctionId} closed. Winner: ${winnerId ?? "No winner"}`
    );
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Main scheduler loop.
 */
export async function startAuctionClosingWorker(): Promise<void> {
  console.log("Auction closing worker started");

  while (true) {
    try {
      const auctionIds = await claimExpiredAuctions();

      for (const auctionId of auctionIds) {
        console.log(`Closing auction: ${auctionId}`);

        // Prevent additional bids from entering this process's queue.
        stopAuctionAdmissions(auctionId);

        // Allow previously admitted bids to finish processing.
        await waitForAuctionQueueToDrain(auctionId);

        // Determine winner and persist the final result.
        await finalizeAuction(auctionId);
      }
    } catch (error) {
      console.error("Auction closing worker error:", error);
    }

    await sleep(POLL_INTERVAL_MS);
  }
}
