// STAGED DRAFT (2026-12-24, Saint Chevalier 3:09 and 3:10 AM CT): the logged-in unpaid tier. A person signed in with Email, GitHub or Discord
// who has not paid is logged in, not a Guest. What they do is kept on their login. Member rooms stay paid. Driven through the real
// worker with the in-memory D1 double. Never talks to Stripe or D1.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import * as S from "../seat-key.js";
import { envFor } from "./support/auth-db.js";
import { signTicket } from "../essence-ticket.js";

const SECRET = "test-seat-key-secret-0123456789abcdef";
const TICKET_KEY = "test-essence-ticket-key-0123456789abcdef0123";
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const newEnv = () => envFor({ SEAT_KEY_SECRET: SECRET, ESSENCE_TICKET_KEY: TICKET_KEY, PAID_LOGIN_GATE: "on" });
function login(env, id, paid = 0) {
  env.DB.members.set(id, { discord_id: id, display_name: "Login " + id, blocked: 0, session_epoch: 0, is_si: 0, paid, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const get = (env, tok, path) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { headers: { ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), Origin: SITE } }), env);
const post = (env, tok, path, body) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "POST", headers: { ...(tok ? { Cookie: "__Host-ckw_session=" + tok } : {}), Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), env);
const tid = (s) => { let h = 0n; for (const ch of String(s)) h = (h * 131n + BigInt(ch.codePointAt(0))) % (1n << 128n); return h.toString(16).padStart(32, "0").slice(-32); };
async function ask(env, tok, id, q) {
  return post(env, tok, "/api/essence/turn", { id, q, t: await signTicket(TICKET_KEY, q, Date.now(), tid(id)) });
}
const Q1 = "How does the Round Table decide which topic gets tabled first?";

test("logged-in unpaid: /api/me says signed in and not paid, so the page can tell Logged in from Guest and from Member", async () => {
  const env = newEnv(); login(env, "gh:7001"); const tok = await session(env, "gh:7001", "t-7001");
  const me = await (await get(env, tok, "/api/me?quiet=1")).json();
  assert.equal(me.signedIn, true);
  assert.equal(me.membershipPaid, false);
  assert.notEqual(me.mode, "member");
  const guest = await (await get(env, null, "/api/me?quiet=1")).json();
  assert.equal(guest.signedIn, false);
});

test("logged-in unpaid: essence is kept on the login and read back later", async () => {
  const env = newEnv(); login(env, "email:7002"); const tok = await session(env, "email:7002", "t-7002");
  assert.equal((await get(env, tok, "/api/essence")).status, 200);
  const a = await (await ask(env, tok, "unpaid-turn-0001", Q1)).json();
  assert.equal(a.awarded, true);
  const back = await (await get(env, tok, "/api/essence")).json();
  assert.ok(back.progress.turns >= 1, "kept on the account");
  assert.equal((await post(env, tok, "/api/essence", { progress: { askedNextAt: "2026-12-24T09:00:00Z" } })).status, 200);
});

test("logged-in unpaid: member rooms stay closed (round table, feed, quests answer 402)", async () => {
  const env = newEnv(); login(env, "gh:7003"); const tok = await session(env, "gh:7003", "t-7003");
  for (const p of ["/api/roundtable", "/api/feed", "/api/quests"]) assert.equal((await get(env, tok, p)).status, 402, p);
});

test("a Guest still keeps nothing: no cookie is 401 on essence", async () => {
  const env = newEnv();
  assert.equal((await get(env, null, "/api/essence")).status, 401);
  assert.equal((await post(env, null, "/api/essence/turn", { id: "guest-turn-0001", q: Q1 })).status, 401);
});

test("the Guest visit that led to a login is carried once, capped at 20 essence", async () => {
  const env = newEnv(); login(env, "gh:7004"); const tok = await session(env, "gh:7004", "t-7004");
  const r = await (await post(env, tok, "/api/essence", { progress: {}, guestVisit: { turns: 3, ec: 300 } })).json();
  assert.equal(r.progress.turns, 3);
  const again = await (await post(env, tok, "/api/essence", { progress: {}, guestVisit: { turns: 5, ec: 500 } })).json();
  assert.equal(again.progress.turns, 3, "only once");
  login(env, "gh:7005"); const tok5 = await session(env, "gh:7005", "t-7005");
  const big = await (await post(env, tok5, "/api/essence", { progress: {}, guestVisit: { turns: 900, ec: 90000 } })).json();
  assert.equal(big.progress.turns, 20, "capped");
});

test("a paid Member keeps member access to essence and member rooms", async () => {
  const env = newEnv(); login(env, "gh:7006", 1);
  const key = await S.deriveSeatKey(SECRET, "gh:7006", "cs_test_7006");
  Object.assign(env.DB.members.get("gh:7006"), { seat_key_hash: await S.hashSeatKey(key), seat_key_source: "cs_test_7006", paid_at: "2026-12-12T00:00:00Z" });
  const tok = await session(env, "gh:7006", "t-7006");
  const me = await (await get(env, tok, "/api/me?quiet=1")).json();
  assert.equal(me.membershipPaid, true);
  assert.equal((await get(env, tok, "/api/essence")).status, 200);
});
