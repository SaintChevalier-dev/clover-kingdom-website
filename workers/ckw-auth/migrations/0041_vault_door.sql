-- The Vault (DRAGON's room) door: one-person sessions and the owner-only flag log (draft 2026-12-31).
-- vault_sessions: at most one row per member. The Vault session is bound to the signed-in login session (its id hash).
-- vault_flags: append-only, hash-chained (row_hash = sha256(prev_hash + row content)). A clear is a new row
--   (kind 'clear', clears_id = the flag it clears), so no row is ever changed or removed.
-- No money amounts, no emails, no IP addresses are stored here.
-- May need renumbering at merge: other branches already use 0038, 0039 and 0040.

CREATE TABLE IF NOT EXISTS vault_sessions (
  member_id TEXT PRIMARY KEY,
  session_hash TEXT NOT NULL,
  entered_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  closed_at TEXT,
  closed_reason TEXT
);

CREATE TABLE IF NOT EXISTS vault_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  member_id TEXT,
  reason TEXT NOT NULL,
  path TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'flag',
  clears_id INTEGER,
  prev_hash TEXT NOT NULL,
  row_hash TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vault_flags_member ON vault_flags (member_id, kind);

CREATE TRIGGER IF NOT EXISTS vault_flags_no_update BEFORE UPDATE ON vault_flags
BEGIN SELECT RAISE(ABORT, 'vault_flags is append-only'); END;
CREATE TRIGGER IF NOT EXISTS vault_flags_no_delete BEFORE DELETE ON vault_flags
BEGIN SELECT RAISE(ABORT, 'vault_flags is append-only'); END;
