/* Unified public-safe Clover Kingdom offer registry (frontend).
   One canonical list: 7 live Scroll Stripe doors + 4 staged Grok Bot archetype templates.
   No secrets, no delivery URLs, no invented template prices. Worker twin: workers/ckw-auth/offers.js.
   Sage visibility:
     OfferShownInSage(offer, dismissedIds, ownedIds) =
       (offer.state == "live") AND (offer.id not in dismissedIds) AND (offer.id not in ownedIds)
*/
(function (root) {
  "use strict";

  const MEMBERSHIP_CHECKOUT = "/auth/billing/checkout";
  const STOREFRONT = "/offers/";

  const OFFERS = [
    {
      id: "sme-pack",
      name: "SME Pack 1: Human Psyche",
      summary: "A labeled field guide to how people work. $33, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 3300,
      priceLabel: "$33",
      buyUrl: "https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06",
      state: "live",
      freeAccess: false
    },
    {
      id: "book",
      name: "Book: My AI and I Against the World",
      summary: "Saint Chevalier's book. $33, digital PDF, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 3300,
      priceLabel: "$33",
      buyUrl: "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b",
      state: "live",
      freeAccess: false
    },
    {
      id: "spark",
      name: "Spark: First Job Bot",
      summary: "A ready-made AI bot template for one job, with a plain setup guide. $27, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 2700,
      priceLabel: "$27",
      buyUrl: "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07",
      state: "live",
      freeAccess: false
    },
    {
      id: "guided",
      name: "Guided Job Bot Setup",
      summary: "An AI bot template for one job, with a setup coach built in. $97, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 9700,
      priceLabel: "$97",
      buyUrl: "https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08",
      state: "live",
      freeAccess: false
    },
    {
      id: "done-for-you",
      name: "Tek Tribe Done-for-you",
      summary: "One Grok Bot built and checked for you from a 15-minute intake. $297, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 29700,
      priceLabel: "$297",
      buyUrl: "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09",
      state: "live",
      freeAccess: false
    },
    {
      id: "roster",
      name: "Tek Tribe Roster",
      summary: "A team of Grok Bots with a lead bot and a team chart, built for you. $897, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 89700,
      priceLabel: "$897",
      buyUrl: "https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a",
      state: "live",
      freeAccess: false
    },
    {
      id: "membership",
      name: "Clover Kingdom Membership",
      summary: "Membership is $33 a month. Signed-in checkout also runs through the auth billing door.",
      kind: "membership",
      billing: "subscription",
      interval: "month",
      priceCents: 3300,
      priceLabel: "$33/month",
      buyUrl: "https://buy.stripe.com/9B64gzddUbCo7Fo2B0bsc0c",
      checkoutPath: MEMBERSHIP_CHECKOUT,
      state: "live",
      freeAccess: false
    },
    {
      id: "grok_bot_template_sage",
      name: "Grok Bot archetype template: Sage",
      summary: "Paid Sage archetype template. Access stays closed until a live price is set.",
      kind: "grok_bot_template",
      billing: "checkout_session",
      interval: "one_time",
      priceCents: null,
      priceLabel: null,
      buyUrl: null,
      state: "staged",
      freeAccess: false
    },
    {
      id: "grok_bot_template_knight",
      name: "Grok Bot archetype template: Knight",
      summary: "Paid Knight archetype template. Access stays closed until a live price is set.",
      kind: "grok_bot_template",
      billing: "checkout_session",
      interval: "one_time",
      priceCents: null,
      priceLabel: null,
      buyUrl: null,
      state: "staged",
      freeAccess: false
    },
    {
      id: "grok_bot_template_painter",
      name: "Grok Bot archetype template: Painter",
      summary: "Paid Painter archetype template. Access stays closed until a live price is set.",
      kind: "grok_bot_template",
      billing: "checkout_session",
      interval: "one_time",
      priceCents: null,
      priceLabel: null,
      buyUrl: null,
      state: "staged",
      freeAccess: false
    },
    {
      id: "grok_bot_template_roster",
      name: "Grok Bot archetype template: Roster",
      summary: "Paid Roster archetype template. Access stays closed until a live price is set.",
      kind: "grok_bot_template",
      billing: "checkout_session",
      interval: "one_time",
      priceCents: null,
      priceLabel: null,
      buyUrl: null,
      state: "staged",
      freeAccess: false
    }
  ];

  function listOffers() {
    return OFFERS.map(function (o) { return Object.assign({}, o); });
  }
  function offerById(id) {
    const key = typeof id === "string" ? id : "";
    for (let i = 0; i < OFFERS.length; i++) if (OFFERS[i].id === key) return Object.assign({}, OFFERS[i]);
    return null;
  }
  function liveScrollOffers() {
    return listOffers().filter(function (o) { return o.state === "live" && o.kind !== "grok_bot_template"; });
  }
  function stagedTemplates() {
    return listOffers().filter(function (o) { return o.kind === "grok_bot_template"; });
  }
  function idSet(list) {
    const out = Object.create(null);
    (Array.isArray(list) ? list : []).forEach(function (v) {
      const id = typeof v === "string" ? v : (v && typeof v.id === "string" ? v.id : "");
      if (id) out[id] = true;
    });
    return out;
  }
  /* OfferShownInSage(offer, dismissedIds, ownedIds) =
       (offer.state == "live") AND (offer.id not in dismissedIds) AND (offer.id not in ownedIds) */
  function offerShownInSage(offer, dismissedIds, ownedIds) {
    if (!offer || typeof offer !== "object") return false;
    const id = typeof offer.id === "string" ? offer.id : "";
    const known = id ? offerById(id) : null;
    const state = (offer.state || (known && known.state) || "live");
    if (state !== "live") return false;
    if (!id) return true;
    const dismissed = idSet(dismissedIds);
    const owned = idSet(ownedIds);
    return !dismissed[id] && !owned[id];
  }
  function sageOfferState(offer) {
    if (!offer || typeof offer !== "object") return "staged";
    if (offer.state === "live" || offer.state === "staged") return offer.state;
    const known = offer.id ? offerById(offer.id) : null;
    if (known) return known.state;
    return "live";
  }

  const api = {
    STOREFRONT: STOREFRONT,
    MEMBERSHIP_CHECKOUT: MEMBERSHIP_CHECKOUT,
    OFFERS: OFFERS,
    listOffers: listOffers,
    offerById: offerById,
    liveScrollOffers: liveScrollOffers,
    stagedTemplates: stagedTemplates,
    offerShownInSage: offerShownInSage,
    sageOfferState: sageOfferState
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CKWKingdomOffers = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
