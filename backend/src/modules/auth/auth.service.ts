//actual authentication logic is implemented here. 
// This file is responsible for implementing the business logic of authentication, s
// such as hashing passwords, generating JWT tokens, and validating user credentials.
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";

import { authRepository } from "./auth.repository.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/app-error.js";

import type {
  LoginInput,
  RegisterInput,
  PublicUser,
} from "./auth.types.js";

const SALT_ROUNDS = 12;

function toPublicUser(user: {
  id: string;
  name: string;
  email: string;
  role: "ADMIN" | "BIDDER";
}): PublicUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
  };
}

export const authService = {
  async register(input: RegisterInput) {
    const name = input.name.trim();
    const email = input.email.trim().toLowerCase();

    const existingUser = await authRepository.findByEmail(email);

    if (existingUser) {
      throw new AppError("Email is already registered", 409);
    }

    const passwordHash = await bcrypt.hash(
      input.password,
      SALT_ROUNDS
    );

    try {
      const user = await authRepository.createUser(
        name,
        email,
        passwordHash
      );

      return {
        user: toPublicUser(user),
      };
    } catch (error) {
      // Handle concurrent registrations using the same email.
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new AppError("Email is already registered", 409);
      }

      throw error;
    }
  },

  async login(input: LoginInput) {
    const email = input.email.trim().toLowerCase();

    const user = await authRepository.findByEmail(email);

    if (!user) {
      throw new AppError("Invalid email or password", 401);
    }

    const passwordMatches = await bcrypt.compare(
      input.password,
      user.password_hash
    );

    if (!passwordMatches) {
      throw new AppError("Invalid email or password", 401);
    }

    const token = jwt.sign(
      { role: user.role },
      env.JWT_SECRET,
      {
        subject: user.id,
        expiresIn: "1h",
      }
    );

    return {
      token,
      user: toPublicUser(user),
    };
  },
};
