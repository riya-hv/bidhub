
import { enqueueBid } from "./bids.queue.js";
import { bidsRepository } from "./bids.repository.js";

import type { BidOutcome } from "./bids.types.js";
import { AppError } from "../../utils/app-error.js";

export const bidsService = {
  async submitBid(
    auctionId: string,
    bidderId: string,
    amountPaise: number,
    idempotencyKey: string
  ): Promise<BidOutcome> {
    return enqueueBid(
      auctionId,
      bidderId,
      amountPaise,
      idempotencyKey
    );
  },

  async getAcceptedHistory(auctionId: string) {
    const history =
      await bidsRepository.getAcceptedHistory(auctionId);

    if (history === null) {
      throw new AppError("Auction not found", 404);
    }

    return history;
  },
};
