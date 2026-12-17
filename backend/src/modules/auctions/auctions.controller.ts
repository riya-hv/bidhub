
import type { Request, Response } from "express";

import { auctionsService } from "./auctions.service.js";
import { AppError } from "../../utils/app-error.js";

import type { AuthenticatedRequest } from "../../middleware/auth.middleware.js";
import type { CreateAuctionInput } from "./auctions.types.js";

export const auctionsController = {
  async create(req: AuthenticatedRequest, res: Response) {
    const auction = await auctionsService.createAuction(
      req.body as CreateAuctionInput
    );

    return res.status(201).json({
      success: true,
      message: "Auction created successfully",
      data: { auction },
    });
  },

  async getAll(_req: Request, res: Response) {
    const auctions = await auctionsService.getAllAuctions();

    return res.status(200).json({
      success: true,
      data: { auctions },
    });
  },

  
  async getById(req: Request, res: Response) {
  const id = req.params.id;

if (typeof id !== "string" || id.length === 0) {
  throw new AppError("Invalid auction ID", 400);
}


  const auction = await auctionsService.getAuctionById(id);

  return res.status(200).json({
    success: true,
    data: { auction },
  });
},
};
