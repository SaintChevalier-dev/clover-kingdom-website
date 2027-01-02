// Agentic Calendar activities (migration 0012, t4290u): public vs member visibility, day/month filters, Member scheduling rules,
// Sign Up / Leave, names never emails, member ids never public. Calendar tables on real SQLite (0011 + 0012), the rest on the fake D1.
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


const ACT = { title: "Forge night", body: "Build together on Discord voice.", event_date: "2026-12-18", event_time: "7:00 PM CT" };
async function world() {
  const { env, tok } = await ownerEnv();
  addMember(env, "gh:8001", { paid: true, name: "Lou" }); addMember(env, "gh:8002", { name: "Free" }); addMember(env, "gh:8003", { paid: true, name: "mail@example.com" });
  const paid = await session(env, "gh:8001", "t-paid"), free = await session(env, "gh:8002", "t-free"), paid2 = await session(env, "gh:8003", "t-paid2");
  return { env, tok, paid, free, paid2 };
}

test("0012: migration keeps old rows public, backfills event_date and the Phase 1 milestone", () => {
  const db = new DatabaseSync(":memory:");
  db.exec(MIG0011);
  db.prepare("INSERT INTO calendar_posts (id, post_date, post_time, kind, title, body, created_at, updated_at) VALUES (?, ?, ?, 'announcement', 't', 'b', 'x', 'x')").run(POST.id, "2026-12-12", "10:17 AM CT");
  db.prepare("INSERT INTO calendar_posts (id, post_date, kind, title, body, created_at, updated_at) VALUES ('post-other', '2026-12-05', 'event', 't', 'b', 'x', 'x')").run();
  db.exec(readFileSync(new URL("../migrations/0012_calendar_activities.sql", import.meta.url), "utf8"));
  const a = db.prepare("SELECT * FROM calendar_posts WHERE id = ?").get(POST.id), b = db.prepare("SELECT * FROM calendar_posts WHERE id = 'post-other'").get();
  assert.equal(a.event_date, "2026-12-12"); assert.equal(a.kind, "milestone"); assert.equal(a.visibility, "public"); assert.equal(a.allow_signup, 1); assert.equal(a.event_time, "10:17 AM CT");
  assert.equal(b.event_date, "2026-12-05"); assert.equal(b.kind, "event"); assert.equal(b.visibility, "public");
  assert.ok(db.prepare("SELECT name FROM sqlite_master WHERE name = 'calendar_signups'").get());
  db.prepare("INSERT INTO calendar_signups (id, post_id, member_id, display_name, created_at) VALUES ('s1', ?, 'm1', 'Lou', 'x')").run(POST.id);
  assert.throws(() => db.prepare("INSERT INTO calendar_signups (id, post_id, member_id, display_name, created_at) VALUES ('s2', ?, 'm1', 'Lou', 'x')").run(POST.id), /UNIQUE/);
});

test("0012: guests see only public posts; paid Members and the owner see public + member; unpaid logins see public", async () => {
  const { env, tok, paid, free } = await world();
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, kind: "quest", visibility: "public", title: "Main quest" } })).status, 201);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, visibility: "member", title: "Inner circle" } })).status, 201);
  const g = await (await req(env, "GET", "/api/calendar/posts")).json();
  // 2027-01-02 (spec 17.2): a quest shows to Guests, unpaid logins and un-granted Members as a locked placeholder, never its real name.
  assert.deepEqual(g.posts.map((p) => p.title), ["Quest I"]); assert.equal(g.posts[0].locked, true); assert.equal(g.viewer.member, false);
  const f = await (await req(env, "GET", "/api/calendar/posts", { tok: free })).json();
  assert.deepEqual(f.posts.map((p) => p.title), ["Quest I"]); assert.equal(f.viewer.signedIn, true); assert.equal(f.viewer.canSchedule, false);
  const m = await (await req(env, "GET", "/api/calendar/posts", { tok: paid })).json();
  assert.deepEqual(m.posts.map((p) => p.title).sort(), ["Inner circle", "Quest I"]); assert.equal(m.viewer.canSchedule, true);
  const o = await (await req(env, "GET", "/api/calendar/posts", { tok })).json();
  assert.equal(o.posts.length, 2); assert.equal(o.viewer.owner, true);
  const q = o.posts.find((p) => p.title === "Main quest");
  assert.equal(q.kind, "quest"); assert.equal(q.visibility, "public"); assert.equal(q.event_date, "2026-12-18"); assert.equal(q.event_time, "7:00 PM CT"); assert.equal(q.allow_signup, 1);
  assert.equal(q.signed_up_by_me, false); assert.deepEqual(q.signups, []); assert.equal(q.signup_count, 0);
  assert.equal(g.posts[0].signed_up_by_me, undefined);
  for (const p of [...g.posts, ...m.posts]) assert.equal(p.author_key, undefined);
});

test("0012: ?date= and ?month= filter by the activity's day (event_date, falling back to post_date)", async () => {
  const { env, tok } = await world();
  await req(env, "POST", "/api/calendar/posts", { tok, body: POST });
  await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, post_date: "2026-12-13" } });
  await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, event_date: "2027-01-04", title: "January" } });
  const d12 = await (await req(env, "GET", "/api/calendar/posts?date=2026-12-12")).json();
  assert.deepEqual(d12.posts.map((p) => p.id), [POST.id]); assert.equal(d12.posts[0].event_date, "2026-12-12");
  const d18 = await (await req(env, "GET", "/api/calendar/posts?date=2026-12-18")).json();
  assert.deepEqual(d18.posts.map((p) => p.title), ["Forge night"]); assert.equal(d18.posts[0].post_date, "2026-12-13");
  const dec = await (await req(env, "GET", "/api/calendar/posts?month=2026-12")).json();
  assert.equal(dec.total, 2);
  const jan = await (await req(env, "GET", "/api/calendar/posts?month=2027-01")).json();
  assert.deepEqual(jan.posts.map((p) => p.title), ["January"]);
  assert.equal((await req(env, "GET", "/api/calendar/posts?date=2026-13-01")).status, 400);
  assert.equal((await req(env, "GET", "/api/calendar/posts?month=2026-1")).status, 400);
});

test("0012: paid Members schedule member-only activities (forced), 5 a day, edit and archive only their own", async () => {
  const { env, tok, paid, paid2 } = await world();
  const c = await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, author_name: "Wizard King" } });
  assert.equal(c.status, 201);
  const p = (await c.json()).post;
  assert.equal(p.visibility, "member"); assert.equal(p.kind, "activity"); assert.equal(p.author_name, "Lou"); assert.equal(p.mine, true); assert.equal(p.event_date, "2026-12-18");
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, visibility: "public" } })).status, 403);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, kind: "quest" } })).status, 403);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, id: "post-custom" } })).status, 400);
  // guests never see it
  assert.equal((await (await req(env, "GET", "/api/calendar/posts")).json()).total, 0);
  // own edit ok (revision +1); public flip refused; another Member refused; owner may edit anything
  const e = await req(env, "PATCH", "/api/calendar/posts/" + p.id, { tok: paid, body: { title: "Forge night v2", author_name: "Wizard King" } });
  assert.equal(e.status, 200); const ej = (await e.json()).post; assert.equal(ej.revision, 2); assert.equal(ej.author_name, "Lou");
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + p.id, { tok: paid, body: { visibility: "public" } })).status, 403);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + p.id, { tok: paid2, body: { title: "mine now" } })).status, 403);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + p.id, { tok, body: { visibility: "public" } })).status, 200);
  assert.equal((await (await req(env, "GET", "/api/calendar/posts")).json()).total, 1);
  assert.equal((await req(env, "PATCH", "/api/calendar/posts/" + p.id, { tok: paid, body: { archived: 1 } })).status, 200);
  assert.equal((await (await req(env, "GET", "/api/calendar/posts", { tok: paid })).json()).total, 0);
  // the rest of today's 5
  for (let i = 0; i < 4; i++) assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, title: "A" + i } })).status, 201);
  const lim = await req(env, "POST", "/api/calendar/posts", { tok: paid, body: { ...ACT, title: "sixth" } });
  assert.equal(lim.status, 429); assert.equal((await lim.json()).error, "schedule_rate_limited");
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, title: "owner unlimited" } })).status, 201);
});

test("0012: Sign Up / Leave: idempotent, note clamp, roster for Members, names only for guests, never ids or emails", async () => {
  const { env, tok, paid, free, paid2 } = await world();
  // 2027-01-02: sign-ups on a locked quest need the owner's grant (member-calendar tests cover that), so this RSVP test uses a milestone.
  const pub = (await (await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, kind: "milestone" } })).json()).post;
  const path = "/api/calendar/posts/" + pub.id + "/signup";
  const s1 = await req(env, "POST", path, { tok: paid, body: { note: "bringing the map" } });
  assert.equal(s1.status, 200);
  let j = (await s1.json()).post;
  assert.equal(j.signed_up_by_me, true); assert.equal(j.signup_count, 1); assert.equal(j.signups[0].display_name, "Lou"); assert.equal(j.signups[0].note, "bringing the map");
  j = (await (await req(env, "POST", path, { tok: paid, body: { note: "changed" } })).json()).post;
  assert.equal(j.signup_count, 1); assert.equal(j.signups[0].note, "changed");
  assert.equal((await req(env, "POST", path, { tok, body: {} })).status, 200);
  assert.equal((await req(env, "POST", path, { tok: paid2, body: {} })).status, 200);
  assert.equal((await req(env, "POST", path, { tok: free, body: {} })).status, 402);
  assert.equal((await req(env, "POST", path, { body: {} })).status, 401);
  assert.equal((await req(env, "POST", path, { tok: paid, body: { note: "x".repeat(161) } })).status, 400);
  assert.equal((await req(env, "POST", "/api/calendar/posts/post-nope/signup", { tok: paid, body: {} })).status, 404);
  const guest = (await (await req(env, "GET", "/api/calendar/posts")).json()).posts[0];
  assert.equal(guest.signup_count, 3);
  assert.deepEqual(guest.signups.map((s) => Object.keys(s)), [["display_name"], ["display_name"], ["display_name"]]);
  assert.ok(guest.signups.some((s) => s.display_name === "Member"));
  const raw = JSON.stringify(await (await req(env, "GET", "/api/calendar/posts", { tok: paid })).json());
  assert.doesNotMatch(raw, /gh:800|mail@example\.com|member_id|author_key|like|views?"/);
  // Leave
  const lv = await req(env, "DELETE", path, { tok: paid, body: {} });
  assert.equal(lv.status, 200);
  j = (await lv.json()).post; assert.equal(j.signed_up_by_me, false); assert.equal(j.signup_count, 2);
  assert.equal((await req(env, "DELETE", path, { tok: paid, body: {} })).status, 200);
  // closed sign-ups
  const closed = (await (await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, allow_signup: false, title: "No RSVP" } })).json()).post;
  assert.equal(closed.allow_signup, 0);
  assert.equal((await req(env, "POST", "/api/calendar/posts/" + closed.id + "/signup", { tok: paid, body: {} })).status, 409);
  // CORS preflight allows DELETE
  const pre = await worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "OPTIONS", headers: { Origin: SITE } }), env);
  assert.match(pre.headers.get("Access-Control-Allow-Methods"), /DELETE/);
});

test("0012: owner kinds and visibility validate; bad values refused", async () => {
  const { env, tok } = await world();
  for (const kind of ["activity", "quest", "milestone", "update"]) assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, kind } })).status, 201, kind);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, kind: "party" } })).status, 400);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, visibility: "secret" } })).status, 400);
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok, body: { ...ACT, event_date: "2026-02-30" } })).status, 400);
  const def = (await (await req(env, "POST", "/api/calendar/posts", { tok, body: { title: "t", body: "b", post_date: "2026-12-20" } })).json()).post;
  assert.equal(def.kind, "activity"); assert.equal(def.visibility, "public"); assert.equal(def.event_date, "2026-12-20");
});
