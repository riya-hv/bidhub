
import { pool } from "../../config/db.js";

export interface AcceptedBidHistoryItem {
  id: string;
  auctionId: string;
  bidderId: string;
  bidderName: string;
  amountPaise: number;
  acceptedSequence: number;
  acceptedAt: Date;
}

export const bidsRepository = {
  async getAcceptedHistory(
    auctionId: string
  ): Promise<AcceptedBidHistoryItem[] | null> {
    // First check that the auction exists.
    const auctionResult = await pool.query(
      `SELECT id FROM auctions WHERE id = $1`,
      [auctionId]
    );

    if (auctionResult.rows.length === 0) {
      return null;
    }

    // Fetch accepted bids with bidder names.
    const result = await pool.query(
      `SELECT
         b.id,
         b.auction_id,
         b.bidder_id,
         u.name AS bidder_name,
         b.amount_paise,
         b.accepted_sequence,
         b.accepted_at
       FROM bids b
       INNER JOIN users u ON u.id = b.bidder_id
       WHERE b.auction_id = $1
       ORDER BY b.accepted_sequence DESC`,
      [auctionId]
    );

    return result.rows.map((row) => ({
      id: row.id as string,
      auctionId: row.auction_id as string,
      bidderId: row.bidder_id as string,
      bidderName: row.bidder_name as string,
      amountPaise: Number(row.amount_paise),
      acceptedSequence: Number(row.accepted_sequence),
      acceptedAt: new Date(row.accepted_at),
    }));
  },
};
