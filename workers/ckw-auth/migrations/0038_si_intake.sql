-- 0038: SI intake and flag list (staged 2026-12-29).
-- Numbered 0038 because main already has 0033 through 0037.
-- A visitor can write in at /intake/. The Worker stores the note, scores trust from
-- intake-trust-policy.json, and may flag the person for the owner.
--
-- STAGED ONLY. Do not apply this to the live ckw-members D1 until the owner says yes.
-- ip_hash is a salted SHA-256 of the caller IP, used for the hourly rate limit and
-- to notice a returning visitor. The raw IP is never stored.

CREATE TABLE IF NOT EXISTS si_intakes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  name TEXT NOT NULL,
  found_via TEXT NOT NULL,
  found_via_detail TEXT,
  x_handle TEXT,
  want TEXT NOT NULL,
  message TEXT NOT NULL,
  follow_up_json TEXT,
  member_key TEXT,
  member_days INTEGER,
  member_name TEXT,
  trust_tier TEXT NOT NULL,
  trust_score INTEGER NOT NULL,
  trust_reasons TEXT NOT NULL,
  flagged INTEGER NOT NULL DEFAULT 0,
  handled INTEGER NOT NULL DEFAULT 0,
  handled_at TEXT,
  notify_status TEXT NOT NULL DEFAULT 'none',
  notify_at TEXT,
  ip_hash TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS si_intakes_created ON si_intakes(created_at);
CREATE INDEX IF NOT EXISTS si_intakes_ip ON si_intakes(ip_hash, created_at);
CREATE INDEX IF NOT EXISTS si_intakes_flagged ON si_intakes(flagged, handled, created_at);
CREATE INDEX IF NOT EXISTS si_intakes_notify ON si_intakes(notify_status, notify_at);
