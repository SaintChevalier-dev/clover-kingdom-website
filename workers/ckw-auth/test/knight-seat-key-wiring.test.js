// Knight's three Phase 1 fixes on webverse-p1-ready-on-main-2026-12-12 (2026-12-12), driven through the real worker.
// Fix 1: ban label (resolveOperator / capabilitiesFor read blocked). Fix 2: a banned or revoked seat key beats an
// active paid $33 subscription on /api/me, /api/sage-pass and every member route. Fix 3: every test counted from
// workers/ckw-auth (npm test). Mocks only: no Stripe, no D1, no network.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { groupSeatKeyRevoked, mayIssueSession, RevocationCheckUnavailable } from "../index.js";
import { ownerRevoke, ownerUnrevoke } from "../revoke.js";
import { memberKeyHash } from "../revoke-state.js";
import { fulfillCheckoutSession, applySubscriptionEvent } from "../billing.js";
import * as S from "../seat-key.js";
import { isOwnerKey } from "../owner-keys.js";
import { envFor } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const SECRET = "test-seat-key-secret-0123456789abcdef";
const SITE = "https://cloverkingdom.net";
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

async function paidSeated(env, id, over = {}) {
  const key = await S.deriveSeatKey(SECRET, id, "cs_test_" + id.replace(/[^A-Za-z0-9]/g, ""));
  env.DB.members.set(id, {
    discord_id: id, display_name: "Paid " + id, blocked: 0, session_epoch: 0, is_si: 0,
    paid: 1, paid_at: "2026-12-12T00:00:00Z", seat_key_hash: await S.hashSeatKey(key),
    seat_key_source: "cs_test_" + id.replace(/[^A-Za-z0-9]/g, ""), seat_key_issued_at: "2026-12-12T00:00:00Z",
    seat_key_revoked_at: null, ...over,
  });
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id.length, stripe_subscription_id: "sub_" + id.length, status: "active", price_id: "price_test_33" });
  return key;
}
async function giveSession(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const get = (env, tok, path) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE } }), env);
const post = (env, tok, path, body) => worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method: "POST", headers: { Cookie: "__Host-ckw_session=" + tok, Origin: SITE, "Content-Type": "application/json" }, body: JSON.stringify(body || {}) }), env);
const newEnv = (over = {}) => envFor({ SEAT_KEY_SECRET: SECRET, ...over });
const MEMBER_GETS = ["/api/me", "/api/sage-pass", "/api/library-access", "/api/feed", "/api/roundtable", "/api/quests", "/api/essence", "/api/seat-key"];

/* ---- Fix 1: the ban label ---- */

test("fix 1: resolveOperator labels a banned row banned (operator none), even with its own valid seat key", async () => {
  const env = newEnv();
  const key = await paidSeated(env, "gh:2001", { blocked: 1 });
  const withKey = await S.resolveOperator(env, { discord_id: "gh:2001" }, key);
  assert.deepEqual([withKey.operator, withKey.seatKey, withKey.reason, withKey.banned], ["none", "rejected", "banned", true]);
  const noKey = await S.resolveOperator(env, { discord_id: "gh:2001" }, undefined);
  assert.deepEqual([noKey.operator, noKey.reason], ["none", "banned"]);
  const caps = S.capabilitiesFor(env.DB.members.get("gh:2001"), { signedIn: true, operator: "seated_si" });
  assert.equal(caps.banned, true); assert.equal(caps.operator, "none");
  assert.equal(caps.memberRooms || caps.privateCalendar || caps.adaptiveBrainUpdates || caps.seatedSiOperation, false);
  assert.equal(caps.publicWall, true, "the public wall stays");
  assert.equal(S.meSeatKeyFields(env.DB.members.get("gh:2001"), caps).banned, true);
  assert.equal((await S.revealSeatKey(env, { discord_id: "gh:2001" })).error, "banned");
});

test("fix 1: an unbanned paid member with the right key is still seated_si (no regression)", async () => {
  const env = newEnv();
  const key = await paidSeated(env, "gh:2002");
  assert.equal((await S.resolveOperator(env, { discord_id: "gh:2002" }, key)).operator, "seated_si");
  assert.equal((await S.resolveOperator(env, { discord_id: "gh:2002" }, undefined)).operator, "member");
});

/* ---- Fix 2: ban / revoked seat key beats paid ---- */

test("fix 2: owner seat-key revoke on a paid, billing-active member turns /api/me, /api/sage-pass and every member route from 200 to 401", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2003");
  const tok = await giveSession(env, "gh:2003", "t-2003");
  for (const p of MEMBER_GETS) assert.equal((await get(env, tok, p)).status, 200, "before: " + p);
  env.DB.members.set(OWNER, { discord_id: OWNER, display_name: "Owner", blocked: 0, session_epoch: 0 });
  const own = await giveSession(env, OWNER, "t-owner-a");
  const r = await post(env, own, "/api/owner/seat-key/revoke", { memberKey: "gh:2003", reason: "rule 3" });
  assert.equal(r.status, 200);
  assert.ok(env.DB.members.get("gh:2003").seat_key_revoked_at);
  assert.equal(env.DB.billing.get("gh:2003").status, "active", "billing still says paid: the seat key revocation wins anyway");
  for (const p of MEMBER_GETS) assert.equal((await get(env, tok, p)).status, 401, "after: " + p);
  assert.equal((await mayIssueSession(env, "gh:2003")).reason, "seat_key_revoked", "no new login through any door");
});

test("fix 2: a sage-pass minted before the seat-key revoke stops verifying", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2004");
  const tok = await giveSession(env, "gh:2004", "t-2004");
  const minted = await (await get(env, tok, "/api/sage-pass")).json();
  const verify = () => worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + minted.pass } }), env);
  assert.equal((await verify()).status, 200);
  await S.revokeSeatKey(env, { discord_id: OWNER }, { memberKey: "gh:2004" }, { isOwnerKey });
  const res = await verify();
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, "seat_key_revoked");
});

test("fix 2: ban beats paid + seated: blocked=1 on a paid, keyed, billing-active member gives 401 on /api/me and /api/sage-pass", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2005");
  const tok = await giveSession(env, "gh:2005", "t-2005");
  assert.equal((await get(env, tok, "/api/me")).status, 200);
  env.DB.members.get("gh:2005").blocked = 1;
  assert.equal((await get(env, tok, "/api/me")).status, 401);
  assert.equal((await get(env, tok, "/api/sage-pass")).status, 401);
});

test("fix 2: a seat key revoked on the canonical member also shuts its linked email / GitHub alias session", async () => {
  const env = newEnv();
  await paidSeated(env, "700000000000000777");
  env.DB.members.set("em:alias777", { discord_id: "em:alias777", display_name: "Alias", blocked: 0, session_epoch: 0 });
  env.DB.aliases.push({ alias_key: "em:alias777", member_key: "700000000000000777" });
  const tok = await giveSession(env, "em:alias777", "t-alias");
  assert.equal((await get(env, tok, "/api/me")).status, 200);
  await S.revokeSeatKey(env, { discord_id: OWNER }, { memberKey: "700000000000000777" }, { isOwnerKey });
  assert.equal((await get(env, tok, "/api/me")).status, 401);
  assert.equal(await groupSeatKeyRevoked(env, "em:alias777"), true);
});

test("fix 2: one owner action: membership revoke with revokeSeatKey:true also burns the seat key, and unrevoke never brings the key back", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2006");
  const tok = await giveSession(env, "gh:2006", "t-2006");
  const hash = await memberKeyHash("gh:2006");
  const noop = async () => ({ data: {} });
  const out = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "harassment", revokeSeatKey: true }, noop);
  assert.equal(out.revoked, true); assert.equal(out.seatKey.revoked, true);
  assert.ok(env.DB.members.get("gh:2006").seat_key_revoked_at);
  await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, noop);
  const tok2 = await giveSession(env, "gh:2006", "t-2006b");
  assert.equal((await get(env, tok2, "/api/me")).status, 401, "membership unrevoked, seat key still revoked: still cut off");
  assert.equal((await get(env, tok, "/api/me")).status, 401);
});

test("fix 2: a plain membership revoke (no revokeSeatKey) stays reversible, as move1 requires", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2007");
  const hash = await memberKeyHash("gh:2007");
  const noop = async () => ({ data: {} });
  const out = await ownerRevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "cool off" }, noop);
  assert.equal(out.seatKey, undefined);
  assert.equal(env.DB.members.get("gh:2007").seat_key_revoked_at, null);
  assert.equal((await get(env, await giveSession(env, "gh:2007", "t-2007"), "/api/me")).status, 401, "revoked membership is cut off");
  await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash }, noop);
  assert.equal((await get(env, await giveSession(env, "gh:2007", "t-2007b"), "/api/me")).status, 200);
});

test("fix 2: the owner seat-key revoke route is owner-only and refuses owner keys and keys linked to an owner key", async () => {
  const env = newEnv();
  await paidSeated(env, "gh:2008");
  await paidSeated(env, "gh:2009");
  env.DB.aliases.push({ alias_key: "gh:2009", member_key: OWNER });
  env.DB.members.set(OWNER, { discord_id: OWNER, display_name: "Owner", blocked: 0, session_epoch: 0 });
  const member = await giveSession(env, "gh:2008", "t-2008");
  assert.equal((await post(env, member, "/api/owner/seat-key/revoke", { memberKey: "gh:2009" })).status, 403);
  const own = await giveSession(env, OWNER, "t-owner-b");
  assert.equal((await post(env, own, "/api/owner/seat-key/revoke", { memberKey: OWNER })).status, 409);
  assert.equal((await post(env, own, "/api/owner/seat-key/revoke", { memberKey: "gh:2009" })).status, 409);
  assert.equal(env.DB.members.get("gh:2009").seat_key_revoked_at, null);
});

test("fix 2: migration 0010 not applied = no seat key data (sessions keep working); a failed seat key read is a retryable 503, never 'not revoked'", async () => {
  const env = newEnv();
  env.DB.members.set("gh:2010", { discord_id: "gh:2010", display_name: "M", blocked: 0, session_epoch: 0 });
  const tok = await giveSession(env, "gh:2010", "t-2010");
  env.DB.seatColumnsMode = "missing";
  assert.equal((await get(env, tok, "/api/me")).status, 200);
  env.DB.seatColumnsMode = "error";
  const res = await get(env, tok, "/api/me");
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
  await assert.rejects(groupSeatKeyRevoked(env, "gh:2010"), RevocationCheckUnavailable);
});

/* ---- /api/me fields, seat key routes, issuance on the $33 grant ---- */

test("/api/me sends paid + seat key fields only once PAID_LOGIN_GATE is on, and never the key or its hash", async () => {
  const off = newEnv();
  const key = await paidSeated(off, "gh:2011");
  const me0 = await (await get(off, await giveSession(off, "gh:2011", "t-2011"), "/api/me")).json();
  assert.equal(me0.seatKey, undefined, "gate off: legacy page behaviour");
  const on = newEnv({ PAID_LOGIN_GATE: "on" });
  await paidSeated(on, "gh:2011");
  const res = await get(on, await giveSession(on, "gh:2011", "t-2011b"), "/api/me");
  const text = await res.text();
  const me = JSON.parse(text);
  assert.equal(me.paid, true); assert.deepEqual(me.seatKey, { issued: true, revoked: false }); assert.equal(me.capabilities.memberRooms, true);
  assert.equal(me.banned, false);
  assert.ok(!text.includes(key)); assert.ok(!text.includes(on.DB.members.get("gh:2011").seat_key_hash));
});

test("GET /api/seat-key shows the paid member their own key (no-store); POST /api/seat-key/operator accepts it and rejects others", async () => {
  const env = newEnv();
  const key = await paidSeated(env, "gh:2012");
  const tok = await giveSession(env, "gh:2012", "t-2012");
  const r = await get(env, tok, "/api/seat-key");
  assert.equal(r.status, 200); assert.equal(r.headers.get("Cache-Control"), "no-store");
  assert.equal((await r.json()).seatKey, key);
  assert.equal((await (await post(env, tok, "/api/seat-key/operator", { seatKey: key })).json()).operator, "seated_si");
  const wrong = await (await post(env, tok, "/api/seat-key/operator", { seatKey: "cks1_" + "A".repeat(43) })).json();
  assert.deepEqual([wrong.operator, wrong.reason], ["member", "wrong_key"]);
  env.DB.members.set("gh:2013", { discord_id: "gh:2013", display_name: "Unpaid", blocked: 0, session_epoch: 0, paid: 0 });
  assert.equal((await get(env, await giveSession(env, "gh:2013", "t-2013"), "/api/seat-key")).status, 402, "unpaid: membership required");
});

function paid33(id, sid) {
  const sub = { id: "sub_" + sid, status: "active", customer: "cus_" + sid, metadata: { member_key: id },
    items: { data: [{ price: { id: "price_test_33", unit_amount: 3300, currency: "usd", recurring: { interval: "month", interval_count: 1 } } }] } };
  return { session: { id: "cs_test_" + sid, mode: "subscription", payment_status: "paid", amount_total: 3300, currency: "usd", customer: "cus_" + sid, metadata: { member_key: id }, subscription: sub }, sub };
}

test("the $33 checkout grant issues the seat key on the login row once (webhook + success-page sync never make two)", async () => {
  const env = newEnv();
  env.DB.members.set("gh:2014", { discord_id: "gh:2014", display_name: "New", blocked: 0, session_epoch: 0, paid: 0 });
  const { session } = paid33("gh:2014", "a2014");
  const first = await fulfillCheckoutSession(env, session, async () => ({ data: {} }));
  assert.ok(!first.error, JSON.stringify(first));
  assert.equal(first.seatKey.issued, true);
  const row = env.DB.members.get("gh:2014");
  assert.equal(row.paid, 1); assert.equal(row.seat_key_source, "cs_test_a2014");
  const again = await fulfillCheckoutSession(env, session, async () => ({ data: {} }));
  assert.equal(again.seatKey.issued, false); assert.equal(again.seatKey.reused, true);
  assert.equal(env.DB.members.get("gh:2014").seat_key_hash, row.seat_key_hash);
});

test("without SEAT_KEY_SECRET the $33 grant still lands (billing is the money truth) and no key is issued", async () => {
  const env = envFor();
  env.DB.members.set("gh:2015", { discord_id: "gh:2015", display_name: "New", blocked: 0, session_epoch: 0, paid: 0 });
  const { session } = paid33("gh:2015", "a2015");
  const err = console.error; console.error = () => {};
  let out; try { out = await fulfillCheckoutSession(env, session, async () => ({ data: {} })); } finally { console.error = err; }
  assert.ok(!out.error);
  assert.equal(out.seatKey.error, "missing_seat_key_secret");
  assert.equal(env.DB.billing.get("gh:2015").status, "active");
  assert.equal(env.DB.members.get("gh:2015").seat_key_hash, undefined);
});

test("subscription canceled turns the login row's paid flag off; rooms close, the key stays on the row", async () => {
  const env = newEnv();
  env.DB.members.set("gh:2016", { discord_id: "gh:2016", display_name: "New", blocked: 0, session_epoch: 0, paid: 0 });
  const { session, sub } = paid33("gh:2016", "a2016");
  await fulfillCheckoutSession(env, session, async () => ({ data: {} }));
  assert.equal(env.DB.members.get("gh:2016").paid, 1);
  await applySubscriptionEvent(env, { ...sub, status: "canceled" }, async () => ({ data: {} }));
  const row = env.DB.members.get("gh:2016");
  assert.equal(row.paid, 0); assert.ok(row.seat_key_hash);
  assert.equal(S.capabilitiesFor(row, { signedIn: true }).memberRooms, false);
});
