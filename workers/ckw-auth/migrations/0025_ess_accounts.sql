-- Essence Tracks per-member accounts (2026-12-22 draft). Follows GCKI delta/ESSENCE_TRACKS_PLUMBING_BUILD_ORDER_2026-12-19.md step 3.
-- Additive and re-runnable: creates one new table and touches no existing table.
--
-- Two separate numbers per entity, never mixed, and neither is the top-bar chat-turn count
-- (CKW_ESSENCE.turns in the browser, member_essence turns on the server):
--   held_ess      held ESS. Whole integers. Sealed money-path events minus sealed redeem events for this entity.
--                 ESS is the operator-minted house unit, not UBI. Supply today: 0.
--   seat_essence  seat Essence / power level. Approved rubric points minus sealed drain events. Never counts as ESS supply.
--   tier          draft tier for seat_essence: Seed (0-9), Sprout (10-99), Leaf (100-499), Clover (500-1499), Four-Leaf (1500+).
--
-- member_key is the website login row (members.discord_id: Discord id, or the em:/gh: key for email and GitHub logins),
-- taken from the session cookie by GET /api/ess/me. mk is the ledger's MK# for the same person, when the publish step
-- (build order step 4) knows it. The ledger keys members by MK# only; this table is the auth-store copy it pushes to.
--
-- Nothing writes here from the website. No minting, transfers or redemptions happen in this Worker.
-- Applying this migration live waits for the operator's typed yes.
--
-- NUMBERING: staged as 0025 (drafted as 0024). Highest on main is 0023. Open PR #25 (member text color codes) adds
-- 0024_member_text_color.sql, and open PR #19 adds 0022_catalog_kits.sql, so 0025 avoids both. Rechecked 2026-12-25.

CREATE TABLE IF NOT EXISTS ess_accounts (
  member_key TEXT PRIMARY KEY,
  mk TEXT,
  etype TEXT NOT NULL DEFAULT 'member' CHECK (etype IN ('member', 'archetype', 'tek', 'item')),
  held_ess INTEGER NOT NULL DEFAULT 0,
  seat_essence INTEGER NOT NULL DEFAULT 0,
  tier TEXT NOT NULL DEFAULT 'Seed',
  ledger_generated TEXT,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ess_accounts_mk ON ess_accounts(mk) WHERE mk IS NOT NULL;
