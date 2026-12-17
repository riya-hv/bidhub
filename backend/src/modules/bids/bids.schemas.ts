
import { z } from "zod";

export const submitBidSchema = z.object({
  amountPaise: z
    .number()
    .int()
    .positive()
    .refine(Number.isSafeInteger, {
      message: "Bid amount must be a safe integer",
    }),
});

export const idempotencyKeySchema = z.string().uuid();

export const auctionIdSchema = z.string().uuid();
