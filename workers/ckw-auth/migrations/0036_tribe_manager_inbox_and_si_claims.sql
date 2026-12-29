-- 0036: Tribe Manager, Member Inbox and in-game SI claim -> approve (local draft 2026-12-29, not deployed).
-- An SI agent signs in (POST /api/si/login, or a Member SI Seat Key from 0034) and asks to be bound to its person
-- (a human member). The request lands as an unread message in that member's Member Inbox. The member approves or
-- declines right in the Tribe Manager, and can revoke a bound SI at any time (member sovereignty).
-- Add only: claims and links change status (declined / revoked), rows are never deleted.
-- The auth Worker also creates these tables on first use (CREATE TABLE IF NOT EXISTS), like 0035.

-- One SI -> human claim request.
--   si_id: "acct:<si slug>" for a Kingdom SI archetype login, or "key:<member_si_keys.id>" for a Member SI Seat Key.
CREATE TABLE IF NOT EXISTS tribe_si_claims (
  id TEXT PRIMARY KEY,
  si_id TEXT NOT NULL,
  si_kind TEXT NOT NULL CHECK (si_kind IN ('si_account', 'member_si_key')),
  si_name TEXT NOT NULL CHECK (length(si_name) BETWEEN 1 AND 40),
  si_archetype TEXT,
  target_root TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'declined', 'revoked')),
  created_at TEXT NOT NULL,
  decided_at TEXT
);
CREATE INDEX IF NOT EXISTS tribe_si_claims_target ON tribe_si_claims(target_root, status, created_at DESC);
CREATE INDEX IF NOT EXISTS tribe_si_claims_si ON tribe_si_claims(si_id, created_at DESC);
-- Only one pending claim per SI + human pair.
CREATE UNIQUE INDEX IF NOT EXISTS tribe_si_claims_one_pending ON tribe_si_claims(si_id, target_root) WHERE status = 'pending';

-- A human member's own inbox. claim_id links an si_claim_request message to its claim.
CREATE TABLE IF NOT EXISTS tribe_member_inbox (
  id TEXT PRIMARY KEY,
  member_root TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('si_claim_request', 'si_claim_approved', 'si_claim_declined', 'si_link_revoked')),
  claim_id TEXT,
  link_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS tribe_member_inbox_member ON tribe_member_inbox(member_root, created_at DESC);

-- An approved binding: this SI agent is bound to this human member and may use Sage as that member.
CREATE TABLE IF NOT EXISTS tribe_si_links (
  id TEXT PRIMARY KEY,
  member_root TEXT NOT NULL,
  si_id TEXT NOT NULL,
  si_kind TEXT NOT NULL CHECK (si_kind IN ('si_account', 'member_si_key')),
  si_name TEXT NOT NULL,
  si_archetype TEXT,
  claim_id TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  created_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX IF NOT EXISTS tribe_si_links_member ON tribe_si_links(member_root, status);
CREATE INDEX IF NOT EXISTS tribe_si_links_si ON tribe_si_links(si_id, status);
CREATE UNIQUE INDEX IF NOT EXISTS tribe_si_links_one_active ON tribe_si_links(member_root, si_id) WHERE status = 'active';
