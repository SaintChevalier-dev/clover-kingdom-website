// AIKin "Pay with USDC on Base" (2026-12-31, schema 0040): a second door next to Stripe for approved applicants.
// Real SQLite behind a D1-shaped adapter, the real Worker through worker.fetch. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import * as A from "../aikin-gate.js";
import * as P from "../penalties.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const repo = (f) => readFileSync(new URL("../../../" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const SAFE = "0x" + "ab".repeat(20); // TEST-ONLY stand-in, not a real Safe
const H1 = "0x" + "11".repeat(32), H2 = "0x" + "22".repeat(32), H3 = "0x" + "33".repeat(32);

function d1(db) {
  return { prepare(sql) {
    let binds = [];
    const st = {
      bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
      async first() { return db.prepare(sql).get(...binds) || null; },
      async all() { return { results: db.prepare(sql).all(...binds) }; },
      async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    };
    return st;
  } };
}
function makeEnv(extra = {}, { with0040 = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0013_seat_key_rotation_trigger.sql", "0014_webverse_bug_reports.sql", "0018_kingdom_penalties.sql", "0039_aikin_gate.sql"]) db.exec(mig(f));
  if (with0040) db.exec(mig("0040_aikin_usdc_payments.sql"));
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, BUG_IP_SALT: "test-salt-not-real", SEAT_KEY_SECRET: "test-seat-key-secret-0123456789abcdef-not-real",
    PAID_LOGIN_GATE: "on", AUTH_LIMITER: { async limit() { return { success: true }; } },
    STRIPE_SECRET_KEY_TEST: "sk_test_dummy_not_real", STRIPE_PRICE_ID_TEST: "price_test_member", AIKIN_GATE: "on", AIKIN_SAFE_ADDRESS: "0xSAFE_ADDRESS_PENDING", ...extra };
  P.resetPenaltyCache();
  return { db, env };
}
const T0 = new Date().toISOString();
async function login(db, key) {
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, "Someone", T0, T0, T0);
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: SITE, "CF-Connecting-IP": "198.51.100.20", ...(body ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}) },
  body: body ? JSON.stringify(body) : undefined }), env);
const ANSWERS = { handle: "builder_one", building: "A shared-AI chat for two people", ai: "Daily, as a partner", intel: "Seeing what is true and acting on it", found: "Tek Tribe on X" };
async function approvedApplicant(db, env, key) {
  const tok = await login(db, key);
  assert.equal((await call(env, "POST", "/api/aikin/apply", { tok, body: { email: "Someone@Example.com", answers: ANSWERS, consent: true } })).status, 201);
  const id = db.prepare("SELECT id FROM aikin_applications WHERE member_key = ?").get(key).id;
  const o = await login(db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id, decision: "approve" } })).status, 200);
  return { tok, id, o };
}
const gate = async (env, tok) => (await call(env, "GET", "/api/aikin/gate", { tok })).json();

test("migration 0040 is additive and idempotent; one hash per application", () => {
  const { db } = makeEnv();
  db.exec(mig("0040_aikin_usdc_payments.sql"));
  const names = db.prepare("SELECT name FROM sqlite_master WHERE name LIKE 'aikin_usdc%' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(names, ["aikin_usdc_payments", "aikin_usdc_payments_tx"]);
});

test("Safe placeholder: the USDC option is coming soon, no address is sent, reports are refused", async () => {
  const { db, env } = makeEnv();
  const { tok } = await approvedApplicant(db, env, "gh:401");
  const v = await gate(env, tok);
  assert.equal(v.application.status, "approved");
  assert.equal(v.usdc.ready, false);
  assert.equal(v.usdc.safeAddress, undefined);
  assert.equal(v.usdc.amountLabel, "33 USDC");
  assert.equal(v.usdc.warning, "Send USDC on the Base network only. Other networks or tokens can be lost.");
  assert.equal(v.usdc.usdcContract, "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913");
  assert.ok(!JSON.stringify(v).includes("SAFE_ADDRESS_PENDING"));
  const r = await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } });
  assert.equal(r.status, 409); assert.equal((await r.json()).error, "usdc_coming_soon");
  for (const bad of ["", "0x123", "not an address", "0xSAFE_ADDRESS_PENDING"]) assert.equal(A.aikinSafe({ AIKIN_SAFE_ADDRESS: bad }).ready, false, bad);
  assert.equal(A.aikinSafe({}).ready, false);
  assert.equal(A.aikinSafe({ AIKIN_SAFE_ADDRESS: SAFE }).ready, true);
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /AIKIN_SAFE_ADDRESS = "0x[0-9a-fA-F]{40}"/);
});

test("USDC info shows only to an approved applicant", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  assert.equal((await gate(env, null)).usdc, undefined);
  const tok = await login(db, "gh:402");
  assert.equal((await gate(env, tok)).usdc, undefined);
  await call(env, "POST", "/api/aikin/apply", { tok, body: { email: "Someone@Example.com", answers: ANSWERS, consent: true } });
  assert.equal((await gate(env, tok)).usdc, undefined);
  const r = await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } });
  assert.equal(r.status, 403); assert.equal((await r.json()).error, "aikin_gate_required");
  assert.equal((await call(env, "POST", "/api/aikin/usdc-tx", { body: { txHash: H1 } })).status, 401);
});

test("approved applicant sees the Safe, pastes a hash, and it is saved against their application", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const { tok, id, o } = await approvedApplicant(db, env, "gh:403");
  const v = await gate(env, tok);
  assert.equal(v.usdc.ready, true); assert.equal(v.usdc.safeAddress, SAFE); assert.equal(v.usdc.report, null);
  for (const bad of ["", "0x1234", "hello", "0x" + "zz".repeat(32)]) {
    const r = await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: bad } });
    assert.equal(r.status, 400, bad); assert.equal((await r.json()).error, "bad_tx_hash");
  }
  const ok = await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: " " + H1.toUpperCase().replace("0X", "0x") + " " } });
  assert.equal(ok.status, 200);
  const rep = (await ok.json()).report;
  assert.equal(rep.txHash, H1); assert.equal(rep.txUrl, "https://basescan.org/tx/" + H1); assert.equal(rep.status, "reported"); assert.equal(rep.amountCents, 3300);
  assert.equal(db.prepare("SELECT application_id FROM aikin_usdc_payments WHERE tx_hash = ?").get(H1).application_id, id);
  assert.equal(db.prepare("SELECT quoted_price_cents FROM aikin_applications WHERE id = ?").get(id).quoted_price_cents, 3300, "seat price locked on first report");
  // Replace with another hash.
  assert.equal((await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H2.slice(2) } })).status, 200);
  assert.equal((await gate(env, tok)).usdc.report.txHash, H2);
  // Owner sees it.
  const list = await (await call(env, "GET", "/api/owner/aikin/applications?status=approved", { tok: o })).json();
  assert.equal(list.applications.length, 1);
  assert.equal(list.applications[0].usdc.txHash, H2);
  assert.equal(list.applications[0].usdc.txUrl, "https://basescan.org/tx/" + H2);
  const price = await (await call(env, "GET", "/api/owner/aikin/price", { tok: o })).json();
  assert.equal(price.usdc.ready, true);
});

test("a hash already used by another application is refused", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const a = await approvedApplicant(db, env, "gh:404");
  const b = await approvedApplicant(db, env, "gh:405");
  assert.equal((await call(env, "POST", "/api/aikin/usdc-tx", { tok: a.tok, body: { txHash: H1 } })).status, 200);
  const r = await call(env, "POST", "/api/aikin/usdc-tx", { tok: b.tok, body: { txHash: H1 } });
  assert.equal(r.status, 409); assert.equal((await r.json()).error, "tx_already_used");
});

test("owner confirms by hand: seat marked paid, member number, price rises one step, ledger row; only the owner can", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const { tok, id, o } = await approvedApplicant(db, env, "gh:406");
  await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } });
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { tok, body: { id, decision: "confirm" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { body: { id, decision: "confirm" } })).status, 401);
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "maybe" } })).status, 400);
  const c = await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "confirm" } });
  assert.equal(c.status, 200);
  const cj = await c.json();
  assert.equal(cj.memberNumber, 1); assert.equal(cj.applicationStatus, "admitted");
  const app = db.prepare("SELECT status, member_number FROM aikin_applications WHERE id = ?").get(id);
  assert.equal(app.status, "admitted"); assert.equal(app.member_number, 1);
  assert.equal(db.prepare("SELECT current_price_cents, admitted_count FROM aikin_price_state WHERE id = 1").get().current_price_cents, 3400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM aikin_price_ledger WHERE event = 'admitted'").get().n, 1);
  assert.equal(db.prepare("SELECT status FROM aikin_usdc_payments WHERE application_id = ?").get(id).status, "confirmed");
  // Again: refused, nothing moves twice.
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "confirm" } })).status, 409);
  assert.equal(db.prepare("SELECT current_price_cents FROM aikin_price_state WHERE id = 1").get().current_price_cents, 3400);
  const v = await gate(env, tok);
  assert.equal(v.application.status, "admitted"); assert.equal(v.usdc, undefined);
  const again = await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H3 } });
  assert.equal(again.status, 409);
});

test("owner rejects: applicant can paste another hash; confirming needs a report", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const { tok, id, o } = await approvedApplicant(db, env, "gh:407");
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "confirm" } })).status, 404);
  await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } });
  assert.equal((await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "reject" } })).status, 200);
  assert.equal((await gate(env, tok)).usdc.report.status, "rejected");
  assert.equal(db.prepare("SELECT status FROM aikin_applications WHERE id = ?").get(id).status, "approved");
  assert.equal((await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H2 } })).status, 200);
  assert.equal((await gate(env, tok)).usdc.report.status, "reported");
});

test("without migration 0040 the gate still works and the owner list still loads", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE }, { with0040: false });
  const { tok, o } = await approvedApplicant(db, env, "gh:408");
  const v = await gate(env, tok);
  assert.equal(v.ok, true); assert.equal(v.usdc.report, null);
  assert.equal((await call(env, "GET", "/api/owner/aikin/applications?status=approved", { tok: o })).status, 200);
  assert.equal((await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } })).status, 503);
});

test("site: USDC option copy, vendored QR library, no outside QR calls, no Jacob in AIKin-facing copy", () => {
  const gjs = repo("gate/gate.js"), gate = repo("gate/index.html");
  assert.match(gjs, /Pay with USDC on Base/);
  assert.match(gjs, /Coming soon/);
  assert.match(gjs, /basescan\.org\/tx\//);
  assert.match(gate, /\/gate\/vendor\/qrcode-generator-2\.0\.4\.js/);
  assert.match(repo("gate/vendor/qrcode-generator-2.0.4.js"), /Licensed under the MIT license/);
  assert.doesNotMatch(gate + gjs, /cdn|unpkg|jsdelivr/i);
  assert.doesNotMatch(gjs, /Jacob|chevalierlabs/i);
  const ojs = repo("owner/aikin/aikin.js");
  assert.match(ojs, /\/api\/owner\/aikin\/usdc/); assert.match(ojs, /basescan\.org\/tx\//);
});

// ---- One USDC payment = one month of the seat (Jacob, 2026-12-31 1:11 PM CT) ----
import { oneMonthAfter } from "../usdc-month.js";
const me = async (env, tok) => (await call(env, "GET", "/api/me", { tok })).json();

test("one month later: same day next month, clamped to the month end (UTC)", () => {
  assert.equal(oneMonthAfter("2026-12-31T19:11:00.000Z"), "2027-01-31T19:11:00.000Z");
  assert.equal(oneMonthAfter("2027-01-31T10:00:00.000Z"), "2027-02-28T10:00:00.000Z");
  assert.equal(oneMonthAfter("2028-01-31T10:00:00.000Z"), "2028-02-29T10:00:00.000Z");
  assert.equal(oneMonthAfter("2026-11-15T00:00:00.000Z"), "2026-12-15T00:00:00.000Z");
});

test("owner confirms USDC: the seat is granted for exactly one month, then ends by itself", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const { tok, id, o } = await approvedApplicant(db, env, "gh:420");
  assert.equal((await me(env, tok)).membershipPaid, false);
  await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H1 } });
  const before = Date.now();
  const c = await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "confirm" } });
  assert.equal(c.status, 200);
  const cj = await c.json();
  const b = db.prepare("SELECT status, stripe_subscription_id, price_id, current_period_end FROM member_billing WHERE member_key = 'gh:420'").get();
  assert.equal(b.status, "active");
  assert.equal(b.stripe_subscription_id, "usdc:" + id);
  const end = Date.parse(b.current_period_end);
  assert.ok(end >= Date.parse(oneMonthAfter(new Date(before).toISOString())) - 1000, "at least one month");
  assert.ok(end <= Date.parse(oneMonthAfter(new Date(Date.now()).toISOString())) + 1000, "no more than one month");
  assert.equal(cj.paidUntil, b.current_period_end);
  const m = db.prepare("SELECT paid, seat_key_hash, seat_key_source FROM members WHERE discord_id = 'gh:420'").get();
  assert.equal(m.paid, 1); assert.ok(m.seat_key_hash); assert.equal(m.seat_key_source, "usdc:" + id);
  const now = await me(env, tok);
  assert.equal(now.membershipPaid, true); assert.equal(now.libraryTier, "members"); assert.equal(now.paid, true);
  assert.equal((await call(env, "GET", "/api/seat-key", { tok })).status, 200);

  // Just before the end: still paid.
  db.prepare("UPDATE member_billing SET current_period_end = ? WHERE member_key = 'gh:420'").run(new Date(Date.now() + 60e3).toISOString());
  assert.equal((await me(env, tok)).membershipPaid, true);
  // After the end: not paid anywhere, seat key opens nothing.
  db.prepare("UPDATE member_billing SET current_period_end = ? WHERE member_key = 'gh:420'").run(new Date(Date.now() - 1000).toISOString());
  const after = await me(env, tok);
  assert.equal(after.membershipPaid, false); assert.equal(after.libraryTier, "public"); assert.equal(after.paid, false);
  assert.equal(after.membershipStatus === "active", false);
  assert.equal((await call(env, "GET", "/api/seat-key", { tok })).status, 402);
});

test("an ended USDC month does not block a Stripe checkout, and a live Stripe seat is never overwritten by USDC", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const { tok, id, o } = await approvedApplicant(db, env, "gh:421");
  const t = new Date().toISOString();
  db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at) VALUES ('gh:421', 'cus_421', 'sub_421', 'active', 'price_test_member', NULL, ?, ?)").run(t, t);
  await call(env, "POST", "/api/aikin/usdc-tx", { tok, body: { txHash: H2 } });
  const c = await call(env, "POST", "/api/owner/aikin/usdc", { tok: o, body: { id, decision: "confirm" } });
  assert.equal(c.status, 200);
  const b = db.prepare("SELECT status, stripe_subscription_id, stripe_customer_id FROM member_billing WHERE member_key = 'gh:421'").get();
  assert.equal(b.stripe_subscription_id, "sub_421"); assert.equal(b.stripe_customer_id, "cus_421"); assert.equal(b.status, "active");
});

test("a Stripe member's access never depends on current_period_end", async () => {
  const { db, env } = makeEnv({ AIKIN_SAFE_ADDRESS: SAFE });
  const tok = await login(db, "gh:422");
  const t = new Date().toISOString();
  db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at) VALUES ('gh:422', 'cus_422', 'sub_422', 'active', 'price_test_member', ?, ?, ?)").run(new Date(Date.now() - 86400e3).toISOString(), t, t);
  db.prepare("UPDATE members SET paid = 1 WHERE discord_id = 'gh:422'").run();
  const v = await me(env, tok);
  assert.equal(v.membershipPaid, true); assert.equal(v.paid, true);
});
