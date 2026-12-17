
import type { Server } from "socket.io";
import { pool } from "../config/db.js";

interface OutboxEvent {
  id: string;
  auction_id: string;
  auction_version: number;
  event_type: string;
  payload: Record<string, unknown>;
}

const POLL_INTERVAL_MS = 500;
const BATCH_SIZE = 100;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function startOutboxWorker(io: Server) {
  console.log("Outbox worker started");

  while (true) {
    const client = await pool.connect();

    try {
      await client.query("BEGIN");

      // Claim unpublished events.
      // SKIP LOCKED prevents another worker from claiming
      // rows already locked by this transaction.
      const result = await client.query<OutboxEvent>(
        `SELECT
           id,
           auction_id,
           auction_version,
           event_type,
           payload
         FROM outbox_events
         WHERE published_at IS NULL
         ORDER BY created_at, id
         LIMIT $1
         FOR UPDATE SKIP LOCKED`,
        [BATCH_SIZE]
      );

      for (const event of result.rows) {
        // Publish to everyone currently connected to this auction.
        io.to(`auction:${event.auction_id}`).emit(
          event.event_type,
          {
            eventId: event.id,
            auctionId: event.auction_id,
            auctionVersion: Number(event.auction_version),
            ...event.payload,
          }
        );

        // Mark as published only after emitting.
        await client.query(
          `UPDATE outbox_events
           SET published_at = NOW()
           WHERE id = $1`,
          [event.id]
        );
      }

      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      console.error("Outbox worker error:", error);
    } finally {
      client.release();
    }

    await sleep(POLL_INTERVAL_MS);
  }
}
