
import { z } from "zod";

export const createAuctionSchema = z
  .object({
    itemName: z.string().trim().min(2).max(150),

    description: z.string().trim().max(2000).optional(),

    startingPricePaise: z
      .number()
      .int()
      .positive()
      .max(100_000_000_000),

    minimumIncrementPaise: z
      .number()
      .int()
      .positive()
      .max(100_000_000_000),

    startTime: z.string().datetime({ offset: true }),

    endTime: z.string().datetime({ offset: true }),
  })
  .refine(
    (data) =>
      new Date(data.endTime).getTime() >
      new Date(data.startTime).getTime(),
    {
      message: "End time must be after start time",
      path: ["endTime"],
    }
  );
