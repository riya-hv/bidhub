
import type { Server, Socket } from "socket.io";
import jwt from "jsonwebtoken";

import { env } from "../config/env.js";
import { pool } from "../config/db.js";

interface SocketUser {
  id: string;
  role: "ADMIN" | "BIDDER";
}

interface AuthenticatedSocket extends Socket {
  user?: SocketUser;
}

export function initializeSocket(io: Server) {
  // Authenticate every Socket.IO connection using the existing JWT.
  io.use((socket, next) => {
    const token = socket.handshake.auth?.token;

    if (typeof token !== "string") {
      return next(new Error("Authentication required"));
    }

    try {
      const decoded = jwt.verify(token, env.JWT_SECRET);

      if (
        typeof decoded === "string" ||
        typeof decoded.sub !== "string" ||
        (decoded.role !== "ADMIN" && decoded.role !== "BIDDER")
      ) {
        return next(new Error("Invalid authentication token"));
      }

      (socket as AuthenticatedSocket).user = {
        id: decoded.sub,
        role: decoded.role,
      };

      next();
    } catch {
      next(new Error("Invalid or expired token"));
    }
  });

  io.on("connection", (socket) => {
    const authenticatedSocket = socket as AuthenticatedSocket;

    console.log(
      `Socket connected: ${authenticatedSocket.user?.id}`
    );

    // A client can join an auction to receive its live updates.
    socket.on("auction:join", async (auctionId: unknown) => {
      try {
        if (
          typeof auctionId !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
            auctionId
          )
        ) {
          socket.emit("auction:error", {
            message: "Invalid auction ID",
          });
          return;
        }

        const result = await pool.query(
          "SELECT id FROM auctions WHERE id = $1",
          [auctionId]
        );

        if (result.rowCount === 0) {
          socket.emit("auction:error", {
            message: "Auction not found",
          });
          return;
        }

        await socket.join(`auction:${auctionId}`);

        socket.emit("auction:joined", {
          auctionId,
          message: "Successfully joined auction",
        });
      } catch (error) {
        console.error("Auction room join failed:", error);

        socket.emit("auction:error", {
          message: "Could not join auction",
        });
      }
    });

    socket.on("disconnect", () => {
      console.log(
        `Socket disconnected: ${authenticatedSocket.user?.id}`
      );
    });
  });
}
