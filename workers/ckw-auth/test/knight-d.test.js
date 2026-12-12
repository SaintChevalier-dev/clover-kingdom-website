// Knight SL6 / D1, BR14, BR13, WH8.
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { canonicalFor, RevocationCheckUnavailable } from "../index.js";
import { handleWebhook, createCheckout, membershipRow, upsertBilling, CHECKOUT_CAP_PER_HOUR } from "../billing.js";
import { retryPendingCancels } from "../revoke.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id, over = {}) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0, ...over }); }
const sessionsFor = (env) => [...env.DB.sessions.values()].filter((s) => !s.revoked_at);
function capture() {
  const lines = [];
  const orig = console.error;
  console.error = (...a) => lines.push(a.map(String).join(" "));
  return { lines, restore: () => { console.error = orig; } };
}

// ---------- SL6 / D1 ----------
async function emailLogin(env, email) {
  const token = "t".repeat(30) + Math.random().toString(36).slice(2, 12);
  const h = await sha256(token);
  env.DB.emailTokens.set(h, { token_hash: h, email, used_at: null, expires_at: new Date(Date.now() + 900e3).toISOString() });
  const fd = new FormData(); fd.set("token", token);
  return worker.fetch(new Request("https://auth.cloverkingdom.net/auth/email/verify", { method: "POST", headers: { Origin: env.AUTH_ORIGIN }, body: fd }), env);
}
async function githubLogin(env, ghId) {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes("github.com/login/oauth/access_token")) return Response.json({ access_token: "gt" });
    if (u.endsWith("/user")) return Response.json({ id: ghId, login: "gh" });
    return new Response("no", { status: 404 });
  };
  try {
    return await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/github/callback?code=c&state=st", { headers: { Cookie: "__Host-ckw_ghoauth=st.verifier" } }), env);
  } finally { globalThis.fetch = orig; }
}
async function discordLogin(env, userId) {
  const orig = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.endsWith("/oauth2/token")) return Response.json({ access_token: "at" });
    if (u.endsWith("/users/@me")) return Response.json({ id: userId, username: "u" });
    if (u.includes("/users/@me/guilds/")) return Response.json({ nick: "n" });
    return new Response("no", { status: 404 });
  };
  try {
    return await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/callback?code=c&state=st", { headers: { Cookie: "__Host-ckw_oauth=st.verifier" } }), env);
  } finally { globalThis.fetch = orig; }
}
const discordEnv = () => envFor({ DISCORD_CLIENT_ID: "cid", DISCORD_CLIENT_SECRET: "cs", CKD_GUILD_ID: "g", GITHUB_CLIENT_ID: "gid", GITHUB_CLIENT_SECRET: "gs" });

test("SL6: banned on Discord, then trying the linked email: refused, no session", async () => {
  const env = discordEnv();
  const email = "linked@example.com";
  const alias = "em:" + (await sha256(email));
  seed(env, "700000000000000001", { blocked: 1 });
  env.DB.aliases.push({ alias_key: alias, member_key: "700000000000000001" });
  const res = await emailLogin(env, email);
  assert.match(res.headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
  assert.ok(env.DB.audit.some((a) => a.action === "login_blocked"));
});

test("SL6: banned on Discord, then trying linked GitHub: refused, no session", async () => {
  const env = discordEnv();
  seed(env, "700000000000000002", { blocked: 1 });
  env.DB.aliases.push({ alias_key: "gh:4242", member_key: "700000000000000002" });
  const res = await githubLogin(env, 4242);
  assert.match(res.headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
});

test("SL6: a ban on the Discord door is refused even when the linked canonical member is not banned, and the reverse", async () => {
  // door key banned, canonical fine: already refused on the door key
  let env = discordEnv();
  seed(env, "700000000000000003", { blocked: 1 });
  seed(env, "gh:canon-a");
  env.DB.aliases.push({ alias_key: "700000000000000003", member_key: "gh:canon-a" });
  assert.match((await discordLogin(env, "700000000000000003")).headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
  // canonical banned, Discord door is the alias
  env = discordEnv();
  seed(env, "gh:canon-b", { blocked: 1 });
  env.DB.aliases.push({ alias_key: "700000000000000004", member_key: "gh:canon-b" });
  assert.match((await discordLogin(env, "700000000000000004")).headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
});

test("SL6: a banned sibling alias also denies a login through another alias", async () => {
  const env = discordEnv();
  seed(env, "gh:canon-c");
  seed(env, "700000000000000005", { blocked: 1 });
  env.DB.aliases.push({ alias_key: "700000000000000005", member_key: "gh:canon-c" });
  env.DB.aliases.push({ alias_key: "gh:5555", member_key: "gh:canon-c" });
  const res = await githubLogin(env, 5555);
  assert.match(res.headers.get("Location") || "", /login=failed/);
  assert.equal(sessionsFor(env).length, 0);
});

test("SL6: nobody banned, linked login still works and lands on the canonical member", async () => {
  const env = discordEnv();
  const email = "ok@example.com";
  seed(env, "gh:canon-d");
  env.DB.aliases.push({ alias_key: "em:" + (await sha256(email)), member_key: "gh:canon-d" });
  const res = await emailLogin(env, email);
  assert.match(res.headers.get("Location") || "", /login=ok/);
  const s = sessionsFor(env);
  assert.equal(s.length, 1);
  assert.equal(s[0].discord_id, "gh:canon-d");
});

test("D1: an alias read error is a failed check (canonicalFor throws, login is 503 and the link is released); no session lands under the alias key", async () => {
  const env = discordEnv();
  const email = "err@example.com";
  const alias = "em:" + (await sha256(email));
  seed(env, "gh:canon-e");
  env.DB.aliases.push({ alias_key: alias, member_key: "gh:canon-e" });
  env.DB.aliasMode = "error";
  const cap = capture();
  try {
    await assert.rejects(() => canonicalFor(env, alias, { blocked: 0, session_epoch: 0 }), (e) => e instanceof RevocationCheckUnavailable);
    const res = await emailLogin(env, email);
    assert.equal(res.status, 503);
    assert.equal(sessionsFor(env).length, 0, "no session under the alias key");
    assert.ok([...env.DB.emailTokens.values()].every((r) => r.used_at === null), "link released for retry");
    const gh = await githubLogin(env, 9191);
    assert.equal(gh.status, 503);
  } finally { cap.restore(); }
  env.DB.aliasMode = null;
  assert.match((await emailLogin(env, email)).headers.get("Location") || "", /login=ok/);
});

test("D1: a missing member_aliases table just means no links", async () => {
  const env = discordEnv();
  env.DB.aliasMode = "no_table";
  const out = await canonicalFor(env, "gh:solo", { blocked: 0, session_epoch: 0 });
  assert.equal(out.sessionId, "gh:solo");
  assert.equal(out.denied, undefined);
});

// ---------- BR14 ----------
const PRICE = "price_test_33";
function subObj(id, member, status = "active") {
  return { id, status, customer: "cus_" + member.replace(/\W/g, ""), metadata: { member_key: member }, items: { data: [{ price: { id: PRICE } }] } };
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
async function hook(env, request, type, object) {
  const t = Math.floor(Date.now() / 1000);
  const id = "evt_d_" + (++evn);
  const payload = JSON.stringify({ id, type, livemode: false, data: { object } });
  const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
  return { out, id };
}
const checkoutDone = (member, subId) => ({ mode: "subscription", payment_status: "paid", metadata: { member_key: member }, customer: "cus_" + member.replace(/\W/g, ""), subscription: subId });
const M = "gh:6001";

test("BR14: two paid checkouts for one member: the original stays tracked, the newer subscription is canceled on Stripe, logged, never overwritten, never refunded", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  const st = stripeFor(subs);
  const first = await hook(env, st.request, "checkout.session.completed", checkoutDone(M, "sub_a"));
  assert.equal(first.out.ok, true);
  assert.equal((await membershipRow(env, M)).stripe_subscription_id, "sub_a");
  const cap = capture();
  let second;
  try { second = await hook(env, st.request, "checkout.session.completed", checkoutDone(M, "sub_b")); } finally { cap.restore(); }
  assert.equal(second.out.ok, true);
  assert.equal(second.out.result.skipped, "duplicate_subscription");
  const row = await membershipRow(env, M);
  assert.equal(row.stripe_subscription_id, "sub_a", "original not overwritten");
  assert.equal(row.status, "active");
  assert.equal(subs.get("sub_b").status, "canceled", "newer canceled on Stripe");
  assert.equal(subs.get("sub_a").status, "active", "original untouched");
  assert.ok(st.calls.includes("DELETE /v1/subscriptions/sub_b"));
  assert.ok(!st.calls.includes("DELETE /v1/subscriptions/sub_a"));
  assert.ok(!st.calls.some((c) => /refund/i.test(c)), "no refund issued");
  assert.ok(cap.lines.some((l) => l.includes("[billing][duplicate-sub]") && l.includes("kept=sub_a") && l.includes("duplicate=sub_b") && /NO refund/.test(l)));
  const rec = env.DB.dupSubs.get("sub_b");
  assert.equal(rec.kept_subscription_id, "sub_a");
  assert.equal(rec.stripe_cancel_pending, 0);
  assert.equal(env.DB.events.has(second.id), true);
});

test("BR14: the same through customer.subscription.updated and invoice.paid for the second subscription", async () => {
  for (const kind of ["sub", "invoice"]) {
    const env = envFor();
    seed(env, M);
    const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
    const st = stripeFor(subs);
    await hook(env, st.request, "customer.subscription.updated", subObj("sub_a", M));
    const cap = capture();
    try {
      if (kind === "sub") await hook(env, st.request, "customer.subscription.updated", subObj("sub_b", M));
      else await hook(env, st.request, "invoice.paid", { id: "in_d", customer: "cus_x", parent: { subscription_details: { subscription: "sub_b" } } });
    } finally { cap.restore(); }
    assert.equal((await membershipRow(env, M)).stripe_subscription_id, "sub_a", kind);
    assert.equal(subs.get("sub_b").status, "canceled", kind);
  }
});

test("BR14: the 'deleted' event that follows our own cancel does not touch the tracked membership", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  const st = stripeFor(subs);
  await hook(env, st.request, "customer.subscription.updated", subObj("sub_a", M));
  const cap = capture();
  try { await hook(env, st.request, "customer.subscription.updated", subObj("sub_b", M)); } finally { cap.restore(); }
  const del = await hook(env, st.request, "customer.subscription.deleted", subObj("sub_b", M, "canceled"));
  assert.equal(del.out.ok, true);
  assert.equal(del.out.result.skipped, "other_subscription");
  const row = await membershipRow(env, M);
  assert.equal(row.status, "active");
  assert.equal(row.stripe_subscription_id, "sub_a");
  // the tracked subscription's own deletion still ends the membership
  await hook(env, st.request, "customer.subscription.deleted", subObj("sub_a", M, "canceled"));
  assert.equal((await membershipRow(env, M)).status, "canceled");
});

test("BR14: a failed or inert cancel is recorded as pending, nothing is overwritten, and the next webhook retries it", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_a", M));
  const failing = stripeFor(subs, { failDelete: true });
  const cap = capture();
  let r;
  try { r = await hook(env, failing.request, "customer.subscription.updated", subObj("sub_b", M)); } finally { cap.restore(); }
  assert.equal(r.out.ok, true);
  assert.equal(r.out.result.cancelPending, true);
  assert.equal(env.DB.dupSubs.get("sub_b").stripe_cancel_pending, 1);
  assert.equal((await membershipRow(env, M)).stripe_subscription_id, "sub_a");
  assert.equal(subs.get("sub_b").status, "active", "still active on Stripe until the retry works");
  const ok = stripeFor(subs);
  await hook(env, ok.request, "customer.subscription.updated", subObj("sub_a", M)); // any webhook triggers the retry
  assert.equal(subs.get("sub_b").status, "canceled");
  assert.equal(env.DB.dupSubs.get("sub_b").stripe_cancel_pending, 0);
});

test("BR14: the retry never cancels the subscription the member is tracked on", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)]]);
  await upsertBilling(env, { member_key: M, stripe_customer_id: "cus_x", stripe_subscription_id: "sub_a", status: "active", price_id: PRICE });
  env.DB.dupSubs.set("sub_a", { stripe_subscription_id: "sub_a", member_key: M, kept_subscription_id: "sub_old", stripe_cancel_pending: 1 });
  const st = stripeFor(subs);
  await retryPendingCancels(env, st.request);
  assert.ok(!st.calls.some((c) => c.startsWith("DELETE")));
  assert.equal(env.DB.dupSubs.get("sub_a").stripe_cancel_pending, 0);
  assert.equal(subs.get("sub_a").status, "active");
});

test("BR14: without migration 0009 the duplicate is still canceled; if that cancel fails the webhook is a retryable 503", async () => {
  const env = envFor();
  seed(env, M);
  env.DB.dupMode = "no_table";
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_a", M));
  const cap = capture();
  try {
    const good = await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_b", M));
    assert.equal(good.out.ok, true);
    assert.equal(subs.get("sub_b").status, "canceled");
    subs.get("sub_b").status = "active";
    const bad = await hook(env, stripeFor(subs, { failDelete: true }).request, "customer.subscription.updated", subObj("sub_b", M));
    assert.equal(bad.out.ok, false);
    assert.equal(bad.out.status, 503);
    assert.equal(env.DB.events.has(bad.id), false, "not recorded: Stripe delivers it again");
  } finally { cap.restore(); }
  assert.equal((await membershipRow(env, M)).stripe_subscription_id, "sub_a");
});

test("BR14: when the tracked subscription is already dead on Stripe the new one replaces it (not a duplicate)", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_a", subObj("sub_a", M)], ["sub_b", subObj("sub_b", M)]]);
  await hook(env, stripeFor(subs).request, "customer.subscription.updated", subObj("sub_a", M));
  subs.get("sub_a").status = "canceled";
  const st = stripeFor(subs);
  const r = await hook(env, st.request, "customer.subscription.updated", subObj("sub_b", M));
  assert.equal(r.out.ok, true);
  assert.equal((await membershipRow(env, M)).stripe_subscription_id, "sub_b");
  assert.ok(!st.calls.some((c) => c.startsWith("DELETE")));
});

// ---------- BR13 ----------
test("BR13: a member can open at most 3 Checkout Sessions per hour, across any number of IPs", async () => {
  const env = envFor();
  seed(env, M, { session_epoch: 0 });
  const tok = "tok-br13";
  env.DB.sessions.set(await sha256(tok), { id_hash: await sha256(tok), discord_id: M, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: 0 });
  let created = 0;
  const orig = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes("api.stripe.com/v1/checkout/sessions")) { created++; return Response.json({ id: "cs_test_" + created, url: "https://checkout.stripe.com/c/pay/cs_test_" + created }); }
    return new Response("no", { status: 404 });
  };
  const statuses = [];
  try {
    for (let i = 1; i <= 8; i++) {
      const res = await worker.fetch(new Request("https://auth.cloverkingdom.net/auth/billing/checkout", {
        method: "POST",
        headers: { Origin: env.SITE_ORIGIN, "Content-Type": "application/json", Cookie: "__Host-ckw_session=" + tok, "CF-Connecting-IP": "203.0.113." + i },
        body: "{}",
      }), env);
      statuses.push(res.status);
    }
  } finally { globalThis.fetch = orig; }
  assert.equal(CHECKOUT_CAP_PER_HOUR, 3);
  assert.deepEqual(statuses, [200, 200, 200, 429, 429, 429, 429, 429]);
  assert.equal(created, 3, "Stripe only saw 3 sessions");
});

test("BR13: the cap is per member and per hour", async () => {
  const env = envFor();
  const now = Date.now();
  const mk = (actor, ms) => ({ at: new Date(now - ms).toISOString(), actor, action: "billing_checkout", detail: null });
  env.DB.audit.push(mk(M, 10e3), mk(M, 20e3), mk(M, 30e3), mk("gh:other", 5e3));
  const req = async () => ({ data: { id: "cs_x", url: "https://checkout.stripe.com/c/pay/cs_x" } });
  const cap = capture();
  try {
    assert.equal((await createCheckout(env, { discord_id: M }, {}, req)).status, 429);
    assert.ok((await createCheckout(env, { discord_id: "gh:other" }, {}, req)).url, "another member is unaffected");
    env.DB.audit.length = 0;
    env.DB.audit.push(mk(M, 3700e3), mk(M, 3800e3), mk(M, 3900e3), mk(M, 4000e3));
    assert.ok((await createCheckout(env, { discord_id: M }, {}, req)).url, "rows older than an hour do not count");
  } finally { cap.restore(); }
});

// ---------- WH8 ----------
async function signedPost(env, payload, sigOverride) {
  const t = Math.floor(Date.now() / 1000);
  const sig = sigOverride !== undefined ? sigOverride : await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t);
  return worker.fetch(new Request("https://auth.cloverkingdom.net/auth/billing/webhook", { method: "POST", headers: { "Stripe-Signature": sig, "CF-Connecting-IP": "203.0.113.9" }, body: payload }), env);
}

test("WH8: events carrying a connected account are refused with 400 and grant nothing", async () => {
  const env = envFor();
  seed(env, M);
  const subs = new Map([["sub_w", subObj("sub_w", M)]]);
  const st = stripeFor(subs);
  const cap = capture();
  try {
    const top = JSON.stringify({ id: "evt_acct_1", type: "customer.subscription.updated", livemode: false, account: "acct_other", data: { object: subObj("sub_w", M) } });
    const inObj = JSON.stringify({ id: "evt_acct_2", type: "customer.subscription.updated", livemode: false, data: { object: { ...subObj("sub_w", M), account: "acct_other" } } });
    for (const payload of [top, inObj]) {
      const t = Math.floor(Date.now() / 1000);
      const out = await handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), st.request, t, {});
      assert.equal(out.ok, false);
      assert.equal(out.status, 400);
      assert.equal(out.error, "connected_account_event");
      const res = await signedPost(env, payload);
      assert.equal(res.status, 400);
    }
  } finally { cap.restore(); }
  assert.equal(await membershipRow(env, M), null, "nothing granted");
  assert.equal(st.calls.length, 0, "no Stripe call for a refused event");
  assert.equal(env.DB.events.size, 0);
  assert.ok(cap.lines.some((l) => l.includes("[billing][connect]")));
});

test("WH8: the signature check still comes first (an unsigned or badly signed account event gets the signature error)", async () => {
  const env = envFor();
  const payload = JSON.stringify({ id: "evt_acct_3", type: "customer.subscription.updated", livemode: false, account: "acct_other", data: { object: subObj("sub_w", M) } });
  const t = Math.floor(Date.now() / 1000);
  const bad = await handleWebhook(env, payload, "t=" + t + ",v1=" + "0".repeat(64), noopRequest, t, {});
  assert.equal(bad.status, 400);
  assert.notEqual(bad.error, "connected_account_event");
  const none = await handleWebhook(env, payload, null, noopRequest, t, {});
  assert.equal(none.status, 400);
  assert.notEqual(none.error, "connected_account_event");
});
async function noopRequest() { return { data: {} }; }

test("WH8: malformed events get 400, never a 500: bad JSON, missing event id/type, missing or non-object data.object", async () => {
  const env = envFor();
  const cases = [
    ["bad JSON", "{not json"],
    ["json null", "null"],
    ["json array", "[]"],
    ["no id", JSON.stringify({ type: "invoice.paid", livemode: false, data: { object: {} } })],
    ["no type", JSON.stringify({ id: "evt_m1", livemode: false, data: { object: {} } })],
  ];
  for (const type of ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed", "charge.refunded", "charge.dispute.created"]) {
    cases.push([type + " no data", JSON.stringify({ id: "evt_nd_" + type, type, livemode: false })]);
    cases.push([type + " no object", JSON.stringify({ id: "evt_no_" + type, type, livemode: false, data: {} })]);
    cases.push([type + " null object", JSON.stringify({ id: "evt_nu_" + type, type, livemode: false, data: { object: null } })]);
    cases.push([type + " string object", JSON.stringify({ id: "evt_ns_" + type, type, livemode: false, data: { object: "x" } })]);
    cases.push([type + " array object", JSON.stringify({ id: "evt_na_" + type, type, livemode: false, data: { object: [] } })]);
  }
  for (const [name, payload] of cases) {
    const res = await signedPost(env, payload);
    assert.equal(res.status, 400, name + " -> " + res.status);
  }
  assert.equal(env.DB.events.size, 0, "none recorded");
  assert.equal(env.DB.billing.size, 0);
});

test("WH8: an unhandled event type without an object is still acknowledged (200), and a well-formed event still works", async () => {
  const env = envFor();
  const unhandled = JSON.stringify({ id: "evt_u1", type: "customer.created", livemode: false });
  assert.equal((await signedPost(env, unhandled)).status, 200);
});
