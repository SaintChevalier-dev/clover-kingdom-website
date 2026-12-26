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
  ["dfy-si-setup", "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d", "$500"],
  ["membership", "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c", "$33/month"],
];
const TEMPLATES = [
  "grok_bot_template_sage",
  "grok_bot_template_knight",
  "grok_bot_template_painter",
  "grok_bot_template_roster",
];

test("the public registry lists the 8 live Scroll doors and 4 staged paid templates", () => {
  const list = Offers.listOffers();
  assert.equal(list.length, 12);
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
    assert.equal(o.gated, true);
    assert.equal(o.checkoutOpen, false);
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
  assert.equal(Offers.offerShownAsGatedInSage(staged, [], []), true);
  assert.equal(Offers.offerShownAsGatedInSage(staged, ["grok_bot_template_sage"], []), false);
  assert.equal(Offers.offerShownAsGatedInSage(staged, [], ["grok_bot_template_sage"]), false);
});

test("Sage catalog chips keep live Stripe doors and gated templates apart", () => {
  const general = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q: "what are the offers?", reply: "", paidMember: false });
  assert.equal(general.buy.length, 3);
  assert.ok(general.buy.every((o) => /^https:\/\/buy\.stripe\.com\//.test(o.url)));
  const spark = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q: "how much is spark?", reply: "", paidMember: false });
  assert.deepEqual(spark.buy.map((o) => o.id), ["spark"]);
  assert.equal(spark.buy[0].url, "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07");
  const templates = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q: "tell me about the grok bot archetype templates", reply: "", paidMember: false, templates: true });
  assert.equal(templates.gated.length, 4);
  assert.ok(templates.gated.every((o) => o.buyUrl == null && o.priceLabel == null && o.gated === true));
  const paid = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q: "membership", reply: "", paidMember: true });
  assert.equal(paid.buy.some((o) => o.id === "membership"), false);
  const dismissed = Offers.catalogSageOffers(Offers.listOffers(), ["spark"], [], { q: "spark", reply: "" });
  assert.equal(dismissed.buy.length, 0);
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
  assert.match(html, /kingdom-offers\.js\?v=3/);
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
  /* 2026-12-22 (543668b, ed8f198): the Offers button and Essence-menu Offers link were removed from the Webverse front page on purpose. /offers/ stays the storefront. */
  assert.doesNotMatch(rd("index.html"), /id="doors-panel"|id="webverse-offers"/);
  /* 2026-12-23: classic/index.html is now only a redirect to the Webverse. */
  assert.match(rd("app.js"), /href="\/offers\/"/);
  assert.match(rd("base/base.js"), /href: "\/offers\/"/);
  assert.match(rd("base/base.js"), /OfferShownInSage/);
  assert.ok(front.includes("https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b") && worker.includes("https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b"), "14A8wP5LsfSEgbU5Ncbsc0b");
  assert.ok(front.includes("https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06") && worker.includes("https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06"), "7sY14nddUfSE9Nw7Vkbsc06");
  assert.ok(front.includes("https://buy.stripe.com/14A14n0r835S3p86Rgbsc07") && worker.includes("https://buy.stripe.com/14A14n0r835S3p86Rgbsc07"), "14A14n0r835S3p86Rgbsc07");
  assert.ok(front.includes("https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08") && worker.includes("https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08"), "14AfZh8XE6i4bVEfnMbsc08");
  assert.ok(front.includes("https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09") && worker.includes("https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09"), "fZu8wP3Dk5e00cWejIbsc09");
  assert.ok(front.includes("https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a") && worker.includes("https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a"), "7sY8wP2zgdKwf7Qa3sbsc0a");
  assert.ok(front.includes("https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c") && worker.includes("https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c"), "9B64gzddUbCo7Fo2B0bsc0c");
  assert.match(rd("index.html"), /webverse-offers\.js\?v=1/);
  assert.match(js, /Not open yet/);
  assert.match(rd("base/webverse-offers.js"), /Paid/);
  assert.match(rd("base/webverse-offers.js"), /Gated/);
  assert.doesNotMatch(rd("base/webverse-offers.js"), /innerHTML|priceCents:\s*[1-9]/);
  assert.equal(fs.existsSync(new URL("../workers/ckw-auth/migrations/0022_catalog_kits.sql", import.meta.url)), false);
  assert.match(rd("workers/ckw-auth/migrations/0023_paid_offer_entitlements.sql"), /CREATE TABLE IF NOT EXISTS offer_entitlements/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /OfferShownInSage/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /TemplateAccess/);
  assert.match(rd("docs/OFFERS_AND_TEMPLATE_GATING.md"), /CheckoutAllowed/);
});


test("dfy-si-setup is the $500 connected SI archetype setup and stays off generic Sage asks", () => {
  const setup = Offers.offerById("dfy-si-setup");
  assert.equal(setup.name, "Done-For-You Connected SI Archetype Setup");
  assert.equal(setup.priceCents, 50000);
  assert.equal(setup.priceLabel, "$500");
  assert.equal(setup.buyUrl, "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d");
  assert.equal(setup.state, "live");
  const ids = Offers.listOffers().map((o) => o.id);
  assert.ok(ids.indexOf("dfy-si-setup") > ids.indexOf("roster"));
  assert.ok(ids.indexOf("dfy-si-setup") < ids.indexOf("membership"));

  const positive = [
    "connected SI archetype setup",
    "set up SI archetypes for me",
    "done-for-you SI system",
    "connected archetype system",
    "I want a connected SI archetype setup",
    "multi-archetype system setup",
  ];
  for (const q of positive) {
    assert.equal(Offers.offerAsk(q, ""), true, q);
    assert.deepEqual(Offers.namedOfferIds(q, ""), ["dfy-si-setup"], q);
    const cat = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q, reply: "", paidMember: false });
    assert.deepEqual(cat.buy.map((o) => o.id), ["dfy-si-setup"], q);
    assert.equal(cat.buy[0].price, "500", q);
    assert.equal(cat.buy[0].url, "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d", q);
  }

  const generic = ["done for you", "done-for-you", "build my bot", "$297", "how much is done for you?", "Tek Tribe Done-for-you"];
  for (const q of generic) {
    assert.equal(Offers.offerAsk(q, ""), true, q);
    assert.deepEqual(Offers.namedOfferIds(q, ""), ["done-for-you"], q);
    const cat = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q, reply: "", paidMember: false });
    assert.deepEqual(cat.buy.map((o) => o.id), ["done-for-you"], q);
    assert.equal(cat.buy[0].price, "297", q);
    assert.equal(cat.buy[0].url, "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09", q);
  }

  assert.deepEqual(Offers.namedOfferIds("done for you", "Done-For-You Connected SI Archetype Setup $500"), ["done-for-you"]);
  const general = Offers.catalogSageOffers(Offers.listOffers(), [], [], { q: "what are the offers?", reply: "", paidMember: false });
  assert.equal(general.buy.some((o) => o.id === "dfy-si-setup"), false);
  assert.deepEqual(general.buy.map((o) => o.id), ["sme-pack", "book", "spark"]);
});
