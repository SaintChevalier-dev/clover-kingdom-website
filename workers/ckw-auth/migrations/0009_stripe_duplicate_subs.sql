-- Knight BR14: a second paid subscription for a member who is already active is kept out of member_billing
-- and canceled on Stripe. This table records each one, with the same pending-cancel marker the revocation rows use,
-- so a cancel that failed or was inert (before go-live) is retried at the start of every webhook.
-- Add only. Apply on a preview or local D1 first. NOT applied anywhere yet (Saint Chevalier / go-live).
-- Without it the worker still works: the duplicate is canceled right away, and if that cancel fails the webhook
-- answers 503 so Stripe delivers the event again (logged as [billing][duplicate-sub]).
CREATE TABLE IF NOT EXISTS stripe_duplicate_subs (
  stripe_subscription_id TEXT PRIMARY KEY,
  member_key TEXT NOT NULL,
  kept_subscription_id TEXT NOT NULL,
  stripe_customer_id TEXT,
  at TEXT NOT NULL,
  stripe_cancel_pending INTEGER NOT NULL DEFAULT 0,
  stripe_cancel_error TEXT,
  canceled_at TEXT
);
CREATE INDEX IF NOT EXISTS stripe_duplicate_subs_member ON stripe_duplicate_subs(member_key, at);
CREATE TRIGGER IF NOT EXISTS stripe_duplicate_subs_no_delete BEFORE DELETE ON stripe_duplicate_subs
BEGIN
  SELECT RAISE(ABORT, 'duplicate subscription rows are never deleted');
END;
