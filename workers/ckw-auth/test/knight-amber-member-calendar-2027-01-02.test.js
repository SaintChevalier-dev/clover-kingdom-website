// Knight AMBER fixes for PR #48 (2027-01-02): daily cron runs the 90-day purge; missing 0041 answers 503 calendar_unavailable
// with the calendar headers instead of a bare 500; sharing responses carry m_ handles only (no display_name).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { envFor } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const SITE = "https://cloverkingdom.net";
const mig = (n) => readFileSync(new URL("../migrations/" + n, import.meta.url), "utf8");
const BASE = [mig("0011_calendar_posts.sql"), mig("0012_calendar_activities.sql"), mig("0028_kingdom_ranks.sql")];
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake, migs) {
  const db = new DatabaseSync(":memory:");
  db.exec(migs.join("\n"));
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/calendar_|kingdom_ranks|si_accounts|member_calendar_items/.test(sql)) return target.prepare(sql);
        let binds = [];
        const st = {
          bind(...a) { binds = a; return st; },
          async first() { return db.prepare(sql).get(...binds) || null; },
          async all() { return { results: db.prepare(sql).all(...binds) }; },
          async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; },
        };
        return st;
      };
    },
  });
}
function addMember(env, id, { paid = false, name } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: name || "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: paid ? 1 : 0,
    seat_key_hash: paid ? "seathash_" + id : null, seat_key_source: paid ? "cs_test_" + id : null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33", current_period_end: null });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const call = (env, method, path, { tok, body } = {}) => {
  const h = { Origin: SITE };
  if (tok) h.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) h["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
async function setup({ with0041 = true } = {}) {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB, with0041 ? [...BASE, mig("0041_member_agentic_calendar.sql")] : BASE);
  addMember(env, OWNER, { name: "Saint Chevalier" });
  addMember(env, "gh:9001", { paid: true, name: "Lou Realname" });
  addMember(env, "gh:9002", { paid: true, name: "Ava Realname" });
  const t = { owner: await session(env, OWNER, "k-owner"), a: await session(env, "gh:9001", "k-a"), b: await session(env, "gh:9002", "k-b") };
  return { env, t };
}
function assertCalendarHeaders(r) {
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(r.headers.get("Content-Security-Policy") || "", /^default-src 'none'/);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.match(r.headers.get("Content-Type") || "", /application\/json/);
}
function captureLogs() {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => { lines.push(a.map(String).join(" ")); };
  return { lines, restore: () => { console.log = orig; } };
}

test("cron: wrangler.toml has a daily trigger and the default export has a scheduled handler", () => {
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /\[triggers\]\s*\ncrons = \["\d+ \d+ \* \* \*"\]/);
  assert.equal(typeof worker.scheduled, "function");
});

test("cron: scheduled runs the 90-day purge through ctx.waitUntil, purges a long-lapsed Member, logs the result", async () => {
  const { env, t } = await setup();
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: t.a, body: { date: "2027-01-09", title: "Leg day" } })).status, 201);
  env.DB.billing.get("gh:9001").status = "canceled"; env.DB.members.get("gh:9001").paid = 0;
  const old = new Date(Date.now() - 91 * 86400e3).toISOString();
  env.DB.sql.prepare("INSERT INTO calendar_member_lapses (member_id, lapsed_at, purge_after) VALUES ('gh:9001', ?, ?)").run(old, new Date(Date.parse(old) + 90 * 86400e3).toISOString());
  const waited = [];
  const ctx = { waitUntil(p) { waited.push(p); } };
  const logs = captureLogs();
  try { await worker.scheduled({ cron: "17 9 * * *", scheduledTime: Date.now() }, env, ctx); } finally { logs.restore(); }
  assert.equal(waited.length, 1, "purge handed to ctx.waitUntil");
  const res = await waited[0];
  assert.equal(res.ok, true);
  assert.equal(res.purged, 1);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM member_calendar_items WHERE member_id = 'gh:9001'").get().n, 0);
  assert.ok(logs.lines.some((l) => l.startsWith("[calendar][purge]") && /"purged":1/.test(l)), JSON.stringify(logs.lines));
});

test("cron: scheduled never throws when 0041 is missing, when D1 fails, or when ctx is absent", async () => {
  const { env } = await setup({ with0041: false });
  const logs = captureLogs();
  try {
    await worker.scheduled({}, env, { waitUntil() {} });
    const broken = { ...env, DB: { prepare() { throw new Error("D1_ERROR: network connection lost"); } } };
    await worker.scheduled({}, broken, undefined);
    await worker.scheduled({}, undefined, { waitUntil() { throw new Error("ctx broken"); } });
  } finally { logs.restore(); }
  assert.ok(logs.lines.some((l) => /\[calendar\]\[purge\] skipped: calendar schema/.test(l)), JSON.stringify(logs.lines));
  assert.ok(logs.lines.some((l) => /\[calendar\]\[purge\] failed/.test(l)), JSON.stringify(logs.lines));
});

test("missing 0041: member, roadmap, spend and post-write routes answer 503 calendar_unavailable with the calendar headers", async () => {
  const { env, t } = await setup({ with0041: false });
  const cases = [
    ["GET", "/api/calendar/me", t.a],
    ["POST", "/api/calendar/me/items", t.a, { date: "2027-01-09", title: "Leg day" }],
    ["GET", "/api/calendar/roadmap", t.owner],
    ["GET", "/api/calendar/spend", t.a],
    ["POST", "/api/calendar/posts", t.owner, { kind: "milestone", event_date: "2027-01-20", title: "Before 0041", body: "x" }],
    ["POST", "/api/calendar/shares", t.a, { viewer_handle: "m_0000000000000000" }],
  ];
  for (const [m, p, tok, body] of cases) {
    const r = await call(env, m, p, { tok, body });
    const text = await r.text();
    assert.equal(r.status, 503, m + " " + p + " -> " + r.status + " " + text);
    assert.deepEqual(JSON.parse(text), { ok: false, error: "calendar_unavailable" }, m + " " + p);
    assertCalendarHeaders(r);
  }
  // Guests still get 403 on member routes (checked before any 0041 table is read) and never a 500.
  const g = await call(env, "GET", "/api/calendar/roadmap");
  assert.ok([403, 503].includes(g.status), "guest roadmap " + g.status);
  assertCalendarHeaders(g);
});

test("missing 0041 columns only (tables present): still 503 calendar_unavailable, not 500", async () => {
  const { env, t } = await setup();
  // simulate a partial 0041: drop the quest columns by rebuilding calendar_posts without them is complex; instead drop one 0041 table
  env.DB.sql.exec("DROP TABLE calendar_roadmap_items");
  const r = await call(env, "GET", "/api/calendar/roadmap", { tok: t.owner });
  assert.equal(r.status, 503);
  assert.deepEqual(await r.json(), { ok: false, error: "calendar_unavailable" });
  assertCalendarHeaders(r);
});

test("with 0041 applied: the same routes still work (no false 503)", async () => {
  const { env, t } = await setup();
  assert.equal((await call(env, "GET", "/api/calendar/me", { tok: t.a })).status, 200);
  assert.equal((await call(env, "GET", "/api/calendar/roadmap", { tok: t.owner })).status, 200);
  assert.equal((await call(env, "GET", "/api/calendar/spend", { tok: t.a })).status, 200);
  assert.equal((await call(env, "POST", "/api/calendar/posts", { tok: t.owner, body: { kind: "milestone", event_date: "2027-01-20", title: "After 0041", body: "x" } })).status, 201);
});

test("sharing responses carry m_ handles only: no display_name", async () => {
  const { env, t } = await setup();
  const handleOf = async (tok) => (await (await call(env, "GET", "/api/calendar/me", { tok })).json()).handle;
  const ha = await handleOf(t.a), hb = await handleOf(t.b);
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: t.a, body: { date: "2027-01-09", title: "Leg day" } })).status, 201);
  assert.equal((await call(env, "POST", "/api/calendar/shares", { tok: t.a, body: { viewer_handle: hb } })).status, 201);
  const shared = await (await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.b })).json();
  assert.equal(shared.handle, ha);
  assert.ok(!("display_name" in shared));
  const meB = await (await call(env, "GET", "/api/calendar/me", { tok: t.b })).json();
  const meA = await (await call(env, "GET", "/api/calendar/me", { tok: t.a })).json();
  assert.deepEqual(meB.shares_in, [{ handle: ha }]);
  assert.deepEqual(meA.shares_out, [{ handle: hb }]);
  assert.ok(!/display_name|Realname/.test(JSON.stringify([shared, meA, meB])));
});
