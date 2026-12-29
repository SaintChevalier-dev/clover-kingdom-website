-- 0035: Webverse login slots + 1 persistent Scroll per SI archetype (local draft 2026-12-29, not deployed).
-- Lock: Email, GitHub, Discord, X only (no Google, no Apple). Up to 1 linked account per technology.
-- Swapping a slot keeps the root Webverse account and every stashed Scroll; the old login for that slot is unlinked.
-- The auth Worker also creates these tables on first use (CREATE TABLE IF NOT EXISTS), so a missing migration never breaks login.

CREATE TABLE IF NOT EXISTS webverse_account_slots (
  root_key TEXT NOT NULL,
  provider TEXT NOT NULL CHECK (provider IN ('email', 'github', 'discord', 'x')),
  slot_key TEXT NOT NULL,
  label TEXT,
  linked_at TEXT NOT NULL,
  PRIMARY KEY (root_key, provider)
);
CREATE UNIQUE INDEX IF NOT EXISTS webverse_account_slots_slot ON webverse_account_slots (slot_key);

-- A login door that was swapped out of its slot. Signing in with it again opens its own separate account
-- (replacement_key), never the old root account.
CREATE TABLE IF NOT EXISTS webverse_retired_doors (
  door_key TEXT PRIMARY KEY,
  replacement_key TEXT NOT NULL,
  root_key TEXT NOT NULL,
  retired_at TEXT NOT NULL
);

-- Pending "swap my Email slot" confirmations (one-time link sent to the new address).
CREATE TABLE IF NOT EXISTS webverse_email_links (
  token_hash TEXT PRIMARY KEY,
  root_key TEXT NOT NULL,
  email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

-- One Scroll per (root account, SI archetype). Refresh clears messages_json for that one archetype only.
CREATE TABLE IF NOT EXISTS si_scrolls (
  root_key TEXT NOT NULL,
  archetype TEXT NOT NULL,
  messages_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  cleared_at TEXT,
  PRIMARY KEY (root_key, archetype)
);
