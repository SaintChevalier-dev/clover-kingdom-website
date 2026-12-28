// 2026-12-19: unified offers, paid template checkout, entitlements, vault, refunds. Real SQLite behind D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as O from "../offers.js";
import { handleWebhook } from "../billing.js";
import worker from "../index.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const LIVE_URLS = [
  "https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06",
  "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b",
  "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07",
  "https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08",
  "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09",
  "https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a",
  "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d",
  "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c",
];

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }; return st; } };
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
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0023_paid_offer_entitlements.sql"]) db.exec(mig(f));
  db.exec(mig("0023_paid_offer_entitlements.sql"));
  return {
    db,
    env: {
      DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH,
      AUTH_LIMITER: { async limit() { return { success: true }; } },
      STRIPE_SECRET_KEY_TEST: "sk_test_dummy",
      STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
      STRIPE_PRICE_ID_TEST: "price_test_33",
      ...extra,
    },
  };
}
const T0 = new Date().toISOString();
function addMember(db, key, name = "Someone") {
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, name, T0, T0, T0);
}
async function addSession(db, key) {
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body, origin = SITE } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: origin, "CF-Connecting-IP": "203.0.113.9", ...(body ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}) },
  body: body ? JSON.stringify(body) : undefined }), env);

async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

test("migration 0023 is re-runnable and keeps the entitlement checks", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(mig("0023_paid_offer_entitlements.sql"));
  db.exec(mig("0023_paid_offer_entitlements.sql"));
  const cols = db.prepare("PRAGMA table_info(offer_entitlements)").all().map((c) => c.name);
  assert.deepEqual(cols, ["id", "member_key", "offer_id", "status", "stripe_session_id", "stripe_payment_intent_id", "amount_cents", "currency", "created_at", "updated_at"]);
  const vault = db.prepare("PRAGMA table_info(offer_delivery_vault)").all().map((c) => c.name);
  assert.deepEqual(vault, ["offer_id", "share_url", "setup_notes", "updated_by", "updated_at"]);
  const t = new Date().toISOString();
  db.prepare("INSERT INTO offer_entitlements (id, member_key, offer_id, status, stripe_session_id, created_at, updated_at) VALUES ('a', 'm1', 'grok_bot_template_sage', 'paid', 'cs_test_1', ?, ?)").run(t, t);
  assert.throws(() => db.prepare("INSERT INTO offer_entitlements (id, member_key, offer_id, status, stripe_session_id, created_at, updated_at) VALUES ('b', 'm1', 'grok_bot_template_sage', 'paid', 'cs_test_1', ?, ?)").run(t, t), /UNIQUE/);
  assert.throws(() => db.prepare("INSERT INTO offer_entitlements (id, member_key, offer_id, status, stripe_session_id, created_at, updated_at) VALUES ('c', 'm1', 'grok_bot_template_sage', 'open', 'cs_test_2', ?, ?)").run(t, t), /CHECK/);
});

test("GET /api/offers lists the 8 live doors and 4 staged templates with no invented prices or buy links", async () => {
  const { env } = makeEnv();
  const r = await call(env, "GET", "/api/offers");
  const j = await r.json();
  assert.equal(r.status, 200);
  assert.equal(j.ok, true);
  assert.equal(j.signedIn, false);
  assert.equal(j.offers.length, 12);
  const live = j.offers.filter((o) => o.kind !== "grok_bot_template");
  assert.equal(live.length, 8);
  assert.deepEqual(live.map((o) => o.buyUrl), LIVE_URLS);
  for (const o of j.offers.filter((x) => x.kind === "grok_bot_template")) {
    assert.equal(o.state, "staged");
    assert.equal(o.freeAccess, false);
    assert.equal(o.buyUrl, undefined);
    assert.equal(o.priceLabel, null);
    assert.equal(o.checkoutOpen, false);
    assert.equal(o.owned, undefined);
  }
  assert.equal(JSON.stringify(j).includes("shareUrl"), false);
});

test("template checkout fails closed until the live price env var is set", async () => {
  const { env, db } = makeEnv();
  addMember(db, "gh:42", "Buyer");
  const tok = await addSession(db, "gh:42");
  for (const id of ["grok_bot_template_sage", "grok_bot_template_knight", "grok_bot_template_painter", "grok_bot_template_roster"]) {
    const closed = await call(env, "POST", "/api/offers/" + id + "/checkout", { tok, body: {} });
    assert.equal(closed.status, 503, id);
    assert.equal((await closed.json()).error, "offer_not_live", id);
    const guest = await call(env, "POST", "/api/offers/" + id + "/checkout", { body: {} });
    assert.equal(guest.status, 401, id);
  }
});

test("live template checkout opens a one-time Stripe session and stays under 6 per hour", async () => {
  const { env, db } = makeEnv({ OFFER_PRICE_GROK_BOT_TEMPLATE_SAGE_LIVE: "price_live_sage_1" });
  addMember(db, "gh:42", "Buyer");
  const tok = await addSession(db, "gh:42");
  const real = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (url, init) => {
    seen.push({ url: String(url), body: String(init && init.body || "") });
    return { ok: true, status: 200, json: async () => ({ url: "https://checkout.stripe.com/c/pay/cs_test_offer" }) };
  };
  try {
    const listed = await (await call(env, "GET", "/api/offers")).json();
    const sage = listed.offers.find((o) => o.id === "grok_bot_template_sage");
    assert.equal(sage.state, "live");
    assert.equal(sage.checkoutOpen, true);
    assert.equal(sage.priceLabel, null);
    const first = await call(env, "POST", "/api/offers/grok_bot_template_sage/checkout", { tok, body: {} });
    const body = await first.json();
    assert.equal(first.status, 200);
    assert.equal(body.url, "https://checkout.stripe.com/c/pay/cs_test_offer");
    assert.match(seen[0].body, /mode=payment/);
    assert.match(seen[0].body, /offer_id%5D=grok_bot_template_sage|metadata%5Boffer_id%5D=grok_bot_template_sage/);
    for (let i = 0; i < 4; i++) {
      const again = await call(env, "POST", "/api/offers/grok_bot_template_sage/checkout", { tok, body: {} });
      assert.equal(again.status, 200);
    }
    const capped = await call(env, "POST", "/api/offers/grok_bot_template_sage/checkout", { tok, body: {} });
    assert.equal(capped.status, 429);
  } finally {
    globalThis.fetch = real;
  }
});

test("webhook writes an idempotent paid row; full refund and dispute revoke access; ban beats paid", async () => {
  const { env, db } = makeEnv();
  addMember(db, "gh:42", "Buyer");
  addMember(db, "gh:alias", "Alias");
  db.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES ('gh:alias', 'gh:42')").run();
  const tok = await addSession(db, "gh:alias");
  const session = {
    id: "cs_test_paid_1", mode: "payment", payment_status: "paid", amount_total: 0, currency: "usd",
    payment_intent: "pi_offer_1", metadata: { member_key: "gh:42", offer_id: "grok_bot_template_knight" },
  };
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_offer_1", type: "checkout.session.completed", livemode: false, data: { object: session } });
  const first = await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), async () => ({ data: {} }), t);
  assert.equal(first.ok, true);
  const replay = await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), async () => ({ data: {} }), t);
  assert.equal(replay.ok, true);
  assert.equal(replay.duplicate, true);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM offer_entitlements").get().n, 1);
  const paid = await O.templateAccess(env, "gh:alias", "grok_bot_template_knight");
  assert.equal(paid.allowed, true);

  const ownerTok = await (async () => { addMember(db, OWNER_DISCORD_ID, "Wizard King"); return addSession(db, OWNER_DISCORD_ID); })();
  const vault = await call(env, "POST", "/api/owner/offers/delivery", {
    tok: ownerTok,
    body: { offerId: "grok_bot_template_knight", shareUrl: "https://delivery.example.test/knight", setupNotes: "Open the file and follow the notes." },
  });
  assert.equal(vault.status, 200);
  const delivery = await call(env, "GET", "/api/offers/entitlements/grok_bot_template_knight/delivery", { tok });
  assert.equal(delivery.status, 200);
  const dj = await delivery.json();
  assert.equal(dj.shareUrl, "https://delivery.example.test/knight");
  const stranger = await call(env, "GET", "/api/offers/entitlements/grok_bot_template_knight/delivery");
  assert.equal(stranger.status, 401);

  const refundObj = { id: "ch_offer_1", object: "charge", amount: 1000, amount_refunded: 1000, refunded: true, payment_intent: "pi_offer_1" };
  const refundPayload = JSON.stringify({ id: "evt_offer_refund", type: "charge.refunded", livemode: false, data: { object: refundObj } });
  const refunded = await handleWebhook(env, refundPayload, await sign(env.STRIPE_WEBHOOK_SECRET, refundPayload, t), async () => ({ data: {} }), t);
  assert.equal(refunded.ok, true);
  assert.equal(db.prepare("SELECT status FROM offer_entitlements WHERE stripe_session_id = 'cs_test_paid_1'").get().status, "refunded");
  const afterRefund = await call(env, "GET", "/api/offers/entitlements/grok_bot_template_knight/delivery", { tok });
  assert.equal(afterRefund.status, 403);

  db.prepare("UPDATE offer_entitlements SET status = 'paid' WHERE stripe_session_id = 'cs_test_paid_1'").run();
  const dispute = { id: "du_offer_1", object: "dispute", charge: "ch_offer_1", payment_intent: "pi_offer_1" };
  const disputePayload = JSON.stringify({ id: "evt_offer_dispute", type: "charge.dispute.created", livemode: false, data: { object: dispute } });
  const disputed = await handleWebhook(env, disputePayload, await sign(env.STRIPE_WEBHOOK_SECRET, disputePayload, t), async (_e, method, path) => {
    if (method === "GET" && String(path).includes("/v1/charges/")) return { data: refundObj };
    return { data: {} };
  }, t);
  assert.equal(disputed.ok, true);
  assert.equal(db.prepare("SELECT status FROM offer_entitlements WHERE stripe_session_id = 'cs_test_paid_1'").get().status, "disputed");

  db.prepare("UPDATE offer_entitlements SET status = 'paid' WHERE stripe_session_id = 'cs_test_paid_1'").run();
  db.prepare("UPDATE members SET blocked = 1 WHERE discord_id = 'gh:42'").run();
  const banned = await O.templateAccess(env, "gh:42", "grok_bot_template_knight");
  assert.equal(banned.allowed, false);
  assert.equal(banned.reason, "revoked");
});

test("owner delivery upsert is owner-only; a paid member still cannot write the vault", async () => {
  const { env, db } = makeEnv();
  addMember(db, "gh:42", "Buyer");
  const tok = await addSession(db, "gh:42");
  const denied = await call(env, "POST", "/api/owner/offers/delivery", {
    tok, body: { offerId: "grok_bot_template_painter", shareUrl: "https://delivery.example.test/painter", setupNotes: "Notes" },
  });
  assert.equal(denied.status, 403);
  const unpaid = await call(env, "GET", "/api/offers/entitlements/grok_bot_template_painter/delivery", { tok });
  assert.equal(unpaid.status, 403);
});

test("signed-in GET /api/offers marks owned templates and owner override grants access", async () => {
  const { env, db } = makeEnv();
  addMember(db, OWNER_DISCORD_ID, "Wizard King");
  const tok = await addSession(db, OWNER_DISCORD_ID);
  const j = await (await call(env, "GET", "/api/offers", { tok })).json();
  assert.equal(j.signedIn, true);
  const sage = j.offers.find((o) => o.id === "grok_bot_template_sage");
  assert.equal(sage.owned, true);
  const access = await O.templateAccess(env, OWNER_DISCORD_ID, "grok_bot_template_sage");
  assert.equal(access.allowed, true);
  assert.equal(access.reason, "owner");
});
