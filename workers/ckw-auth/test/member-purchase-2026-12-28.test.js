// 2026-12-28: Member in-chat assisted purchase (member-purchase.js, schema update 0033) + WWW safety-check route.
// Real SQLite behind a D1-shaped adapter. Stripe is mocked: no network, no live D1, no real charge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { containsCardData } from "../member-purchase.js";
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
  db.exec(mig("0033_member_purchase_orders.sql"));
  db.exec(mig("0033_member_purchase_orders.sql")); // re-runnable
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } }, STRIPE_SECRET_KEY_TEST: "sk_test_dummy", STRIPE_PUBLISHABLE_KEY_TEST: "pk_test_dummy12345", ...extra } };
}
async function addLogin(db, id, { paid = false } = {}) {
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
const SHIP = { name: "Test Member", line1: "100 Main St", city: "Austin", state: "TX", postal_code: "78701", country: "US" };
const ITEM = { item_name: "Desk lamp", item_url: "https://lamps.example.com/products/desk-lamp", unit_price_cents: 2499, quantity: 2, shipping: SHIP };

let realFetch;
test.before(() => { realFetch = globalThis.fetch; });
test.after(() => { globalThis.fetch = realFetch; });
let stripeCalls, piState;
function mockStripe() {
  stripeCalls = []; piState = { status: "requires_payment_method" };
  globalThis.fetch = async (u, init) => {
    const url = String(u);
    if (!url.startsWith("https://api.stripe.com/")) {
      if (url.startsWith("https://lamps.example.com/")) return new Response("", { status: 200, headers: { "x-frame-options": "SAMEORIGIN" } });
      throw new Error("unmocked " + url);
    }
    const params = new URLSearchParams(init && init.body ? String(init.body) : "");
    stripeCalls.push({ url, method: init && init.method, params });
    if (url.endsWith("/v1/payment_intents") && init.method === "POST") return Response.json({ id: "pi_test1", client_secret: "pi_test1_secret_abc", status: "requires_payment_method", livemode: false });
    if (url.includes("/capture")) { piState.status = "succeeded"; return Response.json({ id: "pi_test1", status: "succeeded" }); }
    if (url.includes("/cancel")) { piState.status = "canceled"; return Response.json({ id: "pi_test1", status: "canceled" }); }
    if (url.includes("/v1/payment_intents/pi_test1")) return Response.json({ id: "pi_test1", status: piState.status, amount: 4998, amount_capturable: piState.status === "requires_capture" ? 4998 : 0 });
    return Response.json({});
  };
}

test("guests and logged-in unpaid accounts cannot start a Member purchase (403 member_required), nothing written, no Stripe call", async () => {
  const { db, env } = makeEnv(); mockStripe();
  const unpaid = await addLogin(db, "u1", { paid: false });
  for (const tok of [undefined, unpaid]) {
    const r = await call(env, "POST", "/api/member/purchase-intent", { tok, body: ITEM });
    assert.equal(r.status, 403);
    const j = await r.json(); assert.equal(j.error, "member_required"); assert.match(j.note, /Member perk/);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM member_purchase_orders").get().n, 0);
  assert.equal(stripeCalls.length, 0);
});

test("member purchase creates a manual-capture PaymentIntent; card data is refused and never stored", async () => {
  const { db, env } = makeEnv(); mockStripe();
  const tok = await addLogin(db, "m1", { paid: true });
  const bad = await call(env, "POST", "/api/member/purchase-intent", { tok, body: { ...ITEM, card_number: "4242424242424242" } });
  assert.equal(bad.status, 400); assert.equal((await bad.json()).error, "card_data_not_accepted");
  const bad2 = await call(env, "POST", "/api/member/purchase-intent", { tok, body: { ...ITEM, shipping: { ...SHIP, line2: "4242 4242 4242 4242" } } });
  assert.equal(bad2.status, 400);
  assert.equal(containsCardData({ note: "4242424242424242" }), true);
  assert.equal(containsCardData({ note: "order 12345" }), false);
  assert.equal(stripeCalls.length, 0);
  const r = await call(env, "POST", "/api/member/purchase-intent", { tok, body: ITEM });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.order.status, "awaiting_payment");
  assert.equal(j.order.total_cents, 4998);
  assert.equal(j.order.verified_domain, "lamps.example.com");
  assert.ok(j.order.shipping_ref);
  assert.equal(j.publishable_key, "pk_test_dummy12345");
  assert.match(j.client_secret, /^pi_test1_secret_/);
  const c = stripeCalls[0];
  assert.equal(c.params.get("capture_method"), "manual");
  assert.equal(c.params.get("amount"), "4998");
  assert.equal(c.params.get("shipping[address][city]"), "Austin");
  const cols = db.prepare("PRAGMA table_info(member_purchase_orders)").all().map((x) => x.name).join(" ");
  assert.doesNotMatch(cols, /card|cvc|cvv|pan/i);
  const row = db.prepare("SELECT * FROM member_purchase_orders").get();
  assert.doesNotMatch(JSON.stringify(row), /4242/);
  assert.equal(JSON.stringify(j.order).includes("Main St"), false, "street address not echoed to the browser");
});

test("missing publishable key is reported honestly and nothing is authorized", async () => {
  const { db, env } = makeEnv({ STRIPE_PUBLISHABLE_KEY_TEST: undefined }); mockStripe();
  const tok = await addLogin(db, "m1", { paid: true });
  const r = await call(env, "POST", "/api/member/purchase-intent", { tok, body: ITEM });
  const j = await r.json();
  assert.equal(r.status, 503); assert.equal(j.error, "stripe_publishable_key_missing");
  assert.equal(j.order.status, "failed");
  assert.equal(stripeCalls.length, 0);
});

test("status moves to queued only after Stripe says authorized; on_its_way only after owner fulfillment records shipping", async () => {
  const { db, env } = makeEnv(); mockStripe();
  const tok = await addLogin(db, "m1", { paid: true });
  const owner = await addLogin(db, OWNER_DISCORD_ID, { paid: true });
  const created = await (await call(env, "POST", "/api/member/purchase-intent", { tok, body: ITEM })).json();
  const id = created.order.id;
  let s = await (await call(env, "POST", "/api/member/purchase-orders/" + id + "/sync", { tok, body: {} })).json();
  assert.equal(s.order.status, "awaiting_payment");
  piState.status = "requires_capture";
  s = await (await call(env, "POST", "/api/member/purchase-orders/" + id + "/sync", { tok, body: {} })).json();
  assert.equal(s.order.status, "order_queued_for_fulfillment");
  assert.equal(s.order.on_its_way, false);
  assert.doesNotMatch(s.order.status_line, /^Your item is on its way/);
  assert.match(s.order.status_line, /not on its way/);
  const other = await addLogin(db, "m2", { paid: true });
  assert.equal((await call(env, "GET", "/api/member/purchase-orders/" + id, { tok: other })).status, 404);
  // member cannot run fulfillment
  assert.equal((await call(env, "POST", "/api/owner/purchase-orders/" + id + "/fulfill", { tok, body: { action: "shipped" } })).status, 403);
  // shipped before placed is refused
  let f = await call(env, "POST", "/api/owner/purchase-orders/" + id + "/fulfill", { tok: owner, body: { action: "shipped", tracking_number: "1Z999" } });
  assert.equal(f.status, 409);
  f = await call(env, "POST", "/api/owner/purchase-orders/" + id + "/fulfill", { tok: owner, body: { action: "placed", merchant_order_ref: "LAMP-77" } });
  assert.equal(f.status, 200, await f.clone().text());
  assert.ok(stripeCalls.some((c) => c.url.includes("/capture")));
  let mid = await (await call(env, "GET", "/api/member/purchase-orders/" + id, { tok })).json();
  assert.equal(mid.order.status, "order_queued_for_fulfillment");
  f = await call(env, "POST", "/api/owner/purchase-orders/" + id + "/fulfill", { tok: owner, body: { action: "shipped", tracking_number: "1Z999", tracking_carrier: "UPS" } });
  const fj = await f.json();
  assert.equal(fj.order.status, "on_its_way"); assert.equal(fj.order.on_its_way, true); assert.match(fj.order.status_line, /on its way \(UPS 1Z999\)/);
  assert.equal(db.prepare("SELECT shipping_json FROM member_purchase_orders WHERE id = ?").get(id).shipping_json, null, "shipping details cleared after shipping");
});

test("safety-check route: guests allowed from the site origin, foreign origin refused", async () => {
  const { env } = makeEnv(); mockStripe();
  const r = await call(env, "POST", "/api/universe/safety-check", { body: { url: "https://lamps.example.com/products/desk-lamp" } });
  const j = await r.json();
  assert.equal(r.status, 200, JSON.stringify(j));
  assert.equal(j.verdict, "passed"); assert.equal(j.embed.embeddable, false); assert.equal(j.embed.reason, "x_frame_options_sameorigin");
  const ssrf = await (await call(env, "POST", "/api/universe/safety-check", { body: { url: "https://127.0.0.1/" } })).json();
  assert.equal(ssrf.verdict, "blocked");
  assert.equal((await call(env, "POST", "/api/universe/safety-check", { body: { url: "https://lamps.example.com/" }, origin: "https://evil.example" })).status, 403);
});
