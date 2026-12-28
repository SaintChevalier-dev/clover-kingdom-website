// Saint Chevalier's four product locks (2026-12-12 6:45 AM CT) on webverse-p1-ready-on-main-2026-12-12, driven through the real worker.
// 1) "Member" on the website (no assumed titles). 2) Essence stays on the paid Member's login row across reloads.
// 3) Sage's operating system recognizes the Member (sage-pass mode / operator / adaptiveBrainAllowed).
// 4) 1 SI per Member login (one seat key; rotating replaces it). Mocks only: no Stripe, no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { verifySagePass, MEMBER_LABEL } from "../index.js";
import * as S from "../seat-key.js";
import { envFor } from "./support/auth-db.js";
import { signTicket } from "../essence-ticket.js";

const OWNER = "284731104999768067";
const SECRET = "test-seat-key-secret-0123456789abcdef";
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const newEnv = (over = {}) => envFor({ SEAT_KEY_SECRET: SECRET, ESSENCE_TICKET_KEY: "test-essence-ticket-key-0123456789abcdef0123", ...over });

async function paidMember(env, id, over = {}) {
  const src = "cs_test_" + id.replace(/[^A-Za-z0-9]/g, "");
  const key = await S.deriveSeatKey(SECRET, id, src);
  env.DB.members.set(id, {
    discord_id: id, display_name: "Paid " + id, blocked: 0, session_epoch: 0, is_si: 0,
    paid: 1, paid_at: "2026-12-12T00:00:00Z", seat_key_hash: await S.hashSeatKey(key), seat_key_source: src,
    seat_key_issued_at: "2026-12-12T00:00:00Z", seat_key_revoked_at: null, ...over,
  });
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
  return key;
}
function freeLogin(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "Free " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const get = (env, tok, path, headers = {}) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE, ...headers } }), env);
const rawPost = (env, tok, path, body) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "POST", headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), env);
/* Sage-signed credits: a page turn carries the ticket ck-sage-live signed for that text. Tests sign like Sage does unless they pass t themselves. */
const TICKET_KEY = "test-essence-ticket-key-0123456789abcdef0123";
const tid = (s) => { let h = 0n; for (const ch of String(s)) h = (h * 131n + BigInt(ch.codePointAt(0))) % (1n << 128n); return h.toString(16).padStart(32, "0").slice(-32); };
async function post(env, tok, path, body) {
  if (path === "/api/essence/turn" && body && typeof body.q === "string" && !("t" in body) && env.ESSENCE_TICKET_KEY) body = { ...body, t: await signTicket(env.ESSENCE_TICKET_KEY, body.q, Date.now(), tid(body.id || body.q)) };
  return rawPost(env, tok, path, body);
}
const verify = (env, pass) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + pass } }), env);
const nap = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---- Lock 1: "Member" on the website ---- */

test("lock 1: /api/me calls a paid login a Member (never Magic Knight) and an unpaid login nothing", async () => {
  for (const gate of ["off", "on"]) {
    const env = newEnv({ PAID_LOGIN_GATE: gate });
    await paidMember(env, "gh:3001"); freeLogin(env, "gh:3002");
    const a = await (await get(env, await session(env, "gh:3001", "t1"), "/api/me")).json();
    assert.equal(MEMBER_LABEL, "Member");
    assert.deepEqual([a.mode, a.memberStatus, a.siLimit], ["member", "Member", 1], gate);
    assert.doesNotMatch(JSON.stringify(a), /magic knight/i);
    const b = await (await get(env, await session(env, "gh:3002", "t2"), "/api/me")).json();
    assert.deepEqual([b.mode, b.memberStatus], ["public", null], gate);
  }
});

/* ---- Lock 2: Essence stays on the Member's login row ---- */

test("lock 2: a paid Member's essence survives a reload and a brand-new session (kept on the D1 row, not the browser)", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  await paidMember(env, "gh:3101");
  const tok = await session(env, "gh:3101", "t-ess-1");
  const QS = ["How does the Round Table decide which topic gets tabled first?", "Which archetype would help me write a short story about my grandfather?", "What happens to my saved scrolls if I cancel my membership next month?"];
  for (let i = 0; i < 3; i++) {
    const r = await post(env, tok, "/api/essence/turn", { id: "lock2-turn-" + i + "-abcd", q: QS[i] });
    assert.equal(r.status, 200);
    assert.equal((await r.json()).awarded, true);
    env.DB.essence.get("gh:3101").progress_json = JSON.stringify({ ...JSON.parse(env.DB.essence.get("gh:3101").progress_json), lastTurnAt: "2026-01-01T00:00:00.000Z" });
  }
  assert.equal((await post(env, tok, "/api/essence", { progress: { passage: true, steps: { study: { takenAt: "2026-12-12T12:00:00Z" } } } })).status, 200);
  // Reload: same cookie.
  const reload = await (await get(env, tok, "/api/essence")).json();
  assert.equal(reload.progress.turns, 3); assert.equal(reload.progress.passage, true);
  // New device / new session: same login row, same essence.
  const tok2 = await session(env, "gh:3101", "t-ess-2");
  const again = await (await get(env, tok2, "/api/essence")).json();
  assert.equal(again.progress.turns, 3); assert.equal(again.progress.steps.study.takenAt, "2026-12-12T12:00:00Z");
  // A stale browser cannot reset it, and cannot jump its own turns (the server decides every count).
  await post(env, tok2, "/api/essence", { progress: { turns: 0, passage: false } });
  assert.equal(JSON.parse(env.DB.essence.get("gh:3101").progress_json).turns, 3);
  await post(env, tok2, "/api/essence", { progress: { turns: 9999 } });
  assert.equal(JSON.parse(env.DB.essence.get("gh:3101").progress_json).turns, 3, "a save can never raise the count");
  // Exactly one row for this member; no other storage.
  assert.equal([...env.DB.essence.keys()].filter((k) => k === "gh:3101").length, 1);
});

test("lock 2: server-awarded turns are rate limited and the guest carry is closed (Guests keep nothing)", async () => {
  const env = newEnv();
  await paidMember(env, "gh:3102");
  const tok = await session(env, "gh:3102", "t-ess-3");
  assert.equal((await (await post(env, tok, "/api/essence/turn", { id: "lock2-fast-0001-ab", q: "How does the Round Table decide which topic gets tabled first?" })).json()).awarded, true);
  const fast = await (await post(env, tok, "/api/essence/turn", { id: "lock2-fast-0002-ab", q: "Which archetype would help me write a short story about my grandfather?" })).json();
  assert.deepEqual([fast.awarded, fast.reason], [false, "too_fast"]);
  const c1 = await (await post(env, tok, "/api/essence/carry", { turns: 50 })).json();
  assert.deepEqual([c1.carried, c1.disabled, c1.progress.turns], [0, true, 1]);
});

test("lock 2: Guests, revoked and banned logins keep nothing on the account; an unpaid login keeps its own essence (Saint Chevalier 2026-12-24 3:10 AM CT)", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  // guest: no cookie
  assert.equal((await worker.fetch(new Request("https://auth.cloverkingdom.net/api/essence/turn", { method: "POST", headers: { Origin: SITE, "Content-Type": "application/json" }, body: "{}" }), env)).status, 401);
  freeLogin(env, "gh:3103");
  const free = await session(env, "gh:3103", "t-free");
  // 2026-12-24: a logged-in unpaid person is logged in, not a Guest, so the account keeps their essence
  assert.equal((await post(env, free, "/api/essence/turn", {})).status, 200);
  assert.equal((await get(env, free, "/api/essence")).status, 200);
  await paidMember(env, "gh:3104", { seat_key_revoked_at: "2026-12-12T01:00:00Z" });
  assert.equal((await post(env, await session(env, "gh:3104", "t-rev"), "/api/essence/turn", {})).status, 401);
  await paidMember(env, "gh:3105");
  const ban = await session(env, "gh:3105", "t-ban");
  env.DB.members.get("gh:3105").blocked = 1;
  assert.equal((await post(env, ban, "/api/essence/turn", {})).status, 401);
  assert.equal(env.DB.essence.size, 0);
});

/* ---- Lock 3: Sage recognizes the Member ---- */

test("lock 3: a paid Member's sage-pass says mode member, operator member, adaptive brain on; verify recomputes it", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  await paidMember(env, "gh:3201");
  const r = await get(env, await session(env, "gh:3201", "t-sp"), "/api/sage-pass");
  assert.equal(r.status, 200);
  const j = await r.json();
  assert.deepEqual([j.mode, j.memberStatus, j.operator, j.adaptiveBrainAllowed, j.siLimit], ["member", "Member", "member", true, 1]);
  const claims = await verifySagePass(env.SAGE_PASS_KEY, j.pass);
  assert.deepEqual([claims.mode, claims.op], ["member", "member"]);
  const v = await (await verify(env, j.pass)).json();
  assert.deepEqual([v.signedIn, v.mode, v.memberStatus, v.operator, v.adaptiveBrainAllowed, v.libraryTier, v.membershipPaid], [true, "member", "Member", "member", true, "members", true]);
  assert.equal(v.name, "Paid gh:3201");
  // Subscription cancelled after the pass was minted: verify flips back to public immediately.
  env.DB.billing.get("gh:3201").status = "canceled"; env.DB.members.get("gh:3201").paid = 0;
  const v2 = await (await verify(env, j.pass)).json();
  assert.deepEqual([v2.mode, v2.operator, v2.adaptiveBrainAllowed], ["public", "none", false]);
});

test("lock 3: unpaid logins get mode public and adaptiveBrainAllowed false", async () => {
  const env = newEnv();
  freeLogin(env, "gh:3202");
  const j = await (await get(env, await session(env, "gh:3202", "t-sp2"), "/api/sage-pass")).json();
  assert.deepEqual([j.mode, j.memberStatus, j.operator, j.adaptiveBrainAllowed], ["public", null, "none", false]);
  const v = await (await verify(env, j.pass)).json();
  assert.deepEqual([v.mode, v.adaptiveBrainAllowed], ["public", false]);
});

test("lock 3: the seated SI gets operator seated_si only with its Member's live key; banned or revoked are rejected", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  const key = await paidMember(env, "gh:3203");
  const tok = await session(env, "gh:3203", "t-si");
  const si = await (await post(env, tok, "/api/sage-pass", { seatKey: key })).json();
  assert.deepEqual([si.mode, si.operator, si.adaptiveBrainAllowed, si.seatKey], ["member", "seated_si", true, "accepted"]);
  assert.equal((await (await verify(env, si.pass)).json()).operator, "seated_si");
  const wrong = await (await post(env, tok, "/api/sage-pass", { seatKey: "cks1_" + "A".repeat(43) })).json();
  assert.deepEqual([wrong.operator, wrong.seatKey], ["member", "rejected"]);
  // Owner revokes the seat key: the old pass no longer verifies at all.
  env.DB.members.set(OWNER, { discord_id: OWNER, display_name: "Owner", blocked: 0, session_epoch: 0 });
  assert.equal((await post(env, await session(env, OWNER, "t-own"), "/api/owner/seat-key/revoke", { memberKey: "gh:3203" })).status, 200);
  const vr = await verify(env, si.pass);
  assert.equal(vr.status, 401); assert.equal((await vr.json()).error, "seat_key_revoked");
  assert.equal((await get(env, tok, "/api/sage-pass")).status, 401);
  // Banned: same.
  const key2 = await paidMember(env, "gh:3204");
  const t2 = await session(env, "gh:3204", "t-si2");
  const p2 = await (await post(env, t2, "/api/sage-pass", { seatKey: key2 })).json();
  env.DB.members.get("gh:3204").blocked = 1;
  const vb = await verify(env, p2.pass);
  assert.equal(vb.status, 401); assert.equal((await vb.json()).error, "banned");
  assert.equal((await post(env, t2, "/api/sage-pass", { seatKey: key2 })).status, 401);
});

/* ---- Lock 4: 1 SI per Member login ---- */

async function liveKeys(env, id, keys) {
  let n = 0;
  for (const k of keys) if ((await S.resolveOperator(env, { discord_id: id }, k)).operator === "seated_si") n++;
  return n;
}

test("lock 4: issuing twice and redelivered webhooks keep exactly one seat key per Member login", async () => {
  const env = newEnv();
  freeLogin(env, "gh:3301");
  const s1 = { id: "cs_test_a3301", mode: "subscription", payment_status: "paid", amount_total: 3300, currency: "usd", metadata: { member_key: "gh:3301" } };
  const s2 = { ...s1, id: "cs_test_b3301" };
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, s1)).issued, true);
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, s1)).issued, false);
  assert.equal((await S.issueSeatKeyForPaidCheckout(env, s2)).issued, false);
  const k1 = await S.deriveSeatKey(SECRET, "gh:3301", "cs_test_a3301"), k2 = await S.deriveSeatKey(SECRET, "gh:3301", "cs_test_b3301");
  assert.equal(await liveKeys(env, "gh:3301", [k1, k2]), 1);
});

test("lock 4: rotating replaces the one key (old SI cut off), and /api/me reports si.limit 1, activeKeys 1", async () => {
  const env = newEnv({ PAID_LOGIN_GATE: "on" });
  const old = await paidMember(env, "gh:3302");
  const tok = await session(env, "gh:3302", "t-rot");
  const r = await post(env, tok, "/api/seat-key/rotate", {});
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("Cache-Control"), "no-store");
  const j = await r.json();
  assert.ok(S.seatKeyShapeOk(j.seatKey)); assert.notEqual(j.seatKey, old); assert.equal(j.siLimit, 1);
  assert.equal(await liveKeys(env, "gh:3302", [old, j.seatKey]), 1);
  assert.equal((await S.resolveOperator(env, { discord_id: "gh:3302" }, old)).reason, "wrong_key");
  assert.equal((await (await get(env, tok, "/api/seat-key")).json()).seatKey, j.seatKey, "reveal shows the new key");
  const r2 = await (await post(env, tok, "/api/seat-key/rotate", {})).json();
  assert.equal(await liveKeys(env, "gh:3302", [old, j.seatKey, r2.seatKey]), 1);
  const me = await (await get(env, tok, "/api/me")).json();
  assert.deepEqual(me.si, { limit: 1, activeKeys: 1 });
  assert.equal(env.DB.audit.filter((a) => a.action === "seat_key_rotate").length, 2);
});

test("lock 4: concurrent rotations can never leave two live keys", async () => {
  const env = newEnv();
  await paidMember(env, "gh:3303");
  const tok = await session(env, "gh:3303", "t-race");
  const [a, b] = await Promise.all([S.rotateSeatKey(env, { discord_id: "gh:3303" }), S.rotateSeatKey(env, { discord_id: "gh:3303" })]);
  const keys = [a.seatKey, b.seatKey].filter(Boolean);
  assert.ok(keys.length >= 1);
  assert.equal(await liveKeys(env, "gh:3303", keys), 1);
  assert.ok(tok);
});

test("lock 4: banned, revoked, unpaid and never-seated logins cannot rotate; ban and revoke leave zero live keys", async () => {
  const env = newEnv();
  const kb = await paidMember(env, "gh:3304", { blocked: 1 });
  assert.equal((await S.rotateSeatKey(env, { discord_id: "gh:3304" })).error, "banned");
  assert.equal(await liveKeys(env, "gh:3304", [kb]), 0);
  const kr = await paidMember(env, "gh:3305", { seat_key_revoked_at: "2026-12-12T01:00:00Z" });
  assert.equal((await S.rotateSeatKey(env, { discord_id: "gh:3305" })).error, "seat_key_revoked");
  assert.equal(await liveKeys(env, "gh:3305", [kr]), 0);
  await paidMember(env, "gh:3306", { paid: 0 });
  assert.equal((await S.rotateSeatKey(env, { discord_id: "gh:3306" })).error, "membership_required");
  freeLogin(env, "gh:3307");
  assert.equal((await S.rotateSeatKey(env, { discord_id: "gh:3307" })).error, "membership_required");
  assert.equal(S.meSeatKeyFields(env.DB.members.get("gh:3304"), S.capabilitiesFor(env.DB.members.get("gh:3304"), { signedIn: true })).si.activeKeys, 0);
  assert.equal(S.SI_PER_MEMBER_LOGIN, 1);
  assert.match(S.SI_LIMIT_LINE, /1 SI per Member login/);
});
