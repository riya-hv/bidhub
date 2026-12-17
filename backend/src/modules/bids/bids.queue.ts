
import { AppError } from "../../utils/app-error.js";
import { processBidBatch } from "./bids.processor.js";

import type {
  BidCommand,
  BidOutcome,
} from "./bids.types.js";

interface QueuedBid {
  command: BidCommand;
  resolve: (outcome: BidOutcome) => void;
  reject: (error: unknown) => void;
}

const MAX_BATCH_SIZE = 50;
const BATCH_WAIT_MS = 10;

const queues = new Map<string, QueuedBid[]>();
const processingAuctions = new Set<string>();

// Auctions in this set cannot receive any more queued bids.
const closedAdmissions = new Set<string>();

// Callbacks waiting for an auction queue to become empty.
const drainWaiters = new Map<string, Array<() => void>>();

let globalAdmissionSequence = 0;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function notifyQueueDrained(auctionId: string): void {
  const queue = queues.get(auctionId);

  if (processingAuctions.has(auctionId) || (queue && queue.length > 0)) {
    return;
  }

  const waiters = drainWaiters.get(auctionId);

  if (!waiters) {
    return;
  }

  drainWaiters.delete(auctionId);

  for (const resolve of waiters) {
    resolve();
  }
}

export function stopAuctionAdmissions(auctionId: string): void {
  closedAdmissions.add(auctionId);
}

export async function waitForAuctionQueueToDrain(
  auctionId: string
): Promise<void> {
  const queue = queues.get(auctionId);

  if (!processingAuctions.has(auctionId) && (!queue || queue.length === 0)) {
    return;
  }

  await new Promise<void>((resolve) => {
    const waiters = drainWaiters.get(auctionId) ?? [];
    waiters.push(resolve);
    drainWaiters.set(auctionId, waiters);
  });
}

export function enqueueBid(
  auctionId: string,
  bidderId: string,
  amountPaise: number,
  idempotencyKey: string
): Promise<BidOutcome> {
  if (closedAdmissions.has(auctionId)) {
    return Promise.reject(
      new AppError("Auction is closing and no longer accepting bids", 409)
    );
  }

  const command: BidCommand = {
    auctionId,
    bidderId,
    amountPaise,
    idempotencyKey,
    admittedAt: new Date(),
    admissionSequence: ++globalAdmissionSequence,
  };

  return new Promise((resolve, reject) => {
    const queue = queues.get(auctionId) ?? [];

    queue.push({
      command,
      resolve,
      reject,
    });

    queues.set(auctionId, queue);

    if (!processingAuctions.has(auctionId)) {
      processingAuctions.add(auctionId);
      void processQueue(auctionId);
    }
  });
}

async function processQueue(auctionId: string): Promise<void> {
  try {
    while (true) {
      const queue = queues.get(auctionId);

      if (!queue || queue.length === 0) {
        queues.delete(auctionId);
        break;
      }

      await sleep(BATCH_WAIT_MS);

      const currentQueue = queues.get(auctionId);

      if (!currentQueue || currentQueue.length === 0) {
        continue;
      }

      const batch = currentQueue.splice(0, MAX_BATCH_SIZE);

      try {
        const commands = batch.map((item) => item.command);

        const outcomes = await processBidBatch(auctionId, commands);

        batch.forEach((item, index) => {
          const outcome = outcomes[index];

          if (!outcome) {
            item.reject(
              new Error("Bid processor returned no outcome")
            );
            return;
          }

          item.resolve(outcome);
        });
      } catch (error) {
        batch.forEach((item) => {
          item.reject(error);
        });
      }
    }
  } finally {
    processingAuctions.delete(auctionId);

    const remaining = queues.get(auctionId);

    if (remaining && remaining.length > 0) {
      processingAuctions.add(auctionId);
      void processQueue(auctionId);
    } else {
      notifyQueueDrained(auctionId);
    }
  }
}
