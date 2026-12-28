// 2026-12-13: Kingdom community catalogue + universe item finder (catalog.js, migration 0017). Real SQLite behind a D1-shaped adapter.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as C from "../catalog.js";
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
  const db = new DatabaseSync(":memory:"); db.exec(mig("0015_universe_last_search.sql")); db.exec(mig("0017_catalog.sql"));
  return { db, env: { DB: d1(db), SITE_ORIGIN: "https://cloverkingdom.net", AUTH_ORIGIN: "https://auth.cloverkingdom.net", AUTH_LIMITER: { async limit() { return { success: true }; } }, ...extra } };
};
const call = (env, path, body, headers = {}) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers }, body: JSON.stringify(body) }), env);
const DDG = '<div class="result"><h2><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fwww.bowflex.com%2Fselecttech%2F552%2F&amp;rut=a">Bowflex SelectTech 552 Adjustable Dumbbells</a></h2><a class="result__snippet">Replaces 15 sets of weights. Now $429.00 at Bowflex.</a></div>' +
  '<div class="result"><h2><a class="result__a" href="https://en.wikipedia.org/wiki/Dumbbell">Dumbbell - Wikipedia</a></h2><a class="result__snippet">A dumbbell is a free weight.</a></div>' +
  '<div class="result"><h2><a class="result__a" href="https://buy.stripe.com/abc">Fake kingdom checkout</a></h2></div>' +
  '<div class="result"><h2><a class="result__a" href="https://www.roguefitness.com/rogue-adjustable-dumbbells">Rogue Adjustable Dumbbells</a></h2><a class="result__snippet">Loadable dumbbell handles.</a></div>';
const okText = (b) => ({ ok: true, status: 200, text: async () => b });
let real;
test.before(() => { real = globalThis.fetch; });
test.after(() => { globalThis.fetch = real; });

test("find: no catalogue match -> web product results with the seller's own link, no Wikipedia, no Kingdom checkout, price only when the listing shows one", async () => {
  const { env } = mkEnv();
  const seen = []; globalThis.fetch = async (u) => { seen.push(String(u)); if (String(u).includes("html.duckduckgo.com")) return okText(DDG); throw new Error("unmocked " + u); };
  const r = await call(env, "/api/universe/find", { query: "adjustable dumbbell set" });
  const j = await r.json();
  assert.equal(r.status, 200); assert.equal(j.ok, true); assert.deepEqual(j.catalog, []);
  assert.equal(j.web.ok, true); assert.equal(j.web.provider, "duckduckgo");
  assert.equal(j.web.results.length, 2);
  assert.equal(j.web.results[0].url, "https://www.bowflex.com/selecttech/552/");
  assert.equal(j.web.results[0].price, "$429.00"); assert.equal(j.web.results[1].price, null);
  assert.equal(j.web.results[0].buy, "Buy direct at bowflex.com");
  assert.ok(!JSON.stringify(j).includes("wikipedia") && !JSON.stringify(j).includes("stripe.com"));
  assert.match(j.note, /Delivery, shipping and returns are between you and the seller/);
  assert.ok(seen.every((u) => !u.includes("wikipedia.org")), "never asks Wikipedia for an item");
});

test("find: when the keyless web is blocked and no Brave key is set, it says so honestly and invents nothing", async () => {
  const { env } = mkEnv();
  globalThis.fetch = async () => ({ ok: false, status: 403, text: async () => "" });
  const j = await (await call(env, "/api/universe/find", { query: "adjustable dumbbell set" })).json();
  assert.equal(j.ok, true); assert.equal(j.web.ok, false); assert.equal(j.web.reason, "web_search_key_missing"); assert.deepEqual(j.web.results, []);
  const off = mkEnv({ UNIVERSE_FIND_WEB: "off" });
  const k = await (await call(off.env, "/api/universe/find", { query: "yoga mat" })).json();
  assert.equal(k.web.reason, "web_off");
});

test("find: Brave is used first when BRAVE_SEARCH_API_KEY is set", async () => {
  const { env } = mkEnv({ BRAVE_SEARCH_API_KEY: "test-fake-key" });
  globalThis.fetch = async (u) => String(u).includes("api.search.brave.com") ? okText(JSON.stringify({ web: { results: [{ title: "PowerBlock Elite EXP", url: "https://www.powerblock.com/elite-exp", description: "Adjustable dumbbells, $369" }] } })) : okText("");
  const j = await (await call(env, "/api/universe/find", { query: "adjustable dumbbell set" })).json();
  assert.equal(j.web.provider, "brave"); assert.equal(j.web.results[0].domain, "powerblock.com"); assert.equal(j.web.results[0].price, "$369");
});

test("submit -> pending only; owner approves; then the catalogue answers first (no web call) as a community item that links out; dup is quiet", async () => {
  const { env, db } = mkEnv();
  const r = await call(env, "/api/catalog/submit", { name: "Bowflex SelectTech 552 Adjustable Dumbbells", url: "https://www.bowflex.com/selecttech/552/", why: "Replaces 15 sets of weights", query: "adjustable dumbbell set" });
  const j = await r.json(); assert.equal(r.status, 201); assert.equal(j.ok, true); assert.match(j.id, /^[a-f0-9]{24}$/);
  const row = db.prepare("SELECT * FROM catalog_submissions").get();
  assert.equal(row.status, "pending"); assert.equal(row.submitter_tier, "guest"); assert.ok(!JSON.stringify(row).includes("203.0.113.9"));
  const dup = await (await call(env, "/api/catalog/submit", { name: "Same", url: "https://bowflex.com/selecttech/552" })).json();
  assert.equal(dup.id, j.id); assert.equal(dup.already, "pending");
  // pending never shows
  globalThis.fetch = async () => ({ ok: false, status: 403, text: async () => "" });
  let f = await (await call(env, "/api/universe/find", { query: "adjustable dumbbell set" })).json(); assert.deepEqual(f.catalog, []);
  // a Guest cannot approve
  assert.equal((await call(env, "/api/catalog/review", { kind: "item", id: j.id, action: "approve" })).status, 403);
  const rv = await C.reviewCatalog(env, { reviewer: "owner", body: { kind: "item", id: j.id, action: "approve" } }); assert.equal(rv.status, "approved");
  let webCalls = 0; globalThis.fetch = async () => { webCalls++; return okText(DDG); };
  f = await (await call(env, "/api/universe/find", { query: "a good adjustable dumbbell set" })).json();
  assert.equal(f.catalog.length, 1); assert.equal(f.catalog[0].community, true); assert.equal(f.catalog[0].url, "https://www.bowflex.com/selecttech/552/");
  assert.equal(f.catalog[0].count, 0); assert.equal(webCalls, 0, "catalogue wins: no web call"); assert.equal(f.web.reason, "catalog_first");
  const both = await (await call(env, "/api/universe/find", { query: "adjustable dumbbells", web: true })).json();
  assert.equal(both.catalog.length, 1); assert.ok(both.web.ok, "person can still ask for the open web");
});

test("submit refuses Kingdom checkout / Kingdom pages / non-https / junk", async () => {
  const { env } = mkEnv();
  for (const url of ["https://buy.stripe.com/x", "https://cloverkingdom.net/x", "http://example.com/x", "javascript:alert(1)", "https://10.0.0.1/x"]) {
    const r = await call(env, "/api/catalog/submit", { name: "Thing", url }); assert.equal(r.status, 400, url);
  }
  assert.equal((await call(env, "/api/catalog/submit", { name: "x", url: "https://example.com/a" })).status, 400);
  assert.equal((await call(env, "/api/catalog/submit", { name: "Thing", url: "https://example.com/a" }, { Origin: "https://evil.example" })).status, 403);
});

test("I own this: +1 once per visit per item, IP cap per item per day, pending items refuse; notes are pending and add one contact", async () => {
  const { env, db } = mkEnv();
  const s = await C.submitCatalog(env, { tier: "guest", ip: "1.1.1.1", body: { name: "Rogue Adjustable Dumbbells", url: "https://www.roguefitness.com/rogue-adjustable-dumbbells" } });
  assert.equal((await call(env, "/api/catalog/own", { id: s.id, visit: "visit-aaaaaaaaaaaaaaaa" })).status, 404, "pending item");
  await C.reviewCatalog(env, { body: { kind: "item", id: s.id, action: "approve" } });
  let j = await (await call(env, "/api/catalog/own", { id: s.id, visit: "visit-aaaaaaaaaaaaaaaa" })).json(); assert.equal(j.counted, true); assert.equal(j.count, 1);
  j = await (await call(env, "/api/catalog/own", { id: s.id, visit: "visit-aaaaaaaaaaaaaaaa" })).json(); assert.equal(j.counted, false); assert.equal(j.count, 1);
  j = await (await call(env, "/api/catalog/own", { id: s.id, visit: "visit-bbbbbbbbbbbbbbbb" })).json(); assert.equal(j.count, 2);
  j = await (await call(env, "/api/catalog/own", { id: s.id, visit: "visit-cccccccccccccccc" })).json(); assert.equal(j.counted, false, "IP cap"); assert.equal(j.count, 2);
  j = await (await call(env, "/api/catalog/own", { id: s.id, visit: "visit-dddddddddddddddd" }, { "CF-Connecting-IP": "198.51.100.7" })).json(); assert.equal(j.count, 3);
  assert.equal((await call(env, "/api/catalog/own", { id: s.id })).status, 400, "no visit id");
  const n = await (await call(env, "/api/catalog/note", { id: s.id, visit: "visit-eeeeeeeeeeeeeeee", note: "Solid handles, the knurling is great." }, { "CF-Connecting-IP": "198.51.100.8" })).json();
  assert.equal(n.ok, true); assert.equal(n.counted, true); assert.equal(n.count, 4);
  assert.equal(db.prepare("SELECT status FROM catalog_notes").get().status, "pending");
  assert.equal((await call(env, "/api/catalog/note", { id: s.id, visit: "visit-ffffffffffffffff", note: "see https://spam.example" })).status, 400);
  let f = await (await call(env, "/api/universe/find", { query: "rogue dumbbells" })).json(); assert.deepEqual(f.catalog[0].notes, [], "pending note hidden");
  await C.reviewCatalog(env, { body: { kind: "note", id: n.id, action: "approve" } });
  f = await (await call(env, "/api/universe/find", { query: "rogue dumbbells" })).json();
  assert.equal(f.catalog[0].notes[0].note, "Solid handles, the knurling is great."); assert.equal(f.catalog[0].count, 4);
  const stored = JSON.stringify(db.prepare("SELECT * FROM catalog_contacts").all());
  assert.ok(!stored.includes("visit-") && !stored.includes("203.0.113.9"), "no raw visit id or IP stored");
});

test("queue is owner-only", async () => {
  const { env } = mkEnv();
  const r = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/catalog/queue", { headers: { Origin: "https://cloverkingdom.net" } }), env);
  assert.equal(r.status, 401);
  const q = await C.catalogQueue(env, {}); assert.deepEqual(q, { items: [], notes: [] });
});

test("matchScore / priceSeen / tokens", () => {
  assert.ok(C.matchScore("adjustable dumbbell set", { name: "Bowflex SelectTech 552 Adjustable Dumbbells" }) >= 0.5);
  assert.equal(C.matchScore("yoga mat", { name: "Bowflex SelectTech 552 Adjustable Dumbbells" }), 0);
  assert.equal(C.priceSeen("now $1,299.99 today"), "$1,299.99"); assert.equal(C.priceSeen("no price"), null);
});
