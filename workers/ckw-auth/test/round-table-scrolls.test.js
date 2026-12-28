// 2026-12-13: Round Table Scrolls (migration 0016, round-table-scrolls.js, GET/POST /api/round-table/scrolls, DELETE /api/round-table/scrolls/:id).
// The scrolls table runs on real SQLite (migration 0016 as written, FK to members) behind a D1-shaped adapter; sessions, billing and
// revocations stay on the shared fake D1. Mocks only: no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import * as R from "../round-table-scrolls.js";
import { envFor } from "./support/auth-db.js";

const SITE = "https://cloverkingdom.net";
const MIG = readFileSync(new URL("../migrations/0016_round_table_scrolls.sql", import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL)");
  db.exec(MIG);
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/round_table_scrolls/.test(sql)) return target.prepare(sql);
        let binds = [];
        const st = {
          bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
          async first() { return db.prepare(sql).get(...binds) || null; },
          async all() { return { results: db.prepare(sql).all(...binds) }; },
          async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
        };
        return st;
      };
    },
  });
}
function newEnv(over = {}) { const env = envFor({ PAID_LOGIN_GATE: "on", ...over }); env.DB = hybrid(env.DB); return env; }
function addMember(env, id, { paid = false } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  env.DB.sql.prepare("INSERT INTO members (discord_id, display_name) VALUES (?, ?)").run(id, "Member " + id);
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  return tok;
}
const req = (env, method, path, { tok, body, origin = SITE, raw } = {}) => {
  const headers = { Origin: origin };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined || raw !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) }), env);
};
const LIST = "/api/round-table/scrolls";
async function world() {
  const env = newEnv();
  addMember(env, "em:alice", { paid: true }); addMember(env, "gh:bob", { paid: true }); addMember(env, "em:free");
  return { env, a: await session(env, "em:alice", "tok-a"), b: await session(env, "gh:bob", "tok-b"), free: await session(env, "em:free", "tok-free") };
}

test("migration 0016: the table, its checks, the FK to members and the (member_id, updated_at DESC) index", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL)"); db.exec(MIG); db.exec(MIG); /* IF NOT EXISTS: re-runnable */
  const cols = db.prepare("PRAGMA table_info(round_table_scrolls)").all().map((c) => [c.name, c.type, c.notnull, c.pk]);
  assert.deepEqual(cols.map((c) => c[0]), ["id", "member_id", "topic", "turns_json", "status", "created_at", "updated_at"]);
  assert.ok(cols.every((c) => c[1] === "TEXT"));
  assert.equal(cols[0][3], 1);
  const idx = db.prepare("PRAGMA index_list(round_table_scrolls)").all().map((i) => i.name);
  assert.ok(idx.includes("round_table_scrolls_member_updated"));
  assert.deepEqual(db.prepare("PRAGMA index_xinfo(round_table_scrolls_member_updated)").all().filter((x) => x.key).map((x) => [x.name, x.desc]), [["member_id", 0], ["updated_at", 1]]);
  db.prepare("INSERT INTO members VALUES ('m1', 'x')").run();
  const t = new Date().toISOString();
  db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, created_at, updated_at) VALUES ('rts_aaaaaaaaaaaaaaaa', 'm1', 'ok', ?, ?)").run(t, t);
  const row = db.prepare("SELECT turns_json, status FROM round_table_scrolls").get();
  assert.equal(row.turns_json, "[]"); assert.equal(row.status, "open");
  assert.throws(() => db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, created_at, updated_at) VALUES ('rts_b', 'ghost', 'x', ?, ?)").run(t, t), /FOREIGN KEY/);
  assert.throws(() => db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, created_at, updated_at) VALUES ('rts_c', 'm1', ?, ?, ?)").run("x".repeat(141), t, t), /CHECK/);
  assert.throws(() => db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, status, created_at, updated_at) VALUES ('rts_d', 'm1', 'x', 'weird', ?, ?)").run(t, t), /CHECK/);
});

test("auth gating: guest 401 on GET/POST/DELETE, unpaid login 402, paid Member 200; bad origin 403; CORS matches /api/*", async () => {
  const { env, a, free } = await world();
  assert.equal((await req(env, "GET", LIST)).status, 401);
  assert.equal((await req(env, "POST", LIST, { body: { topic: "x" } })).status, 401);
  assert.equal((await req(env, "DELETE", LIST + "/rts_aaaaaaaaaaaaaaaaaaaaaaaa")).status, 401);
  assert.equal((await req(env, "GET", LIST, { tok: free })).status, 402);
  assert.equal((await req(env, "POST", LIST, { tok: free, body: { topic: "x" } })).status, 402);
  const ok = await req(env, "GET", LIST, { tok: a });
  assert.equal(ok.status, 200);
  assert.deepEqual(await ok.json(), { ok: true, scrolls: [] });
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"), SITE); assert.equal(ok.headers.get("Access-Control-Allow-Credentials"), "true");
  assert.equal(ok.headers.get("Cache-Control"), "no-store");
  assert.equal((await req(env, "POST", LIST, { tok: a, body: { topic: "x" }, origin: "https://evil.example" })).status, 403);
  assert.equal((await req(env, "DELETE", LIST + "/rts_aaaaaaaaaaaaaaaaaaaaaaaa", { tok: a, origin: "https://evil.example" })).status, 403);
  const pre = await req(env, "OPTIONS", LIST);
  assert.equal(pre.status, 204); assert.match(pre.headers.get("Access-Control-Allow-Methods"), /DELETE/);
  /* the owner gets member tier without billing */
  const env2 = newEnv(); addMember(env2, "284731104999768067"); const o = await session(env2, "284731104999768067", "tok-o");
  assert.equal((await req(env2, "GET", LIST, { tok: o })).status, 200);
  /* gate off: a signed-in login can save (same as the other member routes) */
  const env3 = newEnv({ PAID_LOGIN_GATE: "off" }); addMember(env3, "em:z"); const z = await session(env3, "em:z", "tok-z");
  assert.equal((await req(env3, "GET", LIST, { tok: z })).status, 200);
});

test("create, update, list order (newest first, max 10) and delete", async () => {
  const { env, a } = await world();
  const c1 = await req(env, "POST", LIST, { tok: a, body: { topic: "Member Scroll Persistence Test", turns: [], status: "open" } });
  assert.equal(c1.status, 201);
  const s1 = (await c1.json()).scroll;
  assert.match(s1.id, /^rts_[A-Za-z0-9_-]{16,40}$/); assert.equal(s1.topic, "Member Scroll Persistence Test"); assert.deepEqual(s1.turns, []);
  await new Promise((r) => setTimeout(r, 5));
  const c2 = await (await req(env, "POST", LIST, { tok: a, body: { topic: "Outside World plots" } })).json();
  await new Promise((r) => setTimeout(r, 5));
  /* update the first: it moves to the top */
  const up = await req(env, "POST", LIST, { tok: a, body: { id: s1.id, topic: "Member Scroll Persistence Test", turns: [{ user: "What is saved?", sage: "Your tabled turns.", ts: "2026-12-13T15:00:00.000Z" }], status: "open" } });
  assert.equal(up.status, 200);
  const upj = await up.json(); assert.equal(upj.created, false); assert.equal(upj.scroll.turns.length, 1); assert.equal(upj.scroll.createdAt, s1.createdAt);
  let list = (await (await req(env, "GET", LIST, { tok: a })).json()).scrolls;
  assert.deepEqual(list.map((s) => s.id), [s1.id, c2.scroll.id]);
  assert.deepEqual(list[0].turns, [{ user: "What is saved?", sage: "Your tabled turns.", ts: "2026-12-13T15:00:00.000Z" }]);
  /* close it */
  const cl = await (await req(env, "POST", LIST, { tok: a, body: { id: s1.id, topic: "Member Scroll Persistence Test", turns: list[0].turns, status: "closed" } })).json();
  assert.equal(cl.scroll.status, "closed");
  /* max 10 listed */
  for (let i = 0; i < 11; i++) assert.equal((await req(env, "POST", LIST, { tok: a, body: { topic: "topic " + i } })).status, 201);
  list = (await (await req(env, "GET", LIST, { tok: a })).json()).scrolls;
  assert.equal(list.length, 10);
  for (let i = 1; i < list.length; i++) assert.ok(list[i - 1].updatedAt >= list[i].updatedAt, "newest first");
  /* delete */
  const del = await req(env, "DELETE", LIST + "/" + s1.id, { tok: a });
  assert.equal(del.status, 200); assert.deepEqual(await del.json(), { ok: true, deleted: s1.id });
  assert.equal((await req(env, "DELETE", LIST + "/" + s1.id, { tok: a })).status, 404, "already gone");
  assert.equal((await req(env, "DELETE", LIST + "/not-an-id", { tok: a })).status, 400);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM round_table_scrolls WHERE id = ?").get(s1.id).n, 0);
});

test("member isolation: Member B cannot read, overwrite or delete Member A's scroll; member_id comes from the session, never the body", async () => {
  const { env, a, b } = await world();
  const s = (await (await req(env, "POST", LIST, { tok: a, body: { topic: "Alice private topic", turns: [{ user: "secret q", sage: "secret a" }] } })).json()).scroll;
  assert.deepEqual((await (await req(env, "GET", LIST, { tok: b })).json()).scrolls, [], "B sees none of A's");
  const ow = await req(env, "POST", LIST, { tok: b, body: { id: s.id, topic: "hijack", turns: [] } });
  assert.equal(ow.status, 404);
  assert.equal((await req(env, "DELETE", LIST + "/" + s.id, { tok: b })).status, 404);
  const still = (await (await req(env, "GET", LIST, { tok: a })).json()).scrolls;
  assert.equal(still.length, 1); assert.equal(still[0].topic, "Alice private topic"); assert.equal(still[0].turns[0].user, "secret q");
  /* a member_id / member_key in the body is refused outright */
  assert.equal((await req(env, "POST", LIST, { tok: b, body: { topic: "x", member_id: "em:alice" } })).status, 400);
  assert.equal((await req(env, "POST", LIST, { tok: b, body: { topic: "x", memberKey: "em:alice" } })).status, 400);
  const mine = (await (await req(env, "POST", LIST, { tok: b, body: { topic: "Bob topic" } })).json()).scroll;
  assert.equal(env.DB.sql.prepare("SELECT member_id FROM round_table_scrolls WHERE id = ?").get(mine.id).member_id, "gh:bob");
  assert.equal(env.DB.sql.prepare("SELECT member_id FROM round_table_scrolls WHERE id = ?").get(s.id).member_id, "em:alice");
  /* an id the client invents is never created */
  assert.equal((await req(env, "POST", LIST, { tok: b, body: { id: "rts_inventedinventedinvented", topic: "x" } })).status, 404);
});

test("validation and size caps: 140-char topic, 50 turns, 32 KB of turns, strict shapes, request body cap", async () => {
  const { env, a } = await world();
  const P = (body) => req(env, "POST", LIST, { tok: a, body });
  assert.equal((await P({ topic: "x".repeat(140) })).status, 201);
  assert.equal((await P({ topic: "x".repeat(141) })).status, 400);
  assert.equal((await (await P({ topic: "x".repeat(141) })).json()).error, "topic_too_long");
  assert.equal((await P({ topic: "   " })).status, 400);
  assert.equal((await P({})).status, 400);
  assert.equal((await P({ topic: 5 })).status, 400);
  assert.equal((await P({ topic: "ok", status: "archived" })).status, 400);
  assert.equal((await P({ topic: "ok", turns: "nope" })).status, 400);
  assert.equal((await P({ topic: "ok", turns: [{ user: 1, sage: "a" }] })).status, 400);
  assert.equal((await P({ topic: "ok", turns: [null] })).status, 400);
  assert.equal((await P({ topic: "ok", id: "../etc" })).status, 400);
  const fifty = Array.from({ length: 50 }, (_, i) => ({ user: "q" + i, sage: "a" + i }));
  assert.equal((await P({ topic: "fifty", turns: fifty })).status, 201);
  const r51 = await P({ topic: "fifty-one", turns: [...fifty, { user: "q", sage: "a" }] });
  assert.equal(r51.status, 413); assert.equal((await r51.json()).error, "too_many_turns");
  const big = Array.from({ length: 40 }, () => ({ user: "u".repeat(600), sage: "s".repeat(900) })); /* > 32 KB but < 40 KB body? no: refused either way */
  const rb = await P({ topic: "big", turns: big });
  assert.ok(rb.status === 413, "over 32 KB of turns is refused");
  /* caps: text trimmed to 600/900, control chars stripped, a bad ts becomes the server time */
  const t = await (await P({ topic: "  Outside\u0000 World\u202e  plots ", turns: [{ user: "u".repeat(700), sage: "s".repeat(1000), ts: "yesterday" }] })).json();
  assert.equal(t.scroll.topic, "Outside World plots");
  assert.equal(t.scroll.turns[0].user.length, 600); assert.equal(t.scroll.turns[0].sage.length, 900); assert.match(t.scroll.turns[0].ts, /^\d{4}-\d{2}-\d{2}T/);
  /* non-JSON and the wrong content type */
  assert.equal((await req(env, "POST", LIST, { tok: a, raw: "{not json" })).status, 400);
  const wrongCt = await worker.fetch(new Request("https://auth.cloverkingdom.net" + LIST, { method: "POST", headers: { Origin: SITE, Cookie: "__Host-ckw_session=" + a, "Content-Type": "text/plain" }, body: "{}" }), env);
  assert.equal(wrongCt.status, 415);
  assert.equal((await req(env, "POST", LIST, { tok: a, raw: JSON.stringify({ topic: "x", turns: [{ user: "a".repeat(50000), sage: "b" }] }) })).status, 413, "request body cap");
  /* pure validator */
  assert.equal(R.validateScroll({ topic: "ok", turns: [] }, "2026-12-13T00:00:00.000Z").ok, true);
  assert.equal(R.SCROLL_TOPIC_MAX, 140); assert.equal(R.SCROLL_TURNS_MAX, 50); assert.equal(R.SCROLL_TURNS_BYTES, 32768);
});

test("rate limiting: the limiter binding answers 429 (own bucket), 20 new scrolls an hour per Member, at most 50 kept", async () => {
  const keys = [];
  const env = newEnv({ AUTH_LIMITER: { async limit({ key }) { keys.push(key); return { success: !key.startsWith("/api/round-table:") }; } } });
  addMember(env, "em:alice", { paid: true }); const a = await session(env, "em:alice", "tok-a");
  assert.equal((await req(env, "POST", LIST, { tok: a, body: { topic: "x" } })).status, 429);
  assert.equal((await req(env, "DELETE", LIST + "/rts_aaaaaaaaaaaaaaaaaaaaaaaa", { tok: a })).status, 429);
  assert.ok(keys.every((k) => k.startsWith("/api/round-table:")), "own bucket, not the shared /api/write one");
  const { env: e2, a: a2 } = await world();
  for (let i = 0; i < 20; i++) assert.equal((await req(e2, "POST", LIST, { tok: a2, body: { topic: "t" + i } })).status, 201);
  const lim = await req(e2, "POST", LIST, { tok: a2, body: { topic: "one too many" } });
  assert.equal(lim.status, 429); assert.equal(lim.headers.get("Retry-After"), "600");
  /* updates are not creations */
  const first = (await (await req(e2, "GET", LIST, { tok: a2 })).json()).scrolls[0];
  assert.equal((await req(e2, "POST", LIST, { tok: a2, body: { id: first.id, topic: first.topic, turns: [{ user: "q", sage: "a" }] } })).status, 200);
  /* keep cap: old rows pruned */
  const db = e2.DB.sql; const old = new Date(Date.now() - 86400e3 * 3);
  for (let i = 0; i < 60; i++) { const t = new Date(old.getTime() + i * 1000).toISOString(); db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, created_at, updated_at) VALUES (?, 'gh:bob', ?, ?, ?)").run("rts_old" + String(i).padStart(13, "0"), "o" + i, t, t); }
  const { b } = { b: "tok-b" };
  assert.equal((await req(e2, "POST", LIST, { tok: b, body: { topic: "fresh" } })).status, 201);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM round_table_scrolls WHERE member_id = 'gh:bob'").get().n, R.SCROLL_KEEP_MAX);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM round_table_scrolls WHERE member_id = 'gh:bob' AND topic = 'fresh'").get().n, 1);
});

test("a D1 read failure is a retryable 503, never an empty list", async () => {
  const { env, a } = await world();
  env.DB.sql.exec("DROP TABLE round_table_scrolls");
  const r = await req(env, "GET", LIST, { tok: a });
  assert.equal(r.status, 503); assert.equal((await r.json()).error, "scrolls_unavailable");
});
