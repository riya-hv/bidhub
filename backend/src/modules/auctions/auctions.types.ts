
export type AuctionStatus =
  | "SCHEDULED"
  | "OPEN"
  | "CLOSING"
  | "CLOSED";

export interface Auction {
  id: string;
  item_name: string;
  description: string | null;
  starting_price_paise: number;
  current_price_paise: number;
  minimum_increment_paise: number;
  current_leader_id: string | null;
  winner_id: string | null;
  start_time: Date;
  end_time: Date;
  status: AuctionStatus;
  version: number;
  created_at: Date;
}

export interface CreateAuctionInput {
  itemName: string;
  description?: string;
  startingPricePaise: number;
  minimumIncrementPaise: number;
  startTime: string;
  endTime: string;
}
