import { seatKeySecret, deriveSeatKey, hashSeatKey } from "./seat-key.js";
import { USDC_SUB_PREFIX, USDC_PRICE_ID, isUsdcBillingRow, billingRowPaidNow, oneMonthAfter } from "./usdc-month.js";
// AIKin members-only gate (local build 2026-12-31, schema 0039). Apply -> owner approves -> pay the current rising price
// -> owner adds the person to the AIKin X group by hand. Nobody goes straight in.
//
// Switch: AIKIN_GATE = "on" turns the gate on for POST /auth/billing/checkout. Off (unset) keeps the old checkout behaviour,
// so this file changes nothing until the var is set (wrangler.toml sets it with the go-live deploy).
// Price (PLACEHOLDER values until the owner agrees the numbers; all are Worker vars, in cents):
//   AIKIN_PRICE_START_CENTS   default 3300  (PLACEHOLDER: $33)
//   AIKIN_PRICE_STEP_CENTS    default 100   (PLACEHOLDER: +$1 per admitted member)
//   AIKIN_PRICE_CEILING_CENTS default none  (PLACEHOLDER: no ceiling)
// The price only rises on an admission (start + step x admitted, capped by a ceiling if set). It only goes down when the
// owner sets it (POST /api/owner/aikin/price). Every change is one row in aikin_price_ledger (append-only: triggers refuse
// UPDATE and DELETE). The ledger holds date-time, event, price before/after, admitted count and member number only:
// never a name, email or member key.
// Owner email for new applications: saint@cloverkingdom.net, sent only when CKW_EMAIL_PROVIDER = "resend" AND
// AIKIN_OWNER_NOTIFY = "on" AND RESEND_API_KEY is set. Default: nothing is sent (dev_log).

export const AIKIN_QUESTIONS = Object.freeze([
  Object.freeze({ key: "handle", label: "Discord handle or how to reach you", max: 100, input: "text", hint: "A handle is enough. No real name needed." }),
  Object.freeze({ key: "building", label: "What are you building or working on right now?", max: 1000, input: "textarea" }),
  Object.freeze({ key: "ai", label: "What is your relationship with AI and archetypes? How do you use them?", max: 1000, input: "textarea" }),
  Object.freeze({ key: "intel", label: "What does intelligence mean to you?", max: 1000, input: "textarea" }),
  Object.freeze({ key: "found", label: "How did you find the Clover Kingdom?", max: 500, input: "textarea" }),
]);
export const AIKIN_CONSENT = "I understand what I send is read by a person, with the Kingdom's archetypes, and I agree.";
export const AIKIN_OWNER_EMAIL = "saint@cloverkingdom.net";
export const AIKIN_ADMITTED_LINE = "You're in. You'll be added to AIKin by hand.";
export const AIKIN_GATE_PATH = "/gate/";
const STATUSES = new Set(["pending", "approved", "declined", "admitted"]);

const now = () => new Date().toISOString();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const randId = () => "app_" + b64url(crypto.getRandomValues(new Uint8Array(12)));

export function aikinGateOn(env) { return String((env && env.AIKIN_GATE) || "").toLowerCase() === "on"; }

function intVar(v, dflt) {
  if (v === undefined || v === null || String(v).trim() === "") return dflt;
  const n = Number(v);
  return Number.isInteger(n) && n >= 0 ? n : dflt;
}
export function aikinPriceConfig(env) {
  const start = intVar(env && env.AIKIN_PRICE_START_CENTS, 3300);
  const step = intVar(env && env.AIKIN_PRICE_STEP_CENTS, 100);
  const ceiling = intVar(env && env.AIKIN_PRICE_CEILING_CENTS, null);
  return { startCents: Math.max(50, start), stepCents: step, ceilingCents: ceiling, placeholder: String((env && env.AIKIN_PRICE_CONFIRMED) || "") !== "1" };
}
export function nextPrice(env, current) {
  const c = aikinPriceConfig(env);
  const up = current + c.stepCents;
  return c.ceilingCents === null ? up : Math.max(current, Math.min(c.ceilingCents, up));
}
export function priceLabel(cents) { return "$" + (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)) + "/month"; }

// Current price state. First read seeds it from config (and writes the 'init' ledger row once).
export async function priceState(env) {
  let row = await env.DB.prepare("SELECT current_price_cents, admitted_count, updated_at FROM aikin_price_state WHERE id = 1").first();
  if (row) return { priceCents: Number(row.current_price_cents), admittedCount: Number(row.admitted_count), updatedAt: row.updated_at };
  const t = now(), start = aikinPriceConfig(env).startCents;
  const ins = await env.DB.prepare("INSERT OR IGNORE INTO aikin_price_state (id, current_price_cents, admitted_count, updated_at) VALUES (1, ?, 0, ?)").bind(start, t).run();
  if (ins && ins.meta && Number(ins.meta.changes) === 1) await ledger(env, { event: "init", before: null, after: start, count: 0, memberNumber: null });
  row = await env.DB.prepare("SELECT current_price_cents, admitted_count, updated_at FROM aikin_price_state WHERE id = 1").first();
  return { priceCents: Number(row.current_price_cents), admittedCount: Number(row.admitted_count), updatedAt: row.updated_at };
}
async function ledger(env, { event, before, after, count, memberNumber }) {
  await env.DB.prepare("INSERT INTO aikin_price_ledger (at, event, price_before_cents, price_after_cents, admitted_count, member_number) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(now(), event, before, after, count, memberNumber).run();
}
export async function readLedger(env, limit = 200) {
  const n = Math.max(1, Math.min(500, Number(limit) || 200));
  const r = await env.DB.prepare("SELECT seq, at, event, price_before_cents, price_after_cents, admitted_count, member_number FROM aikin_price_ledger ORDER BY seq DESC LIMIT ?").bind(n).all();
  return (r && r.results) || [];
}

// Owner sets the price (the only way it can go down). Compare-and-swap so a parallel admission is never lost.
export async function ownerSetPrice(env, body) {
  const cents = Number(body && body.priceCents);
  if (!Number.isInteger(cents) || cents < 50 || cents > 10000000) return { error: "bad_price", status: 400 };
  for (let i = 0; i < 5; i++) {
    const s = await priceState(env);
    if (s.priceCents === cents) return { ok: true, priceCents: cents, admittedCount: s.admittedCount, unchanged: true };
    const r = await env.DB.prepare("UPDATE aikin_price_state SET current_price_cents = ?, updated_at = ? WHERE id = 1 AND current_price_cents = ? AND admitted_count = ?")
      .bind(cents, now(), s.priceCents, s.admittedCount).run();
    if (r && r.meta && Number(r.meta.changes) === 1) {
      await ledger(env, { event: "owner_set", before: s.priceCents, after: cents, count: s.admittedCount, memberNumber: null });
      return { ok: true, priceCents: cents, admittedCount: s.admittedCount, previousCents: s.priceCents };
    }
  }
  return { error: "busy_try_again", status: 409 };
}

export async function latestApplication(env, memberKey) {
  return await env.DB.prepare("SELECT id, member_key, status, created_at, updated_at, decided_at, quoted_price_cents, admitted_at, member_number FROM aikin_applications WHERE member_key = ? ORDER BY created_at DESC, rowid DESC LIMIT 1")
    .bind(memberKey).first();
}

function reapplyAfter(env, app) {
  const days = intVar(env && env.AIKIN_REAPPLY_DAYS, 30);
  const base = Date.parse(app.decided_at || app.updated_at || app.created_at) || Date.now();
  return new Date(base + days * 86400e3).toISOString();
}

export async function gateView(env, member, { isOwner = false } = {}) {
  const s = await priceState(env);
  const out = {
    ok: true, gateOn: aikinGateOn(env), signedIn: !!member, owner: !!isOwner,
    priceCents: s.priceCents, priceLabel: priceLabel(s.priceCents), pricePlaceholder: aikinPriceConfig(env).placeholder,
    questions: AIKIN_QUESTIONS, consent: AIKIN_CONSENT, xLogin: !!(env && env.X_CLIENT_ID),
    steps: ["Apply at " + AIKIN_GATE_PATH, "Saint Chevalier approves", "Pay the current price", "Added to AIKin by hand"],
    application: null,
  };
  if (member) {
    const a = await latestApplication(env, member.discord_id);
    if (a) {
      out.application = { status: a.status, createdAt: a.created_at, decidedAt: a.decided_at || null, memberNumber: a.member_number || null };
      if (a.status === "declined") out.application.reapplyAfter = reapplyAfter(env, a);
      if (a.status === "admitted") out.application.message = AIKIN_ADMITTED_LINE;
      if (a.status === "approved") out.usdc = await usdcView(env, a);
    }
  }
  return out;
}

function clean(v, max) {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "").trim();
  if (s.length < 2 || s.length > max) return null;
  return s;
}

export async function submitApplication(env, member, body, deps = {}) {
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "signed_out", status: 401 };
  const email = typeof (body && body.email) === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email) || email.length > 254) return { error: "email_required", status: 400 };
  if (!(body && body.consent === true)) return { error: "consent_required", status: 400 };
  const answers = {};
  const src = (body && body.answers) || {};
  for (const q of AIKIN_QUESTIONS) {
    const v = clean(src[q.key], q.max);
    if (!v) return { error: "answer_required", field: q.key, status: 400 };
    answers[q.key] = v;
  }
  if (deps.guestLockStatus) {
    const gl = await deps.guestLockStatus(env, memberKey);
    if (gl && gl.failed) return { error: "try_again", status: 503, retryAfter: 30 };
    if (gl && gl.locked) return { error: "guest_locked", status: 403 };
  }
  const prev = await latestApplication(env, memberKey);
  if (prev && (prev.status === "pending" || prev.status === "approved" || prev.status === "admitted")) return { error: "already_applied", status: 409, applicationStatus: prev.status };
  if (prev && prev.status === "declined" && Date.now() < Date.parse(reapplyAfter(env, prev))) return { error: "reapply_later", status: 409, reapplyAfter: reapplyAfter(env, prev) };
  // Email door keys are em:<sha256(lowercase email)>: when the typed email is the one they logged in with, it is verified.
  const verified = memberKey.startsWith("em:") && memberKey === "em:" + (await sha256(email)) ? 1 : 0;
  const id = randId(), t = now();
  try {
    await env.DB.prepare("INSERT INTO aikin_applications (id, member_key, contact_email, email_verified, answers_json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)")
      .bind(id, memberKey, email, verified, JSON.stringify(answers), t, t).run();
  } catch (err) {
    if (/UNIQUE/i.test(String(err && err.message))) return { error: "already_applied", status: 409 };
    throw err;
  }
  let notified = null;
  try { notified = await notifyOwner(env, { id, createdAt: t, answers, emailVerified: !!verified }, deps.fetch); } catch (_) { notified = { sent: false, provider: "error" }; }
  return { ok: true, id, status: "pending", notified };
}

// Owner notification. Stubbed behind the provider switch: nothing leaves the Worker unless every switch is on.
export async function notifyOwner(env, app, fetcher = (typeof fetch === "function" ? fetch : null)) {
  const provider = String((env && env.CKW_EMAIL_PROVIDER) || "dev_log").toLowerCase();
  const on = String((env && env.AIKIN_OWNER_NOTIFY) || "").toLowerCase() === "on";
  const text = "A new AIKin application is waiting at https://cloverkingdom.net/owner/aikin/\n\nApplication " + app.id + " at " + app.createdAt +
    "\nHandle: " + app.answers.handle + "\nEmail verified by login: " + (app.emailVerified ? "yes" : "no") + "\n\nOpen the owner screen to read it and approve or decline.";
  if (provider !== "resend" || !on || !(env && env.RESEND_API_KEY) || !fetcher) {
    if (env && env.CKW_DEV === "1") console.log("[aikin][dev_log] owner email not sent (switch off): " + app.id);
    return { sent: false, provider: provider === "resend" && on ? "resend_missing_key" : "dev_log", to: AIKIN_OWNER_EMAIL };
  }
  const r = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.RESEND_API_KEY },
    body: JSON.stringify({ from: env.AIKIN_NOTIFY_FROM || "Clover Kingdom <login@cloverkingdom.net>", to: [AIKIN_OWNER_EMAIL], subject: "New AIKin application", text }),
  });
  return { sent: !!(r && r.ok), provider: "resend", to: AIKIN_OWNER_EMAIL };
}

export async function listApplications(env, { status = "pending", limit = 100 } = {}) {
  const st = status === "all" ? null : (STATUSES.has(status) ? status : "pending");
  const n = Math.max(1, Math.min(300, Number(limit) || 100));
  const sql = "SELECT id, member_key, contact_email, email_verified, answers_json, status, created_at, decided_at, quoted_price_cents, admitted_at, member_number FROM aikin_applications " +
    (st ? "WHERE status = ? " : "") + "ORDER BY created_at ASC LIMIT ?";
  const r = st ? await env.DB.prepare(sql).bind(st, n).all() : await env.DB.prepare(sql).bind(n).all();
  return ((r && r.results) || []).map((a) => {
    let answers = {};
    try { answers = JSON.parse(a.answers_json); } catch (_) {}
    return { id: a.id, memberKey: a.member_key, email: a.contact_email, emailVerified: !!a.email_verified, answers, status: a.status, createdAt: a.created_at,
      decidedAt: a.decided_at || null, quotedPriceCents: a.quoted_price_cents ?? null, admittedAt: a.admitted_at || null, memberNumber: a.member_number ?? null };
  });
}

export async function decideApplication(env, owner, body) {
  const id = typeof (body && body.id) === "string" ? body.id : "";
  const decision = body && body.decision;
  if (!/^app_[A-Za-z0-9_-]{8,40}$/.test(id)) return { error: "bad_id", status: 400 };
  if (decision !== "approve" && decision !== "decline") return { error: "bad_decision", status: 400 };
  const to = decision === "approve" ? "approved" : "declined";
  const t = now();
  // Pending can be approved or declined; an approved person who has not paid yet can still be declined.
  const from = decision === "approve" ? "status = 'pending'" : "status IN ('pending','approved')";
  const r = await env.DB.prepare("UPDATE aikin_applications SET status = ?, decided_at = ?, decided_by = ?, updated_at = ? WHERE id = ? AND " + from)
    .bind(to, t, owner.discord_id, t, id).run();
  if (!r || !r.meta || Number(r.meta.changes) !== 1) {
    const cur = await env.DB.prepare("SELECT status FROM aikin_applications WHERE id = ?").bind(id).first();
    return cur ? { error: "not_open", status: 409, applicationStatus: cur.status } : { error: "no_such_application", status: 404 };
  }
  return { ok: true, id, status: to };
}

// Checkout quote: only an approved applicant (or the owner) gets a price. Records the quote on the application.
export async function checkoutQuote(env, memberKey) {
  const a = await latestApplication(env, memberKey);
  if (!a || a.status !== "approved") {
    return { error: a && a.status === "admitted" ? "already_admitted" : "aikin_gate_required", status: a && a.status === "admitted" ? 409 : 403, gate: AIKIN_GATE_PATH, applicationStatus: a ? a.status : "none" };
  }
  const s = await priceState(env);
  return { ok: true, applicationId: a.id, priceCents: s.priceCents };
}
export async function recordQuote(env, applicationId, priceCents) {
  await env.DB.prepare("UPDATE aikin_applications SET quoted_price_cents = ?, quoted_at = ?, updated_at = ? WHERE id = ? AND status = 'approved'")
    .bind(priceCents, now(), now(), applicationId).run();
}

function priceOf(sub) { return sub && sub.items && sub.items.data && sub.items.data[0] && sub.items.data[0].price; }
export function aikinProductFor(env, livemode) {
  if (livemode === true) return (env && env.STRIPE_AIKIN_PRODUCT_ID) || "";
  return (env && (env.STRIPE_AIKIN_PRODUCT_ID_TEST || "")) || "";
}

// Price check for a subscription that came through the gate. A gate subscription carries server-written metadata
// (aikin_gate, aikin_app, member_key). It is the right price only when the amount, currency and month interval match the
// quote the server wrote into that session's metadata (only this Worker holds the Stripe key), the application named there
// belongs to that member and is approved or admitted, and the product matches when one is configured.
// Throws on a database error so the webhook answers 500 and Stripe retries (never a silent wrong_price skip).
export async function aikinPriceOk(env, sub, livemode) {
  const meta = (sub && sub.metadata) || {};
  if (meta.aikin_gate !== "1" || typeof meta.aikin_app !== "string" || typeof meta.member_key !== "string") return false;
  const p = priceOf(sub);
  if (!p || !Number.isInteger(Number(p.unit_amount)) || String(p.currency || "").toLowerCase() !== "usd") return false;
  if (!p.recurring || p.recurring.interval !== "month" || Number(p.recurring.interval_count || 1) !== 1) return false;
  const product = aikinProductFor(env, livemode);
  const gotProduct = typeof p.product === "string" ? p.product : (p.product && p.product.id);
  if (product && gotProduct !== product) return false;
  const quoted = Number(meta.aikin_price_cents);
  if (!Number.isInteger(quoted) || quoted < 50 || quoted !== Number(p.unit_amount)) return false;
  const a = await env.DB.prepare("SELECT status FROM aikin_applications WHERE id = ? AND member_key = ?").bind(meta.aikin_app, meta.member_key).first();
  return !!a && (a.status === "approved" || a.status === "admitted");
}

// Admission: the paid moment. Idempotent per application. Raises the price by one step and writes the ledger row.
export async function admit(env, { applicationId, memberKey, subscriptionId }) {
  if (!applicationId || !memberKey) return { skipped: "no_application" };
  const t = now();
  const r = await env.DB.prepare("UPDATE aikin_applications SET status = 'admitted', admitted_at = ?, stripe_subscription_id = ?, updated_at = ? WHERE id = ? AND member_key = ? AND status = 'approved'")
    .bind(t, subscriptionId || null, t, applicationId, memberKey).run();
  if (!r || !r.meta || Number(r.meta.changes) !== 1) return { skipped: "not_approved_or_already_admitted" };
  for (let i = 0; i < 8; i++) {
    const s = await priceState(env);
    const after = nextPrice(env, s.priceCents), count = s.admittedCount + 1;
    const u = await env.DB.prepare("UPDATE aikin_price_state SET current_price_cents = ?, admitted_count = ?, updated_at = ? WHERE id = 1 AND current_price_cents = ? AND admitted_count = ?")
      .bind(after, count, now(), s.priceCents, s.admittedCount).run();
    if (u && u.meta && Number(u.meta.changes) === 1) {
      await env.DB.prepare("UPDATE aikin_applications SET member_number = ? WHERE id = ?").bind(count, applicationId).run();
      await ledger(env, { event: "admitted", before: s.priceCents, after, count, memberNumber: count });
      return { ok: true, memberNumber: count, priceBeforeCents: s.priceCents, priceAfterCents: after };
    }
  }
  return { error: "price_state_busy" };
}

// Admit from a Stripe object (Checkout Session or Subscription) that carries gate metadata and is paid.
export async function admitFromStripeObject(env, obj) {
  const meta = (obj && obj.metadata) || {};
  if (meta.aikin_gate !== "1") return { skipped: "not_aikin" };
  const isSession = obj.object === "checkout.session";
  const paid = isSession ? obj.payment_status === "paid" : (obj.status === "active" || obj.status === "trialing");
  if (!paid) return { skipped: "not_paid" };
  const subId = isSession ? (typeof obj.subscription === "string" ? obj.subscription : (obj.subscription && obj.subscription.id)) : obj.id;
  return await admit(env, { applicationId: meta.aikin_app, memberKey: meta.member_key, subscriptionId: subId || null });
}

// ---- Pay with USDC on Base (local build 2026-12-31, schema 0040). A second door next to Stripe, never instead of it. ----
// An approved applicant can send the seat price in USDC on Base to the Safe, paste the transaction hash, and the owner
// checks it on BaseScan and marks the seat paid by hand. v1 does no automatic on-chain verification (later step).
// The Safe address is ONE config value, AIKIN_SAFE_ADDRESS. Until it is a real 0x address (placeholder
// "0xSAFE_ADDRESS_PENDING"), the USDC option shows "coming soon" and refuses reports.
export const AIKIN_SAFE_PLACEHOLDER = "0xSAFE_ADDRESS_PENDING";
// Official USDC on Base, from Circle: https://developers.circle.com/stablecoins/usdc-contract-addresses (checked 2026-12-31).
export const USDC_BASE_CONTRACT = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const USDC_NETWORK_WARNING = "Send USDC on the Base network only. Other networks or tokens can be lost.";
const TX_HASH = /^0x[0-9a-fA-F]{64}$/;

export function aikinSafe(env) {
  const v = String((env && env.AIKIN_SAFE_ADDRESS) || "").trim();
  const ready = /^0x[0-9a-fA-F]{40}$/.test(v);
  return { ready, address: ready ? v : null };
}
export function usdcLabel(cents) { return (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2)) + " USDC"; }
const basescanTx = (h) => "https://basescan.org/tx/" + h;

async function usdcRow(env, applicationId) {
  try { return await env.DB.prepare("SELECT application_id, tx_hash, amount_cents, status, reported_at, checked_at FROM aikin_usdc_payments WHERE application_id = ?").bind(applicationId).first(); }
  catch (err) { if (/no such table/i.test(String(err && err.message))) return null; throw err; }
}
function usdcPublic(row) {
  return row ? { txHash: row.tx_hash, txUrl: basescanTx(row.tx_hash), amountCents: Number(row.amount_cents), status: row.status, reportedAt: row.reported_at } : null;
}

// Added to GET /api/aikin/gate for an approved applicant only.
export async function usdcView(env, app) {
  const safe = aikinSafe(env);
  const amountCents = app.quoted_price_cents !== null && app.quoted_price_cents !== undefined ? Number(app.quoted_price_cents) : (await priceState(env)).priceCents;
  const out = { ready: safe.ready, amountCents, amountLabel: usdcLabel(amountCents), network: "Base", usdcContract: USDC_BASE_CONTRACT, warning: USDC_NETWORK_WARNING, report: null };
  if (safe.ready) out.safeAddress = safe.address;
  out.report = usdcPublic(await usdcRow(env, app.id));
  return out;
}

// The approved applicant pastes (or replaces) their transaction hash. Saved against their own application.
export async function reportUsdcTx(env, member, body) {
  const memberKey = member && member.discord_id;
  if (!memberKey) return { error: "signed_out", status: 401 };
  if (!aikinSafe(env).ready) return { error: "usdc_coming_soon", status: 409 };
  let h = typeof (body && body.txHash) === "string" ? body.txHash.trim() : "";
  if (/^[0-9a-fA-F]{64}$/.test(h)) h = "0x" + h;
  if (!TX_HASH.test(h)) return { error: "bad_tx_hash", status: 400 };
  h = h.toLowerCase();
  const a = await latestApplication(env, memberKey);
  if (!a || a.status !== "approved") return { error: a && a.status === "admitted" ? "already_admitted" : "aikin_gate_required", status: a && a.status === "admitted" ? 409 : 403 };
  const prev = await usdcRow(env, a.id);
  if (prev && prev.status === "confirmed") return { error: "already_confirmed", status: 409 };
  // Lock the seat price the first time, like Stripe checkout records its quote, so a later rise doesn't change what they owe.
  let amountCents = a.quoted_price_cents !== null && a.quoted_price_cents !== undefined ? Number(a.quoted_price_cents) : null;
  if (amountCents === null) { amountCents = (await priceState(env)).priceCents; await recordQuote(env, a.id, amountCents); }
  const t = now();
  try {
    await env.DB.prepare("INSERT INTO aikin_usdc_payments (application_id, member_key, tx_hash, amount_cents, status, reported_at, updated_at) VALUES (?, ?, ?, ?, 'reported', ?, ?) " +
      "ON CONFLICT(application_id) DO UPDATE SET tx_hash = excluded.tx_hash, amount_cents = excluded.amount_cents, status = 'reported', reported_at = excluded.reported_at, updated_at = excluded.updated_at, checked_at = NULL, checked_by = NULL")
      .bind(a.id, memberKey, h, amountCents, t, t).run();
  } catch (err) {
    if (/UNIQUE/i.test(String(err && err.message))) return { error: "tx_already_used", status: 409 };
    if (/no such table/i.test(String(err && err.message))) return { error: "gate_unavailable", status: 503 };
    throw err;
  }
  return { ok: true, report: usdcPublic(await usdcRow(env, a.id)) };
}

// One confirmed USDC payment = one month of the seat (Jacob, 2026-12-31 1:11 PM CT), the same seat a paid Stripe
// $33/month checkout grants: member_billing active, the login row paid, and the login row's one seat key.
// The month runs from the owner's confirmation. A live Stripe subscription is never overwritten by a USDC month.
async function grantUsdcMonth(env, memberKey, applicationId) {
  const t = now();
  const subId = USDC_SUB_PREFIX + applicationId;
  let existing = null;
  try { existing = await env.DB.prepare("SELECT member_key, stripe_subscription_id, status, current_period_end FROM member_billing WHERE member_key = ?").bind(memberKey).first(); }
  catch (err) { if (!/no such table/i.test(String(err && err.message))) throw err; }
  const liveStripe = existing && !isUsdcBillingRow(existing) && ["active", "trialing"].includes(String(existing.status || ""));
  let paidUntil = null;
  if (!liveStripe) {
    // Renewal while a USDC month is still running adds the new month after the current end, never on top of lost days.
    const running = existing && isUsdcBillingRow(existing) && billingRowPaidNow(existing) && Date.parse(existing.current_period_end) > Date.parse(t);
    paidUntil = oneMonthAfter(running ? existing.current_period_end : t);
    await env.DB.prepare(
      "INSERT INTO member_billing (member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at) " +
      "VALUES (?, NULL, ?, 'active', ?, ?, ?, ?) " +
      "ON CONFLICT(member_key) DO UPDATE SET stripe_subscription_id = excluded.stripe_subscription_id, status = 'active', " +
      "price_id = excluded.price_id, current_period_end = excluded.current_period_end, updated_at = excluded.updated_at"
    ).bind(memberKey, subId, USDC_PRICE_ID, paidUntil, t, t).run();
  }
  // Login row: paid, and one seat key (kept if the row already has one, as a Stripe renewal keeps it).
  let seat = "skipped";
  try {
    const row = await env.DB.prepare("SELECT discord_id, paid, seat_key_hash, seat_key_revoked_at, blocked FROM members WHERE discord_id = ?").bind(memberKey).first();
    if (!row) seat = "no_login_row";
    else if (row.seat_key_revoked_at) seat = "seat_key_revoked";
    else if (Number(row.blocked) === 1) seat = "blocked";
    else if (row.seat_key_hash) {
      await env.DB.prepare("UPDATE members SET paid = 1, paid_at = COALESCE(paid_at, ?), updated_at = ? WHERE discord_id = ? AND seat_key_revoked_at IS NULL").bind(t, t, memberKey).run();
      seat = "kept";
    } else {
      const secret = seatKeySecret(env);
      if (!secret) seat = "missing_seat_key_secret";
      else {
        const keyHash = await hashSeatKey(await deriveSeatKey(secret, memberKey, subId));
        await env.DB.prepare("UPDATE members SET paid = 1, paid_at = COALESCE(paid_at, ?), seat_key_hash = ?, seat_key_source = ?, seat_key_issued_at = ?, updated_at = ? WHERE discord_id = ? AND seat_key_hash IS NULL AND seat_key_revoked_at IS NULL")
          .bind(t, keyHash, subId, t, t, memberKey).run();
        seat = "issued";
      }
    }
  } catch (err) {
    if (!/no such column/i.test(String(err && err.message))) throw err;
    seat = "seat_key_columns_missing";
  }
  return { paidUntil, keptStripe: !!liveStripe, seat };
}

// Owner: confirm (marks the seat paid through the same admission as Stripe: member number, price step, ledger row) or
// reject (the applicant can paste another hash). Only an approved application can be confirmed.
export async function ownerCheckUsdc(env, owner, body) {
  const id = typeof (body && body.id) === "string" ? body.id : "";
  const decision = body && body.decision;
  if (!/^app_[A-Za-z0-9_-]{8,40}$/.test(id)) return { error: "bad_id", status: 400 };
  if (decision !== "confirm" && decision !== "reject") return { error: "bad_decision", status: 400 };
  const row = await usdcRow(env, id);
  if (!row) return { error: "no_usdc_report", status: 404 };
  const a = await env.DB.prepare("SELECT id, member_key, status FROM aikin_applications WHERE id = ?").bind(id).first();
  if (!a) return { error: "no_such_application", status: 404 };
  const t = now();
  if (decision === "reject") {
    if (a.status === "admitted" && row.status === "confirmed") return { error: "already_admitted", status: 409 };
    await env.DB.prepare("UPDATE aikin_usdc_payments SET status = 'rejected', checked_at = ?, checked_by = ?, updated_at = ? WHERE application_id = ?").bind(t, owner.discord_id, t, id).run();
    return { ok: true, id, usdcStatus: "rejected" };
  }
  if (a.status !== "approved" && !(a.status === "admitted" && row.status !== "confirmed")) return { error: "not_open", status: 409, applicationStatus: a.status };
  let admitted = null;
  if (a.status === "approved") {
    admitted = await admit(env, { applicationId: a.id, memberKey: a.member_key, subscriptionId: null });
    if (!admitted || !admitted.ok) return { error: "not_open", status: 409 };
  }
  // Grant one month of the seat before marking the report confirmed, so a failed grant leaves the report open to retry.
  const month = await grantUsdcMonth(env, a.member_key, a.id);
  await env.DB.prepare("UPDATE aikin_usdc_payments SET status = 'confirmed', checked_at = ?, checked_by = ?, updated_at = ? WHERE application_id = ?").bind(t, owner.discord_id, t, id).run();
  return { ok: true, id, usdcStatus: "confirmed", applicationStatus: "admitted", memberNumber: admitted ? admitted.memberNumber : null, paidUntil: month.paidUntil, seat: month.seat };
}

// Owner list: attach USDC reports (if the table exists) to the applications.
export async function attachUsdcReports(env, apps) {
  if (!apps.length) return apps;
  let rows = [];
  try { rows = ((await env.DB.prepare("SELECT application_id, tx_hash, amount_cents, status, reported_at, checked_at FROM aikin_usdc_payments").all()) || {}).results || []; }
  catch (err) { if (!/no such table/i.test(String(err && err.message))) throw err; }
  const by = new Map(rows.map((r) => [r.application_id, r]));
  return apps.map((a) => ({ ...a, usdc: usdcPublic(by.get(a.id)) }));
}
