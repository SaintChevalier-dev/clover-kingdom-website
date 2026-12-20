import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Offers = require("../base/kingdom-offers.js");
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

const LIVE_DOORS = [
  ["sme-pack", "https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06", "$33"],
  ["book", "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b", "$33"],
  ["spark", "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07", "$27"],
  ["guided", "https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08", "$97"],
  ["done-for-you", "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09", "$297"],
  ["roster", "https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a", "$897"],
  ["membership", "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c", "$33/month"],
];
const TEMPLATES = [
  "grok_bot_template_sage",
  "grok_bot_template_knight",
  "grok_bot_template_painter",
  "grok_bot_template_roster",
];

test("the public registry lists the 7 live Scroll doors and 4 staged paid templates", () => {
  const list = Offers.listOffers();
  assert.equal(list.length, 11);
  for (const [id, url, price] of LIVE_DOORS) {
    const o = Offers.offerById(id);
    assert.equal(o.state, "live");
    assert.equal(o.buyUrl, url);
    assert.equal(o.priceLabel, price);
    assert.equal(o.freeAccess, false);
  }
  assert.equal(Offers.offerById("membership").checkoutPath, "/auth/billing/checkout");
  for (const id of TEMPLATES) {
    const o = Offers.offerById(id);
    assert.equal(o.kind, "grok_bot_template");
    assert.equal(o.state, "staged");
    assert.equal(o.freeAccess, false);
    assert.equal(o.buyUrl, null);
    assert.equal(o.priceLabel, null);
    assert.equal(o.priceCents, null);
  }
});

test("OfferShownInSage hides staged, dismissed, and owned offers", () => {
  const live = Offers.offerById("roster");
  const staged = Offers.offerById("grok_bot_template_sage");
  assert.equal(Offers.offerShownInSage(live, [], []), true);
  assert.equal(Offers.offerShownInSage(live, ["roster"], []), false);
  assert.equal(Offers.offerShownInSage(live, [], ["roster"]), false);
  assert.equal(Offers.offerShownInSage(staged, [], []), false);
  assert.equal(Offers.offerShownInSage({ id: "roster", state: "live" }, ["spark"], ["book"]), true);
});

test("the storefront and registries stay public-safe and keep the live Stripe doors", () => {
  const html = rd("offers/index.html");
  const js = rd("offers/offers.js");
  const css = rd("offers/offers.css");
  const front = rd("base/kingdom-offers.js");
  const worker = rd("workers/ckw-auth/offers.js");
  const blob = [html, js, css, front, worker, rd("docs/OFFERS_AND_TEMPLATE_GATING.md")].join("\n");
  for (const [, url] of LIVE_DOORS) assert.ok(blob.includes(url), url);
  assert.match(html, /\/offers\/offers\.js\?v=1/);
  assert.match(html, /kingdom-offers\.js\?v=1/);
  assert.match(html, /never free/);
  assert.match(js, /Paid/);
  assert.match(js, /Gated/);
  assert.match(js, /\/api\/offers/);
  assert.match(js, /\/api\/offers\/entitlements\//);
  assert.doesNotMatch(js, /innerHTML|localStorage|sessionStorage/);
  assert.doesNotMatch(blob, /Paragon|sk_live_|sk_test_|whsec_|OFFER_PRICE_GROK_BOT_TEMPLATE_SAGE_LIVE=price_/);
  assert.doesNotMatch(front + worker, /grok\.com\/share|chatgpt\.com\/share/);
  for (const id of TEMPLATES) {
    assert.match(front, new RegExp(id));
    assert.match(worker, new RegExp(id));
    assert.match(worker, /freeAccess: false/);
  }
  assert.match(rd("index.html"), /href="\/offers\/"/);
  assert.match(rd("classic/index.html"), /href="\/offers\/"/);
  assert.match(rd("app.js"), /href="\/offers\/"/);
  assert.match(rd("base/base.js"), /href: "\/offers\/"/);
  assert.match(rd("base/base.js"), /OfferShownInSage/);
  assert.match(rd("index.html"), /https:\/\/buy\.stripe\.com\/14A8wP5LsfSEgbU5Ncbsc0b/);
  assert.match(rd("index.html"), /https:\/\/buy\.stripe\.com\/7sY14nddUfSE9Nw7Vkbsc06/);
  assert.match(rd("index.html"), /https:\/\/buy\.stripe\.com\/14A14n0r835S3p86Rgbsc07/);
  assert.match(rd("index.html"), /https:\/\/buy\.stripe\.com\/14AfZh8XE6i4bVEfnMbsc08/);
  assert.equal(fs.existsSync(new URL("../workers/ckw-auth/migrations/0022_catalog_kits.sql", import.meta.url)), false);
  assert.match(rd("workers/ckw-auth/migrations/0023_paid_offer_entitlements.sql"), /CREATE TABLE IF NOT EXISTS offer_entitlements/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /OfferShownInSage/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /TemplateAccess/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /CheckoutAllowed/);
});
