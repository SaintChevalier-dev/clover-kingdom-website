// 2026-12-13: anonymous usage counters + owner insights (insights.js, migration 0020, POST /api/beacon, GET /api/owner/insights).
// Real SQLite behind a D1-shaped adapter, the real Worker through worker.fetch. No network, no Cloudflare, no real IP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import * as N from "../insights.js";
import * as P from "../penalties.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const IP = "203.0.113.55"; // documentation range: never a real person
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
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0013_seat_key_rotation_trigger.sql", "0014_webverse_bug_reports.sql", "0015_universe_last_search.sql", "0017_catalog.sql", "0018_kingdom_penalties.sql", "0020_site_usage.sql"]) db.exec(mig(f));
  const limits = { n: 0, max: 1e9 };
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, BUG_IP_SALT: "test-salt-not-real", PAID_LOGIN_GATE: "on", UNIVERSE_FIND_WEB: "off",
    AUTH_LIMITER: { async limit() { limits.n++; return { success: limits.n <= limits.max }; } }, ...extra };
  P.resetPenaltyCache();
  return { db, env, limits };
}
const T0 = new Date().toISOString();
function addMember(db, key, name = "Someone") { db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, ?, ?, ?)").run(key, name, T0, T0, T0); }
async function addSession(db, key) {
  const tok = "tok-" + key.replace(/\W/g, "") + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
function makePaid(db, key) {
  addMember(db, key);
  db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES (?, ?, ?, 'active', 'price_x', ?, ?)").run(key, "cus_" + key.replace(/\W/g, ""), "sub_" + key.replace(/\W/g, ""), T0, T0);
  db.prepare("UPDATE members SET paid = 1, seat_key_hash = 'h', seat_key_source = 'cs_test' WHERE discord_id = ?").run(key);
}
const call = (env, method, path, { tok, body, raw, ip = IP, headers = {} } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: SITE, "CF-Connecting-IP": ip, ...(body !== undefined || raw !== undefined ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), ...headers },
  body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined }), env);
const beacon = (env, body, opts = {}) => call(env, "POST", "/api/beacon", { body, ...opts });
const rows = (db) => db.prepare("SELECT event, detail, tier, device, n FROM site_usage_daily ORDER BY event, detail, tier, device").all().map((r) => ({ ...r }));
const today = () => N.chicagoDay(Date.now());

test("migration 0020: idempotent, counts only (no ip / id / agent columns anywhere)", () => {
  const { db } = makeEnv(); db.exec(mig("0020_site_usage.sql"));
  const cols = [...db.prepare("PRAGMA table_info(site_usage_daily)").all(), ...db.prepare("PRAGMA table_info(site_wants_daily)").all()].map((c) => c.name);
  assert.deepEqual(cols.sort(), ["day", "day", "detail", "device", "event", "n", "n", "term", "tier", "tier"].sort());
});

test("cleanBeacon: unknown events, bad details, bad counts and a bad device are cleaned or dropped", () => {
  const c = N.cleanBeacon({ d: "toaster", e: [["sage_chat", "", 3], ["offer_click", "Roster", 2], ["offer_click", "no spaces allowed", 1], ["evil_event", "", 1], ["universe_find", "hit", 1], "junk", ["sage_chat", "x", 99], ["room_open", "classic:join", 0], [null], ["calendar_open", "ignored", 1]] });
  assert.equal(c.device, "desktop");
  const key = (e) => e.event + "/" + e.detail + "/" + e.n;
  assert.deepEqual(c.entries.map(key), ["sage_chat//20", "offer_click/roster/2", "offer_click//1", "room_open/classic:join/1", "calendar_open//1"]);
  assert.equal(N.cleanBeacon(null).entries.length, 0);
  assert.equal(N.cleanBeacon({ e: new Array(500).fill(["sage_chat", "", 1]) }).entries.length, 1, "duplicates fold into one row");
  assert.equal(N.cleanBeacon({ d: "phone", e: Array.from({ length: 80 }, (_, i) => ["room_open", "r" + i, 1]) }).entries.length, N.BEACON_MAX_ENTRIES);
});

test("beacon: a Guest visit is counted by day, feature, Guest, device and number; nothing else is stored", async () => {
  const { db, env } = makeEnv();
  const r = await beacon(env, { v: 1, d: "phone", e: [["sage_chat", "", 3], ["room_open", "home", 1], ["offer_shown", "roster", 1], ["offer_click", "roster", 1]] });
  assert.equal(r.status, 204);
  assert.deepEqual(rows(db), [
    { event: "offer_click", detail: "roster", tier: "guest", device: "phone", n: 1 },
    { event: "offer_shown", detail: "roster", tier: "guest", device: "phone", n: 1 },
    { event: "room_open", detail: "home", tier: "guest", device: "phone", n: 1 },
    { event: "sage_chat", detail: "", tier: "guest", device: "phone", n: 3 }]);
  await beacon(env, { d: "phone", e: [["sage_chat", "", 2]] });
  assert.equal(rows(db).find((x) => x.event === "sage_chat").n, 5, "same key adds up in one row");
  const dump = JSON.stringify(db.prepare("SELECT * FROM site_usage_daily").all()) + JSON.stringify(db.prepare("SELECT * FROM audit_log").all());
  assert.ok(!dump.includes(IP) && !dump.includes("203.0.113"), "no ip anywhere");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sessions").get().n, 0, "a Guest beacon creates no session or id");
});

test("beacon: a paid Member counts as Member, an unpaid signed-in person as Guest, and the owner is never counted", async () => {
  const { db, env } = makeEnv();
  makePaid(db, "gh:77"); const tm = await addSession(db, "gh:77");
  addMember(db, "gh:78"); const tg = await addSession(db, "gh:78");
  addMember(db, OWNER_DISCORD_ID, "Wizard King"); const to = await addSession(db, OWNER_DISCORD_ID);
  assert.equal((await beacon(env, { e: [["calendar_open", "", 1]] }, { tok: tm })).status, 204);
  assert.equal((await beacon(env, { e: [["calendar_open", "", 1]] }, { tok: tg })).status, 204);
  assert.equal((await beacon(env, { e: [["calendar_open", "", 5]] }, { tok: to })).status, 204, "the owner gets the same quiet answer");
  assert.deepEqual(rows(db).map((x) => [x.tier, x.n]), [["guest", 1], ["member", 1]]);
});

test("beacon: Do Not Track and Global Privacy Control are respected (nothing stored, same quiet 204)", async () => {
  const { db, env } = makeEnv();
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] }, { headers: { DNT: "1" } })).status, 204);
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] }, { headers: { "Sec-GPC": "1" } })).status, 204);
  assert.equal(rows(db).length, 0);
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] }, { headers: { DNT: "0" } })).status, 204);
  assert.equal(rows(db).length, 1);
});

test("beacon: wrong origin 403, wrong type 415, too big 413, bad json 400, rate limit 429, GET not a route; none store anything", async () => {
  const { db, env, limits } = makeEnv();
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] }, { headers: { Origin: "https://evil.example" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/beacon", { raw: "x", headers: { "Content-Type": "text/plain" } })).status, 415);
  assert.equal((await call(env, "POST", "/api/beacon", { raw: JSON.stringify({ e: [], pad: "x".repeat(3000) }) })).status, 413);
  assert.equal((await call(env, "POST", "/api/beacon", { raw: "{nope" })).status, 400);
  limits.n = 0; limits.max = 0;
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] })).status, 429);
  assert.equal(rows(db).length, 0);
  assert.notEqual((await call(env, "GET", "/api/beacon")).status, 204);
});

test("beacon: an empty or all-unknown beacon is a quiet 204 with nothing stored; the distinct-detail cap stops a flood of made-up ids", async () => {
  const { db, env } = makeEnv();
  assert.equal((await beacon(env, { e: [["nope", "", 1]] })).status, 204); assert.equal(rows(db).length, 0);
  const ins = db.prepare("INSERT INTO site_usage_daily (day, event, detail, tier, device, n) VALUES (?, 'room_open', ?, 'guest', 'desktop', 1)");
  for (let i = 0; i < N.DISTINCT_DETAIL_CAP; i++) ins.run(today(), "r" + i);
  await beacon(env, { e: [["room_open", "brand-new", 1], ["sage_chat", "", 1]] });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_usage_daily WHERE detail = 'brand-new'").get().n, 0, "new detail dropped at the cap");
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_usage_daily WHERE event = 'sage_chat'").get().n, 1, "plain features still count");
});

test("wantTerm: plain words stay; emails, links, long numbers and key-like strings are never kept", () => {
  assert.equal(N.wantTerm("  Adjustable   Dumbbell SET "), "adjustable dumbbell set");
  for (const bad of ["mail me a@b.co", "https://x.example/p", "www.shop.com stuff", "call 5551234567", "555-1212 please", "qzxwvutsrqponmlkjihgfedcba0123456789", "x", "", "   "]) assert.equal(N.wantTerm(bad), "", bad);
  assert.ok(N.wantTerm("a".repeat(200)).length <= 60 || N.wantTerm("a".repeat(200)) === "");
});

test("server events: a find with no result counts a want; hit/web/none are counted; add/own/XP count only real successes; the owner is not counted", async () => {
  const { db, env } = makeEnv();
  let r = await call(env, "POST", "/api/universe/find", { body: { query: "Left handed unicorn saddle" } });
  assert.equal(r.status, 200);
  assert.deepEqual(rows(db).filter((x) => x.event === "universe_find"), [{ event: "universe_find", detail: "none", tier: "guest", device: "na", n: 1 }]);
  assert.deepEqual(db.prepare("SELECT term, tier, n FROM site_wants_daily").all().map((r) => ({ ...r })), [{ term: "left handed unicorn saddle", tier: "guest", n: 1 }]);
  await call(env, "POST", "/api/universe/find", { body: { query: "left handed unicorn saddle" } });
  assert.equal(db.prepare("SELECT n FROM site_wants_daily").get().n, 2, "same words add up");
  // a bad query is an error, not a use
  assert.equal((await call(env, "POST", "/api/universe/find", { body: { query: "x" } })).status, 400);
  assert.equal(rows(db).filter((x) => x.event === "universe_find")[0].n, 2);
  // add / own / xp
  const sub = await call(env, "POST", "/api/catalog/submit", { body: { name: "Bowflex SelectTech 552 Adjustable Dumbbells", url: "https://www.bowflex.com/selecttech/552/", why: "Replaces 15 sets" } });
  assert.equal(sub.status, 201);
  await call(env, "POST", "/api/catalog/submit", { body: { name: "Same", url: "https://bowflex.com/selecttech/552" } });
  assert.equal(rows(db).find((x) => x.event === "catalog_add").n, 1, "a duplicate is not a second add");
  // the owner's own use is never counted
  addMember(db, OWNER_DISCORD_ID, "Wizard King"); const to = await addSession(db, OWNER_DISCORD_ID);
  await call(env, "POST", "/api/universe/find", { body: { query: "owner only search words" }, tok: to });
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM site_wants_daily WHERE term LIKE 'owner%'").get().n, 0);
  assert.equal(rows(db).find((x) => x.event === "universe_find").n, 2);
});

test("owner insights: signed out 401, Guest 403, Member 403, owner 200; counts by today / 7 days / 30 days, least used, wants", async () => {
  const { db, env } = makeEnv();
  makePaid(db, "gh:5"); const tm = await addSession(db, "gh:5"); addMember(db, OWNER_DISCORD_ID, "Wizard King"); const to = await addSession(db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "GET", "/api/owner/insights")).status, 401);
  assert.equal((await call(env, "GET", "/api/owner/insights", { tok: tm })).status, 403);
  const ago = (n) => { const d = new Date(Date.now() - n * 86400e3); return N.chicagoDay(d); };
  const ins = db.prepare("INSERT INTO site_usage_daily (day, event, detail, tier, device, n) VALUES (?, ?, ?, ?, ?, ?)");
  ins.run(today(), "sage_chat", "", "guest", "phone", 4); ins.run(ago(3), "sage_chat", "", "member", "desktop", 6); ins.run(ago(20), "sage_chat", "", "guest", "desktop", 10); ins.run(ago(45), "sage_chat", "", "guest", "desktop", 99);
  ins.run(today(), "room_open", "home", "guest", "phone", 5); ins.run(ago(2), "room_open", "classic:join", "guest", "desktop", 2);
  ins.run(today(), "offer_shown", "roster", "guest", "desktop", 3); ins.run(today(), "offer_click", "roster", "guest", "desktop", 1); ins.run(today(), "offer_mute", "roster", "guest", "desktop", 1);
  ins.run(today(), "universe_find", "none", "guest", "na", 2); ins.run(today(), "universe_find", "hit", "member", "na", 1);
  const w = db.prepare("INSERT INTO site_wants_daily (day, term, tier, n) VALUES (?, ?, ?, ?)");
  w.run(today(), "kettlebell", "guest", 2); w.run(ago(10), "kettlebell", "member", 3); w.run(ago(10), "yoga mat", "guest", 1); w.run(ago(60), "ancient", "guest", 9);
  const r = await call(env, "GET", "/api/owner/insights", { tok: to }); assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.ok, true); assert.equal(j.today, today());
  const chat = j.features.find((f) => f.id === "sage_chat");
  assert.deepEqual([chat.today, chat.d7, chat.d30, chat.guests30, chat.members30], [4, 10, 20, 14, 6]);
  assert.ok(j.features.some((f) => f.id === "report_issue" && f.d30 === 0), "an unused feature still shows, with 0");
  assert.equal(j.leastUsed[0].d30, 0); assert.ok(j.leastUsed.every((f) => f.d30 <= 20));
  assert.ok(j.leastUsed.length <= 6 && !j.leastUsed.some((f) => f.id === "sage_chat"), "least used excludes the busy feature");
  assert.deepEqual(j.rooms.map((x) => [x.room, x.today, x.d30]), [["home", 5, 5], ["classic:join", 0, 2]]);
  assert.deepEqual(j.offers, [{ id: "roster", d7: { shown: 3, clicked: 1, muted: 1 }, d30: { shown: 3, clicked: 1, muted: 1 } }]);
  assert.deepEqual([j.finds.none.d30, j.finds.hit.d30, j.finds.web.d30], [2, 1, 0]);
  assert.deepEqual(j.wants.map((x) => [x.term, x.d7, x.d30]), [["kettlebell", 2, 5], ["yoga mat", 0, 1]], "60-day-old wants are out of the 30-day view");
  assert.deepEqual(j.devices, { phone: 5, tablet: 0, desktop: 2 });
  assert.equal(j.ownerLeftOut, true);
  assert.ok(!JSON.stringify(j).match(/gh:5|203\.0\.113|token|session/i), "no identity in the answer");
});

test("owner insights with an empty database still answers (all zeros), and a database error is a quiet 503", async () => {
  const { db, env } = makeEnv(); addMember(db, OWNER_DISCORD_ID, "Wizard King"); const to = await addSession(db, OWNER_DISCORD_ID);
  const j = await (await call(env, "GET", "/api/owner/insights", { tok: to })).json();
  assert.equal(j.ok, true); assert.equal(j.since, null); assert.equal(j.features.every((f) => f.d30 === 0), true); assert.deepEqual(j.wants, []);
  db.exec("DROP TABLE site_usage_daily");
  const r = await call(env, "GET", "/api/owner/insights", { tok: to }); assert.equal(r.status, 503); assert.ok(!(await r.text()).includes("site_usage"));
});

test("a failing counter never breaks the catalogue call it rides on", async () => {
  const { db, env } = makeEnv(); db.exec("DROP TABLE site_usage_daily; DROP TABLE site_wants_daily");
  const r = await call(env, "POST", "/api/universe/find", { body: { query: "something nobody sells" } });
  assert.equal(r.status, 200); assert.equal((await r.json()).ok, true);
  assert.equal((await beacon(env, { e: [["sage_chat", "", 1]] })).status, 503, "the beacon says so quietly; the page ignores it");
});
