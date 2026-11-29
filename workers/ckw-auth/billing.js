// Clover Kingdom Membership billing helpers for ckw-auth.
// Checkout, Customer Portal, and Stripe webhooks. No secret values live here.
// Live charges are refused unless STRIPE_LIVE_CHARGES === "1" and the key is live.
// Sessions stay 24h (handled by the auth worker, not here).

export const PAID_STATUSES = new Set(["active", "trialing"]);
export const KNOWN_STATUSES = new Set([
  "none", "active", "trialing", "past_due", "canceled", "unpaid",
  "incomplete", "incomplete_expired", "paused",
]);

export function isPaidStatus(status) {
  return PAID_STATUSES.has(status);
}

export function webverseAllowed(isOwner, status) {
  return !!isOwner || isPaidStatus(status);
}

export function normalizeStatus(stripeStatus) {
  if (!stripeStatus) return "none";
  if (stripeStatus === "cancelled") return "canceled";
  return KNOWN_STATUSES.has(stripeStatus) ? stripeStatus : "none";
}

export function stripeMode(secret) {
  if (!secret || typeof secret !== "string") return null;
  if (secret.startsWith("sk_test_") || secret.startsWith("rk_test_")) return "test";
  if (secret.startsWith("sk_live_") || secret.startsWith("rk_live_")) return "live";
  return "unknown";
}

// Live catalog price is never enough to charge. Test keys may charge test cards.
// A live key can create a Checkout Session only when STRIPE_LIVE_CHARGES is "1".
export function chargesAllowed(env) {
  const mode = stripeMode(env && env.STRIPE_SECRET_KEY);
  if (mode === "test") return true;
  if (mode === "live") return (env && env.STRIPE_LIVE_CHARGES) === "1";
  return false;
}

export function checkoutRedirectOk(url) {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "checkout.stripe.com" || u.hostname.endsWith(".stripe.com"));
  } catch (_) {
    return false;
  }
}

export function portalRedirectOk(url) {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "billing.stripe.com" || u.hostname.endsWith(".stripe.com"));
  } catch (_) {
    return false;
  }
}

export function safeReturnTo(value) {
  if (value === "/classic/" || value === "/classic") return "/classic/";
  return "/";
}

export function membershipView(row, isOwner) {
  const status = normalizeStatus(row && row.status);
  const paid = isPaidStatus(status);
  return {
    membershipStatus: status,
    membershipPaid: paid,
    webverse: webverseAllowed(isOwner, status),
  };
}

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacSha256Hex(secret, payload) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return hex(sig);
}

function timingSafeEqualHex(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// Stripe-Signature: t=timestamp,v1=hex. Reject if the timestamp is older than 5 minutes.
export async function verifyStripeSignature(secret, payload, header, nowSec = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof payload !== "string" || !header) return { ok: false, error: "missing" };
  const parts = {};
  String(header).split(",").forEach((item) => {
    const i = item.indexOf("=");
    if (i < 1) return;
    const k = item.slice(0, i).trim();
    const v = item.slice(i + 1).trim();
    if (!k || !v) return;
    (parts[k] || (parts[k] = [])).push(v);
  });
  const t = Number(parts.t && parts.t[0]);
  if (!Number.isFinite(t) || Math.abs(nowSec - t) > 300) return { ok: false, error: "timestamp" };
  const expected = await hmacSha256Hex(secret, t + "." + payload);
  const candidates = parts.v1 || [];
  let match = false;
  for (const c of candidates) {
    if (timingSafeEqualHex(expected, c)) match = true;
  }
  return match ? { ok: true } : { ok: false, error: "signature" };
}

export function formBody(obj, prefix, out = new URLSearchParams()) {
  Object.entries(obj || {}).forEach(([k, v]) => {
    if (v === undefined || v === null) return;
    const key = prefix ? prefix + "[" + k + "]" : k;
    if (Array.isArray(v)) {
      v.forEach((item, i) => {
        if (item && typeof item === "object") formBody(item, key + "[" + i + "]", out);
        else out.append(key + "[" + i + "]", String(item));
      });
    } else if (typeof v === "object") formBody(v, key, out);
    else out.append(key, String(v));
  });
  return out;
}

export async function stripeRequest(env, method, path, params) {
  const secret = env && env.STRIPE_SECRET_KEY;
  if (!secret) return { error: "missing_stripe_key", status: 503 };
  const url = "https://api.stripe.com" + path;
  const headers = {
    Authorization: "Bearer " + secret,
    "Stripe-Version": "2026-11-18.endive",
  };
  const init = { method, headers };
  if (params && method !== "GET") {
    headers["Content-Type"] = "application/x-www-form-urlencoded";
    init.body = formBody(params).toString();
  }
  const res = await fetch(url, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return { error: "stripe_error", status: res.status, data };
  return { data };
}

export async function membershipRow(env, memberKey) {
  try {
    return await env.DB.prepare(
      "SELECT member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end FROM member_billing WHERE member_key = ?"
    ).bind(memberKey).first();
  } catch (_) {
    return null;
  }
}

export async function membershipByCustomer(env, customerId) {
  if (!customerId) return null;
  try {
    return await env.DB.prepare(
      "SELECT member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end FROM member_billing WHERE stripe_customer_id = ?"
    ).bind(customerId).first();
  } catch (_) {
    return null;
  }
}

export async function upsertBilling(env, fields) {
  const memberKey = fields.member_key;
  if (!memberKey) return { error: "missing_member" };
  const status = normalizeStatus(fields.status);
  const t = new Date().toISOString();
  await env.DB.prepare(
    "INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at) " +
    "VALUES (?, ?, ?, ?, ?, ?, ?, ?) " +
    "ON CONFLICT(member_key) DO UPDATE SET " +
    "stripe_customer_id = COALESCE(excluded.stripe_customer_id, member_billing.stripe_customer_id), " +
    "stripe_subscription_id = COALESCE(excluded.stripe_subscription_id, member_billing.stripe_subscription_id), " +
    "status = excluded.status, " +
    "price_id = COALESCE(excluded.price_id, member_billing.price_id), " +
    "current_period_end = COALESCE(excluded.current_period_end, member_billing.current_period_end), " +
    "updated_at = excluded.updated_at"
  ).bind(
    memberKey,
    fields.stripe_customer_id || null,
    fields.stripe_subscription_id || null,
    status,
    fields.price_id || null,
    fields.current_period_end || null,
    t,
    t
  ).run();
  return { ok: true, status };
}

export async function recordStripeEvent(env, eventId, type) {
  if (!eventId) return { fresh: false };
  const t = new Date().toISOString();
  const result = await env.DB.prepare(
    "INSERT OR IGNORE INTO stripe_events (event_id, type, processed_at) VALUES (?, ?, ?)"
  ).bind(eventId, type || "", t).run();
  const changes = result && result.meta ? result.meta.changes : (result && result.changes);
  return { fresh: Number(changes || 0) > 0 };
}

function periodEnd(obj) {
  const sec = obj && (obj.current_period_end || (obj.items && obj.items.data && obj.items.data[0] && obj.items.data[0].current_period_end));
  if (!sec) return null;
  return new Date(Number(sec) * 1000).toISOString();
}

function priceIdOf(sub) {
  return (sub && sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].price && sub.items.data[0].price.id)
    || (sub && sub.plan && sub.plan.id)
    || null;
}

function memberKeyFrom(obj) {
  const meta = (obj && obj.metadata && obj.metadata.member_key) || "";
  if (meta && typeof meta === "string") return meta;
  const ref = obj && obj.client_reference_id;
  if (ref && typeof ref === "string") return ref;
  return "";
}

async function billingFromSubscription(env, sub, memberKey, request) {
  const key = memberKey || memberKeyFrom(sub);
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer && sub.customer.id);
  return upsertBilling(env, {
    member_key: key,
    stripe_customer_id: customer || null,
    stripe_subscription_id: sub.id || null,
    status: sub.status,
    price_id: priceIdOf(sub),
    current_period_end: periodEnd(sub),
  });
}

export async function fulfillCheckoutSession(env, session, request = stripeRequest) {
  if (!session || session.mode !== "subscription") return { skipped: "not_subscription" };
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return { skipped: "unpaid", payment_status: session.payment_status };
  }
  const memberKey = memberKeyFrom(session);
  if (!memberKey) return { error: "missing_member_key" };
  let sub = session.subscription;
  if (typeof sub === "string") {
    const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(sub));
    if (got.error) return got;
    sub = got.data;
  }
  if (!sub || !sub.id) {
    return upsertBilling(env, {
      member_key: memberKey,
      stripe_customer_id: typeof session.customer === "string" ? session.customer : null,
      stripe_subscription_id: typeof session.subscription === "string" ? session.subscription : null,
      status: "active",
    });
  }
  return billingFromSubscription(env, sub, memberKey, request);
}

export async function applySubscriptionEvent(env, sub, request = stripeRequest) {
  if (!sub || !sub.id) return { error: "missing_subscription" };
  let memberKey = memberKeyFrom(sub);
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer && sub.customer.id);
  if (!memberKey && customer) {
    const row = await membershipByCustomer(env, customer);
    if (row) memberKey = row.member_key;
  }
  if (!memberKey) return { error: "missing_member_key" };
  const status = sub.status === undefined && !sub.cancel_at_period_end ? "canceled" : sub.status;
  return billingFromSubscription(env, { ...sub, status: status || "canceled" }, memberKey, request);
}

export async function applyInvoiceEvent(env, invoice, kind, request = stripeRequest) {
  const subId = typeof invoice.subscription === "string" ? invoice.subscription : (invoice.subscription && invoice.subscription.id);
  const customer = typeof invoice.customer === "string" ? invoice.customer : (invoice.customer && invoice.customer.id);
  let memberKey = memberKeyFrom(invoice);
  if (!memberKey && customer) {
    const row = await membershipByCustomer(env, customer);
    if (row) memberKey = row.member_key;
  }
  if (subId) {
    const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(subId));
    if (!got.error && got.data) return applySubscriptionEvent(env, got.data, request);
  }
  if (!memberKey) return { error: "missing_member_key" };
  const status = kind === "failed" ? "past_due" : "active";
  return upsertBilling(env, {
    member_key: memberKey,
    stripe_customer_id: customer || null,
    stripe_subscription_id: subId || null,
    status,
  });
}

export async function handleWebhook(env, rawBody, signatureHeader, request = stripeRequest, nowSec) {
  const verified = await verifyStripeSignature(env && env.STRIPE_WEBHOOK_SECRET, rawBody, signatureHeader, nowSec);
  if (!verified.ok) return { ok: false, status: 400, error: verified.error };
  let event;
  try { event = JSON.parse(rawBody); } catch (_) { return { ok: false, status: 400, error: "bad_json" }; }
  if (!event || typeof event !== "object" || !event.id) return { ok: false, status: 400, error: "bad_event" };
  const recorded = await recordStripeEvent(env, event.id, event.type || "");
  if (!recorded.fresh) return { ok: true, duplicate: true };
  const obj = event.data && event.data.object;
  let result = { skipped: "unhandled", type: event.type };
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    result = await fulfillCheckoutSession(env, obj, request);
  } else if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    const sub = event.type === "customer.subscription.deleted" ? { ...obj, status: "canceled" } : obj;
    result = await applySubscriptionEvent(env, sub, request);
  } else if (event.type === "invoice.payment_failed") {
    result = await applyInvoiceEvent(env, obj, "failed", request);
  } else if (event.type === "invoice.paid") {
    result = await applyInvoiceEvent(env, obj, "paid", request);
  }
  return { ok: true, type: event.type, result };
}

function randomLetters(n) {
  const a = "abcdefghijklmnopqrstuvwxyz";
  const buf = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (let i = 0; i < n; i++) s += a[buf[i] % 26];
  return s;
}

export async function createCheckout(env, member, opts = {}, request = stripeRequest) {
  if (!chargesAllowed(env)) {
    const mode = stripeMode(env && env.STRIPE_SECRET_KEY);
    if (!mode) return { error: "missing_stripe_key", status: 503 };
    return { error: "live_charges_disabled", status: 403 };
  }
  if (!env.STRIPE_PRICE_ID) return { error: "missing_price_id", status: 503 };
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "missing_member", status: 401 };
  const row = await membershipRow(env, memberKey);
  if (row && isPaidStatus(row.status)) return { error: "already_active", status: 409, customer: row.stripe_customer_id };
  const site = env.SITE_ORIGIN || "https://cloverkingdom.net";
  const returnTo = safeReturnTo(opts.returnTo);
  const successPath = returnTo === "/classic/" ? "/classic/?billing=success&session_id={CHECKOUT_SESSION_ID}" : "/?billing=success&session_id={CHECKOUT_SESSION_ID}";
  const cancelPath = returnTo === "/classic/" ? "/classic/?billing=cancel" : "/?billing=cancel";
  const params = {
    mode: "subscription",
    line_items: [{ price: env.STRIPE_PRICE_ID, quantity: 1 }],
    success_url: site + successPath,
    cancel_url: site + cancelPath,
    client_reference_id: String(memberKey).slice(0, 200),
    metadata: { member_key: memberKey },
    subscription_data: { metadata: { member_key: memberKey } },
    integration_identifier: "ckw-mem-" + randomLetters(8),
  };
  if (row && row.stripe_customer_id) params.customer = row.stripe_customer_id;
  const got = await request(env, "POST", "/v1/checkout/sessions", params);
  if (got.error) return { error: got.error, status: got.status || 502 };
  const url = got.data && got.data.url;
  if (!checkoutRedirectOk(url)) return { error: "bad_checkout_url", status: 502 };
  return { url };
}

export async function createPortal(env, member, opts = {}, request = stripeRequest) {
  if (!chargesAllowed(env)) {
    const mode = stripeMode(env && env.STRIPE_SECRET_KEY);
    if (!mode) return { error: "missing_stripe_key", status: 503 };
    return { error: "live_charges_disabled", status: 403 };
  }
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "missing_member", status: 401 };
  const row = await membershipRow(env, memberKey);
  if (!row || !row.stripe_customer_id) return { error: "no_customer", status: 404 };
  const site = env.SITE_ORIGIN || "https://cloverkingdom.net";
  const returnTo = safeReturnTo(opts.returnTo);
  const got = await request(env, "POST", "/v1/billing_portal/sessions", {
    customer: row.stripe_customer_id,
    return_url: site + (returnTo === "/classic/" ? "/classic/" : "/"),
  });
  if (got.error) return { error: got.error, status: got.status || 502 };
  const url = got.data && got.data.url;
  if (!portalRedirectOk(url)) return { error: "bad_portal_url", status: 502 };
  return { url };
}

export async function syncCheckoutSession(env, member, sessionId, request = stripeRequest) {
  if (!chargesAllowed(env) && stripeMode(env && env.STRIPE_SECRET_KEY) !== "live" && stripeMode(env && env.STRIPE_SECRET_KEY) !== "test") {
    if (!stripeMode(env && env.STRIPE_SECRET_KEY)) return { error: "missing_stripe_key", status: 503 };
  }
  if (!sessionId || typeof sessionId !== "string" || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
    return { error: "bad_session_id", status: 400 };
  }
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "missing_member", status: 401 };
  // Sync may run with a test key before live charges are enabled; retrieving a session is not a charge.
  if (!env.STRIPE_SECRET_KEY) return { error: "missing_stripe_key", status: 503 };
  const got = await request(env, "GET", "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
  if (got.error) return { error: got.error, status: got.status || 502 };
  const session = got.data;
  const key = memberKeyFrom(session);
  if (key !== memberKey) return { error: "session_mismatch", status: 403 };
  const result = await fulfillCheckoutSession(env, session, request);
  return { ok: true, result };
}
