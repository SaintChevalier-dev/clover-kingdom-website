// Knight G1 (a linked alias could open a second $33 checkout, and the BR14 duplicate check read only the event's own
// key) and G2 (a blocked alias linked to the owner locked the owner's session out through the E1 group ban).
import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { checkBanAllowed, isOwnerKey } from "../index.js";
import { createCheckout, handleWebhook } from "../billing.js";
import { retryPendingCancels } from "../revoke.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
async function sha256(s) { return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
function seed(env, id, over = {}) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0, ...over }); }
async function giveSession(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const reqWith = (tok, path, method = "GET") => new Request("https://auth.cloverkingdom.net" + path, { method, headers: { Cookie: "__Host-ckw_session=" + tok, Origin: "https://cloverkingdom.net" } });
function capture() {
  const orig = console.error;
  console.error = () => {};
  return { restore: () => { console.error = orig; } };
}
const PRICE = "price_test_33";
const OWNER = "gh:223178989";
function subObj(id, member, status = "active", customer) {
  return { id, status, customer: customer || "cus_" + member.replace(/\W/g, ""), metadata: { member_key: member }, items: { data: [{ price: { id: PRICE } }] } };
}
function stripeFor(subs, opts = {}) {
  const calls = [];
  const request = async (_env, method, path) => {
    calls.push(method + " " + path);
    if (method === "POST" && path === "/v1/checkout/sessions") return { data: { id: "cs_new", url: "https://checkout.stripe.com/c/pay/cs_new" } };
    const m = path.match(/^\/v1\/subscriptions\/(.+)$/);
    if (m) {
      const s = subs.get(decodeURIComponent(m[1]));
      if (!s) return { error: "stripe_error", status: 404, data: {} };
      if (method === "DELETE") { s.status = "canceled"; return { data: s }; }
      return { data: { ...s } };
    }
    return { data: {} };
  };
  return { request, calls };
}
let evn = 0;
async function hook(env, request, type, object) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_g_" + (++evn), type, livemode: false, created: t, data: { object } });
  return handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
}
function bill(env, id, sub, status = "active") {
  env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id.replace(/\W/g, ""), stripe_subscription_id: sub, status, price_id: PRICE, current_period_end: null });
}
function link(env, alias, canon) { env.DB.aliases.push({ alias_key: alias, member_key: canon }); }

// ---------- G1 ----------
test("G1: a linked alias cannot open a checkout when the main member is already paid", async () => {
  const env = envFor();
  seed(env, "main1", {}); seed(env, "em:alias1");
  bill(env, "main1", "sub_main1");
  link(env, "em:alias1", "main1");
  const st = stripeFor(new Map());
  const out = await createCheckout(env, { discord_id: "em:alias1" }, {}, st.request);
  assert.equal(out.status, 409);
  assert.equal(out.error, "already_active");
  assert.ok(!st.calls.some((c) => c.includes("/v1/checkout/sessions")), "no Checkout Session opened");
});

test("G1: the main member cannot open a checkout when a linked alias is already paid", async () => {
  const env = envFor();
  seed(env, "main2"); seed(env, "em:alias2");
  bill(env, "em:alias2", "sub_alias2");
  link(env, "em:alias2", "main2");
  const out = await createCheckout(env, { discord_id: "main2" }, {}, stripeFor(new Map()).request);
  assert.equal(out.status, 409);
  assert.equal(out.error, "already_active");
});

test("G1: checkout fails closed (503, Retry-After 30) when the linked group cannot be read", async () => {
  const env = envFor();
  seed(env, "em:alias3");
  env.DB.aliasMode = "error";
  const out = await createCheckout(env, { discord_id: "em:alias3" }, {}, stripeFor(new Map()).request);
  assert.equal(out.status, 503);
  assert.equal(out.retryAfter, 30);
});

test("G1: a second subscription on a linked alias is canceled and logged in stripe_duplicate_subs", async () => {
  const env = envFor();
  seed(env, "main4"); seed(env, "em:alias4");
  bill(env, "main4", "sub_main4");
  link(env, "em:alias4", "main4");
  const subs = new Map([["sub_main4", subObj("sub_main4", "main4")], ["sub_alias4", subObj("sub_alias4", "em:alias4")]]);
  const st = stripeFor(subs);
  const cap = capture();
  let out;
  try { out = await hook(env, st.request, "customer.subscription.created", subObj("sub_alias4", "em:alias4")); } finally { cap.restore(); }
  assert.equal(out.ok, true);
  assert.equal(subs.get("sub_alias4").status, "canceled", "duplicate canceled on Stripe");
  assert.equal(subs.get("sub_main4").status, "active", "kept subscription untouched");
  const d = env.DB.dupSubs.get("sub_alias4");
  assert.ok(d, "duplicate row logged");
  assert.equal(d.kept_subscription_id, "sub_main4");
  assert.equal(env.DB.billing.get("main4").stripe_subscription_id, "sub_main4", "tracked row not overwritten");
});

test("G1: the grant-time duplicate check fails closed (503) when the linked group cannot be read", async () => {
  const env = envFor();
  seed(env, "em:alias5");
  env.DB.aliasMode = "error";
  const subs = new Map([["sub_a5", subObj("sub_a5", "em:alias5")]]);
  const cap = capture();
  let out;
  try { out = await hook(env, stripeFor(subs).request, "customer.subscription.created", subObj("sub_a5", "em:alias5")); } finally { cap.restore(); }
  assert.equal(out.ok, false);
  assert.equal(out.status, 503);
  assert.equal(subs.get("sub_a5").status, "active");
});

test("G1: the duplicate-cancel retry never cancels a subscription tracked under a linked key", async () => {
  const env = envFor();
  seed(env, "main6"); seed(env, "em:alias6");
  bill(env, "main6", "sub_kept6");
  link(env, "em:alias6", "main6");
  env.DB.dupSubs.set("sub_kept6", { stripe_subscription_id: "sub_kept6", member_key: "em:alias6", kept_subscription_id: "sub_old6", stripe_cancel_pending: 1 });
  const subs = new Map([["sub_kept6", subObj("sub_kept6", "main6")]]);
  const cap = capture();
  try { await retryPendingCancels(env, stripeFor(subs).request); } finally { cap.restore(); }
  assert.equal(subs.get("sub_kept6").status, "active");
});

// ---------- G2 ----------
async function ownerSetup(ownerBlocked = 0) {
  const env = envFor();
  seed(env, OWNER, { blocked: ownerBlocked });
  seed(env, "em:owneralias", { blocked: 1 });
  link(env, "em:owneralias", OWNER);
  const tok = await giveSession(env, OWNER, "tok-owner");
  return { env, tok };
}

test("G2: a blocked alias linked to the owner does not lock the owner's session out", async () => {
  const { env, tok } = await ownerSetup();
  const me = await worker.fetch(reqWith(tok, "/api/me"), env);
  assert.equal(me.status, 200);
  const lib = await worker.fetch(reqWith(tok, "/api/library-access"), env);
  assert.equal(lib.status, 200);
  assert.equal((await lib.json()).owner, true);
  const minted = await worker.fetch(reqWith(tok, "/api/sage-pass"), env);
  const pass = (await minted.json()).pass;
  const v = await worker.fetch(new Request("https://auth.cloverkingdom.net/api/sage-pass/verify", { method: "POST", headers: { Authorization: "Bearer " + pass } }), env);
  assert.equal(v.status, 200);
});

test("G2: a ban on the owner key itself still applies", async () => {
  const { env, tok } = await ownerSetup(1);
  const me = await worker.fetch(reqWith(tok, "/api/me"), env);
  assert.equal(me.status, 401);
});

test("G2: the blocked alias linked to the owner stays blocked and does not inherit owner rights", async () => {
  const { env } = await ownerSetup();
  const tokA = await giveSession(env, "em:owneralias", "tok-alias");
  const me = await worker.fetch(reqWith(tokA, "/api/me"), env);
  assert.equal(me.status, 401, "blocked alias session stays signed out");
  // Unblock the alias: it is signed in, but it is not the owner.
  env.DB.members.get("em:owneralias").blocked = 0;
  const lib = await worker.fetch(reqWith(tokA, "/api/library-access"), env);
  if (lib.status === 200) assert.equal((await lib.json()).owner, false);
});

test("G2 (a): blocking is refused for an owner key and for any key linked to an owner key", async () => {
  const env = envFor();
  seed(env, OWNER); seed(env, "em:owneralias"); seed(env, "plain"); seed(env, "em:plainalias");
  link(env, "em:owneralias", OWNER);
  link(env, "em:plainalias", "plain");
  assert.equal(isOwnerKey(OWNER), true);
  assert.deepEqual(await checkBanAllowed(env, OWNER), { ok: false, status: 409, error: "owner_key_cannot_be_banned" });
  assert.deepEqual(await checkBanAllowed(env, "em:owneralias"), { ok: false, status: 409, error: "linked_to_owner_cannot_be_banned" });
  assert.deepEqual(await checkBanAllowed(env, "plain"), { ok: true });
  assert.deepEqual(await checkBanAllowed(env, "em:plainalias"), { ok: true });
  env.DB.aliasMode = "error";
  const r = await checkBanAllowed(env, "plain");
  assert.equal(r.status, 503, "alias read failure refuses (fail closed)");
});

test("G2: an owner login door is not denied by a blocked linked alias; other doors still are", async () => {
  const { canonicalFor } = await import("../index.js");
  const env = envFor();
  seed(env, OWNER); seed(env, "em:owneralias", { blocked: 1 }); seed(env, "plain");
  link(env, "em:owneralias", OWNER);
  link(env, "em:plainalias2", "plain");
  env.DB.members.set("em:plainalias2", { discord_id: "em:plainalias2", blocked: 1, session_epoch: 0 });
  const o = await canonicalFor(env, OWNER, { blocked: 0, session_epoch: 0 });
  assert.equal(o.denied, undefined);
  assert.equal(o.sessionId, OWNER, "owner keeps its own key");
  const p = await canonicalFor(env, "plain", { blocked: 0, session_epoch: 0 });
  assert.equal(p.denied, "blocked", "non-owner door still follows linked bans");
});
