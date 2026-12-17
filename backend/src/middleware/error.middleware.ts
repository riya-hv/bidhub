//We want all errors to follow one consistent response format.
import type {
  Request,
  Response,
  NextFunction,
} from "express";

import { AppError } from "../utils/app-error.js";
//inplace of all the try catch blocks in the controllers, 
// we can use this middleware to handle errors and send a consistent response format to the client.
export function errorMiddleware(
  error: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
) {
  if (error instanceof AppError) {
    return res.status(error.statusCode).json({
      success: false,
      message: error.message,
    });
  }

  console.error("Unexpected application error:", error);

  return res.status(500).json({
    success: false,
    message: "Internal server error",
  });
}
