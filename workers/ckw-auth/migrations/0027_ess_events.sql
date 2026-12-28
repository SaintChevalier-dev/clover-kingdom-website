-- Essence event ledger (2026-12-25, DRAGON). Migration 0027.
-- Permanent, append-only record of every Essence-related event:
--   * off-chain CKE points: contributions, quest completions, playtests, intel captures,
--     preference logs, real-life work (unit 'CKE', status 'logged', ess_delta 0)
--   * verified Stripe sales seen by the pending-sale webhook (unit 'ESS', status 'pending_seal', ess_delta 0)
--   * refunds, declines, and Saint Chevalier-sealed ledger copies (a status change is a NEW row that points back via refers_to)
--
-- LOCKS (Saint Chevalier, sealed 2026-12-08, locks-v1): live ESS supply stays 0. No webhook and no activity event can add
-- supply. ess_delta may be non-zero ONLY on a 'seal_recorded' row copied from the Kingdom ledger by the operator
-- after Saint Chevalier's typed yes. Supply is still counted from the Kingdom ledger, not from this table.
-- CKE is the off-chain point unit; ESS is the minted asset once custom minting and legal/tax rails are ready.
--
-- No buyer name, email, card, or address is stored. buyer_class is only outside / owner / unknown.
-- Additive and re-runnable: creates one new table, its indexes and triggers. Touches no existing table.
-- Applying this migration live waits for Saint Chevalier's typed yes.
--
-- NUMBERING: 0027. main has 0025_ess_accounts and 0026_ess_mk_map (PR #32). Open PR #25 holds 0024 and open PR #19
-- holds 0022. Checked 2026-12-25: no branch or open PR has 0027 or higher.

CREATE TABLE IF NOT EXISTS ess_events (
  id              TEXT PRIMARY KEY,
  recorded_at     TEXT NOT NULL,               -- ISO time, UTC
  source          TEXT NOT NULL CHECK (source IN ('stripe_webhook', 'ledger', 'operator', 'activity')),
  event_kind      TEXT NOT NULL CHECK (event_kind IN (
                    'sale_observed',
                    'refund_observed',
                    'contribution',
                    'quest_completion',
                    'playtest',
                    'intel_capture',
                    'preference_log',
                    'real_life_work',
                    'activity',
                    'token_burn',
                    'seal_recorded',
                    'declined'
                  )),
  status          TEXT NOT NULL CHECK (status IN ('pending_seal', 'sealed', 'declined', 'refunded', 'logged')),
  unit            TEXT NOT NULL DEFAULT 'CKE' CHECK (unit IN ('CKE', 'ESS')),
  refers_to       TEXT,                        -- earlier ess_events.id this row updates (append-only chain)
  mk              TEXT,                        -- MK# only, never a personal name
  door            TEXT,                        -- offer slug: sme-pack, book, spark, guided, done-for-you, roster, membership, grok-bot-*
  amount_cents    INTEGER,
  currency        TEXT,
  livemode        INTEGER CHECK (livemode IN (0, 1)),
  buyer_class     TEXT NOT NULL DEFAULT 'unknown' CHECK (buyer_class IN ('outside', 'owner', 'unknown')),
  stripe_event_id TEXT,                        -- evt_... idempotency key
  stripe_ref      TEXT,                        -- checkout session id (internal reference only)
  ledger_event_id TEXT,                        -- Kingdom ledger row id, only after Saint Chevalier seals
  cke_delta       INTEGER NOT NULL DEFAULT 0,  -- off-chain CKE points for this event
  ess_delta       INTEGER NOT NULL DEFAULT 0 CHECK (ess_delta IN (0, 1, -1)),
  idem_key        TEXT,                        -- idempotency key for non-Stripe events (activity logs)
  note            TEXT
);

-- One Stripe event is recorded once, even if Stripe retries it.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ess_events_stripe_event ON ess_events(stripe_event_id) WHERE stripe_event_id IS NOT NULL;
-- One checkout session is recorded as a sale once, even if completed and async_payment_succeeded both arrive.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ess_events_sale_ref ON ess_events(stripe_ref) WHERE stripe_ref IS NOT NULL AND event_kind = 'sale_observed';
-- One activity log per idempotency key.
CREATE UNIQUE INDEX IF NOT EXISTS idx_ess_events_idem ON ess_events(idem_key) WHERE idem_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ess_events_status ON ess_events(status, recorded_at);
CREATE INDEX IF NOT EXISTS idx_ess_events_mk ON ess_events(mk) WHERE mk IS NOT NULL;

-- Append-only: refuse edits and deletes.
CREATE TRIGGER IF NOT EXISTS ess_events_no_update BEFORE UPDATE ON ess_events
BEGIN SELECT RAISE(ABORT, 'ess_events is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ess_events_no_delete BEFORE DELETE ON ess_events
BEGIN SELECT RAISE(ABORT, 'ess_events is append-only'); END;

-- Only a sealed money-path row copied from the ledger may carry ESS supply.
CREATE TRIGGER IF NOT EXISTS ess_events_supply_only_when_sealed BEFORE INSERT ON ess_events
WHEN NEW.ess_delta <> 0 AND NOT (NEW.status = 'sealed' AND NEW.event_kind = 'seal_recorded' AND NEW.source = 'ledger' AND NEW.ledger_event_id IS NOT NULL)
BEGIN SELECT RAISE(ABORT, 'only a Saint Chevalier-sealed ledger money-path event adds ESS supply'); END;

-- A pending sale never carries supply, and a test-mode payment is never pending for seal.
CREATE TRIGGER IF NOT EXISTS ess_events_pending_zero BEFORE INSERT ON ess_events
WHEN NEW.status = 'pending_seal' AND (NEW.ess_delta <> 0 OR NEW.cke_delta <> 0 OR NEW.livemode IS NOT 1 OR NEW.unit <> 'ESS')
BEGIN SELECT RAISE(ABORT, 'pending rows add no supply and must be live mode'); END;

-- Activity (CKE) never carries ESS supply.
CREATE TRIGGER IF NOT EXISTS ess_events_cke_zero_ess BEFORE INSERT ON ess_events
WHEN NEW.unit = 'CKE' AND NEW.ess_delta <> 0
BEGIN SELECT RAISE(ABORT, 'CKE activity never adds ESS supply'); END;
