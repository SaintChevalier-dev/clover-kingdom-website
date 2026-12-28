// Kingdom penalty ladder (2026-12-13, Saint Chevalier 4:29 PM CT): Level 1 "Guest lock" and Level 2 "Block from the Kingdom".
// Real SQLite behind a D1-shaped adapter, the real Worker through worker.fetch. No network, no Cloudflare, no Stripe calls, no real IP.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker, { libraryAccess, sessionMember } from "../index.js";
import * as P from "../penalties.js";
import * as S from "../seat-key.js";
import { createCheckout } from "../billing.js";
import { OWNER_DISCORD_ID, OWNER_EMAIL_ID } from "../owner-keys.js";
import * as E from "../edge-list.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const TEST_IP = "203.0.113.77"; // documentation range: never a real person
const OWNER_IP = "198.51.100.10";

function d1(db) {
  return { prepare(sql) {
    let binds = [];
    const st = {
      bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
      async first() { return db.prepare(sql).get(...binds) || null; },
      async all() { return { results: db.prepare(sql).all(...binds) }; },
      async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    };
    return st;
  } };
}
function makeEnv() {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0013_seat_key_rotation_trigger.sql", "0014_webverse_bug_reports.sql", "0018_kingdom_penalties.sql"]) db.exec(mig(f));
  const env = { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, BUG_IP_SALT: "test-salt-not-real", SEAT_KEY_SECRET: "test-seat-key-secret-0123456789abcdef-not-real",
    PAID_LOGIN_GATE: "on", AUTH_LIMITER: { async limit() { return { success: true }; } } };
  P.resetPenaltyCache();
  return { db, env };
}
const T0 = new Date().toISOString();
function addMember(db, key, name = "Someone", blocked = 0) {
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)").run(key, name, blocked, T0, T0, T0);
}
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
const call = (env, method, path, { tok, body, ip = OWNER_IP, headers = {} } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: SITE, "CF-Connecting-IP": ip, ...(body ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined }), env);
async function ownerTok(db) { addMember(db, OWNER_DISCORD_ID, "Wizard King"); return addSession(db, OWNER_DISCORD_ID); }
const apply = (env, tok, body, ip) => call(env, "POST", "/api/owner/penalties/apply", { tok, body, ip });
const lift = (env, tok, body) => call(env, "POST", "/api/owner/penalties/lift", { tok, body });

test("migration 0018: idempotent, penalties are never deleted (only lifted)", () => {
  const { db } = makeEnv();
  db.exec(mig("0018_kingdom_penalties.sql"));
  db.prepare("INSERT INTO kingdom_penalties (level, member_key, reason, created_at, created_by) VALUES (1, 'em:x', 'r', ?, 'o')").run(T0);
  assert.throws(() => db.prepare("DELETE FROM kingdom_penalties").run(), /never deleted/);
  assert.throws(() => db.prepare("INSERT INTO kingdom_penalties (level, reason, created_at, created_by) VALUES (3, 'r', ?, 'o')").run(T0), /CHECK/);
});

test("owner-only: signed out 401, a Member 403, wrong origin 403; a reason is required; bad level refused", async () => {
  const { db, env } = makeEnv();
  makePaid(db, "gh:1"); const tokM = await addSession(db, "gh:1");
  assert.equal((await call(env, "GET", "/api/owner/penalties")).status, 401);
  assert.equal((await call(env, "GET", "/api/owner/penalties", { tok: tokM })).status, 403);
  assert.equal((await call(env, "GET", "/api/owner/members?q=ab", { tok: tokM })).status, 403);
  assert.equal((await apply(env, tokM, { level: 1, memberKey: "gh:1", reason: "nope" })).status, 403);
  assert.equal((await lift(env, tokM, { id: 1 })).status, 403);
  const o = await ownerTok(db);
  assert.equal((await apply(env, o, { level: 1, memberKey: "gh:1", reason: "" })).status, 400);
  assert.equal((await apply(env, o, { level: 1, memberKey: "gh:1", reason: "ab" })).status, 400);
  assert.equal((await apply(env, o, { level: 3, memberKey: "gh:1", reason: "abc" })).status, 400);
  const bad = await worker.fetch(new Request(AUTH + "/api/owner/penalties/apply", { method: "POST", headers: { Origin: "https://evil.example", "Content-Type": "application/json", Cookie: "__Host-ckw_session=" + o }, body: JSON.stringify({ level: 1, memberKey: "gh:1", reason: "abc" }) }), env);
  assert.equal(bad.status, 403);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM kingdom_penalties").get().n, 0);
});

test("Level 1 Guest lock: a paid Member drops to Guest tier, can still sign in and visit, cannot check out, no seat; lift gives it all back", async () => {
  const { db, env } = makeEnv();
  makePaid(db, "gh:55"); const tok = await addSession(db, "gh:55"); const o = await ownerTok(db);
  assert.equal((await libraryAccess(env, "gh:55", false)).libraryTier, "members");
  const r = await apply(env, o, { level: 1, memberKey: "gh:55", reason: "Harassed another member" });
  assert.equal(r.status, 200); const j = await r.json(); assert.equal(j.ok, true); assert.equal(j.level, 1); assert.equal(j.subscriptionStatus, "active");
  const acc = await libraryAccess(env, "gh:55", false);
  assert.equal(acc.libraryTier, "public"); assert.equal(acc.guestLocked, true); assert.equal(acc.membershipPaid, false);
  assert.ok(await sessionMember(env, new Request(AUTH + "/api/me", { headers: { Cookie: "__Host-ckw_session=" + tok } })), "still signed in as a Guest");
  const me = await (await call(env, "GET", "/api/me", { tok })).json();
  assert.equal(me.signedIn, true); assert.equal(me.libraryTier, "public"); assert.equal(me.guestLocked, true); assert.equal(me.mode, "public"); assert.equal(me.webverse === true, false);
  assert.equal((await call(env, "GET", "/api/essence", { tok })).status, 402, "member rooms off");
  assert.equal((await call(env, "GET", "/api/seat-key", { tok })).status, 403, "seat off");
  assert.equal((await S.resolveOperator(env, { discord_id: "gh:55" }, undefined)).operator, "none");
  assert.equal(S.capabilitiesFor({ paid: 1, seat_key_hash: "h" }, { signedIn: true, guestLocked: true }).memberRooms, false);
  // checkout is refused before any Stripe call is made
  const stripeEnv = { ...env, STRIPE_SECRET_KEY_LIVE: "sk_live_not_real", STRIPE_LIVE_CHARGES: "1", STRIPE_PRICE_ID: "price_not_real" };
  const never = async () => { throw new Error("Stripe must not be called"); };
  P.resetPenaltyCache();
  db.prepare("UPDATE member_billing SET status = 'canceled' WHERE member_key = 'gh:55'").run();
  const co = await createCheckout(stripeEnv, { discord_id: "gh:55" }, {}, never);
  assert.deepEqual([co.error, co.status], ["guest_locked", 403]);
  // lift
  const l = await lift(env, o, { id: j.id, reason: "Talked it over" });
  assert.equal(l.status, 200);
  db.prepare("UPDATE member_billing SET status = 'active' WHERE member_key = 'gh:55'").run();
  assert.equal((await libraryAccess(env, "gh:55", false)).libraryTier, "members");
  assert.equal((await call(env, "POST", "/api/owner/penalties/lift", { tok: o, body: { id: j.id } })).status, 409, "already lifted");
});

test("Level 1 by email: the lock follows the email itself, so a fresh signup with the same address stays locked", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const r = await apply(env, o, { level: 1, email: "  Someone@Example.COM ", reason: "Spam in the Calendar" });
  assert.equal(r.status, 200); const j = await r.json();
  const key = "em:" + (await sha256("someone@example.com"));
  assert.equal(j.memberKey, key);
  assert.equal((await P.guestLockStatus(env, key)).locked, true, "no account existed yet; the key is the email hash");
  addMember(db, key); makePaid(db, key); // they sign up fresh and even pay
  assert.equal((await libraryAccess(env, key, false)).libraryTier, "public");
  assert.equal((await apply(env, o, { level: 1, email: "someone@example.com", reason: "again" })).status, 409, "already applied");
  assert.equal((await apply(env, o, { level: 1, email: "not-an-email", reason: "abc" })).status, 400);
});

test("Level 1 follows linked keys; owner keys can never be penalised, nor anything linked to them", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  addMember(db, "gh:9"); addMember(db, "dc:alias");
  db.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES ('dc:alias', 'gh:9')").run();
  assert.equal((await apply(env, o, { level: 1, memberKey: "gh:9", reason: "linked test" })).status, 200);
  assert.equal((await P.guestLockStatus(env, "dc:alias")).locked, true);
  for (const k of [OWNER_DISCORD_ID, OWNER_EMAIL_ID, "gh:223178989"]) {
    const r = await apply(env, o, { level: 2, memberKey: k, reason: "should refuse" });
    assert.equal(r.status, 409); assert.equal((await r.json()).error, "owner_key_cannot_be_banned");
  }
  addMember(db, "gh:linkedtoowner"); db.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES ('gh:linkedtoowner', ?)").run(OWNER_DISCORD_ID);
  assert.equal((await apply(env, o, { level: 1, memberKey: "gh:linkedtoowner", reason: "should refuse" })).status, 409);
  db.prepare("INSERT INTO kingdom_penalties (level, member_key, reason, created_at, created_by) VALUES (2, ?, 'forced row', ?, 'x')").run(OWNER_DISCORD_ID, T0);
  assert.equal((await P.guestLockStatus(env, OWNER_DISCORD_ID)).locked, false, "even a stray row never touches an owner key");
  assert.equal((await libraryAccess(env, OWNER_DISCORD_ID, true)).libraryTier, "members");
});

test("Level 2 on an account: banned flag set, sessions ended, cannot sign in; lift restores only what the penalty took", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  makePaid(db, "gh:77"); const tok = await addSession(db, "gh:77");
  const r = await apply(env, o, { level: 2, memberKey: "gh:77", reason: "Threats", blockIp: false });
  const j = await r.json(); assert.equal(r.status, 200); assert.equal(j.networksBlocked, 0);
  assert.equal(db.prepare("SELECT blocked FROM members WHERE discord_id = 'gh:77'").get().blocked, 1);
  assert.ok(db.prepare("SELECT revoked_at FROM sessions WHERE discord_id = 'gh:77'").get().revoked_at, "session ended");
  assert.equal(await sessionMember(env, new Request(AUTH + "/api/me", { headers: { Cookie: "__Host-ckw_session=" + tok } })), null);
  assert.equal((await lift(env, o, { id: j.id })).status, 200);
  assert.equal(db.prepare("SELECT blocked FROM members WHERE discord_id = 'gh:77'").get().blocked, 0);
  // a member who was already banned by hand stays banned after the penalty is lifted
  addMember(db, "gh:78", "Already banned", 1);
  const j2 = await (await apply(env, o, { level: 2, memberKey: "gh:78", reason: "Banned earlier by hand" })).json();
  await lift(env, o, { id: j2.id });
  assert.equal(db.prepare("SELECT blocked FROM members WHERE discord_id = 'gh:78'").get().blocked, 1);
  // an email with no account yet: the ban row is created so a first sign-in is refused
  const j3 = await (await apply(env, o, { level: 2, email: "ghost@example.com", reason: "Known troublemaker" })).json();
  const ek = "em:" + (await sha256("ghost@example.com"));
  assert.equal(db.prepare("SELECT blocked FROM members WHERE discord_id = ?").get(ek).blocked, 1);
  await lift(env, o, { id: j3.id });
  assert.equal(db.prepare("SELECT blocked FROM members WHERE discord_id = ?").get(ek).blocked, 0);
});

test("Level 2 network: a blocked address gets 403 'kingdom_blocked' on every route, GET /api/gate says so, others are untouched, lift reopens at once", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const r = await apply(env, o, { level: 2, ip: TEST_IP, reason: "Test entry (fake address)" });
  const j = await r.json(); assert.equal(r.status, 200); assert.equal(j.networksBlocked, 1);
  for (const [m, p] of [["GET", "/api/me"], ["GET", "/api/anything"], ["POST", "/auth/email"], ["GET", "/auth/login"], ["GET", "/api/universe/last-search"]]) {
    const x = await call(env, m, p, { ip: TEST_IP });
    assert.equal(x.status, 403, m + " " + p); assert.equal((await x.json()).error, "kingdom_blocked");
  }
  const html = await call(env, "GET", "/auth/login", { ip: TEST_IP, headers: { Accept: "text/html" } });
  assert.equal(html.status, 403); const ht = await html.text(); assert.match(ht, /You can't enter the Clover Kingdom/); assert.doesNotMatch(ht, /public/i);
  assert.deepEqual(await (await call(env, "GET", "/api/gate", { ip: TEST_IP })).json(), { blocked: true });
  assert.deepEqual(await (await call(env, "GET", "/api/gate", { ip: "203.0.113.78" })).json(), { blocked: false });
  assert.equal((await call(env, "GET", "/api/me?quiet=1", { ip: "203.0.113.78" })).status, 200);
  const hook = await call(env, "POST", "/auth/billing/webhook", { ip: TEST_IP, body: { id: "evt" }, headers: { "Stripe-Signature": "t=1,v1=bad" } });
  assert.notEqual((await hook.json()).error, "kingdom_blocked", "the Stripe webhook is never network-gated (it fails on its own bad signature)");
  // the raw address is never stored
  const dump = JSON.stringify(db.prepare("SELECT * FROM kingdom_penalties").all()) + JSON.stringify(db.prepare("SELECT * FROM audit_log").all());
  assert.doesNotMatch(dump, /203\.0\.113\.77/); assert.match(dump, /203\.0\.x\.x/);
  await lift(env, o, { id: j.id });
  assert.deepEqual(await (await call(env, "GET", "/api/gate", { ip: TEST_IP })).json(), { blocked: false });
  assert.equal((await call(env, "GET", "/api/me?quiet=1", { ip: TEST_IP })).status, 200);
});

test("IPv6: a typed address blocks its whole /64 (a phone or home rotates inside it) and nothing else", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const j = await (await apply(env, o, { level: 2, ip: "2001:DB8:1:2::1", reason: "Test entry (fake address)" })).json();
  assert.equal(j.networksBlocked, 1);
  assert.equal(await P.ipIsBlocked(env, "2001:db8:1:2:aaaa:bbbb:cccc:5"), true);
  assert.equal(await P.ipIsBlocked(env, "2001:db8:1:3::1"), false);
  assert.equal(await P.ipIsBlocked(env, "203.0.113.1"), false);
  assert.equal((await apply(env, o, { level: 2, ip: "not an ip", reason: "abc" })).status, 400);
});

test("Never block the owner: a block touching the network you are on, or one an owner key signed in from, is refused", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const own = await apply(env, o, { level: 2, ip: OWNER_IP, reason: "Oops" }, OWNER_IP);
  assert.equal(own.status, 409); assert.equal((await own.json()).error, "would_block_your_own_network");
  await P.recordIpSeen(env, OWNER_DISCORD_ID, "198.51.100.200"); // Saint Chevalier signed in from another network earlier
  const shared = await apply(env, o, { level: 2, ip: "198.51.100.200", reason: "Oops" }, OWNER_IP);
  assert.equal(shared.status, 409); assert.equal((await shared.json()).error, "shared_with_owner_network");
  // a Member who signed in from the owner's network: the account ban goes through, the network part is refused as a whole
  await P.recordIpSeen(env, "gh:31", "198.51.100.200"); addMember(db, "gh:31");
  assert.equal((await apply(env, o, { level: 2, memberKey: "gh:31", reason: "shares a network" }, OWNER_IP)).status, 409);
  const ok = await apply(env, o, { level: 2, memberKey: "gh:31", reason: "shares a network", blockIp: false }, OWNER_IP);
  assert.equal(ok.status, 200, "account-only ban is still possible");
  assert.equal(await P.ipIsBlocked(env, OWNER_IP), false);
});

test("Level 2 on an account also reaches the networks it signed in from (hash only), and can be switched off", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  addMember(db, "gh:40"); await P.recordIpSeen(env, "gh:40", "203.0.113.40"); await P.recordIpSeen(env, "gh:40", "203.0.113.41");
  const seen = db.prepare("SELECT * FROM member_ip_seen WHERE member_key = 'gh:40'").all();
  assert.equal(seen.length, 2); assert.doesNotMatch(JSON.stringify(seen), /203\.0\.113\.4[01]/);
  const j = await (await apply(env, o, { level: 2, memberKey: "gh:40", reason: "Ban evasion" })).json();
  assert.equal(j.networksBlocked, 2);
  assert.equal(await P.ipIsBlocked(env, "203.0.113.40"), true); assert.equal(await P.ipIsBlocked(env, "203.0.113.41"), true);
  await lift(env, o, { id: j.id });
  assert.equal(await P.ipIsBlocked(env, "203.0.113.40"), false);
  addMember(db, "gh:42"); await P.recordIpSeen(env, "gh:42", "203.0.113.42");
  const k = await (await apply(env, o, { level: 2, memberKey: "gh:42", reason: "Account only", blockIp: false })).json();
  assert.equal(k.networksBlocked, 0); assert.equal(await P.ipIsBlocked(env, "203.0.113.42"), false);
});

test("a Guest who filed a bug report can be blocked from that report (same salted hash, no raw IP anywhere)", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const rep = await call(env, "POST", "/api/bug-report", { body: { description: "Spamming the report box" }, ip: "203.0.113.90" });
  assert.equal(rep.status, 201); const id = (await rep.json()).id;
  assert.equal((await apply(env, o, { level: 1, bugReportId: id, reason: "no account to lock" })).status, 400, "a Guest with no account cannot be Guest-locked, only network-blocked");
  const j = await (await apply(env, o, { level: 2, bugReportId: id, reason: "Report spam" })).json();
  assert.equal(j.networksBlocked, 1);
  assert.equal(await P.ipIsBlocked(env, "203.0.113.90"), true);
  assert.equal(await P.ipIsBlocked(env, "203.0.113.91"), false);
  assert.equal((await apply(env, o, { level: 2, bugReportId: 9999, reason: "abc" })).status, 404);
});

test("the list shows reason, date, level, masked network hints and subscription status; lifted ones stay as history; no raw IP or hash", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  makePaid(db, "gh:60");
  const a = await (await apply(env, o, { level: 1, memberKey: "gh:60", reason: "First warning" })).json();
  const b = await (await apply(env, o, { level: 2, ip: TEST_IP, reason: "Test entry (fake address)" })).json();
  await lift(env, o, { id: b.id, reason: "Test removed" });
  const l = await (await call(env, "GET", "/api/owner/penalties", { tok: o })).json();
  assert.equal(l.ok, true); assert.equal(l.penalties.length, 2);
  const one = l.penalties.find((p) => p.id === a.id), two = l.penalties.find((p) => p.id === b.id);
  assert.equal(one.active, true); assert.equal(one.reason, "First warning"); assert.equal(one.subscriptionStatus, "active"); assert.equal(one.door, "github");
  assert.equal(two.active, false); assert.equal(two.liftReason, "Test removed"); assert.deepEqual(two.networkHints, ["203.0.x.x"]);
  assert.doesNotMatch(JSON.stringify(l), /203\.0\.113|[0-9a-f]{64}|ip_hashes/);
  const f = await (await call(env, "GET", "/api/owner/members?q=Someone", { tok: o })).json();
  assert.equal(f.ok, true); assert.ok(Array.isArray(f.members));
  addMember(db, "gh:61", "Zed Quill"); const g = await (await call(env, "GET", "/api/owner/members?q=zed", { tok: o })).json();
  assert.equal(g.members[0].memberKey, "gh:61"); assert.equal(g.members[0].door, "github");
  assert.deepEqual((await call(env, "GET", "/api/owner/members?q=z", { tok: o }).then((x) => x.json())).members, []);
});

test("the network gate fails OPEN (the Kingdom stays up) when the list cannot be read; the account lock fails closed (503 try again)", async () => {
  const { db, env } = makeEnv();
  db.exec("DROP TRIGGER kingdom_penalties_no_delete; DROP TABLE kingdom_penalties");
  P.resetPenaltyCache();
  assert.equal(await P.ipIsBlocked(env, TEST_IP), false);
  assert.deepEqual(await P.guestLockStatus(env, "gh:1"), { locked: false, level: 0, failed: false }, "migration not applied = nothing locked");
  const broken = { ...env, DB: { prepare(sql) { if (/kingdom_penalties/.test(sql)) throw new Error("D1_ERROR: network connection lost"); return env.DB.prepare(sql); } } };
  P.resetPenaltyCache();
  assert.equal(await P.ipIsBlocked(broken, TEST_IP), false);
  assert.equal((await P.guestLockStatus(broken, "gh:1")).failed, true);
  await assert.rejects(libraryAccess(broken, "gh:1", false), /revocation_check_unavailable/);
});

test("wording: Guests and Members, never 'Public'; the block text is the calm one", () => {
  assert.equal(P.BLOCK_MESSAGE, "You can't enter the Clover Kingdom.");
  assert.doesNotMatch(readFileSync(new URL("../penalties.js", import.meta.url), "utf8").replace(/libraryTier|"public"|mode|Public Sage/g, ""), /\bpublic\b/i);
});

/* ---- Cloudflare edge list (WAF rule backed by an IP List) and the ck-sage-live gate ---- */
function fakeCloudflare() {
  const items = []; const calls = []; let nextId = 1; let failNext = false;
  const real = globalThis.fetch;
  globalThis.fetch = async (url, opts = {}) => {
    const u = new URL(url); const m = opts.method || "GET"; calls.push(m + " " + u.pathname + u.search);
    assert.equal(u.hostname, "api.cloudflare.com"); assert.equal(opts.headers.Authorization, "Bearer tok-not-real");
    if (failNext) { failNext = false; return new Response(JSON.stringify({ success: false }), { status: 500 }); }
    const ok = (result, extra = {}) => new Response(JSON.stringify({ success: true, result, ...extra }), { status: 200 });
    if (m === "POST") { for (const it of JSON.parse(opts.body)) items.push({ id: "it" + nextId++, ...it }); return ok({ operation_id: "op" }); }
    if (m === "GET") return ok(items.map((i) => ({ ...i })), { result_info: { cursors: {} } });
    if (m === "DELETE") { const ids = JSON.parse(opts.body).items.map((i) => i.id); for (const id of ids) { const k = items.findIndex((i) => i.id === id); if (k >= 0) items.splice(k, 1); } return ok({ operation_id: "op2" }); }
    throw new Error("unexpected " + m);
  };
  return { items, calls, failNext: () => { failNext = true; }, restore: () => { globalThis.fetch = real; } };
}
const edgeCfg = { CF_API_TOKEN: "tok-not-real", CF_ACCOUNT_ID: "acc", CF_BLOCK_LIST_ID: "lst" };

test("edge list: a typed address goes into the Cloudflare IP List at block time (v4 as is, v6 as its /64) and a Lift removes exactly that penalty's entries; D1 never holds the raw address", async () => {
  const cf = fakeCloudflare();
  try {
    const { db, env } = makeEnv(); Object.assign(env, edgeCfg); const o = await ownerTok(db);
    const a = await (await apply(env, o, { level: 2, ip: TEST_IP, reason: "Test entry (fake address)" })).json();
    const b = await (await apply(env, o, { level: 2, ip: "2001:DB8:1:2::1", reason: "Test entry (fake address)" })).json();
    assert.equal(a.edge, "added"); assert.equal(b.edge, "added");
    assert.deepEqual(cf.items.map((i) => [i.ip, i.comment]), [[TEST_IP, "ckw-penalty-" + a.id], ["2001:db8:1:2::/64", "ckw-penalty-" + b.id]]);
    assert.doesNotMatch(JSON.stringify(db.prepare("SELECT * FROM kingdom_penalties").all()), /203\.0\.113\.77|2001:db8/i);
    const l = await (await lift(env, o, { id: a.id })).json();
    assert.equal(l.edge, "removed"); assert.deepEqual(cf.items.map((i) => i.ip), ["2001:db8:1:2::/64"], "only this penalty's entry was removed");
    await lift(env, o, { id: b.id }); assert.equal(cf.items.length, 0);
    // Level 1, account-only Level 2: nothing is sent to Cloudflare
    cf.calls.length = 0; addMember(db, "gh:90");
    const c = await (await apply(env, o, { level: 2, memberKey: "gh:90", reason: "Account only", blockIp: false })).json();
    assert.equal(c.edge, "none"); assert.equal(cf.calls.length, 0);
    // the panel reports whether the edge is connected
    const lst = await (await call(env, "GET", "/api/owner/penalties", { tok: o })).json(); assert.deepEqual(lst.edge, { connected: true });
  } finally { cf.restore(); }
});

test("edge list: not connected = honest 'not_connected' (Worker-side block still applies); a Cloudflare failure never fails the penalty and a failed removal is reported", async () => {
  const { db, env } = makeEnv(); const o = await ownerTok(db);
  const a = await (await apply(env, o, { level: 2, ip: TEST_IP, reason: "Test entry (fake address)" })).json();
  assert.equal(a.edge, "not_connected"); assert.equal(await P.ipIsBlocked(env, TEST_IP), true);
  assert.deepEqual((await (await call(env, "GET", "/api/owner/penalties", { tok: o })).json()).edge, { connected: false });
  await lift(env, o, { id: a.id });
  const cf = fakeCloudflare();
  try {
    Object.assign(env, edgeCfg);
    cf.failNext();
    const f = await apply(env, o, { level: 2, ip: "203.0.113.5", reason: "Test entry (fake address)" });
    assert.equal(f.status, 200); const fj = await f.json(); assert.equal(fj.edge, "failed"); assert.equal(await P.ipIsBlocked(env, "203.0.113.5"), true);
    cf.failNext();
    const l = await (await lift(env, o, { id: fj.id })).json();
    assert.equal(l.ok, true); assert.equal(l.edge, "failed"); assert.equal(await P.ipIsBlocked(env, "203.0.113.5"), false);
  } finally { cf.restore(); }
});

test("POST /internal/ip-gate (ck-sage-live asks): shared key required, answers only yes/no, honours Lift at once, never gates itself", async () => {
  const { db, env } = makeEnv(); env.GATE_SHARED_KEY = "k".repeat(40); const o = await ownerTok(db);
  const ask = (ip, key = env.GATE_SHARED_KEY) => worker.fetch(new Request(AUTH + "/internal/ip-gate", { method: "POST", headers: { "X-Gate-Key": key, "Content-Type": "application/json" }, body: JSON.stringify({ ip }) }), env);
  assert.deepEqual(await (await ask(TEST_IP)).json(), { blocked: false });
  const a = await (await apply(env, o, { level: 2, ip: TEST_IP, reason: "Test entry (fake address)" })).json();
  assert.deepEqual(await (await ask(TEST_IP)).json(), { blocked: true });
  assert.deepEqual(await (await ask("203.0.113.78")).json(), { blocked: false });
  assert.equal((await ask(TEST_IP, "wrong".padEnd(40, "x"))).status, 403); assert.equal((await ask(TEST_IP, "")).status, 403);
  const noKey = { ...env, GATE_SHARED_KEY: undefined };
  assert.equal((await worker.fetch(new Request(AUTH + "/internal/ip-gate", { method: "POST", headers: { "X-Gate-Key": "x", "Content-Type": "application/json" }, body: "{}" }), noKey)).status, 403);
  await lift(env, o, { id: a.id });
  assert.deepEqual(await (await ask(TEST_IP)).json(), { blocked: false });
});
