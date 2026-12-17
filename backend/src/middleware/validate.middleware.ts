
import type { RequestHandler } from "express";
import type { z } from "zod";
import { AppError } from "../utils/app-error.js";

export function validateBody(schema: z.ZodType): RequestHandler {
  return (req, _res, next) => {
    const result = schema.safeParse(req.body);

    if (!result.success) {
      const message = result.error.issues
        .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
        .join(", ");

      return next(new AppError(message, 400));
    }

    req.body = result.data;
    next();
  };
}
//validation is reusable. 
// We'll use the same middleware for auction creation and bid submission later.