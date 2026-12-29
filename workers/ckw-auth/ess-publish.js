// Essence ledger publish (draft 2026-12-22): build order GCKI delta/ESSENCE_TRACKS_PLUMBING_BUILD_ORDER_2026-12-19.md step 4,
// the auth-store part ("push internal to auth store"). Reads the sealed ESS ledger (ess-ledger.jsonl) and writes each
// mapped entity's held_ess and seat_essence into ess_accounts (migration 0025), which GET /api/ess/me reads.
//
// Operator only. Routes (index.js): POST /api/owner/ess/publish, POST /api/owner/ess/mk-map. Both need an owner session.
// It never mints, seals, redeems or transfers: it only copies numbers the ledger already holds under the sealed rules.
//
// Sealed rules applied here (ESS_LOCKS_SEALED 2026-12-08, ESS_LEDGER_FORMAT_V1 section 8, ledger/config.json locks-v1):
//   supply   = count of sealed money-path events, 1 ESS each. No pre-mint, no free issuance.
//   held_ess = an entity's sealed money-path events minus its sealed redeem events.
//   a money-path event counts only when: status "sealed", approved_by exactly the owner's seal name with a non-empty approval_ref,
//     kind one of sale-closed / product-shipped / unblock-sale / equivalent, and (sale-closed) exactly one sealed
//     revenue row linked to it. Owner test charges are refused by ess.js before a row is written, and the buyer flag is
//     not stored on the row, so the linked revenue row is the check available here.
//   seat_essence = approved + minted rubric points minus sealed drains (same as ess.js). Never ESS supply.
//   activity, token-burn, revenue rows, pending / queued / declined rows, and anything unsealed: 0.
//   Only member, archetype, tek and item rows exist; members are MK# only.
//   The GM "farmable" list (delta/ESS_REAL_AND_FARMABLE_NEXT_2026-12-22.md) is unsealed and is not read here.
//
// Fail closed: if the ledger breaks a sealed invariant, or a sealed-looking money-path row fails a seal check,
// nothing is written and the response lists the problems.
// Idempotent: the result is a full recompute from the ledger and the map, written as upserts plus zeroing of rows the
// ledger no longer supports. Running the same publish twice leaves the same numbers.

import { tierFor } from "./ess-me.js";

export const MP_KINDS = Object.freeze(["sale-closed", "product-shipped", "unblock-sale", "equivalent"]);
const ETYPES = ["member", "archetype", "tek", "item"];
const EVENT_KINDS = ["money-path", "activity", "token-burn", "drain", "revenue", "redeem"];

export function normMk(v) {
  if (typeof v !== "string") return null;
  const m = /^MK-?(\d{1,6})$/i.exec(v.trim());
  return m ? "MK" + m[1] : null;
}
const entityKey = (etype, who) => etype + "|" + (etype === "member" ? (normMk(who) || String(who)) : String(who));

// Parses ess-ledger.jsonl text. Returns { rows } or { error }.
export function parseLedger(text) {
  if (typeof text !== "string") return { error: "ledger_required" };
  const rows = [];
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l) continue;
    let r;
    try { r = JSON.parse(l); } catch (_) { return { error: "ledger_line_not_json", line: i + 1 }; }
    if (!r || typeof r !== "object" || Array.isArray(r)) return { error: "ledger_line_not_object", line: i + 1 };
    if (typeof r.id !== "string" || !r.id) return { error: "ledger_line_missing_id", line: i + 1 };
    rows.push(r);
  }
  return { rows };
}

// Highest rev per id is the current state (ledger format V1 section 2). Also checks rev order.
function latest(rows, problems) {
  const m = new Map(), seen = new Map();
  for (const r of rows) {
    const rev = Number.isInteger(r.rev) ? r.rev : 1;
    const prev = seen.get(r.id);
    if (prev ? rev !== prev + 1 : rev !== 1) problems.push(r.id + ": rev order broken");
    seen.set(r.id, rev);
    const cur = m.get(r.id);
    if (!cur || rev >= (Number.isInteger(cur.rev) ? cur.rev : 1)) m.set(r.id, r);
  }
  return [...m.values()];
}

const isRubric = (r) => !r.event;
const ownerSealed = (r) => r.status === "sealed" && r.approved_by === "Jacob" && typeof r.approval_ref === "string" && r.approval_ref.trim() !== "";

// Recomputes every entity from ledger rows. Returns { ok, problems, warnings, supply, redeemed, entities }.
export function computeLedger(rows) {
  const problems = [], warnings = [];
  const L = latest(rows, problems);
  for (const r of L) {
    if (!ETYPES.includes(r.etype)) problems.push(r.id + ": unknown etype");
    if (r.etype === "member" && !normMk(r.who)) problems.push(r.id + ": member is not MK#");
    if (!isRubric(r) && !EVENT_KINDS.includes(r.event)) problems.push(r.id + ": unknown event " + String(r.event));
    if (isRubric(r) && r.status === "minted") problems.push(r.id + ": point-minted row under locks-v1");
    if (r.event && r.status === "sealed" && r.approved_by !== "Jacob") problems.push(r.id + ": sealed without the owner seal");
  }
  const revenueBySale = new Map();
  for (const r of L) if (r.event === "revenue" && r.sale) revenueBySale.set(r.sale, (revenueBySale.get(r.sale) || []).concat([r]));

  const ents = new Map();
  const ent = (r) => {
    const k = entityKey(r.etype, r.who);
    if (!ents.has(k)) ents.set(k, { etype: r.etype, who: r.etype === "member" ? (normMk(r.who) || String(r.who)) : String(r.who), held_ess: 0, approved: 0, minted: 0, drain: 0, counted: [], skipped: [] });
    return ents.get(k);
  };
  let supply = 0, redeemed = 0;
  const usedRevenue = new Map();

  for (const r of L) {
    if (r.event === "revenue") continue; // backing only, never supply
    const e = ent(r);
    if (isRubric(r)) {
      const pts = Number.isInteger(r.points) ? r.points : 0;
      if (r.status === "approved") e.approved += pts;
      else if (r.status === "minted") e.minted += pts;
      continue;
    }
    if (r.event === "money-path") {
      if (r.status !== "sealed") { e.skipped.push({ id: r.id, why: "not sealed (" + String(r.status) + ")" }); continue; }
      if (!ownerSealed(r)) { problems.push(r.id + ": sealed money-path without Saint Chevalier's approval and ref"); continue; }
      if (!MP_KINDS.includes(r.kind)) { problems.push(r.id + ": sealed money-path with unknown kind " + String(r.kind)); continue; }
      if (r.buyer !== undefined && String(r.buyer).toLowerCase() !== "outside") { e.skipped.push({ id: r.id, why: "buyer is not outside" }); warnings.push(r.id + ": buyer is not outside; not counted"); continue; }
      if (r.kind === "sale-closed") {
        const revs = (revenueBySale.get(r.id) || []).filter((x) => x.status === "sealed");
        if (revs.length !== 1) { problems.push(r.id + ": sealed sale has " + revs.length + " sealed revenue rows (needs exactly 1)"); continue; }
      }
      supply += 1; e.held_ess += 1; e.counted.push(r.id);
      continue;
    }
    if (r.event === "redeem") {
      if (r.status !== "sealed") continue;
      if (!ownerSealed(r) || !["access", "service"].includes(r.for) || !r.revenue) { problems.push(r.id + ": bad redemption"); continue; }
      usedRevenue.set(r.revenue, (usedRevenue.get(r.revenue) || 0) + 1);
      redeemed += 1; e.held_ess -= 1;
      continue;
    }
    if (r.event === "drain") {
      if (r.status === "sealed" && ownerSealed(r)) e.drain += Math.abs(Number.isInteger(r.points) ? r.points : 0);
      continue;
    }
    // activity, token-burn: logged only, mint 0.
  }
  for (const [rev, n] of usedRevenue) if (n > 1) problems.push("revenue " + rev + " backs " + n + " redemptions");

  const entities = [...ents.values()].map((e) => {
    const seat = e.approved + e.minted - e.drain;
    if (e.held_ess < 0) problems.push(e.who + ": negative held ESS");
    return { etype: e.etype, who: e.who, held_ess: e.held_ess, seat_essence: seat, tier: tierFor(seat), counted: e.counted, skipped: e.skipped };
  }).sort((a, b) => a.who.localeCompare(b.who));
  const heldSum = entities.reduce((s, e) => s + e.held_ess, 0);
  if (heldSum + redeemed !== supply) problems.push("held + redeemed (" + heldSum + " + " + redeemed + ") != supply " + supply);
  return { ok: problems.length === 0, problems, warnings, supply, redeemed, heldSum, entities };
}

const missing = (err, table) => new RegExp("no such table:\\s*" + table, "i").test(String((err && err.message) || err));

async function readMap(env) {
  try {
    const r = await env.DB.prepare("SELECT mk, member_key FROM ess_mk_map").all();
    return { rows: (r && r.results) || [] };
  } catch (err) {
    if (missing(err, "ess_mk_map")) return { error: "map_table_missing" };
    throw err;
  }
}

// Linked login keys (member_aliases): a person can sign in through Discord, email or GitHub. GET /api/ess/me reads the
// session's own login key, so every linked key of a mapped login gets the same numbers.
async function linkedKeys(env, key) {
  try {
    const r = await env.DB.prepare("SELECT member_key, alias_key FROM member_aliases WHERE member_key = ? OR alias_key = ?").bind(key, key).all();
    const out = new Set();
    for (const x of (r && r.results) || []) { if (x.member_key) out.add(x.member_key); if (x.alias_key) out.add(x.alias_key); }
    out.delete(key);
    return [...out];
  } catch (err) {
    if (/no such table/i.test(String((err && err.message) || err))) return [];
    throw err;
  }
}

// body: { ledger: "<ess-ledger.jsonl text>", generated?: "<ledger export time>", dryRun?: true }
export async function publishLedger(env, body, nowIso) {
  const parsed = parseLedger(body.ledger);
  if (parsed.error) return { status: 400, out: { ok: false, error: parsed.error, line: parsed.line } };
  const calc = computeLedger(parsed.rows);
  const map = await readMap(env);
  if (map.error) return { status: 503, out: { ok: false, error: map.error } };
  const mkToKey = new Map(map.rows.map((m) => [normMk(m.mk) || m.mk, m.member_key]));

  const targets = new Map(); // member_key -> row to write
  const unmappedMembers = [], unmappedEntities = [];
  for (const e of calc.entities) {
    if (e.etype !== "member") { unmappedEntities.push({ etype: e.etype, who: e.who, held_ess: e.held_ess, seat_essence: e.seat_essence }); continue; }
    const key = mkToKey.get(e.who);
    if (!key) { unmappedMembers.push({ mk: e.who, held_ess: e.held_ess, seat_essence: e.seat_essence }); continue; }
    const keys = [key, ...(await linkedKeys(env, key))];
    for (const k of keys) {
      if (targets.has(k) && targets.get(k).owner_mk !== e.who) return { status: 409, out: { ok: false, error: "linked_login_maps_to_two_mk", member_key: k } };
      targets.set(k, { member_key: k, mk: k === key ? e.who : null, owner_mk: e.who, held_ess: e.held_ess, seat_essence: e.seat_essence, tier: e.tier });
    }
  }
  const summary = {
    ok: calc.ok, supply: calc.supply, redeemed: calc.redeemed, heldSum: calc.heldSum,
    problems: calc.problems, warnings: calc.warnings,
    entities: calc.entities.map(({ counted, skipped, ...e }) => ({ ...e, countedEvents: counted.length })),
    mapped: [...targets.values()].map(({ owner_mk, ...t }) => t), unmappedMembers, unmappedEntities,
  };
  if (!calc.ok) return { status: 422, out: { ...summary, written: false, error: "ledger_failed_sealed_checks" } };
  if (body.dryRun === true) return { status: 200, out: { ...summary, dryRun: true, written: false } };

  const generated = typeof body.generated === "string" ? body.generated.slice(0, 40) : null;
  const at = nowIso();
  let existing = [];
  try {
    const r = await env.DB.prepare("SELECT member_key, mk, held_ess, seat_essence, tier FROM ess_accounts").all();
    existing = (r && r.results) || [];
  } catch (err) {
    if (missing(err, "ess_accounts")) return { status: 503, out: { ok: false, error: "ess_accounts_table_missing" } };
    throw err;
  }
  const stmts = [];
  for (const t of targets.values()) {
    stmts.push(env.DB.prepare(
      "INSERT INTO ess_accounts (member_key, mk, etype, held_ess, seat_essence, tier, ledger_generated, updated_at) VALUES (?, ?, 'member', ?, ?, ?, ?, ?) " +
      "ON CONFLICT(member_key) DO UPDATE SET mk = excluded.mk, etype = 'member', held_ess = excluded.held_ess, seat_essence = excluded.seat_essence, " +
      "tier = excluded.tier, ledger_generated = excluded.ledger_generated, updated_at = excluded.updated_at"
    ).bind(t.member_key, t.mk, t.held_ess, t.seat_essence, t.tier, generated, at));
  }
  let zeroed = 0;
  for (const row of existing) {
    if (targets.has(row.member_key)) continue;
    if (row.held_ess === 0 && row.seat_essence === 0 && row.tier === "Seed") continue;
    zeroed++;
    stmts.push(env.DB.prepare("UPDATE ess_accounts SET held_ess = 0, seat_essence = 0, tier = 'Seed', ledger_generated = ?, updated_at = ? WHERE member_key = ?").bind(generated, at, row.member_key));
  }
  if (stmts.length) {
    if (typeof env.DB.batch === "function") await env.DB.batch(stmts);
    else for (const s of stmts) await s.run();
  }
  return { status: 200, out: { ...summary, written: true, rowsWritten: targets.size, rowsZeroed: zeroed } };
}

// body: { mk: "MK0007", member_key: "<website login key>" | null, ref?: "<where the real record is>" }
// member_key null removes the link. Operator only (checked by the route).
export async function setMkMap(env, actor, body, nowIso) {
  const mk = normMk(body.mk);
  if (!mk) return { status: 400, out: { ok: false, error: "bad_mk" } };
  try {
    if (body.member_key === null) {
      const r = await env.DB.prepare("DELETE FROM ess_mk_map WHERE mk = ?").bind(mk).run();
      return { status: 200, out: { ok: true, mk, removed: !!(r && r.meta && r.meta.changes) } };
    }
    const key = typeof body.member_key === "string" ? body.member_key.trim() : "";
    if (!key || key.length > 120 || /\s/.test(key)) return { status: 400, out: { ok: false, error: "bad_member_key" } };
    const clash = await env.DB.prepare("SELECT mk FROM ess_mk_map WHERE member_key = ? AND mk <> ?").bind(key, mk).first();
    if (clash) return { status: 409, out: { ok: false, error: "member_key_already_mapped", mk: clash.mk } };
    const ref = typeof body.ref === "string" ? body.ref.slice(0, 200) : null;
    await env.DB.prepare(
      "INSERT INTO ess_mk_map (mk, member_key, recorded_by, recorded_ref, updated_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(mk) DO UPDATE SET member_key = excluded.member_key, recorded_by = excluded.recorded_by, recorded_ref = excluded.recorded_ref, updated_at = excluded.updated_at"
    ).bind(mk, key, actor, ref, nowIso()).run();
    return { status: 200, out: { ok: true, mk, member_key: key } };
  } catch (err) {
    if (missing(err, "ess_mk_map")) return { status: 503, out: { ok: false, error: "map_table_missing" } };
    throw err;
  }
}
