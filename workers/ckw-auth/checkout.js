// Members-only in-Webverse checkout + consumable reorder tracker (2026-12-25, Track 4, schema update 0029).
//
// Members only (standing rule 2026-12-25 6:32 AM CT): Guests and logged-in unpaid accounts are SEARCH-ONLY. They can use
// /api/universe/find and open the seller's own link. Every route here answers 403 { ok:false, error:"member_required" }
// for them, on the server, before anything is written or any Stripe call is made.
//
// Flow: member picks a /api/universe/find result -> POST /api/checkout/session writes a ckw_orders row and opens a real
// Stripe Checkout Session (mode payment) -> Stripe webhook checkout.session.completed -> order becomes
// paid_pending_fulfillment, a pending_seal row is appended to ess_events for LIVE payments (ess_delta 0, locks-v1:
// no webhook adds Essence supply), and when track_as_consumable is set the ckw_consumables row is created or replenished.
// Fulfillment is concierge for now: the Kingdom places the seller order after payment. Nothing here claims an order
// was placed with the seller.
//
// Reorders are never automatic charges: the tracker only flags needs_reorder and returns a confirm payload.
import { clean } from "./universe-search.js";
import { cleanUrlForCatalog } from "./catalog.js";
import { stripeRequest, stripeSecret, stripeMode, chargesAllowed, checkoutRedirectOk, CHECKOUT_DISPLAY_NAME } from "./billing.js";
import { mkForPendingSale } from "./ess-pending-sale.js";

export const CHECKOUT_KIND = "ckw_member_item";
export const MEMBER_ONLY_NOTE = "Buying inside the Kingdom is for members. You can still buy directly from the seller.";
export const MAX_UNIT_PRICE_CENTS = 500000; // $5,000 per unit ceiling for this first layer
export const ESS_ITEM_DOOR = "ckw-item-checkout";

const rid = (p) => p + "_" + crypto.randomUUID().replace(/-/g, "");
const nowIso = () => new Date().toISOString();
const intIn = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;

// Live item charges stay closed until the operator switches CKW_ITEM_CHECKOUT_LIVE on (sales-tax / merchant-of-record
// question is still open). Test-mode keys work without it, so the plumbing can be proven end to end.
export function itemCheckoutMode(env) {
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

export function parseItem(b) {
  const name = clean(b.item_name, 200);
  if (name.length < 2 || name.length > 140) return { error: "item_name_required" };
  const su = cleanUrlForCatalog(b.seller_url);
  if (!su) return { error: "bad_seller_url" };
  const host = new URL(su.url).hostname.toLowerCase();
  if (/(^|\.)(cloverkingdom\.net|stripe\.com)$/.test(host)) return { error: "bad_seller_url" };
  return { name, url: su.url, domain: host.replace(/^www\./, "") };
}

function consumablePrefs(b) {
  const c = b.consumable && typeof b.consumable === "object" ? b.consumable : {};
  const pack = c.pack_size === undefined ? 3 : c.pack_size;
  const thr = c.reorder_threshold === undefined ? 1 : c.reorder_threshold;
  const rq = c.reorder_qty === undefined ? pack : c.reorder_qty;
  if (!intIn(pack, 1, 100) || !intIn(thr, 0, 100) || !intIn(rq, 1, 100)) return { error: "bad_consumable" };
  const variant = c.variant === undefined || c.variant === null || c.variant === "" ? null : clean(c.variant, 80);
  return { pack_size: pack, reorder_threshold: thr, reorder_qty: rq, variant };
}

// POST /api/checkout/session { item_name, seller_url, unit_price_cents, quantity?, track_as_consumable?, consumable? }
export async function createItemCheckout(env, { memberKey, body, request = stripeRequest }) {
  const b = body || {};
  const item = parseItem(b);
  if (item.error) return { error: item.error, status: 400 };
  if (!intIn(b.unit_price_cents, 1, MAX_UNIT_PRICE_CENTS)) return { error: "unit_price_cents_required", status: 400 };
  const qty = b.quantity === undefined ? 1 : b.quantity;
  if (!intIn(qty, 1, 20)) return { error: "bad_quantity", status: 400 };
  const track = b.track_as_consumable === true;
  const prefs = track ? consumablePrefs(b) : null;
  if (prefs && prefs.error) return { error: prefs.error, status: 400 };
  const total = b.unit_price_cents * qty;
  const id = rid("cko");
  const t = nowIso();
  try {
    await env.DB.prepare(
      "INSERT INTO ckw_orders (id, user_id, item_name, seller_url, seller_domain, unit_price_cents, quantity, total_cents, currency, status, fulfillment_mode, track_as_consumable, consumable_json, created_at, updated_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'usd', 'draft', 'concierge', ?, ?, ?, ?)"
    ).bind(id, memberKey, item.name, item.url, item.domain, b.unit_price_cents, qty, total, track ? 1 : 0, prefs ? JSON.stringify(prefs) : null, t, t).run();
  } catch (err) {
    console.error("[checkout] order insert failed: " + String((err && err.message) || err).slice(0, 160));
    return { error: "checkout_unavailable", status: 503 };
  }
  const fail = async (error, status) => {
    try { await env.DB.prepare("UPDATE ckw_orders SET status = 'failed', updated_at = ? WHERE id = ? AND status = 'draft'").bind(nowIso(), id).run(); } catch (_) {}
    return { ok: false, error, status, order_id: id };
  };
  const m = itemCheckoutMode(env);
  if (!m.ok) return fail(m.error, 503);
  const site = env.SITE_ORIGIN || "https://cloverkingdom.net";
  const params = {
    mode: "payment",
    line_items: [{
      quantity: qty,
      price_data: { currency: "usd", unit_amount: b.unit_price_cents, product_data: { name: item.name, description: "Sold by " + item.domain + ". Ordered for you by the Kingdom." } },
    }],
    shipping_address_collection: { allowed_countries: ["US"] },
    // Stripe Tax is active on the account. automatic_tax uses the shipping address collected above.
    // Until a Texas registration is added, Stripe calculates $0 tax rather than rejecting the session.
    automatic_tax: { enabled: true },
    success_url: site + "/?ckw_order=success&order=" + id,
    cancel_url: site + "/?ckw_order=cancel&order=" + id,
    client_reference_id: id,
    metadata: { ckw_kind: CHECKOUT_KIND, ckw_order_id: id, member_key: memberKey, track_as_consumable: track ? "1" : "0" },
    payment_intent_data: { metadata: { ckw_kind: CHECKOUT_KIND, ckw_order_id: id } },
    branding_settings: { display_name: CHECKOUT_DISPLAY_NAME },
  };
  let got = await request(env, "POST", "/v1/checkout/sessions", params);
  const se = got.error && got.data && got.data.error ? got.data.error : null;
  if (se && /branding/i.test(String(se.param || "") + " " + String(se.message || ""))) {
    delete params.branding_settings;
    got = await request(env, "POST", "/v1/checkout/sessions", params);
  }
  if (got.error === "missing_stripe_key") return fail("stripe_not_configured", 503);
  if (got.error || !got.data || !got.data.id) return fail("stripe_error", 502);
  const url = got.data.url;
  if (!checkoutRedirectOk(url)) return fail("bad_checkout_url", 502);
  await env.DB.prepare("UPDATE ckw_orders SET status = 'pending_payment', stripe_session_id = ?, livemode = ?, updated_at = ? WHERE id = ?")
    .bind(String(got.data.id), got.data.livemode === true ? 1 : 0, nowIso(), id).run();
  return { ok: true, order_id: id, status: "pending_payment", checkout_url: url, livemode: got.data.livemode === true,
    total_cents: total, currency: "usd", fulfillment_mode: "concierge" };
}

// GET /api/checkout/orders/:id (member's own order status, for the return page)
export async function readOrder(env, { memberKey, id }) {
  if (!/^cko_[a-f0-9]{32}$/.test(String(id || ""))) return { error: "bad_id", status: 400 };
  const row = await env.DB.prepare("SELECT id, item_name, seller_domain, quantity, total_cents, currency, status, fulfillment_mode, track_as_consumable, created_at, updated_at FROM ckw_orders WHERE id = ? AND user_id = ?").bind(id, memberKey).first();
  if (!row) return { error: "not_found", status: 404 };
  return { ok: true, order: row };
}

async function appendPendingEssence(env, event, order, session) {
  // Live payments only: ess_events refuses pending_seal rows that are not live mode. ess_delta stays 0 (locks-v1).
  if (event.livemode !== true) return null;
  const existing = await env.DB.prepare("SELECT id FROM ess_events WHERE stripe_ref = ? AND event_kind = 'sale_observed'").bind(String(session.id)).first();
  if (existing) return existing.id;
  const eid = "essev_" + crypto.randomUUID().replace(/-/g, "");
  // MK# stamp (local draft 2026-12-28): metadata.member_key first, then the order's own member (ckw_orders.user_id, the
  // signed-in member who opened the checkout), then em:<buyer email>. Unmapped or conflicting records leave mk NULL.
  const mk = await mkForPendingSale(env, session, order && typeof order.user_id === "string" ? order.user_id : "");
  await env.DB.prepare(
    "INSERT OR IGNORE INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, door, amount_cents, currency, livemode, buyer_class, stripe_event_id, stripe_ref, cke_delta, ess_delta, note) " +
    "VALUES (?, ?, 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', ?, ?, ?, ?, 1, 'unknown', ?, ?, 0, 0, 'member item checkout, pending fulfillment')"
  ).bind(eid, nowIso(), mk, ESS_ITEM_DOOR, Number.isInteger(session.amount_total) ? session.amount_total : order.total_cents,
    typeof session.currency === "string" ? session.currency.slice(0, 8) : "usd", String(event.id).slice(0, 120), String(session.id).slice(0, 120)).run();
  const row = await env.DB.prepare("SELECT id FROM ess_events WHERE stripe_ref = ? AND event_kind = 'sale_observed'").bind(String(session.id)).first();
  return row ? row.id : null;
}

async function replenishConsumable(env, order, prefs, t) {
  const variant = prefs.variant || null;
  const add = prefs.pack_size * order.quantity;
  const ex = await env.DB.prepare("SELECT id, current_stock, reorder_threshold, status FROM ckw_consumables WHERE user_id = ? AND seller_url = ? AND IFNULL(variant, '') = IFNULL(?, '')")
    .bind(order.user_id, order.seller_url, variant).first();
  if (ex) {
    const stock = Number(ex.current_stock) + add;
    const status = ex.status === "paused" ? "paused" : (stock <= Number(ex.reorder_threshold) ? "needs_reorder" : "active");
    await env.DB.prepare("UPDATE ckw_consumables SET current_stock = ?, status = ?, unit_price_cents = ?, last_ordered_at = ?, updated_at = ? WHERE id = ?")
      .bind(stock, status, order.unit_price_cents, t, t, ex.id).run();
    return ex.id;
  }
  const id = rid("con");
  const status = add <= prefs.reorder_threshold ? "needs_reorder" : "active";
  await env.DB.prepare(
    "INSERT INTO ckw_consumables (id, user_id, item_name, variant, seller_url, pack_size, current_stock, reorder_threshold, reorder_qty, unit_price_cents, auto_prompt_reorder, last_ordered_at, status, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)"
  ).bind(id, order.user_id, order.item_name, variant, order.seller_url, prefs.pack_size, add, prefs.reorder_threshold, prefs.reorder_qty, order.unit_price_cents, t, status, t, t).run();
  return id;
}


// ---- 0031 automatic Clover Kingdom catalog (STAGED DRAFT, schema update 0031 not applied live) ----------------
// A paid member item checkout becomes one ckw_catalog_items row with origin_type 'sage_purchase'.
// Idempotent on order_id (unique index). Fail-safe: if 0031 is not applied, or anything fails, checkout is unaffected.
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
async function sha256Hex(text) { return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))); }
function canonicalJson(v) {
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  if (v && typeof v === "object") return "{" + Object.keys(v).sort().map((k) => JSON.stringify(k) + ":" + canonicalJson(v[k])).join(",") + "}";
  return JSON.stringify(v);
}

export async function catalogPaidOrder(env, order, sessionId) {
  try {
    if (!order || !order.id || !order.user_id) return null;
    if (!["paid_pending_fulfillment", "fulfilled"].includes(order.status)) return null;
    const existing = await env.DB.prepare("SELECT ck_catalog_id FROM ckw_catalog_items WHERE order_id = ?").bind(order.id).first();
    if (existing) return existing.ck_catalog_id;
    const originType = "sage_purchase";
    const itemSku = String(order.id).toLowerCase(); // 0029 stores no SKU: the order id is the deterministic SKU.
    const originKey = sessionId ? String(sessionId) : String(order.stripe_session_id || order.id);
    const ckId = "ckc_" + (await sha256Hex(originType + "\n" + originKey + "\n" + itemSku)).slice(0, 24);
    const title = String(order.item_name || "").slice(0, 140);
    const category = "TBD";
    const originRecord = {
      origin_path: originType, source_schema_update: "0029", source_table: "ckw_orders", order_id: order.id,
      stripe_checkout_session_id: originKey, member_id: order.user_id, item_sku: itemSku, title,
      reference_image_url: "TBD", reference_image_sha256: "TBD", category, payment_status: order.status,
      verified_paid: true, livemode: Number(order.livemode) === 1,
    };
    const originSha = await sha256Hex(canonicalJson(originRecord));
    const prov = await sha256Hex(canonicalJson({ origin_path: originType, origin_record_sha256: originSha, reference_image_sha256: "TBD",
      ck_catalog_id: ckId, owner_member_id: order.user_id, title, category }));
    await env.DB.prepare(
      "INSERT OR IGNORE INTO ckw_catalog_items (ck_catalog_id, origin_type, order_id, room_id, owner_member_id, item_sku, title, category, reference_image_url, provenance_sha256, world_visibility, incarnation_status, created_at) " +
      "VALUES (?, 'sage_purchase', ?, NULL, ?, ?, ?, ?, 'TBD', ?, 'private_cave', 'cataloged', ?)"
    ).bind(ckId, order.id, order.user_id, itemSku, title, category, prov, nowIso()).run();
    const row = await env.DB.prepare("SELECT ck_catalog_id FROM ckw_catalog_items WHERE order_id = ?").bind(order.id).first();
    return row ? row.ck_catalog_id : null;
  } catch (err) {
    // 0031 not applied yet, or a write problem: never break checkout or billing.
    return null;
  }
}

// Called by billing.js handleWebhook AFTER signature, age, connected-account, livemode and duplicate checks.
// Returns null when the event is not a member item checkout. Never throws.
export async function settleItemCheckout(env, event) {
  try {
    if (!event || !["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired", "checkout.session.async_payment_failed"].includes(event.type)) return null;
    const s = event.data && event.data.object;
    const meta = s && s.metadata && typeof s.metadata === "object" ? s.metadata : {};
    if (meta.ckw_kind !== CHECKOUT_KIND) return null;
    const orderId = typeof meta.ckw_order_id === "string" ? meta.ckw_order_id : "";
    const order = await env.DB.prepare("SELECT * FROM ckw_orders WHERE id = ?").bind(orderId).first();
    if (!order) return { skipped: "unknown_order" };
    if (order.stripe_session_id && order.stripe_session_id !== s.id) return { skipped: "session_mismatch" };
    const t = nowIso();
    if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
      await env.DB.prepare("UPDATE ckw_orders SET status = 'failed', updated_at = ? WHERE id = ? AND status IN ('draft', 'pending_payment')").bind(t, order.id).run();
      return { order_id: order.id, status: "failed" };
    }
    if (s.payment_status !== "paid") return { skipped: "unpaid", order_id: order.id };
    if (Number.isInteger(s.amount_total) && s.amount_total < order.total_cents) return { skipped: "amount_mismatch", order_id: order.id };
    if (["paid_pending_fulfillment", "fulfilled"].includes(order.status)) {
      // Redelivery: make sure the catalog row exists (idempotent on order_id), then answer as before.
      const dupCatalog = await catalogPaidOrder(env, order, s.id);
      return { duplicate: true, order_id: order.id, status: order.status, ck_catalog_id: dupCatalog };
    }
    let essId = null;
    try { essId = await appendPendingEssence(env, event, order, s); }
    catch (err) { console.error("[checkout] essence pending row not written: " + String((err && err.message) || err).slice(0, 160)); }
    await env.DB.prepare("UPDATE ckw_orders SET status = 'paid_pending_fulfillment', stripe_session_id = ?, livemode = ?, essence_event_id = COALESCE(?, essence_event_id), updated_at = ? WHERE id = ?")
      .bind(String(s.id), event.livemode === true ? 1 : 0, essId, t, order.id).run();
    let consumableId = null;
    if (Number(order.track_as_consumable) === 1 || meta.track_as_consumable === "1") {
      let prefs = { pack_size: 3, reorder_threshold: 1, reorder_qty: 3, variant: null };
      try { if (order.consumable_json) prefs = { ...prefs, ...JSON.parse(order.consumable_json) }; } catch (_) {}
      consumableId = await replenishConsumable(env, order, prefs, t);
    }
    const paidOrder = await env.DB.prepare("SELECT * FROM ckw_orders WHERE id = ?").bind(order.id).first();
    const ckCatalogId = await catalogPaidOrder(env, paidOrder || { ...order, status: "paid_pending_fulfillment" }, s.id);
    return { order_id: order.id, status: "paid_pending_fulfillment", essence_event_id: essId, consumable_id: consumableId, ck_catalog_id: ckCatalogId };
  } catch (err) {
    console.error("[checkout] settle failed: " + String((err && err.message) || err).slice(0, 160));
    return { error: "settle_failed" };
  }
}

// charge.refunded: mark the matching order refunded (append nothing to Essence here; refunds are DRAGON's ledger lane).
export async function refundItemCheckout(env, event) {
  try {
    if (!event || event.type !== "charge.refunded") return null;
    const ch = event.data && event.data.object;
    const meta = ch && ch.metadata && typeof ch.metadata === "object" ? ch.metadata : {};
    if (meta.ckw_kind !== CHECKOUT_KIND || typeof meta.ckw_order_id !== "string") return null;
    if (ch.refunded !== true) return { skipped: "partial_refund" };
    await env.DB.prepare("UPDATE ckw_orders SET status = 'refunded', updated_at = ? WHERE id = ? AND status IN ('paid_pending_fulfillment', 'fulfilled')").bind(nowIso(), meta.ckw_order_id).run();
    return { order_id: meta.ckw_order_id, status: "refunded" };
  } catch (_) { return { error: "refund_mark_failed" }; }
}

// ---- consumables ---------------------------------------------------------------------------------------------------------
const publicConsumable = (r) => ({
  id: r.id, item_name: r.item_name, variant: r.variant, seller_url: r.seller_url, pack_size: r.pack_size, current_stock: r.current_stock,
  reorder_threshold: r.reorder_threshold, reorder_qty: r.reorder_qty, unit_price_cents: r.unit_price_cents, auto_prompt_reorder: !!r.auto_prompt_reorder,
  last_ordered_at: r.last_ordered_at, status: r.status, updated_at: r.updated_at,
});

function reorderPayload(r) {
  const packs = Math.max(1, Math.round(r.reorder_qty / Math.max(1, r.pack_size)) || 1);
  return {
    item_name: r.item_name, variant: r.variant, seller_url: r.seller_url, quantity: packs, pack_size: r.pack_size, reorder_qty: r.reorder_qty,
    unit_price_cents: r.unit_price_cents, track_as_consumable: true,
    consumable: { pack_size: r.pack_size, reorder_threshold: r.reorder_threshold, reorder_qty: r.reorder_qty, variant: r.variant },
    confirm_required: true,
    line: "You're down to " + r.current_stock + ". Reorder " + r.reorder_qty + "? Nothing is charged until you confirm.",
  };
}

export async function listConsumables(env, { memberKey }) {
  const rows = await env.DB.prepare("SELECT * FROM ckw_consumables WHERE user_id = ? ORDER BY updated_at DESC LIMIT 100").bind(memberKey).all();
  const list = (rows.results || []).map(publicConsumable);
  return { ok: true, consumables: list, needs_reorder: (rows.results || []).filter((r) => r.status === "needs_reorder" && r.auto_prompt_reorder).map((r) => ({ id: r.id, reorder: reorderPayload(r) })) };
}

// POST /api/consumables { item_name, seller_url, variant?, pack_size?, current_stock?, reorder_threshold?, reorder_qty?, unit_price_cents? }
export async function addConsumable(env, { memberKey, body }) {
  const b = body || {};
  const item = parseItem(b);
  if (item.error) return { error: item.error, status: 400 };
  const prefs = consumablePrefs({ consumable: b });
  if (prefs.error) return { error: prefs.error, status: 400 };
  const stock = b.current_stock === undefined ? prefs.pack_size : b.current_stock;
  if (!intIn(stock, 0, 1000)) return { error: "bad_current_stock", status: 400 };
  const price = b.unit_price_cents === undefined || b.unit_price_cents === null ? null : b.unit_price_cents;
  if (price !== null && !intIn(price, 1, MAX_UNIT_PRICE_CENTS)) return { error: "bad_unit_price_cents", status: 400 };
  const ex = await env.DB.prepare("SELECT id FROM ckw_consumables WHERE user_id = ? AND seller_url = ? AND IFNULL(variant, '') = IFNULL(?, '')").bind(memberKey, item.url, prefs.variant).first();
  if (ex) return { error: "already_tracked", status: 409, id: ex.id };
  const id = rid("con");
  const t = nowIso();
  const status = stock <= prefs.reorder_threshold ? "needs_reorder" : "active";
  await env.DB.prepare(
    "INSERT INTO ckw_consumables (id, user_id, item_name, variant, seller_url, pack_size, current_stock, reorder_threshold, reorder_qty, unit_price_cents, auto_prompt_reorder, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, memberKey, item.name, prefs.variant, item.url, prefs.pack_size, stock, prefs.reorder_threshold, prefs.reorder_qty, price, b.auto_prompt_reorder === false ? 0 : 1, status, t, t).run();
  const row = await env.DB.prepare("SELECT * FROM ckw_consumables WHERE id = ?").bind(id).first();
  return { ok: true, consumable: publicConsumable(row), ...(status === "needs_reorder" ? { reorder: reorderPayload(row) } : {}), status_code: 201 };
}

// PATCH /api/consumables/:id { action: "use" | "set_stock" | "pause" | "resume", by?, current_stock?, ... settings }
export async function patchConsumable(env, { memberKey, id, body }) {
  if (!/^con_[a-f0-9]{32}$/.test(String(id || ""))) return { error: "bad_id", status: 400 };
  const row = await env.DB.prepare("SELECT * FROM ckw_consumables WHERE id = ? AND user_id = ?").bind(id, memberKey).first();
  if (!row) return { error: "not_found", status: 404 };
  const b = body || {};
  const action = typeof b.action === "string" ? b.action : "use";
  let stock = Number(row.current_stock), status = row.status;
  let thr = Number(row.reorder_threshold);
  if (b.reorder_threshold !== undefined) { if (!intIn(b.reorder_threshold, 0, 100)) return { error: "bad_reorder_threshold", status: 400 }; thr = b.reorder_threshold; }
  let rq = Number(row.reorder_qty);
  if (b.reorder_qty !== undefined) { if (!intIn(b.reorder_qty, 1, 100)) return { error: "bad_reorder_qty", status: 400 }; rq = b.reorder_qty; }
  let auto = Number(row.auto_prompt_reorder);
  if (b.auto_prompt_reorder !== undefined) auto = b.auto_prompt_reorder ? 1 : 0;
  if (action === "use") {
    const by = b.by === undefined ? 1 : b.by;
    if (!intIn(by, 1, 100)) return { error: "bad_by", status: 400 };
    stock = Math.max(0, stock - by);
  } else if (action === "set_stock") {
    if (!intIn(b.current_stock, 0, 1000)) return { error: "bad_current_stock", status: 400 };
    stock = b.current_stock;
  } else if (action === "pause") status = "paused";
  else if (action === "resume") status = "active";
  else return { error: "bad_action", status: 400 };
  if (status !== "paused") status = stock <= thr ? "needs_reorder" : "active";
  await env.DB.prepare("UPDATE ckw_consumables SET current_stock = ?, reorder_threshold = ?, reorder_qty = ?, auto_prompt_reorder = ?, status = ?, updated_at = ? WHERE id = ? AND user_id = ?")
    .bind(stock, thr, rq, auto, status, nowIso(), id, memberKey).run();
  const out = await env.DB.prepare("SELECT * FROM ckw_consumables WHERE id = ?").bind(id).first();
  const res = { ok: true, consumable: publicConsumable(out), needs_reorder: status === "needs_reorder" };
  if (status === "needs_reorder" && auto) res.reorder = reorderPayload(out);
  return res;
}
