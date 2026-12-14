// No refunds (Jacob 2026-12-13 8:39 PM CT): the Stripe Checkout session carries the plain no-refunds line
// as custom_text[submit][message]. Price and mode are unchanged. Mocks only: no Stripe calls.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createCheckout, formBody, NO_REFUNDS_LINE } from "../billing.js";

class DB {
  prepare(sql) {
    const stmt = {
      bind() { return stmt; },
      async all() { return { results: [] }; },
      async first() { return /FROM members WHERE discord_id/.test(sql) ? { ok: 1 } : null; },
      async run() { return { meta: { changes: 0 } }; },
    };
    return stmt;
  }
}

test("checkout session shows the no-refunds line above the pay button; price unchanged", async () => {
  assert.equal(NO_REFUNDS_LINE, "Membership is $33 a month. No refunds. Cancel any time to stop the next charge.");
  assert.doesNotMatch(NO_REFUNDS_LINE, /\bpublic\b/i);
  const env = { STRIPE_SECRET_KEY_TEST: "sk_test_dummy", STRIPE_PRICE_ID_TEST: "price_test_33", SITE_ORIGIN: "https://cloverkingdom.net", DB: new DB() };
  let sent = null;
  const out = await createCheckout(env, { discord_id: "m-nr" }, { returnTo: "/" }, async (_e, method, path, params) => {
    sent = { method, path, params };
    return { data: { url: "https://checkout.stripe.com/c/pay/cs_test_nr" } };
  });
  assert.equal(out.url, "https://checkout.stripe.com/c/pay/cs_test_nr");
  assert.equal(sent.path, "/v1/checkout/sessions");
  assert.equal(sent.params.custom_text.submit.message, NO_REFUNDS_LINE);
  assert.equal(sent.params.mode, "subscription");
  assert.equal(sent.params.line_items[0].price, "price_test_33");
  assert.ok(!("allow_promotion_codes" in sent.params));
  const form = formBody(sent.params).toString();
  assert.ok(form.includes("custom_text%5Bsubmit%5D%5Bmessage%5D=" + encodeURIComponent(NO_REFUNDS_LINE).replace(/%20/g, "+")), form);
});
