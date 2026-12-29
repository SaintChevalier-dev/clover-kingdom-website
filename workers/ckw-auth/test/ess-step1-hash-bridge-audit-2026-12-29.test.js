// Step 1 of the ESS operational upgrade (local draft 2026-12-29). Real SQLite with the migrations as written.
// Covers: (a) the hashed email login key em:<sha256> on Stripe pending_seal, with the legacy plain spelling still
// working, (b) migration 0037 bridge columns compatible with the append-only triggers, (c) the read-only owner /
// HEALER ESS audit endpoint. Stripe is mocked: no network, no live D1, no real charge. Emails and MK#s are test-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { handleWebhook } from "../billing.js";
import { mkForPendingSale, emailLoginKey, ESS_DOORS_BY_PAYMENT_LINK } from "../ess-pending-sale.js";
import { essAudit, ESS_EXPECTED_TRIGGERS } from "../ess-audit.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const LINK = Object.fromEntries(Object.entries(ESS_DOORS_BY_PAYMENT_LINK).map(([k, v]) => [v, k]));
const M37 = "0037_ess_events_bridge_fields.sql";

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
}

function makeEnv({ bridge = true, stripeEvents = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql", "0023_paid_offer_entitlements.sql"]) db.exec(mig(f));
  db.exec(mig("0025_ess_accounts.sql"));
  db.exec(mig("0026_ess_mk_map.sql"));
  db.exec(mig("0027_ess_events.sql"));
  if (bridge) db.exec(mig(M37));
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "off",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1", STRIPE_WEBHOOK_SECRET_LIVE: "whsec_live_dummy" };
  return { db, env, stripeEvents };
}

async function addLogin(db, id) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login", t, t, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const account = (db, key, mk, held = 0) => db.prepare("INSERT INTO ess_accounts (member_key, mk, held_ess, seat_essence, tier, ledger_generated, updated_at) VALUES (?, ?, ?, 0, 'Seed', NULL, 't')").run(key, mk, held);
const mapMk = (db, mk, key) => db.prepare("INSERT INTO ess_mk_map (mk, member_key, recorded_by, recorded_ref, updated_at) VALUES (?, ?, 'op', 'record', 't')").run(mk, key);
const events = (db) => db.prepare("SELECT * FROM ess_events ORDER BY recorded_at, id").all();

async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function webhook(env, event) {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  return handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET_LIVE, payload, t), undefined, t);
}
let n = 0;
function paidCheckout({ link = LINK.book, metadata = {}, email = null, customerEmail = null } = {}) {
  n++;
  const obj = { id: "cs_live_step1_" + n, object: "checkout.session", mode: "payment", payment_status: "paid", payment_link: link, metadata, amount_total: 3300, currency: "usd" };
  if (email) obj.customer_details = { email };
  if (customerEmail) obj.customer_email = customerEmail;
  return { id: "evt_step1_" + n, type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000), data: { object: obj } };
}
const call = (env, method, path, tok) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers: { Origin: SITE, ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}) } }), env);

// ---------- (a) hashed email login key ----------

test("emailLoginKey matches the email-verify key: em:<base64url sha256 of trimmed lowercased email>", async () => {
  const email = "carol@example.test";
  assert.equal(await emailLoginKey(email), "em:" + (await sha256(email)));
  assert.match(await emailLoginKey(email), /^em:[A-Za-z0-9_-]{43}$/);
});

test("hashed email login: payment link sale with no member key stamps the MK# mapped to em:<sha256>", async () => {
  const { db, env } = makeEnv();
  const key = await emailLoginKey("carol@example.test");
  await addLogin(db, key);
  mapMk(db, "MK0005", key);
  const out = await webhook(env, paidCheckout({ link: LINK["sme-pack"], email: "  Carol@Example.TEST " }));
  assert.equal(out.ok, true, JSON.stringify(out));
  const rows = events(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mk, "MK0005");
  assert.equal(rows[0].status, "pending_seal");
  assert.equal(rows[0].ess_delta, 0);
  assert.doesNotMatch(JSON.stringify(rows), /carol@example/i, "buyer email is never stored");
});

test("hashed email login recorded in ess_accounts, email from customer_email", async () => {
  const { db, env } = makeEnv();
  const key = await emailLoginKey("erin@example.test");
  account(db, key, "MK0009");
  await webhook(env, paidCheckout({ customerEmail: "ERIN@example.test" }));
  assert.equal(events(db)[0].mk, "MK0009");
});

test("hashed email login reached through a linked alias", async () => {
  const { db, env } = makeEnv();
  const key = await emailLoginKey("finn@example.test");
  db.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES (?, ?)").run(key, "gh:finnmain");
  mapMk(db, "MK0010", "gh:finnmain");
  await webhook(env, paidCheckout({ email: "finn@example.test" }));
  assert.equal(events(db)[0].mk, "MK0010");
});

test("legacy plain em:<email> rows still resolve (backward compatible)", async () => {
  const { db, env } = makeEnv();
  mapMk(db, "MK0006", "em:dave@example.test");
  await webhook(env, paidCheckout({ email: "dave@example.test" }));
  assert.equal(events(db)[0].mk, "MK0006");
});

test("member key with no MK# falls back to the hashed buyer email key", async () => {
  const { db, env } = makeEnv();
  mapMk(db, "MK0007", await emailLoginKey("gus@example.test"));
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:gus", offer_id: "book" }, link: null, email: "gus@example.test" }));
  assert.equal(events(db)[0].mk, "MK0007");
});

test("member key MK# and hashed buyer email MK# disagree: mk stays NULL", async () => {
  const { db, env } = makeEnv();
  mapMk(db, "MK0011", "gh:hana");
  mapMk(db, "MK0012", await emailLoginKey("other@example.test"));
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:hana", offer_id: "book" }, link: null, email: "other@example.test" }));
  assert.equal(events(db).length, 1);
  assert.equal(events(db)[0].mk, null);
});

test("hashed and legacy email keys recorded to different MK#s: conflict, mk stays NULL", async () => {
  const { db, env } = makeEnv();
  mapMk(db, "MK0013", await emailLoginKey("ivy@example.test"));
  mapMk(db, "MK0014", "em:ivy@example.test");
  const mk = await mkForPendingSale(env, paidCheckout({ email: "ivy@example.test" }).data.object);
  assert.equal(mk, null);
});

test("hashed email key equal to the metadata member key is not double-counted and still stamps", async () => {
  const { db, env } = makeEnv();
  const key = await emailLoginKey("jo@example.test");
  mapMk(db, "MK0015", key);
  await webhook(env, paidCheckout({ metadata: { member_key: key, offer_id: "book" }, link: null, email: "jo@example.test" }));
  assert.equal(events(db)[0].mk, "MK0015");
});

// ---------- (b) migration 0037 + triggers ----------

test("migration 0037 adds bridge columns; existing rows get defaults and derived asset_class", () => {
  const { db } = makeEnv({ bridge: false });
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta) VALUES ('old_cke','t','activity','activity','logged','CKE',5)");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, stripe_event_id) VALUES ('old_ess','t','stripe_webhook','sale_observed','pending_seal','ESS',1,'evt_old')");
  db.exec(mig(M37));
  const rows = Object.fromEntries(db.prepare("SELECT id, participant_type, seat_id, asset_class, pillar, row_sha256 FROM ess_events").all().map((r) => { const { id, ...rest } = r; return [id, rest]; }));
  assert.deepEqual(rows.old_cke, { participant_type: "human", seat_id: null, asset_class: "CKE_standing", pillar: null, row_sha256: null });
  assert.deepEqual(rows.old_ess, { participant_type: "human", seat_id: null, asset_class: "ESS_redeemable", pillar: null, row_sha256: null });
});

test("after 0037 the existing pending-sale INSERT still works and the new columns accept valid bridge values", async () => {
  const { db, env } = makeEnv();
  await webhook(env, paidCheckout({ email: "nobody@example.test" }));
  const sale = events(db)[0];
  assert.equal(sale.asset_class, "ESS_redeemable");
  assert.equal(sale.participant_type, "human");
  db.prepare("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta, participant_type, seat_id, pillar, row_sha256) VALUES ('si1','t','activity','contribution','logged','CKE',3,'si_archetype','healer','mind_intel','abc')").run();
  const si = db.prepare("SELECT participant_type, seat_id, asset_class, pillar, row_sha256 FROM ess_events WHERE id = 'si1'").get();
  assert.deepEqual({ ...si }, { participant_type: "si_archetype", seat_id: "healer", asset_class: "CKE_standing", pillar: "mind_intel", row_sha256: "abc" });
});

test("after 0037 invalid bridge values and writing asset_class are refused", () => {
  const { db } = makeEnv();
  const ins = (cols, vals) => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, " + cols + ") VALUES ('x" + Math.random().toString(36).slice(2) + "','t','activity','activity','logged','CKE', " + vals + ")");
  assert.throws(() => ins("participant_type", "'robot'"), /CHECK/);
  assert.throws(() => ins("pillar", "'money'"), /CHECK/);
  assert.throws(() => ins("asset_class", "'ESS_redeemable'"), /generated column/);
});

test("after 0037 the append-only and supply triggers still refuse edits, deletes and unsealed supply", () => {
  const { db } = makeEnv();
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta) VALUES ('k1','t','activity','activity','logged','CKE',5)");
  assert.throws(() => db.exec("UPDATE ess_events SET seat_id = 'sage' WHERE id = 'k1'"), /append-only/);
  assert.throws(() => db.exec("UPDATE ess_events SET mk = 'MK0001' WHERE id = 'k1'"), /append-only/);
  assert.throws(() => db.exec("DELETE FROM ess_events WHERE id = 'k1'"), /append-only/);
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, ess_delta) VALUES ('k2','t','operator','activity','logged','ESS',1)"), /sealed/);
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, ess_delta) VALUES ('k3','t','stripe_webhook','sale_observed','pending_seal','ESS',1,1)"), /pending/);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ess_events").get().n, 1);
  const trig = db.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'ess_events'").all().map((r) => r.name).sort();
  assert.deepEqual(trig, [...ESS_EXPECTED_TRIGGERS].sort());
});

// ---------- (c) read-only audit endpoint ----------

test("GET /api/owner/ess/audit: signed out 401, signed-in member 403, owner 200", async () => {
  const { db, env } = makeEnv();
  const member = await addLogin(db, "gh:member");
  const owner = await addLogin(db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "GET", "/api/owner/ess/audit")).status, 401);
  assert.equal((await call(env, "GET", "/api/owner/ess/audit", member)).status, 403);
  const r = await call(env, "GET", "/api/owner/ess/audit", owner);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("Cache-Control") || "", /no-store/);
  const j = await r.json();
  assert.equal(j.ok, true);
  assert.equal(j.read_only, true);
  assert.equal((await call(env, "POST", "/api/owner/ess/audit", owner)).status, 405);
});

test("audit on an empty DB reports honest zeroes and all triggers present", async () => {
  const { db, env } = makeEnv();
  const owner = await addLogin(db, OWNER_DISCORD_ID);
  const j = await (await call(env, "GET", "/api/owner/ess/audit", owner)).json();
  assert.deepEqual(j.triggers.present, [...ESS_EXPECTED_TRIGGERS]);
  assert.deepEqual(j.triggers.missing, []);
  assert.equal(j.triggers.ok, true);
  assert.equal(j.bridge_columns.migration_0037_applied, true);
  assert.deepEqual(j.bridge_columns.missing, []);
  assert.equal(j.counts.ess_events, 0);
  assert.equal(j.counts.ess_accounts, 0);
  assert.equal(j.counts.ess_mk_map, 0);
  assert.equal(j.unassigned_events, 0);
  assert.equal(j.duplicates.ok, true);
  assert.equal(j.refunds_disputes.without_reversal, 0);
  assert.deepEqual(j.totals, { proposed_cke: 0, sealed_cke: 0, held_ess: 0, sealed_ess_delta: 0 });
});

test("audit counts by unit, status, asset_class, unassigned rows, CKE totals, and writes nothing", async () => {
  const { db, env } = makeEnv();
  const owner = await addLogin(db, OWNER_DISCORD_ID);
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta) VALUES ('c1','t','activity','activity','logged','CKE',5)");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta, mk) VALUES ('c2','t','activity','quest_completion','logged','CKE',7,'MK0001')");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta, participant_type, seat_id) VALUES ('c3','t','activity','contribution','logged','CKE',2,'si_archetype','sage')");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta) VALUES ('c4','t','activity','activity','declined','CKE',4)");
  await webhook(env, paidCheckout({ email: "nobody@example.test" }));
  account(db, "gh:member", "MK0001", 0);
  mapMk(db, "MK0001", "gh:member");
  const before = db.prepare("SELECT COUNT(*) AS n FROM ess_events").get().n;
  const j = await (await call(env, "GET", "/api/owner/ess/audit", owner)).json();
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ess_events").get().n, before, "audit is read-only");
  assert.equal(j.counts.ess_events, 5);
  assert.equal(j.counts.ess_accounts, 1);
  assert.equal(j.counts.ess_mk_map, 1);
  assert.deepEqual(j.counts.by_unit, { CKE: 4, ESS: 1 });
  assert.deepEqual(j.counts.by_status, { logged: 3, declined: 1, pending_seal: 1 });
  assert.deepEqual(j.counts.by_asset_class, { CKE_standing: 4, ESS_redeemable: 1 });
  assert.deepEqual(j.counts.by_participant_type, { human: 4, si_archetype: 1 });
  assert.equal(j.unassigned_events, 3, "c1, c4 and the anonymous sale have no mk and no seat_id");
  assert.equal(j.totals.proposed_cke, 14, "declined CKE is not proposed");
  assert.equal(j.totals.sealed_cke, 0);
  assert.equal(j.totals.held_ess, 0);
  assert.equal(j.manifest.rows_missing_row_sha256, 5);
  assert.ok(j.flags.includes("unassigned_events"));
  assert.doesNotMatch(JSON.stringify(j), /MK0001|gh:|nobody@|cs_live|evt_step1/, "counts only, no ids");
});

test("audit flags a missing append-only trigger and missing bridge columns (0037 not applied)", async () => {
  const { db, env } = makeEnv({ bridge: false });
  db.exec("DROP TRIGGER ess_events_no_delete");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, cke_delta) VALUES ('c1','t','activity','activity','logged','CKE',5)");
  const j = await essAudit(env);
  assert.deepEqual(j.triggers.missing, ["ess_events_no_delete"]);
  assert.equal(j.triggers.ok, false);
  assert.equal(j.bridge_columns.migration_0037_applied, false);
  assert.deepEqual(j.bridge_columns.missing, ["participant_type", "seat_id", "asset_class", "pillar", "row_sha256"]);
  assert.deepEqual(j.counts.by_asset_class, { CKE_standing: 1 }, "derived from unit before 0037");
  assert.equal(j.unassigned_events, 1);
  assert.ok(j.flags.includes("append_only_triggers_missing"));
  assert.ok(j.flags.includes("bridge_columns_missing_migration_0037"));
});

test("audit reports missing ESS tables without failing", async () => {
  const db = new DatabaseSync(":memory:");
  const j = await essAudit({ DB: d1(db) });
  assert.equal(j.tables.ess_events, false);
  assert.equal(j.counts.ess_events, 0);
  assert.ok(j.flags.includes("ess_events_table_missing"));
});

test("audit counts duplicate Stripe events and sales when the unique indexes are absent", async () => {
  const { db, env } = makeEnv();
  db.exec("DROP INDEX idx_ess_events_stripe_event");
  db.exec("DROP INDEX idx_ess_events_sale_ref");
  for (const id of ["d1", "d2"]) db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, stripe_event_id, stripe_ref) VALUES ('" + id + "','t','stripe_webhook','sale_observed','pending_seal','ESS',1,'evt_dup','cs_dup')");
  const j = await essAudit(env);
  assert.equal(j.duplicates.stripe_event_id_groups, 1);
  assert.equal(j.duplicates.sale_ref_groups, 1);
  assert.equal(j.duplicates.ok, false);
  assert.ok(j.flags.includes("duplicate_stripe_events_or_sales"));
});

test("audit flags Stripe refunds/disputes that have no ess_events reversal row", async () => {
  const { db, env } = makeEnv();
  db.exec("INSERT INTO stripe_events (event_id, type, processed_at) VALUES ('evt_r1','charge.refunded','t')");
  db.exec("INSERT INTO stripe_events (event_id, type, processed_at) VALUES ('evt_d1','charge.dispute.created','t')");
  db.exec("INSERT INTO stripe_events (event_id, type, processed_at) VALUES ('evt_ok','checkout.session.completed','t')");
  let j = await essAudit(env);
  assert.equal(j.refunds_disputes.stripe_refund_dispute_events, 2);
  assert.equal(j.refunds_disputes.ess_refund_reversal_rows, 0);
  assert.equal(j.refunds_disputes.without_reversal, 2);
  assert.equal(j.refunds_disputes.flag, true);
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, refers_to) VALUES ('rv1','t','stripe_webhook','refund_observed','refunded','ESS','x')");
  j = await essAudit(env);
  assert.equal(j.refunds_disputes.without_reversal, 1);
});
