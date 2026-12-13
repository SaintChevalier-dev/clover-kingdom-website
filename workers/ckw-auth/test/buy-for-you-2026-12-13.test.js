// 2026-12-13: "Sage buys it for you" guided checkout (buy.js, migration 0019). Switched off by default; no money is ever taken.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as B from "../buy.js";
import worker from "../index.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
}
const mkEnv = (extra) => {
  const db = new DatabaseSync(":memory:");
  for (const f of ["0015_universe_last_search.sql", "0017_catalog.sql", "0018_kingdom_penalties.sql", "0019_buy_assists.sql"]) db.exec(mig(f));
  return { db, env: { DB: d1(db), SITE_ORIGIN: "https://cloverkingdom.net", AUTH_ORIGIN: "https://auth.cloverkingdom.net", AUTH_LIMITER: { async limit() { return { success: true }; } }, ...extra } };
};
const call = (env, path, body, headers = {}) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, body === undefined ? { headers: { Origin: "https://cloverkingdom.net", "CF-Connecting-IP": "203.0.113.9", ...headers } } : { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers }, body: JSON.stringify(body) }), env);
const ITEM = { name: "Bowflex SelectTech 552 Adjustable Dumbbells", url: "https://www.bowflex.com/products/bowflex-results-series-552-selecttech-dumbbells", price: "$429.00" };

test("off by default: status says not live; start/finish write nothing and say not live", async () => {
  const { env, db } = mkEnv();
  const s = await (await call(env, "/api/buy/status")).json();
  assert.equal(s.live, false); assert.equal(s.fee.usd, 3); assert.equal(s.fee.placeholder, true); assert.equal(s.fee.checkout, "not_live");
  assert.match(s.message, /isn't switched on yet/); assert.equal(s.disclaimer, B.BUY_DISCLAIMER);
  const r = await call(env, "/api/buy/start", ITEM); const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, false); assert.equal(j.state, "not_live");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM buy_assists").get().n, 0);
  const env2 = mkEnv({ BUY_FOR_YOU: "yes" }).env; assert.equal(B.buyEnabled(env2), false, "only exactly 'on' switches it on");
});
test("on: guided steps on the seller's site, flat placeholder fee, fee checkout stub, no address or card fields anywhere", async () => {
  const { env, db } = mkEnv({ BUY_FOR_YOU: "on" });
  const j = await (await call(env, "/api/buy/start", ITEM)).json();
  assert.equal(j.ok, true); assert.equal(j.item.domain, "bowflex.com"); assert.equal(j.item.price, 429);
  assert.equal(j.steps.length, 5); assert.match(j.steps[2], /The Kingdom never sees or keeps them/);
  assert.deepEqual([j.fee.usd, j.fee.placeholder, j.fee.checkout], [3, true, "not_live"]);
  assert.equal(j.disclaimer, "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order.");
  const cols = db.prepare("PRAGMA table_info(buy_assists)").all().map((c) => c.name).join(",");
  assert.doesNotMatch(cols, /address|card|zip|phone|email|ip\b/);
  const f = await (await call(env, "/api/buy/finish", { id: j.id, outcome: "couldnt" })).json();
  assert.equal(f.outcome, "couldnt"); assert.equal(f.fee.state, "not_live_refund_due");
  assert.equal((await call(env, "/api/buy/finish", { id: j.id, outcome: "placed" })).status, 404, "finished once");
  const g = await (await call(env, "/api/buy/start", ITEM)).json();
  const p = await (await call(env, "/api/buy/finish", { id: g.id, outcome: "placed" })).json(); assert.equal(p.fee.state, "not_live_kept");
  assert.equal((await call(env, "/api/buy/finish", { id: g.id, outcome: "placed" }, { "CF-Connecting-IP": "198.51.100.1" })).status, 404, "someone else's assist");
});
test("on: Guest cap $500, Guests must give the price they saw, Kingdom checkout links refused, daily limit", async () => {
  const { env } = mkEnv({ BUY_FOR_YOU: "on" });
  let r = await call(env, "/api/buy/start", { ...ITEM, price: "$899" }); assert.equal(r.status, 400); assert.equal((await r.json()).error, "over_guest_cap");
  r = await call(env, "/api/buy/start", { ...ITEM, price: "" }); assert.equal((await r.json()).error, "price_needed_for_guests");
  r = await call(env, "/api/buy/start", { ...ITEM, url: "https://buy.stripe.com/x" }); assert.equal((await r.json()).error, "bad_url");
  for (let i = 0; i < 5; i++) assert.equal((await call(env, "/api/buy/start", ITEM)).status, 200);
  assert.equal((await call(env, "/api/buy/start", ITEM)).status, 429);
});
test("config: the fee is a marked placeholder and the same for Guests and Members", () => {
  assert.equal(B.BUY_CONFIG.FEE_IS_PLACEHOLDER, true); assert.equal(B.BUY_CONFIG.FEE_USD, 3); assert.equal(B.BUY_CONFIG.GUEST_ITEM_CAP_USD, 500);
  const src = readFileSync(new URL("../buy.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /checkout\/sessions|stripe\.com\/v1|STRIPE_SECRET/, "no Stripe call of any kind");
});
