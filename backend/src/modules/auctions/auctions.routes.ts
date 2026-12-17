
import { Router } from "express";

import { auctionsController } from "./auctions.controller.js";
import { createAuctionSchema } from "./auctions.schemas.js";

import { authenticate, requireRole } from "../../middleware/auth.middleware.js";
import { validateBody } from "../../middleware/validate.middleware.js";
import { asyncHandler } from "../../utils/async-handler.js";
import bidsRoutes from "../bids/bids.routes.js";
const router = Router();

// Admin-only: create auction
router.post(
  "/",
  authenticate,
  requireRole("ADMIN"),
  validateBody(createAuctionSchema),
  asyncHandler(auctionsController.create)
);

// Admin and bidders: view all auctions
router.get(
  "/",
  authenticate,
  asyncHandler(auctionsController.getAll)
);
router.use("/:id/bids", bidsRoutes);
// Admin and bidders: view one auction
router.get(
  "/:id",
  authenticate,
  asyncHandler(auctionsController.getById)
);


export default router;
