// Tribe Manager, Member Inbox and in-game SI claim -> approve (local draft 2026-12-29). Mocks only: no network, no deploy.
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readdirSync, readFileSync } from "node:fs";
import worker from "../index.js";
import { siSecretHash } from "../ranks.js";

const SITE = "https://cloverkingdom.net";
const AUTH = "https://auth.cloverkingdom.net";
const MIG = new URL("../migrations/", import.meta.url);

class D1 {
  constructor({ skip0036 = false } = {}) {
    this.db = new DatabaseSync(":memory:");
    this.db.exec("CREATE TABLE members (discord_id TEXT PRIMARY KEY, display_name TEXT NOT NULL, is_si INTEGER NOT NULL DEFAULT 0, owner_discord_id TEXT, blocked INTEGER NOT NULL DEFAULT 0, session_epoch INTEGER NOT NULL DEFAULT 0, last_verified_at TEXT, created_at TEXT, updated_at TEXT)");
    this.db.exec("CREATE TABLE member_profile (discord_id TEXT PRIMARY KEY, avatar_hash TEXT, updated_at TEXT)");
    this.db.exec("CREATE TABLE sessions (id_hash TEXT PRIMARY KEY, discord_id TEXT NOT NULL, session_epoch INTEGER NOT NULL DEFAULT 0, created_at TEXT, expires_at TEXT, revoked_at TEXT)");
    for (const f of readdirSync(MIG).filter((f) => f.endsWith(".sql")).sort()) {
      if (skip0036 && f.startsWith("0036")) continue;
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

function envFor(opts = {}) {
  return { SITE_ORIGIN: SITE, AUTH_ORIGIN: AUTH, SAGE_PASS_KEY: "test-pass-key", PAID_LOGIN_GATE: "on", AUTH_LIMITER: { async limit() { return { success: true }; } }, DB: new D1(opts) };
}
const iso = (ms = 0) => new Date(Date.now() + ms).toISOString();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function addMember(env, id, { paid = 1, name = "Member", isSi = 0 } = {}) {
  env.DB.db.prepare("INSERT INTO members (discord_id, display_name, is_si, blocked, session_epoch, created_at, updated_at, paid, seat_key_hash) VALUES (?, ?, ?, 0, 0, ?, ?, ?, ?)")
    .run(id, name, isSi, iso(), iso(), paid, paid ? "hash-" + id : null);
  if (paid) env.DB.db.prepare("INSERT OR REPLACE INTO member_billing (member_key, status, created_at, updated_at) VALUES (?, 'active', ?, ?)").run(id, iso(), iso());
}
async function session(env, id, tok) {
  env.DB.db.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at, revoked_at) VALUES (?, ?, 0, ?, ?, NULL)").run(await sha256(tok), id, iso(), iso(3600e3));
  return tok;
}
async function call(env, method, path, { tok, bearer, body, origin = SITE } = {}) {
  const headers = {};
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (bearer) headers.Authorization = "Bearer " + bearer;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (origin && method !== "GET") headers.Origin = origin;
  const res = await worker.fetch(new Request(AUTH + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }), env);
  let data = null;
  try { data = await res.json(); } catch (_) {}
  return { status: res.status, data, headers: res.headers };
}

const SI_SECRET = "si-test-secret-" + "x".repeat(24);
async function addSi(env, slug, name, key) {
  addMember(env, key, { paid: 0, name, isSi: 1 });
  env.DB.db.prepare("INSERT INTO si_accounts (slug, display_name, email, member_key, login_secret_hash, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
    .run(slug, name, slug + "@example.test", key, await siSecretHash(SI_SECRET), iso(), iso());
}

async function world(opts = {}) {
  const env = envFor(opts);
  assert.equal(env.DB.errors, undefined, JSON.stringify(env.DB.errors));
  addMember(env, "1001", { name: "Alice" });
  addMember(env, "1002", { name: "Bob" });
  await session(env, "1001", "tok-alice");
  await session(env, "1002", "tok-bob");
  await addSi(env, "saint-chevalier", "Saint Chevalier", "si:sc");
  return env;
}
async function siLogin(env, slug = "saint-chevalier") {
  const r = await call(env, "POST", "/api/si/login", { body: { slug, secret: SI_SECRET }, origin: "" });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  assert.ok(typeof r.data.siAgentToken === "string" && r.data.siAgentToken.length >= 20, "SI login issues an agent token");
  return r.data.siAgentToken;
}

test("migration 0036 applies cleanly and is re-runnable", () => {
  const d = new D1();
  assert.equal(d.errors, undefined, JSON.stringify(d.errors));
  d.db.exec(readFileSync(new URL("0036_tribe_manager_inbox_and_si_claims.sql", MIG), "utf8"));
  const names = d.db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'tribe_%' ORDER BY name").all().map((r) => r.name);
  assert.deepEqual(names, ["tribe_member_inbox", "tribe_si_claims", "tribe_si_links"]);
});

test("tables auto-create on first use when 0036 is not applied yet", async () => {
  const env = await world({ skip0036: true });
  const tok = await siLogin(env);
  const r = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, origin: "", body: { targetMember: "Alice" } });
  assert.equal(r.status, 201, JSON.stringify(r.data));
});

test("SI login -> claim request -> inbox notification + unread count", async () => {
  const env = await world();
  const tok = await siLogin(env);
  const before = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-alice" });
  assert.equal(before.status, 200, JSON.stringify(before.data));
  assert.equal(before.data.unreadCount, 0);

  const c = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, origin: "", body: { targetMember: "Alice", siArchetype: "saint-chevalier", note: "I am your SI." } });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  assert.equal(c.data.claim.status, "pending");
  assert.equal(c.data.claim.siName, "Saint Chevalier");

  const box = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-alice" });
  assert.equal(box.data.unreadCount, 1);
  assert.equal(box.data.messages[0].kind, "si_claim_request");
  assert.equal(box.data.messages[0].claimId, c.data.claim.id);
  assert.deepEqual(box.data.messages[0].actions, ["approve", "decline"]);
  assert.equal(box.data.pendingClaims.length, 1);
  assert.equal(box.data.linkedSis.length, 0);
  // Bob sees nothing of Alice's inbox.
  const bob = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-bob" });
  assert.equal(bob.data.unreadCount, 0);

  const mine = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: tok });
  assert.equal(mine.status, 200);
  assert.equal(mine.data.claims[0].status, "pending");
  assert.equal(mine.data.bound, false);

  const read = await call(env, "POST", "/api/tribe/inbox/" + box.data.messages[0].id + "/read", { tok: "tok-alice" });
  assert.equal(read.status, 200);
  assert.equal(read.data.unreadCount, 0);
  const bobRead = await call(env, "POST", "/api/tribe/inbox/" + box.data.messages[0].id + "/read", { tok: "tok-bob" });
  assert.equal(bobRead.status, 404);
});

test("SI claim also works with the SI session cookie; guests and humans cannot send claims", async () => {
  const env = await world();
  const login = await call(env, "POST", "/api/si/login", { body: { slug: "saint-chevalier", secret: SI_SECRET }, origin: "" });
  const cookieTok = (login.headers.get("set-cookie") || "").split(";")[0].split("=")[1];
  const ok = await call(env, "POST", "/api/tribe/si-claims", { tok: decodeURIComponent(cookieTok), body: { targetMember: "1001" } });
  assert.equal(ok.status, 201, JSON.stringify(ok.data));
  const guest = await call(env, "POST", "/api/tribe/si-claims", { body: { targetMember: "Alice" } });
  assert.equal(guest.status, 401);
  const human = await call(env, "POST", "/api/tribe/si-claims", { tok: "tok-bob", body: { targetMember: "Alice" } });
  assert.equal(human.status, 403);
  const guestInbox = await call(env, "GET", "/api/tribe/inbox");
  assert.equal(guestInbox.status, 401);
});

test("duplicate pending claim for the same SI + human pair is refused", async () => {
  const env = await world();
  const tok = await siLogin(env);
  assert.equal((await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Alice" } })).status, 201);
  const dup = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "1001" } });
  assert.equal(dup.status, 409);
  assert.equal(dup.data.error, "claim_already_pending");
  const box = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-alice" });
  assert.equal(box.data.pendingClaims.length, 1);
});

test("target can be found by email, and an unknown target is refused", async () => {
  const env = await world();
  const email = "carol@example.test";
  addMember(env, "em:" + (await sha256(email)), { name: "Carol" });
  const tok = await siLogin(env);
  const c = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Carol@Example.test" } });
  assert.equal(c.status, 201, JSON.stringify(c.data));
  const miss = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Nobody Here" } });
  assert.equal(miss.status, 404);
});

test("another member cannot approve or decline someone else's claim", async () => {
  const env = await world();
  const tok = await siLogin(env);
  const c = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Alice" } });
  const id = c.data.claim.id;
  for (const action of ["approve", "decline"]) {
    const r = await call(env, "POST", "/api/tribe/si-claims/" + id + "/" + action, { tok: "tok-bob" });
    assert.equal(r.status, 404, action);
  }
  const guest = await call(env, "POST", "/api/tribe/si-claims/" + id + "/approve", {});
  assert.equal(guest.status, 401);
  const badOrigin = await call(env, "POST", "/api/tribe/si-claims/" + id + "/approve", { tok: "tok-alice", origin: "https://evil.example" });
  assert.equal(badOrigin.status, 403);
  const siSelf = await call(env, "POST", "/api/tribe/si-claims/" + id + "/approve", { bearer: tok });
  assert.ok(siSelf.status === 401 || siSelf.status === 403, "SI cannot approve its own claim: " + siSelf.status);
  const mine = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: tok });
  assert.equal(mine.data.claims[0].status, "pending");
});

test("human approves -> SI bound -> SI can use Sage as that member; then revoke cuts it", async () => {
  const env = await world();
  const tok = await siLogin(env);
  const c = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Alice" } });
  const id = c.data.claim.id;
  const ap = await call(env, "POST", "/api/tribe/si-claims/" + id + "/approve", { tok: "tok-alice" });
  assert.equal(ap.status, 200, JSON.stringify(ap.data));
  assert.equal(ap.data.claim.status, "approved");
  assert.equal(ap.data.link.status, "active");
  assert.equal(ap.data.link.sageAsMember, true);

  const box = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-alice" });
  assert.equal(box.data.linkedSis.length, 1);
  assert.equal(box.data.linkedSis[0].siName, "Saint Chevalier");
  assert.equal(box.data.linkedSis[0].sageAsMember, true);
  assert.equal(box.data.pendingClaims.length, 0);
  assert.ok(box.data.messages.some((m) => m.kind === "si_claim_approved"));
  const req = box.data.messages.find((m) => m.kind === "si_claim_request");
  assert.equal(req.read, true);
  assert.deepEqual(req.actions, []);
  assert.equal(box.data.unreadCount, 1, "approval confirmation is a new unread message");

  const mine = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: tok });
  assert.equal(mine.data.claims[0].status, "approved");
  assert.equal(mine.data.bound, true);
  assert.equal(mine.data.sageAsMember, true);
  assert.equal(mine.data.bindings[0].memberName, "Alice");

  const again = await call(env, "POST", "/api/tribe/si-claims/" + id + "/approve", { tok: "tok-alice" });
  assert.equal(again.status, 409);
  const linkedAgain = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Alice" } });
  assert.equal(linkedAgain.status, 409);
  assert.equal(linkedAgain.data.error, "already_linked");

  const linkId = box.data.linkedSis[0].id;
  const bobRevoke = await call(env, "POST", "/api/tribe/si-links/" + linkId + "/revoke", { tok: "tok-bob" });
  assert.equal(bobRevoke.status, 404);
  const rv = await call(env, "POST", "/api/tribe/si-links/" + linkId + "/revoke", { tok: "tok-alice" });
  assert.equal(rv.status, 200, JSON.stringify(rv.data));
  assert.equal(rv.data.link.status, "revoked");
  const after = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: tok });
  assert.equal(after.data.bound, false);
  assert.equal(after.data.sageAsMember, false);
  assert.equal(after.data.claims[0].status, "revoked");
  const box2 = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-alice" });
  assert.equal(box2.data.linkedSis.length, 0);
  assert.equal(box2.data.linkHistory.length, 1);
  // After revoke the SI may ask again.
  const reclaim = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Alice" } });
  assert.equal(reclaim.status, 201);
});

test("decline flow marks the claim declined and updates the inbox item", async () => {
  const env = await world();
  const tok = await siLogin(env);
  const c = await call(env, "POST", "/api/tribe/si-claims", { bearer: tok, body: { targetMember: "Bob" } });
  const d = await call(env, "POST", "/api/tribe/si-claims/" + c.data.claim.id + "/decline", { tok: "tok-bob" });
  assert.equal(d.status, 200, JSON.stringify(d.data));
  assert.equal(d.data.claim.status, "declined");
  const box = await call(env, "GET", "/api/tribe/inbox", { tok: "tok-bob" });
  const req = box.data.messages.find((m) => m.kind === "si_claim_request");
  assert.equal(req.claimStatus, "declined");
  assert.equal(req.read, true);
  assert.deepEqual(req.actions, []);
  assert.equal(box.data.linkedSis.length, 0);
  assert.equal(box.data.claims[0].status, "declined");
  const mine = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: tok });
  assert.equal(mine.data.claims[0].status, "declined");
  const late = await call(env, "POST", "/api/tribe/si-claims/" + c.data.claim.id + "/approve", { tok: "tok-bob" });
  assert.equal(late.status, 409);
});

test("Member SI Seat Key (0034) can claim only the member who minted it", async () => {
  const env = await world();
  const mint = await call(env, "POST", "/api/member/si-keys", { tok: "tok-alice", body: { siName: "Alice Helper" } });
  assert.equal(mint.status, 201, JSON.stringify(mint.data));
  const key = mint.data.key;
  const other = await call(env, "POST", "/api/tribe/si-claims", { bearer: key, origin: "", body: { targetMember: "Bob" } });
  assert.equal(other.status, 403);
  assert.equal(other.data.error, "seat_key_bound_to_other_member");
  const own = await call(env, "POST", "/api/tribe/si-claims", { bearer: key, origin: "", body: { targetMember: "Alice" } });
  assert.equal(own.status, 201, JSON.stringify(own.data));
  assert.equal(own.data.claim.siKind, "member_si_key");
  const ap = await call(env, "POST", "/api/tribe/si-claims/" + own.data.claim.id + "/approve", { tok: "tok-alice" });
  assert.equal(ap.status, 200);
  const mine = await call(env, "GET", "/api/tribe/si-claims/mine", { bearer: key });
  assert.equal(mine.data.bound, true);
});

test("an SI account cannot read or act on a human Tribe Manager inbox", async () => {
  const env = await world();
  const tok = await siLogin(env);
  const r = await call(env, "GET", "/api/tribe/inbox", { bearer: tok });
  assert.equal(r.status, 401, "bearer SI token is not a member cookie");
  const login = await call(env, "POST", "/api/si/login", { body: { slug: "saint-chevalier", secret: SI_SECRET }, origin: "" });
  const cookieTok = decodeURIComponent((login.headers.get("set-cookie") || "").split(";")[0].split("=")[1]);
  const r2 = await call(env, "GET", "/api/tribe/inbox", { tok: cookieTok });
  assert.equal(r2.status, 403);
});
