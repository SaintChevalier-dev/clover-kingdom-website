-- Webverse bug reports (2026-12-13, Saint Chevalier: "have that setup for others to submit reports about what could possibly be broken with the webverse").
-- Anyone (guest or member) can file one through POST /api/bug-report; only the owner reads them (GET /api/bug-reports).
-- ip_hash is a salted SHA-256 of the caller's IP, used only for the hourly rate limit; the raw IP is never stored.
CREATE TABLE IF NOT EXISTS webverse_bug_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  created_at TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'Other',
  contact TEXT,
  page_url TEXT,
  user_agent TEXT,
  client_time TEXT,
  member_key TEXT,
  ip_hash TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new'
);
CREATE INDEX IF NOT EXISTS webverse_bug_reports_created ON webverse_bug_reports(created_at);
CREATE INDEX IF NOT EXISTS webverse_bug_reports_ip ON webverse_bug_reports(ip_hash, created_at);
