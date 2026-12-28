-- Paid membership ($33/month). Add only, never delete.
-- Apply on a preview or local D1 first. Do not apply to production until Saint Chevalier says to go live.
CREATE TABLE IF NOT EXISTS member_billing (
  member_key TEXT PRIMARY KEY REFERENCES members(discord_id),
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  status TEXT NOT NULL DEFAULT 'none' CHECK (status IN (
    'none', 'active', 'trialing', 'past_due', 'canceled', 'unpaid',
    'incomplete', 'incomplete_expired', 'paused'
  )),
  price_id TEXT,
  current_period_end TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS member_billing_customer
  ON member_billing(stripe_customer_id) WHERE stripe_customer_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS stripe_events (
  event_id TEXT PRIMARY KEY,
  type TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS member_billing_no_delete BEFORE DELETE ON member_billing
BEGIN
  SELECT RAISE(ABORT, 'member billing rows are never deleted');
END;
CREATE TRIGGER IF NOT EXISTS stripe_events_no_delete BEFORE DELETE ON stripe_events
BEGIN
  SELECT RAISE(ABORT, 'stripe events are never deleted');
END;
