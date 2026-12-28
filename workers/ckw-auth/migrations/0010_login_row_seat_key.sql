-- Webverse Phase 1 (2026-12-11): paid flag and seat key on the login row. Add only, never delete.
-- Member tracking stays on the members (login) row: no new per-user table, no per-user file.
-- Run after 0006-0009. Apply on a preview or local D1 first. NOT applied anywhere. Do not apply to production until Saint Chevalier says to go live.
-- seat_key_hash: SHA-256 hex of the seat key. The raw key is never stored (it is re-derived from SEAT_KEY_SECRET + seat_key_source).
-- seat_key_source: the Stripe Checkout Session id (cs_...) whose $33 payment issued the key.
ALTER TABLE members ADD COLUMN paid INTEGER NOT NULL DEFAULT 0;
ALTER TABLE members ADD COLUMN paid_at TEXT;
ALTER TABLE members ADD COLUMN seat_key_hash TEXT;
ALTER TABLE members ADD COLUMN seat_key_source TEXT;
ALTER TABLE members ADD COLUMN seat_key_issued_at TEXT;
ALTER TABLE members ADD COLUMN seat_key_revoked_at TEXT;
ALTER TABLE members ADD COLUMN seat_key_revoked_reason TEXT;
ALTER TABLE members ADD COLUMN seat_key_revoked_by TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS members_seat_key_hash ON members(seat_key_hash) WHERE seat_key_hash IS NOT NULL;
-- Revocation is the sole cut-off and is never quietly undone: once set, seat_key_revoked_at cannot be cleared or changed.
CREATE TRIGGER IF NOT EXISTS members_seat_key_revocation_sticks
BEFORE UPDATE OF seat_key_revoked_at, seat_key_revoked_reason, seat_key_revoked_by ON members
WHEN OLD.seat_key_revoked_at IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'seat key revocation is permanent on the login row');
END;
-- A seat key, once issued, is never swapped for another on the same login row.
CREATE TRIGGER IF NOT EXISTS members_seat_key_never_swapped
BEFORE UPDATE OF seat_key_hash, seat_key_source ON members
WHEN OLD.seat_key_hash IS NOT NULL AND (NEW.seat_key_hash IS NOT OLD.seat_key_hash OR NEW.seat_key_source IS NOT OLD.seat_key_source)
BEGIN
  SELECT RAISE(ABORT, 'a login row keeps the seat key it was issued');
END;
