// VRA-72 (2026-12-29): Owner $0 login allowlist + Member external-AI room bridge.
// Real SQLite (node:sqlite) behind a small D1-shaped wrapper, with every ckw-auth migration applied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "../index.js";
import { isOwnerKey, bindOwnerEnv, ownerKeysFromEnv } from "../owner-keys.js";
import { checkSiName, sha256 } from "../si-bridge.js";

const SITE = "https://cloverkingdom.net";
const AUTH = "https://auth.cloverkingdom.net";
const MIG = new URL("../migrations/", import.meta.url);

class D1 {
  constructor() {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT, created_at TEXT, updated_at TEXT)");
    this.db.exec("CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)");
    this.db.exec("CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT, expires_at TEXT, revoked_at TEXT)");
    for (const f of readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()) {
      try { this.db.exec(readFileSync(new URL(f, MIG), "utf8")); } catch (e) { this.errors = (this.errors || []).concat(f + ": " + e.message); }
    }
  }
  prepare(sql) {
    const db = this.db;
    let args = [];
    const stmt = {
      bind(...a) { args = a.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v)); return stmt; },
      async first() { const r = db.prepare(sql).get(...args); return r === undefined ? null : { ...r }; },
      async all() { return { results: db.prepare(sql).all(...args).map((r) => ({ ...r })), success: true }; },
      async run() { const r = db.prepare(sql).run(...args); return { success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } }; },
    };
    return stmt;
  }
}

function envFor(over = {}) {
  return {
    SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, SAGE_PASS_KEY: "test-pass-key", PAID_LOGIN_GATE: "on",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    DB: new D1(), ...over,
  };
}

const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
function addMember(env, id, { paid = 0, blocked = 0, seatRevoked = null, name = "M" } = {}) {
  env.DB.db.prepare("INSERT INTO members (discord_id, display_name, is_si, blocked, session_epoch, created_at, updated_at, paid, seat_key_hash, seat_key_revoked_at) VALUES (?, ?, 0, ?, 0, ?, ?, ?, ?, ?)")
    .run(id, name, blocked, iso(), iso(), paid, paid ? "hash-" + id : null, seatRevoked);
}
function setBilling(env, id, status) {
  env.DB.db.prepare("INSERT OR REPLACE INTO member_billing (member_key, status, created_at, updated_at) VALUES (?, ?, ?, ?)").run(id, status, iso(), iso());
}
async function session(env, id, tok) {
  env.DB.db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at, revoked_at) VALUES (?, ?, 0, ?, ?, NULL)").run(await sha256(tok), id, iso(), iso(3600e3));
  return tok;
}
async function revokeMembership(env, id) {
  env.DB.db.prepare("INSERT INTO member_revocations (member_key, member_key_hash, action, reason, at, by_member_key) VALUES (?, ?, 'revoke', 'test', ?, 'knight')").run(id, await sha256(id), iso());
}
const cookie = (tok) => ({ Cookie: "__Host-ckw_session=" + tok, Origin: SITE });
async function call(env, method, path, { tok, bearer, body, origin = SITE } = {}) {
  const headers = {};
  if (tok) Object.assign(headers, cookie(tok));
  if (bearer) headers.Authorization = "Bearer " + bearer;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin && method !== "GET") headers.Origin = origin;
  const res = await worker.fetch(new Request(AUTH + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data };
}

const OWNER_DISCORD = "284731104999768067";
const OWNER_EMAIL = "em:P5JDpfDYudLT3VwMQmM5ViotuE8P9lFAOWBugth7sV0";
const OWNER_GITHUB = "gh:223178989";

// ---------------- Owner $0 login ----------------
test("migrations apply cleanly in SQLite (incl. 0034)", () => {
  const d = new D1();
  assert.equal(d.errors, undefined, JSON.stringify(d.errors));
});

for (const [label, key] of [["Discord", OWNER_DISCORD], ["email", OWNER_EMAIL], ["GitHub", OWNER_GITHUB]]) {
  test("owner $0 login via " + label + ": owner + member access with no Stripe subscription (paid gate on)", async () => {
    const env = envFor();
    addMember(env, key, { paid: 0 });
    const tok = await session(env, key, "tok-" + label);
    const me = await call(env, "GET", "/api/me", { tok });
    assert.equal(me.status, 200, JSON.stringify(me.data));
    assert.equal(me.data.isOwner, true);
    assert.equal(me.data.webverse, true, "Room 1 / Room 2 webverse open");
    const lib = await call(env, "GET", "/api/library-access", { tok });
    assert.equal(lib.data.libraryTier, "members");
    for (const p of ["/api/roundtable", "/api/feed", "/api/quests"]) {
      const r = await call(env, "GET", p, { tok });
      assert.notEqual(r.status, 402, p + " should not demand payment");
      assert.notEqual(r.status, 401, p);
      assert.notEqual(r.status, 403, p);
    }
    const pass = await call(env, "GET", "/api/sage-pass", { tok });
    assert.equal(pass.status, 200);
    assert.equal(pass.data.mode, "member");
  });
}

test("owner allowlist via Worker env: extra Discord, GitHub, email and X owner doors get $0 owner access", async () => {
  const env = envFor({ OWNER_DISCORD_IDS: "999000111222333444", OWNER_GITHUB_IDS: "55501", OWNER_EMAILS: "Owner.Alt@Example.com", OWNER_X_IDS: "777001" });
  const emailKey = "em:" + (await sha256("owner.alt@example.com"));
  const keys = await ownerKeysFromEnv(env);
  for (const k of ["999000111222333444", "gh:55501", emailKey, "x:777001"]) assert.ok(keys.has(k), k);
  for (const k of ["999000111222333444", "gh:55501", emailKey, "x:777001"]) {
    addMember(env, k, { paid: 0 });
    const tok = await session(env, k, "tok-" + k);
    const me = await call(env, "GET", "/api/me", { tok });
    assert.equal(me.status, 200, k);
    assert.equal(me.data.isOwner, true, k + " is owner");
    assert.equal(me.data.webverse, true, k + " webverse");
  }
  // A non-allowlisted login stays unpaid.
  addMember(env, "gh:55502", { paid: 0 });
  const other = await session(env, "gh:55502", "tok-other");
  const me2 = await call(env, "GET", "/api/me", { tok: other });
  assert.equal(me2.data.isOwner, false);
  assert.equal(me2.data.webverse, false);
});

test("owner allowlist does not leak between requests with different env", async () => {
  const a = envFor({ OWNER_X_IDS: "777001" });
  await bindOwnerEnv(a);
  assert.equal(isOwnerKey("x:777001"), true);
  await bindOwnerEnv(envFor());
  assert.equal(isOwnerKey("x:777001"), false);
  assert.equal(isOwnerKey(OWNER_DISCORD), true);
});

test("Knight revocation guard: an explicitly revoked owner door is refused even though it is the owner", async () => {
  const env = envFor();
  addMember(env, OWNER_GITHUB, { paid: 0 });
  const tok = await session(env, OWNER_GITHUB, "tok-rev-owner");
  assert.equal((await call(env, "GET", "/api/me", { tok })).status, 200);
  await revokeMembership(env, OWNER_GITHUB);
  const me = await call(env, "GET", "/api/me", { tok });
  assert.equal(me.status, 401, JSON.stringify(me.data));
});

test("Knight revocation guard: a revoked session and a blocked owner row are refused", async () => {
  const env = envFor();
  addMember(env, OWNER_DISCORD, { paid: 0 });
  const tok = await session(env, OWNER_DISCORD, "tok-sess-rev");
  env.DB.db.prepare("UPDATE sessions SET revoked_at = ? WHERE discord_id = ?").run(iso(), OWNER_DISCORD);
  assert.equal((await call(env, "GET", "/api/me", { tok })).status, 401);
  const env2 = envFor();
  addMember(env2, OWNER_EMAIL, { paid: 0, blocked: 1 });
  const tok2 = await session(env2, OWNER_EMAIL, "tok-blocked");
  assert.equal((await call(env2, "GET", "/api/me", { tok: tok2 })).status, 401);
});

test("Knight revocation guard: env-allowlisted owner door obeys revocation too", async () => {
  const env = envFor({ OWNER_X_IDS: "777001" });
  addMember(env, "x:777001");
  const tok = await session(env, "x:777001", "tok-x");
  assert.equal((await call(env, "GET", "/api/me", { tok })).data.isOwner, true);
  await revokeMembership(env, "x:777001");
  assert.equal((await call(env, "GET", "/api/me", { tok })).status, 401);
});

// ---------------- Member SI Seat Keys ----------------
async function paidMember(env, id, tok) {
  addMember(env, id, { paid: 1 });
  setBilling(env, id, "active");
  return session(env, id, tok);
}

test("member mints an SI Seat Key: plaintext returned once, only the SHA-256 hash stored", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:1001", "m1");
  const r = await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova", allowedRooms: ["room1", "valhalla"] } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  assert.match(r.data.key, /^cksi_[A-Za-z0-9_-]{40,}$/);
  const row = env.DB.db.prepare("SELECT * FROM member_si_keys WHERE user_id = 'gh:1001'").get();
  assert.equal(row.key_hash, await sha256(r.data.key));
  assert.ok(!JSON.stringify(row).includes(r.data.key), "plaintext not stored");
  const list = await call(env, "GET", "/api/member/si-keys", { tok });
  assert.equal(list.status, 200);
  assert.equal(list.data.keys.length, 1);
  const s = JSON.stringify(list.data);
  assert.ok(!s.includes(r.data.key) && !s.includes(row.key_hash), "list never shows key or hash");
  assert.deepEqual(list.data.keys[0].allowedRooms, ["room1", "valhalla"]);
});

test("SI key minting: guests 401, unpaid logged-in 403, bad origin 403", async () => {
  const env = envFor();
  assert.equal((await call(env, "POST", "/api/member/si-keys", { body: { siName: "Nova" } })).status, 401);
  addMember(env, "gh:1002", { paid: 0 });
  const tok = await session(env, "gh:1002", "unpaid");
  assert.equal((await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } })).status, 403);
  const tok2 = await paidMember(env, "gh:1003", "paid3");
  assert.equal((await call(env, "POST", "/api/member/si-keys", { tok: tok2, body: { siName: "Nova" }, origin: "https://evil.example" })).status, 403);
});

test("impersonation block: Kingdom archetype names are refused", async () => {
  for (const n of ["Sage", "valhalla", "Saint Chevalier", "saintchevalier", "Wizard King", "Dragon", "Knight", "Healer", "TEK", "Deity", "Sage Bot", "ＶＡＬＨＡＬＬＡ"]) {
    assert.equal(checkSiName(n).ok, false, n);
  }
  for (const n of ["Nova", "My Helper", "Atlas-7"]) assert.equal(checkSiName(n).ok, true, n);
  const env = envFor();
  const tok = await paidMember(env, "gh:1004", "paid4");
  const r = await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Sage" } });
  assert.equal(r.status, 400);
  assert.equal(r.data.error, "si_name_reserved");
});

test("max 2 active keys; revoke frees a slot; a member cannot revoke another member's key", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:1005", "paid5");
  const a = await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } });
  const b = await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Orion" } });
  assert.equal(a.status, 201); assert.equal(b.status, 201);
  assert.equal((await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Lyra" } })).status, 409);
  const other = await paidMember(env, "gh:1006", "paid6");
  assert.equal((await call(env, "DELETE", "/api/member/si-keys/" + a.data.item.id, { tok: other })).status, 404);
  const d = await call(env, "DELETE", "/api/member/si-keys/" + a.data.item.id, { tok });
  assert.equal(d.status, 200);
  assert.equal((await call(env, "GET", "/api/room-bridge/room1/context", { bearer: a.data.key })).status, 401, "revoked key refused instantly");
  assert.equal((await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Lyra" } })).status, 201);
});

test("owner can mint a key at $0 and it carries owner rank but room scope only", async () => {
  const env = envFor();
  addMember(env, OWNER_DISCORD);
  const tok = await session(env, OWNER_DISCORD, "own-mint");
  const r = await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
  const c = await call(env, "GET", "/api/room-bridge/room1/context", { bearer: r.data.key });
  assert.equal(c.status, 200);
  assert.equal(c.data.you.rank, "owner");
  assert.equal(c.data.you.scope, "room read/post only");
});

// ---------------- Bridge ----------------
test("bridge: context read and attributed post work; topic is returned as the tabled topic", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:2001", "b1");
  const k = (await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } })).data.key;
  const p = await call(env, "POST", "/api/room-bridge/round-table/post", { bearer: k, body: { body: "Here is my research.", topic: "Room 2 maps" } });
  assert.equal(p.status, 201, JSON.stringify(p.data));
  assert.match(p.data.message.attribution, /^\[SI: Nova · Member M-[A-Z0-9]{6}\]$/);
  const c = await call(env, "GET", "/api/room-bridge/round-table/context", { bearer: k });
  assert.equal(c.status, 200);
  assert.equal(c.data.tabledTopic, "Room 2 maps");
  assert.equal(c.data.messages.length, 1);
  assert.equal(c.data.messages[0].body, "Here is my research.");
  assert.equal(c.data.you.rank, "member");
  const other = await call(env, "GET", "/api/room-bridge/valhalla/context", { bearer: k });
  assert.equal(other.data.messages.length, 0, "rooms are separate");
});

test("bridge: recorded MK# is used as the member badge", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:2002", "b2");
  env.DB.db.prepare("INSERT INTO ess_mk_map (mk, member_key, updated_at) VALUES ('MK0007', 'gh:2002', ?)").run(iso());
  const k = (await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } })).data.key;
  const p = await call(env, "POST", "/api/room-bridge/room1/post", { bearer: k, body: { body: "hi" } });
  assert.equal(p.data.message.attribution, "[SI: Nova · Member MK0007]");
});

test("bridge: room scope enforced, bad/missing key 401, length and rate limits", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:2003", "b3");
  const k = (await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova", allowedRooms: ["room1"] } })).data.key;
  assert.equal((await call(env, "GET", "/api/room-bridge/valhalla/context", { bearer: k })).status, 403);
  assert.equal((await call(env, "GET", "/api/room-bridge/room1/context")).status, 401);
  assert.equal((await call(env, "GET", "/api/room-bridge/room1/context", { bearer: "cksi_" + "x".repeat(43) })).status, 401);
  assert.equal((await call(env, "GET", "/api/room-bridge/dragon/context", { bearer: k })).status, 404);
  assert.equal((await call(env, "POST", "/api/room-bridge/room1/post", { bearer: k, body: { body: "a".repeat(1001) } })).status, 413);
  let last;
  for (let i = 0; i < 11; i++) last = await call(env, "POST", "/api/room-bridge/room1/post", { bearer: k, body: { body: "msg " + i } });
  assert.equal(last.status, 429);
});

test("bridge: key stops working the moment the member loses membership, is revoked, seat-key revoked, or blocked", async () => {
  for (const [label, cut] of [
    ["subscription canceled", (env, id) => setBilling(env, id, "canceled")],
    ["membership revoked", (env, id) => revokeMembership(env, id)],
    ["seat key revoked", (env, id) => env.DB.db.prepare("UPDATE members SET seat_key_revoked_at = ? WHERE discord_id = ?").run(iso(), id)],
    ["blocked", (env, id) => env.DB.db.prepare("UPDATE members SET blocked = 1 WHERE discord_id = ?").run(id)],
  ]) {
    const env = envFor();
    const id = "gh:3001";
    const tok = await paidMember(env, id, "c1");
    const k = (await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } })).data.key;
    assert.equal((await call(env, "GET", "/api/room-bridge/room1/context", { bearer: k })).status, 200, label + " before");
    cut(env, id);
    const c = await call(env, "GET", "/api/room-bridge/room1/context", { bearer: k });
    assert.ok(c.status === 403 || c.status === 401, label + " after: " + c.status);
    const p = await call(env, "POST", "/api/room-bridge/room1/post", { bearer: k, body: { body: "x" } });
    assert.ok(p.status === 403 || p.status === 401, label + " post after: " + p.status);
  }
});

test("bridge: strict isolation. SI key cannot read private Scrolls, billing, or reach member/admin/owner routes", async () => {
  const env = envFor();
  const tok = await paidMember(env, "gh:4001", "d1");
  const k = (await call(env, "POST", "/api/member/si-keys", { tok, body: { siName: "Nova" } })).data.key;
  env.DB.db.prepare("INSERT INTO round_table_scrolls (id, member_id, topic, turns_json, status, created_at, updated_at) VALUES ('s1', 'gh:4001', 'PRIVATE SCROLL TOPIC', '[]', 'open', ?, ?)").run(iso(), iso());
  const c = await call(env, "GET", "/api/room-bridge/round-table/context", { bearer: k });
  assert.ok(!JSON.stringify(c.data).includes("PRIVATE SCROLL TOPIC"));
  assert.ok(!JSON.stringify(c.data).includes("gh:4001"), "no raw login key leaked");
  for (const [m, p] of [["GET", "/api/round-table/scrolls"], ["GET", "/api/me"], ["GET", "/api/member/si-keys"], ["GET", "/api/billing/portal"], ["POST", "/api/owner/membership/revoke"], ["GET", "/api/owner/insights"], ["GET", "/api/feed"]]) {
    const r = await call(env, m, p, { bearer: k, body: m === "POST" ? {} : undefined });
    assert.ok(r.status === 401 || r.status === 403 || r.status === 404 || r.status === 405, m + " " + p + " -> " + r.status);
  }
  // Owner key does not elevate the bearer either.
  addMember(env, OWNER_DISCORD);
  const otok = await session(env, OWNER_DISCORD, "own-iso");
  const ok = (await call(env, "POST", "/api/member/si-keys", { tok: otok, body: { siName: "Nova" } })).data.key;
  const r = await call(env, "POST", "/api/owner/membership/revoke", { bearer: ok, body: {} });
  assert.ok(r.status === 401 || r.status === 403, "owner SI key cannot use owner routes: " + r.status);
});

test("bridge routes answer 503 before migration 0034 is applied", async () => {
  const env = envFor();
  env.DB.db.exec("DROP TABLE member_si_keys");
  const tok = await paidMember(env, "gh:5001", "e1");
  assert.equal((await call(env, "GET", "/api/member/si-keys", { tok })).status, 503);
});
