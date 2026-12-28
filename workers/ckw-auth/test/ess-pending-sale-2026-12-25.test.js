// 2026-12-25 DRAGON: Stripe pending-sale webhook -> ess_events (migration 0027). Mocks only: no network, no live D1.
// Every recorded sale is pending_seal with ess_delta 0. Nothing here mints ESS.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { handleWebhook } from "../billing.js";
import { doorForSession, recordPendingSale, ESS_DOORS_BY_PAYMENT_LINK, ESS_GUEST_DOORS } from "../ess-pending-sale.js";
import { envFor } from "./support/auth-db.js";

const MIG = readFileSync(new URL("../migrations/0027_ess_events.sql", import.meta.url), "utf8");
const MIG25 = readFileSync(new URL("../migrations/0025_ess_accounts.sql", import.meta.url), "utf8");

async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// Live-mode env with dummy (non-secret) keys so livemode: true events pass the livemode check.
function liveEnv({ migration = true, essFails = false } = {}) {
  const env = envFor({ STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_SECRET_KEY_TEST: undefined, STRIPE_LIVE_CHARGES: "1", STRIPE_WEBHOOK_SECRET_LIVE: "whsec_live_dummy" });
  const sql = new DatabaseSync(":memory:");
  sql.exec(MIG25);
  if (migration) sql.exec(MIG);
  const fake = env.DB;
  env.DB = new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return sql;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (q) => {
        if (!/ess_events/.test(q)) return target.prepare(q);
        if (essFails) return { bind() { return this; }, async run() { throw new Error("D1_ERROR: ess write failed"); }, async first() { throw new Error("fail"); }, async all() { throw new Error("fail"); } };
        let binds = [];
        const st = {
          bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
          async first() { return sql.prepare(q).get(...binds) || null; },
          async all() { return { results: sql.prepare(q).all(...binds) }; },
          async run() { const r = sql.prepare(q).run(...binds); return { meta: { changes: Number(r.changes) } }; },
        };
        return st;
      };
    },
  });
  return env;
}
const rows = (env) => env.DB.sql.prepare("SELECT * FROM ess_events ORDER BY recorded_at, id").all();
const accounts = (env) => env.DB.sql.prepare("SELECT COUNT(*) AS n, COALESCE(SUM(held_ess),0) AS held FROM ess_accounts").get();

async function deliver(env, event, { badSig = false } = {}) {
  const payload = JSON.stringify(event);
  const t = Math.floor(Date.now() / 1000);
  const hdr = badSig ? "t=" + t + ",v1=00" : await sign(env.STRIPE_WEBHOOK_SECRET_LIVE || env.STRIPE_WEBHOOK_SECRET, payload, t);
  const request = async () => ({ data: { id: "sub_x", status: "active", customer: "cus_x", metadata: { member_key: "m-mem" }, items: { data: [{ price: { id: "price_1UgzW4Fk3QjSH3ekTmwqlaEs" } }] } } });
  return handleWebhook(env, payload, hdr, request, t);
}
function checkout({ id = "evt_1", type = "checkout.session.completed", livemode = true, session = "cs_1", mode = "payment", paid = "paid", link = null, metadata = {}, amount = 3300 } = {}) {
  return { id, type, livemode, data: { object: { id: session, object: "checkout.session", mode, payment_status: paid, payment_link: link, metadata, amount_total: amount, currency: "usd" } } };
}
const LINK = Object.fromEntries(Object.entries(ESS_DOORS_BY_PAYMENT_LINK).map(([k, v]) => [v, k]));

test("door list covers the 6 live Guest offers plus Membership", () => {
  const doors = Object.values(ESS_DOORS_BY_PAYMENT_LINK).sort();
  assert.deepEqual(doors, [...ESS_GUEST_DOORS, "membership"].sort());
  assert.equal(ESS_GUEST_DOORS.length, 6);
});

for (const door of ["sme-pack", "book", "spark", "guided", "done-for-you", "roster"]) {
  test("paid Guest offer " + door + " payment link -> one pending_seal row, ess_delta 0, ess_accounts untouched", async () => {
    const env = liveEnv();
    const r = await deliver(env, checkout({ link: LINK[door], session: "cs_" + door }));
    assert.equal(r.ok, true);
    const all = rows(env);
    assert.equal(all.length, 1);
    assert.equal(all[0].door, door);
    assert.equal(all[0].status, "pending_seal");
    assert.equal(all[0].event_kind, "sale_observed");
    assert.equal(all[0].ess_delta, 0);
    assert.equal(all[0].unit, "ESS");
    assert.equal(all[0].buyer_class, "unknown");
    assert.equal(accounts(env).held, 0);
  });
}

test("Membership payment link checkout (mode subscription) -> pending_seal membership row", async () => {
  const env = liveEnv();
  const r = await deliver(env, checkout({ mode: "subscription", link: LINK.membership, session: "cs_mem_link" }));
  assert.equal(r.ok, true);
  const all = rows(env);
  assert.equal(all.length, 1);
  assert.equal(all[0].door, "membership");
  assert.equal(all[0].status, "pending_seal");
  assert.equal(all[0].ess_delta, 0);
});

test("site Membership checkout (POST /auth/billing/checkout, metadata.member_key, no link) -> pending_seal membership row", async () => {
  const env = liveEnv();
  env.DB.members.set("m-mem", { discord_id: "m-mem", blocked: 0 });
  const ev = checkout({ mode: "subscription", metadata: { member_key: "m-mem" }, session: "cs_mem_site", id: "evt_mem_site" });
  ev.data.object.subscription = "sub_x";
  const r = await deliver(env, ev);
  assert.equal(r.ok, true);
  const all = rows(env);
  assert.equal(all.length, 1);
  assert.equal(all[0].door, "membership");
});

test("async_payment_succeeded for a Guest door is recorded", async () => {
  const env = liveEnv();
  await deliver(env, checkout({ type: "checkout.session.async_payment_succeeded", link: LINK.book, session: "cs_async" }));
  assert.equal(rows(env).length, 1);
});

test("door by metadata.offer_id and by line item price id", () => {
  assert.equal(doorForSession({ mode: "payment", metadata: { offer_id: "book" } }), "book");
  assert.equal(doorForSession({ mode: "payment", metadata: { offer_id: "grok_bot_template_sage" } }), "grok-bot-template-sage");
  assert.equal(doorForSession({ mode: "payment", line_items: { data: [{ price: { id: "price_1UdYUkFk3QjSH3ekQUxteY3n" } }] } }), "spark");
});

test("same event delivered twice -> still one row", async () => {
  const env = liveEnv();
  const ev = checkout({ link: LINK.book, session: "cs_dup", id: "evt_dup" });
  assert.equal((await deliver(env, ev)).ok, true);
  const again = await deliver(env, ev);
  assert.equal(again.ok, true);
  assert.equal(again.duplicate, true);
  assert.equal(rows(env).length, 1);
});

test("same checkout session via completed and async_payment_succeeded (different event ids) -> one row", async () => {
  const env = liveEnv();
  await deliver(env, checkout({ link: LINK.book, session: "cs_same", id: "evt_a" }));
  await deliver(env, checkout({ type: "checkout.session.async_payment_succeeded", link: LINK.book, session: "cs_same", id: "evt_b" }));
  assert.equal(rows(env).length, 1);
});

test("unknown payment link, unpaid session, bad signature -> no Essence row", async () => {
  const env = liveEnv();
  const u = await deliver(env, checkout({ link: "plink_unknown_door", session: "cs_unknown" }));
  assert.equal(u.ok, true);
  await deliver(env, checkout({ link: LINK.book, paid: "unpaid", session: "cs_unpaid", id: "evt_unpaid" }));
  const bad = await deliver(env, checkout({ link: LINK.book, session: "cs_badsig", id: "evt_bad" }), { badSig: true });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 400);
  assert.equal(rows(env).length, 0);
});

test("test-mode payment is never pending for seal", async () => {
  const env = envFor({});
  const sql = new DatabaseSync(":memory:"); sql.exec(MIG);
  const fake = env.DB;
  env.DB = new Proxy(fake, { get(tg, p) {
    if (p === "sql") return sql;
    if (p !== "prepare") return Reflect.get(tg, p);
    return (q) => /ess_events/.test(q) ? { bind() { return this; }, async run() { const r = sql.prepare(q).run(); return { meta: { changes: Number(r.changes) } }; } } : tg.prepare(q);
  } });
  const payload = JSON.stringify(checkout({ livemode: false, link: LINK.book }));
  const t = Math.floor(Date.now() / 1000);
  await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), async () => ({}), t);
  assert.equal(sql.prepare("SELECT COUNT(*) AS n FROM ess_events").get().n, 0);
});

test("DB failure isolation: ess_events missing -> webhook still answers ok and billing event is recorded", async () => {
  const env = liveEnv({ migration: false });
  const r = await deliver(env, checkout({ link: LINK.book, session: "cs_notable", id: "evt_notable" }));
  assert.equal(r.ok, true);
  const seen = await env.DB.prepare("SELECT event_id FROM stripe_events WHERE event_id = ?").bind("evt_notable").first();
  assert.ok(seen);
});

test("DB failure isolation: ess_events write throws -> webhook still answers ok", async () => {
  const env = liveEnv({ essFails: true });
  const r = await deliver(env, checkout({ mode: "subscription", link: LINK.membership, session: "cs_fail", id: "evt_fail" }));
  assert.equal(r.ok, true);
  const direct = await recordPendingSale(env, checkout({ link: LINK.book }));
  assert.equal(direct.error, "ess_write_failed");
});

test("append-only and supply locks: UPDATE/DELETE refused; pending or activity rows cannot carry ESS", () => {
  const env = liveEnv();
  const db = env.DB.sql;
  db.prepare("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, ess_delta) VALUES ('a', 't', 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', 1, 0)").run();
  assert.throws(() => db.exec("UPDATE ess_events SET status = 'sealed' WHERE id = 'a'"), /append-only/);
  assert.throws(() => db.exec("DELETE FROM ess_events WHERE id = 'a'"), /append-only/);
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, livemode, ess_delta) VALUES ('b', 't', 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', 1, 1)"), /no supply/);
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, ess_delta) VALUES ('c', 't', 'activity', 'quest_completion', 'logged', 'CKE', 1)"), /ESS supply/);
  assert.throws(() => db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, ess_delta) VALUES ('d', 't', 'stripe_webhook', 'sale_observed', 'sealed', 'ESS', 1)"), /Saint Chevalier-sealed/);
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, cke_delta) VALUES ('e', 't', 'activity', 'playtest', 'logged', 'CKE', 'MK#001', 5)");
  db.exec("INSERT INTO ess_events (id, recorded_at, source, event_kind, status, unit, refers_to, ledger_event_id, ess_delta) VALUES ('f', 't', 'ledger', 'seal_recorded', 'sealed', 'ESS', 'a', 'ledger-1', 1)");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM ess_events").get().n, 3);
});
