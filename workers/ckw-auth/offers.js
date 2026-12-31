// Unified public-safe offer registry and paid Grok Bot archetype template gating (2026-12-19).
// Frontend twin: base/kingdom-offers.js. Migration 0023_paid_offer_entitlements.sql.
// Live Scroll doors keep their existing Stripe Payment Links. Membership also uses POST /auth/billing/checkout.
// Staged templates have freeAccess false, no invented price, and no buy link. Checkout fails closed with
// 503 offer_not_live until OFFER_PRICE_GROK_BOT_TEMPLATE_*_LIVE is set on this Worker.
//
// TemplateAccess(user, item) = (NOT Revoked(user)) AND (PaidOrder(user, item) OR OwnerOverride(user))
// CheckoutAllowed(user, offer) =
//   SignedIn(user) AND NOT Revoked(user) AND offer.billing == "checkout_session" AND PriceLive(offer)
//   AND NOT TemplateAccess(user, offer) AND OfferCheckoutCount(user, 1 hour) < 6
// Delivery is returned only when TemplateAccess is true.

import { aliasGroupResult, revocationStatus } from "./revoke-state.js";
import { isOwnerKey } from "./owner-keys.js";
import { guestLockStatus } from "./penalties.js";
import {
  chargesAllowed, checkoutRedirectOk, stripeRequest, stripeMode, stripeSecret,
} from "./billing.js";

export const OFFER_CHECKOUT_CAP_PER_HOUR = 5; // strictly fewer than 6 sessions per member per hour
const CHECKOUT_CAP_WINDOW_MS = 3600e3;
const OFFER_ID_RE = /^[a-z0-9_-]{1,80}$/;
const PRICE_ID_RE = /^price_[A-Za-z0-9_]+$/;

export const KINGDOM_OFFERS = Object.freeze([
  Object.freeze({
    id: "sme-pack", name: "SME Pack 1: Human Psyche",
    summary: "A labeled field guide to how people work. $33, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 3300, priceLabel: "$33",
    buyUrl: "https://buy.stripe.com/7sY14nddUfSE9Nw7Vkbsc06",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "book", name: "Book: My AI and I Against the World",
    summary: "Saint Chevalier's book. $33, digital PDF, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 3300, priceLabel: "$33",
    buyUrl: "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "spark", name: "Spark: First Job Bot",
    summary: "A ready-made SI archetype template for one job, with a plain setup guide. $27, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 2700, priceLabel: "$27",
    buyUrl: "https://buy.stripe.com/14A14n0r835S3p86Rgbsc07",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "guided", name: "Guided Job Bot Setup",
    summary: "An SI archetype template for one job, with a setup coach built in. $97, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 9700, priceLabel: "$97",
    buyUrl: "https://buy.stripe.com/14AfZh8XE6i4bVEfnMbsc08",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "done-for-you", name: "Tek Tribe Done-for-you",
    summary: "One Grok Bot built and checked for you from a 15-minute intake. $297, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 29700, priceLabel: "$297",
    buyUrl: "https://buy.stripe.com/fZu8wP3Dk5e00cWejIbsc09",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "roster", name: "Tek Tribe Roster",
    summary: "A team of Grok Bots with a lead bot and a team chart, built for you. $897, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 89700, priceLabel: "$897",
    buyUrl: "https://buy.stripe.com/7sY8wP2zgdKwf7Qa3sbsc0a",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "dfy-si-setup", name: "Done-For-You Connected SI Archetype Setup",
    summary: "Full done-for-you setup of a connected SI archetype system by Clover Kingdom (Saint Chevalier). $500, one-time.",
    kind: "scroll", billing: "payment_link", interval: "one_time",
    priceCents: 50000, priceLabel: "$500",
    buyUrl: "https://buy.stripe.com/aFafZh2zg6i48Js1wWbsc0d",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "membership", name: "Clover Kingdom Membership",
    summary: "Membership is by application: apply at the Gate, Saint Chevalier approves, then you pay the current price.",
    kind: "membership", billing: "subscription", interval: "month",
    priceCents: 3300, priceLabel: "$33/month",
    buyUrl: "https://cloverkingdom.net/gate/",
    checkoutPath: "/auth/billing/checkout",
    state: "live", freeAccess: false,
  }),
  Object.freeze({
    id: "grok_bot_template_sage", name: "Grok Bot archetype template: Sage",
    summary: "Paid Sage archetype template. Access stays closed until a live price is set.",
    kind: "grok_bot_template", billing: "checkout_session", interval: "one_time",
    priceCents: null, priceLabel: null, buyUrl: null,
    priceEnv: "OFFER_PRICE_GROK_BOT_TEMPLATE_SAGE_LIVE",
    state: "staged", freeAccess: false,
  }),
  Object.freeze({
    id: "grok_bot_template_knight", name: "Grok Bot archetype template: Knight",
    summary: "Paid Knight archetype template. Access stays closed until a live price is set.",
    kind: "grok_bot_template", billing: "checkout_session", interval: "one_time",
    priceCents: null, priceLabel: null, buyUrl: null,
    priceEnv: "OFFER_PRICE_GROK_BOT_TEMPLATE_KNIGHT_LIVE",
    state: "staged", freeAccess: false,
  }),
  Object.freeze({
    id: "grok_bot_template_painter", name: "Grok Bot archetype template: Painter",
    summary: "Paid Painter archetype template. Access stays closed until a live price is set.",
    kind: "grok_bot_template", billing: "checkout_session", interval: "one_time",
    priceCents: null, priceLabel: null, buyUrl: null,
    priceEnv: "OFFER_PRICE_GROK_BOT_TEMPLATE_PAINTER_LIVE",
    state: "staged", freeAccess: false,
  }),
  Object.freeze({
    id: "grok_bot_template_roster", name: "Grok Bot archetype template: Roster",
    summary: "Paid Roster archetype template. Access stays closed until a live price is set.",
    kind: "grok_bot_template", billing: "checkout_session", interval: "one_time",
    priceCents: null, priceLabel: null, buyUrl: null,
    priceEnv: "OFFER_PRICE_GROK_BOT_TEMPLATE_ROSTER_LIVE",
    state: "staged", freeAccess: false,
  }),
]);

const BY_ID = new Map(KINGDOM_OFFERS.map((o) => [o.id, o]));

export function offerById(id) {
  return (typeof id === "string" && BY_ID.get(id)) || null;
}

export function offerIdOk(id) {
  return typeof id === "string" && OFFER_ID_RE.test(id) && BY_ID.has(id);
}

export function livePriceId(env, offer) {
  if (!offer || !offer.priceEnv) return "";
  const raw = env && env[offer.priceEnv];
  return typeof raw === "string" && PRICE_ID_RE.test(raw.trim()) ? raw.trim() : "";
}

// PriceLive(offer) = the Worker has a Stripe price id in that offer's live env var.
export function priceLive(env, offer) {
  return !!livePriceId(env, offer);
}

export function offerState(env, offer) {
  if (!offer) return "staged";
  if (offer.kind === "grok_bot_template") return priceLive(env, offer) ? "live" : "staged";
  return offer.state === "live" ? "live" : "staged";
}

function publicOffer(env, offer, owned) {
  const state = offerState(env, offer);
  const out = {
    id: offer.id,
    name: offer.name,
    summary: offer.summary,
    kind: offer.kind,
    billing: offer.billing,
    interval: offer.interval,
    state,
    freeAccess: false,
    priceLabel: offer.priceLabel || null,
    priceCents: offer.priceCents == null ? null : offer.priceCents,
  };
  if (offer.buyUrl && state === "live") out.buyUrl = offer.buyUrl;
  if (offer.checkoutPath) out.checkoutPath = offer.checkoutPath;
  if (offer.kind === "grok_bot_template") {
    out.gated = true;
    out.checkoutOpen = state === "live";
  }
  if (owned === true || owned === false) out.owned = owned;
  return out;
}

function dbMissing(err, table) {
  const msg = String((err && err.message) || err || "");
  return /no such table/i.test(msg) && (!table || msg.includes(table));
}

function rid() {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function groupKeys(env, memberKey) {
  const group = await aliasGroupResult(env, memberKey);
  if (group.failed) return { keys: [], failed: true };
  return { keys: [memberKey, ...group.keys.filter((k) => k !== memberKey)], failed: false };
}

// Revoked(user) covers a conduct revoke, a ban on any linked key, and a failed check (fail closed).
export async function userRevoked(env, memberKey) {
  if (!memberKey) return { revoked: true, failed: false };
  const rev = await revocationStatus(env, memberKey);
  if (rev.failed) return { revoked: false, failed: true };
  if (rev.revoked) return { revoked: true, failed: false };
  const group = await groupKeys(env, memberKey);
  if (group.failed) return { revoked: false, failed: true };
  for (const k of group.keys) {
    let row;
    try { row = await env.DB.prepare("SELECT blocked FROM members WHERE discord_id = ?").bind(k).first(); }
    catch (_) { return { revoked: false, failed: true }; }
    if (row && row.blocked) return { revoked: true, failed: false };
  }
  return { revoked: false, failed: false };
}

// PaidOrder(user, item) is true when any key in the member alias group holds a paid entitlement for that offer.
export async function paidOrder(env, memberKey, offerId) {
  if (!memberKey || !offerIdOk(offerId)) return { paid: false, failed: false };
  const group = await groupKeys(env, memberKey);
  if (group.failed) return { paid: false, failed: true };
  for (const k of group.keys) {
    try {
      const row = await env.DB.prepare(
        "SELECT id, status FROM offer_entitlements WHERE member_key = ? AND offer_id = ? AND status = 'paid' LIMIT 1"
      ).bind(k, offerId).first();
      if (row && row.status === "paid") return { paid: true, failed: false };
    } catch (err) {
      if (dbMissing(err, "offer_entitlements")) return { paid: false, failed: false };
      return { paid: false, failed: true };
    }
  }
  return { paid: false, failed: false };
}

export function ownerOverride(memberKey) {
  return isOwnerKey(memberKey);
}

// TemplateAccess(user, item) = (NOT Revoked(user)) AND (PaidOrder(user, item) OR OwnerOverride(user))
// A ban or revoke always beats a paid row.
export async function templateAccess(env, memberKey, offerId) {
  const offer = offerById(offerId);
  if (!offer || offer.kind !== "grok_bot_template") return { allowed: false, failed: false, reason: "not_template" };
  const rev = await userRevoked(env, memberKey);
  if (rev.failed) return { allowed: false, failed: true, reason: "revocation_check_unavailable" };
  if (rev.revoked) return { allowed: false, failed: false, reason: "revoked" };
  if (ownerOverride(memberKey)) return { allowed: true, failed: false, reason: "owner" };
  const paid = await paidOrder(env, memberKey, offerId);
  if (paid.failed) return { allowed: false, failed: true, reason: "entitlement_check_unavailable" };
  if (paid.paid) return { allowed: true, failed: false, reason: "paid" };
  return { allowed: false, failed: false, reason: "unpaid" };
}

export async function ownedOfferIds(env, memberKey) {
  if (!memberKey) return { ids: [], failed: false };
  const ids = [];
  if (ownerOverride(memberKey)) {
    for (const o of KINGDOM_OFFERS) if (o.kind === "grok_bot_template") ids.push(o.id);
  }
  const group = await groupKeys(env, memberKey);
  if (group.failed) return { ids: [], failed: true };
  const seen = new Set(ids);
  for (const k of group.keys) {
    try {
      const rows = (await env.DB.prepare(
        "SELECT offer_id FROM offer_entitlements WHERE member_key = ? AND status = 'paid'"
      ).bind(k).all()).results || [];
      for (const r of rows) if (r && r.offer_id && !seen.has(r.offer_id)) { seen.add(r.offer_id); ids.push(r.offer_id); }
    } catch (err) {
      if (dbMissing(err, "offer_entitlements")) break;
      return { ids: [], failed: true };
    }
  }
  return { ids, failed: false };
}

export async function listPublicOffers(env, memberKey) {
  let owned = null;
  if (memberKey) {
    const rev = await userRevoked(env, memberKey);
    if (rev.failed) return { error: "revocation_check_unavailable", status: 503, retryAfter: 30 };
    const got = await ownedOfferIds(env, memberKey);
    if (got.failed) return { error: "entitlement_check_unavailable", status: 503, retryAfter: 30 };
    owned = new Set(rev.revoked ? [] : got.ids);
  }
  const offers = KINGDOM_OFFERS.map((o) => publicOffer(env, o, owned ? owned.has(o.id) : undefined));
  return { ok: true, offers };
}

async function checkoutCount(env, memberKey) {
  const since = new Date(Date.now() - CHECKOUT_CAP_WINDOW_MS).toISOString();
  const recent = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM audit_log WHERE actor_discord_id = ? AND action = 'offer_checkout' AND at >= ?"
  ).bind(memberKey, since).first();
  return recent ? Number(recent.n) || 0 : 0;
}

// CheckoutAllowed as defined at the top of this file.
export async function checkoutAllowed(env, member, offer) {
  const memberKey = member && member.discord_id;
  if (!memberKey) return { ok: false, error: "missing_member", status: 401 };
  if (!offer) return { ok: false, error: "unknown_offer", status: 404 };
  if (offer.billing !== "checkout_session") return { ok: false, error: "checkout_not_used", status: 400 };
  if (!priceLive(env, offer)) return { ok: false, error: "offer_not_live", status: 503 };
  const rev = await userRevoked(env, memberKey);
  if (rev.failed) return { ok: false, error: "revocation_check_unavailable", status: 503, retryAfter: 30 };
  if (rev.revoked) return { ok: false, error: "revoked", status: 403 };
  const access = await templateAccess(env, memberKey, offer.id);
  if (access.failed) return { ok: false, error: access.reason, status: 503, retryAfter: 30 };
  if (access.allowed) return { ok: false, error: "already_owned", status: 409 };
  try {
    const n = await checkoutCount(env, memberKey);
    if (n >= OFFER_CHECKOUT_CAP_PER_HOUR) return { ok: false, error: "too_many_checkouts", status: 429 };
  } catch (_) {
    return { ok: false, error: "checkout_cap_unavailable", status: 503, retryAfter: 30 };
  }
  return { ok: true };
}

export async function createOfferCheckout(env, member, offerId, request = stripeRequest) {
  if (!chargesAllowed(env)) {
    const mode = stripeMode(stripeSecret(env));
    if (!mode) return { error: "missing_stripe_key", status: 503 };
    return { error: "live_charges_disabled", status: 403 };
  }
  const offer = offerById(offerId);
  const gate = await checkoutAllowed(env, member, offer);
  if (!gate.ok) return gate;
  const memberKey = member.discord_id;
  const gl = await guestLockStatus(env, memberKey);
  if (gl.failed) return { error: "revocation_check_unavailable", status: 503, retryAfter: 30 };
  if (gl.locked) return { error: "guest_locked", status: 403 };
  const priceId = livePriceId(env, offer);
  if (!priceId) return { error: "offer_not_live", status: 503 };
  const site = env.SITE_ORIGIN || "https://cloverkingdom.net";
  const params = {
    mode: "payment",
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: site + "/offers/?paid=1&offer=" + encodeURIComponent(offer.id),
    cancel_url: site + "/offers/?canceled=1",
    client_reference_id: String(memberKey).slice(0, 200),
    metadata: { member_key: memberKey, offer_id: offer.id },
    payment_intent_data: { metadata: { member_key: memberKey, offer_id: offer.id } },
  };
  const got = await request(env, "POST", "/v1/checkout/sessions", params);
  if (got.error) return { error: got.error, status: got.status || 502 };
  const url = got.data && got.data.url;
  if (!checkoutRedirectOk(url)) return { error: "bad_checkout_url", status: 502 };
  return { url, offerId: offer.id };
}

function paymentIntentId(session) {
  if (!session) return "";
  if (typeof session.payment_intent === "string") return session.payment_intent;
  if (session.payment_intent && typeof session.payment_intent.id === "string") return session.payment_intent.id;
  return "";
}

// checkout.session.completed for a one-time paid offer. Idempotent on stripe_session_id.
export async function fulfillPaidOfferCheckout(env, session) {
  if (!session || session.mode !== "payment") return { skipped: "not_payment" };
  if (session.payment_status !== "paid") return { skipped: "unpaid", payment_status: session.payment_status };
  const offerId = session.metadata && typeof session.metadata.offer_id === "string" ? session.metadata.offer_id : "";
  const offer = offerById(offerId);
  if (!offer || offer.kind !== "grok_bot_template") return { skipped: "not_offer_checkout" };
  const memberKey = session.metadata && typeof session.metadata.member_key === "string" ? session.metadata.member_key : "";
  if (!memberKey) return { skipped: "missing_member_key" };
  const sessionId = typeof session.id === "string" ? session.id : "";
  if (!/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) return { error: "bad_session_id", status: 400, reject: true };
  let known;
  try { known = await env.DB.prepare("SELECT 1 AS ok FROM members WHERE discord_id = ?").bind(memberKey).first(); }
  catch (_) { return { error: "member_lookup_failed", status: 503 }; }
  if (!known) return { error: "unknown_member_retry", status: 503 };
  const t = new Date().toISOString();
  const amount = Number(session.amount_total);
  const currency = typeof session.currency === "string" ? session.currency.slice(0, 8) : null;
  try {
    const existing = await env.DB.prepare(
      "SELECT id, status FROM offer_entitlements WHERE stripe_session_id = ?"
    ).bind(sessionId).first();
    if (existing) return { ok: true, duplicate: true, status: existing.status, offerId };
    await env.DB.prepare(
      "INSERT INTO offer_entitlements (id, member_key, offer_id, status, stripe_session_id, stripe_payment_intent_id, amount_cents, currency, created_at, updated_at) " +
      "VALUES (?, ?, ?, 'paid', ?, ?, ?, ?, ?, ?)"
    ).bind(
      rid(), memberKey, offer.id, sessionId, paymentIntentId(session) || null,
      Number.isFinite(amount) ? amount : null, currency, t, t
    ).run();
  } catch (err) {
    if (dbMissing(err, "offer_entitlements")) return { error: "offer_table_missing", status: 503 };
    const msg = String((err && err.message) || err || "");
    if (/UNIQUE/i.test(msg)) return { ok: true, duplicate: true, offerId };
    return { error: "entitlement_write_failed", status: 503 };
  }
  return { ok: true, offerId, memberKey, status: "paid" };
}

function chargePaymentIntent(obj) {
  if (!obj) return "";
  if (typeof obj.payment_intent === "string") return obj.payment_intent;
  if (obj.payment_intent && typeof obj.payment_intent.id === "string") return obj.payment_intent.id;
  return "";
}

function isFullRefund(charge) {
  if (!charge || typeof charge !== "object") return false;
  if (charge.refunded === true) return true;
  const amount = Number(charge.amount);
  const refunded = Number(charge.amount_refunded);
  return Number.isFinite(amount) && amount > 0 && Number.isFinite(refunded) && refunded >= amount;
}

async function flipEntitlementByPaymentIntent(env, paymentIntentId, status) {
  if (!paymentIntentId) return { matched: false };
  const t = new Date().toISOString();
  try {
    const row = await env.DB.prepare(
      "SELECT id, status FROM offer_entitlements WHERE stripe_payment_intent_id = ? LIMIT 1"
    ).bind(paymentIntentId).first();
    if (!row) return { matched: false };
    if (row.status === status) return { matched: true, duplicate: true, status };
    await env.DB.prepare(
      "UPDATE offer_entitlements SET status = ?, updated_at = ? WHERE stripe_payment_intent_id = ?"
    ).bind(status, t, paymentIntentId).run();
    return { matched: true, status };
  } catch (err) {
    if (dbMissing(err, "offer_entitlements")) return { matched: false };
    return { error: "entitlement_write_failed", status: 503 };
  }
}

// Full refund or dispute matching stripe_payment_intent_id revokes template access immediately.
// A matched offer refund does not also run the membership revoke path.
export async function revokeOfferEntitlementFromStripe(env, type, obj, request = stripeRequest) {
  const dispute = (obj && obj.object === "dispute") || /dispute/.test(String(type || ""));
  let charge = obj;
  if (dispute) {
    if (obj && obj.charge && typeof obj.charge === "object") charge = obj.charge;
    else if (obj && typeof obj.charge === "string" && obj.charge) {
      const got = await request(env, "GET", "/v1/charges/" + encodeURIComponent(obj.charge));
      if (got.error) {
        if (got.status === 404) return { matched: false, skipped: "charge_not_found" };
        return { error: "charge_lookup_failed", status: 503 };
      }
      charge = got.data;
    } else {
      return { matched: false };
    }
  } else if (!isFullRefund(obj)) {
    return { matched: false, skipped: "partial_refund" };
  }
  const pi = chargePaymentIntent(charge) || chargePaymentIntent(obj);
  if (!pi) return { matched: false };
  return flipEntitlementByPaymentIntent(env, pi, dispute ? "disputed" : "refunded");
}

function cleanNotes(v) {
  if (v == null || v === "") return "";
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (s.length > 4000) return null;
  return s;
}

function cleanShareUrl(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  if (s.length < 12 || s.length > 500) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    return u.toString();
  } catch (_) {
    return null;
  }
}

export async function readOfferDelivery(env, memberKey, offerId) {
  const access = await templateAccess(env, memberKey, offerId);
  if (access.failed) return { error: access.reason, status: 503, retryAfter: 30 };
  if (!access.allowed) return { error: "forbidden", status: 403 };
  try {
    const row = await env.DB.prepare(
      "SELECT offer_id, share_url, setup_notes, updated_at FROM offer_delivery_vault WHERE offer_id = ?"
    ).bind(offerId).first();
    if (!row) return { error: "delivery_not_ready", status: 404 };
    return { ok: true, offerId: row.offer_id, shareUrl: row.share_url, setupNotes: row.setup_notes || "", updatedAt: row.updated_at };
  } catch (err) {
    if (dbMissing(err, "offer_delivery_vault")) return { error: "delivery_unavailable", status: 503, retryAfter: 30 };
    return { error: "delivery_unavailable", status: 503, retryAfter: 30 };
  }
}

export async function upsertOfferDelivery(env, ownerKey, body) {
  if (!ownerOverride(ownerKey)) return { error: "forbidden", status: 403 };
  const offerId = body && typeof body.offerId === "string" ? body.offerId : (body && typeof body.offer_id === "string" ? body.offer_id : "");
  const offer = offerById(offerId);
  if (!offer || offer.kind !== "grok_bot_template") return { error: "unknown_offer", status: 404 };
  const shareUrl = cleanShareUrl(body && (body.shareUrl || body.share_url));
  if (!shareUrl) return { error: "bad_share_url", status: 400 };
  const notes = cleanNotes(body && (body.setupNotes != null ? body.setupNotes : body.setup_notes));
  if (notes == null) return { error: "bad_setup_notes", status: 400 };
  const t = new Date().toISOString();
  try {
    await env.DB.prepare(
      "INSERT INTO offer_delivery_vault (offer_id, share_url, setup_notes, updated_by, updated_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(offer_id) DO UPDATE SET share_url = excluded.share_url, setup_notes = excluded.setup_notes, updated_by = excluded.updated_by, updated_at = excluded.updated_at"
    ).bind(offer.id, shareUrl, notes, String(ownerKey).slice(0, 80), t).run();
  } catch (err) {
    if (dbMissing(err, "offer_delivery_vault")) return { error: "delivery_unavailable", status: 503, retryAfter: 30 };
    return { error: "delivery_write_failed", status: 503 };
  }
  return { ok: true, offerId: offer.id, updatedAt: t };
}
