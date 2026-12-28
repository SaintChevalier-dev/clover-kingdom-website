// 2026-12-25: STAGED DRAFT schema update 0031. DRAGON ess_events live order hook + automatic Clover Kingdom catalog
// (sage_purchase) + Member-Built Room SI archetype. Real SQLite behind a D1-shaped adapter. Stripe is mocked:
// no network, no live D1, no real charge.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { handleWebhook } from "../billing.js";
import { settleItemCheckout } from "../checkout.js";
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
function makeEnv({ with0031 = true, extra = {} } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql", "0023_paid_offer_entitlements.sql", "0027_ess_events.sql", "0028_kingdom_ranks.sql", "0029_ckw_member_checkout_consumables.sql", "0030_member_built_rooms.sql"]) db.exec(mig(f));
  if (with0031) db.exec(mig("0031_incarnation_catalog_and_room_archetype.sql"));
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } }, STRIPE_SECRET_KEY_TEST: "sk_test_dummy", STRIPE_WEBHOOK_SECRET: "whsec_test_secret", ...extra } };
}
async function addLogin(env, db, id, { paid = false, rank = null } = {}) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login " + id, t, t, t);
  if (paid) db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES (?, ?, ?, 'active', 'price_test_33', ?, ?)").run(id, "cus_" + id, "sub_" + id, t, t);
  if (rank) db.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES (?, ?, ?, 'test')").run(id, rank, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = async (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin, "CF-Connecting-IP": "203.0.113.9" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  let j = null; try { j = await r.json(); } catch (_) {}
  return { status: r.status, body: j };
};
const ITEM = { item_name: "Mouthology 10% Nano-Hydroxyapatite Toothpaste (Fresh Mint 3-Pack)", seller_url: "https://mouthology.com/products/10-nanohydroxyapatite-toothpaste", unit_price_cents: 2879, quantity: 1 };

let realFetch;
test.before(() => { realFetch = globalThis.fetch; });
test.after(() => { globalThis.fetch = realFetch; });
function mockStripe(sessionId, livemode) {
  globalThis.fetch = async (u) => {
    if (!String(u).startsWith("https://api.stripe.com/")) throw new Error("unmocked " + u);
    return { ok: true, status: 200, json: async () => ({ id: sessionId, url: "https://checkout.stripe.com/c/pay/" + sessionId, livemode }) };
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
const LIVE_ENV = { STRIPE_SECRET_KEY_TEST: "", STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1", CKW_ITEM_CHECKOUT_LIVE: "on" };
const paidEvent = (id, sid, orderId, livemode, extra = {}) => ({ id, type: "checkout.session.completed", livemode, created: Math.floor(Date.now() / 1000),
  data: { object: { id: sid, mode: "payment", payment_status: "paid", amount_total: 2879, currency: "usd", metadata: { ckw_kind: "ckw_member_item", ckw_order_id: orderId }, ...extra } } });

test("0031 schema: ckw_catalog_items has every staged column, origin check holds, member_rooms gains nullable si_archetype_id", () => {
  const { db } = makeEnv();
  const cols = db.prepare("PRAGMA table_info(ckw_catalog_items)").all().map((c) => c.name);
  for (const n of ["ck_catalog_id", "origin_type", "order_id", "room_id", "owner_member_id", "item_sku", "title", "category", "reference_image_url", "provenance_sha256", "world_visibility", "incarnation_status", "created_at"]) assert.ok(cols.includes(n), n);
  assert.throws(() => db.exec("INSERT INTO ckw_catalog_items (ck_catalog_id, origin_type, owner_member_id, item_sku, title, provenance_sha256, created_at) VALUES ('c1', 'gift', 'm', 's', 'tt', 'p', 't')"), /CHECK/);
  assert.throws(() => db.exec("INSERT INTO ckw_catalog_items (ck_catalog_id, origin_type, owner_member_id, item_sku, title, provenance_sha256, created_at) VALUES ('c2', 'sage_purchase', 'm', 's', 'tt', 'p', 't')"), /CHECK/, "sage_purchase needs order_id");
  const mr = db.prepare("PRAGMA table_info(member_rooms)").all().find((c) => c.name === "si_archetype_id");
  assert.ok(mr); assert.equal(mr.notnull, 0);
  assert.match(mig("0031_incarnation_catalog_and_room_archetype.sql"), /ALTER TABLE member_rooms ADD COLUMN si_archetype_id TEXT;/);
});

test("0031 catalog guards: no delete, provenance immutable, public_webverse refused", async () => {
  const { db, env } = makeEnv({ extra: LIVE_ENV });
  mockStripe("cs_live_g", true);
  const tok = await addLogin(env, db, "guardm", { paid: true });
  const j = (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).body;
  await webhook(env, paidEvent("evt_g", "cs_live_g", j.order_id, true));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ckw_catalog_items").get().n, 1);
  assert.throws(() => db.exec("DELETE FROM ckw_catalog_items"), /parked, never deleted/);
  assert.throws(() => db.exec("UPDATE ckw_catalog_items SET provenance_sha256 = 'x'"), /immutable/);
  assert.throws(() => db.exec("UPDATE ckw_catalog_items SET world_visibility = 'public_webverse'"), /CHECK/);
});

test("paid LIVE 0029 order writes a compliant 0027 ess_events row (pending_seal, ess_delta 0, passes the 0027 trigger) AND one sage_purchase catalog row", async () => {
  const { db, env } = makeEnv({ extra: LIVE_ENV });
  mockStripe("cs_live_31", true);
  const tok = await addLogin(env, db, "livem", { paid: true });
  const j = (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).body;
  assert.equal(j.ok, true, JSON.stringify(j));
  const out = await webhook(env, paidEvent("evt_live_31", "cs_live_31", j.order_id, true));
  assert.equal(out.ok, true, JSON.stringify(out));

  const order = db.prepare("SELECT * FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(order.status, "paid_pending_fulfillment");
  assert.ok(order.essence_event_id);
  const e = db.prepare("SELECT * FROM ess_events WHERE id = ?").get(order.essence_event_id);
  assert.equal(e.status, "pending_seal"); assert.equal(e.ess_delta, 0); assert.equal(e.cke_delta, 0);
  assert.equal(e.unit, "ESS"); assert.equal(e.livemode, 1); assert.equal(e.event_kind, "sale_observed"); assert.equal(e.source, "stripe_webhook");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ess_events WHERE status = 'pending_seal'").get().n, 1);
  // The 0027 trigger itself still refuses any pending row that tries to add supply.
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, ess_delta) VALUES ('bad1', 't', 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', 1, 1)"), /pending rows add no supply|only a Saint Chevalier-sealed/);

  const cat = db.prepare("SELECT * FROM ckw_catalog_items WHERE order_id = ?").all(j.order_id);
  assert.equal(cat.length, 1);
  const c = cat[0];
  assert.match(c.ck_catalog_id, /^ckc_[0-9a-f]{24}$/);
  assert.equal(c.origin_type, "sage_purchase"); assert.equal(c.room_id, null);
  assert.equal(c.owner_member_id, "livem"); assert.equal(c.title, ITEM.item_name);
  assert.equal(c.item_sku, j.order_id.toLowerCase());
  assert.equal(c.category, "TBD"); assert.equal(c.reference_image_url, "TBD");
  assert.match(c.provenance_sha256, /^[0-9a-f]{64}$/);
  assert.equal(c.world_visibility, "private_cave"); assert.equal(c.incarnation_status, "cataloged");
});

test("catalog is idempotent on order_id: webhook redelivery and a second settle add no second row and no second Essence row", async () => {
  const { db, env } = makeEnv({ extra: LIVE_ENV });
  mockStripe("cs_live_32", true);
  const tok = await addLogin(env, db, "idem", { paid: true });
  const j = (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).body;
  const ev = paidEvent("evt_live_32", "cs_live_32", j.order_id, true);
  await webhook(env, ev);
  const again = await webhook(env, ev);
  assert.equal(again.duplicate, true);
  const second = await settleItemCheckout(env, paidEvent("evt_live_32b", "cs_live_32", j.order_id, true));
  assert.equal(second.duplicate, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ckw_catalog_items WHERE order_id = ?").get(j.order_id).n, 1);
  assert.equal(second.ck_catalog_id, db.prepare("SELECT ck_catalog_id FROM ckw_catalog_items WHERE order_id = ?").get(j.order_id).ck_catalog_id);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ess_events WHERE event_kind = 'sale_observed'").get().n, 1);
});

test("unpaid, failed, or underpaid checkout never enters the catalog", async () => {
  const { db, env } = makeEnv({ extra: LIVE_ENV });
  mockStripe("cs_live_33", true);
  const tok = await addLogin(env, db, "unpd", { paid: true });
  const j = (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).body;
  await webhook(env, paidEvent("evt_u1", "cs_live_33", j.order_id, true, { payment_status: "unpaid" }));
  await webhook(env, paidEvent("evt_u2", "cs_live_33", j.order_id, true, { amount_total: 100 }));
  assert.equal(db.prepare("SELECT status FROM ckw_orders WHERE id = ?").get(j.order_id).status, "pending_payment");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ckw_catalog_items").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ess_events").get().n, 0);
});

test("guests and logged-in unpaid accounts cannot start a checkout, so they never originate a catalog item", async () => {
  const { db, env } = makeEnv();
  mockStripe("cs_test_x", false);
  const unpaid = await addLogin(env, db, "unpaidx");
  for (const tok of [undefined, unpaid]) {
    const r = await call(env, "POST", "/api/checkout/session", { tok, body: ITEM });
    assert.equal(r.status, 403); assert.equal(r.body.error, "member_required");
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ckw_orders").get().n, 0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM ckw_catalog_items").get().n, 0);
});

test("0031 not applied: paid live order still settles and writes its Essence row; catalog hook skips quietly", async () => {
  const { db, env } = makeEnv({ with0031: false, extra: LIVE_ENV });
  mockStripe("cs_live_34", true);
  const tok = await addLogin(env, db, "noschema", { paid: true });
  const j = (await call(env, "POST", "/api/checkout/session", { tok, body: ITEM })).body;
  const out = await webhook(env, paidEvent("evt_live_34", "cs_live_34", j.order_id, true));
  assert.equal(out.ok, true, JSON.stringify(out));
  const order = db.prepare("SELECT * FROM ckw_orders WHERE id = ?").get(j.order_id);
  assert.equal(order.status, "paid_pending_fulfillment"); assert.ok(order.essence_event_id);
});

test("Member assigns si_archetype_id on create and on update; null clears it", async () => {
  const { db, env } = makeEnv();
  const tok = await addLogin(env, db, "rm1", { paid: true });
  const c = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music", title: "Song room", si_archetype_id: "avatar.sage" } });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(c.body.room.siArchetypeId, "avatar.sage");
  const id = c.body.room.roomId;
  assert.equal(db.prepare("SELECT si_archetype_id FROM member_rooms WHERE room_id = ?").get(id).si_archetype_id, "avatar.sage");
  const u = await call(env, "PATCH", "/api/member-rooms/" + id, { tok, body: { si_archetype_id: "avatar.dragon" } });
  assert.equal(u.status, 200, JSON.stringify(u.body)); assert.equal(u.body.room.siArchetypeId, "avatar.dragon");
  const g = await call(env, "GET", "/api/member-rooms/" + id, { tok });
  assert.equal(g.body.room.siArchetypeId, "avatar.dragon");
  const bad = await call(env, "PATCH", "/api/member-rooms/" + id, { tok, body: { si_archetype_id: "Sage The Great" } });
  assert.equal(bad.status, 400); assert.equal(bad.body.error, "bad_si_archetype_id");
  const clr = await call(env, "PATCH", "/api/member-rooms/" + id, { tok, body: { si_archetype_id: null } });
  assert.equal(clr.status, 200); assert.equal(clr.body.room.siArchetypeId, null);
  const tok2 = await addLogin(env, db, "rm1b", { paid: true }); // separate Member: 1 create per Member per day
  const plain = await call(env, "POST", "/api/member-rooms", { tok: tok2, body: { template: "study" } });
  assert.equal(plain.status, 201); assert.equal(plain.body.room.siArchetypeId, null);
});

test("Moderator and Admin ranks can assign their own room archetype; another Member cannot change someone else's room", async () => {
  const { db, env } = makeEnv();
  for (const [who, rank] of [["mod1", "moderator"], ["adm1", "admin"]]) {
    const tok = await addLogin(env, db, who, { rank });
    const c = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "studio", si_archetype_id: "avatar.knight" } });
    assert.equal(c.status, 201, who + " " + JSON.stringify(c.body));
    assert.equal(c.body.room.siArchetypeId, "avatar.knight");
  }
  const ownerTok = await addLogin(env, db, "rmowner", { paid: true });
  const otherTok = await addLogin(env, db, "rmother", { paid: true });
  const c = await call(env, "POST", "/api/member-rooms", { tok: ownerTok, body: { template: "craft" } });
  const steal = await call(env, "PATCH", "/api/member-rooms/" + c.body.room.roomId, { tok: otherTok, body: { si_archetype_id: "avatar.painter" } });
  assert.equal(steal.status, 404);
  assert.equal(db.prepare("SELECT si_archetype_id FROM member_rooms WHERE room_id = ?").get(c.body.room.roomId).si_archetype_id, null);
});

test("Guest and logged-in unpaid accounts cannot assign an SI archetype: 403 member_required, nothing written", async () => {
  const { db, env } = makeEnv();
  const unpaid = await addLogin(env, db, "unpaidr");
  for (const tok of [undefined, unpaid]) {
    const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music", si_archetype_id: "avatar.sage" } });
    assert.equal(r.status, 403); assert.equal(r.body.error, "member_required");
    const p = await call(env, "PATCH", "/api/member-rooms/room_0000000000000000", { tok, body: { si_archetype_id: "avatar.sage" } });
    assert.equal(p.status, 403); assert.equal(p.body.error, "member_required");
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM member_rooms").get().n, 0);
});

test("zero Owner/Admin/Mod bypass: bypass fields refused, caps still bind the Owner, generation stays off", async () => {
  const { db, env } = makeEnv();
  const ownerTok = await addLogin(env, db, OWNER_DISCORD_ID);
  for (const k of ["bypass", "override", "unlimited", "admin", "owner"]) {
    const r = await call(env, "POST", "/api/member-rooms", { tok: ownerTok, body: { template: "music", si_archetype_id: "avatar.sage", [k]: true } });
    assert.equal(r.status, 400, k); assert.equal(r.body.error, "bypass_not_allowed");
  }
  // Owner hits the same per-Member daily create cap (1 per day).
  const first = await call(env, "POST", "/api/member-rooms", { tok: ownerTok, body: { template: "music", si_archetype_id: "avatar.sage" } });
  assert.equal(first.status, 201, JSON.stringify(first.body));
  const second = await call(env, "POST", "/api/member-rooms", { tok: ownerTok, body: { template: "study", si_archetype_id: "avatar.sage" } });
  assert.equal(second.status, 429); assert.equal(second.body.error, "quota_reached");
  const gen = await call(env, "POST", "/api/member-rooms/" + first.body.room.roomId + "/generate", { tok: ownerTok, body: {} });
  assert.equal(gen.status, 403); assert.equal(gen.body.error, "generation_off");
});

test("0031 not applied: rooms without si_archetype_id work as before; a request naming it gets 503 archetype_unavailable", async () => {
  const { db, env } = makeEnv({ with0031: false });
  const tok = await addLogin(env, db, "pre31", { paid: true });
  const ok = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body)); assert.equal(ok.body.room.siArchetypeId, null);
  const r = await call(env, "PATCH", "/api/member-rooms/" + ok.body.room.roomId, { tok, body: { si_archetype_id: "avatar.sage" } });
  assert.equal(r.status, 503); assert.equal(r.body.error, "archetype_unavailable");
  const c = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "study", si_archetype_id: "avatar.sage" } });
  assert.equal(c.status, 503);
});
