// "Sage buys it for you" (Phase 2, guided checkout). SWITCHED OFF until Saint Chevalier settles the sales-tax question (Stripe Tax is off and the
// NY registration expired): env.BUY_FOR_YOU must be exactly "on" for any of this to act. Migration 0019_buy_assists.sql.
// The Kingdom is an assistant service, never the seller: Sage walks the person through buying on the seller's own site with their own card.
// The Kingdom never touches the item money, never collects a shipping address, and charges only a flat assistance fee.
// The fee step is a STUB: no Stripe product, price or Checkout Session exists and no money is taken (fee.checkout = "not_live").
import { clean, safeResultUrl, unsafeReason } from "./universe-search.js";
import { cleanUrlForCatalog } from "./catalog.js";

export const BUY_VERSION = "buy-for-you-v1-2026-12-13";
export const BUY_CONFIG = Object.freeze({
  FEE_USD: 3,                  // PLACEHOLDER. Saint Chevalier sets the final assistance fee. Same fee for Guests and Members (flat ranks).
  FEE_IS_PLACEHOLDER: true,
  GUEST_ITEM_CAP_USD: 500,     // Guests: items priced above this are refused (fraud limit). Members have no cap here.
  STARTS_PER_DAY: 5,           // per person (member hash or salted IP hash); no Turnstile on the site today, so a rate limit stands in
  REFUND_RULE: "The assistance fee is refunded if Sage couldn't complete the purchase with you. Once the order is placed on the seller's site, the fee isn't refunded.",
});
export const BUY_DISCLAIMER = "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order.";
export const NOT_LIVE_LINE = "Sage buys it for you isn't switched on yet. You can still buy directly from the seller.";
export const buyEnabled = (env) => String((env && env.BUY_FOR_YOU) || "off").toLowerCase() === "on";

export function buyStatus(env) {
  const on = buyEnabled(env);
  return { ok: true, live: on, version: BUY_VERSION, fee: { usd: BUY_CONFIG.FEE_USD, placeholder: BUY_CONFIG.FEE_IS_PLACEHOLDER, checkout: "not_live" },
    guestCapUsd: BUY_CONFIG.GUEST_ITEM_CAP_USD, refundRule: BUY_CONFIG.REFUND_RULE, disclaimer: BUY_DISCLAIMER, ...(on ? {} : { message: NOT_LIVE_LINE }) };
}
export function parsePrice(v) {
  if (v == null || v === "") return null;
  const m = /^\$?\s?(\d{1,6}(?:,\d{3})*(?:\.\d{1,2})?)$/.exec(String(v).trim());
  if (!m) return NaN;
  return Number(m[1].replace(/,/g, ""));
}
export function guidedSteps(item) {
  return [
    "Open the seller's page: " + item.domain + ". Check it's the item you want (size, color, model) and today's price.",
    "Add it to the cart on the seller's site and go to their checkout.",
    "Type your own shipping address and card into the seller's checkout. The Kingdom never sees or keeps them.",
    "Read the seller's delivery and return policy before you pay.",
    "Place the order on the seller's site, then tell Sage \"placed\", or \"I couldn't finish\" if it didn't work out.",
  ];
}
async function h(kind, v) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ckw-buy/v1/" + kind + "\n" + String(v || "unknown")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const rid = () => { const b = new Uint8Array(12); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); };

// POST /api/buy/start { name, url, price? }
export async function startAssist(env, { tier, memberKey, ip, body, now }) {
  if (!buyEnabled(env)) return { ok: false, live: false, state: "not_live", message: NOT_LIVE_LINE, disclaimer: BUY_DISCLAIMER, status: 200 };
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const name = clean(b.name, 200);
  if (name.length < 2 || name.length > 120 || unsafeReason(name)) return { error: "name_required", status: 400 };
  const su = cleanUrlForCatalog(b.url);
  if (!su) return { error: "bad_url", status: 400 };
  const price = parsePrice(b.price);
  if (Number.isNaN(price)) return { error: "bad_price", status: 400 };
  const isGuest = tier !== "member" && tier !== "wizard_king";
  if (isGuest && price == null) return { error: "price_needed_for_guests", status: 400 };
  if (isGuest && price > BUY_CONFIG.GUEST_ITEM_CAP_USD) return { error: "over_guest_cap", status: 400, capUsd: BUY_CONFIG.GUEST_ITEM_CAP_USD };
  const at = now || new Date().toISOString();
  const who = memberKey ? await h("member", memberKey) : await h("ip", ip);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM buy_assists WHERE who_hash = ? AND created_at >= ?").bind(who, at.slice(0, 10)).first();
  if (Number((n && n.n) || 0) >= BUY_CONFIG.STARTS_PER_DAY) return { error: "rate_limited", status: 429, retryAfter: 86400 };
  const id = rid();
  await env.DB.prepare("INSERT INTO buy_assists (id, item_name, item_url, domain, price_seen, tier, who_hash, status, fee_usd, fee_state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'started', ?, 'not_live', ?)")
    .bind(id, name, su.url, su.domain, price, isGuest ? "guest" : tier, who, BUY_CONFIG.FEE_USD, at).run();
  return { ok: true, live: true, id, item: { name, url: su.url, domain: su.domain, price },
    steps: guidedSteps({ domain: su.domain }), fee: { usd: BUY_CONFIG.FEE_USD, placeholder: BUY_CONFIG.FEE_IS_PLACEHOLDER, checkout: "not_live", line: "Assistance fee checkout isn't live yet, so nothing is charged." },
    refundRule: BUY_CONFIG.REFUND_RULE, disclaimer: BUY_DISCLAIMER };
}
// POST /api/buy/finish { id, outcome: "placed" | "couldnt" }  (the person's own word; nothing about the order itself is stored)
export async function finishAssist(env, { memberKey, ip, body, now }) {
  if (!buyEnabled(env)) return { ok: false, live: false, state: "not_live", message: NOT_LIVE_LINE, status: 200 };
  const b = body || {};
  if (typeof b.id !== "string" || !/^[a-f0-9]{24}$/.test(b.id)) return { error: "bad_id", status: 400 };
  if (!["placed", "couldnt"].includes(b.outcome)) return { error: "bad_outcome", status: 400 };
  const who = memberKey ? await h("member", memberKey) : await h("ip", ip);
  const at = now || new Date().toISOString();
  const status = b.outcome === "placed" ? "placed" : "couldnt";
  const fee = b.outcome === "placed" ? "not_live_kept" : "not_live_refund_due";
  const r = await env.DB.prepare("UPDATE buy_assists SET status = ?, fee_state = ?, finished_at = ? WHERE id = ? AND who_hash = ? AND status = 'started'").bind(status, fee, at, b.id, who).run();
  if (!Number((r && r.meta && r.meta.changes) || 0)) return { error: "not_found", status: 404 };
  return { ok: true, id: b.id, outcome: status, fee: { state: fee, line: b.outcome === "placed" ? "Order placed on the seller's site. (Fee checkout isn't live, so nothing was charged.)" : "Sorry it didn't work out. The fee would be refunded; nothing was charged because fee checkout isn't live yet." }, disclaimer: BUY_DISCLAIMER };
}
