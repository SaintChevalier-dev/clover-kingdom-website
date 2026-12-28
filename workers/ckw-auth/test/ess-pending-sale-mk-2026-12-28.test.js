// 2026-12-28 local draft: pending-sale ess_events rows carry the buyer's recorded MK#, so a signed-in member's pending
// sales show in their DRAGON room ESS bank (GET /api/ess/me entries). Real SQLite, migrations as written. Stripe is mocked:
// no network, no live D1, no real charge. MK#s, emails and login keys below are test-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { createRequire } from "node:module";
import worker from "../index.js";
import { handleWebhook } from "../billing.js";
import { recordPendingSale, mkForPendingSale, ESS_DOORS_BY_PAYMENT_LINK } from "../ess-pending-sale.js";

const require = createRequire(import.meta.url);
const D = require("../../../dragon/dragon.js");
const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const LINK = Object.fromEntries(Object.entries(ESS_DOORS_BY_PAYMENT_LINK).map(([k, v]) => [v, k]));

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
}

// Live-mode env (dummy keys) with the ESS tables. accounts/map/aliases can be left out to model a minimal DB.
function makeEnv({ accounts = true, map = true, aliases = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  if (aliases) db.exec("CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)");
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql", "0023_paid_offer_entitlements.sql"]) db.exec(mig(f));
  if (accounts) db.exec(mig("0025_ess_accounts.sql"));
  if (map) db.exec(mig("0026_ess_mk_map.sql"));
  db.exec(mig("0027_ess_events.sql"));
  db.exec(mig("0029_ckw_member_checkout_consumables.sql"));
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1", STRIPE_WEBHOOK_SECRET_LIVE: "whsec_live_dummy", CKW_ITEM_CHECKOUT_LIVE: "on" };
  return { db, env };
}

async function addLogin(db, id) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login " + id, t, t, t);
  db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES (?, ?, ?, 'active', 'price_test_33', ?, ?)").run(id, "cus_" + id, "sub_" + id, t, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const account = (db, key, mk, held = 0) => db.prepare("INSERT INTO ess_accounts (member_key, mk, held_ess, seat_essence, tier, ledger_generated, updated_at) VALUES (?, ?, ?, 0, 'Seed', NULL, 't')").run(key, mk, held);
const mapMk = (db, mk, key) => db.prepare("INSERT INTO ess_mk_map (mk, member_key, recorded_by, recorded_ref, updated_at) VALUES (?, ?, 'op', 'record', 't')").run(mk, key);
const alias = (db, member, al) => db.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES (?, ?)").run(al, member);
const events = (db) => db.prepare("SELECT * FROM ess_events ORDER BY recorded_at, id").all();

async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function webhook(env, event, request) {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  return handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET_LIVE, payload, t), request, t);
}
let n = 0;
function paidCheckout({ mode = "payment", link = LINK.book, metadata = {}, email = null, customerEmail = null, session } = {}) {
  n++;
  const obj = { id: session || "cs_live_private_" + n, object: "checkout.session", mode, payment_status: "paid", payment_link: link, metadata, amount_total: 3300, currency: "usd" };
  if (email) obj.customer_details = { email };
  if (customerEmail) obj.customer_email = customerEmail;
  return { id: "evt_private_" + n, type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000), data: { object: obj } };
}
const get = (env, tok) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/ess/me", { method: "GET", headers: { Origin: SITE, Cookie: "__Host-ckw_session=" + tok } }), env);
async function me(env, tok) {
  const r = await get(env, tok);
  assert.equal(r.status, 200);
  return r.json();
}
const pendingSources = (j) => j.entries.filter((e) => e.status === "pending_seal").map((e) => e.source);
function noLeaks(j) {
  const text = JSON.stringify(j);
  assert.doesNotMatch(text, /evt_private|cs_live|cs_test|MK\d|MK-\d|MK#|em:|gh:|@|3300|amount/i, "no Stripe ids, money amounts, emails, login keys or MK#s: " + text);
}

test("member with a recorded MK# (ess_accounts.mk): site checkout pending sale writes mk and shows in GET /api/ess/me entries and the DRAGON ESS bank", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "em:alice");
  const other = await addLogin(db, "gh:bob");
  account(db, "em:alice", "MK-0001", 0);
  account(db, "gh:bob", "MK0002", 0);
  const memEv = paidCheckout({ mode: "subscription", link: null, metadata: { member_key: "em:alice" } });
  memEv.data.object.subscription = "sub_em:alice";
  const out = await webhook(env, memEv, async () => ({ data: { id: "sub_em:alice", status: "active", customer: "cus_em:alice", metadata: { member_key: "em:alice" }, items: { data: [{ price: { id: "price_1UgzW4Fk3QjSH3ekTmwqlaEs" } }] } } }));
  assert.equal(out.ok, true, JSON.stringify(out));
  const rows = events(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mk, "MK0001", "stored normalized");
  assert.equal(rows[0].status, "pending_seal");
  assert.equal(rows[0].ess_delta, 0);
  const j = await me(env, tok);
  assert.deepEqual(pendingSources(j), ["Sale recorded, waiting for the seal: Membership"]);
  noLeaks(j);
  assert.deepEqual(pendingSources(await me(env, other)), [], "another member never sees it");
  const bank = D.essBreakdown(j);
  assert.equal(bank.breakdown.available, true);
  assert.deepEqual(bank.breakdown.entries.map((e) => [e.source, e.amountText, e.status]), [["Sale recorded, waiting for the seal: Membership", "0", "pending_seal"]]);
});

test("member mapped only in ess_mk_map (MK#0001 spelling) gets the pending sale stamped", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "gh:bob");
  mapMk(db, "MK#0001", "gh:bob");
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:bob", offer_id: "book" }, link: null }));
  assert.equal(events(db)[0].mk, "MK0001");
  assert.deepEqual(pendingSources(await me(env, tok)), ["Sale recorded, waiting for the seal: Book"]);
});

test("linked login key: checkout by an alias login stamps the MK# recorded on the main login, and both logins see it", async () => {
  const { db, env } = makeEnv();
  const main = await addLogin(db, "em:alice");
  const al = await addLogin(db, "gh:alice2");
  alias(db, "em:alice", "gh:alice2");
  mapMk(db, "MK0003", "em:alice");
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:alice2", offer_id: "spark" }, link: null }));
  assert.equal(events(db)[0].mk, "MK0003");
  assert.deepEqual(pendingSources(await me(env, al)), ["Sale recorded, waiting for the seal: Spark"]);
  assert.deepEqual(pendingSources(await me(env, main)), ["Sale recorded, waiting for the seal: Spark"]);
});

test("linked login key the other way: checkout by the main login stamps the MK# recorded on its alias", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "em:alice");
  alias(db, "em:alice", "gh:alice2");
  account(db, "gh:alice2", "MK0004");
  await webhook(env, paidCheckout({ metadata: { member_key: "em:alice", offer_id: "guided" }, link: null }));
  assert.equal(events(db)[0].mk, "MK0004");
});

test("buyer email: a payment link sale with no member key resolves em:<lowercased buyer email>", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "em:carol@example.test");
  mapMk(db, "MK0005", "em:carol@example.test");
  await webhook(env, paidCheckout({ link: LINK["sme-pack"], email: "  Carol@Example.TEST " }));
  const rows = events(db);
  assert.equal(rows[0].mk, "MK0005");
  assert.doesNotMatch(JSON.stringify(rows), /carol@example/i, "buyer email is never stored");
  const j = await me(env, tok);
  assert.deepEqual(pendingSources(j), ["Sale recorded, waiting for the seal: SME Pack"]);
  noLeaks(j);
});

test("buyer email from customer_email when customer_details is absent", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "em:carol@example.test");
  account(db, "em:carol@example.test", "MK0005");
  await webhook(env, paidCheckout({ link: LINK.book, customerEmail: "carol@example.test" }));
  assert.equal(events(db)[0].mk, "MK0005");
});

test("member key with no recorded MK# falls back to the buyer email key", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "gh:dave");
  mapMk(db, "MK0006", "em:dave@example.test");
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:dave", offer_id: "book" }, link: null, email: "dave@example.test" }));
  assert.equal(events(db)[0].mk, "MK0006");
});

test("member key MK# and buyer email MK# disagree: mk stays NULL and nobody sees the sale", async () => {
  const { db, env } = makeEnv();
  const a = await addLogin(db, "gh:erin");
  const c = await addLogin(db, "em:other@example.test");
  mapMk(db, "MK0007", "gh:erin");
  mapMk(db, "MK0008", "em:other@example.test");
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:erin", offer_id: "book" }, link: null, email: "other@example.test" }));
  assert.equal(events(db).length, 1);
  assert.equal(events(db)[0].mk, null);
  assert.deepEqual((await me(env, a)).entries, []);
  assert.deepEqual((await me(env, c)).entries, []);
});

test("anonymous buyer (no member key, no email) leaves mk NULL", async () => {
  const { db, env } = makeEnv();
  const a = await addLogin(db, "em:alice");
  account(db, "em:alice", "MK0001");
  await webhook(env, paidCheckout({ link: LINK.book }));
  assert.equal(events(db).length, 1);
  assert.equal(events(db)[0].mk, null);
  assert.deepEqual((await me(env, a)).entries, []);
});

test("anonymous buyer whose email is not recorded to any MK# leaves mk NULL", async () => {
  const { db, env } = makeEnv();
  await webhook(env, paidCheckout({ link: LINK.book, email: "stranger@example.test" }));
  assert.equal(events(db)[0].mk, null);
});

test("unmapped member (signed in, no recorded MK#) leaves mk NULL", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "gh:frank");
  account(db, "gh:frank", null);
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:frank", offer_id: "roster" }, link: null }));
  assert.equal(events(db)[0].mk, null);
  assert.deepEqual((await me(env, tok)).entries, []);
});

test("conflicting MK#s on the member's records leave mk NULL", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "em:alice");
  account(db, "em:alice", "MK0001");
  mapMk(db, "MK0002", "em:alice");
  await webhook(env, paidCheckout({ metadata: { member_key: "em:alice", offer_id: "book" }, link: null }));
  assert.equal(events(db).length, 1);
  assert.equal(events(db)[0].mk, null);
  assert.deepEqual((await me(env, tok)).entries, []);
});

test("conflicting MK#s across linked logins leave mk NULL", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "em:alice");
  alias(db, "em:alice", "gh:alice2");
  mapMk(db, "MK0001", "em:alice");
  account(db, "gh:alice2", "MK0009");
  await webhook(env, paidCheckout({ metadata: { member_key: "gh:alice2", offer_id: "book" }, link: null }));
  assert.equal(events(db)[0].mk, null);
});

test("client_reference_id is never used as the member key", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "em:alice");
  account(db, "em:alice", "MK0001");
  const ev = paidCheckout({ link: LINK.book });
  ev.data.object.client_reference_id = "em:alice";
  await webhook(env, ev);
  assert.equal(events(db)[0].mk, null);
});

for (const missing of [{ accounts: false, map: false }, { accounts: false }, { map: false }, { aliases: false }]) {
  test("missing tables " + JSON.stringify(missing) + " never break pending-sale recording", async () => {
    const { db, env } = makeEnv(missing);
    const r = await recordPendingSale(env, paidCheckout({ metadata: { member_key: "em:alice", offer_id: "book" }, link: null, email: "alice@example.test" }));
    assert.equal(r.recorded, true, JSON.stringify(r));
    const rows = events(db);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].status, "pending_seal");
    if (missing.accounts === false && missing.map === false) assert.equal(rows[0].mk, null);
    const out = await webhook(env, paidCheckout({ link: LINK.spark }));
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(events(db).length, 2);
  });
}

test("missing ess_accounts but ess_mk_map present still stamps from ess_mk_map", async () => {
  const { db, env } = makeEnv({ accounts: false });
  mapMk(db, "MK0010", "em:alice");
  const r = await recordPendingSale(env, paidCheckout({ metadata: { member_key: "em:alice", offer_id: "book" }, link: null }));
  assert.equal(r.recorded, true);
  assert.equal(events(db)[0].mk, "MK0010");
});

test("a lookup error leaves mk NULL and still records the sale", async () => {
  const { db, env } = makeEnv();
  const real = env.DB;
  env.DB = { prepare(q) { if (/ess_accounts|ess_mk_map|member_aliases/.test(q)) throw new Error("D1_ERROR: network connection lost"); return real.prepare(q); } };
  const r = await recordPendingSale(env, paidCheckout({ metadata: { member_key: "em:alice", offer_id: "book" }, link: null }));
  assert.equal(r.recorded, true, JSON.stringify(r));
  assert.equal(events(db)[0].mk, null);
  assert.equal(await mkForPendingSale(env, { metadata: { member_key: "em:alice" } }), null);
});

test("redelivery of the same sale stays one row and keeps its mk", async () => {
  const { db, env } = makeEnv();
  await addLogin(db, "em:alice");
  account(db, "em:alice", "MK0001");
  const ev = paidCheckout({ metadata: { member_key: "em:alice", offer_id: "book" }, link: null });
  await webhook(env, ev);
  const again = await webhook(env, ev);
  assert.equal(again.duplicate, true);
  assert.equal(events(db).length, 1);
  assert.equal(events(db)[0].mk, "MK0001");
});

// Member item checkout (checkout.js): metadata already carries the session member key.
let realFetch;
test.before(() => { realFetch = globalThis.fetch; });
test.after(() => { globalThis.fetch = realFetch; });
function mockStripe(id) {
  const calls = [];
  globalThis.fetch = async (u, init) => {
    if (!String(u).startsWith("https://api.stripe.com/")) throw new Error("unmocked " + u);
    calls.push(new URLSearchParams(init && init.body ? String(init.body) : ""));
    return { ok: true, status: 200, json: async () => ({ id, url: "https://checkout.stripe.com/c/pay/" + id, livemode: true }) };
  };
  return calls;
}
const ITEM = { item_name: "Test item", seller_url: "https://mouthology.com/products/10-nanohydroxyapatite-toothpaste", unit_price_cents: 1200, quantity: 1 };
async function openItemCheckout(env, tok) {
  return (await worker.fetch(new Request("https://auth.cloverkingdom.net/api/checkout/session", { method: "POST",
    headers: { Origin: SITE, Cookie: "__Host-ckw_session=" + tok, "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9" }, body: JSON.stringify(ITEM) }), env)).json();
}

test("member item checkout: session metadata carries member_key, and the live webhook stamps the member's MK#", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "member6");
  mapMk(db, "MK0011", "member6");
  const calls = mockStripe("cs_live_item_1");
  const j = await openItemCheckout(env, tok);
  assert.equal(j.ok, true, JSON.stringify(j));
  assert.equal(calls[0].get("metadata[member_key]"), "member6");
  assert.equal(calls[0].get("metadata[ckw_kind]"), "ckw_member_item");
  const out = await webhook(env, { id: "evt_item_1", type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000),
    data: { object: { id: "cs_live_item_1", mode: "payment", payment_status: "paid", amount_total: 1200, currency: "usd",
      metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id, member_key: "member6", track_as_consumable: "0" } } } });
  assert.equal(out.ok, true, JSON.stringify(out));
  const rows = events(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].door, "ckw-item-checkout");
  assert.equal(rows[0].mk, "MK0011");
  assert.deepEqual(pendingSources(await me(env, tok)), ["Sale recorded, waiting for the seal"]);
});

test("member item checkout: webhook session without metadata.member_key uses the order's own member", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(db, "member7");
  account(db, "member7", "MK0012");
  mockStripe("cs_live_item_2");
  const j = await openItemCheckout(env, tok);
  assert.equal(j.ok, true, JSON.stringify(j));
  await webhook(env, { id: "evt_item_2", type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000),
    data: { object: { id: "cs_live_item_2", mode: "payment", payment_status: "paid", amount_total: 1200, currency: "usd",
      metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id } } } });
  const rows = events(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mk, "MK0012");
});

test("member item checkout: missing ess_mk_map and ess_accounts still records the pending row with mk NULL", async () => {
  const { db, env } = makeEnv({ accounts: false, map: false });
  const tok = await addLogin(db, "member8");
  mockStripe("cs_live_item_3");
  const j = await openItemCheckout(env, tok);
  assert.equal(j.ok, true, JSON.stringify(j));
  const out = await webhook(env, { id: "evt_item_3", type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000),
    data: { object: { id: "cs_live_item_3", mode: "payment", payment_status: "paid", amount_total: 1200, currency: "usd",
      metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id, member_key: "member8" } } } });
  assert.equal(out.ok, true, JSON.stringify(out));
  const rows = events(db);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].mk, null);
  const order = db.prepare("SELECT status FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(order.status, "paid_pending_fulfillment");
});
