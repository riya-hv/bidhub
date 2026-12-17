
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- 1. USERS
CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(100) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    role VARCHAR(20) NOT NULL DEFAULT 'BIDDER'
        CHECK (role IN ('ADMIN', 'BIDDER')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. AUCTIONS
CREATE TABLE auctions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_name VARCHAR(255) NOT NULL,
    description TEXT,
    starting_price_paise BIGINT NOT NULL CHECK (starting_price_paise > 0),
    current_price_paise BIGINT NOT NULL,
    minimum_increment_paise BIGINT NOT NULL CHECK (minimum_increment_paise > 0),
    current_leader_id UUID REFERENCES users(id),
    winner_id UUID REFERENCES users(id),
    start_time TIMESTAMPTZ NOT NULL,
    end_time TIMESTAMPTZ NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'SCHEDULED'
        CHECK (status IN ('SCHEDULED', 'OPEN', 'CLOSING', 'CLOSED')),
    version BIGINT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (end_time > start_time),
    CHECK (current_price_paise >= starting_price_paise)
);

-- 3. BIDS
CREATE TABLE bids (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL REFERENCES auctions(id),
    bidder_id UUID NOT NULL REFERENCES users(id),
    amount_paise BIGINT NOT NULL,
    accepted_sequence BIGINT NOT NULL,
    accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (auction_id, accepted_sequence)
);

-- 4. IDEMPOTENCY RECORDS
CREATE TABLE idempotency_records (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL REFERENCES auctions(id),
    bidder_id UUID NOT NULL REFERENCES users(id),
    idempotency_key UUID NOT NULL,
    status VARCHAR(20) NOT NULL,
    response_payload JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (auction_id, bidder_id, idempotency_key)
);

-- 5. OUTBOX EVENTS
CREATE TABLE outbox_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    auction_id UUID NOT NULL REFERENCES auctions(id),
    auction_version BIGINT NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    published_at TIMESTAMPTZ,
    UNIQUE (auction_id, auction_version)
);

-- INDEXES
CREATE INDEX idx_bids_auction_sequence
ON bids(auction_id, accepted_sequence DESC);

CREATE INDEX idx_auctions_status_end_time
ON auctions(status, end_time);

CREATE INDEX idx_outbox_unpublished
ON outbox_events(created_at)
WHERE published_at IS NULL;
