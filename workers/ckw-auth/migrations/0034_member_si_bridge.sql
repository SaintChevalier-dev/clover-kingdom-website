-- 0034: Member external-AI room bridge (VRA-72, 2026-12-29). STAGED ONLY: not applied to the live ckw-members D1.
-- Until applied, the /api/member/si-keys and /api/room-bridge routes answer 503 si_bridge_unavailable (fail closed).
-- NUMBERING: origin/main ends at 0032. The unmerged VRA-70 branch (vra70-sage-www-shopping) already uses
-- 0033_member_purchase_orders.sql, so this file takes 0034 to avoid a collision when both merge.
-- Add only: keys are revoked (revoked_at), never deleted.
--
-- member_si_keys: one Member-bound SI Seat Key per row. Only the SHA-256 hash of the bearer key is stored; the
-- plaintext key is returned once at mint time and never again. The key carries the owning Member's exact rank,
-- re-checked on every request, and can only read/post in its allowed rooms.
CREATE TABLE IF NOT EXISTS member_si_keys (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  si_name TEXT NOT NULL CHECK (length(si_name) BETWEEN 1 AND 40),
  key_hash TEXT NOT NULL UNIQUE,
  key_prefix TEXT NOT NULL,
  allowed_rooms TEXT NOT NULL DEFAULT '["room1","valhalla","round-table"]',
  revoked_at TEXT,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE INDEX IF NOT EXISTS member_si_keys_user ON member_si_keys(user_id, revoked_at);

-- room_si_messages: messages a Member's external SI posted into one room through the bridge, always attributed.
CREATE TABLE IF NOT EXISTS room_si_messages (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  member_badge TEXT NOT NULL,
  si_name TEXT NOT NULL,
  room TEXT NOT NULL CHECK (room IN ('room1', 'valhalla', 'round-table')),
  topic TEXT,
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS room_si_messages_room_created ON room_si_messages(room, created_at DESC);
CREATE INDEX IF NOT EXISTS room_si_messages_user_created ON room_si_messages(user_id, created_at DESC);
