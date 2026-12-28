-- "Sage buys it for you" guided-checkout assists (2026-12-13). Used only when BUY_FOR_YOU=on. No address, card, order number or IP is
-- stored: the item, the price the person saw, a salted hash for daily limits, and the fee state (not_live until a fee checkout exists).
CREATE TABLE IF NOT EXISTS buy_assists (
  id TEXT PRIMARY KEY,
  item_name TEXT NOT NULL,
  item_url TEXT NOT NULL,
  domain TEXT NOT NULL,
  price_seen REAL,
  tier TEXT NOT NULL DEFAULT 'guest',
  who_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started','placed','couldnt')),
  fee_usd REAL NOT NULL,
  fee_state TEXT NOT NULL DEFAULT 'not_live',
  created_at TEXT NOT NULL,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_buy_assists_who ON buy_assists(who_hash, created_at);
