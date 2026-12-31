import { issueSeatKeyForPaidCheckout, setLoginPaid, seatColumnsMissing } from "./seat-key.js";
// Clover Kingdom Membership billing helpers for ckw-auth.
// Checkout, Customer Portal, and Stripe webhooks. No secret values live here.
// Live charges are refused unless STRIPE_LIVE_CHARGES === "1" and the key is live.
// Sessions stay 24h (handled by the auth worker, not here).

import { aliasGroupResult, memberKeyHash, revocationStatus } from "./revoke-state.js";
import { isOwnerKey } from "./owner-keys.js";
import { guestLockStatus } from "./penalties.js";
import { cancelDuplicateSubscription, retryPendingCancels, revokeMember } from "./revoke.js";
import { recordPendingSale } from "./ess-pending-sale.js";
import { settleItemCheckout, refundItemCheckout } from "./checkout.js";
import { aikinPriceOk, aikinProductFor, admitFromStripeObject } from "./aikin-gate.js";
import { billingRowPaidNow, usdcMonthOver, isUsdcBillingRow } from "./usdc-month.js";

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

// Named secrets (preferred) plus a generic fallback:
//   STRIPE_SECRET_KEY_TEST / STRIPE_SECRET_KEY_LIVE / STRIPE_SECRET_KEY
//   STRIPE_WEBHOOK_SECRET_TEST / STRIPE_WEBHOOK_SECRET_LIVE / STRIPE_WEBHOOK_SECRET
//   STRIPE_PRICE_ID_TEST (required in test) / STRIPE_PRICE_ID (live, defaults to LIVE_PRICE_ID)
// Live catalog price is never used with a test key. Test keys may charge test cards.
// A live key can create a Checkout Session only when STRIPE_LIVE_CHARGES is "1".
export const LIVE_PRICE_ID = "price_1UgzW4Fk3QjSH3ekTmwqlaEs";

export function stripeSecret(env) {
  if (!env) return "";
  const live = env.STRIPE_SECRET_KEY_LIVE || "";
  const test = env.STRIPE_SECRET_KEY_TEST || "";
  const generic = env.STRIPE_SECRET_KEY || "";
  if ((env.STRIPE_LIVE_CHARGES) === "1") {
    if (stripeMode(live) === "live") return live;
    if (stripeMode(generic) === "live") return generic;
  }
  if (stripeMode(test) === "test") return test;
  if (stripeMode(generic) === "test") return generic;
  if (stripeMode(live) === "live") return live;
  if (stripeMode(generic) === "live") return generic;
  return test || live || generic || "";
}

export function chargesAllowed(env) {
  const mode = stripeMode(stripeSecret(env));
  if (mode === "test") return true;
  if (mode === "live") return (env && env.STRIPE_LIVE_CHARGES) === "1";
  return false;
}

export function stripeWebhookSecret(env) {
  if (!env) return "";
  const mode = stripeMode(stripeSecret(env));
  if (mode === "test" && env.STRIPE_WEBHOOK_SECRET_TEST) return env.STRIPE_WEBHOOK_SECRET_TEST;
  if (mode === "live" && env.STRIPE_WEBHOOK_SECRET_LIVE) return env.STRIPE_WEBHOOK_SECRET_LIVE;
  return env.STRIPE_WEBHOOK_SECRET || env.STRIPE_WEBHOOK_SECRET_TEST || env.STRIPE_WEBHOOK_SECRET_LIVE || "";
}

export function stripePriceId(env) {
  const mode = stripeMode(stripeSecret(env));
  if (mode === "test") {
    // Never fall back to the live catalog price in test mode.
    const named = env && env.STRIPE_PRICE_ID_TEST;
    if (named) return named;
    const generic = env && env.STRIPE_PRICE_ID;
    if (generic && generic !== LIVE_PRICE_ID) return generic;
    return "";
  }
  if (mode === "live") return (env && env.STRIPE_PRICE_ID) || LIVE_PRICE_ID;
  return "";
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
  const secret = stripeSecret(env);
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

// F4: billing status for ACCESS, resolved across the member's linked group (own key, canonical member, other
// aliases), the same group E1 uses for bans. Returns { row, failed, blocked }:
//   row      the paid billing row in the group if there is one, else the member's own row, else any row in the group
//   failed   the alias list or a billing read could not be read (callers answer retryable 503, never "public")
//   blocked  some key in the group is blocked (members.blocked): a blocked member never grants member tier
// A missing member_aliases table just means there are no links. A missing member_billing table means no billing.
export async function billingAcrossGroup(env, memberKey, opts = {}) {
  const group = await aliasGroupResult(env, memberKey);
  if (group.failed) return { row: null, failed: true, blocked: false };
  const keys = [memberKey, ...group.keys.filter((k) => k !== memberKey)];
  let blocked = false;
  for (const k of keys) {
    let m;
    try { m = await env.DB.prepare("SELECT blocked FROM members WHERE discord_id = ?").bind(k).first(); }
    catch (_) { return { row: null, failed: true, blocked: false }; }
    if (m && m.blocked) blocked = true;
  }
  const rows = [];
  for (const k of keys) {
    try {
      const r = await env.DB.prepare(
        "SELECT member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end FROM member_billing WHERE member_key = ?"
      ).bind(k).first();
      if (r) rows.push(r);
    } catch (err) {
      const msg = String((err && err.message) || err || "");
      if (/no such table/i.test(msg) && /member_billing/i.test(msg)) break; // no billing table: nothing paid
      return { row: null, failed: true, blocked };
    }
  }
  // Amber 2 backstop: a mixed owner/non-owner link grants nothing either way. Billing rows stored under a key of the
  // other class (owner vs non-owner) are not counted for access. The money checks (checkout "already active", BR14
  // duplicate) call this without the option, so they still see the whole group and a second $33 is still refused.
  const accessRows = opts.accessOnly
    ? rows.filter((r) => isOwnerKey(r.member_key) === isOwnerKey(memberKey))
    : rows;
  // USDC on Base (2026-12-31): a confirmed USDC payment is one month. Once its current_period_end has passed, that row
  // no longer counts as paid and reads as canceled. Stripe rows are never changed by this.
  const paid = accessRows.find((r) => billingRowPaidNow({ ...r, status: normalizeStatus(r.status) }));
  let own = accessRows.find((r) => r.member_key === memberKey);
  let row = paid || own || accessRows[0] || null;
  if (!paid && row && usdcMonthOver(row)) row = { ...row, status: "canceled" };
  return { row, failed: false, blocked };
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

export async function stripeEventSeen(env, eventId) {
  if (!eventId) return false;
  try {
    const row = await env.DB.prepare("SELECT event_id FROM stripe_events WHERE event_id = ?").bind(eventId).first();
    return !!(row && row.event_id);
  } catch (_) {
    return false;
  }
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

export function priceIdOf(sub) {
  return (sub && sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].price && sub.items.data[0].price.id)
    || (sub && sub.plan && sub.plan.id)
    || null;
}

// Member key for granting a tier comes only from server-written metadata.member_key
// or from our own member_billing customer map. Never from client_reference_id.
export function memberKeyFromMetadata(obj) {
  const meta = (obj && obj.metadata && obj.metadata.member_key) || "";
  if (meta && typeof meta === "string") return meta;
  return "";
}

export function expectedMembershipPriceId(env, livemode) {
  if (livemode === true) return (env && env.STRIPE_PRICE_ID) || LIVE_PRICE_ID;
  const named = env && env.STRIPE_PRICE_ID_TEST;
  if (named) return named;
  const generic = env && env.STRIPE_PRICE_ID;
  if (generic && generic !== LIVE_PRICE_ID) return generic;
  return "";
}

export function livemodeMatchesKey(env, livemode) {
  const mode = stripeMode(stripeSecret(env));
  if (livemode === true) return mode === "live";
  if (livemode === false) return mode === "test";
  return false;
}

export function priceMatchesMembership(env, priceId, livemode) {
  const expected = expectedMembershipPriceId(env, livemode);
  return !!priceId && !!expected && priceId === expected;
}

// Membership price check: the fixed catalog price, or (AIKin gate, schema 0039) the approved applicant's own quoted price.
export async function membershipPriceOk(env, sub, livemode) {
  if (priceMatchesMembership(env, priceIdOf(sub), livemode)) return true;
  return await aikinPriceOk(env, sub, livemode);
}

// AIKin admission after a paid grant. Idempotent; fail-safe (a later subscription event or the success-page sync retries it).
async function aikinAdmitAfterGrant(env, sub) {
  if (!sub || !sub.metadata || sub.metadata.aikin_gate !== "1") return null;
  try { return await admitFromStripeObject(env, sub); }
  catch (err) { console.error("[aikin][admit] not recorded yet: " + String((err && err.message) || err).slice(0, 120)); return { error: "aikin_admit_failed" }; }
}

function isRetryable(result) {
  if (!result || !result.error) return false;
  const status = Number(result.status || 0);
  if (status >= 500) return true;
  if (status && status < 500) return false;
  // Errors with no status (lookup/db failures) are retried.
  return true;
}

// F2: how long an event naming an unknown member stays retryable (72 hours).
export const UNKNOWN_MEMBER_RETRY_WINDOW_SEC = 72 * 3600;

// F2: append-only owner-review record (audit_log, never deleted) for an event that named a member with no row and is
// past the retry window. Best effort: a failed write is logged, the 400 answer is unchanged.
async function recordUnknownMemberReview(env, detail) {
  try {
    await env.DB.prepare("INSERT INTO audit_log (at, actor_discord_id, action, detail) VALUES (?, ?, ?, ?)")
      .bind(new Date().toISOString(), "stripe", "billing_unknown_member_review", JSON.stringify(detail)).run();
  } catch (err) {
    console.error("[billing][unknown-member] could not write the owner-review audit row: " + String((err && err.message) || err).slice(0, 120));
  }
}

async function billingFromSubscription(env, sub, memberKey, request, livemode, eventCreated) {
  const key = memberKey || memberKeyFromMetadata(sub);
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer && sub.customer.id);
  const status = normalizeStatus(sub.status);
  if (isPaidStatus(status) && !(await membershipPriceOk(env, sub, livemode))) {
    return { skipped: "wrong_price", price_id: priceIdOf(sub) };
  }
  if (!key) return { error: "missing_member_key", status: 400, reject: true };
  // WH8 (b), (c): an event that names a member we do not have, or a Stripe customer already mapped to a different
  // member, can never succeed. It is a 400 (recorded, so Stripe stops retrying), not a handler 500 from a
  // database constraint. A failed lookup is a genuine transient failure and stays retryable (503).
  let known;
  try { known = await env.DB.prepare("SELECT 1 AS ok FROM members WHERE discord_id = ?").bind(key).first(); }
  catch (_) { return { error: "member_lookup_failed", status: 503 }; }
  if (!known) {
    // F2: the member row may simply not exist YET (for example the member signed up after the payment, or the
    // row is written by a later step). A permanent 400 would lose the grant. So while the event is younger than
    // UNKNOWN_MEMBER_RETRY_WINDOW_SEC (72h, inside Stripe's 3-day retry window) answer a retryable 503: the event
    // is not recorded and Stripe redelivers it. Past that window answer 400, record the event, and write an
    // append-only owner-review row in audit_log (action billing_unknown_member_review). An event with no usable
    // created time is treated as old (400 + review) so Stripe never retries forever.
    const created = Number(eventCreated);
    const ageSec = Number.isFinite(created) && created > 0 ? Math.floor(Date.now() / 1000) - created : Infinity;
    if (ageSec < UNKNOWN_MEMBER_RETRY_WINDOW_SEC) {
      console.error("[billing][unknown-member] subscription event names a member with no row yet; retryable 503 (within 72h). subscription=" + String(sub.id || "").slice(0, 60));
      return { error: "unknown_member_retry", status: 503 };
    }
    await recordUnknownMemberReview(env, { memberKey: key, subscriptionId: sub.id, customer, eventCreated: Number.isFinite(created) ? created : null });
    console.error("[billing][unknown-member] subscription event names a member that does not exist, older than 72h; rejected 400 and logged for owner review. subscription=" + String(sub.id || "").slice(0, 60));
    return { error: "unknown_member", status: 400, reject: true };
  }
  if (customer) {
    let owner;
    try { owner = await membershipByCustomer(env, customer); }
    catch (_) { return { error: "member_lookup_failed", status: 503 }; }
    if (owner && owner.member_key && owner.member_key !== key) {
      console.error("[billing][customer-conflict] Stripe customer " + String(customer).slice(0, 60) + " is already mapped to a different member; rejected 400. subscription=" + String(sub.id || "").slice(0, 60));
      return { error: "customer_conflict", status: 400, reject: true };
    }
  }
  if (isPaidStatus(status)) {
    const rev = await revocationStatus(env, key);
    // B1: a check that failed (log unreadable) is not a revocation. 503 is retryable, so the event is not
    // recorded as handled and Stripe delivers it again.
    if (rev.failed) return { error: "revocation_check_unavailable", status: 503 };
    if (rev.revoked) {
      // E3: a revoked member who completes a checkout opened earlier gets no access (right), but the new Stripe
      // subscription would stay active and renew. Cancel it the same way as a BR14 duplicate (cancel, not refund)
      // and record it for owner review in stripe_duplicate_subs (kept_subscription_id = "revoked_member").
      if (sub.id) {
        const keyHash = await memberKeyHash(key);
        const dup = await cancelDuplicateSubscription(env, { memberKey: key, keptId: "revoked_member", dupId: sub.id, customer }, request);
        console.error("[billing][revoked-member-sub] member_hash=" + keyHash + " subscription=" + sub.id +
          " cancel=" + (dup.pending ? "pending (" + String(dup.stripe.error || dup.stripe.skipped || "pending").slice(0, 60) + ")" : "done") +
          " recorded=" + dup.recorded + ". Access not granted. NO refund issued: owner to review.");
        if (dup.pending && !dup.recorded) return { error: "revoked_cancel_unrecorded", status: 503 };
        return { error: "revoked", status: 403, canceled: !dup.pending, cancelPending: dup.pending };
      }
      return { error: "revoked", status: 403 };
    }
  }
  // BR14: the member already has a tracked subscription. A paid subscription with a different id is a duplicate:
  // keep the original, cancel the newer one, never overwrite. An event about another subscription that is not paid
  // (for example the "deleted" that follows our own cancel) must not touch the tracked row either.
  if (sub.id) {
    // G1: the tracked subscription may sit under a linked key (billing on the main member, the event names an alias,
    // or the reverse). Look across the linked group, the same way F4 does for access. A group read that fails is a
    // retryable 503 (nothing granted, nothing canceled), never "no tracked subscription".
    const grp = await billingAcrossGroup(env, key);
    if (grp.failed) return { error: "alias_group_unavailable", status: 503 };
    const tracked = grp.row;
    if (tracked && isPaidStatus(normalizeStatus(tracked.status)) && tracked.stripe_subscription_id && tracked.stripe_subscription_id !== sub.id) {
      if (!isPaidStatus(status)) return { skipped: "other_subscription", tracked: tracked.stripe_subscription_id, subscription: sub.id };
      // Only a subscription that is still live on Stripe makes the new one a duplicate. A dead tracked one is replaced.
      // A USDC month ("usdc:...") is not a Stripe subscription: a paid Stripe subscription replaces it.
      const cur = isUsdcBillingRow(tracked) ? { error: "usdc_month", status: 404 } : await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(tracked.stripe_subscription_id));
      if (cur.error && cur.status !== 404) return { error: "subscription_lookup_failed", status: 503 };
      const curStatus = cur.error ? "canceled" : normalizeStatus(cur.data && cur.data.status);
      if (isPaidStatus(curStatus)) {
        const keyHash = await memberKeyHash(key);
        const dup = await cancelDuplicateSubscription(env, { memberKey: key, keptId: tracked.stripe_subscription_id, dupId: sub.id, customer }, request);
        console.error("[billing][duplicate-sub] member_hash=" + keyHash + " kept=" + tracked.stripe_subscription_id + " duplicate=" + sub.id +
          " cancel=" + (dup.pending ? "pending (" + String(dup.stripe.error || dup.stripe.skipped || "pending").slice(0, 60) + ")" : "done") +
          " recorded=" + dup.recorded + ". Member_billing not overwritten. NO refund issued: owner to review.");
        // Unrecorded and not canceled: nothing remembers the duplicate, so answer 503 and let Stripe deliver it again.
        if (dup.pending && !dup.recorded) return { error: "duplicate_cancel_unrecorded", status: 503 };
        return { skipped: "duplicate_subscription", kept: tracked.stripe_subscription_id, duplicate: sub.id, cancelPending: dup.pending };
      }
    }
  }
  return upsertBilling(env, {
    member_key: key,
    stripe_customer_id: customer || null,
    stripe_subscription_id: sub.id || null,
    status: sub.status,
    price_id: priceIdOf(sub),
    current_period_end: periodEnd(sub),
  });
}

export async function fulfillCheckoutSession(env, session, request = stripeRequest, livemode, eventCreated) {
  if (!session || session.mode !== "subscription") return { skipped: "not_subscription" };
  if (session.payment_status !== "paid" && session.payment_status !== "no_payment_required") {
    return { skipped: "unpaid", payment_status: session.payment_status };
  }
  let memberKey = memberKeyFromMetadata(session);
  const customer = typeof session.customer === "string" ? session.customer : (session.customer && session.customer.id);
  if (!memberKey && customer) {
    const row = await membershipByCustomer(env, customer);
    if (row) memberKey = row.member_key;
  }
  // Do not fall back to client_reference_id (BR7 / WH9).
  if (!memberKey) return { skipped: "missing_member_key" };
  let sub = session.subscription;
  if (typeof sub === "string") {
    const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(sub));
    if (got.error || !got.data) return { error: got.error || "subscription_lookup_failed", status: got.status >= 500 ? got.status : 503 };
    sub = got.data;
  }
  if (typeof sub !== "object" || !sub || !sub.id) {
    // Never grant on a missing subscription (fail closed).
    return { error: "missing_subscription", status: 503 };
  }
  if (isPaidStatus(normalizeStatus(sub.status)) && !(await membershipPriceOk(env, sub, livemode))) {
    return { skipped: "wrong_price", price_id: priceIdOf(sub) };
  }
  const res = await billingFromSubscription(env, sub, memberKey, request, livemode, eventCreated);
  // Webverse Phase 1 (2026-12-12): after the $33 grant lands, issue the seat key on the login row (one key per row,
  // deterministic per checkout session, so webhook + success-page sync never make two). Billing stays the money truth:
  // only a transient login-row read failure makes Stripe retry; a missing SEAT_KEY_SECRET or migration 0010 is logged.
  if (res && !res.error && !res.skipped && !res.reject) {
    const sk = await seatKeyAfterGrant(env, session, sub);
    if (sk && sk.retry) return { error: sk.error, status: 503 };
    const aikin = await aikinAdmitAfterGrant(env, { ...sub, status: normalizeStatus(sub.status) });
    return aikin ? { ...res, seatKey: sk, aikin } : { ...res, seatKey: sk };
  }
  return res;
}

async function seatKeyAfterGrant(env, session, sub) {
  let sk;
  try { sk = await issueSeatKeyForPaidCheckout(env, session, { subscription: sub }); }
  catch (e) {
    if (seatColumnsMissing(e)) return { skipped: "seat_key_columns_missing" };
    return { error: "seat_key_issue_failed", retry: true };
  }
  if (sk && sk.error === "login_row_unavailable") return { ...sk, retry: true };
  if (sk && sk.error) console.error("[billing][seat-key] not issued: " + String(sk.error).slice(0, 60));
  return sk;
}

// The login row's paid flag follows the member's tracked billing row (BR14: a canceled duplicate subscription never
// turns paid off while the original stays active). Never fatal for the billing event.
async function syncLoginPaid(env, memberKey) {
  try {
    const row = await membershipRow(env, memberKey);
    return await setLoginPaid(env, memberKey, row && row.status);
  } catch (e) {
    if (seatColumnsMissing(e)) return { skipped: "seat_key_columns_missing" };
    console.error("[billing][seat-key] paid flag not synced");
    return { error: "paid_flag_sync_failed" };
  }
}

export async function applySubscriptionEvent(env, sub, request = stripeRequest, livemode, eventCreated) {
  if (!sub || !sub.id) return { error: "missing_subscription", status: 503 };
  let memberKey = memberKeyFromMetadata(sub);
  const customer = typeof sub.customer === "string" ? sub.customer : (sub.customer && sub.customer.id);
  if (!memberKey && customer) {
    const row = await membershipByCustomer(env, customer);
    if (row) memberKey = row.member_key;
  }
  const status = sub.status === undefined ? "canceled" : normalizeStatus(sub.status);
  if (isPaidStatus(status) && !(await membershipPriceOk(env, sub, livemode))) {
    return { skipped: "wrong_price", price_id: priceIdOf(sub) };
  }
  if (!memberKey) return { skipped: "missing_member_key" };
  const res = await billingFromSubscription(env, { ...sub, status }, memberKey, request, livemode, eventCreated);
  if (res && !res.error && !res.reject) await syncLoginPaid(env, memberKey);
  if (res && !res.error && !res.reject && !res.skipped && isPaidStatus(status)) await aikinAdmitAfterGrant(env, { ...sub, status });
  return res;
}


export function invoiceSubscriptionId(invoice) {
  if (!invoice || typeof invoice !== "object") return "";
  if (typeof invoice.subscription === "string") return invoice.subscription;
  if (invoice.subscription && typeof invoice.subscription.id === "string") return invoice.subscription.id;
  const parentSub = invoice.parent && invoice.parent.subscription_details && invoice.parent.subscription_details.subscription;
  if (typeof parentSub === "string") return parentSub;
  if (parentSub && typeof parentSub.id === "string") return parentSub.id;
  const lines = (invoice.lines && invoice.lines.data) || [];
  for (const line of lines) {
    const d = line && line.parent && line.parent.subscription_item_details && line.parent.subscription_item_details.subscription;
    if (typeof d === "string") return d;
    if (d && typeof d.id === "string") return d.id;
    if (typeof line.subscription === "string") return line.subscription;
  }
  return "";
}

export async function applyInvoiceEvent(env, invoice, kind, request = stripeRequest, livemode, eventCreated) {
  const subId = invoiceSubscriptionId(invoice);
  const customer = typeof invoice.customer === "string" ? invoice.customer : (invoice.customer && invoice.customer.id);
  // invoice.paid never grants without a successful subscription lookup (WH7, WH13).
  if (kind === "paid") {
    if (!subId) return { error: "missing_subscription", status: 503 };
    const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(subId));
    if (got.error || !got.data) return { error: got.error || "subscription_lookup_failed", status: 503 };
    return applySubscriptionEvent(env, got.data, request, livemode, eventCreated);
  }
  // payment_failed: fail closed on a missing/failed lookup rather than inventing a row.
  if (!subId) {
    if (!customer) return { skipped: "missing_subscription" };
    const row = await membershipByCustomer(env, customer);
    if (!row) return { skipped: "missing_member_key" };
    return upsertBilling(env, { member_key: row.member_key, stripe_customer_id: customer, status: "past_due" });
  }
  const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(subId));
  if (got.error || !got.data) return { error: got.error || "subscription_lookup_failed", status: 503 };
  return applySubscriptionEvent(env, got.data, request, livemode, eventCreated);
}

function chargeCustomer(obj) {
  return (obj && (typeof obj.customer === "string" ? obj.customer : (obj.customer && obj.customer.id))) || "";
}

// A refund revokes only when the charge is fully refunded. charge.refunded also fires for partial refunds.
export function isFullRefund(charge) {
  if (!charge || typeof charge !== "object") return false;
  if (charge.refunded === true) return true;
  const amount = Number(charge.amount);
  const refunded = Number(charge.amount_refunded);
  return Number.isFinite(amount) && amount > 0 && Number.isFinite(refunded) && refunded >= amount;
}

function isDisputeEvent(type, obj) {
  return (obj && obj.object === "dispute") || /^(charge\.)?dispute\./.test(String(type || ""));
}

// Refund and dispute events.
//  - A Stripe Dispute object carries only a charge id (string), no customer and no member metadata.
//    We retrieve the charge to get its customer. A failed lookup is retryable (503), never a silent skip.
//  - A refund event's object is the Charge itself (customer is on it). Only a full refund revokes.
//  - The member is found from the stored customer mapping (member_billing), or server-written metadata.
//  - Revoking goes through the same path as the owner's conduct revoke: a revocation row, ended sessions,
//    and a Stripe subscription cancel. A later subscription.updated or invoice.paid cannot grant again.
//  - The owner is never revoked by a refund (the first live $33 test is refunded by the owner).
// Knight A1: a refund or dispute that revokes nobody is answered 200 (so Stripe does not retry forever),
// but it is logged loudly so a human can follow up. Ids only, never keys or customer data beyond the Stripe ids.
export function logRevokeMiss(reason, opts = {}, extra = {}) {
  const parts = ["[billing][revoke-miss]", "reason=" + reason, "event=" + (opts.eventId || "unknown"), "type=" + (opts.eventType || "unknown")];
  for (const [k, v] of Object.entries(extra)) if (v) parts.push(k + "=" + String(v).slice(0, 80));
  console.error(parts.join(" "));
}

export async function revokeFromStripeObject(env, type, obj, request = stripeRequest, opts = {}) {
  // Owner skip covers all three owner keys (Discord, email, GitHub) through the shared isOwnerKey list, and does not
  // depend on the caller passing it.
  const isOwner = typeof opts.isOwner === "function" ? opts.isOwner : isOwnerKey;
  const dispute = isDisputeEvent(type, obj);
  let charge = obj;
  if (dispute) {
    if (obj && obj.charge && typeof obj.charge === "object") {
      charge = obj.charge;
    } else if (obj && typeof obj.charge === "string" && obj.charge) {
      const got = await request(env, "GET", "/v1/charges/" + encodeURIComponent(obj.charge));
      if (got.error) {
        if (got.status === 404) {
          logRevokeMiss("charge_not_found", opts, { charge: obj.charge, dispute: obj && obj.id });
          return { skipped: "charge_not_found" };
        }
        return { error: "charge_lookup_failed", status: 503 };
      }
      if (!got.data || !got.data.id) return { error: "charge_lookup_failed", status: 503 };
      charge = got.data;
    } else {
      logRevokeMiss("missing_charge", opts, { dispute: obj && obj.id });
      return { skipped: "missing_charge" };
    }
  } else if (!isFullRefund(obj)) {
    return { skipped: "partial_refund" };
  }
  const customer = chargeCustomer(charge);
  const metaKey = memberKeyFromMetadata(charge);
  // Amber (refund/dispute owner skip): resolve the member from the CUSTOMER mapping first, then the metadata.
  // A failed customer lookup is a retryable 503, never "unmapped".
  let custKey = "";
  if (customer) {
    try {
      const row = await env.DB.prepare(
        "SELECT member_key FROM member_billing WHERE stripe_customer_id = ?"
      ).bind(customer).first();
      if (row && row.member_key) custKey = row.member_key;
    } catch (_) {
      return { error: "member_lookup_failed", status: 503 };
    }
  }
  const memberKey = custKey || metaKey;
  if (metaKey && custKey && metaKey !== custKey) {
    // Metadata and customer disagree: the customer mapping decides. Append-only owner-review row.
    await recordRefundMismatchReview(env, { event: opts.eventId, type, charge: charge && charge.id, customer, metadataMember: metaKey, customerMember: custKey });
    console.error("[billing][refund-mismatch] charge metadata and customer mapping name different members; customer mapping used. charge=" + String((charge && charge.id) || "").slice(0, 60));
  }
  if (!memberKey) {
    logRevokeMiss(customer ? "unmapped_customer" : "charge_without_customer", opts, { charge: charge && charge.id, customer });
    return { skipped: "missing_member_key" };
  }
  // Skip only when the customer maps to an owner key, or it is unmapped and the metadata names an owner.
  // No billing row is written here (the old code wrote the charge's customer onto the owner's row and canceled it).
  if (isOwner(memberKey)) {
    return { skipped: "owner_exempt" };
  }
  const ref = (charge && charge.id) || (obj && obj.id) || "unknown";
  const out = await revokeMember(env, memberKey, {
    reason: "stripe:" + String(type || "event") + ":" + String(ref).slice(0, 80),
    byKey: "system:stripe",
    request,
    dedupeReason: true,
  });
  return { ...out, revokedBy: "stripe" };
}

// Amber: append-only owner-review record when a refund/dispute charge's metadata and its customer mapping name
// different members. Best effort: a failed write is logged, the revoke decision is unchanged.
async function recordRefundMismatchReview(env, detail) {
  try {
    await env.DB.prepare("INSERT INTO audit_log (at, actor_discord_id, action, detail) VALUES (?, ?, ?, ?)")
      .bind(new Date().toISOString(), "stripe", "billing_refund_member_mismatch_review", JSON.stringify(detail)).run();
  } catch (err) {
    console.error("[billing][refund-mismatch] could not write the owner-review audit row: " + String((err && err.message) || err).slice(0, 120));
  }
}

const HANDLED_EVENT_TYPES = new Set([
  "checkout.session.completed", "checkout.session.async_payment_succeeded",
  "customer.subscription.created", "customer.subscription.updated", "customer.subscription.deleted",
  "invoice.payment_failed", "invoice.paid", "invoice.payment_succeeded",
  "charge.refunded", "charge.dispute.created", "dispute.created",
]);

export async function handleWebhook(env, rawBody, signatureHeader, request = stripeRequest, nowSec, opts = {}) {
  const verified = await verifyStripeSignature(stripeWebhookSecret(env), rawBody, signatureHeader, nowSec);
  if (!verified.ok) return { ok: false, status: 400, error: verified.error };
  let event;
  try { event = JSON.parse(rawBody); } catch (_) { return { ok: false, status: 400, error: "bad_json" }; }
  if (!event || typeof event !== "object" || !event.id) return { ok: false, status: 400, error: "bad_event" };
  // WH8: we have no Stripe Connect. An event for a connected account (top-level `account`, or one on the object)
  // is not ours: refuse it. Malformed events are a 400, not a handler 500.
  if (typeof event.type !== "string" || !event.type) return { ok: false, status: 400, error: "bad_event" };
  const objIn = event.data && event.data.object;
  const hasAccount = (v) => v !== undefined && v !== null && v !== "";
  if (hasAccount(event.account) || (objIn && typeof objIn === "object" && hasAccount(objIn.account))) {
    console.error("[billing][connect] refused event " + String(event.id).slice(0, 60) + " (" + event.type.slice(0, 60) + "): connected-account events are not accepted");
    return { ok: false, status: 400, error: "connected_account_event" };
  }
  if (HANDLED_EVENT_TYPES.has(event.type) && (!objIn || typeof objIn !== "object" || Array.isArray(objIn))) {
    return { ok: false, status: 400, error: "bad_event" };
  }
  if (!livemodeMatchesKey(env, event.livemode)) return { ok: false, status: 400, error: "livemode_mismatch" };
  // Retry any Stripe cancel that failed earlier (best effort; never changes this event's outcome).
  try { await retryPendingCancels(env, request); } catch (_) { /* ignore */ }
  // WH11: only record the event id after the work succeeds, so Stripe can retry a 5xx.
  if (await stripeEventSeen(env, event.id)) {
    // Essence pending-sale hook (ess-pending-sale.js, migration 0027): idempotent, so a redelivery can fill a row
    // that failed to write the first time. Never changes the duplicate answer. Never throws.
    try { await recordPendingSale(env, event); } catch (_) { /* fail-safe */ }
    // Member item checkout (checkout.js, schema update 0029): idempotent, fills an order a first delivery failed to settle.
    try { await settleItemCheckout(env, event); } catch (_) { /* fail-safe */ }
    return { ok: true, duplicate: true, type: event.type };
  }
  const obj = event.data && event.data.object;
  const livemode = event.livemode;
  let result = { skipped: "unhandled", type: event.type };
  try {
    if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
      // One-time paid offers (mode payment + metadata.offer_id) grant offer_entitlements.
      // Membership stays on the subscription path below.
      if (obj && obj.mode === "payment") {
        const offers = await import("./offers.js");
        result = await offers.fulfillPaidOfferCheckout(env, obj);
      } else {
        result = await fulfillCheckoutSession(env, obj, request, livemode, event.created);
      }
    } else if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated") {
      const id = obj && obj.id;
      if (!id) return { ok: false, status: 503, error: "missing_subscription", type: event.type };
      const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(id));
      if (got.error || !got.data) return { ok: false, status: 503, error: "subscription_lookup_failed", type: event.type };
      result = await applySubscriptionEvent(env, got.data, request, livemode, event.created);
    } else if (event.type === "customer.subscription.deleted") {
      const id = obj && obj.id;
      let sub = { ...(obj || {}), status: "canceled" };
      if (id) {
        const got = await request(env, "GET", "/v1/subscriptions/" + encodeURIComponent(id));
        if (!got.error && got.data && got.data.id) sub = { ...got.data, status: "canceled" };
      }
      result = await applySubscriptionEvent(env, sub, request, livemode, event.created);
    } else if (event.type === "invoice.payment_failed") {
      result = await applyInvoiceEvent(env, obj, "failed", request, livemode, event.created);
    } else if (event.type === "invoice.paid" || event.type === "invoice.payment_succeeded") {
      result = await applyInvoiceEvent(env, obj, "paid", request, livemode, event.created);
    } else if (event.type === "charge.refunded" || event.type === "charge.dispute.created" || event.type === "dispute.created") {
      // A full refund or dispute whose payment intent matches a paid offer flips that entitlement
      // to refunded/disputed and stops. Membership refunds still follow revokeFromStripeObject.
      const offers = await import("./offers.js");
      const offerFlip = await offers.revokeOfferEntitlementFromStripe(env, event.type, obj, request);
      if (offerFlip && offerFlip.error) result = offerFlip;
      else if (offerFlip && offerFlip.matched) result = offerFlip;
      else result = await revokeFromStripeObject(env, event.type, obj, request, { ...opts, eventId: event.id, eventType: event.type });
    }
  } catch (_) {
    return { ok: false, status: 500, error: "handler_error", type: event.type };
  }
  if (isRetryable(result)) {
    return { ok: false, status: result.status || 500, error: result.error, type: event.type, result };
  }
  // Essence pending-sale hook: after the billing work succeeded. Records paid door / Membership checkouts into
  // ess_events as pending_seal with ess_delta 0. Fail-safe: any error is swallowed so billing never breaks.
  if (!isRetryable(result)) {
    try { await recordPendingSale(env, event); } catch (_) { /* fail-safe */ }
  }
  // Member item checkout (checkout.js, schema update 0029): checkout.session.completed marks the ckw_orders row
  // paid_pending_fulfillment, logs the pending Essence row (live only, ess_delta 0) and replenishes a tracked consumable.
  // Only acts on sessions whose metadata ckw_kind is ckw_member_item. Fail-safe: billing is never affected.
  if (!isRetryable(result)) {
    try { await settleItemCheckout(env, event); } catch (_) { /* fail-safe */ }
    try { await refundItemCheckout(env, event); } catch (_) { /* fail-safe */ }
  }
  const recorded = await recordStripeEvent(env, event.id, event.type || "");
  // WH8: a permanent rejection (unknown member, customer owned by another member) is a 400 so Stripe stops
  // retrying. The event id is recorded first, so a redelivery is a duplicate.
  if (result && result.reject) return { ok: false, status: result.status || 400, error: result.error || "rejected", type: event.type, result };
  return { ok: true, type: event.type, result, duplicate: !recorded.fresh };
}

function randomLetters(n) {
  const a = "abcdefghijklmnopqrstuvwxyz";
  const buf = crypto.getRandomValues(new Uint8Array(n));
  let s = "";
  for (let i = 0; i < n; i++) s += a[buf[i] % 26];
  return s;
}

export const CHECKOUT_DISPLAY_NAME = "Clover Kingdom";
export const CHECKOUT_CAP_PER_HOUR = 3;
const CHECKOUT_CAP_WINDOW_MS = 3600e3;

export async function createCheckout(env, member, opts = {}, request = stripeRequest) {
  if (!chargesAllowed(env)) {
    const mode = stripeMode(stripeSecret(env));
    if (!mode) return { error: "missing_stripe_key", status: 503 };
    return { error: "live_charges_disabled", status: 403 };
  }
  const priceId = stripePriceId(env);
  if (!priceId) return { error: "missing_price_id", status: 503 };
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "missing_member", status: 401 };
  const rev = await revocationStatus(env, memberKey);
  if (rev.failed) return { error: "revocation_check_unavailable", status: 503, retryAfter: 30 };
  if (rev.revoked) return { error: "revoked", status: 403 };
  // Level 1 / Level 2 penalty (penalties.js): a Guest-locked person cannot open Membership checkout. Owner keys are exempt.
  const gl = await guestLockStatus(env, memberKey);
  if (gl.failed) return { error: "revocation_check_unavailable", status: 503, retryAfter: 30 };
  if (gl.locked) return { error: "guest_locked", status: 403 };
  // G1: "already active" follows member links too: a paid subscription under a linked key (main member or alias)
  // blocks a new checkout. If the linked group cannot be read, fail closed with a retryable 503 (Retry-After: 30).
  const grp = await billingAcrossGroup(env, memberKey);
  if (grp.failed) return { error: "alias_group_unavailable", status: 503, retryAfter: 30 };
  const row = grp.row;
  if (row && isPaidStatus(row.status)) return { error: "already_active", status: 409, customer: row.stripe_customer_id };
  // BR13: per-member cap on Checkout Sessions (the per-IP limiter does not stop one account from many IPs).
  // Counts this member's recent "billing_checkout" audit rows (written by the route after each session is made),
  // so it needs no table. E2: if the audit rows cannot be read the cap cannot be enforced, so it fails closed:
  // 503 with Retry-After: 30, no Checkout Session is opened.
  try {
    const since = new Date(Date.now() - CHECKOUT_CAP_WINDOW_MS).toISOString();
    const recent = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM audit_log WHERE actor_discord_id = ? AND action = 'billing_checkout' AND at >= ?"
    ).bind(memberKey, since).first();
    if (recent && Number(recent.n) >= CHECKOUT_CAP_PER_HOUR) {
      console.error("[billing][checkout-cap] member checkout cap reached (" + CHECKOUT_CAP_PER_HOUR + " per hour)");
      return { error: "too_many_checkouts", status: 429 };
    }
  } catch (err) {
    console.error("[billing][checkout-cap] cap check failed closed, audit rows unreadable (503, no session opened): " + String((err && err.message) || err).slice(0, 120));
    return { error: "checkout_cap_unavailable", status: 503, retryAfter: 30 };
  }
  // AIKin gate (schema 0039): an approved applicant pays the current rising price, set inline on the Membership product.
  // The quote is written into server-side metadata and checked again by the webhook against the application row.
  let lineItem = { price: priceId, quantity: 1 };
  const aikin = opts.aikin && Number.isInteger(opts.aikin.priceCents) && opts.aikin.priceCents >= 50 && opts.aikin.applicationId ? opts.aikin : null;
  if (opts.aikin && !aikin) return { error: "aikin_bad_quote", status: 500 };
  if (aikin) {
    let product = aikinProductFor(env, stripeMode(stripeSecret(env)) === "live");
    if (!product) {
      const pr = await request(env, "GET", "/v1/prices/" + encodeURIComponent(priceId));
      const p = pr && !pr.error && pr.data ? pr.data.product : null;
      product = typeof p === "string" ? p : (p && p.id) || "";
    }
    if (!product) return { error: "aikin_product_unavailable", status: 503 };
    lineItem = { price_data: { currency: "usd", unit_amount: aikin.priceCents, recurring: { interval: "month" }, product }, quantity: 1 };
  }
  const site = env.SITE_ORIGIN || "https://cloverkingdom.net";
  const returnTo = safeReturnTo(opts.returnTo);
  const successPath = returnTo === "/classic/" ? "/classic/?billing=success&session_id={CHECKOUT_SESSION_ID}" : "/?billing=success&session_id={CHECKOUT_SESSION_ID}";
  const cancelPath = returnTo === "/classic/" ? "/classic/?billing=cancel" : "/?billing=cancel";
  const params = {
    mode: "subscription",
    line_items: [lineItem],
    success_url: site + successPath,
    cancel_url: site + cancelPath,
    client_reference_id: String(memberKey).slice(0, 200),
    metadata: { member_key: memberKey },
    subscription_data: { metadata: { member_key: memberKey } },
    integration_identifier: "ckw-mem-" + randomLetters(8),
    // The checkout tab and header say "Clover Kingdom", not the Stripe account's display name ("Scroll"). Per-session only; the
    // account's own settings are untouched (2026-12-13 Guest readiness). If Stripe ever refuses it, the session opens without it.
    branding_settings: { display_name: CHECKOUT_DISPLAY_NAME },
    // Membership is never free: no allow_promotion_codes. Stripe Tax stays off (Saint Chevalier's open decision).
  };
  if (aikin) {
    const meta = { member_key: memberKey, aikin_gate: "1", aikin_app: aikin.applicationId, aikin_price_cents: String(aikin.priceCents) };
    params.metadata = meta;
    params.subscription_data = { metadata: { ...meta } };
    // A quote holds for 31 minutes (Stripe's minimum is 30), so nobody sits on an old, lower price.
    params.expires_at = Math.floor(Date.now() / 1000) + 31 * 60;
  }
  // Money amber: reuse only the PAYER'S OWN Stripe customer (its own member_billing row). `row` above can be a linked
  // key's row (G1 group check). Reusing a linked key's customer made a Checkout Session with customer=main and
  // metadata=alias, which the completed webhook rejected (400 customer_conflict) after the $33 was captured.
  // No own customer: send none, so Stripe creates a fresh one for this payer.
  let ownRow = null;
  try { ownRow = await membershipRow(env, memberKey); }
  catch (_) { return { error: "billing_unavailable", status: 503, retryAfter: 30 }; }
  if (ownRow && ownRow.stripe_customer_id) params.customer = ownRow.stripe_customer_id;
  let got = await request(env, "POST", "/v1/checkout/sessions", params);
  const se = got.error && got.data && got.data.error ? got.data.error : null;
  if (se && /branding/i.test(String(se.param || "") + " " + String(se.message || ""))) {
    delete params.branding_settings;
    got = await request(env, "POST", "/v1/checkout/sessions", params);
  }
  if (got.error) return { error: got.error, status: got.status || 502 };
  const url = got.data && got.data.url;
  if (!checkoutRedirectOk(url)) return { error: "bad_checkout_url", status: 502 };
  return { url };
}

export async function createPortal(env, member, opts = {}, request = stripeRequest) {
  if (!chargesAllowed(env)) {
    const mode = stripeMode(stripeSecret(env));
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
  if (!stripeSecret(env)) return { error: "missing_stripe_key", status: 503 };
  if (!sessionId || typeof sessionId !== "string" || !/^cs_[a-zA-Z0-9_]+$/.test(sessionId)) {
    return { error: "bad_session_id", status: 400 };
  }
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "missing_member", status: 401 };
  // Sync may run with a test key before live charges are enabled; retrieving a session is not a charge.
  const got = await request(env, "GET", "/v1/checkout/sessions/" + encodeURIComponent(sessionId));
  if (got.error) return { error: got.error, status: got.status || 502 };
  const session = got.data;
  const key = memberKeyFromMetadata(session);
  if (key !== memberKey) return { error: "session_mismatch", status: 403 };
  // The price check needs the session's own mode (webhooks pass event.livemode). Without it a LIVE session is checked
  // against the TEST price and skipped as wrong_price, so the success-page sync never granted anything.
  const result = await fulfillCheckoutSession(env, session, request, typeof session.livemode === "boolean" ? session.livemode : undefined);
  return { ok: true, result };
}
