-- Anonymous usage counters (Saint Chevalier 2026-12-13 4:52 PM CT: layer features on now, strip back by what visitors actually use, ask about and want).
-- Only COUNTS live here: one row per day, feature, detail, Guest-or-Member and device size, with a number that goes up. There is no row per
-- visit and no visitor id of any kind: no IP, no cookie id, no account id, no user agent. The Owner's own visits are never counted.
-- site_wants_daily keeps, per day, how many times a catalogue search found nothing, by the (stripped) search words. Words with an email,
-- link or long number in them are never stored. Add only; safe to run twice.
CREATE TABLE IF NOT EXISTS site_usage_daily (
  day TEXT NOT NULL,
  event TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL,
  device TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, event, detail, tier, device)
);
CREATE INDEX IF NOT EXISTS site_usage_day ON site_usage_daily(day);
CREATE TABLE IF NOT EXISTS site_wants_daily (
  day TEXT NOT NULL,
  term TEXT NOT NULL,
  tier TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, term, tier)
);
CREATE INDEX IF NOT EXISTS site_wants_day ON site_wants_daily(day);
