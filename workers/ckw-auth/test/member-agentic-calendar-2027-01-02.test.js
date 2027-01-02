// Member Agentic Calendar (2027-01-02, CK Agentic Calendar). Knight CONDITIONAL GREEN (2026-12-26) asks for logged tests of:
//   (a) Guests and logged-in unpaid users (staff / SI Admin without payment too) get the Guest view or 403 on every Member, shared,
//       spend, owner and overlay route.
//   (b) a session missing its seat key or capability fields fails closed.
//   (c) past_due beyond 7 days, canceled and unpaid drop to Guest-only at once (past_due within 7 days keeps Member with a banner).
//   (d) Guest payloads hold zero quest real names or secrets, zero email local parts, zero spend or card fields.
//   (e) no Admin or Owner bypass outside the standard MK#0 login; owner-visibility rows never reach paid Members.
// Calendar tables (0011 + 0012 + 0041) and the rank tables (0028) on real SQLite; everything else on the shared fake D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { libraryAccess, isOwnerKey } from "../index.js";
import { decideAccess, accessForKey, purgeLapsedMemberCalendars, spendOut, SPEND_FIELDS, PAST_DUE_GRACE_DAYS, LAPSED_RETENTION_DAYS } from "../member-calendar.js";
import { staffRankOf } from "../ranks.js";
import { envFor } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const SITE = "https://cloverkingdom.net";
const mig = (n) => readFileSync(new URL("../migrations/" + n, import.meta.url), "utf8");
const MIG = [mig("0011_calendar_posts.sql"), mig("0012_calendar_activities.sql"), mig("0041_member_agentic_calendar.sql"), mig("0028_kingdom_ranks.sql")].join("\n");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const DAY = 86400e3;

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec(MIG);
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/calendar_|kingdom_ranks|si_accounts/.test(sql)) return target.prepare(sql);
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
function addMember(env, id, { paid = false, name, status, seat = paid, isSi = 0, periodEnd } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: name || "Member " + id, blocked: 0, session_epoch: 0, is_si: isSi, paid: paid ? 1 : 0,
    seat_key_hash: seat ? "seathash_" + id : null, seat_key_source: seat ? "cs_test_" + id : null, seat_key_revoked_at: null });
  const st = status || (paid ? "active" : null);
  if (st) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: st, price_id: "price_test_33", current_period_end: periodEnd || null });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const call = (env, method, path, { tok, body, origin = SITE, headers = {} } = {}) => {
  const h = { Origin: origin, ...headers };
  if (tok) h.Cookie = "__Host-ckw_session=" + tok + (headers.Cookie ? "; " + headers.Cookie : "");
  if (body !== undefined) h["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};
const J = async (r) => r.json();
const deps = { libraryAccess, isOwnerKey };

const SECRET_TITLE = "Dragon Vault Heist";
const SECRET_BODY = "SECRET: the key is under the third stone";
async function world() {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB);
  addMember(env, OWNER, { name: "Saint Chevalier" });
  addMember(env, "gh:9001", { paid: true, name: "Lou" });
  addMember(env, "gh:9002", { paid: true, name: "Ava" });
  addMember(env, "gh:9003", { name: "Free" });                                   // logged in, unpaid
  addMember(env, "gh:9004", { name: "Staffer" });                                // unpaid, Admin rank
  addMember(env, "gh:9005", { name: "Scroll SI", isSi: 1 });                     // free SI Admin login, unpaid
  addMember(env, "gh:9006", { paid: true, name: "secret.person@example.com" });  // email-looking display name
  env.DB.sql.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES ('gh:9004', 'admin', 'x', ?)").run(OWNER);
  env.DB.sql.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES ('gh:9005', 'admin', 'x', ?)").run(OWNER);
  env.DB.sql.prepare("INSERT INTO si_accounts (slug, display_name, email, member_key, login_secret_hash, created_at, updated_at) VALUES ('scroll', 'Scroll', 'scroll@example.com', 'gh:9005', 'h', 'x', 'x')").run();
  const t = {
    owner: await session(env, OWNER, "t-owner"), a: await session(env, "gh:9001", "t-a"), b: await session(env, "gh:9002", "t-b"),
    free: await session(env, "gh:9003", "t-free"), staff: await session(env, "gh:9004", "t-staff"), si: await session(env, "gh:9005", "t-si"), mail: await session(env, "gh:9006", "t-mail"),
  };
  const post = async (body) => { const r = await call(env, "POST", "/api/calendar/posts", { tok: t.owner, body }); assert.equal(r.status, 201, JSON.stringify(await r.clone().json())); return (await J(r)).post; };
  const pub = await post({ id: "post-2027-01-02-public", kind: "milestone", event_date: "2027-01-02", title: "Public milestone", body: "Everyone sees this." });
  const mem = await post({ id: "post-2027-01-02-members", kind: "activity", visibility: "member", event_date: "2027-01-03", title: "Members forge night", body: "Members only." });
  const own = await post({ id: "post-2027-01-02-owner", kind: "milestone", visibility: "owner", event_date: "2027-01-17", title: "Owner-only tax deadline", body: "Owner only." });
  const quest = await post({ id: "post-2027-01-02-dragon-vault-heist", kind: "quest", visibility: "public", event_date: "2027-01-04", title: SECRET_TITLE, body: SECRET_BODY,
    quest_prereqs: "Reach Member rank 3", quest_resources: "The hall map", quest_tools: "A Grok Bot seat" });
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/updates", { tok: t.owner, body: { date: "2027-01-05", body: "Scouting has begun.", audience: "public" } })).status, 201);
  // RSVP and a reply from the email-named Member on the public post (names must come out as "Member")
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + pub.id + "/signup", { tok: t.mail, body: { note: "in" } })).status, 200);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + pub.id + "/replies", { tok: t.mail, body: { body: "Count me in" } })).status, 201);
  // spend and roadmap rows (owner)
  assert.equal((await call(env, "POST", "/api/calendar/spend", { tok: t.owner, body: { item: "Resin 3D printer", date: "2027-01-02", status: "bought", amount: 499.99, card_number: "4242424242424242", address: "1 Main St" } })).status, 201);
  assert.equal((await call(env, "POST", "/api/calendar/roadmap", { tok: t.owner, body: { item: "Cloudflare token TTL edit", lane: "Security", owner_seat: "Knight", date: "2027-01-22", needs_jacob: true, status: "planned", map_link: "https://cloverkingdom.net/valhalla" } })).status, 201);
  return { env, t, pub, mem, own, quest };
}
const handleOf = async (env, tok) => (await J(await call(env, "GET", "/api/calendar/me", { tok }))).handle;

const MEMBER_ROUTES = (w) => [
  ["GET", "/api/calendar/me"], ["POST", "/api/calendar/me/items", { date: "2027-01-09", title: "Leg day" }], ["PATCH", "/api/calendar/me/items/mci_0000000000", { title: "x" }],
  ["POST", "/api/calendar/shares", { viewer_handle: "m_0000000000000000" }], ["DELETE", "/api/calendar/shares/m_0000000000000000"], ["GET", "/api/calendar/shared/m_0000000000000000"],
  ["GET", "/api/calendar/spend"], ["POST", "/api/calendar/spend", { item: "x", date: "2027-01-02", status: "wanted" }],
  ["GET", "/api/calendar/roadmap"], ["POST", "/api/calendar/roadmap", { item: "x", date: "2027-01-02" }], ["PATCH", "/api/calendar/roadmap/rm_x00", { status: "done" }],
  ["POST", "/api/calendar/quests/" + w.quest.id + "/members", { member_handle: "m_0000000000000000", grant: true }],
  ["POST", "/api/calendar/quests/" + w.quest.id + "/updates", { date: "2027-01-06", body: "hi" }],
  ["POST", "/api/calendar/quests/" + w.quest.id + "/public-unlock", { knight_verified: true }],
];
const OWNER_ROUTES = (w) => MEMBER_ROUTES(w).filter(([m, p]) => p.includes("/roadmap") || (p === "/api/calendar/spend" && m === "POST") || p.endsWith("/members") || p.endsWith("/public-unlock"));

test("(a) Guests, unpaid, unpaid staff Admin and free SI Admin: identical Guest projection and 403 on every Member, shared, spend, owner and overlay route", async () => {
  const w = await world();
  const { env, t } = w;
  assert.equal(await staffRankOf(env, "gh:9004"), "admin"); assert.equal(await staffRankOf(env, "gh:9005"), "admin");
  const guest = await J(await call(env, "GET", "/api/calendar/posts"));
  assert.equal(guest.access, "guest"); assert.equal(guest.viewer.member, false); assert.equal(guest.viewer.owner, false);
  for (const [who, tok] of [["unpaid", t.free], ["staff admin (unpaid)", t.staff], ["SI admin (unpaid)", t.si]]) {
    const j = await J(await call(env, "GET", "/api/calendar/posts", { tok }));
    assert.equal(j.access, "guest", who); assert.equal(j.viewer.member, false, who); assert.equal(j.viewer.owner, false, who); assert.equal(j.viewer.canSchedule, false, who);
    assert.deepEqual(j.posts, guest.posts, who + ": posts identical to the Guest projection");
    assert.equal(j.quests, guest.quests, who);
  }
  let n = 0;
  for (const tok of [undefined, t.free, t.staff, t.si]) {
    for (const [m, p, body] of MEMBER_ROUTES(w)) {
      const r = await call(env, m, p, { tok, body });
      assert.equal(r.status, 403, (tok || "guest") + " " + m + " " + p);
      const j = await J(r); assert.equal(j.access, "guest"); n++;
    }
  }
  assert.equal(n, 4 * MEMBER_ROUTES(w).length);
  // the existing Member write routes also refuse them (402 membership_required; guests 401)
  assert.equal((await call(env, "POST", "/api/calendar/posts", { tok: t.staff, body: { title: "x", body: "y", event_date: "2027-01-09" } })).status, 402);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + w.pub.id + "/replies", { tok: t.si, body: { body: "hi" } })).status, 402);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + w.pub.id + "/signup", { tok: t.free, body: {} })).status, 402);
});

test("(b) missing seat key or capability fields fails closed (no legacy fallback, owner included)", async () => {
  // pure decision
  const row = { paid: 1, seat_key_hash: "h", seat_key_revoked_at: null, blocked: 0 };
  const acc = { libraryTier: "members", membershipPaid: true, owner: false };
  assert.equal(decideAccess({ loginRow: row, acc }).member, true);
  for (const f of ["paid", "seat_key_hash", "seat_key_revoked_at"]) { const r = { ...row }; delete r[f]; assert.equal(decideAccess({ loginRow: r, acc }).reason, "missing_capability_fields", f); }
  assert.equal(decideAccess({ loginRow: null, acc }).member, false);
  assert.equal(decideAccess({ loginRow: row, acc: null }).member, false);
  assert.equal(decideAccess({ loginRow: row, acc: {} }).member, false);
  assert.equal(decideAccess({ loginRow: { ...row, seat_key_hash: null }, acc }).reason, "missing_seat_key");
  assert.equal(decideAccess({ loginRow: { ...row, seat_key_hash: "" }, acc }).reason, "missing_seat_key");
  assert.equal(decideAccess({ owner: true, loginRow: { paid: 0, seat_key_hash: null }, acc: { libraryTier: "members", owner: true } }).member, false, "owner row missing a capability field");
  // through the worker
  const w = await world();
  const { env, t } = w;
  const m1 = env.DB.members.get("gh:9001"); delete m1.paid;
  let j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.equal(j.access, "guest"); assert.ok(!j.posts.some((p) => p.id === w.mem.id));
  assert.equal((await call(env, "GET", "/api/calendar/me", { tok: t.a })).status, 403);
  env.DB.members.get("gh:9002").seat_key_hash = null;   // paid in billing, but no seat key on the login row
  j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.b }));
  assert.equal(j.access, "guest"); assert.equal((await call(env, "GET", "/api/calendar/spend", { tok: t.b })).status, 403);
  assert.equal((await call(env, "POST", "/api/calendar/posts", { tok: t.b, body: { title: "x", body: "y", event_date: "2027-01-09" } })).status, 402);
  env.DB.seatColumnsMode = "missing";                  // migration 0010 columns missing: nobody is a Member, the owner included
  j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.owner }));
  assert.equal(j.access, "guest"); assert.ok(!j.posts.some((p) => p.id === w.own.id || p.id === w.mem.id));
  assert.equal((await call(env, "GET", "/api/calendar/roadmap", { tok: t.owner })).status, 403);
  env.DB.seatColumnsMode = "error";
  assert.equal((await J(await call(env, "GET", "/api/calendar/posts", { tok: t.mail }))).access, "guest");
  env.DB.seatColumnsMode = null;
  env.DB.failSessionLookup = true;                     // session lookup unreadable: Guest, never Member
  j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.owner }));
  assert.equal(j.access, "guest");
  assert.equal((await call(env, "GET", "/api/calendar/me", { tok: t.owner })).status, 403);
});

test("(c) past_due: 7-day grace with a billing banner, then Guest; canceled and unpaid are Guest at once", async () => {
  const w = await world();
  const { env, t } = w;
  const m = env.DB.members.get("gh:9001");
  m.paid = 0; env.DB.billing.get("gh:9001").status = "past_due"; env.DB.billing.get("gh:9001").current_period_end = "2027-02-01T00:00:00Z";
  let j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.equal(j.access, "member"); assert.equal(j.billing.status, "past_due"); assert.match(j.billing.banner, /billing/); assert.ok(j.posts.some((p) => p.id === w.mem.id));
  const since = Date.parse(env.DB.sql.prepare("SELECT past_due_since FROM calendar_billing_grace WHERE member_key = 'gh:9001'").get().past_due_since);
  assert.equal(Date.parse(j.billing.grace_ends) - since, PAST_DUE_GRACE_DAYS * DAY);
  assert.equal((await accessForKey(env, "gh:9001", deps, since + 7 * DAY - 1000)).member, true, "day 7: still Member");
  const d8 = await accessForKey(env, "gh:9001", deps, since + 7 * DAY + 1000);
  assert.equal(d8.member, false); assert.equal(d8.reason, "past_due_grace_over");
  env.DB.sql.prepare("UPDATE calendar_billing_grace SET past_due_since = ? WHERE member_key = 'gh:9001'").run(new Date(Date.now() - 8 * DAY).toISOString());
  j = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.equal(j.access, "guest"); assert.equal(j.billing, null); assert.ok(!j.posts.some((p) => p.id === w.mem.id));
  assert.equal((await call(env, "GET", "/api/calendar/me", { tok: t.a })).status, 403);
  // a new billing period that goes past_due starts its own 7 days
  env.DB.billing.get("gh:9001").current_period_end = "2027-03-01T00:00:00Z";
  assert.equal((await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }))).access, "member");
  for (const st of ["canceled", "unpaid"]) {
    env.DB.billing.get("gh:9002").status = st; env.DB.members.get("gh:9002").paid = 0;
    const g = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.b }));
    assert.equal(g.access, "guest", st); assert.ok(!g.posts.some((p) => p.id === w.mem.id), st);
    assert.equal((await call(env, "GET", "/api/calendar/spend", { tok: t.b })).status, 403, st);
    assert.equal((await accessForKey(env, "gh:9002", deps)).reason, "lapsed", st);
  }
  // a past_due row with no seat key never gets grace
  assert.equal(decideAccess({ loginRow: { paid: 0, seat_key_hash: null, seat_key_revoked_at: null }, acc: { libraryTier: "public" }, billingRow: { status: "past_due" }, pastDueSinceMs: Date.now() }).member, false);
  assert.equal(decideAccess({ loginRow: { paid: 0, seat_key_hash: "h", seat_key_revoked_at: null }, acc: { libraryTier: "public" }, billingRow: { status: "past_due" }, pastDueSinceMs: null }).member, false);
});

test("(d) Guest payloads: zero quest real names or secrets, zero email local parts, zero spend or card fields", async () => {
  const w = await world();
  const { env, t } = w;
  for (const tok of [undefined, t.free, t.staff, t.si]) {
    const raw = await (await call(env, "GET", "/api/calendar/posts", { tok })).text();
    const j = JSON.parse(raw);
    for (const secret of [SECRET_TITLE, "Dragon", "Vault", "Heist", "dragon-vault", SECRET_BODY, "third stone", "SECRET",
      btoa(SECRET_TITLE), btoa(SECRET_BODY), Buffer.from(SECRET_TITLE).toString("hex"), encodeURIComponent(SECRET_TITLE), w.quest.id])
      assert.ok(!raw.includes(secret), "leaked: " + secret);
    assert.ok(!raw.includes("secret.person") && !raw.includes("example.com") && !/@/.test(raw), "email local part");
    for (const f of ["Resin", "printer", "499", "amount", "running_total", "card", "4242", "address", "Main St", "receipt", "account"]) assert.ok(!raw.toLowerCase().includes(f.toLowerCase()), "spend field: " + f);
    for (const f of ["Owner-only", "owner_seat", "needs_jacob", "Cloudflare token", "map_link", "member_id", "author_key", "gh:90"]) assert.ok(!raw.includes(f), "owner field: " + f);
    const q = j.posts.find((p) => p.kind === "quest");
    assert.deepEqual(Object.keys(q).sort(), ["allow_signup", "became_real", "event_date", "event_time", "id", "kind", "locked", "post_date", "prerequisites", "replies", "resources", "signup_count", "signups", "title", "tools", "updates", "visibility"]);
    assert.equal(q.title, "Quest I"); assert.equal(q.locked, true); assert.match(q.id, /^quest-[a-f0-9]{16}$/);
    assert.equal(q.prerequisites, "Reach Member rank 3"); assert.equal(q.resources, "The hall map"); assert.equal(q.tools, "A Grok Bot seat");
    assert.deepEqual(q.updates, [{ date: "2027-01-05", body: "Scouting has begun." }]);
    assert.equal(q.became_real, "2027-01-04"); assert.equal(j.quests, 1);
    const p = j.posts.find((x) => x.id === w.pub.id);
    assert.deepEqual(p.signups, [{ display_name: "Member" }]); assert.equal(p.replies[0].author_name, "Member");
  }
  // spend serializer: only the allowlist, running total, personal data refused at the boundary
  const s = await J(await call(env, "GET", "/api/calendar/spend", { tok: t.a }));
  assert.deepEqual(Object.keys(s.rows[0]).sort(), [...SPEND_FIELDS].sort());
  assert.equal(s.rows[0].amount, 499.99); assert.equal(s.total, 499.99);
  assert.ok(!JSON.stringify(s).includes("4242") && !JSON.stringify(s).includes("Main St"));
  for (const item of ["Card 4242 4242 4242 4242", "receipt 123456789012", "pay to lou@example.com"])
    assert.equal((await J(await call(env, "POST", "/api/calendar/spend", { tok: t.owner, body: { item, date: "2027-01-02", status: "wanted" } }))).error, "personal_data_refused", item);
  assert.deepEqual(spendOut([{ id: "a", item: "A", entry_date: "2027-01-01", status: "bought", amount_cents: 1000, card: "4242" }, { id: "b", item: "B", entry_date: "2027-01-02", status: "wanted", amount_cents: 500 }, { id: "c", item: "C", entry_date: "2027-01-03", status: "bought", amount_cents: 250, address: "x" }]),
    [{ id: "a", item: "A", date: "2027-01-01", status: "bought", amount: 10, running_total: 10 }, { id: "b", item: "B", date: "2027-01-02", status: "wanted", amount: 5, running_total: 10 }, { id: "c", item: "C", date: "2027-01-03", status: "bought", amount: 2.5, running_total: 12.5 }]);
  assert.equal((await call(env, "POST", "/api/calendar/spend", { tok: t.a, body: { item: "x", date: "2027-01-02", status: "wanted" } })).status, 403, "Members read, only the owner writes");
});

test("(e) no Admin or Owner bypass outside the MK#0 login; owner rows and the roadmap overlay never reach paid Members", async () => {
  const w = await world();
  const { env, t } = w;
  const mj = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.equal(mj.access, "member"); assert.equal(mj.viewer.owner, false);
  assert.ok(mj.posts.some((p) => p.id === w.mem.id)); assert.ok(!mj.posts.some((p) => p.visibility === "owner" || p.id === w.own.id));
  assert.ok(!JSON.stringify(mj).includes("Owner-only tax"));
  const oj = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.owner }));
  assert.equal(oj.access, "owner"); assert.ok(oj.posts.some((p) => p.id === w.own.id && p.visibility === "owner"));
  assert.ok(oj.posts.some((p) => p.title === SECRET_TITLE), "the owner sees the real quest");
  assert.equal((await J(await call(env, "GET", "/api/calendar/posts", { tok: t.owner, headers: {} }))).posts.length, oj.posts.length);
  // owner routes: every paid Member is refused
  for (const [m, p, body] of OWNER_ROUTES(w)) assert.equal((await call(env, m, p, { tok: t.a, body })).status, 403, "member " + m + " " + p);
  // side doors that must do nothing: headers, query flags, bearer tokens, fake cookies, the owner key without its session, staff and SI ranks
  const doors = [
    { headers: { "X-Owner": "1", "X-Admin": "1", "X-Ckw-Role": "owner" } }, { headers: { Authorization: "Bearer " + OWNER } },
    { headers: { Cookie: "ckw_owner=1; role=owner" } }, { headers: { "X-Seat-Key": "seathash_" + OWNER } },
  ];
  for (const d of doors) {
    for (const tok of [undefined, t.a, t.staff]) {
      const j = await J(await call(env, "GET", "/api/calendar/posts?owner=1&as=owner&admin=1", { tok, ...d }));
      assert.ok(!j.posts.some((p) => p.visibility === "owner"), JSON.stringify(d)); assert.equal(j.viewer.owner, false);
      assert.equal((await call(env, "GET", "/api/calendar/roadmap", { tok, ...d })).status, 403);
    }
  }
  assert.equal((await call(env, "GET", "/api/calendar/posts?owner=1&as=owner", {})).status, 200);
  assert.ok(!(await J(await call(env, "GET", "/api/calendar/posts?owner=1&as=owner", {}))).posts.some((p) => p.visibility !== "public"));
  // members cannot create or move posts into owner visibility, or read / act on owner rows
  assert.equal((await call(env, "POST", "/api/calendar/posts", { tok: t.a, body: { title: "x", body: "y", event_date: "2027-01-09", visibility: "owner" } })).status, 403);
  const mine = (await J(await call(env, "POST", "/api/calendar/posts", { tok: t.a, body: { title: "Mine", body: "y", event_date: "2027-01-09" } }))).post;
  assert.equal((await call(env, "PATCH", "/api/calendar/posts/" + mine.id, { tok: t.a, body: { visibility: "owner" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + w.own.id + "/replies", { tok: t.a, body: { body: "hi" } })).status, 404);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + w.own.id + "/signup", { tok: t.a, body: {} })).status, 404);
  // roadmap overlay is the owner's alone; undated items are refused
  const rm = await J(await call(env, "GET", "/api/calendar/roadmap", { tok: t.owner }));
  assert.deepEqual(rm.items.map((i) => [i.item, i.date, i.needs_jacob, i.owner_seat]), [["Cloudflare token TTL edit", "2027-01-22", 1, "Knight"]]);
  assert.equal((await J(await call(env, "POST", "/api/calendar/roadmap", { tok: t.owner, body: { item: "Undated idea" } }))).error, "date_required");
  assert.equal((await J(await call(env, "POST", "/api/calendar/roadmap", { tok: t.owner, body: { item: "Bad link", date: "2027-01-23", map_link: "javascript:alert(1)" } }))).error, "bad_map_link");
});

test("quests: the owner grants and revokes (Jacob's yes), granted Members see the real name and post quest-only updates, manual public unlock needs Knight", async () => {
  const w = await world();
  const { env, t, quest } = w;
  const ha = await handleOf(env, t.a), hb = await handleOf(env, t.b);
  assert.match(ha, /^m_[a-f0-9]{16}$/); assert.notEqual(ha, hb);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + quest.id + "/signup", { tok: t.a, body: {} })).status, 404, "not granted yet");
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/updates", { tok: t.a, body: { date: "2027-01-06", body: "x" } })).status, 404);
  env.DB.sql.prepare("INSERT INTO calendar_member_handles (member_id, handle, created_at) VALUES ('gh:9003', 'm_00000000000000ff', 'x')").run();
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/members", { tok: t.owner, body: { member_handle: "m_00000000000000ff", grant: true } })).status, 409, "unpaid cannot be granted");
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/members", { tok: t.owner, body: { member_handle: ha, grant: true } })).status, 200);
  let a = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  const qa = a.posts.find((p) => p.id === quest.id);
  assert.equal(qa.title, SECRET_TITLE); assert.equal(qa.body, SECRET_BODY); assert.equal(qa.quest.prerequisites, "Reach Member rank 3");
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/updates", { tok: t.a, body: { date: "2027-01-06", body: "Rope bought for my part." } })).status, 201);
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/updates", { tok: t.a, body: { date: "2027-01-06", body: "x", audience: "public" } })).status, 403);
  assert.equal((await call(env, "POST", "/api/calendar/posts/" + quest.id + "/signup", { tok: t.a, body: {} })).status, 200);
  a = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.deepEqual(a.posts.find((p) => p.id === quest.id).quest_updates.map((u) => [u.audience, u.body]), [["public", "Scouting has begun."], ["quest", "Rope bought for my part."]]);
  for (const tok of [undefined, t.free, t.b]) {
    const raw = await (await call(env, "GET", "/api/calendar/posts", { tok })).text();
    assert.ok(!raw.includes("Rope bought") && !raw.includes(SECRET_TITLE), "quest-only update and name stay with the quest");
  }
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/members", { tok: t.owner, body: { member_handle: ha, grant: false } })).status, 200);
  a = await J(await call(env, "GET", "/api/calendar/posts", { tok: t.a }));
  assert.ok(!JSON.stringify(a).includes(SECRET_TITLE), "revoked: back to the placeholder");
  assert.equal((await J(await call(env, "POST", "/api/calendar/quests/" + quest.id + "/public-unlock", { tok: t.owner, body: {} }))).error, "knight_verification_required");
  assert.ok(!(await (await call(env, "GET", "/api/calendar/posts")).text()).includes(SECRET_TITLE));
  assert.equal((await call(env, "POST", "/api/calendar/quests/" + quest.id + "/public-unlock", { tok: t.owner, body: { knight_verified: true, note: "Knight verified leak 2027-01-02" } })).status, 200);
  assert.ok((await J(await call(env, "GET", "/api/calendar/posts"))).posts.some((p) => p.title === SECRET_TITLE), "unlocked for Guests only by the manual owner flag");
  // owner-set labels are numbers only, so a label can never carry a name
  assert.equal((await J(await call(env, "POST", "/api/calendar/posts", { tok: t.owner, body: { kind: "quest", title: "T", body: "B", event_date: "2027-01-09", quest_label: "Quest of the Dragon" } }))).error, "bad_quest_label");
  assert.equal((await call(env, "POST", "/api/calendar/posts", { tok: t.owner, body: { kind: "quest", title: "T", body: "B", event_date: "2027-01-09", quest_label: "Quest III" } })).status, 201);
});

test("sharing: opt-in, opaque handles, both sides paid on every read, revocable; lapsed rows frozen then purged after 90 days (daily cron)", async () => {
  const w = await world();
  const { env, t } = w;
  const ha = await handleOf(env, t.a), hb = await handleOf(env, t.b);
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: t.a, body: { date: "2027-01-09", time: "6 AM", title: "Leg day", body: "Squats" } })).status, 201);
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.b })).status, 404, "not shared yet");
  env.DB.sql.prepare("INSERT INTO calendar_member_handles (member_id, handle, created_at) VALUES ('gh:9003', 'm_00000000000000ff', 'x')").run();
  assert.equal((await call(env, "POST", "/api/calendar/shares", { tok: t.a, body: { viewer_handle: "m_00000000000000ff" } })).status, 404, "never to an unpaid login");
  assert.equal((await call(env, "POST", "/api/calendar/shares", { tok: t.a, body: { viewer_handle: hb } })).status, 201);
  const s = await J(await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.b }));
  assert.deepEqual(s.items.map((i) => i.title), ["Leg day"]);
  const me = await J(await call(env, "GET", "/api/calendar/me", { tok: t.b }));
  assert.deepEqual(me.shares_in.map((x) => x.handle), [ha]);
  const rawAll = JSON.stringify([s, me, await J(await call(env, "GET", "/api/calendar/me", { tok: t.a }))]);
  assert.ok(!/gh:90|discord|@|member_id/.test(rawAll), "handles only, never login ids or emails");
  assert.deepEqual(env.DB.sql.prepare("SELECT sharer_id, viewer_id FROM calendar_shares").all().map((r) => [r.sharer_id, r.viewer_id]), [["gh:9001", "gh:9002"]], "records keyed by opaque member ids");
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.free })).status, 403);
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.mail })).status, 404, "another Member without a share sees nothing");
  // the viewer lapses: refused; the sharer lapses: hidden from everyone
  env.DB.billing.get("gh:9002").status = "canceled"; env.DB.members.get("gh:9002").paid = 0;
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.b })).status, 403);
  env.DB.billing.get("gh:9002").status = "active"; env.DB.members.get("gh:9002").paid = 1;
  env.DB.billing.get("gh:9001").status = "canceled"; env.DB.members.get("gh:9001").paid = 0;
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + ha, { tok: t.b })).status, 404);
  // freeze now, purge after 90 days
  const now = new Date().toISOString();
  let p = await purgeLapsedMemberCalendars(env, deps, now);
  assert.deepEqual([p.frozen, p.purged], [1, 0]);
  assert.ok(env.DB.sql.prepare("SELECT frozen_at FROM member_calendar_items WHERE member_id = 'gh:9001'").get().frozen_at);
  p = await purgeLapsedMemberCalendars(env, deps, new Date(Date.parse(now) + (LAPSED_RETENTION_DAYS - 1) * DAY).toISOString());
  assert.equal(p.purged, 0, "day 89: kept");
  p = await purgeLapsedMemberCalendars(env, deps, new Date(Date.parse(now) + (LAPSED_RETENTION_DAYS + 1) * DAY).toISOString());
  assert.equal(p.purged, 1);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM member_calendar_items WHERE member_id = 'gh:9001'").get().n, 0);
  assert.equal(env.DB.sql.prepare("SELECT COUNT(*) AS n FROM calendar_shares WHERE sharer_id = 'gh:9001'").get().n, 0);
  // share revoke
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: t.b, body: { date: "2027-01-10", title: "Run" } })).status, 201);
  assert.equal((await call(env, "POST", "/api/calendar/shares", { tok: t.b, body: { viewer_handle: await handleOf(env, t.mail) } })).status, 201);
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + hb, { tok: t.mail })).status, 200);
  assert.equal((await call(env, "DELETE", "/api/calendar/shares/" + await handleOf(env, t.mail), { tok: t.b })).status, 200);
  assert.equal((await call(env, "GET", "/api/calendar/shared/" + hb, { tok: t.mail })).status, 404);
  // a member who pays again before the purge is restored
  addMember(env, "gh:9007", { paid: true, name: "Kai" }); const tk = await session(env, "gh:9007", "t-kai");
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: tk, body: { date: "2027-01-11", title: "Swim" } })).status, 201);
  env.DB.billing.get("gh:9007").status = "canceled"; env.DB.members.get("gh:9007").paid = 0;
  await purgeLapsedMemberCalendars(env, deps, now);
  env.DB.billing.get("gh:9007").status = "active"; env.DB.members.get("gh:9007").paid = 1;
  p = await purgeLapsedMemberCalendars(env, deps, now);
  assert.equal(p.restored, 1);
  assert.equal(env.DB.sql.prepare("SELECT frozen_at FROM member_calendar_items WHERE member_id = 'gh:9007'").get().frozen_at, null);
  // Knight AMBER 2027-01-02: the purge now runs from the daily cron (scheduled handler + [triggers] in wrangler.toml)
  assert.equal(typeof worker.scheduled, "function");
  assert.match(readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8"), /\[triggers\]\s*crons = \[/);
});

test("headers: every calendar API response is no-store, CORS https://cloverkingdom.net only, nosniff, CSP default-src 'none'; writes need the site Origin", async () => {
  const w = await world();
  const { env, t } = w;
  const env2 = { ...env, SITE_ORIGIN: "https://evil.example" };
  for (const [e, m, p, tok] of [[env, "GET", "/api/calendar/posts"], [env, "GET", "/api/calendar/posts", t.a], [env, "GET", "/api/calendar/me", t.a], [env, "GET", "/api/calendar/me"],
    [env, "GET", "/api/calendar/roadmap", t.owner], [env, "GET", "/api/calendar/spend", t.free], [env2, "GET", "/api/calendar/posts"]]) {
    const r = await call(e, m, p, { tok });
    assert.equal(r.headers.get("Cache-Control"), "no-store", p);
    assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE, p);
    assert.equal(r.headers.get("X-Content-Type-Options"), "nosniff", p);
    assert.match(r.headers.get("Content-Security-Policy"), /^default-src 'none'/, p);
  }
  assert.equal((await call(env, "POST", "/api/calendar/me/items", { tok: t.a, origin: "https://evil.example", body: { date: "2027-01-09", title: "x" } })).status, 403);
  // no private calendar data in browser storage on the client
  const feed = readFileSync(new URL("../../../base/sage-calendar-feed.js", import.meta.url), "utf8");
  assert.doesNotMatch(feed, /localStorage|sessionStorage|indexedDB/);
  assert.doesNotMatch(feed, /me\.mode === "member"|me\.webverse|me\.membershipPaid \|\|/);
});
