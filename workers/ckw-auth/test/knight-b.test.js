// Knight B1-B4: a failed revocation check is not a revocation.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { feed, makeSagePass } from "../index.js";
import { handleWebhook, membershipRow } from "../billing.js";
import { revokeMember, ownerUnrevoke } from "../revoke.js";
import { revocationStatus, memberKeyHash } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const MEMBER = "gh:888001";
const noop = async () => ({ data: {} });

function seed(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 1 });
}
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function cookieFor(env, id) {
  const tok = "tok-" + id;
  env.DB.sessions.set(await sha256(tok), { id_hash: await sha256(tok), discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
let n = 0;
async function hook(env, type, object, request = noop) {
  const t = Math.floor(Date.now() / 1000);
  const id = "evt_b_" + (++n);
  const payload = JSON.stringify({ id, type, livemode: false, data: { object } });
  const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
  return { out, id };
}
const activeSub = () => ({ id: "sub_b", status: "active", customer: "cus_b", metadata: { member_key: MEMBER }, items: { data: [{ price: { id: "price_test_33" } }] } });
const stripeRead = async (_e, method, path) => (method === "GET" && path.startsWith("/v1/subscriptions/") ? { data: activeSub() } : { data: {} });
const checkout = () => ({ mode: "subscription", payment_status: "paid", metadata: { member_key: MEMBER }, customer: "cus_b", subscription: activeSub() });
function capture() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}
const me = (env, tok) => worker.fetch(new Request("https://auth.cloverkingdom.net/api/me", { headers: { Cookie: "__Host-ckw_session=" + tok } }), env);

test("B1: grant webhooks (subscription created/updated, invoice.paid, checkout) during a revocation-log read error are retryable 503 and not recorded; they grant once readable", async () => {
  const cases = [
    ["customer.subscription.updated", activeSub],
    ["customer.subscription.created", activeSub],
    ["invoice.paid", () => ({ id: "in_b", customer: "cus_b", parent: { subscription_details: { subscription: "sub_b" } } })],
    ["checkout.session.completed", checkout],
  ];
  for (const [type, obj] of cases) {
    const env = envFor();
    seed(env, MEMBER);
    env.DB.revocationMode = "error";
    const cap = capture();
    let r;
    try { r = await hook(env, type, obj(), stripeRead); } finally { cap.restore(); }
    assert.equal(r.out.ok, false, type);
    assert.equal(r.out.status, 503, type);
    assert.equal(r.out.error, "revocation_check_unavailable", type);
    assert.equal(env.DB.events.has(r.id), false, type + " not recorded as handled");
    assert.notEqual(env.DB.billing.get(MEMBER)?.status, "active", type + " not granted during the failure");

    env.DB.revocationMode = null;
    const again = await hook(env, type, obj(), stripeRead);
    assert.equal(again.out.ok, true, type + " retry");
    assert.equal((await membershipRow(env, MEMBER)).status, "active", type + " granted on retry");
  }
});

test("B1: a real revocation still answers 403 revoked and the event is recorded", async () => {
  const env = envFor();
  seed(env, MEMBER);
  await revokeMember(env, MEMBER, { reason: "conduct", byKey: OWNER, request: noop });
  for (const [type, obj] of [["customer.subscription.updated", activeSub], ["checkout.session.completed", checkout]]) {
    const r = await hook(env, type, obj(), stripeRead);
    assert.equal(r.out.ok, true, type);
    assert.equal(r.out.result.error, "revoked", type);
    assert.equal(r.out.result.status, 403, type);
    assert.equal(env.DB.events.has(r.id), true, type);
    assert.notEqual(env.DB.billing.get(MEMBER)?.status, "active", type);
  }
});

test("B2: a session request during a read error gets 503 try again, keeps the session, and works again afterwards", async () => {
  const env = envFor();
  seed(env, OWNER);
  const tok = await cookieFor(env, OWNER);
  assert.equal((await me(env, tok)).status, 200);
  env.DB.revocationMode = "error";
  const cap = capture();
  let res;
  try { res = await me(env, tok); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.error, "revocation_check_unavailable");
  assert.match(body.message, /try again shortly/i);
  assert.equal(res.headers.get("Retry-After"), "30");
  assert.equal([...env.DB.sessions.values()].some((s) => s.revoked_at), false, "session not destroyed");
  env.DB.revocationMode = null;
  assert.equal((await me(env, tok)).status, 200, "same cookie works once the log is readable");
});

test("B2: a revoked member's session is still refused with 401, not 503", async () => {
  const env = envFor();
  seed(env, MEMBER);
  const tok = await cookieFor(env, MEMBER);
  await revokeMember(env, MEMBER, { reason: "conduct", byKey: OWNER, request: noop });
  for (const s of env.DB.sessions.values()) { s.revoked_at = null; s.session_epoch = env.DB.members.get(MEMBER).session_epoch; }
  assert.equal((await me(env, tok)).status, 401);
});

test("B2: logout still works during a read error", async () => {
  const env = envFor();
  seed(env, OWNER);
  const tok = await cookieFor(env, OWNER);
  env.DB.revocationMode = "error";
  const cap = capture();
  let res;
  try {
    res = await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/logout", { method: "POST", headers: { Origin: env.SITE_ORIGIN, Cookie: "__Host-ckw_session=" + tok } }), env);
  } finally { cap.restore(); }
  assert.equal(res.status, 200);
  assert.equal([...env.DB.sessions.values()].every((s) => s.revoked_at), true);
});

test("B2: sage-pass verify during a read error is 503, then 200 once readable", async () => {
  const env = envFor();
  seed(env, MEMBER);
  await cookieFor(env, MEMBER);
  const pass = await makeSagePass(env.SAGE_PASS_KEY, { mid: MEMBER, name: "M" });
  const call = () => worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { headers: { Authorization: "Bearer " + pass } }), env);
  env.DB.revocationMode = "error";
  const cap = capture();
  try { assert.equal((await call()).status, 503); } finally { cap.restore(); }
  env.DB.revocationMode = null;
  assert.equal((await call()).status, 200);
});

test("B3: an alias read error sets failed, even when the revocation sits on the other alias key", async () => {
  const env = envFor();
  const canon = "gh:canon-1";
  const alias = "em:alias-1";
  seed(env, canon);
  env.DB.aliases.push({ alias_key: alias, member_key: canon });
  await revokeMember(env, alias, { reason: "conduct", byKey: OWNER, request: noop });
  assert.equal((await revocationStatus(env, canon)).revoked, true, "alias resolves while readable");
  env.DB.aliasMode = "error";
  const cap = capture();
  try {
    const s = await revocationStatus(env, canon);
    assert.deepEqual(s, { revoked: false, failed: true });
    assert.ok(cap.lines.some((l) => l.includes("[revoke][db-error]") && l.includes("alias")));
    env.DB.quests.push({ id: 1, discord_id: canon, title: "Q", note: "", status: "open", bot_name: "", updated_at: "2026-12-08", archived: 0 });
    await assert.rejects(() => feed(env, { discord_id: canon }), (e) => e.name === "RevocationCheckUnavailable", "feed does not show a card it could not check");
    const tok = await cookieFor(env, canon);
    assert.equal((await me(env, tok)).status, 503);
    const g = await hook(env, "customer.subscription.updated", { ...activeSub(), metadata: { member_key: canon } },
      async () => ({ data: { ...activeSub(), metadata: { member_key: canon } } }));
    assert.equal(g.out.status, 503);
    assert.equal(env.DB.events.has(g.id), false);
  } finally { cap.restore(); }
});

test("B3: a missing member_aliases table is not a failure (no aliases exist)", async () => {
  const env = envFor();
  seed(env, MEMBER);
  env.DB.aliasMode = "no_table";
  assert.deepEqual(await revocationStatus(env, MEMBER), { revoked: false, failed: false });
});

test("B4: a missing revocation table reads as nobody revoked before go-live, and as a failed check (503) in live mode", async () => {
  const env = envFor();
  seed(env, MEMBER);
  env.DB.revocationMode = "no_table";
  const cap0 = capture();
  try { assert.deepEqual(await revocationStatus(env, MEMBER), { revoked: false, failed: false }); } finally { cap0.restore(); }

  env.STRIPE_LIVE_CHARGES = "1";
  const cap = capture();
  try {
    assert.deepEqual(await revocationStatus(env, MEMBER), { revoked: false, failed: true });
    assert.ok(cap.lines.some((l) => l.includes("[revoke][migration]") && l.includes("STRIPE_LIVE_CHARGES=1")));
    const tok = await cookieFor(env, MEMBER);
    assert.equal((await me(env, tok)).status, 503);
    const g = await hook(env, "customer.subscription.updated", activeSub(), stripeRead);
    assert.equal(g.out.status, 503);
    assert.equal(env.DB.events.has(g.id), false);
  } finally { cap.restore(); }
});

test("unrevoke during a read error is 503 and writes nothing", async () => {
  const env = envFor();
  seed(env, MEMBER);
  await revokeMember(env, MEMBER, { reason: "conduct", byKey: OWNER, request: noop });
  const before = env.DB.revocations.length;
  env.DB.revocationMode = "error";
  const cap = capture();
  try {
    const u = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: await memberKeyHash(MEMBER) }, noop);
    assert.equal(u.status, 503);
  } finally { cap.restore(); }
  assert.equal(env.DB.revocations.length, before);
});
