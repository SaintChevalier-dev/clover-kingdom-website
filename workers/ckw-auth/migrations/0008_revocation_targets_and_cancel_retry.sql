-- Revocation targets and Stripe cancel retry marker. Add only, never delete.
-- Run after 0007. Apply on a preview or local D1 first. Do not apply to production until Jacob says to go live.
-- target_id: an 'unrevoke' row names the one revoke row it undoes. NULL on revoke rows.
-- stripe_cancel_pending: 1 when the Stripe subscription cancel failed or was inert; retried on the next webhook or owner call.
ALTER TABLE member_revocations ADD COLUMN target_id INTEGER;
ALTER TABLE member_revocations ADD COLUMN stripe_subscription_id TEXT;
ALTER TABLE member_revocations ADD COLUMN stripe_cancel_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE member_revocations ADD COLUMN stripe_cancel_error TEXT;
CREATE INDEX IF NOT EXISTS member_revocations_cancel_pending ON member_revocations(stripe_cancel_pending, id);
