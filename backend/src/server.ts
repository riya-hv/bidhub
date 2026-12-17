import { createServer } from "node:http";
import { Server } from "socket.io";

import app from "./app.js";
import { env } from "./config/env.js";
import { initializeSocket } from "./sockets/socket.js";
import { startOutboxWorker } from "./workers/outbox.worker.js";
import { startAuctionClosingWorker } from "./workers/auction-closing.worker.js";
const httpServer = createServer(app);

const io = new Server(httpServer, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"],
  },
});

initializeSocket(io);

console.log("Starting outbox worker...");

startOutboxWorker(io).catch((error) => {
  console.error("Outbox worker crashed:", error);
});

startAuctionClosingWorker().catch((error) => {
  console.error("Auction closing worker crashed:", error);
});

httpServer.listen(env.PORT, () => {
  console.log(`BidHub server running on port ${env.PORT}`);
});
