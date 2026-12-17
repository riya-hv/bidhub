
import { io } from "socket.io-client";

const token = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiQklEREVSIiwiaWF0IjoxNzk3MzkwNjEzLCJleHAiOjE3OTczOTQyMTMsInN1YiI6ImI3ODNkODM4LTViYjUtNGM1Zi1hOGY0LWFhZDFhODFkZDhkOSJ9.3bHKjUfhjxFugOeUN9aTJbZOgVKURhvrsqSGT_PLlhE";
const auctionId = "086c1c13-cfa4-4bf4-997f-7d041df13e46";

const socket = io("http://localhost:3001", {
  auth: { token },
});

socket.on("connect", () => {
  console.log("Connected:", socket.id);
  socket.emit("auction:join", auctionId);
});

socket.on("auction:joined", (data) => {
  console.log("Joined auction room:", data);
  console.log("Waiting for live bid events...");
});

socket.on("BID_ACCEPTED", (data) => {
  console.log("\nLIVE BID EVENT RECEIVED!");
  console.log(data);
});

socket.on("auction:error", (error) => {
  console.log("Auction error:", error);
});

socket.on("connect_error", (error) => {
  console.log("Connection error:", error.message);
});
