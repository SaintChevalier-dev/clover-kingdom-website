-- 0011: Agentic Calendar Feed (2026-12-12). Additive only: two new tables and their indexes. Nothing existing is dropped or altered.
CREATE TABLE IF NOT EXISTS calendar_posts (
  id TEXT PRIMARY KEY,
  post_date TEXT NOT NULL,
  post_time TEXT,
  kind TEXT NOT NULL DEFAULT 'announcement',
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link_label TEXT,
  link_url TEXT,
  author_name TEXT NOT NULL DEFAULT 'Wizard King',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  archived INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS calendar_replies (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES calendar_posts(id),
  member_key TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'member',
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_calendar_posts_date ON calendar_posts(post_date, archived);
CREATE INDEX IF NOT EXISTS idx_calendar_replies_post ON calendar_replies(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_calendar_replies_member ON calendar_replies(member_key, created_at);
