-- Sage Web Search -> 3D UNIVERSE screen (2026-12-13, Saint Chevalier: "the last internet web search is always showing on the universe screen").
-- universe_last_search holds exactly ONE row (id = 1): the most recent successful search anyone ran through Sage. It is public by design
-- (GET /api/universe/last-search feeds the wall for every visitor) and holds no personal data: no member key, no IP.
-- universe_search_rate is the hourly rate limit ledger. bucket is a salted SHA-256 (of the caller's IP for guests, of the member key for
-- members); the raw IP is never stored. Rows older than two hours are pruned on every search.
CREATE TABLE IF NOT EXISTS universe_last_search (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  query TEXT NOT NULL,
  summary TEXT,
  results_json TEXT NOT NULL,
  searched_at TEXT NOT NULL,
  actor_tier TEXT NOT NULL,
  source TEXT
);
CREATE TABLE IF NOT EXISTS universe_search_rate (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket TEXT NOT NULL,
  searched_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS universe_search_rate_bucket ON universe_search_rate(bucket, searched_at);
