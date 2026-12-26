import { test } from "node:test";
import assert from "node:assert/strict";
import { KINGDOM_OFFERS, offerById } from "../offers.js";

test("worker registry lists dfy-si-setup as the live $500 connected SI archetype setup", () => {
  const o = offerById("dfy-si-setup");
  assert.ok(o);
  assert.equal(o.name, "Done-For-You Connected SI Archetype Setup");
  assert.equal(o.priceCents, 50000);
  assert.equal(o.priceLabel, "$500");
  assert.equal(o.buyUrl, "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d");
  assert.equal(o.state, "live");
  assert.equal(o.billing, "payment_link");
  assert.equal(o.freeAccess, false);
  const ids = KINGDOM_OFFERS.map((x) => x.id);
  assert.equal(ids.filter((id) => id === "dfy-si-setup").length, 1);
  assert.ok(ids.indexOf("dfy-si-setup") > ids.indexOf("roster"));
  assert.ok(ids.indexOf("dfy-si-setup") < ids.indexOf("membership"));
  const dfy = offerById("done-for-you");
  assert.equal(dfy.priceCents, 29700);
  assert.equal(dfy.buyUrl, "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09");
});
