//The service contains the business rules. It does not write SQL itself.
import { auctionsRepository } from "./auctions.repository.js";
import { AppError } from "../../utils/app-error.js";

import type { CreateAuctionInput } from "./auctions.types.js";

export const auctionsService = {
  async createAuction(input: CreateAuctionInput) {
    const startTime = new Date(input.startTime);
    const endTime = new Date(input.endTime);

    if (endTime.getTime() <= Date.now()) {
      throw new AppError(
        "Auction end time must be in the future",
        400
      );
    }

    if (endTime.getTime() <= startTime.getTime()) {
      throw new AppError(
        "Auction end time must be after start time",
        400
      );
    }

    return auctionsRepository.create(input);
  },

  async getAllAuctions() {
    return auctionsRepository.findAll();
  },

  async getAuctionById(id: string) {
    const auction = await auctionsRepository.findById(id);

    if (!auction) {
      throw new AppError("Auction not found", 404);
    }

    return auction;
  },
};
