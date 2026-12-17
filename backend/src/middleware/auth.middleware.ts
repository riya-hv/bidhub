
import type { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import { AppError } from "../utils/app-error.js";

export interface AuthenticatedRequest extends Request {
  user?: {
    id: string;
    role: "ADMIN" | "BIDDER";
  };
}

export function authenticate( // match the user's token with the user id and role in the request object 
  req: AuthenticatedRequest,
  _res: Response,
  next: NextFunction
) {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return next(new AppError("Authentication required", 401));
  }

  const token = authHeader.slice(7);

  try {
    const decoded = jwt.verify(token, env.JWT_SECRET);

    if (
  typeof decoded === "string" ||
  typeof decoded.sub !== "string" ||
  decoded.sub.length === 0 ||
  (decoded.role !== "ADMIN" && decoded.role !== "BIDDER")
) {
  return next(new AppError("Invalid authentication token", 401));
}

    req.user = {
      id: decoded.sub,
      role: decoded.role,
    };

    return next();
  } catch {
    return next(new AppError("Invalid or expired token", 401));
  }
}

export function requireRole(role: "ADMIN" | "BIDDER") { //verify that correct person is accessing the route based on their role
  return (
    req: AuthenticatedRequest,
    _res: Response,
    next: NextFunction
  ) => {
    if (!req.user) {
      return next(new AppError("Authentication required", 401));
    }

    if (req.user.role !== role) { // if role is not the required role, return 403
      return next(new AppError("Access forbidden", 403));
    }

    return next();
  };
}
