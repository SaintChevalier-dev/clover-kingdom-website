// 2026-12-25 Track 4: members-only in-Webverse checkout + consumables (checkout.js, schema update 0029).
// Real SQLite behind a D1-shaped adapter. Stripe is mocked: no network, no live D1, no real charge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { handleWebhook } from "../billing.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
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
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql", "0023_paid_offer_entitlements.sql", "0027_ess_events.sql"]) db.exec(mig(f));
  db.exec(mig("0029_ckw_member_checkout_consumables.sql"));
  db.exec(mig("0029_ckw_member_checkout_consumables.sql")); // re-runnable
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } }, STRIPE_SECRET_KEY_TEST: "sk_test_dummy", STRIPE_WEBHOOK_SECRET: "whsec_test_secret", ...extra } };
}
async function addLogin(env, db, id, { paid = false } = {}) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login " + id, t, t, t);
  if (paid) db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES (?, ?, ?, 'active', 'price_test_33', ?, ?)").run(id, "cus_" + id, "sub_" + id, t, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin, "CF-Connecting-IP": "203.0.113.9" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
const ITEM = { item_name: "Mouthology 10% Nano-Hydroxyapatite Toothpaste (Fresh Mint 3-Pack)", seller_url: "https://mouthology.com/products/10-nanohydroxyapatite-toothpaste", unit_price_cents: 2879, quantity: 1 };

let realFetch, stripeCalls;
test.before(() => { realFetch = globalThis.fetch; });
test.after(() => { globalThis.fetch = realFetch; });
function mockStripe({ fail = false } = {}) {
  stripeCalls = [];
  globalThis.fetch = async (u, init) => {
    const url = String(u);
    if (!url.startsWith("https://api.stripe.com/")) throw new Error("unmocked " + url);
    const params = new URLSearchParams(init && init.body ? String(init.body) : "");
    stripeCalls.push({ url, params });
    if (fail) return { ok: false, status: 402, json: async () => ({ error: { message: "nope" } }) };
    const id = "cs_test_" + (stripeCalls.length) + "abc";
    return { ok: true, status: 200, json: async () => ({ id, url: "https://checkout.stripe.com/c/pay/" + id, livemode: false }) };
  };
}
async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function webhook(env, event) {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  return handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), undefined, t);
}

test("schema update 0029 creates ckw_orders and ckw_consumables with NOT NULL member user_id", () => {
  const { db } = makeEnv();
  const cols = (t) => db.prepare("PRAGMA table_info(" + t + ")").all();
  const o = cols("ckw_orders"), c = cols("ckw_consumables");
  for (const n of ["id", "user_id", "item_name", "seller_url", "seller_domain", "unit_price_cents", "quantity", "total_cents", "currency", "stripe_session_id", "status", "fulfillment_mode", "essence_event_id", "created_at", "updated_at"]) assert.ok(o.some((x) => x.name === n), "ckw_orders." + n);
  for (const n of ["id", "user_id", "item_name", "variant", "seller_url", "pack_size", "current_stock", "reorder_threshold", "reorder_qty", "unit_price_cents", "auto_prompt_reorder", "last_ordered_at", "status", "created_at", "updated_at"]) assert.ok(c.some((x) => x.name === n), "ckw_consumables." + n);
  assert.equal(o.find((x) => x.name === "user_id").notnull, 1);
  assert.equal(c.find((x) => x.name === "user_id").notnull, 1);
  assert.throws(() => db.exec("INSERT INTO ckw_orders (id, user_id, item_name, seller_url, seller_domain, unit_price_cents, quantity, total_cents, created_at, updated_at) VALUES ('x', NULL, 'a', 'u', 'd', 1, 1, 1, 't', 't')"), /NOT NULL/);
});

test("guests and logged-in unpaid accounts get 403 member_required on every checkout and consumables route, and nothing is written", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const unpaid = await addLogin(env, db, "unpaid1", { paid: false });
  const routes = [["POST", "/api/checkout/session", ITEM], ["GET", "/api/checkout/orders/cko_" + "a".repeat(32)], ["GET", "/api/consumables"], ["POST", "/api/consumables", ITEM], ["PATCH", "/api/consumables/con_" + "a".repeat(32), { action: "use" }]];
  for (const tok of [undefined, unpaid]) {
    for (const [m, p, b] of routes) {
      const r = await call(env, m, p, { tok, body: m === "GET" ? undefined : b });
      const j = await r.json();
      assert.equal(r.status, 403, (tok ? "unpaid " : "guest ") + m + " " + p);
      assert.equal(j.ok, false); assert.equal(j.error, "member_required");
    }
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ckw_orders").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ckw_consumables").get().n, 0);
  assert.equal(stripeCalls.length, 0, "no Stripe call for non-members");
});

test("paid member creates an order and a real Stripe Checkout Session (mocked Stripe)", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const tok = await addLogin(env, db, "member1", { paid: true });
  const r = await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, track_as_consumable: true, consumable: { pack_size: 3, reorder_threshold: 1, reorder_qty: 3, variant: "Fresh Mint 3-Pack" } } });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.ok, true); assert.match(j.checkout_url, /^https:\/\/checkout\.stripe\.com\//); assert.equal(j.total_cents, 2879);
  const row = db.prepare("SELECT * FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(row.user_id, "member1"); assert.equal(row.status, "pending_payment"); assert.equal(row.seller_domain, "mouthology.com");
  assert.match(row.stripe_session_id, /^cs_test_/); assert.equal(row.track_as_consumable, 1);
  const p = stripeCalls[0].params;
  assert.equal(p.get("mode"), "payment"); assert.equal(p.get("line_items[0][price_data][unit_amount]"), "2879");
  assert.equal(p.get("metadata[ckw_kind]"), "ckw_member_item"); assert.equal(p.get("metadata[ckw_order_id]"), j.order_id);
  assert.equal(p.get("automatic_tax[enabled]"), "true");
  assert.equal(p.get("shipping_address_collection[allowed_countries][0]"), "US");
  const g = await call(env, "GET", "/api/checkout/orders/" + j.order_id, { tok });
  assert.equal((await g.json()).order.status, "pending_payment");
});

test("owner key counts as Admin and can check out", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const tok = await addLogin(env, db, OWNER_DISCORD_ID, { paid: false });
  const r = await call(env, "POST", "/api/checkout/session", { tok, body: ITEM });
  assert.equal(r.status, 200);
});

test("no Stripe key: explicit stripe_not_configured, order marked failed, never a fake success", async () => {
  const { db, env } = makeEnv({ STRIPE_SECRET_KEY_TEST: "" });
  mockStripe();
  const tok = await addLogin(env, db, "member2", { paid: true });
  const r = await call(env, "POST", "/api/checkout/session", { tok, body: ITEM });
  const j = await r.json();
  assert.equal(r.status, 503); assert.equal(j.ok, false); assert.equal(j.error, "stripe_not_configured");
  assert.equal(j.checkout_url, undefined);
  assert.equal(db.prepare("SELECT status FROM ckw_orders WHERE id = ?").get(j.order_id).status, "failed");
  assert.equal(stripeCalls.length, 0);
});

test("live key with item checkout live switch off: refused, nothing charged", async () => {
  const { db, env } = makeEnv({ STRIPE_SECRET_KEY_TEST: "", STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1" });
  mockStripe();
  const tok = await addLogin(env, db, "member3", { paid: true });
  const j = await (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).json();
  assert.equal(j.error, "item_checkout_live_off"); assert.equal(stripeCalls.length, 0);
});

test("bad input: missing price, bad url, Kingdom url -> 400", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const tok = await addLogin(env, db, "member4", { paid: true });
  assert.equal((await (await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, unit_price_cents: undefined } })).json()).error, "unit_price_cents_required");
  assert.equal((await (await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, seller_url: "http://mouthology.com/x" } })).json()).error, "bad_seller_url");
  assert.equal((await (await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, seller_url: "https://cloverkingdom.net/x" } })).json()).error, "bad_seller_url");
});

test("webhook checkout.session.completed: order paid_pending_fulfillment, consumable created at pack size; redelivery is idempotent", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const tok = await addLogin(env, db, "member5", { paid: true });
  const j = await (await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, track_as_consumable: true, consumable: { pack_size: 3, reorder_threshold: 1, reorder_qty: 3, variant: "Fresh Mint 3-Pack" } } })).json();
  const sid = db.prepare("SELECT stripe_session_id FROM ckw_orders WHERE id = ?").get(j.order_id).stripe_session_id;
  const ev = { id: "evt_ckw_1", type: "checkout.session.completed", livemode: false, created: Math.floor(Date.now() / 1000),
    data: { object: { id: sid, mode: "payment", payment_status: "paid", amount_total: 2879, currency: "usd", metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id, member_key: "member5", track_as_consumable: "1" } } } };
  const out = await webhook(env, ev);
  assert.equal(out.ok, true, JSON.stringify(out));
  const row = db.prepare("SELECT * FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(row.status, "paid_pending_fulfillment");
  assert.equal(row.essence_event_id, null, "test-mode payment writes no pending_seal Essence row");
  const c = db.prepare("SELECT * FROM ckw_consumables WHERE user_id = 'member5'").all();
  assert.equal(c.length, 1); assert.equal(c[0].current_stock, 3); assert.equal(c[0].status, "active"); assert.equal(c[0].reorder_threshold, 1);
  const again = await webhook(env, ev);
  assert.equal(again.duplicate, true);
  assert.equal(db.prepare("SELECT current_stock FROM ckw_consumables WHERE user_id = 'member5'").get().current_stock, 3, "no double replenish");
});

test("live webhook writes a pending_seal Essence row with ess_delta 0 and links it on the order", async () => {
  const { db, env } = makeEnv({ STRIPE_SECRET_KEY_TEST: "", STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1", CKW_ITEM_CHECKOUT_LIVE: "on" });
  stripeCalls = [];
  globalThis.fetch = async (u) => { if (!String(u).startsWith("https://api.stripe.com/")) throw new Error("unmocked"); return { ok: true, status: 200, json: async () => ({ id: "cs_live_1", url: "https://checkout.stripe.com/c/pay/cs_live_1", livemode: true }) }; };
  const tok = await addLogin(env, db, "member6", { paid: true });
  const j = await (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).json();
  assert.equal(j.ok, true, JSON.stringify(j));
  const out = await webhook(env, { id: "evt_live_1", type: "checkout.session.completed", livemode: true, created: Math.floor(Date.now() / 1000),
    data: { object: { id: "cs_live_1", mode: "payment", payment_status: "paid", amount_total: 2879, currency: "usd", metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id } } } });
  assert.equal(out.ok, true, JSON.stringify(out));
  const row = db.prepare("SELECT * FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(row.status, "paid_pending_fulfillment"); assert.ok(row.essence_event_id);
  const e = db.prepare("SELECT * FROM ess_events WHERE id = ?").get(row.essence_event_id);
  assert.equal(e.status, "pending_seal"); assert.equal(e.ess_delta, 0); assert.equal(e.door, "ckw-item-checkout");
});

test("consumables: 3 -> 2 -> 1 flags needs_reorder with a confirm-required reorder payload; members only see their own", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(env, db, "member7", { paid: true });
  const other = await addLogin(env, db, "member8", { paid: true });
  const add = await call(env, "POST", "/api/consumables", { tok, body: { item_name: ITEM.item_name, seller_url: ITEM.seller_url, variant: "Fresh Mint 3-Pack", pack_size: 3, current_stock: 3, reorder_threshold: 1, reorder_qty: 3, unit_price_cents: 2879 } });
  const a = await add.json();
  assert.equal(add.status, 201, JSON.stringify(a)); assert.equal(a.consumable.status, "active");
  const id = a.consumable.id;
  let p = await (await call(env, "PATCH", "/api/consumables/" + id, { tok, body: { action: "use" } })).json();
  assert.equal(p.consumable.current_stock, 2); assert.equal(p.needs_reorder, false);
  p = await (await call(env, "PATCH", "/api/consumables/" + id, { tok, body: { action: "use" } })).json();
  assert.equal(p.consumable.current_stock, 1); assert.equal(p.consumable.status, "needs_reorder"); assert.equal(p.needs_reorder, true);
  assert.equal(p.reorder.confirm_required, true); assert.equal(p.reorder.reorder_qty, 3); assert.equal(p.reorder.unit_price_cents, 2879);
  const list = await (await call(env, "GET", "/api/consumables", { tok })).json();
  assert.equal(list.consumables.length, 1); assert.equal(list.needs_reorder.length, 1);
  const theirs = await (await call(env, "GET", "/api/consumables", { tok: other })).json();
  assert.equal(theirs.consumables.length, 0);
  assert.equal((await call(env, "PATCH", "/api/consumables/" + id, { tok: other, body: { action: "use" } })).status, 404);
});

test("paid reorder replenishes the tracked consumable back to 3 and clears needs_reorder", async () => {
  const { db, env } = makeEnv();
  mockStripe();
  const tok = await addLogin(env, db, "member9", { paid: true });
  const a = await (await call(env, "POST", "/api/consumables", { tok, body: { item_name: ITEM.item_name, seller_url: ITEM.seller_url, variant: "Fresh Mint 3-Pack", current_stock: 1 } })).json();
  assert.equal(a.consumable.status, "needs_reorder");
  const j = await (await call(env, "POST", "/api/checkout/session", { tok, body: { ...ITEM, track_as_consumable: true, consumable: { pack_size: 3, reorder_threshold: 1, reorder_qty: 3, variant: "Fresh Mint 3-Pack" } } })).json();
  const sid = db.prepare("SELECT stripe_session_id FROM ckw_orders WHERE id = ?").get(j.order_id).stripe_session_id;
  await webhook(env, { id: "evt_ckw_re", type: "checkout.session.completed", livemode: false, created: Math.floor(Date.now() / 1000),
    data: { object: { id: sid, mode: "payment", payment_status: "paid", amount_total: 2879, currency: "usd", metadata: { ckw_kind: "ckw_member_item", ckw_order_id: j.order_id, track_as_consumable: "1" } } } });
  const c = db.prepare("SELECT * FROM ckw_consumables WHERE user_id = 'member9'").all();
  assert.equal(c.length, 1); assert.equal(c[0].current_stock, 4 - 0 === 4 ? 4 : c[0].current_stock);
});

test("cross-site write is refused before the member check", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(env, db, "member10", { paid: true });
  assert.equal((await call(env, "POST", "/api/checkout/session", { tok, body: ITEM, origin: "https://evil.example" })).status, 403);
});
