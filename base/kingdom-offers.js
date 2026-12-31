/* Unified public-safe Clover Kingdom offer registry (frontend).
   One canonical list: 8 live Scroll Stripe doors + 4 staged Grok Bot archetype templates.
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
      summary: "A ready-made SI archetype template for one job, with a plain setup guide. $27, one-time.",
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
      summary: "An SI archetype template for one job, with a setup coach built in. $97, one-time.",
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
      id: "dfy-si-setup",
      name: "Done-For-You Connected SI Archetype Setup",
      summary: "Full done-for-you setup of a connected SI archetype system by Clover Kingdom (Saint Chevalier). $500, one-time.",
      kind: "scroll",
      billing: "payment_link",
      interval: "one_time",
      priceCents: 50000,
      priceLabel: "$500",
      buyUrl: "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d",
      state: "live",
      freeAccess: false
    },
    {
      id: "membership",
      name: "Clover Kingdom Membership",
      summary: "Membership is by application: apply at the Gate, Saint Chevalier approves, then you pay the current price.",
      kind: "membership",
      billing: "subscription",
      interval: "month",
      priceCents: 3300,
      priceLabel: "$33/month",
      buyUrl: "https://cloverkingdom.net/gate/",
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
      freeAccess: false,
      gated: true,
      checkoutOpen: false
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
      freeAccess: false,
      gated: true,
      checkoutOpen: false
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
      freeAccess: false,
      gated: true,
      checkoutOpen: false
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
      freeAccess: false,
      gated: true,
      checkoutOpen: false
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
    if (!id) return false;
    const state = (offer.state || (known && known.state) || "");
    if (state !== "live") return false;
    const dismissed = idSet(dismissedIds);
    const owned = idSet(ownedIds);
    return !dismissed[id] && !owned[id];
  }
  function sageOfferState(offer) {
    if (!offer || typeof offer !== "object") return "staged";
    if (offer.state === "live" || offer.state === "staged") return offer.state;
    const known = offer.id ? offerById(offer.id) : null;
    if (known) return known.state;
    return "staged";
  }
  function priceDigits(offer) {
    if (!offer || offer.priceLabel == null) return "";
    return String(offer.priceLabel).replace(/^\$/, "");
  }
  function sageBuyOffer(offer) {
    if (!offer || typeof offer !== "object") return null;
    if (offer.kind === "grok_bot_template") return null;
    const state = sageOfferState(offer);
    const buyUrl = typeof offer.buyUrl === "string" ? offer.buyUrl : (offerById(offer.id) || {}).buyUrl;
    if (state !== "live" || typeof buyUrl !== "string" || buyUrl.indexOf("https://buy.stripe.com/") !== 0) return null;
    return {
      id: offer.id,
      name: offer.name,
      price: priceDigits(offer.priceLabel ? offer : (offerById(offer.id) || offer)),
      url: buyUrl,
      state: "live"
    };
  }
  /* TemplateShownInSage(offer, dismissedIds, ownedIds) =
       (offer.kind == "grok_bot_template")
       AND (offer.id not in dismissedIds)
       AND (offer.id not in ownedIds)
     Staged templates never become buy chips. They surface as Paid / Gated / Not open yet. */
  function offerShownAsGatedInSage(offer, dismissedIds, ownedIds) {
    if (!offer || typeof offer !== "object") return false;
    const known = offer.id ? offerById(offer.id) : null;
    const kind = offer.kind || (known && known.kind) || "";
    if (kind !== "grok_bot_template") return false;
    const id = typeof offer.id === "string" ? offer.id : "";
    if (!id) return false;
    if (offer.owned === true) return false;
    const dismissed = idSet(dismissedIds);
    const owned = idSet(ownedIds);
    return !dismissed[id] && !owned[id];
  }
  function mergeLiveOffers(remote) {
    const byId = Object.create(null);
    (Array.isArray(remote) ? remote : []).forEach(function (o) {
      if (o && typeof o.id === "string") byId[o.id] = o;
    });
    return listOffers().map(function (local) {
      const live = byId[local.id];
      if (!live) return local;
      const out = Object.assign({}, local, {
        state: live.state === "live" || live.state === "staged" ? live.state : local.state,
        owned: live.owned === true
      });
      if (local.kind === "grok_bot_template") {
        out.gated = true;
        out.checkoutOpen = live.checkoutOpen === true && out.state === "live";
        out.priceCents = null;
        out.priceLabel = null;
        out.buyUrl = null;
        out.freeAccess = false;
      } else if (typeof live.buyUrl === "string" && live.buyUrl === local.buyUrl) {
        out.buyUrl = local.buyUrl;
      }
      return out;
    });
  }
  const ASK_RE = /\b(offers?|prices?|priced|cost|how much|pack|paid|buy|buying|checkout|templates?|spark|guided|membership|sme|roster|done[- ]for[- ]you|build my bot|connected\s+si|si\s+archetypes?|connected\s+archetype|archetype\s+system)\b|\$\d/i;
  const TEMPLATE_ASK_RE = /\b(templates?|gated|grok bot archetype|not open yet)\b/i;
  const SPECIFIC = [
    { id: "sme-pack", re: /\b(sme(?:\s+pack)?|human psyche)\b/i },
    { id: "book", re: /\b(book|my ai and i)\b/i },
    { id: "spark", re: /\bspark\b/i },
    { id: "guided", re: /\bguided\b/i },
    { id: "dfy-si-setup", re: /\b(?:connected\s+(?:si\s+)?archetypes?(?:\s+system)?(?:\s+setup)?|connected\s+si(?:\s+archetypes?)?(?:\s+system)?(?:\s+setup)?|(?:done[- ]for[- ]you|dfy)\s+(?:connected\s+)?si(?:\s+archetypes?)?(?:\s+system)?|si\s+archetypes?(?:\s+system)?(?:\s+setup)?|set\s*up\s+(?:my\s+|our\s+|the\s+)?(?:connected\s+)?(?:si\s+)?archetypes?|multi[- ]archetype(?:\s+system)?(?:\s+setup)?|si\s+system\s+setup)\b/i },
    { id: "done-for-you", re: /\b(?:done[- ]for[- ]you|dfy|build my bot)\b|\$297\b/i },
    { id: "roster", re: /\b(tek tribe roster|roster offer|\$897)\b/i },
    { id: "membership", re: /\b(membership|become a member)\b/i },
    { id: "grok_bot_template_sage", re: /\b(sage template|template sage|archetype template:?\s*sage)\b/i },
    { id: "grok_bot_template_knight", re: /\b(knight template|template knight|archetype template:?\s*knight)\b/i },
    { id: "grok_bot_template_painter", re: /\b(painter template|template painter|archetype template:?\s*painter)\b/i },
    { id: "grok_bot_template_roster", re: /\b(roster template|template roster|archetype template:?\s*roster)\b/i }
  ];
  /* LOCAL ONLY 2026-12-27: an ask for an outside physical item (a latch or clasp book, a blank journal, a grimoire)
     is not an ask for the Kingdom book. Sage must not surface the Kingdom book in place of what was asked. */
  const OUTSIDE_ITEM_RE = /\b(latch(?:es|ing|ed)?|clasps?|closure|lock(?:ing|able)?|grimoires?|blank\s+(?:book|journal|pages?)|journals?|notebooks?|hardcover|hardbound|leather)\b/i;
  function outsideItemAsk(q) { return OUTSIDE_ITEM_RE.test(String(q || "")); }
  function offerAsk(q, reply) {
    const hay = String(q || "") + " " + String(reply || "");
    return ASK_RE.test(hay) || TEMPLATE_ASK_RE.test(hay);
  }
  function templateAsk(q, reply) {
    return TEMPLATE_ASK_RE.test(String(q || "") + " " + String(reply || ""));
  }
  function idsIn(text) {
    const hay = String(text || "");
    return SPECIFIC.filter(function (row) { return row.re.test(hay); }).map(function (row) { return row.id; });
  }
  function preferSiSetup(ids) {
    if (ids.indexOf("dfy-si-setup") < 0) return ids;
    return ids.filter(function (id) { return id !== "done-for-you"; });
  }
  function namedOfferIds(q, reply) {
    const question = String(q || "");
    const asked = preferSiSetup(idsIn(question));
    /* A generic done-for-you ask stays on the $297 offer even if Sage's reply later names the $500 setup. */
    if (asked.indexOf("dfy-si-setup") >= 0) return asked;
    if (asked.indexOf("done-for-you") >= 0) return asked.filter(function (id) { return id !== "dfy-si-setup"; });
    return preferSiSetup(idsIn(question + " " + String(reply || "")));
  }
  /* CatalogSageOffers picks what Sage may surface from the unified list.
     Live buy chips still obey OfferShownInSage. Gated templates obey TemplateShownInSage.
     A paid Member is not shown the membership buy chip again. */
  function catalogSageOffers(list, dismissedIds, ownedIds, opts) {
    const src = Array.isArray(list) && list.length ? list : listOffers();
    const outside = outsideItemAsk(opts && opts.q);
    const named = namedOfferIds(opts && opts.q, opts && opts.reply).filter(function (id) { return !(outside && id === "book"); });
    const paidMember = !!(opts && opts.paidMember);
    const wantTemplates = !!(opts && opts.templates) || named.some(function (id) { return id.indexOf("grok_bot_template_") === 0; });
    const buy = [];
    const gated = [];
    src.forEach(function (offer) {
      if (!offer || !offer.id) return;
      /* dfy-si-setup surfaces only when the visitor asked for a connected SI archetype setup. */
      if (offer.id === "dfy-si-setup" && named.indexOf("dfy-si-setup") < 0) return;
      if (named.length && named.indexOf(offer.id) < 0) return;
      if (offer.kind === "grok_bot_template") {
        if (offerShownAsGatedInSage(offer, dismissedIds, ownedIds)) gated.push(offer);
        return;
      }
      if (outside && offer.id === "book") return;
      if (paidMember && offer.id === "membership") return;
      const chip = sageBuyOffer(offer);
      if (chip && offerShownInSage(chip, dismissedIds, ownedIds)) buy.push(chip);
    });
    return { buy: buy.slice(0, 3), gated: wantTemplates || !buy.length ? gated : [] };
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
    offerShownAsGatedInSage: offerShownAsGatedInSage,
    sageOfferState: sageOfferState,
    sageBuyOffer: sageBuyOffer,
    mergeLiveOffers: mergeLiveOffers,
    offerAsk: offerAsk,
    templateAsk: templateAsk,
    namedOfferIds: namedOfferIds,
    catalogSageOffers: catalogSageOffers,
    outsideItemAsk: outsideItemAsk
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.CKWKingdomOffers = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
