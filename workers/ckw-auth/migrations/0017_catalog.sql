-- Kingdom community catalogue (2026-12-13). Guests and Members submit items found in the universe; only owners/mods review.
-- Approved items are quick-searchable for everyone (checked before the open web) and are community items: they link out to the seller,
-- never to a Kingdom checkout. No IP, visit id or member id is stored in clear: only salted hashes.
CREATE TABLE IF NOT EXISTS catalog_submissions (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  url TEXT NOT NULL,
  url_key TEXT NOT NULL,
  domain TEXT NOT NULL,
  why TEXT,
  query TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitter_tier TEXT NOT NULL DEFAULT 'guest',
  submitter_hash TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT,
  review_note TEXT
);
CREATE INDEX IF NOT EXISTS idx_catalog_sub_status ON catalog_submissions(status, created_at);
CREATE INDEX IF NOT EXISTS idx_catalog_sub_urlkey ON catalog_submissions(url_key);
CREATE INDEX IF NOT EXISTS idx_catalog_sub_submitter ON catalog_submissions(submitter_hash, created_at);
CREATE TABLE IF NOT EXISTS catalog_contacts (
  item_id TEXT NOT NULL,
  visit_hash TEXT NOT NULL,
  ip_day_hash TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('own','note')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (item_id, visit_hash)
);
CREATE INDEX IF NOT EXISTS idx_catalog_contacts_ip ON catalog_contacts(ip_day_hash);
CREATE TABLE IF NOT EXISTS catalog_notes (
  id TEXT PRIMARY KEY,
  item_id TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  submitter_tier TEXT NOT NULL DEFAULT 'guest',
  submitter_hash TEXT,
  created_at TEXT NOT NULL,
  reviewed_at TEXT,
  reviewed_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_catalog_notes_item ON catalog_notes(item_id, status);
CREATE INDEX IF NOT EXISTS idx_catalog_notes_submitter ON catalog_notes(submitter_hash, created_at);
