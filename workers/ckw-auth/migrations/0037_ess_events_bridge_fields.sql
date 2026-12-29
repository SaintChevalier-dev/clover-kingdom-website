-- ESS bridge fields for ess_events (Step 1 of the ESS operational upgrade, local draft 2026-12-29).
-- Adds DRAGON's ledger-bridge fields to ess_events (migration 0027) without touching any existing row:
--   participant_type  'human' | 'si_archetype' (default 'human')
--   seat_id           official SI archetype seat slug for si_archetype rows (NULL otherwise)
--   asset_class       'CKE_standing' | 'ESS_redeemable', GENERATED from unit, so off-chain CKE standing can never be
--                     written as redeemable ESS (a generated column cannot be set by any INSERT)
--   pillar            'mind_intel' | 'kingdom_work' | 'physical_health' | 'paid_sale' (NULL until recorded)
--   row_sha256        deterministic manifest hash for HEALER / DRAGON reconciliation (NULL until written)
--
-- Why generated for asset_class: ess_events is append-only (ess_events_no_update refuses every UPDATE), so a stored
-- column could never be backfilled on the existing rows. A VIRTUAL generated column is computed on read for old and
-- new rows alike.
--
-- Additive: ALTER TABLE ADD COLUMN only. No existing column, index, row or trigger is changed or dropped.
-- Existing INSERT statements list their columns, so they keep working and get the defaults.
-- Append-only triggers still refuse UPDATE and DELETE after this migration.
-- Not re-runnable (ADD COLUMN fails if the column already exists); wrangler records applied migrations.
-- NUMBERING: 0037. main has 0036_tribe_manager_inbox_and_si_claims.sql as its highest. Checked 2026-12-29.
-- Applying this migration live waits for Saint Chevalier's typed yes.

ALTER TABLE ess_events ADD COLUMN participant_type TEXT NOT NULL DEFAULT 'human'
  CHECK (participant_type IN ('human', 'si_archetype'));
ALTER TABLE ess_events ADD COLUMN seat_id TEXT;
ALTER TABLE ess_events ADD COLUMN pillar TEXT
  CHECK (pillar IS NULL OR pillar IN ('mind_intel', 'kingdom_work', 'physical_health', 'paid_sale'));
ALTER TABLE ess_events ADD COLUMN row_sha256 TEXT;
ALTER TABLE ess_events ADD COLUMN asset_class TEXT GENERATED ALWAYS AS (
  CASE WHEN unit = 'ESS' THEN 'ESS_redeemable' ELSE 'CKE_standing' END
) VIRTUAL;

CREATE INDEX IF NOT EXISTS idx_ess_events_seat ON ess_events(seat_id) WHERE seat_id IS NOT NULL;
