
export interface SubmitBidInput {
  auctionId: string;
  bidderId: string;
  amountPaise: number;
  idempotencyKey: string;
}

export interface BidCommand extends SubmitBidInput {
  admittedAt: Date;
  admissionSequence: number;
}

export interface BidOutcome {
  accepted: boolean;
  message: string;
  bid?: {
    id: string;
    auctionId: string;
    bidderId: string;
    amountPaise: number;
    acceptedSequence: number;
    acceptedAt: Date;
  };
  auction?: {
    currentPricePaise: number;
    currentLeaderId: string | null;
    version: number;
  };
  minimumRequiredPaise?: number;
  currentPricePaise?: number;
}

export interface OutboxEvent {
  id: string;
  auction_id: string;
  auction_version: number;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: Date;
}
