-- 0030: member-built rooms. A schema update that lays the foundation for the capped Member room preview ledger.
-- STAGED ONLY: this file is not applied to the live ckw-members D1 by this branch. Until it is applied, the
-- /api/member-rooms routes answer 503 member_rooms_unavailable (fail closed), so nothing is written anywhere.
-- Add only: room rows are parked (status 'parked'), never deleted, so the history stays.
-- Identity: every row is keyed by the Member's login key (owner_key / member_key). No names, handles, emails,
-- IP addresses or chat text are stored. Purpose text is capped at 280 characters and screened before it is saved.

CREATE TABLE IF NOT EXISTS member_rooms (
  room_id TEXT PRIMARY KEY,
  owner_key TEXT NOT NULL,
  template TEXT NOT NULL,
  title TEXT NOT NULL,
  purpose TEXT NOT NULL DEFAULT '',
  start_look TEXT NOT NULL CHECK (start_look IN ('light', 'dark')),
  visibility TEXT NOT NULL DEFAULT 'private' CHECK (visibility IN ('private', 'invite', 'members')),
  status TEXT NOT NULL DEFAULT 'preview' CHECK (status IN ('preview', 'parked')),
  bytes INTEGER NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS member_rooms_owner ON member_rooms(owner_key, status);

-- Invite-only rooms: one row per invited Member login key. Revoked (revoked_at), never deleted.
CREATE TABLE IF NOT EXISTS member_room_invites (
  room_id TEXT NOT NULL,
  invitee_key TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (room_id, invitee_key)
);

-- Quota counters. scope is 'member:<login key>' or 'kingdom'. period is 'day:YYYY-MM-DD' or 'month:YYYY-MM' (UTC),
-- or 'all' for the per-Member storage total. neurons counts model/generation cost units; this staged path never
-- calls a model, so it only ever records 0, and the neuron ceilings are enforced anyway.
CREATE TABLE IF NOT EXISTS member_room_usage (
  scope TEXT NOT NULL,
  period TEXT NOT NULL,
  creates INTEGER NOT NULL DEFAULT 0,
  changes INTEGER NOT NULL DEFAULT 0,
  generations INTEGER NOT NULL DEFAULT 0,
  neurons INTEGER NOT NULL DEFAULT 0,
  bytes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (scope, period)
);

-- Append-only action log: who (login key), what, outcome, reason. No request text.
CREATE TABLE IF NOT EXISTS member_room_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL,
  member_key TEXT NOT NULL,
  room_id TEXT,
  action TEXT NOT NULL,
  outcome TEXT NOT NULL,
  reason TEXT
);
CREATE TRIGGER IF NOT EXISTS member_room_log_no_delete BEFORE DELETE ON member_room_log
BEGIN
  SELECT RAISE(ABORT, 'member room log rows are never deleted');
END;
CREATE TRIGGER IF NOT EXISTS member_rooms_no_delete BEFORE DELETE ON member_rooms
BEGIN
  SELECT RAISE(ABORT, 'member rooms are parked, never deleted');
END;
