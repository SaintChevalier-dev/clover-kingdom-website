-- Kingdom penalty ladder (Saint Chevalier 2026-12-13 4:29 PM CT). Add only, never delete: a penalty is lifted (lifted_at), never erased.
--   Level 1 "Guest lock": the person may still visit as a Guest but can never become or stay a Member.
--   Level 2 "Block from the Kingdom": the account is banned (members.blocked) and the network is refused by the auth Worker.
-- IPs are stored ONLY as salted hashes (BUG_IP_SALT, same hash as webverse_bug_reports.ip_hash) plus a masked hint for the owner's eyes.
-- A raw IP is never stored. Apply BEFORE deploying the Worker code that reads it.
CREATE TABLE IF NOT EXISTS kingdom_penalties (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  level INTEGER NOT NULL CHECK (level IN (1, 2)),
  member_key TEXT,
  member_label TEXT,
  ip_hashes TEXT,
  ip_hints TEXT,
  reason TEXT NOT NULL,
  prior_blocked INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  lifted_at TEXT,
  lifted_by TEXT,
  lift_reason TEXT
);
CREATE INDEX IF NOT EXISTS kingdom_penalties_key ON kingdom_penalties(member_key, lifted_at);
CREATE INDEX IF NOT EXISTS kingdom_penalties_active ON kingdom_penalties(lifted_at, level);
CREATE TRIGGER IF NOT EXISTS kingdom_penalties_no_delete BEFORE DELETE ON kingdom_penalties
BEGIN
  SELECT RAISE(ABORT, 'penalty rows are never deleted, only lifted');
END;
-- Networks an account signed in from (hash + masked hint only). Lets "Block from the Kingdom" reach the network an account used,
-- and lets the owner-safety check refuse a block that would also lock the owner out.
CREATE TABLE IF NOT EXISTS member_ip_seen (
  member_key TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  ip_hint TEXT,
  first_seen TEXT NOT NULL,
  last_seen TEXT NOT NULL,
  PRIMARY KEY (member_key, ip_hash)
);
CREATE INDEX IF NOT EXISTS member_ip_seen_hash ON member_ip_seen(ip_hash);
