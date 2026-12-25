-- 0028: kingdom ranks. A schema update that lays the foundation for the five-tier rank ledger on the Webverse:
--   Tier 0 Guest, Tier 1 Logged in (unpaid), Tier 2 Member, Tier 3 Moderator, Tier 4 Admin.
-- Tiers 0-2 are worked out from the session and billing on every request. Tiers 3 and 4 are granted rows in kingdom_ranks.
-- Add only: a rank is revoked (revoked_at), never deleted, so the history stays.
-- si_accounts: one row per Clover Kingdom SI archetype, each with its own email and a free Admin login.
--   login_secret_hash is a one-way SHA-256 of the SI login secret. The raw secret is never stored here.
-- kingdom_staff_log: the transparent audit trail of every Moderator and Admin action, each tagged with its code name.
CREATE TABLE IF NOT EXISTS kingdom_ranks (
  member_key TEXT PRIMARY KEY,
  rank TEXT NOT NULL CHECK (rank IN ('moderator', 'admin')),
  granted_at TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  grant_reason TEXT,
  revoked_at TEXT,
  revoked_by TEXT
);

CREATE TABLE IF NOT EXISTS si_accounts (
  slug TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  member_key TEXT NOT NULL UNIQUE,
  login_secret_hash TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS kingdom_staff_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  code TEXT NOT NULL,
  actor_key TEXT NOT NULL,
  actor_name TEXT NOT NULL,
  actor_rank TEXT NOT NULL,
  target TEXT,
  reason TEXT,
  outcome TEXT NOT NULL DEFAULT 'done'
);
CREATE INDEX IF NOT EXISTS kingdom_staff_log_at ON kingdom_staff_log(at);
CREATE TRIGGER IF NOT EXISTS kingdom_staff_log_no_delete BEFORE DELETE ON kingdom_staff_log
BEGIN
  SELECT RAISE(ABORT, 'staff log rows are never deleted');
END;
CREATE TRIGGER IF NOT EXISTS kingdom_ranks_no_delete BEFORE DELETE ON kingdom_ranks
BEGIN
  SELECT RAISE(ABORT, 'rank rows are never deleted, only revoked');
END;
