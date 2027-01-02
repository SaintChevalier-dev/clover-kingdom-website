// The Vault (DRAGON's room) door: one-person sessions and the owner-only flag log (draft 2026-12-31).
// Real in-memory SQLite with the migrations as written. No network, no live D1. All ids are test-only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { verifyFlagChain, readFlags, flagContent, sha256Hex, GENESIS_HASH } from "../vault.js";
import { OWNER_DISCORD_ID } from "../owner-keys.js";

const migDir = new URL("../migrations/", import.meta.url);
const SITE = "https://cloverkingdom.net";
const AUTH = "https://auth.cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function d1(db, state) {
  return { prepare(sql) { let binds = []; const st = {
    bind(...a) { binds = a.map((v) => (v === undefined ? null : v)); return st; },
    async first() { if (state.failVault && /vault_/.test(sql)) throw new Error("D1_ERROR: network connection lost"); return db.prepare(sql).get(...binds) || null; },
    async all() { if (state.failVault && /vault_/.test(sql)) throw new Error("D1_ERROR: network connection lost"); return { results: db.prepare(sql).all(...binds) }; },
    async run() { if (state.failVault && /vault_/.test(sql)) throw new Error("D1_ERROR: network connection lost"); const r = db.prepare(sql).run(...binds); return { meta: { changes: Number(r.changes) } }; } }; return st; } };
}

function makeEnv(extra = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec([
    "CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL)",
    "CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL, expires_at TEXT NOT NULL, revoked_at TEXT)",
    "CREATE TABLE audit_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_discord_id TEXT, action TEXT NOT NULL, detail TEXT)",
    "CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)",
    "CREATE TABLE member_aliases (alias_key TEXT PRIMARY KEY, member_key TEXT NOT NULL)",
  ].join(";\n"));
  for (const f of readdirSync(migDir).filter((f) => f.endsWith(".sql")).sort()) {
    try { db.exec(readFileSync(new URL(f, migDir), "utf8")); } catch (_) { /* migrations that need tables this test does not use */ }
  }
  const state = { failVault: false };
  const env = { DB: d1(db, state), SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, PAID_LOGIN_GATE: "off", VAULT_INVITES_ENABLED: "false",
    AUTH_LIMITER: { async limit() { return { success: true }; } }, ...extra };
  return { db, env, state };
}

async function login(db, id, { token = "tok_" + id + "_" + Math.random().toString(36).slice(2), expiresInMs = 3600e3, seat = true } = {}) {
  const t = new Date().toISOString();
  db.prepare("INSERT OR IGNORE INTO members (discord_id, display_name, last_verified_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, "Login", t, t, t);
  if (seat) { try { db.prepare("UPDATE members SET seat_key_hash = 'h' WHERE discord_id = ?").run(id); } catch (_) {} }
  db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, 0, ?, ?)").run(await sha256(token), id, t, new Date(Date.now() + expiresInMs).toISOString());
  return token;
}

async function call(env, method, path, { token, body, origin = SITE, headers = {} } = {}) {
  const h = { ...headers };
  if (token) h.Cookie = "__Host-ckw_session=" + token;
  if (method === "POST") { h.Origin = origin; h["Content-Type"] = "application/json"; }
  const res = await worker.fetch(new Request(AUTH + path, { method, headers: h, body: method === "POST" ? JSON.stringify(body || {}) : undefined }), env);
  let json = null; try { json = await res.clone().json(); } catch (_) {}
  return { status: res.status, json };
}
const flags = (db) => db.prepare("SELECT * FROM vault_flags ORDER BY id").all();
const activeVault = (db, id) => { const r = db.prepare("SELECT * FROM vault_sessions WHERE member_id = ?").get(id); return !!(r && !r.closed_at); };

test("migration 0042 creates the Vault tables, and the flag log refuses UPDATE and DELETE", () => {
  const { db } = makeEnv();
  db.prepare("INSERT INTO vault_flags (id, created_at, member_id, reason, path, kind, prev_hash, row_hash) VALUES (1, 't', 'm', 'r', '/p', 'flag', 'a', 'b')").run();
  assert.throws(() => db.exec("UPDATE vault_flags SET reason = 'x'"), /append-only/);
  assert.throws(() => db.exec("DELETE FROM vault_flags"), /append-only/);
});

test("first entry ok; the same login session can enter again and read state", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  const e = await call(env, "POST", "/api/vault/enter", { token: a });
  assert.equal(e.status, 200); assert.equal(e.json.open, true);
  assert.equal((await call(env, "POST", "/api/vault/enter", { token: a })).status, 200);
  const s = await call(env, "GET", "/api/vault/state", { token: a });
  assert.equal(s.status, 200); assert.equal(s.json.open, true);
  assert.equal(flags(db).length, 0);
  const l = await call(env, "POST", "/api/vault/leave", { token: a });
  assert.equal(l.status, 200);
  assert.equal(activeVault(db, "member_a"), false);
  assert.equal((await call(env, "GET", "/api/vault/state", { token: a })).json.open, false);
});

test("second concurrent login session for the same member is refused, flagged, and closes the active Vault session", async () => {
  const { db, env } = makeEnv();
  const a1 = await login(db, "member_a", { token: "a1" });
  const a2 = await login(db, "member_a", { token: "a2" });
  assert.equal((await call(env, "POST", "/api/vault/enter", { token: a1 })).status, 200);
  const e2 = await call(env, "POST", "/api/vault/enter", { token: a2 });
  assert.equal(e2.status, 403); assert.equal(e2.json.reason, "second_session");
  const f = flags(db);
  assert.equal(f.length, 1); assert.equal(f[0].reason, "second_session"); assert.equal(f[0].member_id, "member_a"); assert.equal(f[0].path, "/api/vault/enter");
  assert.equal(activeVault(db, "member_a"), false);
  // shut until the owner clears the flag
  assert.equal((await call(env, "POST", "/api/vault/enter", { token: a1 })).json.error, "vault_shut");
});

test("a Vault data read from a second login session is refused and flagged", async () => {
  const { db, env } = makeEnv();
  const a1 = await login(db, "member_a", { token: "a1" });
  const a2 = await login(db, "member_a", { token: "a2" });
  await call(env, "POST", "/api/vault/enter", { token: a1 });
  const r = await call(env, "GET", "/api/ess/me", { token: a2, headers: { "X-CKW-Room": "vault" } });
  assert.equal(r.status, 403); assert.equal(r.json.reason, "second_session");
  assert.equal(flags(db)[0].reason, "second_session");
});

test("Vault data reads need an entered Vault session; other pages' reads of the same routes are unchanged", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  const before = await call(env, "GET", "/api/ess/me", { token: a, headers: { "X-CKW-Room": "vault" } });
  assert.equal(before.status, 403); assert.equal(before.json.reason, "vault_not_entered");
  const other = await call(env, "GET", "/api/ess/me", { token: a });
  assert.notEqual(other.status, 403);
  await call(env, "POST", "/api/vault/enter", { token: a });
  const after = await call(env, "GET", "/api/ess/me", { token: a, headers: { "X-CKW-Room": "vault" } });
  assert.equal(after.status, 200);
});

test("cross-member read refused and flagged", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  await login(db, "member_b");
  await call(env, "POST", "/api/vault/enter", { token: a });
  const r = await call(env, "GET", "/api/vault/state?member=member_b", { token: a });
  assert.equal(r.status, 403); assert.equal(r.json.reason, "cross_member");
  assert.equal(flags(db)[0].reason, "cross_member");
  assert.equal(activeVault(db, "member_a"), false);
  const { db: db2, env: env2 } = makeEnv();
  const a2 = await login(db2, "member_a");
  await call(env2, "POST", "/api/vault/enter", { token: a2 });
  const r2 = await call(env2, "GET", "/api/cards/me?memberId=member_b", { token: a2, headers: { "X-CKW-Room": "vault" } });
  assert.equal(r2.status, 403); assert.equal(flags(db2)[0].reason, "cross_member");
  // asking for one's own id is fine
  const { db: db3, env: env3 } = makeEnv();
  const a3 = await login(db3, "member_a");
  assert.equal((await call(env3, "POST", "/api/vault/enter", { token: a3, body: { member: "member_a" } })).status, 200);
});

test("revoked seat key, expired session, and missing session are refused (and flagged when the member is known)", async () => {
  const { db, env } = makeEnv();
  const r = await login(db, "member_r", { token: "rv" });
  db.prepare("UPDATE members SET seat_key_revoked_at = ? WHERE discord_id = ?").run(new Date().toISOString(), "member_r");
  const rr = await call(env, "POST", "/api/vault/enter", { token: r });
  assert.equal(rr.status, 403); assert.equal(rr.json.reason, "seat_revoked");
  const x = await login(db, "member_x", { token: "ex", expiresInMs: -1000 });
  const xr = await call(env, "POST", "/api/vault/enter", { token: x });
  assert.equal(xr.status, 403); assert.equal(xr.json.reason, "seat_expired");
  const mr = await call(env, "POST", "/api/vault/enter", {});
  assert.equal(mr.status, 403); assert.equal(mr.json.reason, "seat_missing");
  const reasons = flags(db).map((f) => f.reason);
  assert.deepEqual(reasons, ["seat_revoked", "seat_expired", "seat_missing"]);
  assert.equal(flags(db)[2].member_id, null);
});

test("invite, share or visit tries are refused and flagged while VAULT_INVITES_ENABLED is false", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  await call(env, "POST", "/api/vault/enter", { token: a });
  const r = await call(env, "POST", "/api/vault/invite", { token: a, body: { member: "member_b" } });
  assert.equal(r.status, 403);
  assert.equal(flags(db)[0].reason, "invite_attempt");
  assert.equal(activeVault(db, "member_a"), false);
  const { db: d2, env: e2 } = makeEnv();
  const b = await login(d2, "member_a");
  assert.equal((await call(e2, "POST", "/api/vault/enter", { token: b, body: { invite: "member_b" } })).status, 403);
  assert.equal((await call(e2, "GET", "/api/vault/state?visit=member_b", { token: b })).status, 403);
  assert.deepEqual(flags(d2).map((f) => f.reason), ["invite_attempt", "invite_attempt"]);
  assert.match(readFileSync(new URL("../wrangler.toml", import.meta.url), "utf8"), /^VAULT_INVITES_ENABLED = "false"$/m);
});

test("shut until cleared; owner clear works; after the clear the member can enter again", async () => {
  const { db, env } = makeEnv();
  const a1 = await login(db, "member_a", { token: "a1" });
  const a2 = await login(db, "member_a", { token: "a2" });
  const owner = await login(db, OWNER_DISCORD_ID, { token: "owner" });
  await call(env, "POST", "/api/vault/enter", { token: a1 });
  await call(env, "POST", "/api/vault/enter", { token: a2 });
  const shut = await call(env, "POST", "/api/vault/enter", { token: a1 });
  assert.equal(shut.status, 403); assert.equal(shut.json.error, "vault_shut");
  const list = await call(env, "GET", "/api/vault/flags", { token: owner });
  assert.equal(list.status, 200); assert.equal(list.json.chain.ok, true);
  const id = list.json.flags.find((f) => f.reason === "second_session").id;
  const c = await call(env, "POST", "/api/vault/flags/" + id + "/clear", { token: owner });
  assert.equal(c.status, 200); assert.equal(c.json.cleared, id);
  const again = await call(env, "POST", "/api/vault/enter", { token: a1 });
  assert.equal(again.status, 200); assert.equal(again.json.open, true);
  const rows = flags(db);
  assert.equal(rows.at(-1).kind, "clear"); assert.equal(Number(rows.at(-1).clears_id), id);
});

test("non-owner cannot read or clear flags; signed out cannot either", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  const owner = await login(db, OWNER_DISCORD_ID, { token: "owner" });
  await call(env, "POST", "/api/vault/invite", { token: a });
  assert.equal((await call(env, "GET", "/api/vault/flags", { token: a })).status, 403);
  assert.equal((await call(env, "POST", "/api/vault/flags/1/clear", { token: a })).status, 403);
  assert.equal((await call(env, "GET", "/api/vault/flags", {})).status, 401);
  assert.equal((await call(env, "POST", "/api/vault/flags/1/clear", {})).status, 401);
  assert.equal(flags(db).filter((f) => f.kind === "clear").length, 0);
  assert.equal((await call(env, "GET", "/api/vault/flags", { token: owner })).status, 200);
});

test("hash chain verifies and detects edits, removals and reordering", async () => {
  const { db, env } = makeEnv();
  const a1 = await login(db, "member_a", { token: "a1" });
  const a2 = await login(db, "member_a", { token: "a2" });
  await call(env, "POST", "/api/vault/enter", { token: a1 });
  await call(env, "POST", "/api/vault/enter", { token: a2 });
  await call(env, "POST", "/api/vault/invite", { token: a1 });
  const rows = await readFlags(env);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].prev_hash, GENESIS_HASH);
  assert.equal(rows[0].row_hash, await sha256Hex(GENESIS_HASH + flagContent(rows[0])));
  assert.equal(rows[1].prev_hash, rows[0].row_hash);
  assert.deepEqual(await verifyFlagChain(rows), { ok: true, rows: 2, brokenAt: null });
  const edited = rows.map((r) => ({ ...r })); edited[0].reason = "nothing";
  assert.equal((await verifyFlagChain(edited)).ok, false);
  assert.equal((await verifyFlagChain(edited)).brokenAt, 1);
  assert.equal((await verifyFlagChain([rows[1]])).ok, false);
  assert.equal((await verifyFlagChain([rows[1], rows[0]])).ok, false);
});

test("a broken chain keeps every Vault shut", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  db.exec("DROP TRIGGER vault_flags_no_update");
  db.prepare("INSERT INTO vault_flags (id, created_at, member_id, reason, path, kind, prev_hash, row_hash) VALUES (1, 't', 'someone', 'x', '/p', 'flag', ?, 'bad')").run(GENESIS_HASH);
  const r = await call(env, "POST", "/api/vault/enter", { token: a });
  assert.equal(r.status, 403); assert.equal(r.json.reason, "flag_chain_broken");
});

test("DB error fails closed", async () => {
  const { db, env, state } = makeEnv();
  const a = await login(db, "member_a");
  assert.equal((await call(env, "POST", "/api/vault/enter", { token: a })).status, 200);
  state.failVault = true;
  const e = await call(env, "POST", "/api/vault/enter", { token: a });
  assert.equal(e.status, 403); assert.equal(e.json.open, false);
  assert.equal((await call(env, "GET", "/api/vault/state", { token: a })).status, 403);
  assert.equal((await call(env, "GET", "/api/ess/me", { token: a, headers: { "X-CKW-Room": "vault" } })).status, 403);
  const { env: env2, state: s2, db: db2 } = makeEnv();
  const b = await login(db2, "member_b");
  s2.failVault = true;
  assert.equal((await call(env2, "POST", "/api/vault/enter", { token: b })).status, 403);
});

test("writes to the door need the site Origin; nothing in the Vault routes moves money or grants seats", async () => {
  const { db, env } = makeEnv();
  const a = await login(db, "member_a");
  assert.equal((await call(env, "POST", "/api/vault/enter", { token: a, origin: "https://evil.example" })).status, 403);
  const src = readFileSync(new URL("../vault.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /stripe|seat_key_hash\s*=|INSERT INTO (ess_|member_billing|member_ranks)/i);
});
