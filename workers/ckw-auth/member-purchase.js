// Member in-chat assisted purchase (2026-12-28, Saint Chevalier 2:45 PM CT, schema update 0033).
//
// Members only (Member / Moderator / Admin / owner). Guests and logged-in unpaid accounts get 403 member_required on the
// server before anything is written or any Stripe call is made; they keep the Guest WWW handoff.
//
// PCI rule: card numbers and CVV never reach this Worker, Sage's LLM, D1 or browser storage. The member types the card only
// into Stripe's own Payment Element (an iframe served by Stripe) inside the Sage chat card. This Worker creates a Stripe
// PaymentIntent with capture_method=manual and returns only its client_secret to that member's browser. Any request body that
// carries a card-like field or a card-number-like digit run is refused (400 card_data_not_accepted) and never stored.
//
// Honest fulfillment: authorizing payment does NOT place the merchant order. Status flow:
//   awaiting_payment -> payment_authorized (Stripe says requires_capture)
//                    -> order_queued_for_fulfillment (the Kingdom's concierge step takes it)
//                    -> on_its_way (only when fulfillment records that the merchant order shipped, with tracking)
//   or canceled / failed / refunded. "On its way" is never said before payment + real fulfillment.
// Shipping details are needed to place the merchant order, so they are kept for fulfillment in shipping_json and removed
// once the order is on its way, canceled or refunded. The browser only ever sees shipping_ref and city/state.
import { clean } from "./universe-search.js";
import { cleanUrlForCatalog } from "./catalog.js";
import { stripeRequest, stripeSecret, stripeMode, chargesAllowed } from "./billing.js";

export const PURCHASE_KIND = "ckw_member_purchase";
export const MEMBER_PURCHASE_NOTE = "Buying all the way through inside Sage chat is a Member perk. You can still use the WWW item to shop on the seller's own site.";
export const STATUSES = ["awaiting_payment", "payment_authorized", "order_queued_for_fulfillment", "on_its_way", "canceled", "failed", "refunded"];
export const MAX_UNIT_PRICE_CENTS = 500000;

const rid = (p) => p + "_" + crypto.randomUUID().replace(/-/g, "");
const nowIso = () => new Date().toISOString();
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

export function purchaseMode(env) {
  const secret = stripeSecret(env);
  if (!secret) return { ok: false, error: "stripe_not_configured" };
  const mode = stripeMode(secret);
  if (mode === "test") return { ok: true, mode };
  if (mode === "live") {
    if (!chargesAllowed(env)) return { ok: false, error: "live_charges_disabled" };
    if (String((env && env.CKW_ITEM_CHECKOUT_LIVE) || "off").toLowerCase() !== "on") return { ok: false, error: "item_checkout_live_off" };
    return { ok: true, mode };
  }
  return { ok: false, error: "stripe_not_configured" };
}

// The publishable key is public by design (it ships to browsers). It must match the secret key's mode.
export function publishableKey(env, mode) {
  const cands = mode === "live"
    ? [env && env.STRIPE_PUBLISHABLE_KEY_LIVE, env && env.STRIPE_PUBLISHABLE_KEY]
    : [env && env.STRIPE_PUBLISHABLE_KEY_TEST, env && env.STRIPE_PUBLISHABLE_KEY];
  for (const k of cands) if (typeof k === "string" && k.startsWith("pk_" + mode + "_") && /^pk_(test|live)_[A-Za-z0-9]{8,}$/.test(k)) return k;
  return null;
}

const CARD_KEY = /^(?:card|card_?number|cardnumber|cc|cc_?number|pan|cvc|cvv|cvc2|cvv2|security_?code|exp|expiry|exp_?month|exp_?year|payment_method_data|number)$/i;
function luhn(digits) {
  let sum = 0, alt = false;
  for (let i = digits.length - 1; i >= 0; i--) { let n = Number(digits[i]); if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}
export function containsCardData(v, depth = 0) {
  if (depth > 4 || v == null) return false;
  if (typeof v === "string") {
    const runs = v.match(/(?:\d[ -]?){13,19}/g) || [];
    return runs.some((r) => { const d = r.replace(/\D/g, ""); return d.length >= 13 && d.length <= 19 && luhn(d); });
  }
  if (Array.isArray(v)) return v.some((x) => containsCardData(x, depth + 1));
  if (typeof v === "object") return Object.entries(v).some(([k, x]) => CARD_KEY.test(k) || containsCardData(x, depth + 1));
  return false;
}

export function parseShipping(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return { error: "shipping_required" };
  const name = clean(s.name, 100), line1 = clean(s.line1, 150), line2 = clean(s.line2, 150);
  const city = clean(s.city, 80), state = clean(s.state, 40).toUpperCase(), postal = clean(s.postal_code, 12);
  const country = (clean(s.country, 2) || "US").toUpperCase();
  if (name.length < 2) return { error: "shipping_name_required" };
  if (line1.length < 3) return { error: "shipping_address_required" };
  if (city.length < 2) return { error: "shipping_city_required" };
  if (!/^[A-Z]{2}$/.test(state)) return { error: "shipping_state_required" };
  if (!/^\d{5}(?:-\d{4})?$/.test(postal)) return { error: "shipping_postal_required" };
  if (country !== "US") return { error: "shipping_us_only" };
  return { name, line1, line2: line2 || null, city, state, postal_code: postal, country };
}

function parseItem(b) {
  const name = clean(b.item_name, 200);
  if (name.length < 2 || name.length > 140) return { error: "item_name_required" };
  const su = cleanUrlForCatalog(b.item_url);
  if (!su) return { error: "bad_item_url" };
  const host = new URL(su.url).hostname.toLowerCase();
  if (/(^|\.)(cloverkingdom\.net|stripe\.com)$/.test(host)) return { error: "bad_item_url" };
  return { name, url: su.url, domain: host.replace(/^www\./, "") };
}

function publicOrder(row) {
  if (!row) return null;
  let ship = null; try { ship = row.shipping_json ? JSON.parse(row.shipping_json) : null; } catch (_) { ship = null; }
  const status = row.status;
  const lines = {
    awaiting_payment: "Waiting for payment. Nothing has been charged or authorized yet.",
    payment_authorized: "Payment authorized with Stripe. The Kingdom hasn't placed the order with " + row.verified_domain + " yet, so it is not on its way.",
    order_queued_for_fulfillment: "Payment authorized. Your order is queued for the Kingdom to place with " + row.verified_domain + ". It is not on its way yet.",
    on_its_way: "Your item is on its way" + (row.tracking_number ? " (" + (row.tracking_carrier ? row.tracking_carrier + " " : "") + row.tracking_number + ")" : "") + ".",
    canceled: "This order was canceled. Any authorization was released.",
    failed: "This order couldn't be set up. Nothing was charged.",
    refunded: "This order was refunded.",
  };
  return {
    id: row.id, item_name: row.item_name, item_url: row.item_url, verified_domain: row.verified_domain,
    unit_price_cents: row.unit_price_cents, quantity: row.quantity, total_cents: row.total_cents, currency: row.currency,
    status, status_line: lines[status] || status, on_its_way: status === "on_its_way",
    shipping_ref: row.shipping_ref, ship_to: ship ? { city: ship.city, state: ship.state } : null,
    tracking_number: status === "on_its_way" ? row.tracking_number || null : null, tracking_carrier: status === "on_its_way" ? row.tracking_carrier || null : null,
    fulfillment_mode: row.fulfillment_mode, created_at: row.created_at, updated_at: row.updated_at,
  };
}

async function getRow(env, id) {
  return env.DB.prepare("SELECT * FROM member_purchase_orders WHERE id = ?").bind(id).first();
}

// POST /api/member/purchase-intent { item_name, item_url, unit_price_cents, quantity?, shipping:{...}, safety_verdict? }
export async function createPurchaseIntent(env, { memberKey, body, request = stripeRequest }) {
  const b = body || {};
  if (containsCardData(b)) return { ok: false, error: "card_data_not_accepted", status: 400, note: "Card details go only into Stripe's secure payment form, never to Sage or the Kingdom." };
  const item = parseItem(b);
  if (item.error) return { ok: false, error: item.error, status: 400 };
  if (!intIn(b.unit_price_cents, 1, MAX_UNIT_PRICE_CENTS)) return { ok: false, error: "unit_price_cents_required", status: 400 };
  const qty = b.quantity === undefined ? 1 : b.quantity;
  if (!intIn(qty, 1, 20)) return { ok: false, error: "bad_quantity", status: 400 };
  const ship = parseShipping(b.shipping);
  if (ship.error) return { ok: false, error: ship.error, status: 400 };
  const total = b.unit_price_cents * qty;
  const id = rid("mpo"), shipRef = rid("ship"), t = nowIso();
  try {
    await env.DB.prepare(
      "INSERT INTO member_purchase_orders (id, user_id, item_name, item_url, verified_domain, unit_price_cents, quantity, total_cents, currency, shipping_ref, shipping_json, status, fulfillment_mode, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'usd', ?, ?, 'awaiting_payment', 'concierge', ?, ?)"
    ).bind(id, memberKey, item.name, item.url, item.domain, b.unit_price_cents, qty, total, shipRef, JSON.stringify(ship), t, t).run();
  } catch (err) {
    console.error("[member-purchase] insert failed: " + String((err && err.message) || err).slice(0, 120));
    return { ok: false, error: "purchase_unavailable", status: 503 };
  }
  const fail = async (error, status) => {
    try { await env.DB.prepare("UPDATE member_purchase_orders SET status = 'failed', shipping_json = NULL, updated_at = ? WHERE id = ?").bind(nowIso(), id).run(); } catch (_) {}
    return { ok: false, error, status, order: publicOrder(await getRow(env, id).catch(() => null)) };
  };
  const m = purchaseMode(env);
  if (!m.ok) return fail(m.error, 503);
  const pk = publishableKey(env, m.mode);
  if (!pk) return fail("stripe_publishable_key_missing", 503);
  const params = {
    amount: total, currency: "usd", capture_method: "manual",
    "automatic_payment_methods[enabled]": "true",
    "automatic_payment_methods[allow_redirects]": "never",
    description: item.name + " from " + item.domain + " (ordered for a Member by the Kingdom)",
    "shipping[name]": ship.name,
    "shipping[address][line1]": ship.line1,
    "shipping[address][city]": ship.city,
    "shipping[address][state]": ship.state,
    "shipping[address][postal_code]": ship.postal_code,
    "shipping[address][country]": "US",
    "metadata[ckw_kind]": PURCHASE_KIND, "metadata[ckw_order_id]": id, "metadata[shipping_ref]": shipRef,
  };
  if (ship.line2) params["shipping[address][line2]"] = ship.line2;
  const got = await request(env, "POST", "/v1/payment_intents", params);
  if (got.error === "missing_stripe_key") return fail("stripe_not_configured", 503);
  if (got.error || !got.data || !got.data.id || !got.data.client_secret) return fail("stripe_error", 502);
  try {
    await env.DB.prepare("UPDATE member_purchase_orders SET stripe_payment_intent_id = ?, livemode = ?, updated_at = ? WHERE id = ?")
      .bind(String(got.data.id), got.data.livemode ? 1 : 0, nowIso(), id).run();
  } catch (_) { return fail("purchase_unavailable", 503); }
  return { ok: true, order: publicOrder(await getRow(env, id)), client_secret: got.data.client_secret, publishable_key: pk, mode: m.mode,
    payment_note: "Card details are entered only in Stripe's secure form. The Kingdom and Sage never see or store your card number." };
}

// Ask Stripe what really happened to the PaymentIntent, then move the order forward. Never moves to on_its_way.
export async function syncPurchase(env, { memberKey, id, request = stripeRequest }) {
  let row;
  try { row = await getRow(env, id); } catch (_) { return { ok: false, error: "purchase_unavailable", status: 503 }; }
  if (!row || row.user_id !== memberKey) return { ok: false, error: "not_found", status: 404 };
  if (!row.stripe_payment_intent_id || !["awaiting_payment", "payment_authorized"].includes(row.status)) return { ok: true, order: publicOrder(row) };
  const got = await request(env, "GET", "/v1/payment_intents/" + encodeURIComponent(row.stripe_payment_intent_id));
  if (got.error || !got.data) return { ok: false, error: got.error === "missing_stripe_key" ? "stripe_not_configured" : "stripe_error", status: 502, order: publicOrder(row) };
  const s = got.data.status;
  let next = null;
  if (s === "requires_capture" && Number(got.data.amount_capturable || got.data.amount) >= row.total_cents) next = "order_queued_for_fulfillment";
  else if (s === "succeeded") next = "order_queued_for_fulfillment"; // captured already; still not fulfilled
  else if (s === "canceled") next = "canceled";
  if (next) {
    const t = nowIso();
    if (next === "order_queued_for_fulfillment" && row.status === "awaiting_payment") {
      await env.DB.prepare("UPDATE member_purchase_orders SET status = 'payment_authorized', authorized_at = ?, updated_at = ? WHERE id = ? AND status = 'awaiting_payment'").bind(t, t, id).run();
    }
    await env.DB.prepare("UPDATE member_purchase_orders SET status = ?, shipping_json = CASE WHEN ? = 'canceled' THEN NULL ELSE shipping_json END, updated_at = ? WHERE id = ? AND status IN ('awaiting_payment', 'payment_authorized')")
      .bind(next, next, t, id).run();
    row = await getRow(env, id);
  }
  return { ok: true, order: publicOrder(row), stripe_status: s };
}

export async function readPurchase(env, { memberKey, id }) {
  let row;
  try { row = await getRow(env, id); } catch (_) { return { ok: false, error: "purchase_unavailable", status: 503 }; }
  if (!row || row.user_id !== memberKey) return { ok: false, error: "not_found", status: 404 };
  return { ok: true, order: publicOrder(row) };
}

// Owner-only fulfillment step (concierge). action: "placed" (merchant order placed; capture the authorized payment),
// "shipped" (merchant order shipped; tracking optional) -> on_its_way, "cancel" (release authorization / refund).
export async function fulfillPurchase(env, { id, body, request = stripeRequest }) {
  const b = body || {};
  if (containsCardData(b)) return { ok: false, error: "card_data_not_accepted", status: 400 };
  let row;
  try { row = await getRow(env, id); } catch (_) { return { ok: false, error: "purchase_unavailable", status: 503 }; }
  if (!row) return { ok: false, error: "not_found", status: 404 };
  const action = String(b.action || "");
  const t = nowIso();
  if (action === "placed") {
    if (!["payment_authorized", "order_queued_for_fulfillment"].includes(row.status)) return { ok: false, error: "bad_transition", status: 409, order: publicOrder(row) };
    if (row.stripe_payment_intent_id && !row.captured_at) {
      const pi = await request(env, "GET", "/v1/payment_intents/" + encodeURIComponent(row.stripe_payment_intent_id));
      if (pi.data && pi.data.status === "requires_capture") {
        const cap = await request(env, "POST", "/v1/payment_intents/" + encodeURIComponent(row.stripe_payment_intent_id) + "/capture", {});
        if (cap.error) return { ok: false, error: "capture_failed", status: 502, order: publicOrder(row) };
      } else if (!pi.data || pi.data.status !== "succeeded") return { ok: false, error: "payment_not_authorized", status: 409, order: publicOrder(row) };
    }
    const ref = clean(b.merchant_order_ref, 80) || null;
    await env.DB.prepare("UPDATE member_purchase_orders SET status = 'order_queued_for_fulfillment', captured_at = ?, merchant_order_ref = COALESCE(?, merchant_order_ref), updated_at = ? WHERE id = ?").bind(t, ref, t, id).run();
  } else if (action === "shipped") {
    if (row.status !== "order_queued_for_fulfillment" || !row.captured_at) return { ok: false, error: "bad_transition", status: 409, note: "Only an order that was placed with the merchant and paid can be marked shipped.", order: publicOrder(row) };
    const tn = clean(b.tracking_number, 80) || null, tc = clean(b.tracking_carrier, 40) || null;
    await env.DB.prepare("UPDATE member_purchase_orders SET status = 'on_its_way', tracking_number = ?, tracking_carrier = ?, shipped_at = ?, shipping_json = NULL, updated_at = ? WHERE id = ?").bind(tn, tc, t, t, id).run();
  } else if (action === "cancel") {
    if (["on_its_way", "canceled", "refunded"].includes(row.status)) return { ok: false, error: "bad_transition", status: 409, order: publicOrder(row) };
    if (row.stripe_payment_intent_id) {
      if (row.captured_at) { const rf = await request(env, "POST", "/v1/refunds", { payment_intent: row.stripe_payment_intent_id }); if (rf.error) return { ok: false, error: "refund_failed", status: 502 }; }
      else await request(env, "POST", "/v1/payment_intents/" + encodeURIComponent(row.stripe_payment_intent_id) + "/cancel", {});
    }
    await env.DB.prepare("UPDATE member_purchase_orders SET status = ?, shipping_json = NULL, updated_at = ? WHERE id = ?").bind(row.captured_at ? "refunded" : "canceled", t, id).run();
  } else return { ok: false, error: "bad_action", status: 400 };
  return { ok: true, order: publicOrder(await getRow(env, id)) };
}

// Owner reads the fulfillment queue, including shipping details needed to place the merchant order.
export async function fulfillmentQueue(env) {
  try {
    const rs = await env.DB.prepare("SELECT * FROM member_purchase_orders WHERE status IN ('payment_authorized', 'order_queued_for_fulfillment') ORDER BY created_at LIMIT 100").all();
    return { ok: true, orders: (rs.results || []).map((r) => { let ship = null; try { ship = r.shipping_json ? JSON.parse(r.shipping_json) : null; } catch (_) {} return { ...publicOrder(r), shipping: ship, merchant_order_ref: r.merchant_order_ref || null, captured: !!r.captured_at }; }) };
  } catch (_) { return { ok: false, error: "purchase_unavailable", status: 503 }; }
}
