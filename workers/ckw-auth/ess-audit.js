// Read-only HEALER / owner ESS audit (Step 1 of the ESS operational upgrade, local draft 2026-12-29).
// Route (index.js): GET /api/owner/ess/audit. Owner session only (401 signed out, 403 signed in but not the owner).
// SELECT statements only: it never inserts, updates, deletes, seals, mints or publishes anything.
// Returns counts and flags only: no MK#s, login keys, emails, Stripe ids or row contents.
// Missing tables or missing bridge columns (migration 0037 not applied) are reported, never thrown.

export const ESS_EXPECTED_TRIGGERS = Object.freeze([
  "ess_events_no_update",
  "ess_events_no_delete",
  "ess_events_supply_only_when_sealed",
  "ess_events_pending_zero",
  "ess_events_cke_zero_ess",
]);
export const ESS_BRIDGE_COLUMNS = Object.freeze(["participant_type", "seat_id", "asset_class", "pillar", "row_sha256"]);
export const STRIPE_REFUND_DISPUTE_TYPES = Object.freeze([
  "charge.refunded",
  "charge.dispute.created",
  "charge.dispute.closed",
  "charge.dispute.updated",
  "dispute.created",
]);

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

async function all(env, sql, binds = []) {
  const st = env.DB.prepare(sql);
  const r = await (binds.length ? st.bind(...binds) : st).all();
  return (r && r.results) || [];
}
async function one(env, sql, binds = []) {
  const rows = await all(env, sql, binds);
  return rows[0] || null;
}
async function tableExists(env, name) {
  const r = await one(env, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?", [name]);
  return !!r;
}

async function columnsOf(env, table) {
  // table_xinfo lists generated (hidden) columns too; table_info does not.
  const rows = await all(env, "SELECT name FROM pragma_table_xinfo(?)", [table]);
  return new Set(rows.map((r) => r.name));
}

function groupCount(rows, key) {
  const out = {};
  for (const r of rows) out[String(r[key])] = n(r.n);
  return out;
}

export async function essAudit(env, now = () => new Date().toISOString()) {
  const out = {
    ok: true,
    read_only: true,
    generated_at: now(),
    tables: {},
    triggers: { expected: [...ESS_EXPECTED_TRIGGERS], present: [], missing: [], ok: false },
    bridge_columns: { expected: [...ESS_BRIDGE_COLUMNS], present: [], missing: [], migration_0037_applied: false },
    counts: { ess_accounts: 0, ess_mk_map: 0, ess_events: 0, by_unit: {}, by_status: {}, by_asset_class: {}, by_participant_type: {} },
    unassigned_events: 0,
    duplicates: { stripe_event_id_groups: 0, sale_ref_groups: 0, idem_key_groups: 0, ok: true },
    refunds_disputes: { stripe_refund_dispute_events: 0, ess_refund_reversal_rows: 0, without_reversal: 0, flag: false, note: "" },
    totals: { proposed_cke: 0, sealed_cke: 0, held_ess: 0, sealed_ess_delta: 0 },
    manifest: { rows_with_row_sha256: 0, rows_missing_row_sha256: 0 },
    flags: [],
  };

  for (const t of ["ess_events", "ess_accounts", "ess_mk_map", "stripe_events"]) out.tables[t] = await tableExists(env, t);

  if (out.tables.ess_accounts) {
    const r = await one(env, "SELECT COUNT(*) AS n, COALESCE(SUM(held_ess), 0) AS held FROM ess_accounts");
    out.counts.ess_accounts = n(r && r.n);
    out.totals.held_ess = n(r && r.held);
  }
  if (out.tables.ess_mk_map) {
    const r = await one(env, "SELECT COUNT(*) AS n FROM ess_mk_map");
    out.counts.ess_mk_map = n(r && r.n);
  }

  if (out.tables.ess_events) {
    const trig = await all(env, "SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'ess_events'");
    const have = new Set(trig.map((t) => t.name));
    out.triggers.present = ESS_EXPECTED_TRIGGERS.filter((t) => have.has(t));
    out.triggers.missing = ESS_EXPECTED_TRIGGERS.filter((t) => !have.has(t));
    out.triggers.ok = out.triggers.missing.length === 0;

    const cols = await columnsOf(env, "ess_events");
    out.bridge_columns.present = ESS_BRIDGE_COLUMNS.filter((c) => cols.has(c));
    out.bridge_columns.missing = ESS_BRIDGE_COLUMNS.filter((c) => !cols.has(c));
    out.bridge_columns.migration_0037_applied = out.bridge_columns.missing.length === 0;

    const total = await one(env, "SELECT COUNT(*) AS n FROM ess_events");
    out.counts.ess_events = n(total && total.n);
    out.counts.by_unit = groupCount(await all(env, "SELECT unit, COUNT(*) AS n FROM ess_events GROUP BY unit"), "unit");
    out.counts.by_status = groupCount(await all(env, "SELECT status, COUNT(*) AS n FROM ess_events GROUP BY status"), "status");
    if (cols.has("asset_class")) {
      out.counts.by_asset_class = groupCount(await all(env, "SELECT asset_class, COUNT(*) AS n FROM ess_events GROUP BY asset_class"), "asset_class");
    } else {
      // Before 0037: asset_class is derived from unit the same way the generated column will derive it.
      for (const [u, c] of Object.entries(out.counts.by_unit)) out.counts.by_asset_class[u === "ESS" ? "ESS_redeemable" : "CKE_standing"] = c;
    }
    if (cols.has("participant_type")) {
      out.counts.by_participant_type = groupCount(await all(env, "SELECT participant_type, COUNT(*) AS n FROM ess_events GROUP BY participant_type"), "participant_type");
    }

    const unassignedSql = cols.has("seat_id")
      ? "SELECT COUNT(*) AS n FROM ess_events WHERE mk IS NULL AND seat_id IS NULL"
      : "SELECT COUNT(*) AS n FROM ess_events WHERE mk IS NULL";
    out.unassigned_events = n((await one(env, unassignedSql) || {}).n);

    const dup = async (col, extra = "") => n((await one(env,
      "SELECT COUNT(*) AS n FROM (SELECT " + col + " FROM ess_events WHERE " + col + " IS NOT NULL" + extra + " GROUP BY " + col + " HAVING COUNT(*) > 1)") || {}).n);
    out.duplicates.stripe_event_id_groups = await dup("stripe_event_id");
    out.duplicates.sale_ref_groups = await dup("stripe_ref", " AND event_kind = 'sale_observed'");
    out.duplicates.idem_key_groups = await dup("idem_key");
    out.duplicates.ok = out.duplicates.stripe_event_id_groups === 0 && out.duplicates.sale_ref_groups === 0 && out.duplicates.idem_key_groups === 0;

    const tot = await one(env,
      "SELECT " +
      "COALESCE(SUM(CASE WHEN unit = 'CKE' AND status <> 'declined' THEN cke_delta ELSE 0 END), 0) AS proposed_cke, " +
      "COALESCE(SUM(CASE WHEN unit = 'CKE' AND status = 'sealed' THEN cke_delta ELSE 0 END), 0) AS sealed_cke, " +
      "COALESCE(SUM(CASE WHEN status = 'sealed' AND event_kind = 'seal_recorded' THEN ess_delta ELSE 0 END), 0) AS sealed_ess " +
      "FROM ess_events");
    out.totals.proposed_cke = n(tot && tot.proposed_cke);
    out.totals.sealed_cke = n(tot && tot.sealed_cke);
    out.totals.sealed_ess_delta = n(tot && tot.sealed_ess);

    if (cols.has("row_sha256")) {
      const m = await one(env, "SELECT COALESCE(SUM(CASE WHEN row_sha256 IS NOT NULL THEN 1 ELSE 0 END), 0) AS has_hash FROM ess_events");
      out.manifest.rows_with_row_sha256 = n(m && m.has_hash);
      out.manifest.rows_missing_row_sha256 = out.counts.ess_events - out.manifest.rows_with_row_sha256;
    } else {
      out.manifest.rows_missing_row_sha256 = out.counts.ess_events;
    }

    const rev = await one(env, "SELECT COUNT(*) AS n FROM ess_events WHERE event_kind = 'refund_observed' OR status = 'refunded'");
    out.refunds_disputes.ess_refund_reversal_rows = n(rev && rev.n);
  } else {
    out.triggers.missing = [...ESS_EXPECTED_TRIGGERS];
    out.bridge_columns.missing = [...ESS_BRIDGE_COLUMNS];
  }

  if (out.tables.stripe_events) {
    const marks = STRIPE_REFUND_DISPUTE_TYPES.map(() => "?").join(", ");
    const r = await one(env, "SELECT COUNT(*) AS n FROM stripe_events WHERE type IN (" + marks + ")", [...STRIPE_REFUND_DISPUTE_TYPES]);
    out.refunds_disputes.stripe_refund_dispute_events = n(r && r.n);
  }
  out.refunds_disputes.without_reversal = Math.max(0, out.refunds_disputes.stripe_refund_dispute_events - out.refunds_disputes.ess_refund_reversal_rows);
  out.refunds_disputes.flag = out.refunds_disputes.without_reversal > 0;
  out.refunds_disputes.note = "Count-level check: Stripe refund/dispute events recorded in stripe_events versus ess_events refund reversal rows. Refunds are not yet written to ess_events, so any Stripe refund or dispute shows here until reversal rows exist.";

  if (!out.tables.ess_events) out.flags.push("ess_events_table_missing");
  if (out.triggers.missing.length) out.flags.push("append_only_triggers_missing");
  if (out.tables.ess_events && out.bridge_columns.missing.length) out.flags.push("bridge_columns_missing_migration_0037");
  if (out.unassigned_events > 0) out.flags.push("unassigned_events");
  if (!out.duplicates.ok) out.flags.push("duplicate_stripe_events_or_sales");
  if (out.refunds_disputes.flag) out.flags.push("refunds_or_disputes_without_reversal");
  if (out.totals.held_ess !== out.totals.sealed_ess_delta) out.flags.push("held_ess_differs_from_sealed_ess_delta");
  return out;
}
