// AIKin members-only gate (2026-12-31, schema 0039): apply -> owner approves -> pay the current rising price -> added by hand.
// Real SQLite behind a D1-shaped adapter, the real Worker through worker.fetch. Stripe and Resend are stubbed: no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import * as A from "../aikin-gate.js";
import { fulfillCheckoutSession, membershipPriceOk } from "../billing.js";
import * as P from "../penalties.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const repo = (f) => readFileSync(new URL("../../../" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";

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
function makeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0013_seat_key_rotation_trigger.sql", "0014_webverse_bug_reports.sql", "0018_kingdom_penalties.sql", "0039_aikin_gate.sql"]) db.exec(mig(f));
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, BUG_IP_SALT: "test-salt-not-real", SEAT_KEY_SECRET: "test-seat-key-secret-0123456789abcdef-not-real",
    PAID_LOGIN_GATE: "on", AUTH_LIMITER: { async limit() { return { success: true }; } },
    STRIPE_SECRET_KEY_TEST: "sk_test_dummy_not_real", STRIPE_PRICE_ID_TEST: "price_test_member", AIKIN_GATE: "on", ...extra };
  P.resetPenaltyCache();
  return { db, env };
}
const T0 = new Date().toISOString();
function addMember(db, key, name = "Someone") {
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, name, T0, T0, T0);
}
async function login(db, key) {
  addMember(db, key);
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: SITE, "CF-Connecting-IP": "198.51.100.20", ...(body ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}) },
  body: body ? JSON.stringify(body) : undefined }), env);
const ANSWERS = { handle: "builder_one", building: "A shared-AI chat for two people", ai: "Daily, as a partner", intel: "Seeing what is true and acting on it", found: "Tek Tribe on X" };
const goodApp = (extra = {}) => ({ email: "Someone@Example.com", answers: ANSWERS, consent: true, ...extra });

// Stub global fetch: records every outside call; Stripe answers with canned objects.
function stubFetch() {
  const calls = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    calls.push({ url: u, method: init.method || "GET", body: init.body ? String(init.body) : "" });
    if (u === "https://api.stripe.com/v1/prices/price_test_member") return new Response(JSON.stringify({ id: "price_test_member", product: "prod_member_test" }), { status: 200 });
    if (u === "https://api.stripe.com/v1/checkout/sessions") return new Response(JSON.stringify({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }), { status: 200 });
    if (u === "https://api.resend.com/emails") return new Response(JSON.stringify({ id: "em_1" }), { status: 200 });
    return new Response("{}", { status: 404 });
  };
  return { calls, restore() { globalThis.fetch = real; } };
}

test("migration 0039 is idempotent and the price ledger is append-only (no update, no delete)", () => {
  const { db } = makeEnv();
  db.exec(mig("0039_aikin_gate.sql"));
  db.prepare("INSERT INTO aikin_price_ledger (at, event, price_before_cents, price_after_cents, admitted_count, member_number) VALUES (?, 'init', NULL, 3300, 0, NULL)").run(T0);
  assert.throws(() => db.prepare("UPDATE aikin_price_ledger SET price_after_cents = 1").run(), /append-only/);
  assert.throws(() => db.prepare("DELETE FROM aikin_price_ledger").run(), /append-only/);
  assert.throws(() => db.prepare("INSERT INTO aikin_price_ledger (at, event, price_after_cents, admitted_count) VALUES (?, 'whatever', 1, 0)").run(T0), /CHECK/);
  const cols = db.prepare("PRAGMA table_info(aikin_price_ledger)").all().map((c) => c.name);
  assert.deepEqual(cols, ["seq", "at", "event", "price_before_cents", "price_after_cents", "admitted_count", "member_number"], "ledger holds no names, emails or member keys");
});

test("the five questions are the site's own, word for word, and /api/aikin/gate shows them with the current price", async () => {
  assert.deepEqual(A.AIKIN_QUESTIONS.map((q) => q.label), [
    "Discord handle or how to reach you",
    "What are you building or working on right now?",
    "What is your relationship with AI and archetypes? How do you use them?",
    "What does intelligence mean to you?",
    "How did you find the Clover Kingdom?",
  ]);
  const app = repo("app.js");
  for (const q of A.AIKIN_QUESTIONS) assert.ok(app.includes(">" + q.label + "</label>"), "app.js apply form has: " + q.label);
  assert.ok(app.includes(A.AIKIN_CONSENT));
  const { env } = makeEnv();
  const r = await call(env, "GET", "/api/aikin/gate");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.signedIn, false); assert.equal(j.gateOn, true); assert.equal(j.priceCents, 3300); assert.equal(j.priceLabel, "$33/month");
  assert.equal(j.pricePlaceholder, true); assert.equal(j.xLogin, false); assert.equal(j.questions.length, 5);
  assert.doesNotMatch(JSON.stringify(j), /Jacob|Chevalier Jacob/);
});

test("X login: the door reports unavailable without X_CLIENT_ID, /auth/x says x_unavailable, and the button is hidden by default", async () => {
  const { env } = makeEnv();
  assert.equal((await (await call(env, "GET", "/api/login-providers")).json()).x, false);
  const r = await call(env, "GET", "/auth/x");
  assert.equal(r.status, 302); assert.match(r.headers.get("Location"), /login=x_unavailable/);
  const { env: env2 } = makeEnv({ X_CLIENT_ID: "x-client-test" });
  assert.equal((await (await call(env2, "GET", "/api/login-providers")).json()).x, true);
  const r2 = await call(env2, "GET", "/auth/x");
  assert.match(r2.headers.get("Location"), /^https:\/\/(x|twitter)\.com\/i\/oauth2\/authorize/);
  assert.match(repo("index.html"), /id="login-x" href="https:\/\/auth\.cloverkingdom\.net\/auth\/x" hidden>/);
  const base = repo("base/base.js");
  assert.match(base, /x_unavailable: "X login isn't available yet\. Log in with Email, GitHub or Discord\."/);
  assert.match(base, /\/api\/login-providers/);
});

test("apply: signed in only; email, consent and all five answers required; one open application; owner email stays off by default", async () => {
  const { db, env } = makeEnv();
  const s = stubFetch();
  try {
    assert.equal((await call(env, "POST", "/api/aikin/apply", { body: goodApp() })).status, 401);
    const tok = await login(db, "gh:101");
    assert.equal((await (await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp({ email: "" }) })).json()).error, "email_required");
    assert.equal((await (await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp({ consent: false }) })).json()).error, "consent_required");
    const miss = await (await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp({ answers: { ...ANSWERS, intel: "" } }) })).json();
    assert.equal(miss.error, "answer_required"); assert.equal(miss.field, "intel");
    const ok = await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp() });
    assert.equal(ok.status, 201); assert.equal((await ok.json()).status, "pending");
    assert.equal((await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp() })).status, 409);
    const row = db.prepare("SELECT * FROM aikin_applications").get();
    assert.equal(row.contact_email, "someone@example.com"); assert.equal(row.email_verified, 0); assert.equal(row.status, "pending");
    assert.equal(s.calls.filter((c) => c.url.includes("resend")).length, 0, "no email leaves with the switch off");
    const v = await (await call(env, "GET", "/api/aikin/gate", { tok })).json();
    assert.equal(v.application.status, "pending");
  } finally { s.restore(); }
});

test("apply with an email login: the typed email matching the door key is marked verified; owner email goes only with every switch on", async () => {
  const { db, env } = makeEnv({ CKW_EMAIL_PROVIDER: "resend", AIKIN_OWNER_NOTIFY: "on", RESEND_API_KEY: "re_dummy_not_real" });
  const s = stubFetch();
  try {
    const key = "em:" + (await sha256("someone@example.com"));
    const tok = await login(db, key);
    assert.equal((await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp() })).status, 201);
    assert.equal(db.prepare("SELECT email_verified FROM aikin_applications").get().email_verified, 1);
    const sent = s.calls.filter((c) => c.url === "https://api.resend.com/emails");
    assert.equal(sent.length, 1);
    const mail = JSON.parse(sent[0].body);
    assert.deepEqual(mail.to, ["saint@cloverkingdom.net"]);
    assert.doesNotMatch(mail.text, /someone@example\.com/, "the owner email carries no applicant email");
  } finally { s.restore(); }
  const half = await A.notifyOwner({ CKW_EMAIL_PROVIDER: "resend", RESEND_API_KEY: "re_x" }, { id: "app_x", createdAt: T0, answers: ANSWERS }, async () => { throw new Error("must not send"); });
  assert.equal(half.sent, false);
});

test("owner screen: signed out 401, a Member 403; the owner lists pending, approves and declines", async () => {
  const { db, env } = makeEnv();
  const tokA = await login(db, "gh:201"), tokB = await login(db, "gh:202");
  await call(env, "POST", "/api/aikin/apply", { tok: tokA, body: goodApp() });
  await call(env, "POST", "/api/aikin/apply", { tok: tokB, body: goodApp({ email: "b@example.com" }) });
  assert.equal((await call(env, "GET", "/api/owner/aikin/applications")).status, 401);
  assert.equal((await call(env, "GET", "/api/owner/aikin/applications", { tok: tokA })).status, 403);
  assert.equal((await call(env, "GET", "/api/owner/aikin/price", { tok: tokA })).status, 403);
  assert.equal((await call(env, "POST", "/api/owner/aikin/decide", { tok: tokA, body: { id: "app_xxxxxxxxxxxx", decision: "approve" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/owner/aikin/price", { tok: tokA, body: { priceCents: 100 } })).status, 403);
  const o = await login(db, OWNER_DISCORD_ID);
  const list = await (await call(env, "GET", "/api/owner/aikin/applications", { tok: o })).json();
  assert.equal(list.applications.length, 2);
  assert.deepEqual(list.applications[0].answers, ANSWERS);
  const [a, b] = list.applications;
  const ap = await (await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id: a.id, decision: "approve" } })).json();
  assert.equal(ap.status, "approved");
  assert.equal((await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id: a.id, decision: "approve" } })).status, 409);
  assert.equal((await (await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id: b.id, decision: "decline" } })).json()).status, "declined");
  const vb = await (await call(env, "GET", "/api/aikin/gate", { tok: tokB })).json();
  assert.equal(vb.application.status, "declined"); assert.ok(vb.application.reapplyAfter);
  assert.equal((await (await call(env, "POST", "/api/aikin/apply", { tok: tokB, body: goodApp() })).json()).error, "reapply_later");
  assert.equal((await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id: "app_doesnotexist1", decision: "approve" } })).status, 404);
});

test("checkout: unapproved people are sent to the Gate with no Stripe call; an approved applicant pays the current price", async () => {
  const { db, env } = makeEnv();
  const s = stubFetch();
  try {
    const tok = await login(db, "gh:301");
    const none = await call(env, "POST", "/auth/billing/checkout", { tok, body: { returnTo: "/" } });
    assert.equal(none.status, 403);
    const nj = await none.json();
    assert.equal(nj.error, "aikin_gate_required"); assert.equal(nj.gate, SITE + "/gate/"); assert.equal(nj.applicationStatus, "none");
    await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp() });
    assert.equal((await (await call(env, "POST", "/auth/billing/checkout", { tok, body: {} })).json()).applicationStatus, "pending");
    assert.equal(s.calls.filter((c) => c.url.startsWith("https://api.stripe.com")).length, 0, "no Stripe call before approval");
    const id = db.prepare("SELECT id FROM aikin_applications").get().id;
    const o = await login(db, OWNER_DISCORD_ID);
    await call(env, "POST", "/api/owner/aikin/decide", { tok: o, body: { id, decision: "approve" } });
    const r = await call(env, "POST", "/auth/billing/checkout", { tok, body: { returnTo: "/" } });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).url, "https://checkout.stripe.com/c/pay/cs_test_1");
    const post = s.calls.find((c) => c.url === "https://api.stripe.com/v1/checkout/sessions");
    const form = new URLSearchParams(post.body);
    assert.equal(form.get("line_items[0][price_data][unit_amount]"), "3300");
    assert.equal(form.get("line_items[0][price_data][currency]"), "usd");
    assert.equal(form.get("line_items[0][price_data][recurring][interval]"), "month");
    assert.equal(form.get("line_items[0][price_data][product]"), "prod_member_test");
    assert.equal(form.get("line_items[0][price]"), null);
    assert.equal(form.get("metadata[aikin_gate]"), "1"); assert.equal(form.get("metadata[aikin_app]"), id); assert.equal(form.get("metadata[aikin_price_cents]"), "3300");
    assert.equal(form.get("subscription_data[metadata][aikin_app]"), id);
    assert.ok(Number(form.get("expires_at")) > Date.now() / 1000 + 30 * 60);
    assert.equal(db.prepare("SELECT quoted_price_cents FROM aikin_applications").get().quoted_price_cents, 3300);
  } finally { s.restore(); }
});

test("gate off keeps the old fixed-price checkout (nothing changes until AIKIN_GATE=on)", async () => {
  const { db, env } = makeEnv({ AIKIN_GATE: "" });
  const s = stubFetch();
  try {
    const tok = await login(db, "gh:401");
    assert.equal((await call(env, "POST", "/auth/billing/checkout", { tok, body: {} })).status, 200);
    const form = new URLSearchParams(s.calls.find((c) => c.url.endsWith("/v1/checkout/sessions")).body);
    assert.equal(form.get("line_items[0][price]"), "price_test_member");
    assert.equal(form.get("metadata[aikin_gate]"), null);
  } finally { s.restore(); }
});

function aikinSub(id, memberKey, cents, extra = {}) {
  return { id: "sub_" + memberKey.replace(/\W/g, ""), object: "subscription", status: "active", customer: "cus_" + memberKey.replace(/\W/g, ""), current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400,
    metadata: { member_key: memberKey, aikin_gate: "1", aikin_app: id, aikin_price_cents: String(cents) },
    items: { data: [{ price: { id: "price_inline_" + cents, unit_amount: cents, currency: "usd", recurring: { interval: "month", interval_count: 1 }, product: "prod_member_test" } }] }, ...extra };
}
async function approvedApp(db, env, key) {
  const tok = await login(db, key);
  await call(env, "POST", "/api/aikin/apply", { tok, body: goodApp() });
  const id = db.prepare("SELECT id FROM aikin_applications WHERE member_key = ?").get(key).id;
  db.prepare("UPDATE aikin_applications SET status = 'approved', quoted_price_cents = ? WHERE id = ?").run((await A.priceState(env)).priceCents, id);
  return { tok, id };
}

test("webhook price check: only the server-quoted amount on an approved/admitted application passes", async () => {
  const { db, env } = makeEnv();
  const { id } = await approvedApp(db, env, "gh:501");
  assert.equal(await membershipPriceOk(env, aikinSub(id, "gh:501", 3300), false), true);
  const cheap = aikinSub(id, "gh:501", 3300); cheap.items.data[0].price.unit_amount = 100;
  assert.equal(await membershipPriceOk(env, cheap, false), false, "amount must equal the server-written quote");
  const noQuote = aikinSub(id, "gh:501", 3300); delete noQuote.metadata.aikin_price_cents;
  assert.equal(await membershipPriceOk(env, noQuote, false), false, "no quote, no grant");
  const eur = aikinSub(id, "gh:501", 3300); eur.items.data[0].price.currency = "eur";
  assert.equal(await membershipPriceOk(env, eur, false), false);
  assert.equal(await membershipPriceOk(env, aikinSub(id, "gh:999", 3300), false), false, "application must belong to that member");
  const yearly = aikinSub(id, "gh:501", 3300); yearly.items.data[0].price.recurring.interval = "year";
  assert.equal(await membershipPriceOk(env, yearly, false), false);
  assert.equal(await membershipPriceOk({ ...env, STRIPE_AIKIN_PRODUCT_ID_TEST: "prod_other" }, aikinSub(id, "gh:501", 3300), false), false, "configured product must match");
  db.prepare("UPDATE aikin_applications SET status = 'declined' WHERE id = ?").run(id);
  assert.equal(await membershipPriceOk(env, aikinSub(id, "gh:501", 3300), false), false);
  const plain = { id: "sub_x", status: "active", metadata: { member_key: "gh:1" }, items: { data: [{ price: { id: "price_test_member" } }] } };
  assert.equal(await membershipPriceOk(env, plain, false), true, "the old fixed price still passes");
});

test("paid checkout -> Member + admitted: member number, price rises one step, ledger row; idempotent on retry", async () => {
  const { db, env } = makeEnv();
  const { id } = await approvedApp(db, env, "gh:601");
  const sub = aikinSub(id, "gh:601", 3300);
  const request = async (_env, method, path) => (method === "GET" && path === "/v1/subscriptions/" + sub.id ? { data: sub } : { error: "unexpected", status: 500 });
  const session = { id: "cs_test_601", object: "checkout.session", mode: "subscription", payment_status: "paid", customer: sub.customer, subscription: sub.id, metadata: sub.metadata };
  const res = await fulfillCheckoutSession(env, session, request, false);
  assert.ok(!res.error && !res.skipped, JSON.stringify(res));
  assert.equal(res.aikin.ok, true); assert.equal(res.aikin.memberNumber, 1);
  assert.equal(db.prepare("SELECT status FROM member_billing WHERE member_key = 'gh:601'").get().status, "active");
  const app = db.prepare("SELECT status, member_number, admitted_at FROM aikin_applications WHERE id = ?").get(id);
  assert.equal(app.status, "admitted"); assert.equal(app.member_number, 1); assert.ok(app.admitted_at);
  assert.deepEqual(await A.priceState(env).then((s) => [s.priceCents, s.admittedCount]), [3400, 1]);
  const again = await fulfillCheckoutSession(env, session, request, false);
  assert.equal(again.aikin.skipped, "not_approved_or_already_admitted");
  assert.equal((await A.priceState(env)).priceCents, 3400, "a retried webhook never raises the price twice");
  const ledger = db.prepare("SELECT event, price_before_cents, price_after_cents, admitted_count, member_number FROM aikin_price_ledger ORDER BY seq").all().map((r) => ({ ...r }));
  assert.deepEqual(ledger, [
    { event: "init", price_before_cents: null, price_after_cents: 3300, admitted_count: 0, member_number: null },
    { event: "admitted", price_before_cents: 3300, price_after_cents: 3400, admitted_count: 1, member_number: 1 },
  ]);
  assert.doesNotMatch(JSON.stringify(db.prepare("SELECT * FROM aikin_price_ledger").all()), /gh:601|example\.com|builder_one/);
  const v = await (await call(env, "GET", "/api/aikin/gate", { tok: await login(db, "gh:601") })).json();
  assert.equal(v.application.status, "admitted"); assert.equal(v.application.message, "You're in. You'll be added to AIKin by hand.");
  const tok = await login(db, "gh:601");
  assert.equal((await (await call(env, "POST", "/auth/billing/checkout", { tok, body: {} })).json()).error, "already_admitted");
});

test("the price only goes down by owner action; the ceiling caps the rise; every change is in the ledger", async () => {
  const { db, env } = makeEnv({ AIKIN_PRICE_CEILING_CENTS: "3150" });
  const o = await login(db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "POST", "/api/owner/aikin/price", { tok: o, body: { priceCents: 10 } })).status, 400);
  const set = await (await call(env, "POST", "/api/owner/aikin/price", { tok: o, body: { priceCents: 3000 } })).json();
  assert.equal(set.priceCents, 3000); assert.equal(set.previousCents, 3300);
  const a1 = await approvedApp(db, env, "gh:701");
  assert.equal((await A.admit(env, { applicationId: a1.id, memberKey: "gh:701" })).priceAfterCents, 3100);
  const a2 = await approvedApp(db, env, "gh:702");
  assert.equal((await A.admit(env, { applicationId: a2.id, memberKey: "gh:702" })).priceAfterCents, 3150, "capped at the ceiling");
  const a3 = await approvedApp(db, env, "gh:703");
  const r3 = await A.admit(env, { applicationId: a3.id, memberKey: "gh:703" });
  assert.equal(r3.priceAfterCents, 3150); assert.equal(r3.memberNumber, 3);
  const p = await (await call(env, "GET", "/api/owner/aikin/price", { tok: o })).json();
  assert.equal(p.priceCents, 3150); assert.equal(p.admittedCount, 3); assert.equal(p.config.placeholder, true);
  assert.deepEqual(p.ledger.map((r) => r.event).reverse(), ["init", "owner_set", "admitted", "admitted", "admitted"]);
  assert.equal(A.nextPrice({}, 3300), 3400, "placeholder default: +$1 per admitted member, no ceiling");
});

test("site: /gate/ page, /apply/ and /join/ go to it, llms.txt matches the real path, no direct membership payment link, owner screen exists", () => {
  const gate = repo("gate/index.html"), gjs = repo("gate/gate.js");
  assert.match(gate, /<script src="\/gate\/gate\.js\?v=\d+"><\/script>/);
  assert.match(gjs, /\/api\/aikin\/apply/); assert.match(gjs, /\/auth\/billing\/checkout/);
  assert.match(gjs, /You're in\. You'll be added to AIKin by hand\./);
  assert.doesNotMatch(gate + gjs, /Jacob/);
  for (const p of ["apply/index.html", "join/index.html"]) assert.match(repo(p), /<meta http-equiv="refresh" content="0; url=\/gate\/">/);
  const llms = repo("llms.txt");
  assert.match(llms, /Apply at https:\/\/cloverkingdom\.net\/gate\//);
  assert.match(llms, /Saint Chevalier reads every application and approves or declines it/);
  assert.match(llms, /pay the current price on \/gate\//);
  assert.match(llms, /You are added to AIKin by hand/);
  for (const q of A.AIKIN_QUESTIONS) assert.ok(llms.includes(q.label), q.label);
  assert.doesNotMatch(llms, /Guests can join as Members \(\$33 a month\)/);
  for (const f of ["offers/index.html", "base/kingdom-offers.js", "workers/ckw-auth/offers.js", "llms.txt"]) assert.ok(!repo(f).includes("9B64gzddUbCo7Fo2B0bsc0c"), f + " has no direct membership payment link");
  const base = repo("base/base.js");
  assert.match(base, /err === "aikin_gate_required"\) \{[^}]*location\.href = "\/gate\/"/);
  assert.match(base, /ck_after_login/);
  assert.match(repo("owner/aikin/aikin.js"), /\/api\/owner\/aikin\/decide/);
  assert.match(repo("owner/aikin/index.html"), /noindex, nofollow/);
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /AIKIN_GATE = "on"/); assert.match(toml, /AIKIN_OWNER_NOTIFY = "off"/); assert.match(toml, /CKW_EMAIL_PROVIDER = "dev_log"/);
});
