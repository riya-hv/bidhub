
import type { Response } from "express";

import type { AuthenticatedRequest } from "../../middleware/auth.middleware.js";

import { bidsService } from "./bids.service.js";
import {
  auctionIdSchema,
  idempotencyKeySchema,
} from "./bids.schemas.js";

import type { SubmitBidInput } from "./bids.types.js";
import { AppError } from "../../utils/app-error.js";

export const bidsController = {
  async submit(req: AuthenticatedRequest, res: Response) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const auctionIdResult = auctionIdSchema.safeParse(
      req.params.id
    );

    if (!auctionIdResult.success) {
      throw new AppError("Invalid auction ID", 400);
    }

    const keyResult = idempotencyKeySchema.safeParse(
      req.get("Idempotency-Key")
    );

    if (!keyResult.success) {
      throw new AppError(
        "A valid Idempotency-Key UUID header is required",
        400
      );
    }

    const input = req.body as SubmitBidInput;

    const outcome = await bidsService.submitBid(
      auctionIdResult.data,
      req.user.id,
      input.amountPaise,
      keyResult.data
    );

    return res.status(outcome.accepted ? 200 : 409).json({
      success: outcome.accepted,
      data: outcome,
    });
  },

  async getHistory(req: AuthenticatedRequest, res: Response) {
    if (!req.user) {
      throw new AppError("Authentication required", 401);
    }

    const auctionIdResult = auctionIdSchema.safeParse(
      req.params.id
    );

    if (!auctionIdResult.success) {
      throw new AppError("Invalid auction ID", 400);
    }

    const bids = await bidsService.getAcceptedHistory(
      auctionIdResult.data
    );

    return res.status(200).json({
      success: true,
      data: {
        bids,
        total: bids.length,
      },
    });
  },
};
