-- 0033: Member in-chat assisted purchase orders (2026-12-28, Saint Chevalier 2:45 PM CT).
-- Additive and re-runnable: adds one new table, moves no data, touches no existing table.
-- Members only: user_id is NOT NULL and the Worker answers 403 member_required to Guests and logged-in unpaid accounts.
-- PCI: no card number, CVV, expiry or card token is ever stored here. Stripe holds the card; this table keeps only the
-- Stripe PaymentIntent id.
-- status: awaiting_payment -> payment_authorized -> order_queued_for_fulfillment -> on_its_way; or canceled / failed / refunded.
-- on_its_way is set only by the owner fulfillment step after the merchant order shipped.
-- shipping_json holds the ship-to details the concierge needs to place the merchant order, and is cleared once the order is
-- on its way, canceled, refunded or failed. shipping_ref is the reference the member sees.
-- Applying this schema update live waits for the operator's typed yes.

CREATE TABLE IF NOT EXISTS member_purchase_orders (
  id                       TEXT PRIMARY KEY,
  user_id                  TEXT NOT NULL,             -- members.discord_id. Never a guest.
  item_name                TEXT NOT NULL,
  item_url                 TEXT NOT NULL,
  verified_domain          TEXT NOT NULL,
  unit_price_cents         INTEGER NOT NULL CHECK (unit_price_cents > 0),
  quantity                 INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 20),
  total_cents              INTEGER NOT NULL CHECK (total_cents > 0),
  currency                 TEXT NOT NULL DEFAULT 'usd',
  shipping_ref             TEXT NOT NULL,
  shipping_json            TEXT,
  stripe_payment_intent_id TEXT,
  status                   TEXT NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment', 'payment_authorized', 'order_queued_for_fulfillment', 'on_its_way', 'canceled', 'failed', 'refunded')),
  fulfillment_mode         TEXT NOT NULL DEFAULT 'concierge' CHECK (fulfillment_mode IN ('concierge')),
  merchant_order_ref       TEXT,
  tracking_number          TEXT,
  tracking_carrier         TEXT,
  livemode                 INTEGER CHECK (livemode IN (0, 1)),
  authorized_at            TEXT,
  captured_at              TEXT,
  shipped_at               TEXT,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_member_purchase_orders_pi ON member_purchase_orders(stripe_payment_intent_id) WHERE stripe_payment_intent_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_member_purchase_orders_user ON member_purchase_orders(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_member_purchase_orders_status ON member_purchase_orders(status, updated_at);
