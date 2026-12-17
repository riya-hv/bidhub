
import { pool } from "../../config/db.js";
import type {
  Auction,
  CreateAuctionInput,
} from "./auctions.types.js";

export const auctionsRepository = {
  async create(input: CreateAuctionInput): Promise<Auction> {
    const result = await pool.query(
      `INSERT INTO auctions (
         item_name,
         description,
         starting_price_paise,
         current_price_paise,
         minimum_increment_paise,
         start_time,
         end_time,
         status
       )
       VALUES (
         $1, $2, $3, $3, $4, $5, $6,
         CASE
           WHEN $5::timestamptz > NOW() THEN 'SCHEDULED'
           ELSE 'OPEN'
         END
       )
       RETURNING *`,
      [
        input.itemName,
        input.description ?? null,
        input.startingPricePaise,
        input.minimumIncrementPaise,
        input.startTime,
        input.endTime,
      ]
    );

    return this.mapAuction(result.rows[0]);
  },

  async findAll(): Promise<Auction[]> {
    const result = await pool.query(
      `SELECT *
       FROM auctions
       ORDER BY start_time ASC, created_at DESC`
    );

    return result.rows.map((row) => this.mapAuction(row));
  },

  async findById(id: string): Promise<Auction | null> {
    const result = await pool.query(
      `SELECT *
       FROM auctions
       WHERE id = $1`,
      [id]
    );

    if (result.rows.length === 0) {
      return null;
    }

    return this.mapAuction(result.rows[0]);
  },

  mapAuction(row: any): Auction {
    return {
      ...row,
      starting_price_paise: Number(row.starting_price_paise),
      current_price_paise: Number(row.current_price_paise),
      minimum_increment_paise: Number(row.minimum_increment_paise),
      version: Number(row.version),
    };
  },
};
