-- Solana USDC checkout (Kingdom payment rail). Add only, never delete.
-- Apply on a preview or local D1 first. Do not apply to production until the owner says to go live.
-- Keyed by member ID only, never email. No private keys or seeds are stored anywhere.

CREATE TABLE IF NOT EXISTS solana_checkouts (
  reference TEXT PRIMARY KEY,            -- fresh random one-time Solana Pay reference public key (base58)
  member_id TEXT NOT NULL,               -- members.discord_id of the signed-in login that started it
  amount TEXT NOT NULL,                  -- price in USDC as shown, e.g. "33"
  amount_units TEXT NOT NULL,            -- price in USDC base units (6 decimals), e.g. "33000000"
  mint TEXT NOT NULL,                    -- USDC mint the payment must use
  recipient TEXT NOT NULL,               -- recipient wallet (owner) the payment must reach
  cluster TEXT NOT NULL,                 -- devnet | mainnet-beta
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed')),
  signature TEXT UNIQUE,                 -- the paying transaction signature, once confirmed
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  confirmed_at TEXT
);
CREATE INDEX IF NOT EXISTS solana_checkouts_member ON solana_checkouts(member_id, created_at);

-- Minimal sales log for filing sales tax on the Kingdom's own rail: one row per confirmed sale.
CREATE TABLE IF NOT EXISTS solana_sales_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sold_at TEXT NOT NULL,
  amount_usdc TEXT NOT NULL,
  member_id TEXT NOT NULL,
  reference TEXT NOT NULL UNIQUE,
  signature TEXT NOT NULL UNIQUE,
  cluster TEXT NOT NULL
);

CREATE TRIGGER IF NOT EXISTS solana_sales_log_no_delete BEFORE DELETE ON solana_sales_log
BEGIN
  SELECT RAISE(ABORT, 'solana sales log rows are never deleted');
END;
CREATE TRIGGER IF NOT EXISTS solana_checkouts_no_delete BEFORE DELETE ON solana_checkouts
BEGIN
  SELECT RAISE(ABORT, 'solana checkout rows are never deleted');
END;
