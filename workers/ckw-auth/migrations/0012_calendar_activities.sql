-- 0012: Agentic Calendar activities (Saint Chevalier 2026-12-13, t4290u: "each day in the calendar can be clicked on ... see all of the day's posted
-- activities ... see who wants to schedule what and sign up for what"). Additive only: new columns with safe defaults on calendar_posts
-- (existing rows stay intact and stay public), one new table for sign-ups (RSVP roster state, not a metric), and indexes. Run ONCE.
-- Note: calendar_posts.kind already exists (0011, default 'announcement'); the new kinds (activity, quest, milestone, update) are
-- accepted by calendar.js and new posts default to 'activity' in code, so no duplicate kind column is added here.
ALTER TABLE calendar_posts ADD COLUMN visibility TEXT NOT NULL DEFAULT 'public';
ALTER TABLE calendar_posts ADD COLUMN event_date TEXT;
ALTER TABLE calendar_posts ADD COLUMN event_time TEXT;
ALTER TABLE calendar_posts ADD COLUMN allow_signup INTEGER NOT NULL DEFAULT 1;
ALTER TABLE calendar_posts ADD COLUMN author_key TEXT;
UPDATE calendar_posts SET event_date = post_date WHERE event_date IS NULL;
UPDATE calendar_posts SET event_time = post_time WHERE event_time IS NULL AND post_time IS NOT NULL;
UPDATE calendar_posts SET kind = 'milestone' WHERE id = 'post-2026-12-12-webverse-phase-1' AND kind = 'announcement';
CREATE TABLE IF NOT EXISTS calendar_signups (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES calendar_posts(id),
  member_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (post_id, member_id)
);
CREATE INDEX IF NOT EXISTS idx_calendar_signups_post ON calendar_signups(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_calendar_signups_member ON calendar_signups(member_id, created_at);
CREATE INDEX IF NOT EXISTS idx_calendar_posts_event ON calendar_posts(event_date, archived, visibility);
CREATE INDEX IF NOT EXISTS idx_calendar_posts_author ON calendar_posts(author_key, created_at);
