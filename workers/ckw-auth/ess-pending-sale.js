// Stripe pending-sale hook for ess_events (migration 0027). 2026-12-25, DRAGON.
// Called by billing.js handleWebhook AFTER signature, age, connected-account, livemode and duplicate checks,
// and after the existing billing work. It only ever appends a 'pending_seal' row with ess_delta 0.
// It never mints, never writes ess_accounts, never writes the Kingdom ledger, never changes supply (locks-v1,
// Saint Chevalier 2026-12-08: live supply stays 0 until Saint Chevalier seals). Every failure is caught and logged; billing is never affected.
// No buyer name, email, card or address is stored.
//
// MK# stamp (local draft 2026-12-28): the row's mk is the buyer's recorded MK#, so a signed-in member's pending sale
// shows in their DRAGON room ESS bank (GET /api/ess/me reads ess_events by mk). The MK# is found with the same lookup
// GET /api/ess/me uses (ess-me.js lookupOwnMk: ess_accounts.mk and ess_mk_map, across the login key and its directly
// linked member_aliases, MK0001 / MK-0001 / MK#0001 normalized). Lookup keys, in order:
//   1. the server-written metadata.member_key on the Checkout Session (site Membership, offer and member item checkouts)
//   2. the buyer email login key (customer_details.email / customer_email): em:<sha256 base64url of the lowercased
//      trimmed email>, the real email login key, then the legacy plain em:<email> spelling. Used when there is no metadata.member_key, or
//      when that member key has no recorded MK#. If the member key and the email point at different MK#s, mk stays NULL.
// The email is used only as a lookup key and is never stored. client_reference_id is never used.
// Conservative: no recorded MK#, or records that point at two different MK#s, leaves mk NULL (never guessed).
// A missing ess_accounts / ess_mk_map table, or any lookup error, leaves mk NULL and the sale is still recorded.
import { lookupOwnMk, normMk } from "./ess-me.js";

// Live payment links, read-only from Stripe on 2026-12-25 (account Scroll, livemode). See
// DRAGON notes STRIPE_DOOR_MAPPING_2026-12-25.md. Payment link ids are public checkout identifiers, not secrets.
export const ESS_DOORS_BY_PAYMENT_LINK = Object.freeze({
  "plink_1Ucj7VFk3QjSH3ekVnnHg6Jt": "sme-pack",      // SME Pack 1: Human Psyche, $33 one-time
  "plink_1UesgxFk3QjSH3eks6Uf2i9r": "book",          // Book 1: My AI and I Against the World, $33 one-time
  "plink_1UdYUoFk3QjSH3ekGu0eIf9e": "spark",         // Spark: First Job Bot, $27 one-time
  "plink_1UdYUqFk3QjSH3ekOkImNWAQ": "guided",        // Guided Job Bot Setup, $97 one-time
  "plink_1UdmbnFk3QjSH3ekEHtiYVTl": "done-for-you",  // Tek Tribe Done-for-you, $297 one-time
  "plink_1UdmboFk3QjSH3ekW3yChZVe": "roster",        // Tek Tribe Roster, $897 one-time
  "plink_1UhMhYFk3QjSH3ekMYhK5eyy": "membership",    // Clover Kingdom Membership, $33/month
});

export const ESS_GUEST_DOORS = Object.freeze(["sme-pack", "book", "spark", "guided", "done-for-you", "roster"]);

// Price ids for the same doors (fallback when a session carries no payment_link but line items are present).
export const ESS_DOORS_BY_PRICE = Object.freeze({
  "price_1Ucj7QFk3QjSH3ekIeMMDh3m": "sme-pack",
  "price_1UcNsZFk3QjSH3ekavA51iJB": "book",
  "price_1UdYUkFk3QjSH3ekQUxteY3n": "spark",
  "price_1UdYUkFk3QjSH3ek5ZdD52DC": "guided",
  "price_1UdmbgFk3QjSH3ekwTaPoWsP": "done-for-you",
  "price_1UdmbgFk3QjSH3ekSm0rPFfn": "roster",
  "price_1UgzW4Fk3QjSH3ekTmwqlaEs": "membership",
});

const TEMPLATE_OFFER_RE = /^grok_bot_template_[a-z0-9_]{1,40}$|^grok_bot_bundle_4$/;
const CHECKOUT_TYPES = new Set(["checkout.session.completed", "checkout.session.async_payment_succeeded"]);

function idOf(v) {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && typeof v.id === "string") return v.id;
  return "";
}

function linePriceIds(session) {
  const out = [];
  const li = session && session.line_items && Array.isArray(session.line_items.data) ? session.line_items.data : [];
  for (const item of li) {
    const p = idOf(item && item.price);
    if (p) out.push(p);
  }
  return out;
}

// Returns the door slug, or "" when the session is not one of our doors.
export function doorForSession(session) {
  if (!session || typeof session !== "object") return "";
  const meta = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
  const offerId = typeof meta.offer_id === "string" ? meta.offer_id : "";
  if (ESS_GUEST_DOORS.includes(offerId) || offerId === "membership") return offerId;
  if (TEMPLATE_OFFER_RE.test(offerId)) return offerId.replace(/_/g, "-");
  const link = idOf(session.payment_link);
  if (link && ESS_DOORS_BY_PAYMENT_LINK[link]) return ESS_DOORS_BY_PAYMENT_LINK[link];
  for (const p of linePriceIds(session)) if (ESS_DOORS_BY_PRICE[p]) return ESS_DOORS_BY_PRICE[p];
  // Site Membership checkout (POST /auth/billing/checkout): mode subscription, server-written metadata.member_key, no payment link.
  if (session.mode === "subscription" && !link && typeof meta.member_key === "string" && meta.member_key) return "membership";
  if (session.mode === "subscription" && meta.product === "clover_kingdom_membership") return "membership";
  return "";
}

function buyerEmail(session) {
  const cd = session && session.customer_details && typeof session.customer_details === "object" ? session.customer_details : {};
  for (const v of [cd.email, session && session.customer_email]) {
    if (typeof v !== "string") continue;
    const e = v.trim().toLowerCase();
    if (e && e.length <= 250 && /^[^\s@]+@[^\s@]+$/.test(e)) return e;
  }
  return "";
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

// Email login keys are "em:" + base64url(SHA-256(trimmed lowercased email)), the same helper email verify uses
// (index.js) and owner-keys.js uses. Fixed 2026-12-29: this lookup used "em:" + the plain email, which never matched
// a real email login.
export async function emailLoginKey(email) {
  return "em:" + b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(email)));
}

// Lookup keys for the buyer email, in order: the real hashed email login key, then the legacy plain "em:<email>"
// spelling (older test rows / hand-recorded rows). The email itself is never stored.
async function buyerEmailKeys(session) {
  const email = buyerEmail(session);
  if (!email) return [];
  const hashed = await emailLoginKey(email);
  const legacy = "em:" + email;
  return hashed === legacy ? [hashed] : [hashed, legacy];
}

// One MK# answer across several login keys. Conservative: any key whose own records conflict, or keys that point at
// different MK#s, is a conflict (mk NULL, never guessed).
async function lookupMkAcross(env, keys) {
  const found = new Set();
  for (const k of keys) {
    const got = await lookupOwnMk(env, k);
    if (got && got.conflict) return { mk: null, conflict: true };
    const mk = got && got.mk ? normMk(got.mk) : null;
    if (mk) found.add(mk);
  }
  if (found.size > 1) return { mk: null, conflict: true };
  return { mk: found.size === 1 ? [...found][0] : null, conflict: false };
}

// The recorded MK# (normalized, e.g. MK0001) for this Checkout Session's buyer, or null. Never throws.
export async function mkForPendingSale(env, session, fallbackMemberKey = "") {
  try {
    if (!env || !env.DB || !session || typeof session !== "object") return null;
    const meta = session.metadata && typeof session.metadata === "object" ? session.metadata : {};
    let key = typeof meta.member_key === "string" ? meta.member_key.trim().slice(0, 200) : "";
    if (!key && typeof fallbackMemberKey === "string") key = fallbackMemberKey.trim().slice(0, 200);
    const emailKeys = (await buyerEmailKeys(session)).filter((k) => k !== key);
    if (!key) {
      if (!emailKeys.length) return null;
      const byEmail = await lookupMkAcross(env, emailKeys);
      return byEmail && !byEmail.conflict && byEmail.mk ? normMk(byEmail.mk) : null;
    }
    const got = await lookupOwnMk(env, key);
    if (!got || got.conflict) return null;
    if (got.mk) {
      // The member key has a recorded MK#. If the buyer email is recorded to a different MK#, the records disagree: NULL.
      if (emailKeys.length) {
        const byEmail = await lookupMkAcross(env, emailKeys);
        if (byEmail && (byEmail.conflict || (byEmail.mk && normMk(byEmail.mk) !== normMk(got.mk)))) return null;
      }
      return normMk(got.mk);
    }
    // Member key has no recorded MK#: fall back to the buyer email login key (hashed, then legacy plain).
    if (!emailKeys.length) return null;
    const byEmail = await lookupMkAcross(env, emailKeys);
    return byEmail && !byEmail.conflict && byEmail.mk ? normMk(byEmail.mk) : null;
  } catch (_) {
    return null;
  }
}

function rid() {
  try { return "essev_" + crypto.randomUUID().replace(/-/g, ""); } catch (_) { return "essev_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 12); }
}

// Records one pending sale. Returns a small result for logs/tests. Never throws.
export async function recordPendingSale(env, event, now = () => new Date().toISOString()) {
  try {
    if (!event || !CHECKOUT_TYPES.has(event.type)) return { skipped: "not_checkout" };
    const s = event.data && event.data.object;
    if (!s || typeof s !== "object") return { skipped: "no_session" };
    if (event.livemode !== true) return { skipped: "test_mode" };
    if (s.mode !== "payment" && s.mode !== "subscription") return { skipped: "mode" };
    if (s.payment_status !== "paid") return { skipped: "unpaid" };
    const door = doorForSession(s);
    if (!door) return { skipped: "unknown_door" };
    if (s.mode === "subscription" && door !== "membership") return { skipped: "subscription_not_membership" };
    const ref = typeof s.id === "string" ? s.id.slice(0, 120) : "";
    const amount = Number.isInteger(s.amount_total) ? s.amount_total : null;
    const currency = typeof s.currency === "string" ? s.currency.slice(0, 8) : null;
    const mk = await mkForPendingSale(env, s);
    const res = await env.DB.prepare(
      "INSERT OR IGNORE INTO ess_events (id, recorded_at, source, event_kind, status, unit, mk, door, amount_cents, currency, livemode, buyer_class, stripe_event_id, stripe_ref, cke_delta, ess_delta, note) " +
      "VALUES (?, ?, 'stripe_webhook', 'sale_observed', 'pending_seal', 'ESS', ?, ?, ?, ?, 1, 'unknown', ?, ?, 0, 0, ?)"
    ).bind(rid(), now(), mk, door, amount, currency, String(event.id).slice(0, 120), ref || null, s.mode === "subscription" ? "membership checkout" : "one-time door").run();
    const changes = res && res.meta ? Number(res.meta.changes) : 0;
    return changes > 0 ? { recorded: true, door, status: "pending_seal", ess_delta: 0 } : { duplicate: true, door };
  } catch (err) {
    console.error("[ess][pending-sale] could not record pending sale (billing unaffected): " + String((err && err.message) || err).slice(0, 160));
    return { error: "ess_write_failed" };
  }
}
