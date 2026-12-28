-- Owner membership revoke (Saint Chevalier 2026-11-30). Add only, never delete.
-- Apply on a preview or local D1 first. Do not apply to production until Saint Chevalier says to go live.
CREATE TABLE IF NOT EXISTS member_revocations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_key TEXT NOT NULL,
  member_key_hash TEXT NOT NULL,
  email_hash TEXT,
  action TEXT NOT NULL CHECK (action IN ('revoke', 'unrevoke')),
  reason TEXT,
  at TEXT NOT NULL,
  by_member_key TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS member_revocations_member_key ON member_revocations(member_key, id);
CREATE INDEX IF NOT EXISTS member_revocations_member_hash ON member_revocations(member_key_hash, id);
CREATE INDEX IF NOT EXISTS member_revocations_email_hash ON member_revocations(email_hash, id);
CREATE TRIGGER IF NOT EXISTS member_revocations_no_delete BEFORE DELETE ON member_revocations
BEGIN
  SELECT RAISE(ABORT, 'membership revocation rows are never deleted');
END;
