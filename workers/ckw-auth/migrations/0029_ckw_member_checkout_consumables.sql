-- 0029: members-only in-Webverse checkout and consumable tracker (2026-12-25, Track 4).
-- A schema update: it adds two new tables that lay the foundation for the member checkout ledger and the consumable
-- reorder cycle. It moves no data and touches no existing table. Additive and re-runnable.
--
-- Members only (Saint Chevalier 2026-12-25 6:32 AM CT): Guests and logged-in unpaid accounts can search items and open the
-- seller's own link, but cannot check out through Sage. user_id is NOT NULL on both tables, and the Worker answers
-- 403 member_required before any row is written for a non-member.
--
-- ckw_orders: one row per member checkout of a third-party item found through /api/universe/find.
--   status: draft -> pending_payment -> paid_pending_fulfillment -> fulfilled; or failed / refunded.
--   fulfillment_mode: 'concierge' (the Kingdom places the seller order after payment) until an automated
--   universal-checkout provider is chosen. No shipping address, card or email is stored here; Stripe holds those.
-- ckw_consumables: one row per member consumable (for example the Mouthology 3-pack: pack_size 3, current_stock 3,
--   reorder_threshold 1, reorder_qty 3). When current_stock <= reorder_threshold the status becomes needs_reorder and
--   the member is asked to confirm. Nothing is ever reordered or charged without that explicit member confirmation.
--
-- NUMBERING: 0029. main has 0027_ess_events.sql as its highest. The Track 1 ranks branch (local, not on origin yet)
-- uses 0028_kingdom_ranks.sql, so 0029 avoids a clash. Open PR #25 holds 0024 and open PR #19 holds 0022.
-- Applying this schema update live waits for the operator's typed yes.

CREATE TABLE IF NOT EXISTS ckw_orders (
  id                TEXT PRIMARY KEY,
  user_id           TEXT NOT NULL,               -- members.discord_id (the member login row). Never a guest.
  item_name         TEXT NOT NULL,
  seller_url        TEXT NOT NULL,
  seller_domain     TEXT NOT NULL,
  unit_price_cents  INTEGER NOT NULL CHECK (unit_price_cents > 0),
  quantity          INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 20),
  total_cents       INTEGER NOT NULL CHECK (total_cents > 0),
  currency          TEXT NOT NULL DEFAULT 'usd',
  stripe_session_id TEXT,
  status            TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'pending_payment', 'paid_pending_fulfillment', 'fulfilled', 'failed', 'refunded')),
  fulfillment_mode  TEXT NOT NULL DEFAULT 'concierge' CHECK (fulfillment_mode IN ('concierge', 'rye', 'violet', 'seller_direct')),
  track_as_consumable INTEGER NOT NULL DEFAULT 0 CHECK (track_as_consumable IN (0, 1)),
  consumable_json   TEXT,                        -- pack_size, reorder_threshold, reorder_qty, variant chosen at checkout
  livemode          INTEGER CHECK (livemode IN (0, 1)),
  essence_event_id  TEXT,                        -- ess_events.id of the pending_seal row (live payments only)
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ckw_orders_session ON ckw_orders(stripe_session_id) WHERE stripe_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ckw_orders_user ON ckw_orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_ckw_orders_status ON ckw_orders(status, updated_at);

CREATE TABLE IF NOT EXISTS ckw_consumables (
  id                  TEXT PRIMARY KEY,
  user_id             TEXT NOT NULL,             -- members.discord_id. Never a guest.
  item_name           TEXT NOT NULL,
  variant             TEXT,
  seller_url          TEXT NOT NULL,
  pack_size           INTEGER NOT NULL DEFAULT 3 CHECK (pack_size BETWEEN 1 AND 100),
  current_stock       INTEGER NOT NULL DEFAULT 3 CHECK (current_stock >= 0),
  reorder_threshold   INTEGER NOT NULL DEFAULT 1 CHECK (reorder_threshold >= 0),
  reorder_qty         INTEGER NOT NULL DEFAULT 3 CHECK (reorder_qty BETWEEN 1 AND 100),
  unit_price_cents    INTEGER,
  auto_prompt_reorder INTEGER NOT NULL DEFAULT 1 CHECK (auto_prompt_reorder IN (0, 1)),
  last_ordered_at     TEXT,
  status              TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'needs_reorder', 'paused')),
  created_at          TEXT NOT NULL,
  updated_at          TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ckw_consumables_user_item ON ckw_consumables(user_id, seller_url, IFNULL(variant, ''));
CREATE INDEX IF NOT EXISTS idx_ckw_consumables_status ON ckw_consumables(user_id, status);
