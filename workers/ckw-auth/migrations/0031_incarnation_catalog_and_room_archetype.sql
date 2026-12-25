-- 0031: INCARNATION debut groundwork. A schema update (a numbered schema/table update that lays the foundation
-- for the automatic Clover Kingdom catalog and the Member-Built Room SI archetype; it moves no data and no sites).
--
-- STAGED DRAFT. DO NOT MERGE, apply schema update 0031, or deploy without the Owner's typed yes.
-- This file is not applied to the live ckw-members D1 by this branch. The Worker code on this branch tolerates
-- 0031 not being applied: the catalog hook skips quietly, and a room request that names si_archetype_id is
-- answered 503 archetype_unavailable. Room requests that do not name it behave exactly as before.
--
-- 1. ckw_catalog_items: one row per Clover Kingdom catalog item, from either debut loop.
--    origin_type 'sage_purchase'       = a paid members-only item checkout (schema update 0029, ckw_orders).
--    origin_type 'member_room_created' = an item created inside a Member-Built Room (schema update 0030).
--    Only paid orders enter from checkout. Items stay personal (world_visibility 'private_cave') until the Owner
--    approves them for everyone; nothing here can set 'public_webverse'.
--    category and reference_image_url stay 'TBD' until real intel or art exists; no art is invented.
--    Add only: rows are parked (incarnation_status 'parked'), never deleted.
-- 2. member_rooms.si_archetype_id: optional INCARNATION Permanence Registry avatar record id (avatar.<slug>)
--    of the SI archetype the room's own Member assigns to the room. NULL until assigned.

CREATE TABLE IF NOT EXISTS ckw_catalog_items (
  ck_catalog_id       TEXT PRIMARY KEY,          -- ckc_ + first 24 hex of SHA-256(origin_type + LF + origin_key + LF + item_sku)
  origin_type         TEXT NOT NULL CHECK (origin_type IN ('sage_purchase', 'member_room_created')),
  order_id            TEXT,                      -- ckw_orders.id for sage_purchase
  room_id             TEXT,                      -- member_rooms.room_id for member_room_created
  owner_member_id     TEXT NOT NULL,             -- member login key. Never a guest.
  item_sku            TEXT NOT NULL,
  title               TEXT NOT NULL,
  category            TEXT NOT NULL DEFAULT 'TBD' CHECK (category IN ('avatar', 'clothing', 'armor', 'weapon', 'planet', 'place_vibe', 'prop', 'TBD')),
  reference_image_url TEXT NOT NULL DEFAULT 'TBD',
  provenance_sha256   TEXT NOT NULL,
  world_visibility    TEXT NOT NULL DEFAULT 'private_cave' CHECK (world_visibility IN ('private_cave', 'member_room', 'public_webverse')),
  incarnation_status  TEXT NOT NULL DEFAULT 'cataloged' CHECK (incarnation_status IN ('cataloged', 'generation_queued', 'generated', 'placed', 'parked')),
  created_at          TEXT NOT NULL,
  CHECK (
    (origin_type = 'sage_purchase' AND order_id IS NOT NULL AND room_id IS NULL) OR
    (origin_type = 'member_room_created' AND room_id IS NOT NULL AND order_id IS NULL)
  ),
  CHECK (world_visibility <> 'public_webverse')   -- public placement needs a later Owner-approved schema update
);

-- One catalog item per paid order, so a webhook redelivery never makes a second row.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ckw_catalog_order ON ckw_catalog_items(order_id) WHERE order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ckw_catalog_room ON ckw_catalog_items(room_id) WHERE room_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ckw_catalog_owner ON ckw_catalog_items(owner_member_id, created_at);

CREATE TRIGGER IF NOT EXISTS ckw_catalog_items_no_delete BEFORE DELETE ON ckw_catalog_items
BEGIN SELECT RAISE(ABORT, 'catalog items are parked, never deleted'); END;

-- Provenance is immutable once written.
CREATE TRIGGER IF NOT EXISTS ckw_catalog_items_provenance_fixed BEFORE UPDATE OF provenance_sha256, ck_catalog_id, origin_type, order_id, room_id, owner_member_id ON ckw_catalog_items
BEGIN SELECT RAISE(ABORT, 'catalog provenance is immutable'); END;

ALTER TABLE member_rooms ADD COLUMN si_archetype_id TEXT;
