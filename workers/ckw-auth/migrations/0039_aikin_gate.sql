-- 0039 AIKin members-only gate (local build 2026-12-31). Additive only: three new tables, two indexes, two triggers.
-- Apply ONLY this file in production (0029-0031 and 0035-0036 are live but unrecorded, so never run a plain apply-all):
--   env -u CF_API_TOKEN -u CLOUDFLARE_API_TOKEN npx wrangler d1 execute ckw-members --remote --file=migrations/0039_aikin_gate.sql
-- Holds applications (owner-only: contact email + five answers), the rising price state, and an append-only price ledger
-- (no names, no emails, no member keys).

CREATE TABLE IF NOT EXISTS aikin_applications (
  id TEXT PRIMARY KEY,
  member_key TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  email_verified INTEGER NOT NULL DEFAULT 0,
  answers_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'declined', 'admitted')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  decided_at TEXT,
  decided_by TEXT,
  quoted_price_cents INTEGER,
  quoted_at TEXT,
  admitted_at TEXT,
  member_number INTEGER,
  stripe_subscription_id TEXT
);
CREATE INDEX IF NOT EXISTS aikin_applications_member ON aikin_applications (member_key, created_at);
CREATE INDEX IF NOT EXISTS aikin_applications_status ON aikin_applications (status, created_at);
-- One open application per login key (pending, approved or admitted).
CREATE UNIQUE INDEX IF NOT EXISTS aikin_applications_one_open ON aikin_applications (member_key) WHERE status IN ('pending', 'approved', 'admitted');
CREATE UNIQUE INDEX IF NOT EXISTS aikin_applications_member_number ON aikin_applications (member_number) WHERE member_number IS NOT NULL;

CREATE TABLE IF NOT EXISTS aikin_price_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  current_price_cents INTEGER NOT NULL CHECK (current_price_cents >= 50),
  admitted_count INTEGER NOT NULL CHECK (admitted_count >= 0),
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS aikin_price_ledger (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('init', 'admitted', 'owner_set')),
  price_before_cents INTEGER,
  price_after_cents INTEGER NOT NULL,
  admitted_count INTEGER NOT NULL,
  member_number INTEGER
);
CREATE TRIGGER IF NOT EXISTS aikin_price_ledger_no_update BEFORE UPDATE ON aikin_price_ledger
BEGIN SELECT RAISE(ABORT, 'aikin_price_ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS aikin_price_ledger_no_delete BEFORE DELETE ON aikin_price_ledger
BEGIN SELECT RAISE(ABORT, 'aikin_price_ledger is append-only'); END;
