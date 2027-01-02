// Agentic Calendar Feed (migration 0011 + calendar.js), driven through the real worker. Calendar tables run on real SQLite
// (node:sqlite, the real 0011 migration); everything else (members, sessions, billing) is the shared fake D1. No network.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { safeHttpsUrl, validatePostInput, REPLIES_PER_HOUR } from "../calendar.js";
import { envFor } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const SITE = "https://cloverkingdom.net";
const MIG0011 = readFileSync(new URL("../migrations/0011_calendar_posts.sql", import.meta.url), "utf8");
// 2027-01-02: the calendar code now reads the 0041 columns (quest placeholders, owner visibility), so the test schema applies 0041 too.
const MIG = MIG0011 + "\n" + readFileSync(new URL("../migrations/0012_calendar_activities.sql", import.meta.url), "utf8") + "\n" + readFileSync(new URL("../migrations/0041_member_agentic_calendar.sql", import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec(MIG);
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/calendar_/.test(sql)) return target.prepare(sql);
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
function newEnv(over = {}) {
  const env = envFor({ PAID_LOGIN_GATE: "on", ...over });
  env.DB = hybrid(env.DB);
  return env;
}
function addMember(env, id, { paid = false, name } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: name || "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: paid ? 1 : 0, seat_key_hash: paid ? "seathash_" + id : null, seat_key_source: paid ? "cs_test_" + id : null, seat_key_revoked_at: null }); // 2027-01-02: the strict calendar gate needs a seat key for paid Members (Knight: no missing-key fallback)
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const req = (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
const POST = { id: "post-2026-12-12-webverse-phase-1", kind: "announcement", post_date: "2026-12-12", post_time: "10:17 AM CT", title: "Webverse Phase 1 is Live",
  body: "Member login and the live Agentic Calendar Feed are open.", author_name: "Clover Kingdom", link_label: "Become a member", link_url: "https://cloverkingdom.net" };
async function ownerEnv() {
  const env = newEnv(); addMember(env, OWNER, { name: "Saint Chevalier" });
  const tok = await session(env, OWNER, "owner-tok");
  return { env, tok };
}

test("calendar: public GET is open to guests, empty at first, no vanity metrics", async () => {
  const env = newEnv();
  const r = await req(env, "GET", "/api/calendar/posts");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  // 2027-01-02: the response also names the view, the quest count and any billing banner (Member Agentic Calendar).
  assert.deepEqual(await r.json(), { ok: true, access: "guest", posts: [], total: 0, quests: 0, billing: null, viewer: { signedIn: false, member: false, owner: false, canSchedule: false } });
});

test("calendar: owner creates a post (201) and the public list shows it with nested replies, newest day first", async () => {
  const { env, tok } = await ownerEnv();
  const c = await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  assert.equal(c.status, 201);
  const cj = await c.json();
  assert.equal(cj.ok, true); assert.equal(cj.post.id, POST.id); assert.equal(cj.post.revision, 1); assert.deepEqual(cj.post.replies, []);
  assert.equal(cj.post.link_url, "https://cloverkingdom.net/");
  const c2 = await req(env, "POST", "/api/calendar/posts", { tok, body: { post_date: "2026-12-20", title: "Second", body: "Later post", kind: "event" } });
  assert.equal(c2.status, 201);
  const p2 = (await c2.json()).post;
  assert.match(p2.id, /^post_[0-9a-f]{20}$/); assert.equal(p2.author_name, "Wizard King"); assert.equal(p2.kind, "event"); assert.equal(p2.post_time, null);
  const j = await (await req(env, "GET", "/api/calendar/posts")).json();
  assert.equal(j.total, 2);
  assert.deepEqual(j.posts.map((p) => p.post_date), ["2026-12-20", "2026-12-12"]);
  for (const p of j.posts) {
    assert.ok(Array.isArray(p.replies));
    for (const bad of ["likes", "views", "view_count", "like_count", "score"]) assert.equal(p[bad], undefined);
  }
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: POST })).status, 409, "same id twice");
});

test("calendar: month and date filters; bad filters are 400", async () => {
  const { env, tok } = await ownerEnv();
  for (const d of ["2026-11-30", "2026-12-01", "2026-12-12", "2026-12-31", "2027-01-01"]) {
    assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { post_date: d, title: "T " + d, body: "B" } })).status, 201);
  }
  const m = await (await req(env, "GET", "/api/calendar/posts?month=2026-12")).json();
  assert.deepEqual(m.posts.map((p) => p.post_date), ["2026-12-31", "2026-12-12", "2026-12-01"]);
  const d = await (await req(env, "GET", "/api/calendar/posts?date=2026-12-12")).json();
  assert.deepEqual(d.posts.map((p) => p.title), ["T 2026-12-12"]);
  for (const q of ["?month=2026-13", "?month=26-12", "?date=2026-02-30", "?date=yesterday"]) assert.equal((await req(env, "GET", "/api/calendar/posts" + q)).status, 400, q);
});

test("calendar: owner edits forever (revision increments, updated_at moves), archive hides from the public list and can be undone", async () => {
  const { env, tok } = await ownerEnv();
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  const e1 = await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { title: "Webverse Phase 1 is Live (improved)" } });
  assert.equal(e1.status, 200);
  const p1 = (await e1.json()).post;
  assert.equal(p1.revision, 2); assert.equal(p1.title, "Webverse Phase 1 is Live (improved)"); assert.equal(p1.body, POST.body);
  const e2 = await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { body: "Better words.\n\nSecond paragraph.", link_url: null } });
  const p2 = (await e2.json()).post;
  assert.equal(p2.revision, 3); assert.equal(p2.body, "Better words.\n\nSecond paragraph."); assert.equal(p2.link_url, null);
  assert.ok(p2.updated_at >= p1.updated_at);
  assert.equal((await (await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { archived: 1 } })).json()).post.archived, 1);
  assert.equal((await (await req(env, "GET", "/api/calendar/posts")).json()).total, 0, "archived posts are not public");
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { archived: 0 } })).status, 200);
  assert.equal((await (await req(env, "GET", "/api/calendar/posts")).json()).total, 1);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/post-missing-x", { tok, body: { title: "x" } })).status, 404);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: {} })).status, 400);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { kind: "meme" } })).status, 400);
});

test("calendar: non-owners cannot post or edit (403), guests get 401, wrong origin 403", async () => {
  const { env, tok } = await ownerEnv();
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  addMember(env, "gh:7001", { paid: true }); addMember(env, "gh:7002");
  // Dec 13 (0012): a paid Member may schedule member-only activities, but never a public post and never edit someone else's;
  // an unpaid login gets 402 (Member prompt).
  const tp = await session(env, "gh:7001", "t-gh:7001"), tu = await session(env, "gh:7002", "t-gh:7002");
  const { id: _drop, ...noId } = POST;
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: tp, body: { ...noId, kind: "activity", visibility: "public" } })).status, 403);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok: tp, body: { title: "hijack" } })).status, 403);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: tu, body: { ...noId, kind: "activity" } })).status, 402);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok: tu, body: { title: "hijack" } })).status, 402);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { body: POST })).status, 401);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { body: { title: "x" } })).status, 401);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: POST, origin: "https://evil.example" })).status, 403);
  const j = await (await req(env, "GET", "/api/calendar/posts")).json();
  assert.equal(j.posts[0].title, POST.title); assert.equal(j.posts[0].revision, 1);
});

test("calendar: replies - paid Member 201, owner 201, guest 401, unpaid signed-in 402; member_key never public", async () => {
  const { env, tok } = await ownerEnv();
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  addMember(env, "gh:7101", { paid: true, name: "Lou" }); addMember(env, "gh:7102", { name: "Free" });
  const paid = await session(env, "gh:7101", "t-paid"), free = await session(env, "gh:7102", "t-free");
  const path = "/api/calendar/posts/" + POST.id + "/replies";
  const r1 = await req(env, "POST", path, { tok: paid, body: { body: "  I'm in! <b>hi</b>  " } });
  assert.equal(r1.status, 201);
  const rep1 = (await r1.json()).reply;
  assert.deepEqual([rep1.author_name, rep1.author_role, rep1.body], ["Lou", "member", "I'm in! <b>hi</b>"]);
  assert.equal(rep1.member_key, undefined);
  const r2 = await req(env, "POST", path, { tok, body: { body: "Welcome in." } });
  assert.equal(r2.status, 201);
  assert.deepEqual([(await r2.json()).reply.author_role], ["owner"]);
  assert.equal((await req(env, "POST", path, { body: { body: "guest" } })).status, 401);
  const r4 = await req(env, "POST", path, { tok: free, body: { body: "unpaid" } });
  assert.equal(r4.status, 402); assert.equal((await r4.json()).error, "membership_required");
  const j = await (await req(env, "GET", "/api/calendar/posts")).json();
  assert.deepEqual(j.posts[0].replies.map((r) => [r.author_name, r.author_role, r.body]), [["Lou", "member", "I'm in! <b>hi</b>"], ["Wizard King", "owner", "Welcome in."]]);
  assert.doesNotMatch(JSON.stringify(j), /gh:7101|284731104999768067|member_key/);
});

test("calendar: reply validation (empty, >1000 chars, archived or missing post) and 10/hour/member rate limit", async () => {
  const { env, tok } = await ownerEnv();
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  addMember(env, "gh:7201", { paid: true });
  const paid = await session(env, "gh:7201", "t-rl");
  const path = "/api/calendar/posts/" + POST.id + "/replies";
  assert.equal((await req(env, "POST", path, { tok: paid, body: { body: "   " } })).status, 400);
  assert.equal((await req(env, "POST", path, { tok: paid, body: {} })).status, 400);
  assert.equal((await req(env, "POST", path, { tok: paid, body: { body: "x".repeat(1001) } })).status, 400);
  assert.equal((await req(env, "POST", path, { tok: paid, body: { body: "x".repeat(1000) } })).status, 201);
  assert.equal((await req(env, "POST", "/api/calendar/posts/post-nope-1/replies", { tok: paid, body: { body: "hi" } })).status, 404);
  for (let i = 1; i < REPLIES_PER_HOUR; i++) assert.equal((await req(env, "POST", path, { tok: paid, body: { body: "r" + i } })).status, 201, "reply " + i);
  assert.equal((await req(env, "POST", path, { tok: paid, body: { body: "one too many" } })).status, 429);
  assert.equal((await req(env, "POST", path, { tok, body: { body: "owner is not rate limited" } })).status, 201);
  await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { archived: 1 } });
  assert.equal((await req(env, "POST", path, { tok, body: { body: "on archived" } })).status, 404);
});

test("calendar: unsafe links rejected (javascript:, data:, http:, credentials), bad dates and kinds rejected", async () => {
  for (const u of ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,hi", "http://cloverkingdom.net", "//cloverkingdom.net", "https://user:pw@cloverkingdom.net", "https://local host", "https://localhost", " javascript:alert(1)"]) {
    assert.equal(safeHttpsUrl(u), null, u);
  }
  assert.equal(safeHttpsUrl("https://cloverkingdom.net/base/?a=1"), "https://cloverkingdom.net/base/?a=1");
  const { env, tok } = await ownerEnv();
  const bad = [{ link_url: "javascript:alert(1)" }, { post_date: "2026-02-30" }, { post_date: "12/12/2026" }, { kind: "meme" }, { title: "   " }, { body: "" }, { id: "Bad ID!" }];
  for (const over of bad) {
    const r = await req(env, "POST", "/api/calendar/posts", { tok, body: { ...POST, ...over } });
    assert.equal(r.status, 400, JSON.stringify(over));
  }
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { link_url: "javascript:x" } })).status, 404, "missing post first");
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + POST.id, { tok, body: { link_url: "javascript:x" } })).status, 400);
  assert.equal(validatePostInput({ post_date: "2028-02-29", title: "Leap", body: "ok" }).ok, true);
  assert.equal((await (await req(env, "GET", "/api/calendar/posts")).json()).posts[0].link_url, "https://cloverkingdom.net/");
});

test("calendar: CORS preflight allows PATCH; long post bodies up to 8000 chars fit the larger write budget", async () => {
  const env = newEnv();
  const o = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/calendar/posts/x", { method: "OPTIONS", headers: { Origin: SITE } }), env);
  assert.equal(o.status, 204); assert.match(o.headers.get("Access-Control-Allow-Methods"), /PATCH/);
  const { env: e2, tok } = await ownerEnv();
  const r = await req(e2, "POST", "/api/calendar/posts", { tok, body: { post_date: "2026-12-13", title: "Long", body: "y".repeat(8000) } });
  assert.equal(r.status, 201);
  assert.equal((await req(e2, "POST", "/api/calendar/posts", { tok, body: { post_date: "2026-12-13", title: "Too long", body: "y".repeat(8001) } })).status, 400);
});

test("migration 0011 is additive only", () => {
  assert.doesNotMatch(MIG0011, /\bDROP\b|\bALTER\b|\bDELETE\b|\bUPDATE\b/i);
  assert.match(MIG0011, /CREATE TABLE IF NOT EXISTS calendar_posts/); assert.match(MIG0011, /CREATE TABLE IF NOT EXISTS calendar_replies/);
  assert.match(MIG0011, /ON calendar_posts\(post_date, archived\)/); assert.match(MIG0011, /ON calendar_replies\(post_id, created_at\)/);
});
