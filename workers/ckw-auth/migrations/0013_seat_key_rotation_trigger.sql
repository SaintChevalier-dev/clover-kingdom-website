-- Seat key rotation fix (2026-12-13). Root cause of the HTTP 500 on POST /api/seat-key/rotate: migration 0010's trigger
-- members_seat_key_never_swapped aborted EVERY change to seat_key_hash / seat_key_source once a key was issued, including the
-- member's own rotation (seat-key.js rotateSeatKey writes a new hash with a "rot_" source). The worker caught the D1 abort as a 500.
-- Fix: the same guard, with one allowed path: a rotation (new source starts with "rot_", differs from the old source, and the new hash is set).
-- A redelivered or renewal Stripe checkout (cs_ source) still can never swap the key, and clearing the key is still refused.
-- Add only: no data is touched. Safe to run twice.
DROP TRIGGER IF EXISTS members_seat_key_never_swapped;
CREATE TRIGGER IF NOT EXISTS members_seat_key_swap_only_by_rotation
BEFORE UPDATE OF seat_key_hash, seat_key_source ON members
WHEN OLD.seat_key_hash IS NOT NULL
  AND (NEW.seat_key_hash IS NOT OLD.seat_key_hash OR NEW.seat_key_source IS NOT OLD.seat_key_source)
  AND NOT (NEW.seat_key_hash IS NOT NULL AND NEW.seat_key_source LIKE 'rot\_%' ESCAPE '\' AND NEW.seat_key_source IS NOT OLD.seat_key_source)
BEGIN
  SELECT RAISE(ABORT, 'a login row keeps the seat key it was issued');
END;
