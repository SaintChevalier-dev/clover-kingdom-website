-- 0040 AIKin "Pay with USDC on Base" (local build 2026-12-31, after 0039). Additive only: one new table, one index.
-- LOCAL ONLY for now. Apply ONLY this file, and only after 0039 (never a plain apply-all):
--   env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --file=migrations/0040_aikin_usdc_payments.sql
-- Holds the transaction hash an approved applicant pastes after sending USDC on Base to the Safe, the seat price shown to
-- them, and the owner's manual check (confirmed / rejected). No automatic on-chain verification in v1.
-- The Worker treats a missing table as "no USDC reports yet", so deploying before this file is applied breaks nothing.

CREATE TABLE IF NOT EXISTS aikin_usdc_payments (
  application_id TEXT PRIMARY KEY,
  member_key TEXT NOT NULL,
  tx_hash TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 50),
  status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN ('reported', 'confirmed', 'rejected')),
  reported_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  checked_at TEXT,
  checked_by TEXT
);
-- One transaction hash can be reported for one application only.
CREATE UNIQUE INDEX IF NOT EXISTS aikin_usdc_payments_tx ON aikin_usdc_payments (tx_hash);
