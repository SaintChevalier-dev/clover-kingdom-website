-- Round Table Scrolls (2026-12-13, Saint Chevalier t4337u/t4338u: "table a topic" + Members' tabled scrolls survive reloads across devices).
-- One row per tabled topic a paid Member saved. member_id is the session's login row key (members.discord_id, TEXT, same key and FK as
-- member_billing.member_key), taken from the session cookie, never from a request body. topic is capped at 140 characters (sanitized on the
-- page and again in round-table-scrolls.js). turns_json is a JSON array of { user, sage, ts } (max 50 turns and 32 KB, enforced by the Worker).
-- status is 'open' or 'closed'. Read newest first per Member (index below). A Member can delete their own rows.
CREATE TABLE IF NOT EXISTS round_table_scrolls (
  id TEXT PRIMARY KEY,
  member_id TEXT NOT NULL REFERENCES members(discord_id) ON DELETE CASCADE,
  topic TEXT NOT NULL CHECK (length(topic) BETWEEN 1 AND 140),
  turns_json TEXT NOT NULL DEFAULT '[]',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS round_table_scrolls_member_updated ON round_table_scrolls(member_id, updated_at DESC);
