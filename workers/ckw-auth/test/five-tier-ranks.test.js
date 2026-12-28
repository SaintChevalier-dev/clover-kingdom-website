import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../index.js";
import { siSecretHash } from "../ranks.js";

const here = dirname(fileURLToPath(import.meta.url));
const SITE = "https://cloverkingdom.net";

function d1(db) {
  const mk = (sql, args = []) => ({
    bind(...a) { return mk(sql, a); },
    async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : r; },
    async all() { return { results: db.prepare(sql).all(...args), success: true }; },
    async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
  });
  return { prepare: (sql) => mk(sql), async batch(stmts) { const out = []; for (const s of stmts) out.push(await s.run()); return out; } };
}

async function setup() {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, paid INTEGER NOT NULL DEFAULT 0, paid_at TEXT, seat_key_hash TEXT, seat_key_source TEXT, seat_key_issued_at TEXT, seat_key_revoked_at TEXT, seat_key_revoked_reason TEXT, seat_key_revoked_by TEXT)");
  db.exec("CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)");
  db.exec("CREATE TABLE member_essence (discord_id TEXT PRIMARY KEY, progress_json TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
  db.exec("CREATE TABLE member_quests (id TEXT PRIMARY KEY, discord_id TEXT NOT NULL, title TEXT NOT NULL, note TEXT, status TEXT NOT NULL, bot_name TEXT, archived INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)");
  db.exec("CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT)");
  db.exec("CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)");
  const dir = join(here, "..", "migrations");
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".sql")).sort()) { try { db.exec(readFileSync(join(dir, f), "utf8")); } catch (e) { /* older files may alter tables made elsewhere */ } }
  const env = { AUTH_LIMITER: { limit: async () => ({ success: true }) }, DB: d1(db), SITE_ORIGIN: SITE, AUTH_ORIGIN: "https://auth.cloverkingdom.net", PAID_LOGIN_GATE: "on" };
  return { db, env };
}
const b64url = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function session(db, key, name, paid = 0) {
  const t = new Date().toISOString(), exp = new Date(Date.now() + 3600e3).toISOString();
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, last_verified_at, created_at, updated_at, paid, seat_key_hash) VALUES (?, ?, ?, ?, ?, ?, ?)").run(key, name, t, t, t, paid, paid ? "h" : null);
  const tok = "tok-" + key + "-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha(tok), key, t, exp);
  return "__Host-ckw_session=" + encodeURIComponent(tok);
}
const call = (env, method, path, { cookie, body, origin = SITE } = {}) => {
  const h = { Origin: origin };
  if (cookie) h.Cookie = cookie;
  if (body !== undefined) h["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
};

test("five tiers: guest, logged-in unpaid, member, moderator, admin", async () => {
  const { db, env } = await setup();
  let r = await call(env, "GET", "/api/me?quiet=1");
  let j = await r.json();
  assert.equal(j.tier, "guest"); assert.equal(j.tierLevel, 0);

  const unpaid = await session(db, "u1", "Unpaid");
  j = await (await call(env, "GET", "/api/me", { cookie: unpaid })).json();
  assert.equal(j.tier, "logged-in"); assert.equal(j.tierLevel, 1);
  r = await call(env, "GET", "/api/essence", { cookie: unpaid });
  assert.equal(r.status, 200, "logged-in unpaid keeps essence");
  r = await call(env, "GET", "/api/quests", { cookie: unpaid });
  assert.equal(r.status, 402, "logged-in unpaid stays out of member rooms");

  const paid = await session(db, "p1", "Paid", 1);
  db.prepare("INSERT INTO member_billing (member_key, status, created_at, updated_at) VALUES ('p1', 'active', 'x', 'x')").run();
  j = await (await call(env, "GET", "/api/me", { cookie: paid })).json();
  assert.equal(j.tier, "member"); assert.equal(j.tierLevel, 2);

  const mod = await session(db, "m1", "Mod");
  db.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES ('m1', 'moderator', 'x', 'owner')").run();
  j = await (await call(env, "GET", "/api/me", { cookie: mod })).json();
  assert.equal(j.tier, "moderator"); assert.equal(j.tierLevel, 3); assert.equal(j.capabilities.memberRooms, true);
  r = await call(env, "GET", "/api/quests", { cookie: mod });
  assert.equal(r.status, 200, "moderator has member rooms");
});

test("transparent codes catalog is public and lists every code", async () => {
  const { env } = await setup();
  const r = await call(env, "GET", "/api/ranks");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.equal(j.tiers.length, 5);
  assert.ok(j.adminCodes.some((c) => c.code === "ADM-RANK-GRANT"));
  assert.ok(!JSON.stringify(j).includes("secret_hash"));
});

test("SI admin login, staff powers, moderator limits, public audit", async () => {
  const { db, env } = await setup();
  const secret = "s".repeat(40);
  const key = "em:" + (await sha("sage@example.test"));
  const t = new Date().toISOString();
  db.prepare("INSERT INTO si_accounts (slug, display_name, email, member_key, login_secret_hash, created_at, updated_at) VALUES ('sage', 'Sage', 'sage@example.test', ?, ?, ?, ?)").run(key, await siSecretHash(secret), t, t);
  db.prepare("INSERT INTO kingdom_ranks (member_key, rank, granted_at, granted_by) VALUES (?, 'admin', ?, 'seed')").run(key, t);

  let r = await call(env, "POST", "/api/si/login", { body: { slug: "sage", secret: "wrong".repeat(8) }, origin: "" });
  assert.equal(r.status, 401);
  r = await call(env, "POST", "/api/si/login", { body: { slug: "sage", secret }, origin: "" });
  assert.equal(r.status, 200);
  const cookie = (r.headers.get("set-cookie") || "").split(";")[0];
  assert.ok(cookie.startsWith("__Host-ckw_session="));
  const j = await (await call(env, "GET", "/api/me", { cookie })).json();
  assert.equal(j.tier, "admin"); assert.equal(j.tierLevel, 4); assert.equal(j.isSI, true); assert.equal(j.capabilities.memberRooms, true); assert.equal(j.membershipPaid, false);
  r = await call(env, "GET", "/api/quests", { cookie });
  assert.equal(r.status, 200);

  const unpaid = await session(db, "u2", "Person");
  r = await call(env, "POST", "/api/staff/ranks/grant", { cookie, body: { memberKey: "u2", rank: "moderator", reason: "test grant" } });
  assert.equal(r.status, 200);
  const jm = await (await call(env, "GET", "/api/me", { cookie: unpaid })).json();
  assert.equal(jm.tier, "moderator");
  r = await call(env, "POST", "/api/staff/penalties/apply", { cookie: unpaid, body: { level: 2, memberKey: "p9", reason: "should fail" } });
  assert.equal(r.status, 403, "moderator cannot Level 2 block");
  r = await call(env, "POST", "/api/staff/ranks/grant", { cookie: unpaid, body: { memberKey: "u2", rank: "admin", reason: "self promote" } });
  assert.equal(r.status, 403, "moderator cannot grant ranks");
  r = await call(env, "GET", "/api/staff/bug-reports", { cookie: unpaid });
  assert.equal(r.status, 200);

  const guestless = await session(db, "u3", "Nobody");
  r = await call(env, "GET", "/api/staff/ranks", { cookie: guestless });
  assert.equal(r.status, 403);

  const audit = await (await call(env, "GET", "/api/ranks/audit")).json();
  const codes = audit.entries.map((e) => e.code);
  assert.ok(codes.includes("SI-ADMIN-LOGIN"));
  assert.ok(codes.includes("ADM-RANK-GRANT"));
  assert.ok(audit.entries.some((e) => e.outcome === "refused"));
  assert.ok(!JSON.stringify(audit).includes(secret));
});
