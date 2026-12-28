// Knight C1-C4.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import { handleWebhook } from "../billing.js";
import { revokeMember } from "../revoke.js";
import { revocationStatus } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
const MEMBER = "gh:888001";
const noop = async () => ({ data: {} });
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id) {
  env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0 });
}
async function emailToken(env, token, email = "member@example.com") {
  env.DB.emailTokens.set(await sha256(token), { token_hash: await sha256(token), email, used_at: null, expires_at: new Date(Date.now() + 900e3).toISOString() });
}
function postEmail(env, token) {
  const fd = new FormData();
  fd.set("token", token);
  return worker.fetch(new Request("https://auth.cloverkingdom.net/auth/email/verify", {
    method: "POST", headers: { Origin: env.AUTH_ORIGIN }, body: fd,
  }), env);
}
const sessionsFor = (env, pred) => [...env.DB.sessions.values()].filter((s) => !s.revoked_at && (!pred || pred(s)));
const tokenRow = async (env, token) => env.DB.emailTokens.get(await sha256(token));
function capture() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}

test("C1: two concurrent posts of the same email link issue only one session", async () => {
  const env = envFor();
  const token = "a".repeat(40);
  await emailToken(env, token);
  const [r1, r2] = await Promise.all([postEmail(env, token), postEmail(env, token)]);
  const codes = [r1.status, r2.status];
  const ok = [r1, r2].filter((r) => r.status === 303 && /login=ok/.test(r.headers.get("Location") || ""));
  assert.equal(ok.length, 1, "exactly one login succeeds: " + codes.join(","));
  assert.equal(sessionsFor(env).length, 1, "one session");
  assert.ok((await tokenRow(env, token)).used_at, "link used");
});

test("C1: the link is claimed before the session is issued", async () => {
  const env = envFor();
  const token = "b".repeat(40);
  await emailToken(env, token);
  const res = await postEmail(env, token);
  assert.equal(res.status, 303);
  const claim = env.DB.ops.indexOf("email_token_claim");
  const sess = env.DB.ops.findIndex((o) => o.startsWith("session_insert:"));
  assert.ok(claim >= 0 && sess >= 0, env.DB.ops.join(","));
  assert.ok(claim < sess, "claim before session: " + env.DB.ops.join(","));
});

test("C1: a 503 revocation check releases the claim, and the same link logs in once the log is readable", async () => {
  const env = envFor();
  const token = "c".repeat(40);
  await emailToken(env, token);
  env.DB.revocationMode = "error";
  const cap = capture();
  let res;
  try { res = await postEmail(env, token); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal((await tokenRow(env, token)).used_at, null, "claim released");
  assert.equal(sessionsFor(env).length, 0);
  env.DB.revocationMode = null;
  const again = await postEmail(env, token);
  assert.equal(again.status, 303);
  assert.match(again.headers.get("Location"), /login=ok/);
  assert.equal(sessionsFor(env).length, 1);
  assert.ok((await tokenRow(env, token)).used_at);
});

test("C1: a used link is refused and issues no session", async () => {
  const env = envFor();
  const token = "d".repeat(40);
  await emailToken(env, token);
  assert.equal((await postEmail(env, token)).status, 303);
  const second = await postEmail(env, token);
  assert.match(second.headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 1);
});

function discordFetch(userId) {
  return async (url) => {
    const u = String(url);
    if (u.endsWith("/oauth2/token")) return Response.json({ access_token: "at" });
    if (u.endsWith("/users/@me")) return Response.json({ id: userId, username: "u" });
    if (u.includes("/users/@me/guilds/")) return Response.json({ nick: "n" });
    return new Response("no", { status: 404 });
  };
}
async function discordLogin(env, userId) {
  const orig = globalThis.fetch;
  globalThis.fetch = discordFetch(userId);
  try {
    return await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/callback?code=c&state=st", {
      headers: { Cookie: "__Host-ckw_oauth=st.verifier" },
    }), env);
  } finally { globalThis.fetch = orig; }
}

test("C2: the Discord callback issues the session to the canonical member when the Discord id is an alias", async () => {
  const env = envFor({ DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "cs", CKD_GUILD_ID: "g" });
  const discordId = "555000111";
  const canon = "gh:canon-9";
  seed(env, canon);
  env.DB.aliases.push({ alias_key: discordId, member_key: canon });
  const res = await discordLogin(env, discordId);
  assert.match(res.headers.get("Location") || "", /login=ok/, res.status + " " + res.headers.get("Location"));
  const s = sessionsFor(env);
  assert.equal(s.length, 1);
  assert.equal(s[0].discord_id, canon);
});

test("C2: a Discord id whose canonical member is revoked cannot log in", async () => {
  const env = envFor({ DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "cs", CKD_GUILD_ID: "g" });
  const discordId = "555000222";
  const canon = "gh:canon-10";
  seed(env, canon);
  env.DB.aliases.push({ alias_key: discordId, member_key: canon });
  await revokeMember(env, canon, { reason: "conduct", byKey: OWNER, request: noop });
  const res = await discordLogin(env, discordId);
  assert.match(res.headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
});

test("C3: a missing revocation table is a failed check when PAID_LOGIN_GATE=on or REVOKE_TABLE_REQUIRED=1, even with live charges off", async () => {
  const cap = capture();
  try {
    for (const extra of [{ PAID_LOGIN_GATE: "on" }, { REVOKE_TABLE_REQUIRED: "1" }, { STRIPE_LIVE_CHARGES: "1" }]) {
      const env = envFor(extra);
      env.DB.revocationMode = "no_table";
      assert.deepEqual(await revocationStatus(env, MEMBER), { revoked: false, failed: true }, JSON.stringify(extra));
    }
    const pre = envFor({ PAID_LOGIN_GATE: "off" });
    pre.DB.revocationMode = "no_table";
    assert.deepEqual(await revocationStatus(pre, MEMBER), { revoked: false, failed: false }, "pre-go-live unchanged");
    const gate = envFor({ PAID_LOGIN_GATE: "on" });
    gate.DB.revocationMode = "no_table";
    seed(gate, MEMBER);
    gate.DB.sessions.set(await sha256("t1"), { id_hash: await sha256("t1"), discord_id: MEMBER, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
    const res = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/me", { headers: { Cookie: "__Host-ckw_session=t1" } }), gate);
    assert.equal(res.status, 503);
    assert.ok(cap.lines.some((l) => l.includes("[revoke][migration]") && l.includes("REVOKE_TABLE_REQUIRED=1")));
  } finally { cap.restore(); }
});

test("C4: refund/dispute dedupe returns retryable 503 when the revocation read failed, and appends no row", async () => {
  const env = envFor();
  seed(env, MEMBER);
  env.DB.revocationMode = "error";
  const cap = capture();
  try {
    const out = await revokeMember(env, MEMBER, { reason: "stripe:charge.refunded:ch_1", byKey: "system:stripe", request: noop, dedupeReason: true });
    assert.equal(out.status, 503);
    assert.equal(out.error, "revocation_check_unavailable");
  } finally { cap.restore(); }
  assert.equal(env.DB.revocations.length, 0);
});

test("C4: a Stripe refund webhook during a read error is retryable 503, not recorded, and writes no revoke row; retry revokes once", async () => {
  const env = envFor();
  seed(env, MEMBER);
  env.DB.billing.set(MEMBER, { member_key: MEMBER, stripe_customer_id: "cus_c", status: "canceled" });
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_c_refund", type: "charge.refunded", livemode: false,
    data: { object: { id: "ch_c", customer: "cus_c", refunded: true, amount: 3300, amount_refunded: 3300 } } });
  const sig = await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t);
  env.DB.revocationMode = "error";
  const cap = capture();
  let out;
  try { out = await handleWebhook(env, payload, sig, noop, t, {}); } finally { cap.restore(); }
  assert.equal(out.ok, false);
  assert.equal(out.status, 503);
  assert.equal(env.DB.events.has("evt_c_refund"), false);
  assert.equal(env.DB.revocations.length, 0);
  env.DB.revocationMode = null;
  const again = await handleWebhook(env, payload, sig, noop, t, {});
  assert.equal(again.ok, true);
  assert.equal(env.DB.revocations.filter((r) => r.action === "revoke").length, 1);
});
