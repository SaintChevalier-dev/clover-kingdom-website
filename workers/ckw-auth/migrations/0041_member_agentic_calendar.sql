-- 0041: Member Agentic Calendar (CK Agentic Calendar 2027-01-02; GCKI SPEC_CKW_MEMBER_ONBOARDING_FLOW_2026-11-21.md section 17;
-- Knight CONDITIONAL GREEN 2026-12-26). ADDITIVE ONLY: new columns with safe defaults and new tables. Nothing is dropped or rewritten.
-- Run after 0011 + 0012. Apply on a local or preview D1 first. NOT applied anywhere. Do not apply to production (ckw-members) until
-- Jacob gives his own yes and Knight gives deploy GREEN. The worker code that reads these columns must not deploy before this runs.
--
-- calendar_posts.visibility now also takes 'owner' (no CHECK constraint exists on the column, so no rebuild is needed).
-- Quest placeholders: the Guest projection never reads title/body for a locked quest. quest_public_ref is the only id a Guest ever sees.
ALTER TABLE calendar_posts ADD COLUMN quest_label TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_public_ref TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_prereqs TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_resources TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_tools TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_public_unlocked INTEGER NOT NULL DEFAULT 0;
ALTER TABLE calendar_posts ADD COLUMN quest_unlocked_at TEXT;
ALTER TABLE calendar_posts ADD COLUMN quest_unlock_note TEXT;
UPDATE calendar_posts SET quest_public_ref = lower(hex(randomblob(8))) WHERE quest_public_ref IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_calendar_posts_quest_ref ON calendar_posts(quest_public_ref) WHERE quest_public_ref IS NOT NULL;

-- Opaque member handles: the only member identifier the calendar API ever sends to another member (never email, name or login id).
CREATE TABLE IF NOT EXISTS calendar_member_handles (
  member_id TEXT PRIMARY KEY,
  handle TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

-- Quest access: the owner grants (Jacob's yes) or revokes one member's access to one quest. Never auto-granted.
CREATE TABLE IF NOT EXISTS calendar_quest_members (
  post_id TEXT NOT NULL REFERENCES calendar_posts(id),
  member_id TEXT NOT NULL,
  granted_by TEXT NOT NULL,
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (post_id, member_id)
);
CREATE INDEX IF NOT EXISTS idx_calendar_quest_members_member ON calendar_quest_members(member_id, revoked_at);

-- Dated quest updates. audience 'public' (owner only: shows on the Guest placeholder) or 'quest' (that quest's members and the owner only).
CREATE TABLE IF NOT EXISTS calendar_quest_updates (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES calendar_posts(id),
  member_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  update_date TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT NOT NULL DEFAULT 'quest' CHECK (audience IN ('public', 'quest')),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_quest_updates_post ON calendar_quest_updates(post_id, update_date);

-- Personal Agentic Calendar rows (a paid Member's own). frozen_at is set while the member is lapsed (read-only, hidden from others).
CREATE TABLE IF NOT EXISTS member_calendar_items (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL,
  item_date TEXT NOT NULL,
  item_time TEXT,
  title TEXT NOT NULL,
  body TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  frozen_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_member_calendar_items_member ON member_calendar_items(member_id, item_date);

-- Member-to-member sharing: opt-in, one row per (sharer, viewer), revocable (revoked_at). Both sides are re-checked as paid on every read.
CREATE TABLE IF NOT EXISTS calendar_shares (
  sharer_id TEXT NOT NULL,
  viewer_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  revoked_at TEXT,
  PRIMARY KEY (sharer_id, viewer_id)
);
CREATE INDEX IF NOT EXISTS idx_calendar_shares_viewer ON calendar_shares(viewer_id, revoked_at);

-- Lapsed members: first seen lapsed at lapsed_at; their calendar rows are purged after purge_after (90 days). Cleared if they pay again.
CREATE TABLE IF NOT EXISTS calendar_member_lapses (
  member_id TEXT PRIMARY KEY,
  lapsed_at TEXT NOT NULL,
  purge_after TEXT NOT NULL
);

-- past_due grace: the first time the calendar gate sees past_due for a billing period. Grace is 7 days from past_due_since.
CREATE TABLE IF NOT EXISTS calendar_billing_grace (
  member_key TEXT NOT NULL,
  period_end TEXT NOT NULL,
  past_due_since TEXT NOT NULL,
  PRIMARY KEY (member_key, period_end)
);

-- Kingdom purchases and wanted or researched items. Member-only by default; only the owner writes. No card, account, receipt,
-- address or personal column exists here on purpose.
CREATE TABLE IF NOT EXISTS calendar_spend_rows (
  id TEXT PRIMARY KEY,
  item TEXT NOT NULL,
  entry_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('wanted', 'researching', 'bought')),
  amount_cents INTEGER NOT NULL DEFAULT 0 CHECK (amount_cents >= 0),
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_spend_rows_date ON calendar_spend_rows(entry_date, created_at);

-- Owner-only roadmap overlay (dated items only; Val merges SI submissions into the Master Map first).
CREATE TABLE IF NOT EXISTS calendar_roadmap_items (
  id TEXT PRIMARY KEY,
  item TEXT NOT NULL,
  lane TEXT,
  owner_seat TEXT,
  item_date TEXT NOT NULL,
  item_time TEXT,
  needs_jacob INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'planned',
  map_link TEXT,
  archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_roadmap_items_date ON calendar_roadmap_items(item_date, archived);
