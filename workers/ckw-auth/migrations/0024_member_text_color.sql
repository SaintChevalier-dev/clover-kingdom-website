-- Member text color codes (2026-12-22). Additive: one nullable column on the existing
-- member_profile row. NULL means the stylesheet default. A stored value is always a
-- normalized #RRGGBB that passed the contrast guard at write time.
-- Migration flag / deploy waits for the operator's typed yes. Do not apply this live
-- from this PR. The WWW internal sweep rides GM's single deploy train in a separate
-- coordinated release.
-- member_profile already exists in production (avatar_hash). CREATE IF NOT EXISTS keeps
-- a fresh local D1 honest; ALTER adds the column on the live table.

CREATE TABLE IF NOT EXISTS member_profile (
  discord_id TEXT PRIMARY KEY,
  avatar_hash TEXT,
  updated_at TEXT
);
ALTER TABLE member_profile ADD COLUMN text_color TEXT;
