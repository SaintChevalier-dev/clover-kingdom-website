import { test } from "node:test";
import assert from "node:assert/strict";
import {
  PAID_STATUSES, isPaidStatus, webverseAllowed, normalizeStatus, stripeMode,
  chargesAllowed, checkoutRedirectOk, portalRedirectOk, safeReturnTo,
  membershipView, verifyStripeSignature, formBody, handleWebhook,
  fulfillCheckoutSession, createCheckout, createPortal, syncCheckoutSession,
  upsertBilling, membershipRow, stripeEventSeen, memberKeyFromMetadata,
  priceMatchesMembership, livemodeMatchesKey, LIVE_PRICE_ID, stripeSecret,
  stripePriceId, invoiceSubscriptionId,
} from "../billing.js";

async function sign(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return "t=" + t + ",v1=" + hex;
}

class FakeDB {
  constructor() {
    this.billing = new Map();
    this.events = new Map();
  }
  prepare(sql) {
    const self = this;
    const binds = [];
    const stmt = {
      bind(...args) { binds.push(...args); return stmt; },
      async all() { return { results: [] }; },
      async first() {
        // WH8 (b): every member exists in this fake unless a test lists the key in noMembers.
        if (/FROM members WHERE discord_id/.test(sql)) return (self.noMembers && self.noMembers.has(binds[0])) ? null : { ok: 1 };
        if (/FROM stripe_events WHERE event_id/.test(sql)) return self.events.get(binds[0]) || null;
        if (/FROM member_billing WHERE member_key/.test(sql)) return self.billing.get(binds[0]) || null;
        if (/FROM member_billing WHERE stripe_customer_id/.test(sql)) {
          for (const row of self.billing.values()) if (row.stripe_customer_id === binds[0]) return row;
          return null;
        }
        return null;
      },
      async run() {
        if (/INSERT OR IGNORE INTO stripe_events/.test(sql)) {
          const [id, type, at] = binds;
          if (self.events.has(id)) return { meta: { changes: 0 } };
          self.events.set(id, { event_id: id, type, processed_at: at });
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO member_billing/.test(sql)) {
          const [member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at] = binds;
          const prev = self.billing.get(member_key) || {};
          const row = {
            member_key,
            stripe_customer_id: stripe_customer_id || prev.stripe_customer_id || null,
            stripe_subscription_id: stripe_subscription_id || prev.stripe_subscription_id || null,
            status,
            price_id: price_id || prev.price_id || null,
            current_period_end: current_period_end || prev.current_period_end || null,
            created_at: prev.created_at || created_at,
            updated_at,
          };
          self.billing.set(member_key, row);
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
    };
    return stmt;
  }
}

function envFor(overrides = {}) {
  return {
    STRIPE_SECRET_KEY_TEST: "sk_test_dummy",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    STRIPE_PRICE_ID_TEST: "price_test_33",
    SITE_ORIGIN: "https://cloverkingdom.net",
    DB: new FakeDB(),
    ...overrides,
  };
}

test("paid statuses and owner bypass", () => {
  assert.equal(isPaidStatus("active"), true);
  assert.equal(isPaidStatus("trialing"), true);
  assert.equal(isPaidStatus("past_due"), false);
  assert.equal(isPaidStatus("canceled"), false);
  assert.equal(isPaidStatus("none"), false);
  assert.equal(webverseAllowed(false, "active"), true);
  assert.equal(webverseAllowed(false, "past_due"), false);
  assert.equal(webverseAllowed(true, "none"), true);
  assert.equal(normalizeStatus("cancelled"), "canceled");
  assert.deepEqual(membershipView({ status: "active" }, false), { membershipStatus: "active", membershipPaid: true, webverse: true });
  assert.deepEqual(membershipView(null, true), { membershipStatus: "none", membershipPaid: false, webverse: true });
  assert.ok(PAID_STATUSES.has("active"));
});

test("charge gate: test keys allowed, live keys blocked unless flagged", () => {
  assert.equal(stripeMode("sk_test_abc"), "test");
  assert.equal(stripeMode("rk_live_abc"), "live");
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY: "sk_test_abc" }), true);
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY_TEST: "sk_test_abc" }), true);
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY: "sk_live_abc" }), false);
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY_LIVE: "sk_live_abc" }), false);
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_LIVE_CHARGES: "1" }), true);
  assert.equal(chargesAllowed({ STRIPE_SECRET_KEY_LIVE: "rk_live_abc", STRIPE_LIVE_CHARGES: "1" }), true);
  assert.equal(chargesAllowed({}), false);
  assert.equal(stripeSecret({ STRIPE_SECRET_KEY_TEST: "sk_test_abc" }), "sk_test_abc");
  assert.equal(stripePriceId({ STRIPE_SECRET_KEY_TEST: "sk_test_abc", STRIPE_PRICE_ID: LIVE_PRICE_ID }), "");
  assert.equal(stripePriceId({ STRIPE_SECRET_KEY_TEST: "sk_test_abc", STRIPE_PRICE_ID_TEST: "price_test_33" }), "price_test_33");
});

test("redirect and return path checks", () => {
  assert.equal(checkoutRedirectOk("https://checkout.stripe.com/c/pay/cs_test_123"), true);
  assert.equal(checkoutRedirectOk("https://evil.example/cs_test_123"), false);
  assert.equal(checkoutRedirectOk("http://checkout.stripe.com/c/pay/x"), false);
  assert.equal(portalRedirectOk("https://billing.stripe.com/p/session/test"), true);
  assert.equal(safeReturnTo("/classic/"), "/classic/");
  assert.equal(safeReturnTo("https://evil.example/"), "/");
  assert.equal(safeReturnTo("/"), "/");
});

test("form body flattens Stripe line items", () => {
  const s = formBody({ mode: "subscription", line_items: [{ price: "price_1", quantity: 1 }], metadata: { member_key: "m1" } }).toString();
  assert.ok(s.includes("mode=subscription"));
  assert.equal(s, "mode=subscription&line_items%5B0%5D%5Bprice%5D=price_1&line_items%5B0%5D%5Bquantity%5D=1&metadata%5Bmember_key%5D=m1");
});

test("webhook signature accepts a fresh v1 and rejects a bad or old one", async () => {
  const secret = "whsec_test_secret";
  const payload = "{\"id\":\"evt_1\"}";
  const t = Math.floor(Date.now() / 1000);
  const ok = await verifyStripeSignature(secret, payload, await sign(secret, payload, t), t);
  assert.equal(ok.ok, true);
  const bad = await verifyStripeSignature(secret, payload, "t=" + t + ",v1=" + "00".repeat(32), t);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, "signature");
  const old = await verifyStripeSignature(secret, payload, await sign(secret, payload, t - 301), t);
  assert.equal(old.ok, false);
  assert.equal(old.error, "timestamp");
});

test("checkout.session.completed marks the member active", async () => {
  const env = envFor();
  const sub = { id: "sub_1", status: "active", customer: "cus_1", metadata: { member_key: "em:abc" }, current_period_end: 2000000000, items: { data: [{ price: { id: "price_test_33" } }] } };
  const request = async (_env, method, path) => {
    assert.equal(method, "GET");
    assert.equal(path, "/v1/subscriptions/sub_1");
    return { data: sub };
  };
  const session = {
    mode: "subscription",
    payment_status: "paid",
    customer: "cus_1",
    subscription: "sub_1",
    metadata: { member_key: "em:abc" },
    client_reference_id: "em:abc",
  };
  const payload = JSON.stringify({ id: "evt_pay_1", type: "checkout.session.completed", livemode: false, data: { object: session } });
  const t = Math.floor(Date.now() / 1000);
  const out = await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), request, t);
  assert.equal(out.ok, true);
  const row = await membershipRow(env, "em:abc");
  assert.equal(row.status, "active");
  assert.equal(row.stripe_customer_id, "cus_1");
  assert.equal(row.stripe_subscription_id, "sub_1");
});

test("unpaid checkout does not open the webverse", async () => {
  const env = envFor();
  const session = { mode: "subscription", payment_status: "unpaid", metadata: { member_key: "m2" }, client_reference_id: "m2" };
  const r = await fulfillCheckoutSession(env, session, async () => ({ data: {} }));
  assert.equal(r.skipped, "unpaid");
  assert.equal(await membershipRow(env, "m2"), null);
});

test("duplicate webhook events are ignored", async () => {
  const env = envFor();
  const session = {
    mode: "subscription", payment_status: "paid", customer: "cus_2",
    subscription: { id: "sub_2", status: "active", customer: "cus_2", metadata: { member_key: "m3" }, items: { data: [{ price: { id: "price_test_33" } }] } },
    metadata: { member_key: "m3" },
  };
  const payload = JSON.stringify({ id: "evt_dup", type: "checkout.session.completed", livemode: false, data: { object: session } });
  const t = Math.floor(Date.now() / 1000);
  const hdr = await sign(env.STRIPE_WEBHOOK_SECRET, payload, t);
  const first = await handleWebhook(env, payload, hdr, async () => ({ data: {} }), t);
  const second = await handleWebhook(env, payload, hdr, async () => ({ data: {} }), t);
  assert.equal(first.ok, true);
  assert.equal(second.ok, true);
  assert.equal(second.duplicate, true);
  assert.equal((await membershipRow(env, "m3")).status, "active");
});

test("subscription.deleted and invoice.payment_failed update status", async () => {
  const env = envFor();
  await upsertBilling(env, { member_key: "m4", stripe_customer_id: "cus_4", stripe_subscription_id: "sub_4", status: "active" });
  const t = Math.floor(Date.now() / 1000);
  const failed = JSON.stringify({
    id: "evt_fail", type: "invoice.payment_failed",
    livemode: false, data: { object: { customer: "cus_4", subscription: "sub_4" } },
  });
  const requestFail = async () => ({ data: { id: "sub_4", status: "past_due", customer: "cus_4", metadata: { member_key: "m4" } } });
  const a = await handleWebhook(env, failed, await sign(env.STRIPE_WEBHOOK_SECRET, failed, t), requestFail, t);
  assert.equal(a.ok, true);
  assert.equal((await membershipRow(env, "m4")).status, "past_due");
  const deleted = JSON.stringify({
    id: "evt_del", type: "customer.subscription.deleted",
    livemode: false, data: { object: { id: "sub_4", customer: "cus_4", metadata: { member_key: "m4" } } },
  });
  const b = await handleWebhook(env, deleted, await sign(env.STRIPE_WEBHOOK_SECRET, deleted, t), async () => ({ data: {} }), t);
  assert.equal(b.ok, true);
  assert.equal((await membershipRow(env, "m4")).status, "canceled");
});

test("createCheckout refuses live charges and already-active members", async () => {
  const live = envFor({ STRIPE_SECRET_KEY: "sk_live_abc", STRIPE_SECRET_KEY_TEST: "" });
  const blocked = await createCheckout(live, { discord_id: "m5" }, {}, async () => ({ data: { url: "https://checkout.stripe.com/c/pay/x" } }));
  assert.equal(blocked.error, "live_charges_disabled");
  const missing = await createCheckout({ SITE_ORIGIN: "https://cloverkingdom.net", DB: new FakeDB() }, { discord_id: "m5" });
  assert.equal(missing.error, "missing_stripe_key");
  const env = envFor();
  await upsertBilling(env, { member_key: "m5", status: "active", stripe_customer_id: "cus_5" });
  const again = await createCheckout(env, { discord_id: "m5" }, {}, async () => ({ data: { url: "https://checkout.stripe.com/c/pay/x" } }));
  assert.equal(again.error, "already_active");
  const env2 = envFor();
  const ok = await createCheckout(env2, { discord_id: "m6" }, { returnTo: "/" }, async (_e, method, path, params) => {
    assert.equal(method, "POST");
    assert.equal(path, "/v1/checkout/sessions");
    assert.equal(params.mode, "subscription");
    assert.equal(params.line_items[0].price, "price_test_33");
    assert.equal(params.metadata.member_key, "m6");
    assert.ok(!("payment_method_types" in params));
    return { data: { url: "https://checkout.stripe.com/c/pay/cs_test_ok" } };
  });
  assert.equal(ok.url, "https://checkout.stripe.com/c/pay/cs_test_ok");
});

test("portal needs a customer; sync must match the signed-in member", async () => {
  const env = envFor();
  const noCust = await createPortal(env, { discord_id: "m7" });
  assert.equal(noCust.error, "no_customer");
  await upsertBilling(env, { member_key: "m7", stripe_customer_id: "cus_7", status: "canceled" });
  const portal = await createPortal(env, { discord_id: "m7" }, { returnTo: "/classic/" }, async (_e, method, path, params) => {
    assert.equal(path, "/v1/billing_portal/sessions");
    assert.equal(params.customer, "cus_7");
    assert.equal(params.return_url, "https://cloverkingdom.net/classic/");
    return { data: { url: "https://billing.stripe.com/p/session/test" } };
  });
  assert.equal(portal.url, "https://billing.stripe.com/p/session/test");
  const mismatch = await syncCheckoutSession(env, { discord_id: "m7" }, "cs_test_abc", async () => ({
    data: { id: "cs_test_abc", mode: "subscription", payment_status: "paid", metadata: { member_key: "someone_else" } },
  }));
  assert.equal(mismatch.error, "session_mismatch");
});


function paidSub(id, customer, memberKey, price) {
  return {
    id, status: "active", customer,
    metadata: { member_key: memberKey },
    items: { data: [{ price: { id: price || "price_test_33" } }] },
  };
}

async function signedEvent(env, event, t = Math.floor(Date.now() / 1000)) {
  const payload = JSON.stringify(event);
  return { payload, t, hdr: await sign(env.STRIPE_WEBHOOK_SECRET, payload, t) };
}

test("WH11: failed work is not recorded and Stripe can retry", async () => {
  const env = envFor();
  const session = {
    mode: "subscription", payment_status: "paid", customer: "cus_r",
    subscription: "sub_r", metadata: { member_key: "m-retry" },
  };
  const ev = { id: "evt_retry", type: "checkout.session.completed", livemode: false, data: { object: session } };
  const { payload, t, hdr } = await signedEvent(env, ev);
  const first = await handleWebhook(env, payload, hdr, async () => ({ error: "stripe_down", status: 503 }), t);
  assert.equal(first.ok, false);
  assert.ok(first.status >= 500);
  assert.equal(await stripeEventSeen(env, "evt_retry"), false);
  const second = await handleWebhook(env, payload, hdr, async () => ({ data: paidSub("sub_r", "cus_r", "m-retry") }), t);
  assert.equal(second.ok, true);
  assert.equal((await membershipRow(env, "m-retry")).status, "active");
  assert.equal(await stripeEventSeen(env, "evt_retry"), true);
});

test("WH7/WH13: invoice.paid fails closed when subscription is missing or lookup fails", async () => {
  const env = envFor();
  const t = Math.floor(Date.now() / 1000);
  const noSub = JSON.stringify({ id: "evt_inv_nosub", type: "invoice.paid", livemode: false, data: { object: { customer: "cus_x", metadata: { member_key: "m-inv" } } } });
  const a = await handleWebhook(env, noSub, await sign(env.STRIPE_WEBHOOK_SECRET, noSub, t), async () => ({ data: {} }), t);
  assert.equal(a.ok, false);
  assert.ok(a.status >= 500);
  assert.equal(await membershipRow(env, "m-inv"), null);
  assert.equal(await stripeEventSeen(env, "evt_inv_nosub"), false);

  const withSub = JSON.stringify({ id: "evt_inv_fail", type: "invoice.paid", livemode: false, data: { object: { customer: "cus_x", subscription: "sub_x", metadata: { member_key: "m-inv" } } } });
  const b = await handleWebhook(env, withSub, await sign(env.STRIPE_WEBHOOK_SECRET, withSub, t), async () => ({ error: "not_found", status: 404 }), t);
  assert.equal(b.ok, false);
  assert.ok(b.status >= 500);
  assert.equal(await membershipRow(env, "m-inv"), null);
});

test("BR7/WH9: wrong price, live event in test mode, and client_reference_id alone do not grant", async () => {
  const env = envFor();
  const t = Math.floor(Date.now() / 1000);
  const wrong = {
    id: "evt_wrong_price", type: "checkout.session.completed", livemode: false,
    data: { object: { mode: "subscription", payment_status: "paid", customer: "cus_w", subscription: "sub_w", metadata: { member_key: "m-wrong" } } },
  };
  const wp = JSON.stringify(wrong);
  const a = await handleWebhook(env, wp, await sign(env.STRIPE_WEBHOOK_SECRET, wp, t), async () => ({
    data: paidSub("sub_w", "cus_w", "m-wrong", "price_some_other"),
  }), t);
  assert.equal(a.ok, true);
  assert.equal(a.result.skipped, "wrong_price");
  assert.equal(await membershipRow(env, "m-wrong"), null);

  const liveEvt = JSON.stringify({
    id: "evt_live_in_test", type: "checkout.session.completed", livemode: true,
    data: { object: { mode: "subscription", payment_status: "paid", metadata: { member_key: "m-live" }, subscription: "sub_l" } },
  });
  const b = await handleWebhook(env, liveEvt, await sign(env.STRIPE_WEBHOOK_SECRET, liveEvt, t), async () => ({
    data: paidSub("sub_l", "cus_l", "m-live", LIVE_PRICE_ID),
  }), t);
  assert.equal(b.ok, false);
  assert.equal(b.error, "livemode_mismatch");
  assert.equal(await membershipRow(env, "m-live"), null);

  const onlyRef = JSON.stringify({
    id: "evt_ref_only", type: "checkout.session.completed", livemode: false,
    data: { object: { mode: "subscription", payment_status: "paid", customer: "cus_ref", subscription: "sub_ref", client_reference_id: "m-ref" } },
  });
  const c = await handleWebhook(env, onlyRef, await sign(env.STRIPE_WEBHOOK_SECRET, onlyRef, t), async () => ({
    data: paidSub("sub_ref", "cus_ref", ""),
  }), t);
  assert.equal(c.ok, true);
  assert.equal(c.result.skipped, "missing_member_key");
  assert.equal(await membershipRow(env, "m-ref"), null);
  assert.equal(memberKeyFromMetadata({ client_reference_id: "m-ref" }), "");
  assert.equal(memberKeyFromMetadata({ metadata: { member_key: "em:abc" } }), "em:abc");
});

test("WH6: subscription.updated re-fetches and does not trust a stale active payload", async () => {
  const env = envFor();
  await upsertBilling(env, { member_key: "m-stale", stripe_customer_id: "cus_s", stripe_subscription_id: "sub_s", status: "canceled" });
  const t = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    id: "evt_stale", type: "customer.subscription.updated", livemode: false,
    data: { object: paidSub("sub_s", "cus_s", "m-stale") },
  });
  const out = await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), async (_e, method, path) => {
    assert.equal(method, "GET");
    assert.equal(path, "/v1/subscriptions/sub_s");
    return { data: { id: "sub_s", status: "canceled", customer: "cus_s", metadata: { member_key: "m-stale" } } };
  }, t);
  assert.equal(out.ok, true);
  assert.equal((await membershipRow(env, "m-stale")).status, "canceled");
});

// WH12 (refund and dispute revoke) now lives in refund-dispute.test.js with real Stripe object shapes.

test("invoice.paid reads the 2026 parent.subscription_details subscription id", async () => {
  assert.equal(invoiceSubscriptionId({ subscription: "sub_classic" }), "sub_classic");
  assert.equal(invoiceSubscriptionId({ parent: { type: "subscription_details", subscription_details: { subscription: "sub_2026" } } }), "sub_2026");
  const env = envFor();
  const t = Math.floor(Date.now() / 1000);
  const invoice = {
    customer: "cus_2026",
    parent: { type: "subscription_details", subscription_details: { subscription: "sub_2026", metadata: { member_key: "m-2026" } } },
  };
  const payload = JSON.stringify({ id: "evt_inv_2026", type: "invoice.paid", livemode: false, data: { object: invoice } });
  const out = await handleWebhook(env, payload, await sign(env.STRIPE_WEBHOOK_SECRET, payload, t), async (_e, method, path) => {
    assert.equal(path, "/v1/subscriptions/sub_2026");
    return { data: { id: "sub_2026", status: "active", customer: "cus_2026", metadata: { member_key: "m-2026" }, items: { data: [{ price: { id: "price_test_33" } }] } } };
  }, t);
  assert.equal(out.ok, true);
  assert.equal((await membershipRow(env, "m-2026")).status, "active");
});


test("sync after live checkout: the success-page sync grants a live session on the live price (livemode comes from the Stripe session)", async () => {
  const env = {
    STRIPE_SECRET_KEY_LIVE: "sk_live_dummy", STRIPE_LIVE_CHARGES: "1", STRIPE_WEBHOOK_SECRET: "whsec_live",
    SITE_ORIGIN: "https://cloverkingdom.net", DB: new FakeDB(),
  };
  const request = async (_e, _m, path) => {
    if (path.startsWith("/v1/checkout/sessions/")) {
      return { data: { id: "cs_live_abc", livemode: true, mode: "subscription", payment_status: "paid", customer: "cus_live", subscription: "sub_live", metadata: { member_key: "m-live" } } };
    }
    if (path.startsWith("/v1/subscriptions/")) return { data: paidSub("sub_live", "cus_live", "m-live", LIVE_PRICE_ID) };
    return { error: "unexpected " + path, status: 500 };
  };
  const out = await syncCheckoutSession(env, { discord_id: "m-live" }, "cs_live_abc", request);
  assert.equal(out.ok, true);
  assert.equal(out.result.skipped, undefined, "live session on the live price must not be skipped as wrong_price");
  const row = await membershipRow(env, "m-live");
  assert.equal(row && row.status, "active");
  // A live session on any other price is still refused.
  const env2 = { ...env, DB: new FakeDB() };
  const bad = await syncCheckoutSession(env2, { discord_id: "m-live" }, "cs_live_abc", async (e, m, path) => path.startsWith("/v1/subscriptions/") ? { data: paidSub("sub_live", "cus_live", "m-live", "price_other") } : request(e, m, path));
  assert.equal(bad.result.skipped, "wrong_price");
});

