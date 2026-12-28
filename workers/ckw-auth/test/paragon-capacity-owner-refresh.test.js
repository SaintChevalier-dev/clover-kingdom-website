// Dec 23 2026 3:06 AM CT: owner-only shelf percentage refresh route.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import worker from "../index.js";
import { validateReport, visibility } from "../paragon-capacity.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const SITE = "https://cloverkingdom.net", AUTH = "https://auth.cloverkingdom.net";
const KEY = "test-paragon-key-not-real";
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
  ].join(";\n"));
  const mig = (f) => readFileSync(new URL("../migrations/" + f, import.meta.url), "utf8");
  for (const f of ["0006_member_billing.sql", "0007_member_revocations.sql", "0008_revocation_targets_and_cancel_retry.sql", "0010_login_row_seat_key.sql", "0018_kingdom_penalties.sql"]) db.exec(mig(f));
  db.__self = db;
  const env = { DB: Object.assign(d1(db), { __self: db }), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, PAID_LOGIN_GATE: "on", PARAGON_CAPACITY_KEY: KEY,
    AUTH_LIMITER: { async limit() { return { success: true }; } }, ...extra };
  return { db, env };
}
const T0 = new Date().toISOString();
function addMember(db, key) { db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, blocked, last_verified_at, created_at, updated_at) VALUES (?, 'Someone', 0, ?, ?, ?)").run(key, T0, T0, T0); }
async function addSession(db, key) {
  addMember(db, key);
  const tok = "tok-" + Math.random().toString(36).slice(2);
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(tok), key, T0, new Date(Date.now() + 3600e3).toISOString());
  return tok;
}
const call = (env, method, path, { tok, body, key, headers = {} } = {}) => worker.fetch(new Request(AUTH + path, {
  method, headers: { Origin: SITE, "CF-Connecting-IP": "203.0.113.55", ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), ...(key ? { "X-Paragon-Key": key } : {}), ...headers },
  body: body !== undefined ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined }), env);

// Paragon dry run, Dec 22 2026 10:25 AM CT
const report = (readAt = new Date().toISOString()) => ({ readAt, volumes: [
  { disk: "C", totalBytes: 358856368128, usedBytes: 250570698752 },
  { disk: "D", totalBytes: 1999607693312, usedBytes: 1157750546432 },
  { disk: "E", totalBytes: 1000163246080, usedBytes: 337691803648 } ] });

const REFRESH = "/api/owner/paragon-capacity/refresh";

test("owner refresh: a Guest is refused (401)", async () => {
  const { env } = makeEnv();
  const r = await call(env, "POST", REFRESH, { body: {} });
  assert.equal(r.status, 401);
});

test("owner refresh: a signed-in non-owner Member is refused (403)", async () => {
  const { db, env } = makeEnv();
  const tok = await addSession(db, "member-123");
  const r = await call(env, "POST", REFRESH, { tok, body: {} });
  assert.equal(r.status, 403);
});

test("owner refresh: a foreign Origin is refused", async () => {
  const { db, env } = makeEnv();
  const tok = await addSession(db, OWNER_DISCORD_ID);
  const r = await call(env, "POST", REFRESH, { tok, body: {}, headers: { Origin: "https://evil.example" } });
  assert.equal(r.status, 403);
});

test("owner refresh: the owner gets the latest posted reading with its age; typed percentages are ignored and nothing is stored", async () => {
  const { db, env } = makeEnv();
  const tok = await addSession(db, OWNER_DISCORD_ID);
  let r = await call(env, "POST", REFRESH, { tok, body: {} });
  assert.equal(r.status, 200);
  let j = await r.json();
  assert.equal(j.readAt, null); assert.equal(j.stale, true);
  const rep = report();
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: rep, key: KEY })).status, 200);
  r = await call(env, "POST", REFRESH, { tok, body: { percent: 1, volumes: [{ disk: "E", totalBytes: 100, usedBytes: 1 }] } });
  assert.equal(r.status, 200);
  j = await r.json();
  assert.equal(j.stale, false);
  assert.equal(j.diskReadTriggered, false);
  assert.deepEqual(j.volumes.map((v) => [v.disk, v.usedBytes]), rep.volumes.map((v) => [v.disk, v.usedBytes]));
  const g = await (await call(env, "GET", "/api/paragon-capacity", { tok })).json(); /* Knight 2026-12-28: owner-only by default */
  assert.deepEqual(g.volumes.map((v) => v.usedBytes), rep.volumes.map((v) => v.usedBytes));
  const guest = await (await call(env, "GET", "/api/paragon-capacity")).json();
  assert.deepEqual(guest.volumes, [], "a Guest no longer sees the sizes");
});

test("owner refresh: a reading older than 30 minutes is reported stale", async () => {
  const { db, env } = makeEnv();
  const tok = await addSession(db, OWNER_DISCORD_ID);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report(new Date(Date.now() - 31 * 60e3).toISOString()), key: KEY })).status, 200);
  const j = await (await call(env, "POST", REFRESH, { tok, body: {} })).json();
  assert.equal(j.stale, true);
  assert.ok(j.ageMs > 30 * 60e3);
});
