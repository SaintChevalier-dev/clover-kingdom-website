-- CKW Discord login. Knight Stage 2: add/edit only, never delete; audit_log append-only.
-- Copied 2027-01-02 from Paragon D:\Kingdom\notes\tek-tribe\dns\ckw-auth-staged\schema.sql (base schema; repo migrations start at 0006).
CREATE TABLE IF NOT EXISTS members (
  discord_id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  is_si INTEGER NOT NULL DEFAULT 0,
  owner_discord_id TEXT,
  blocked INTEGER NOT NULL DEFAULT 0,
  session_epoch INTEGER NOT NULL DEFAULT 0,
  last_verified_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  id_hash TEXT PRIMARY KEY,
  discord_id TEXT NOT NULL REFERENCES members(discord_id),
  session_epoch INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  actor_discord_id TEXT,
  action TEXT NOT NULL,
  detail TEXT
);
CREATE TRIGGER IF NOT EXISTS audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER IF NOT EXISTS members_no_delete BEFORE DELETE ON members BEGIN SELECT RAISE(ABORT, 'members are never deleted'); END;
CREATE TRIGGER IF NOT EXISTS sessions_no_delete BEFORE DELETE ON sessions BEGIN SELECT RAISE(ABORT, 'sessions are never deleted'); END;
