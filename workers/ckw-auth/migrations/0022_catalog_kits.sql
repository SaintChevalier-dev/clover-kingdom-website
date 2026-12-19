-- Kits and room-conversion packs (2026-12-19). Named groups of approved community catalogue items
-- for a room or area of operation (studio, command room, workshop, and similar). Public reads show
-- approved kits and approved items only. Owner writes create, update, hide or delete a kit and
-- attach or remove items. Community items still link out to the seller; a kit never adds a Kingdom checkout.
CREATE TABLE IF NOT EXISTS catalog_kits (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  room_type TEXT NOT NULL,
  ability TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  created_by TEXT
);
CREATE INDEX IF NOT EXISTS idx_catalog_kits_status ON catalog_kits(status, updated_at);
CREATE INDEX IF NOT EXISTS idx_catalog_kits_slug ON catalog_kits(slug);
CREATE TABLE IF NOT EXISTS catalog_kit_items (
  kit_id TEXT NOT NULL,
  item_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  quantity INTEGER CHECK (quantity IS NULL OR (quantity >= 1 AND quantity <= 99)),
  note TEXT,
  PRIMARY KEY (kit_id, item_id)
);
CREATE INDEX IF NOT EXISTS idx_catalog_kit_items_kit ON catalog_kit_items(kit_id, sort_order);
CREATE INDEX IF NOT EXISTS idx_catalog_kit_items_item ON catalog_kit_items(item_id);
