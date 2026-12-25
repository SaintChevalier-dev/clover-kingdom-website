-- Revocation targets and Stripe cancel retry marker. Add only, never delete.
-- Run after 0007. Apply on a preview or local D1 first. Do not apply to production until Saint Chevalier says to go live.
-- target_id: an 'unrevoke' row names the one revoke row it undoes. NULL on revoke rows.
-- stripe_cancel_pending: 1 when the Stripe subscription cancel failed or was inert; retried on the next webhook or owner call.
ALTER TABLE member_revocations ADD COLUMN target_id INTEGER;
ALTER TABLE member_revocations ADD COLUMN stripe_subscription_id TEXT;
ALTER TABLE member_revocations ADD COLUMN stripe_cancel_pending INTEGER NOT NULL DEFAULT 0;
ALTER TABLE member_revocations ADD COLUMN stripe_cancel_error TEXT;
CREATE INDEX IF NOT EXISTS member_revocations_cancel_pending ON member_revocations(stripe_cancel_pending, id);

-- Knight A5: no-update trigger, scoped to the immutable columns, matching the no-delete trigger in 0007.
-- The retry marker (stripe_cancel_pending, stripe_cancel_error) is the only thing the worker updates after insert,
-- so those two columns stay writable. Everything that says who was revoked, by whom, why, when, and which
-- revocation an unrevoke undoes, can never be changed.
CREATE TRIGGER IF NOT EXISTS member_revocations_no_update_immutable
BEFORE UPDATE OF id, member_key, member_key_hash, email_hash, action, reason, at, by_member_key, target_id, stripe_subscription_id
ON member_revocations
BEGIN
  SELECT RAISE(ABORT, 'membership revocation history is immutable; only the Stripe cancel retry marker may change');
END;
