
import express from "express";
import cors from "cors";
import { pool } from "./config/db.js";

import authRoutes from "./modules/auth/auth.routes.js";
import { errorMiddleware } from "./middleware/error.middleware.js";
import auctionsRoutes from "./modules/auctions/auctions.routes.js";

const app = express();

app.use(cors());
app.use(express.json());
app.use("/api/auctions", auctionsRoutes);
// Health check
app.get("/health", async (_req, res, next) => {
  try {
    const result = await pool.query("SELECT NOW()");

    res.json({
      status: "OK",
      database: "Connected",
      time: result.rows[0].now,
    });
  } catch (error) {
    next(error);
  }
});

// Authentication APIs
app.use("/api/auth", authRoutes);

// Must be registered after all routes
app.use(errorMiddleware);

export default app;
