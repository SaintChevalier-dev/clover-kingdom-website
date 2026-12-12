// Knight F1 (pending revoked_member cancel skipped once unrevoked), F2 (unknown member: 503 within 72h, then 400 +
// owner review), F3 (library-access read error is 503), F4 (billing follows member links).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker from "../index.js";
import { handleWebhook, membershipRow, upsertBilling } from "../billing.js";
import { ownerUnrevoke, retryPendingCancels, revokeMember } from "../revoke.js";
import { memberKeyHash } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id, over = {}) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0, ...over }); }
async function giveSession(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const reqWith = (tok, path) => new Request("https://auth.cloverkingdom.net" + path, { headers: { Cookie: "__Host-ckw_session=" + tok, Origin: "https://cloverkingdom.net" } });
function capture() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}
const PRICE = "price_test_33";
function subObj(id, member, status = "active", customer) {
  return { id, status, customer: customer || "cus_" + member.replace(/\W/g, ""), metadata: { member_key: member }, items: { data: [{ price: { id: PRICE } }] } };
}
function stripeFor(subs, opts = {}) {
  const calls = [];
  const request = async (_env, method, path) => {
    calls.push(method + " " + path);
    const m = path.match(/^\/v1\/subscriptions\/(.+)$/);
    if (m) {
      const s = subs.get(decodeURIComponent(m[1]));
      if (!s) return { error: "stripe_error", status: 404, data: {} };
      if (method === "DELETE") {
        if (opts.failDelete) return { error: "stripe_error", status: 500, data: {} };
        s.status = "canceled";
        return { data: s };
      }
      return { data: { ...s } };
    }
    return { data: {} };
  };
  return { request, calls };
}
let evn = 0;
async function hook(env, request, type, object, extra = {}) {
  const t = Math.floor(Date.now() / 1000);
  const id = "evt_f_" + (++evn);
  const payload = JSON.stringify({ id, type, livemode: false, created: t, data: { object }, ...extra });
  const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
  return { out, id };
}
const RETRY_WINDOW = 72 * 3600;
const OWNER = { discord_id: "owner" };

// ---------- F1 ----------
async function pendingRevokedMemberCancel(R, subId) {
  const env = envFor();
  seed(env, R);
  const subs = new Map([[subId, subObj(subId, R)]]);
  const good = stripeFor(subs);
  await revokeMember(env, R, { reason: "owner:rules", byKey: "owner", request: good.request });
  const failing = stripeFor(subs, { failDelete: true });
  const cap = capture();
  try { await hook(env, failing.request, "customer.subscription.updated", subObj(subId, R)); } finally { cap.restore(); }
  assert.equal(env.DB.dupSubs.get(subId).stripe_cancel_pending, 1, "setup: cancel is pending");
  return { env, subs, good };
}

test("F1: a pending revoked_member cancel is skipped once the owner has unrevoked; the row is resolved with a reason, no delete", async () => {
  const R = "gh:f1a";
  const { env, subs, good } = await pendingRevokedMemberCancel(R, "sub_f1a");
  const u = await ownerUnrevoke(env, OWNER, { memberKeyHash: await memberKeyHash(R) }, good.request);
  assert.equal(u.revoked, false);
  // the unrevoke call itself retries pending cancels, and a later webhook retries too
  await retryPendingCancels(env, good.request);
  assert.equal(subs.get("sub_f1a").status, "active", "subscription NOT canceled after the unrevoke");
  assert.ok(!good.calls.includes("DELETE /v1/subscriptions/sub_f1a"), "no Stripe DELETE after the unrevoke");
  const rec = env.DB.dupSubs.get("sub_f1a");
  assert.equal(rec.stripe_cancel_pending, 0, "pending marker resolved");
  assert.equal(rec.stripe_cancel_error, "skipped: revocation undone");
  assert.equal(env.DB.dupSubs.size, 1, "row kept (append-only)");
});

test("F1: while the member is still revoked the pending cancel is retried and completes", async () => {
  const R = "gh:f1b";
  const { env, subs, good } = await pendingRevokedMemberCancel(R, "sub_f1b");
  await retryPendingCancels(env, good.request);
  assert.equal(subs.get("sub_f1b").status, "canceled");
  assert.equal(env.DB.dupSubs.get("sub_f1b").stripe_cancel_pending, 0);
});

test("F1: if the revocation log cannot be read the pending cancel stays pending and nothing is canceled", async () => {
  const R = "gh:f1c";
  const { env, subs, good } = await pendingRevokedMemberCancel(R, "sub_f1c");
  env.DB.revocationMode = "error";
  const cap = capture();
  try { await retryPendingCancels(env, good.request); } finally { cap.restore(); }
  assert.equal(subs.get("sub_f1c").status, "active", "not canceled while the log is unreadable");
  assert.equal(env.DB.dupSubs.get("sub_f1c").stripe_cancel_pending, 1, "still pending");
  env.DB.revocationMode = null;
  await retryPendingCancels(env, good.request);
  assert.equal(subs.get("sub_f1c").status, "canceled", "retried once the log is readable and the revocation is still active");
});

test("F1: a plain BR14 duplicate pending cancel is unaffected by revocations", async () => {
  const M = "gh:f1d";
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_a", M));
  const cap = capture();
  try { await hook(env, stripeFor(subs, { failDelete: true }).request, "customer.subscription.updated", subObj("sub_b", M)); } finally { cap.restore(); }
  assert.equal(env.DB.dupSubs.get("sub_b").kept_subscription_id, "sub_a");
  const good = stripeFor(subs);
  await retryPendingCancels(env, good.request);
  assert.equal(subs.get("sub_b").status, "canceled");
  assert.equal(subs.get("sub_a").status, "active");
});

// ---------- F2 ----------
const nowSec = () => Math.floor(Date.now() / 1000);
test("F2: an unknown member within 72h is a retryable 503, not recorded, and grants once the member row exists", async () => {
  const env = envFor();
  const subs = new Map([["sub_f2a", subObj("sub_f2a", "late_member")]]);
  const st = stripeFor(subs);
  const cap = capture();
  let r;
  try { r = await hook(env, st.request, "customer.subscription.updated", subObj("sub_f2a", "late_member"), { created: nowSec() - 3600 }); } finally { cap.restore(); }
  assert.equal(r.out.ok, false);
  assert.equal(r.out.status, 503);
  assert.equal(r.out.error, "unknown_member_retry");
  assert.equal(env.DB.events.has(r.id), false, "not recorded: Stripe redelivers");
  assert.equal(env.DB.billing.has("late_member"), false);
  assert.equal(env.DB.audit.filter((a) => a.action === "billing_unknown_member_review").length, 0);
  // the member row appears; Stripe redelivers the same event -> granted
  seed(env, "late_member");
  const again = await hook(env, st.request, "customer.subscription.updated", subObj("sub_f2a", "late_member"), { created: nowSec() - 3600 });
  assert.equal(again.out.ok, true);
  assert.equal((await membershipRow(env, "late_member")).status, "active");
});

test("F2: an unknown member older than 72h is a 400, recorded, and logged for owner review in audit_log", async () => {
  const env = envFor();
  const subs = new Map([["sub_f2b", subObj("sub_f2b", "ghost_member")]]);
  const cap = capture();
  let r;
  try { r = await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_f2b", "ghost_member"), { created: nowSec() - RETRY_WINDOW - 60 }); } finally { cap.restore(); }
  assert.equal(r.out.ok, false);
  assert.equal(r.out.status, 400);
  assert.equal(r.out.error, "unknown_member");
  assert.equal(env.DB.events.has(r.id), true, "recorded so a redelivery is a duplicate");
  const review = env.DB.audit.filter((a) => a.action === "billing_unknown_member_review");
  assert.equal(review.length, 1);
  assert.match(review[0].detail, /ghost_member/);
  assert.match(review[0].detail, /sub_f2b/);
  assert.equal(RETRY_WINDOW, 72 * 3600);
});

test("F2: an event with no created time is treated as old: 400 plus owner review, never endless retries", async () => {
  const env = envFor();
  const subs = new Map([["sub_f2c", subObj("sub_f2c", "ghost_c")]]);
  const cap = capture();
  let r;
  try { r = await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_f2c", "ghost_c"), { created: undefined }); } finally { cap.restore(); }
  assert.equal(r.out.status, 400);
  assert.equal(env.DB.audit.filter((a) => a.action === "billing_unknown_member_review").length, 1);
});

test("F2: the bounded window also applies to checkout.session.completed and invoice.paid for an unknown member", async () => {
  for (const kind of ["checkout", "invoice"]) {
    const env = envFor();
    const subs = new Map([["sub_f2d", subObj("sub_f2d", "late_d")]]);
    const st = stripeFor(subs);
    const cap = capture();
    let r;
    try {
      if (kind === "checkout") r = await hook(env, st.request, "checkout.session.completed", { mode: "subscription", payment_status: "paid", metadata: { member_key: "late_d" }, customer: "cus_lated", subscription: "sub_f2d" }, { created: nowSec() - 60 });
      else r = await hook(env, st.request, "invoice.paid", { id: "in_f2", customer: "cus_lated", parent: { subscription_details: { subscription: "sub_f2d" } } }, { created: nowSec() - 60 });
    } finally { cap.restore(); }
    assert.equal(r.out.status, 503, kind);
    assert.equal(env.DB.events.has(r.id), false, kind);
  }
});

// ---------- F3 ----------
test("F3: library-access answers 503 Retry-After 30 when the session lookup cannot be read; 401 stays for no/invalid session", async () => {
  const env = envFor();
  seed(env, "gh:f3");
  const tok = await giveSession(env, "gh:f3", "tok-f3");
  const ok = await worker.fetch(reqWith(tok, "/api/library-access"), env);
  assert.equal(ok.status, 200);
  env.DB.failSessionLookup = true;
  const cap = capture();
  let res;
  try { res = await worker.fetch(reqWith(tok, "/api/library-access"), env); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
  const me = await (async () => { const c = capture(); try { return await worker.fetch(reqWith(tok, "/api/me"), env); } finally { c.restore(); } })();
  assert.equal(me.status, 503, "/api/me gets the same retryable answer");
  env.DB.failSessionLookup = false;
  const none = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/library-access", { headers: { Origin: "https://cloverkingdom.net" } }), env);
  assert.equal(none.status, 401, "no cookie is still 401");
  const bad = await worker.fetch(reqWith("not-a-session", "/api/library-access"), env);
  assert.equal(bad.status, 401, "unknown token is still 401");
});

test("F3: library-access answers 503 when the billing read fails; a missing member_billing table is still public", async () => {
  const env = envFor();
  seed(env, "gh:f3b");
  const tok = await giveSession(env, "gh:f3b", "tok-f3b");
  env.DB.billingReadMode = "error";
  const cap = capture();
  let res;
  try { res = await worker.fetch(reqWith(tok, "/api/library-access"), env); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
  env.DB.billingReadMode = "no_table";
  const miss = await worker.fetch(reqWith(tok, "/api/library-access"), env);
  assert.equal(miss.status, 200);
  assert.equal((await miss.json()).libraryTier, "public");
});

// ---------- F4 ----------
const CANON = "700000000000000040";
const ALIAS = "gh:f4alias";
async function linked(env) {
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
}
async function tier(env, tok) {
  const res = await worker.fetch(reqWith(tok, "/api/library-access"), env);
  return { status: res.status, body: await res.json() };
}

test("F4: billing stored under the linked alias counts for a session on the main member, and the reverse", async () => {
  // billing under alias, session on canonical
  let env = envFor();
  await linked(env);
  await upsertBilling(env, { member_key: ALIAS, stripe_customer_id: "cus_f4", stripe_subscription_id: "sub_f4", status: "active", price_id: PRICE });
  let r = await tier(env, await giveSession(env, CANON, "t-canon"));
  assert.equal(r.status, 200);
  assert.equal(r.body.libraryTier, "members");
  assert.equal(r.body.membershipPaid, true);
  const me = await (await worker.fetch(reqWith("t-canon", "/api/me"), env)).json();
  assert.equal(me.membershipStatus, "active", "/api/me membership status follows the link");
  // billing under canonical, session on alias
  env = envFor();
  await linked(env);
  await upsertBilling(env, { member_key: CANON, stripe_customer_id: "cus_f4b", stripe_subscription_id: "sub_f4b", status: "active", price_id: PRICE });
  r = await tier(env, await giveSession(env, ALIAS, "t-alias"));
  assert.equal(r.body.libraryTier, "members");
});

test("F4: a sibling alias's billing counts too; an unlinked member is unaffected; no billing is public", async () => {
  const env = envFor();
  await linked(env);
  seed(env, "em:sib"); seed(env, "gh:stranger");
  env.DB.aliases.push({ alias_key: "em:sib", member_key: CANON });
  await upsertBilling(env, { member_key: "em:sib", stripe_customer_id: "cus_sib", stripe_subscription_id: "sub_sib", status: "trialing", price_id: PRICE });
  await upsertBilling(env, { member_key: "gh:stranger", stripe_customer_id: "cus_str", stripe_subscription_id: "sub_str", status: "active", price_id: PRICE });
  assert.equal((await tier(env, await giveSession(env, ALIAS, "t-a2"))).body.libraryTier, "members");
  const env2 = envFor();
  seed(env2, "gh:nobody");
  assert.equal((await tier(env2, await giveSession(env2, "gh:nobody", "t-n"))).body.libraryTier, "public");
});

test("F4: a blocked member in the linked group never grants member tier through that group's billing", async () => {
  const env = envFor();
  await linked(env);
  await upsertBilling(env, { member_key: ALIAS, stripe_customer_id: "cus_f4c", stripe_subscription_id: "sub_f4c", status: "active", price_id: PRICE });
  // block the alias: E1 already refuses the session, so check the access function directly too
  env.DB.members.get(ALIAS).blocked = 1;
  const { libraryAccess } = await import("../index.js");
  const acc = await libraryAccess(env, CANON, false);
  assert.equal(acc.libraryTier, "public");
  assert.equal(acc.membershipPaid, false);
  assert.equal((await worker.fetch(reqWith(await giveSession(env, CANON, "t-blk"), "/api/library-access"), env)).status, 401);
});
