-- 0032: member Kingdom Cards tracker in DRAGON's room (local draft 2026-12-28).
-- The owner, 2026-12-27: DRAGON's room is where someone can also track their Kingdom cards, "only item and places tho".
-- Kingdom smart cards have three tabs, People, Places and Items. This tracker keeps Item and Place cards only.
--
-- LOCAL DRAFT. Not applied to the live ckw-members D1. Applying it live waits for the owner's typed yes.
-- Until it is applied, GET /api/cards/me answers cards: [] (nothing tracked yet).
--
-- One row per Kingdom card a member tracks. card_type is only 'item' or 'place': the CHECK refuses People cards and
-- every other card type (archetype, character, spell, reality, ...), so they can never be stored here.
-- Fields follow the Kingdom smart card: name, nickname (optional), type, status, readiness 0-100 (optional),
-- description / lore, and for a Place its place_category ('real_life' = physical location, 'ethereal' = digital or
-- online space). place_category is only for Place cards.
-- Identity: member_key is the member's login key. No names, handles or emails are stored.
-- Read-only in the room: this migration adds no write route.

CREATE TABLE IF NOT EXISTS member_kingdom_cards (
  id              TEXT PRIMARY KEY,
  member_key      TEXT NOT NULL,             -- member login key
  card_id         TEXT NOT NULL,             -- Kingdom card id (for example from the catalog's kingdom-cards.json)
  card_type       TEXT NOT NULL CHECK (card_type IN ('item', 'place')),
  name            TEXT NOT NULL,
  nickname        TEXT,
  card_subtype    TEXT,                      -- the card's Type, for example knowledge, online, Public Building
  place_category  TEXT CHECK (place_category IS NULL OR place_category IN ('real_life', 'ethereal')),
  status          TEXT,
  readiness       INTEGER CHECK (readiness IS NULL OR (readiness BETWEEN 0 AND 100)),
  note            TEXT,                      -- description / lore / notes
  quantity        INTEGER CHECK (quantity IS NULL OR quantity >= 0),
  edition         TEXT,
  acquired_at     TEXT,                      -- ISO time, UTC
  track_status    TEXT NOT NULL DEFAULT 'tracked',
  created_at      TEXT NOT NULL,
  CHECK (card_type = 'place' OR place_category IS NULL)
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_member_kingdom_cards_member_card ON member_kingdom_cards(member_key, card_id);
CREATE INDEX IF NOT EXISTS idx_member_kingdom_cards_member_type ON member_kingdom_cards(member_key, card_type);
