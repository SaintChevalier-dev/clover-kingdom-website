// Knight money amber: checkout reused a linked key's Stripe customer for a payer with no customer of their own.
// An alias with no own billing, linked to a main account with a canceled row holding cus_canon, got a Checkout
// Session with customer=cus_canon and metadata=alias; the completed webhook rejected it (400 customer_conflict)
// after the $33 was captured.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCheckout, handleWebhook, upsertBilling, membershipRow } from "../billing.js";
import { isRevokedForMember } from "../revoke-state.js";
import { envFor, signWebhook } from "./support/auth-db.js";

const OWNER = "284731104999768067";
function seed(env, id) { env.DB.members.set(id, { discord_id: id, display_name: "M", blocked: 0, session_epoch: 0 }); }
function link(env, alias, canon) { env.DB.aliases.push({ alias_key: alias, member_key: canon }); }
async function bill(env, key, cus, sub, status) {
  seed(env, key);
  await upsertBilling(env, { member_key: key, stripe_customer_id: cus, stripe_subscription_id: sub, status, price_id: "price_test_33" });
}
function stripeMock(subs = {}) {
  const calls = [];
  const request = async (_e, method, path, params) => {
    calls.push({ call: method + " " + path, params });
    if (method === "POST" && path === "/v1/checkout/sessions") return { data: { id: "cs_new", url: "https://checkout.stripe.com/c/pay/cs_new" } };
    if (path.startsWith("/v1/subscriptions/")) {
      const id = decodeURIComponent(path.split("/").pop());
      return { data: subs[id] || { id, status: "active", items: { data: [{ price: { id: "price_test_33" } }] } } };
    }
    return { data: {} };
  };
  return { request, calls };
}
const checkoutParams = (st) => st.calls.find((c) => c.call === "POST /v1/checkout/sessions").params;
let evn = 0;
async function hook(env, type, object, request) {
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({ id: "evt_cc_" + (++evn), type, livemode: false, created: t, data: { object } });
  return handleWebhook(env, payload, await signWebhook(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t, {});
}
const quiet = async (fn) => { const c = console.error; console.error = () => {}; try { return await fn(); } finally { console.error = c; } };

for (const [label, main] of [["non-owner", "main_cc"], ["owner", OWNER]]) {
  test(`alias with no own billing linked to a ${label} main (canceled, cus_canon): checkout carries no customer`, async () => {
    const env = envFor();
    await bill(env, main, "cus_canon_" + label.replace(/\W/g, ""), "sub_canon", "canceled");
    const alias = "em:alias_" + label.replace(/\W/g, "");
    seed(env, alias);
    link(env, alias, main);
    const st = stripeMock();
    const out = await quiet(() => createCheckout(env, { discord_id: alias }, {}, st.request));
    assert.ok(out.url, JSON.stringify(out));
    const p = checkoutParams(st);
    assert.equal(p.customer, undefined, "no linked customer reused");
    assert.equal(p.metadata.member_key, alias);
  });

  test(`completed webhook for the alias's fresh-customer session grants the alias (${label} main)`, async () => {
    const env = envFor();
    await bill(env, main, "cus_canon2_" + label.replace(/\W/g, ""), "sub_canon2", "canceled");
    const alias = "em:alias2_" + label.replace(/\W/g, "");
    seed(env, alias);
    link(env, alias, main);
    const fresh = "cus_fresh_" + label.replace(/\W/g, "");
    const sub = { id: "sub_fresh_" + label.replace(/\W/g, ""), status: "active", customer: fresh, metadata: { member_key: alias }, items: { data: [{ price: { id: "price_test_33" } }] }, livemode: false };
    const st = stripeMock({ [sub.id]: sub });
    const session = { id: "cs_done", object: "checkout.session", mode: "subscription", payment_status: "paid", metadata: { member_key: alias }, customer: fresh, subscription: sub.id };
    const out = await quiet(() => hook(env, "checkout.session.completed", session, st.request));
    assert.equal(out.ok, true, JSON.stringify(out));
    const row = await membershipRow(env, alias);
    assert.equal(row && row.status, "active", "alias granted");
    assert.equal(row.stripe_customer_id, fresh);
  });

  test(`refund of the alias's fresh-customer charge revokes the alias, not the ${label} main`, async () => {
    const env = envFor();
    await bill(env, main, "cus_canon3_" + label.replace(/\W/g, ""), "sub_canon3", "canceled");
    const alias = "em:alias3_" + label.replace(/\W/g, "");
    await bill(env, alias, "cus_fresh3_" + label.replace(/\W/g, ""), "sub_fresh3", "active");
    link(env, alias, main);
    const ch = { id: "ch_alias", object: "charge", amount: 3300, amount_refunded: 3300, refunded: true, customer: "cus_fresh3_" + label.replace(/\W/g, ""), livemode: false, metadata: { member_key: alias } };
    const out = await quiet(() => hook(env, "charge.refunded", ch, stripeMock().request));
    assert.equal(out.ok, true, JSON.stringify(out));
    assert.equal(await isRevokedForMember(env, alias), true, "alias revoked");
    const rows = env.DB.revocations.filter((r) => r.action === "revoke");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].member_key, alias, "the revoke row is recorded on the alias, the payer");
    if (main === OWNER) assert.equal(await isRevokedForMember(env, main), false, "owner main not refused by the alias's revocation");
    // A non-owner main linked to the alias is the same person, so the linked revocation follows the link (SL6).
  });
}

test("payer's own canceled customer is still reused for that same payer", async () => {
  const env = envFor();
  await bill(env, "self_cc", "cus_self", "sub_self", "canceled");
  const st = stripeMock();
  await quiet(() => createCheckout(env, { discord_id: "self_cc" }, {}, st.request));
  assert.equal(checkoutParams(st).customer, "cus_self");
});

test("G1 unchanged: alias checkout is still refused when the linked main is active", async () => {
  const env = envFor();
  await bill(env, "main_g1", "cus_main_g1", "sub_main_g1", "active");
  seed(env, "em:alias_g1");
  link(env, "em:alias_g1", "main_g1");
  const out = await quiet(() => createCheckout(env, { discord_id: "em:alias_g1" }, {}, stripeMock().request));
  assert.equal(out.status, 409);
  assert.equal(out.error, "already_active");
});
