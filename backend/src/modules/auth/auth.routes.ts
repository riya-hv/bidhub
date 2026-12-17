import { Router } from "express";

import { authController } from "./auth.controller.js";
import { registerSchema, loginSchema } from "./auth.schemas.js";
import { validateBody } from "../../middleware/validate.middleware.js";
import { asyncHandler } from "../../utils/async-handler.js";
import { authenticate } from "../../middleware/auth.middleware.js";    
const router = Router();

router.post(
  "/register",
  validateBody(registerSchema),
  asyncHandler(authController.register)
);

router.post(
  "/login",
  validateBody(loginSchema),
  asyncHandler(authController.login)
);
router.get(
  "/me",
  authenticate,
  asyncHandler(authController.me)
);
export default router;