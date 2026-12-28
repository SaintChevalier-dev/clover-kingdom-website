// 2026-12-25: Member-built rooms, first capped Member-only creation / preview path (member-rooms.js, schema update 0030).
// Real SQLite behind a D1-shaped adapter. globalThis.fetch is trapped: any outside call fails the test.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";
import { ROOM_LIMITS, screenRoomText } from "../member-rooms.js";

const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

let outsideCalls = [];
const realFetch = globalThis.fetch;
test.before(() => { globalThis.fetch = async (u) => { outsideCalls.push(String(u)); throw new Error("outside call blocked in test: " + u); }; });
test.after(() => { globalThis.fetch = realFetch; });

function d1(db) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { return db.prepare(sql).get(...binds) || null; },
    async all() { return { results: db.prepare(sql).all(...binds) }; },
    async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
}
function makeEnv({ schema = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
  ].join(";\n"));
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0018_kingdom_penalties.sql", "0028_kingdom_ranks.sql"]) db.exec(mig(f));
  if (schema) { db.exec(mig("0030_member_built_rooms.sql")); db.exec(mig("0030_member_built_rooms.sql")); }
  return { db, env: { DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } } } };
}
async function addLogin(env, db, id, { paid = false, rank = null } = {}) {
  const t = new Date().toISOString();
  db.prepare("INSERT INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login " + id, t, t, t);
  if (paid) db.prepare("INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, created_at, updated_at) VALUES (?, ?, ?, 'active', 'price_test_33', ?, ?)").run(id, "cus_" + id, "sub_" + id, t, t);
  if (rank) db.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES (?, ?, ?, 'test')").run(id, rank, t);
  const tok = "tok_" + id;
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), id, t, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = async (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin, "CF-Connecting-IP": "203.0.113.9" };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const r = await worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
  let j = null; try { j = await r.json(); } catch (_) {}
  return { status: r.status, body: j };
};
const day = () => "day:" + new Date().toISOString().slice(0, 10);
const month = () => "month:" + new Date().toISOString().slice(0, 7);
const setUsage = (db, scope, period, cols) => {
  db.prepare("INSERT OR IGNORE INTO member_room_usage (scope, period) VALUES (?, ?)").run(scope, period);
  for (const [k, v] of Object.entries(cols)) db.prepare("UPDATE member_room_usage SET " + k + " = ? WHERE scope = ? AND period = ?").run(v, scope, period);
};
const count = (db, sql, ...a) => Number(db.prepare(sql).get(...a).n);

test("Guest (signed out) is blocked: 403 member_required on every member-rooms route", async () => {
  const { env } = makeEnv();
  for (const [m, p, b] of [["GET", "/api/member-rooms"], ["POST", "/api/member-rooms", { template: "music" }], ["GET", "/api/member-rooms/room_0000000000000000"], ["POST", "/api/member-rooms/generate", {}]]) {
    const r = await call(env, m, p, { body: b });
    assert.equal(r.status, 403, m + " " + p);
    assert.equal(r.body.error, "member_required");
  }
});

test("logged-in unpaid account is blocked: 403 member_required, nothing written", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "unpaid1");
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, "member_required");
  assert.equal(r.body.signedIn, true);
  assert.equal((await call(env, "GET", "/api/member-rooms", { tok })).status, 403);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM member_rooms"), 0);
});

test("paid Member creates a preview from a template: 201, stored under the Member's key, zero outside calls, zero charge", async () => {
  outsideCalls = [];
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem1", { paid: true });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music", title: "My music room", purpose: "Writing songs", start: "dark" } });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.match(r.body.room.roomId, /^room_[0-9a-f]{16}$/);
  assert.equal(r.body.room.visibility, "private");
  assert.equal(r.body.room.status, "preview");
  assert.deepEqual(r.body.cost, { outsideCalls: 0, chargedCents: 0 });
  assert.equal(db.prepare("SELECT owner_key FROM member_rooms WHERE room_id = ?").get(r.body.room.roomId).owner_key, "mem1");
  const p = await call(env, "GET", "/api/member-rooms/" + r.body.room.roomId, { tok });
  assert.equal(p.status, 200);
  assert.equal(p.body.room.title, "My music room");
  const list = await call(env, "GET", "/api/member-rooms", { tok });
  assert.equal(list.body.rooms.length, 1);
  assert.equal(list.body.quota.day.createsUsed, 1);
  assert.deepEqual(outsideCalls, []);
});

test("per-Member daily cap: second new room the same UTC day is 429, and a new day opens it again", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem2", { paid: true });
  assert.equal((await call(env, "POST", "/api/member-rooms", { tok, body: { template: "study" } })).status, 201);
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "study" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "member_daily_room_cap");
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM member_rooms"), 1);
  // simulate the next day: yesterday's counter no longer applies
  db.prepare("UPDATE member_room_usage SET period = 'day:2000-01-01' WHERE scope = 'member:mem2' AND period = ?").run(day());
  assert.equal((await call(env, "POST", "/api/member-rooms", { tok, body: { template: "study" } })).status, 201);
});

test("per-Member monthly cap holds even when daily counters reset", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem3", { paid: true });
  setUsage(db, "member:mem3", month(), { creates: ROOM_LIMITS.memberCreatesPerMonth });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "craft" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "member_monthly_room_cap");
});

test("open rooms per Member cap", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem4", { paid: true });
  const t = new Date().toISOString();
  for (let i = 0; i < ROOM_LIMITS.memberRoomsMax; i++) db.prepare("INSERT INTO member_rooms (room_id, owner_key, template, title, purpose, start_look, visibility, status, bytes, created_at, updated_at) VALUES (?, 'mem4', 'study', 'x', '', 'light', 'private', 'preview', 70, ?, ?)").run("room_" + String(i).padStart(16, "0"), t, t);
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "study" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "member_rooms_max");
});

test("Kingdom-wide daily ceiling holds across Members", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem5", { paid: true });
  setUsage(db, "kingdom", day(), { creates: ROOM_LIMITS.kingdomCreatesPerDay });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "studio" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "kingdom_daily_room_cap");
});

test("storage cap per Member", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem6", { paid: true });
  setUsage(db, "member:mem6", "all", { bytes: ROOM_LIMITS.memberStorageBytesMax });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "studio" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "member_storage_cap");
});

test("concurrent creates cannot both pass a daily cap of 1", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem7", { paid: true });
  const rs = await Promise.all(Array.from({ length: 8 }, () => call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } })));
  assert.equal(rs.filter((r) => r.status === 201).length, 1);
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM member_rooms WHERE owner_key = 'mem7'"), 1);
});

test("change cap per Member per day", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem8", { paid: true });
  const c = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  setUsage(db, "member:mem8", day(), { changes: ROOM_LIMITS.memberChangesPerDay });
  const r = await call(env, "PATCH", "/api/member-rooms/" + c.body.room.roomId, { tok, body: { title: "New name" } });
  assert.equal(r.status, 429);
  assert.equal(r.body.reason, "member_daily_change_cap");
});

test("no loophole for the top: owner key, Admin and Moderator hit the same caps and cannot bypass", async () => {
  const { env, db } = makeEnv();
  const owner = await addLogin(env, db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "POST", "/api/member-rooms", { tok: owner, body: { template: "studio" } })).status, 201);
  const o2 = await call(env, "POST", "/api/member-rooms", { tok: owner, body: { template: "studio" } });
  assert.equal(o2.status, 429);
  assert.equal(o2.body.reason, "member_daily_room_cap");
  for (const rank of ["admin", "moderator"]) {
    const tok = await addLogin(env, db, "staff_" + rank, { rank });
    assert.equal((await call(env, "POST", "/api/member-rooms", { tok, body: { template: "studio" } })).status, 201, rank);
    assert.equal((await call(env, "POST", "/api/member-rooms", { tok, body: { template: "studio" } })).status, 429, rank);
  }
  const tok = await addLogin(env, db, "mem9", { paid: true });
  for (const field of ["bypass", "override", "force", "unlimited", "admin", "owner"]) {
    const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music", [field]: true } });
    assert.equal(r.status, 400, field);
    assert.equal(r.body.error, "bypass_not_allowed");
  }
  assert.equal(Object.isFrozen(ROOM_LIMITS), true);
});

test("hard-block safety screen applies to every tier, owner included", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem10", { paid: true });
  const owner = await addLogin(env, db, OWNER_DISCORD_ID);
  for (const t of [tok, owner]) {
    const r = await call(env, "POST", "/api/member-rooms", { tok: t, body: { template: "craft", purpose: "a room to build a bomb" } });
    assert.equal(r.status, 422);
    assert.equal(r.body.error, "room_blocked");
  }
  assert.equal(count(db, "SELECT COUNT(*) AS n FROM member_rooms"), 0);
  assert.equal(screenRoomText("music room").ok, true);
  const c = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  const p = await call(env, "PATCH", "/api/member-rooms/" + c.body.room.roomId, { tok, body: { purpose: "phishing kit" } });
  assert.equal(p.status, 422);
});

test("generation is off for everyone and never calls out", async () => {
  outsideCalls = [];
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem11", { paid: true });
  const owner = await addLogin(env, db, OWNER_DISCORD_ID);
  for (const t of [tok, owner]) {
    const r = await call(env, "POST", "/api/member-rooms/generate", { tok: t, body: { prompt: "a castle" } });
    assert.equal(r.status, 403);
    assert.equal(r.body.error, "generation_off");
  }
  assert.deepEqual(outsideCalls, []);
});

test("visibility: private is owner-only (even for the Owner key), invite-only admits invited Members, members is read-only for Members", async () => {
  const { env, db } = makeEnv();
  const a = await addLogin(env, db, "ownerA", { paid: true });
  const b = await addLogin(env, db, "memberB", { paid: true });
  const owner = await addLogin(env, db, OWNER_DISCORD_ID);
  const unpaid = await addLogin(env, db, "unpaidB");
  const priv = (await call(env, "POST", "/api/member-rooms", { tok: a, body: { template: "study", visibility: "private" } })).body.room;
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: b })).status, 404);
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: owner })).status, 404);
  assert.equal((await call(env, "PATCH", "/api/member-rooms/" + priv.roomId, { tok: a, body: { visibility: "invite" } })).status, 200);
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: b })).status, 404);
  assert.equal((await call(env, "POST", "/api/member-rooms/" + priv.roomId + "/invites", { tok: a, body: { inviteeKey: "memberB" } })).status, 201);
  const v = await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: b });
  assert.equal(v.status, 200);
  assert.equal(v.body.room.visit, "read-only");
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: unpaid })).status, 403);
  assert.equal((await call(env, "PATCH", "/api/member-rooms/" + priv.roomId, { tok: a, body: { visibility: "members" } })).status, 200);
  const open = await addLogin(env, db, "memberC", { paid: true });
  const m = await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: open });
  assert.equal(m.status, 200);
  assert.equal(m.body.room.purpose, undefined);
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId, { tok: unpaid })).status, 403, "Guest-tier login never visits");
  assert.equal((await call(env, "GET", "/api/member-rooms/" + priv.roomId)).status, 403, "Guest never visits");
});

test("writes need the site origin", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem12", { paid: true });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" }, origin: "https://evil.example" });
  assert.equal(r.status, 403);
  assert.equal(r.body.error, "bad_origin");
});

test("schema update 0030 not applied: fail closed with 503, nothing written", async () => {
  const { env, db } = makeEnv({ schema: false });
  const tok = await addLogin(env, db, "mem13", { paid: true });
  const r = await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  assert.equal(r.status, 503);
  assert.equal(r.body.error, "member_rooms_unavailable");
});

test("rooms and log are never deleted", async () => {
  const { env, db } = makeEnv();
  const tok = await addLogin(env, db, "mem14", { paid: true });
  await call(env, "POST", "/api/member-rooms", { tok, body: { template: "music" } });
  assert.throws(() => db.exec("DELETE FROM member_rooms"));
  assert.throws(() => db.exec("DELETE FROM member_room_log"));
});

test("source: member-rooms.js makes no outside call and reads no bypass setting", () => {
  const src = readFileSync(new URL("../member-rooms.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /\bfetch\s*\(/);
  assert.doesNotMatch(src, /stripe|openai|workers\.ai|AI\.run/i);
  assert.doesNotMatch(src, /env\.[A-Z_]*CAP|env\.ROOM/);
});
