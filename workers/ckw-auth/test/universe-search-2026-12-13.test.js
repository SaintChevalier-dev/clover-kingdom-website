// 2026-12-13: Sage Web Search -> 3D UNIVERSE screen. Migration 0015, universe-search.js, GET /api/universe/last-search,
// POST /api/universe/search. Real SQLite behind a D1-shaped adapter; the upstream search is mocked (no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import * as U from "../universe-search.js";
import worker from "../index.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; } }; return st; } };
}
const mkEnv = (extra) => {
  const db = new DatabaseSync(":memory:"); db.exec(mig("0015_universe_last_search.sql"));
  return { db, env: { DB: d1(db), SITE_ORIGIN: "https://cloverkingdom.net", AUTH_ORIGIN: "https://auth.cloverkingdom.net", AUTH_LIMITER: { async limit() { return { success: true }; } }, ...extra } };
};

const DDG_HTML = '<html><body><div class="results">' +
  '<div class="result results_links results_links_deep web-result"><div class="links_main links_deep result__body">' +
  '<h2 class="result__title"><a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblackclover.fandom.com%2Fwiki%2FGrimoire&amp;rut=abc">Grimoire | Black Clover Wiki &amp; <b>Fandom</b></a></h2>' +
  '<a class="result__snippet" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fblackclover.fandom.com%2Fwiki%2FGrimoire&amp;rut=abc">A <b>grimoire</b> is a magical book; a <b>five-leaf</b> clover is rare &amp; special.</a></div></div>' +
  '<div class="result result--ad"><h2 class="result__title"><a class="result__a" href="//duckduckgo.com/y.js?ad_domain=spam.example&amp;u3=x">Buy now!</a></h2></div>' +
  '<div class="result"><h2 class="result__title"><a class="result__a" rel="nofollow" href="https://en.wikipedia.org/wiki/Black_Clover">Black Clover - Wikipedia</a></h2>' +
  '<a class="result__snippet">Black Clover is a Japanese manga series.</a></div>' +
  '<div class="result"><h2 class="result__title"><a class="result__a" href="javascript:alert(1)">Bad</a></h2><a class="result__snippet">xss</a></div>' +
  '<div class="result"><h2 class="result__title"><a class="result__a" href="//duckduckgo.com/l/?uddg=http%3A%2F%2F10.0.0.5%2Fadmin&amp;rut=z">Private</a></h2></div>' +
  '</div></body></html>';
const DDG_CHALLENGE = '<html><body><form id="challenge-form" action="//duckduckgo.com/anomaly.js?sv=html"></form><p>Unfortunately, bots use DuckDuckGo too.</p></body></html>';
const WIKI_JSON = { query: { pages: [
  { pageid: 2, title: "Black Clover (TV series)", index: 2, extract: "Black Clover is an anime series.", fullurl: "https://en.wikipedia.org/wiki/Black_Clover_(TV_series)" },
  { pageid: 1, title: "Asta (Black Clover)", index: 1, extract: "Asta is the protagonist, born without magic.\n\nHe wields a five-leaf grimoire.", fullurl: "https://en.wikipedia.org/wiki/Asta_(Black_Clover)" } ] } };

function mockFetch(handlers, log) {
  return async (url) => {
    const u = String(url); if (log) log.push(u);
    for (const [needle, h] of handlers) if (u.includes(needle)) { const r = await h(u); return r; }
    throw new Error("unmocked " + u);
  };
}
const ok = (body) => ({ ok: true, status: 200, text: async () => (typeof body === "string" ? body : JSON.stringify(body)) });
const bad = (status) => ({ ok: false, status, text: async () => "" });

const post = (env, body, headers = {}) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/universe/search", { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.9", ...headers }, body: JSON.stringify(body) }), env);
const getLast = (env) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/universe/last-search", { headers: { Origin: "https://cloverkingdom.net" } }), env);
let realFetch;
const withFetch = async (f, fn) => { realFetch = globalThis.fetch; globalThis.fetch = f; try { return await fn(); } finally { globalThis.fetch = realFetch; } };

test("parseDdgHtml: real result markup -> titles, decoded uddg urls, snippets; ads and non-http links are dropped by cleanResults", () => {
  const raw = U.parseDdgHtml(DDG_HTML);
  assert.equal(raw.length, 4, "the ad (y.js) is dropped by the parser");
  assert.equal(raw[0].url, "https://blackclover.fandom.com/wiki/Grimoire");
  assert.equal(raw[0].title, "Grimoire | Black Clover Wiki & Fandom");
  assert.equal(raw[0].snippet, "A grimoire is a magical book; a five-leaf clover is rare & special.");
  const clean = U.cleanResults(raw);
  assert.deepEqual(clean.map((r) => r.domain), ["blackclover.fandom.com", "en.wikipedia.org"]);
  assert.ok(clean.every((r) => /^https?:\/\//.test(r.url)));
  assert.deepEqual(U.parseDdgHtml(DDG_CHALLENGE), []);
});

test("parseWikipedia / parseDdgInstant / parseBrave: ordered, urls kept, nothing invented", () => {
  const w = U.parseWikipedia(WIKI_JSON);
  assert.equal(w[0].title, "Asta (Black Clover)");
  const i = U.parseDdgInstant({ AbstractURL: "https://en.wikipedia.org/wiki/Clover", Heading: "Clover", AbstractText: "Clover is a genus.", RelatedTopics: [{ FirstURL: "https://duckduckgo.com/c/Plants", Text: "Plants - things" }, { Name: "g", Topics: [{ FirstURL: "https://example.org/x", Text: "X - y" }] }] });
  assert.equal(i.length, 3);
  assert.equal(U.parseBrave({ web: { results: [{ title: "T", url: "https://a.example.com/", description: "D" }] } })[0].snippet, "D");
  assert.deepEqual(U.parseWikipedia(null), []);
});

test("validateQuery: trimmed 2..200, control chars and html stripped, explicit / spam queries refused", () => {
  assert.equal(U.validateQuery({ query: "  Black\u0000 Clover <b>grimoire</b>  " }).query, "Black Clover grimoire");
  assert.equal(U.validateQuery({ query: "a" }).error, "query_required");
  assert.equal(U.validateQuery({}).error, "query_required");
  assert.equal(U.validateQuery({ query: "x".repeat(201).replace(/x/g, "ab").slice(0, 201) }).error, "query_too_long");
  for (const q of ["free porn videos", "nsfw hentai", "buy now http://spam.example/win", "aaaaaaaaaaaa", "best online casino bonus", "!!!!????"]) assert.equal(U.validateQuery({ query: q }).error, "query_not_allowed", q);
  for (const q of ["Sussex history", "Essex county weather", "five leaf clover meaning"]) assert.equal(U.validateQuery({ query: q }).ok, true, q);
  assert.equal(U.validateQuery({ query: "ok query", source: "portal" }).source, "portal");
  assert.equal(U.validateQuery({ query: "ok query", source: "<x>" }).source, "sage");
});

test("POST /api/universe/search: guest search returns real parsed results, is stored (id = 1 upsert) and GET returns it; no raw IP, no member key", async () => {
  const { env, db } = mkEnv(); const log = [];
  await withFetch(mockFetch([["html.duckduckgo.com", () => ok(DDG_HTML)]], log), async () => {
    const r = await post(env, { query: "Black Clover five leaf grimoire" });
    assert.equal(r.status, 200);
    const j = await r.json();
    assert.equal(j.ok, true); assert.equal(j.search.query, "Black Clover five leaf grimoire");
    assert.equal(j.search.actor_tier, "guest"); assert.equal(j.search.source, "duckduckgo");
    assert.equal(j.search.results.length, 2);
    for (const x of j.search.results) { assert.ok(x.title && x.url && x.domain && x.snippet, "title/url/domain/snippet"); }
    assert.match(j.search.summary, /grimoire is a magical book/);
    assert.ok(log[0].includes("kp=1"), "safe search on");
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), "https://cloverkingdom.net");
    const g = await (await getLast(env)).json();
    assert.equal(g.ok, true); assert.deepEqual(g.search, j.search);
    await post(env, { query: "second search" });
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM universe_last_search").get().n, 1, "one row, upserted");
    assert.equal((await (await getLast(env)).json()).search.query, "second search");
    const dump = JSON.stringify(db.prepare("SELECT * FROM universe_last_search").all()) + JSON.stringify(db.prepare("SELECT * FROM universe_search_rate").all());
    assert.doesNotMatch(dump, /203\.0\.113\.9/);
    assert.match(db.prepare("SELECT bucket FROM universe_search_rate").get().bucket, /^[0-9a-f]{64}$/);
  });
});

test("GET /api/universe/last-search: null before any search, and when the table is missing (migration not applied)", async () => {
  const { env } = mkEnv();
  assert.deepEqual(await (await getLast(env)).json(), { ok: true, search: null });
  const bare = { ...env, DB: d1(new DatabaseSync(":memory:")) };
  assert.deepEqual(await (await getLast(bare)).json(), { ok: true, search: null });
});

test("provider chain: DuckDuckGo bot challenge -> Wikipedia; Wikipedia empty -> DuckDuckGo Instant; all empty -> 502 and nothing stored", async () => {
  const { env, db } = mkEnv();
  await withFetch(mockFetch([["html.duckduckgo.com", () => ok(DDG_CHALLENGE)], ["en.wikipedia.org", () => ok(WIKI_JSON)]]), async () => {
    const j = await (await post(env, { query: "black clover" })).json();
    assert.equal(j.search.source, "wikipedia"); assert.equal(j.search.results[0].title, "Asta (Black Clover)");
    assert.match(j.search.results[0].snippet, /born without magic/);
  });
  await withFetch(mockFetch([["html.duckduckgo.com", () => bad(202)], ["en.wikipedia.org", () => ok({ query: { pages: [] } })], ["api.duckduckgo.com", () => ok({ AbstractURL: "https://en.wikipedia.org/wiki/Clover", Heading: "Clover", AbstractText: "Clover is a genus of plants." })]]), async () => {
    const j = await (await post(env, { query: "clover plant" })).json();
    assert.equal(j.search.source, "duckduckgo-instant");
  });
  const before = db.prepare("SELECT query FROM universe_last_search").get().query;
  await withFetch(mockFetch([["html.duckduckgo.com", () => bad(500)], ["en.wikipedia.org", () => { throw new Error("boom"); }], ["api.duckduckgo.com", () => ok({})]]), async () => {
    const r = await post(env, { query: "nothing here" });
    assert.equal(r.status, 502); assert.equal((await r.json()).error, "search_unavailable");
  });
  assert.equal(db.prepare("SELECT query FROM universe_last_search").get().query, before, "a failed search never overwrites the wall");
});

test("an optional BRAVE_SEARCH_API_KEY secret is used first only when it exists", async () => {
  const { env } = mkEnv({ BRAVE_SEARCH_API_KEY: "k-test" }); const log = [];
  await withFetch(mockFetch([["api.search.brave.com", () => ok({ web: { results: [{ title: "Brave hit", url: "https://example.com/a", description: "desc" }] } })]], log), async () => {
    const j = await (await post(env, { query: "five leaf" })).json();
    assert.equal(j.search.source, "brave"); assert.equal(log.length, 1);
  });
});

test("unsafe results are filtered before they reach the public wall", async () => {
  const { env } = mkEnv();
  await withFetch(mockFetch([["html.duckduckgo.com", () => ok('<a class="result__a" href="https://bad.example.com/x">Free porn here</a><a class="result__snippet">xxx</a><a class="result__a" href="https://good.example.com/x">Fine page</a><a class="result__snippet">fine</a>')]]), async () => {
    const j = await (await post(env, { query: "some topic" })).json();
    assert.deepEqual(j.search.results.map((r) => r.domain), ["good.example.com"]);
  });
});

test("validation over HTTP: bad origin 403, wrong content type 415, bad json 400, empty / explicit query 400, oversize 413", async () => {
  const { env } = mkEnv();
  assert.equal((await post(env, { query: "hello" }, { Origin: "https://evil.example" })).status, 403);
  const r415 = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/universe/search", { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "text/plain" }, body: "hi" }), env);
  assert.equal(r415.status, 415);
  const r400 = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/universe/search", { method: "POST", headers: { Origin: "https://cloverkingdom.net", "Content-Type": "application/json" }, body: "{nope" }), env);
  assert.equal(r400.status, 400);
  assert.equal((await post(env, { query: "" })).status, 400);
  assert.equal((await post(env, { query: "nsfw porn" })).status, 400);
  assert.equal((await post(env, { query: "x".repeat(5000) })).status, 413);
});

test("rate limit: 12 an hour per guest (hashed IP), 429 + Retry-After after that, another IP is unaffected, the platform limiter is honoured", async () => {
  const { env, db } = mkEnv();
  await withFetch(mockFetch([["html.duckduckgo.com", () => ok(DDG_HTML)]]), async () => {
    for (let i = 0; i < U.GUEST_PER_HOUR; i++) assert.equal((await post(env, { query: "search number " + i })).status, 200, "search " + i);
    const r = await post(env, { query: "one too many" });
    assert.equal(r.status, 429); assert.equal(r.headers.get("Retry-After"), "3600"); assert.equal((await r.json()).error, "rate_limited");
    assert.equal((await post(env, { query: "other ip" }, { "CF-Connecting-IP": "198.51.100.1" })).status, 200);
    assert.equal((await post({ ...env, AUTH_LIMITER: { async limit() { return { success: false }; } } }, { query: "limited" })).status, 429);
    // an hour later the guest can search again, and old ledger rows are pruned
    const later = new Date(Date.now() + 3 * 3600e3).toISOString();
    const out = await U.submitUniverseSearch(env, { tier: "guest", ip: "203.0.113.9", body: { query: "back again" }, now: later });
    assert.equal(out.ok, true);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM universe_search_rate WHERE searched_at < ?").get(new Date(Date.now() + 3600e3).toISOString()).n, 0);
  });
});

test("members get 60 an hour (own bucket, not the shared IP) and are labelled by tier; guests cannot spoof a tier", async () => {
  const { env } = mkEnv();
  await withFetch(mockFetch([["html.duckduckgo.com", () => ok(DDG_HTML)]]), async () => {
    for (let i = 0; i < U.GUEST_PER_HOUR; i++) assert.equal((await post(env, { query: "guest " + i })).status, 200);
    assert.equal((await post(env, { query: "guest over", tier: "member" })).status, 429, "a body tier is ignored");
    let last;
    for (let i = 0; i < U.MEMBER_PER_HOUR; i++) { last = await U.submitUniverseSearch(env, { tier: "member", memberKey: "em:paid", ip: "203.0.113.9", body: { query: "member " + i } }); assert.equal(last.ok, true, "member " + i); }
    assert.equal(last.search.actor_tier, "member");
    assert.equal((await U.submitUniverseSearch(env, { tier: "member", memberKey: "em:paid", ip: "203.0.113.9", body: { query: "member over" } })).status, 429);
    assert.equal((await U.submitUniverseSearch(env, { tier: "wizard_king", memberKey: "em:owner", ip: "x", body: { query: "owner search" } })).search.actor_tier, "wizard_king");
  });
});

test("migration 0015 is idempotent and the single-row check holds", () => {
  const { db } = mkEnv(); db.exec(mig("0015_universe_last_search.sql"));
  assert.throws(() => db.prepare("INSERT INTO universe_last_search (id, query, results_json, searched_at, actor_tier) VALUES (2, 'q', '[]', 'now', 'guest')").run());
});
