-- Essence ledger publish: explicit MK# -> website login key map (2026-12-22 draft, build order 2026-12-19 step 4).
-- Additive and re-runnable: creates one new table and touches no existing table.
--
-- The ESS ledger keys members by MK# only (MK0007). The website keys a login by its login row
-- (members.discord_id: a Discord id, or the em:/gh: key for email and GitHub logins). No recorded intel ties an MK#
-- to a website login key today (the box copy of mk_map.json is empty, {}), so this table starts EMPTY and is filled
-- only by the operator (Saint Chevalier), one row per real record. Nothing here is guessed.
--
-- mk          ledger MK#, normalized to MK + digits (MK0007). The older MK-0007 spelling is accepted and normalized.
-- member_key  the website login row this MK# belongs to.
-- recorded_by who recorded the link (operator login key), recorded_ref where the real record is, updated_at when.
--
-- NUMBERING: staged as 0026 (drafted as 0025), right after 0025_ess_accounts.sql (step 3). Open PR #25 adds
-- 0024_member_text_color.sql and open PR #19 adds 0022_catalog_kits.sql, so 0025 and 0026 avoid both. Rechecked 2026-12-25.
-- Applying this migration live waits for the operator's typed yes.

CREATE TABLE IF NOT EXISTS ess_mk_map (
  mk TEXT PRIMARY KEY,
  member_key TEXT NOT NULL UNIQUE,
  recorded_by TEXT,
  recorded_ref TEXT,
  updated_at TEXT NOT NULL
);
