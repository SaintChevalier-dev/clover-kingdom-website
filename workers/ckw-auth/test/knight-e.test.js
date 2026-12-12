// Knight E1 (ban reaches live sessions across a link), E2 (BR13 cap fails closed), E3 (revoked member's new
// subscription is canceled), WH8 (b)/(c) (permanent rejects are 400, transient failures stay retryable).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { sessionMember, sagePassHolder, groupBlocked, RevocationCheckUnavailable } from "../index.js";
import { handleWebhook, createCheckout, membershipRow, upsertBilling } from "../billing.js";
import { revokeMember, retryPendingCancels } from "../revoke.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id, over = {}) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0, ...over }); }
async function giveSession(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const reqWith = (tok, path = "/api/me") => new Request("https://auth.cloverkingdom.net" + path, { headers: { Cookie: "__Host-ckw_session=" + tok, Origin: "https://cloverkingdom.net" } });
function capture() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}
const CANON = "700000000000000010";
const ALIAS = "gh:7001";

// ---------- E1 ----------
test("E1: a session stored under an alias stops working when the canonical member is banned", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  const tok = await giveSession(env, ALIAS, "tok-e1-a");
  assert.equal((await worker.fetch(reqWith(tok), env)).status, 200, "works before the ban");
  env.DB.members.get(CANON).blocked = 1;
  assert.equal(await sessionMember(env, reqWith(tok)), null);
  assert.equal((await worker.fetch(reqWith(tok), env)).status, 401, "/api/me is signed out");
});

test("E1: and the other way round: a session under the canonical member stops when a linked alias is banned", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  const tok = await giveSession(env, CANON, "tok-e1-b");
  assert.equal((await worker.fetch(reqWith(tok), env)).status, 200);
  env.DB.members.get(ALIAS).blocked = 1;
  assert.equal(await sessionMember(env, reqWith(tok)), null);
  assert.equal((await worker.fetch(reqWith(tok), env)).status, 401);
});

test("E1: a sibling alias being banned also ends the session (whole linked group)", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS); seed(env, "em:sibling");
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON }, { alias_key: "em:sibling", member_key: CANON });
  const tok = await giveSession(env, ALIAS, "tok-e1-c");
  env.DB.members.get("em:sibling").blocked = 1;
  assert.equal(await sessionMember(env, reqWith(tok)), null);
});

test("E1: the sage-pass verify route also says signed out after the ban reaches a linked key", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  const tok = await giveSession(env, ALIAS, "tok-e1-d");
  const minted = await (await worker.fetch(reqWith(tok, "/api/sage-pass"), env)).json();
  assert.ok(minted.pass);
  const verify = () => worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + minted.pass } }), env);
  assert.equal((await verify()).status, 200, "valid before the ban");
  env.DB.members.get(CANON).blocked = 1;
  const after = await verify();
  assert.equal(after.status, 401);
  assert.deepEqual(await sagePassHolder(env, ALIAS), { ok: false, reason: "banned" });
});

test("E1: nobody banned, linked or not: sessions work (no regression)", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS); seed(env, "gh:solo");
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  assert.equal((await worker.fetch(reqWith(await giveSession(env, ALIAS, "t1")), env)).status, 200);
  assert.equal((await worker.fetch(reqWith(await giveSession(env, CANON, "t2")), env)).status, 200);
  assert.equal((await worker.fetch(reqWith(await giveSession(env, "gh:solo", "t3")), env)).status, 200);
  assert.equal(await groupBlocked(env, "gh:solo"), false);
});

test("E1: an alias read error is a retryable 503 with Retry-After 30, the session is kept, and /api/me never reads 'not banned'", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  const tok = await giveSession(env, ALIAS, "tok-e1-e");
  env.DB.aliasMode = "error";
  const cap = capture();
  let res;
  try { res = await worker.fetch(reqWith(tok), env); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
  assert.equal((await res.json()).error, "revocation_check_unavailable");
  await assert.rejects(() => sessionMember(env, reqWith(tok)), RevocationCheckUnavailable);
  assert.equal([...env.DB.sessions.values()].filter((s) => !s.revoked_at).length, 1, "session kept");
  env.DB.aliasMode = null;
  assert.equal((await worker.fetch(reqWith(tok), env)).status, 200, "works again once the read recovers");
});

test("E1: a members read error on a linked key is also a retryable 503", async () => {
  const env = envFor();
  seed(env, CANON); seed(env, ALIAS);
  env.DB.aliases.push({ alias_key: ALIAS, member_key: CANON });
  const tok = await giveSession(env, ALIAS, "tok-e1-f");
  // the session join succeeds (it does not use the plain members lookup), then the group blocked read fails
  const orig = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql) => {
    const st = orig(sql);
    if (/SELECT blocked FROM members WHERE discord_id/.test(sql)) return { bind() { return { async first() { throw new Error("D1_ERROR: network connection lost"); } }; } };
    return st;
  };
  const cap = capture();
  let res;
  try { res = await worker.fetch(reqWith(tok), env); } finally { cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
});

test("E1: a missing member_aliases table just means no links (session works)", async () => {
  const env = envFor();
  seed(env, "gh:nolinks");
  env.DB.aliasMode = "no_table";
  assert.equal((await worker.fetch(reqWith(await giveSession(env, "gh:nolinks", "t-nt")), env)).status, 200);
});

// ---------- E2 ----------
test("E2: when the audit rows cannot be read the BR13 cap fails closed: 503, Retry-After 30, no Checkout Session opened", async () => {
  const env = envFor();
  seed(env, "gh:e2");
  const tok = await giveSession(env, "gh:e2", "tok-e2");
  env.DB.auditCountMode = "error";
  let created = 0;
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("api.stripe.com/v1/checkout/sessions")) { created++; return Response.json({ id: "cs_test_1", url: "https://checkout.stripe.com/c/pay/cs_test_1" }); }
    return new Response("no", { status: 404 });
  };
  const cap = capture();
  let res;
  try {
    res = await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/billing/checkout", {
      method: "POST", headers: { Origin: env.SITE_ORIGIN, "Content-Type": "application/json", Cookie: "__Host-ckw_session=" + tok }, body: "{}",
    }), env);
  } finally { globalThis.fetch = orig; cap.restore(); }
  assert.equal(res.status, 503);
  assert.equal(res.headers.get("Retry-After"), "30");
  assert.equal((await res.json()).error, "checkout_cap_unavailable");
  assert.equal(created, 0, "Stripe saw no session");
  assert.ok(cap.lines.some((l) => l.includes("[billing][checkout-cap]") && /failed closed/.test(l)));
  // the same through createCheckout directly, and recovery once the read works
  const out = await createCheckout(env, { discord_id: "gh:e2" }, {}, async () => { throw new Error("must not be called"); });
  assert.equal(out.status, 503);
  assert.equal(out.retryAfter, 30);
  env.DB.auditCountMode = null;
  const ok = await createCheckout(env, { discord_id: "gh:e2" }, {}, async () => ({ data: { id: "cs_x", url: "https://checkout.stripe.com/c/pay/cs_x" } }));
  assert.ok(ok.url);
});

// ---------- E3 ----------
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
  const id = "evt_e_" + (++evn);
  const payload = JSON.stringify({ id, type, livemode: false, data: { object }, ...extra });
  const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
  return { out, id };
}
const checkoutDone = (member, subId) => ({ mode: "subscription", payment_status: "paid", metadata: { member_key: member }, customer: "cus_" + member.replace(/\W/g, ""), subscription: subId });
const R = "gh:9001";

test("E3: a revoked member who completes an earlier checkout gets no access and the new subscription is canceled, logged, not refunded", async () => {
  const env = envFor();
  seed(env, R);
  const subs = new Map([["sub_new", subObj("sub_new", R)]]);
  const st = stripeFor(subs);
  await revokeMember(env, R, { reason: "owner:rules", byKey: "owner", request: st.request });
  const cap = capture();
  let r;
  try { r = await hook(env, st.request, "checkout.session.completed", checkoutDone(R, "sub_new")); } finally { cap.restore(); }
  assert.equal(r.out.ok, true);
  assert.equal(r.out.result.error, "revoked");
  assert.equal(r.out.result.canceled, true);
  const row = await membershipRow(env, R);
  assert.ok(!row || row.status !== "active", "no access granted");
  assert.equal(subs.get("sub_new").status, "canceled", "new subscription canceled on Stripe");
  assert.ok(st.calls.includes("DELETE /v1/subscriptions/sub_new"));
  assert.ok(!st.calls.some((c) => /refund/i.test(c)), "cancel, not refund");
  const rec = env.DB.dupSubs.get("sub_new");
  assert.equal(rec.member_key, R);
  assert.equal(rec.kept_subscription_id, "revoked_member");
  assert.equal(rec.stripe_cancel_pending, 0);
  assert.ok(cap.lines.some((l) => l.includes("[billing][revoked-member-sub]") && l.includes("subscription=sub_new") && /NO refund/.test(l)));
  assert.equal(env.DB.events.has(r.id), true, "event recorded: Stripe stops retrying");
});

test("E3: the same through customer.subscription.updated and invoice.paid", async () => {
  for (const kind of ["sub", "invoice"]) {
    const env = envFor();
    seed(env, R);
    const subs = new Map([["sub_z", subObj("sub_z", R)]]);
    const st = stripeFor(subs);
    await revokeMember(env, R, { reason: "owner:rules", byKey: "owner", request: st.request });
    const cap = capture();
    try {
      if (kind === "sub") await hook(env, st.request, "customer.subscription.updated", subObj("sub_z", R));
      else await hook(env, st.request, "invoice.paid", { id: "in_e3", customer: "cus_x", parent: { subscription_details: { subscription: "sub_z" } } });
    } finally { cap.restore(); }
    assert.equal(subs.get("sub_z").status, "canceled", kind);
    assert.equal(env.DB.dupSubs.get("sub_z").kept_subscription_id, "revoked_member", kind);
    const row = await membershipRow(env, R);
    assert.ok(!row || row.status !== "active", kind);
  }
});

test("E3: a failed or inert cancel is recorded pending, access is still not granted, and the next webhook retries it", async () => {
  const env = envFor();
  seed(env, R);
  const subs = new Map([["sub_p", subObj("sub_p", R)]]);
  const good = stripeFor(subs);
  await revokeMember(env, R, { reason: "owner:rules", byKey: "owner", request: good.request });
  const failing = stripeFor(subs, { failDelete: true });
  const cap = capture();
  let r;
  try { r = await hook(env, failing.request, "customer.subscription.updated", subObj("sub_p", R)); } finally { cap.restore(); }
  assert.equal(r.out.ok, true);
  assert.equal(r.out.result.cancelPending, true);
  assert.equal(env.DB.dupSubs.get("sub_p").stripe_cancel_pending, 1);
  assert.equal(subs.get("sub_p").status, "active", "still active on Stripe until the retry works");
  const row = await membershipRow(env, R);
  assert.ok(!row || row.status !== "active");
  await retryPendingCancels(env, good.request);
  assert.equal(subs.get("sub_p").status, "canceled");
  assert.equal(env.DB.dupSubs.get("sub_p").stripe_cancel_pending, 0);
});

test("E3: without migration 0009 a failed cancel is a retryable 503 (nothing remembers it), a working cancel still succeeds", async () => {
  const env = envFor();
  seed(env, R);
  env.DB.dupMode = "no_table";
  const subs = new Map([["sub_q", subObj("sub_q", R)]]);
  const good = stripeFor(subs);
  await revokeMember(env, R, { reason: "owner:rules", byKey: "owner", request: good.request });
  const cap = capture();
  try {
    const bad = await hook(env, stripeFor(subs, { failDelete: true }).request, "customer.subscription.updated", subObj("sub_q", R));
    assert.equal(bad.out.ok, false);
    assert.equal(bad.out.status, 503);
    assert.equal(env.DB.events.has(bad.id), false, "not recorded, Stripe redelivers");
    const fine = await hook(env, good.request, "customer.subscription.updated", subObj("sub_q", R));
    assert.equal(fine.out.ok, true);
    assert.equal(subs.get("sub_q").status, "canceled");
  } finally { cap.restore(); }
});

test("E3: an unrevoked member's subscription is untouched, and a never-revoked member is granted as before", async () => {
  const env = envFor();
  seed(env, R);
  const subs = new Map([["sub_ok", subObj("sub_ok", R)]]);
  const st = stripeFor(subs);
  await hook(env, st.request, "checkout.session.completed", checkoutDone(R, "sub_ok"));
  assert.equal((await membershipRow(env, R)).status, "active");
  assert.equal(subs.get("sub_ok").status, "active");
  assert.equal(env.DB.dupSubs.size, 0);
  assert.ok(!st.calls.some((c) => c.startsWith("DELETE")));
});

// ---------- WH8 (b) / (c) ----------
test("WH8 (b): a subscription event naming a member that does not exist is a 400 (recorded, no row created), not a 500", async () => {
  const env = envFor();
  seed(env, "gh:real");
  const subs = new Map([["sub_ghost", subObj("sub_ghost", "ghost_member_x")]]);
  const st = stripeFor(subs);
  const cap = capture();
  let r;
  try { r = await hook(env, st.request, "customer.subscription.updated", subObj("sub_ghost", "ghost_member_x")); } finally { cap.restore(); }
  assert.equal(r.out.ok, false);
  assert.equal(r.out.status, 400);
  assert.equal(r.out.error, "unknown_member");
  assert.equal(env.DB.billing.has("ghost_member_x"), false, "no billing row for a member that does not exist");
  assert.equal(env.DB.events.has(r.id), true, "recorded so a redelivery is a duplicate");
  assert.ok(cap.lines.some((l) => l.includes("[billing][unknown-member]")));
  // through the route: HTTP 400
  const payload = JSON.stringify({ id: "evt_e_route_b", type: "customer.subscription.updated", livemode: false, data: { object: subObj("sub_ghost", "ghost_member_x") } });
  const t = Math.floor(Date.now() / 1000);
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => String(url).includes("/v1/subscriptions/sub_ghost")
    ? Response.json(subObj("sub_ghost", "ghost_member_x")) : new Response("no", { status: 404 });
  let res;
  try {
    res = await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/billing/webhook", { method: "POST", headers: { "Stripe-Signature": await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t) }, body: payload }), env);
  } finally { globalThis.fetch = origFetch; }
  assert.equal(res.status, 400);
});

test("WH8 (c): a subscription whose Stripe customer is already mapped to another member is a 400 and grants nothing", async () => {
  const env = envFor();
  seed(env, "w8A"); seed(env, "w8B");
  await upsertBilling(env, { member_key: "w8A", stripe_customer_id: "cus_w8A", stripe_subscription_id: "sub_w8a", status: "active", price_id: PRICE });
  const subs = new Map([["sub_w8c", subObj("sub_w8c", "w8B", "active", "cus_w8A")]]);
  const st = stripeFor(subs);
  const cap = capture();
  let r;
  try { r = await hook(env, st.request, "customer.subscription.updated", subObj("sub_w8c", "w8B", "active", "cus_w8A")); } finally { cap.restore(); }
  assert.equal(r.out.ok, false);
  assert.equal(r.out.status, 400);
  assert.equal(r.out.error, "customer_conflict");
  assert.equal(env.DB.billing.has("w8B"), false);
  assert.equal((await membershipRow(env, "w8A")).status, "active", "the real owner of the customer is untouched");
  assert.ok(cap.lines.some((l) => l.includes("[billing][customer-conflict]")));
});

test("WH8: genuine transient failures stay retryable (members lookup error is 503, event not recorded)", async () => {
  const env = envFor();
  seed(env, "gh:transient");
  const subs = new Map([["sub_t", subObj("sub_t", "gh:transient")]]);
  const st = stripeFor(subs);
  env.DB.failMembersLookup = true;
  const cap = capture();
  let r;
  try { r = await hook(env, st.request, "customer.subscription.updated", subObj("sub_t", "gh:transient")); } finally { cap.restore(); }
  assert.equal(r.out.ok, false);
  assert.equal(r.out.status, 503);
  assert.equal(env.DB.events.has(r.id), false);
  env.DB.failMembersLookup = false;
  const again = await hook(env, st.request, "customer.subscription.updated", subObj("sub_t", "gh:transient"));
  assert.equal(again.out.ok, true);
  assert.equal((await membershipRow(env, "gh:transient")).status, "active");
});
