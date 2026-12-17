
import { Router } from "express";

import {
  authenticate,
  requireRole,
} from "../../middleware/auth.middleware.js";

import { validateBody } from "../../middleware/validate.middleware.js";
import { asyncHandler } from "../../utils/async-handler.js";

import { bidsController } from "./bids.controller.js";
import { submitBidSchema } from "./bids.schemas.js";

const router = Router({ mergeParams: true });

// View accepted bid history (ADMIN and BIDDER).
router.get(
  "/",
  authenticate,
  asyncHandler(bidsController.getHistory)
);

// Submit a bid (BIDDER only).
router.post(
  "/",
  authenticate,
  requireRole("BIDDER"),
  validateBody(submitBidSchema),
  asyncHandler(bidsController.submit)
);

export default router;
