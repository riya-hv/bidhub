
import type { Response } from "express";

import { authService } from "./auth.service.js";
import type { AuthenticatedRequest } from "../../middleware/auth.middleware.js";

import type {
  LoginInput,
  RegisterInput,
} from "./auth.types.js";

export const authController = {
  async register(req: AuthenticatedRequest, res: Response) {
    const result = await authService.register(
      req.body as RegisterInput
    );

    return res.status(201).json({
      success: true,
      message: "Registration successful",
      data: result,
    });
  },

  async login(req: AuthenticatedRequest, res: Response) {
    const result = await authService.login(
      req.body as LoginInput
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: result,
    });
  },

  async me(req: AuthenticatedRequest, res: Response) {
    return res.status(200).json({
      success: true,
      data: {
        user: req.user,
      },
    });
  },
};
