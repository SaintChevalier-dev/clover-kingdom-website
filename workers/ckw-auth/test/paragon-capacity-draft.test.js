// Draft 2026-12-22: Paragon bookshelf disk readings routes. Real SQLite behind a D1-shaped adapter, the real Worker. No network.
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

test("POST refuses a missing or wrong key, and refuses when no key is configured", async () => {
  const { env } = makeEnv();
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report() })).status, 403);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: "wrong" })).status, 403);
  const { env: noKey } = makeEnv({ PARAGON_CAPACITY_KEY: undefined });
  assert.equal((await call(noKey, "POST", "/internal/paragon-capacity", { body: report(), key: "" })).status, 403);
});

test("POST with the key stores the Paragon reading; GET returns it in the page's feed shape", async () => {
  const { env } = makeEnv();
  const empty = await (await call(env, "GET", "/api/paragon-capacity")).json();
  assert.deepEqual(empty.volumes, []);
  const p = await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
  assert.equal(p.status, 200);
  const ownerTok = await addSession(env.DB.__self, OWNER_DISCORD_ID); /* Knight 2026-12-28: default visibility is owner-only */
  const r = await call(env, "GET", "/api/paragon-capacity", { tok: ownerTok });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Access-Control-Allow-Origin"), SITE);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const g = await r.json();
  assert.equal(g.volumes.length, 3);
  for (const v of g.volumes) assert.equal(v.source, "paragon-volume");
  assert.ok(g.readAt);
  const { capacityFrom, tagLabel } = await import("../../../base/disk-capacity.js");
  const view = capacityFrom(g);
  assert.equal(tagLabel("D", view.disks.D), "D 57.9%");
  assert.equal(tagLabel("E", view.disks.E), "E 33.8%");
  assert.equal(tagLabel("C", view.disks.C), "C 69.8%");
});

test("POST validates: bad json, bad disk, bad sizes, missing or future readAt; an older report does not replace a newer one", async () => {
  const { env } = makeEnv();
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: "{nope", key: KEY })).status, 400);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: { readAt: new Date().toISOString(), volumes: [{ disk: "F", totalBytes: 10, usedBytes: 1 }] }, key: KEY })).status, 400);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: { readAt: new Date().toISOString(), volumes: [{ disk: "D", totalBytes: 10, usedBytes: 11 }] }, key: KEY })).status, 400);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: { volumes: report().volumes }, key: KEY })).status, 400);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report(new Date(Date.now() + 3600e3).toISOString()), key: KEY })).status, 400);
  assert.equal(validateReport({ readAt: "x", volumes: [] }).error, "bad_read_at");
  const now = Date.now();
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report(new Date(now).toISOString()), key: KEY })).status, 200);
  assert.equal((await call(env, "POST", "/internal/paragon-capacity", { body: report(new Date(now - 600e3).toISOString()), key: KEY })).status, 409);
});

test("Dec 24 2026: a reading older than 30 minutes reaches the page and the page shows it (last reading stays)", async () => {
  const { db, env } = makeEnv();
  await call(env, "POST", "/internal/paragon-capacity", { body: report(new Date(Date.now() - 31 * 60e3).toISOString()), key: KEY });
  const ownerTok = await addSession(db, OWNER_DISCORD_ID);
  const g = await (await call(env, "GET", "/api/paragon-capacity", { tok: ownerTok })).json();
  assert.equal(g.volumes.length, 3);
  const { capacityFrom, tagLabel } = await import("../../../base/disk-capacity.js");
  const view = capacityFrom(g);
  assert.equal(view.disks.D.available, true);
  assert.match(tagLabel("D", view.disks.D), /^D \d+(\.\d)?%$/);
});

test("visibility switch: default owner (Knight 2026-12-28); members = paid Members and owner; owner = owner keys only", async () => {
  assert.equal(visibility({}), "owner");
  assert.equal(visibility({ PARAGON_CAPACITY_VISIBILITY: "Members" }), "members");
  assert.equal(visibility({ PARAGON_CAPACITY_VISIBILITY: "Everyone" }), "everyone");
  assert.equal(visibility({ PARAGON_CAPACITY_VISIBILITY: "weird" }), "owner", "an unknown value fails closed");
  function makeEnvWith(extra) { const { env } = makeEnv(extra); return env; }
  // default (owner): a Guest gets nothing
  let env = makeEnvWith({});
  await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
  let gDefault = await (await call(env, "GET", "/api/paragon-capacity")).json();
  assert.deepEqual(gDefault.volumes, []); assert.equal(gDefault.visible, false);
  // everyone (only when set on purpose)
  env = makeEnvWith({ PARAGON_CAPACITY_VISIBILITY: "everyone" });
  await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
  assert.equal((await (await call(env, "GET", "/api/paragon-capacity")).json()).volumes.length, 3);
  // members
  env = makeEnvWith({ PARAGON_CAPACITY_VISIBILITY: "members" });
  await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
  let g = await (await call(env, "GET", "/api/paragon-capacity")).json();
  assert.deepEqual(g.volumes, []); assert.equal(g.visible, false);
  const unpaid = await addSession(env.DB.__self || DBREF, "discord-unpaid");
  g = await (await call(env, "GET", "/api/paragon-capacity", { tok: unpaid })).json();
  assert.deepEqual(g.volumes, [], "signed in but unpaid stays a Guest");
});

test("visibility members/owner with paid Member and owner sessions", async () => {
  for (const vis of ["members", "owner"]) {
    const { db, env } = makeEnv({ PARAGON_CAPACITY_VISIBILITY: vis });
    db.exec("CREATE TABLE IF NOT EXISTS member_billing (member_key TEXT PRIMARY KEY, stripe_customer_id TEXT, stripe_subscription_id TEXT, status TEXT, price_id TEXT, created_at TEXT, updated_at TEXT)");
    await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
    const ownerTok = await addSession(db, OWNER_DISCORD_ID);
    const gOwner = await (await call(env, "GET", "/api/paragon-capacity", { tok: ownerTok })).json();
    assert.equal(gOwner.volumes.length, 3, vis + ": owner sees");
    const guest = await (await call(env, "GET", "/api/paragon-capacity")).json();
    assert.deepEqual(guest.volumes, [], vis + ": guest does not");
  }
});

test("OPTIONS preflight on the read route still answers CORS", async () => {
  const { env } = makeEnv();
  const r = await call(env, "OPTIONS", "/api/paragon-capacity");
  assert.equal(r.status, 204);
  assert.equal((await call(env, "GET", "/internal/paragon-capacity")).status, 405);
});

test("Knight 2026-12-28: default owner-only; Guest and signed-in non-owner get no sizes, owner gets them; wrangler.toml sets owner", async () => {
  const { db, env } = makeEnv();
  await call(env, "POST", "/internal/paragon-capacity", { body: report(), key: KEY });
  const guest = await (await call(env, "GET", "/api/paragon-capacity")).json();
  assert.deepEqual(guest.volumes, []); assert.equal(guest.visible, false);
  const memberTok = await addSession(db, "member-456");
  const member = await (await call(env, "GET", "/api/paragon-capacity", { tok: memberTok })).json();
  assert.deepEqual(member.volumes, [], "a signed-in non-owner does not see sizes");
  const ownerTok = await addSession(db, OWNER_DISCORD_ID);
  const owner = await (await call(env, "GET", "/api/paragon-capacity", { tok: ownerTok })).json();
  assert.equal(owner.volumes.length, 3, "the owner sees the sizes");
  const toml = readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8");
  assert.match(toml, /^PARAGON_CAPACITY_VISIBILITY = "owner"$/m);
});
