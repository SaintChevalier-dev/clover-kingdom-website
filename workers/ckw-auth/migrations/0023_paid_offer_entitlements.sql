-- Paid offer entitlements and the owner-only delivery vault (2026-12-19).
-- Migration 0022 is reserved for catalogue kits. This file is additive and re-runnable.
-- offer_entitlements records a one-time paid order. status paid grants access; refunded or disputed
-- revokes it. stripe_session_id is unique so a webhook replay cannot write a second grant.
-- offer_delivery_vault holds the post-purchase delivery fields. Those values are written only by the
-- owner route and are never stored in public git.

CREATE TABLE IF NOT EXISTS offer_entitlements (
  id TEXT PRIMARY KEY,
  member_key TEXT NOT NULL,
  offer_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('paid', 'refunded', 'disputed')),
  stripe_session_id TEXT NOT NULL UNIQUE,
  stripe_payment_intent_id TEXT,
  amount_cents INTEGER,
  currency TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offer_entitlements_member ON offer_entitlements(member_key, offer_id, status);
CREATE INDEX IF NOT EXISTS idx_offer_entitlements_offer ON offer_entitlements(offer_id, status);
CREATE INDEX IF NOT EXISTS idx_offer_entitlements_pi ON offer_entitlements(stripe_payment_intent_id);

CREATE TABLE IF NOT EXISTS offer_delivery_vault (
  offer_id TEXT PRIMARY KEY,
  share_url TEXT NOT NULL,
  setup_notes TEXT,
  updated_by TEXT,
  updated_at TEXT NOT NULL
);
