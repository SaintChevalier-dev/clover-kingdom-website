// Solana USDC checkout: the Kingdom's own payment rail (2026-12-31). Self-contained module.
//
// Flow: POST /api/pay/solana/start (signed in) makes a checkout row with a fresh random one-time reference and
// returns a Solana Pay transfer-request URL. The person pays from their own wallet. POST /api/pay/solana/confirm
// (signed in, same member) looks the reference up on-chain over Solana JSON-RPC and grants the Member seat ONLY when
// the transaction is finalized, succeeded, carries the reference, and moved at least the price of the exact USDC mint
// into a token account owned by the configured recipient. Anything else refuses. RPC or database errors fail closed.
//
// No private keys or seeds: this module only reads the recipient's PUBLIC address from config and only reads the chain.
// Card checkout (Stripe today, a card fallback later) is untouched and stays the fallback path.
//
// Reuse: a member can run the same module pointed at their own wallet by setting KINGDOM_WALLET_ADDRESS to their own
// public address. Funds go straight from the payer to that wallet; nobody in between holds them.

import { billingAcrossGroup, isPaidStatus } from "./billing.js";
import { guestLockStatus } from "./penalties.js";

export const SOLANA_PAY_START = "/api/pay/solana/start";
export const SOLANA_PAY_CONFIRM = "/api/pay/solana/confirm";

export const DEVNET_USDC_MINT = "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU";
// Mainnet USDC mint (set USDC_MINT to this only when SOLANA_CLUSTER=mainnet-beta): EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v
export const MAINNET_USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
export const WALLET_PLACEHOLDER = "PLACEHOLDER_SET_KINGDOM_WALLET_PUBLIC_ADDRESS";
export const USDC_DECIMALS = 6;
export const CHECKOUT_TTL_MS = 30 * 60 * 1000;
const START_CAP_PER_HOUR = 10;
const MAX_SIGNATURES_CHECKED = 10;
const RPC_TIMEOUT_MS = 8000;

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const B58_INDEX = new Map([...B58].map((c, i) => [c, i]));

export function base58Encode(bytes) {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) { digits.push(carry % 58); carry = (carry / 58) | 0; }
  }
  let out = "1".repeat(zeros);
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

// Returns the decoded bytes, or null if the string is not base58.
export function base58Decode(str) {
  if (typeof str !== "string" || !str.length || str.length > 90) return null;
  let zeros = 0;
  while (zeros < str.length && str[zeros] === "1") zeros++;
  const bytes = [];
  for (let i = zeros; i < str.length; i++) {
    const v = B58_INDEX.get(str[i]);
    if (v === undefined) return null;
    let carry = v;
    for (let j = 0; j < bytes.length; j++) {
      carry += bytes[j] * 58;
      bytes[j] = carry & 0xff;
      carry >>= 8;
    }
    while (carry > 0) { bytes.push(carry & 0xff); carry >>= 8; }
  }
  const out = new Uint8Array(zeros + bytes.length);
  for (let i = 0; i < bytes.length; i++) out[zeros + bytes.length - 1 - i] = bytes[i];
  return out;
}

export function isPubkey(str) {
  const b = base58Decode(str);
  return !!b && b.length === 32;
}

export function isSignature(str) {
  const b = base58Decode(str);
  return !!b && b.length === 64;
}

// Fresh random 32-byte reference, base58. A reference is only a marker account key; it never signs anything.
export function newReference() {
  return base58Encode(crypto.getRandomValues(new Uint8Array(32)));
}

// "33" or "33.5" -> base units BigInt. Null if not a plain positive decimal with at most 6 decimals.
export function usdcToUnits(value) {
  const s = String(value == null ? "" : value).trim();
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(s)) return null;
  const [whole, frac = ""] = s.split(".");
  const units = BigInt(whole) * 10n ** BigInt(USDC_DECIMALS) + BigInt((frac + "0".repeat(USDC_DECIMALS)).slice(0, USDC_DECIMALS));
  return units > 0n ? units : null;
}

export function unitsToUsdc(units) {
  const u = BigInt(units);
  const whole = u / 10n ** BigInt(USDC_DECIMALS);
  const frac = (u % 10n ** BigInt(USDC_DECIMALS)).toString().padStart(USDC_DECIMALS, "0").replace(/0+$/, "");
  return frac ? whole + "." + frac : whole.toString();
}

export function solanaConfig(env) {
  const cluster = String((env && env.SOLANA_CLUSTER) || "devnet").trim();
  if (cluster !== "devnet" && cluster !== "mainnet-beta") return { error: "bad_cluster" };
  const recipient = String((env && env.KINGDOM_WALLET_ADDRESS) || "").trim();
  if (!recipient || recipient === WALLET_PLACEHOLDER || !isPubkey(recipient)) return { error: "wallet_not_configured" };
  const mint = String((env && env.USDC_MINT) || (cluster === "devnet" ? DEVNET_USDC_MINT : MAINNET_USDC_MINT)).trim();
  if (!isPubkey(mint)) return { error: "bad_mint" };
  // Keep devnet and mainnet mints from being mixed up.
  if (cluster === "devnet" && mint === MAINNET_USDC_MINT) return { error: "mint_cluster_mismatch" };
  if (cluster === "mainnet-beta" && mint === DEVNET_USDC_MINT) return { error: "mint_cluster_mismatch" };
  const price = String((env && env.MEMBER_PRICE_USDC) || "33").trim();
  const priceUnits = usdcToUnits(price);
  if (priceUnits === null) return { error: "bad_price" };
  let rpc = String((env && env.SOLANA_RPC_URL) || "").trim();
  if (!rpc) rpc = cluster === "devnet" ? "https://api.devnet.solana.com" : "https://api.mainnet-beta.solana.com";
  if (!/^https:\/\//.test(rpc)) return { error: "bad_rpc_url" };
  const label = String((env && env.SOLANA_PAY_LABEL) || "Clover Kingdom").slice(0, 64);
  return { cluster, recipient, mint, price: unitsToUsdc(priceUnits), priceUnits, rpc, label };
}

export function buildSolanaPayUrl({ recipient, amount, mint, reference, label, message }) {
  const q = new URLSearchParams();
  q.set("amount", amount);
  q.set("spl-token", mint);
  q.set("reference", reference);
  if (label) q.set("label", label);
  if (message) q.set("message", message);
  return "solana:" + recipient + "?" + q.toString();
}

// ---- JSON-RPC (read only) ----
export class RpcError extends Error {}

async function rpcCall(rpcUrl, method, params, fetchImpl) {
  const f = fetchImpl || fetch;
  let res;
  try {
    res = await f(rpcUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch (_) { throw new RpcError("rpc_unreachable"); }
  if (!res || !res.ok) throw new RpcError("rpc_http_" + (res && res.status));
  let data;
  try { data = await res.json(); } catch (_) { throw new RpcError("rpc_bad_json"); }
  if (!data || typeof data !== "object" || data.error || !("result" in data)) throw new RpcError("rpc_error");
  return data.result;
}

// ---- Verification (pure) ----
function keyAt(tx, index) {
  const msg = tx && tx.transaction && tx.transaction.message;
  const keys = (msg && Array.isArray(msg.accountKeys) ? msg.accountKeys : []).map((k) => (typeof k === "string" ? k : k && k.pubkey));
  const loaded = tx && tx.meta && tx.meta.loadedAddresses;
  const all = keys.concat(loaded && Array.isArray(loaded.writable) ? loaded.writable : [], loaded && Array.isArray(loaded.readonly) ? loaded.readonly : []);
  return all[index];
}

function allKeys(tx) {
  const msg = tx && tx.transaction && tx.transaction.message;
  const keys = (msg && Array.isArray(msg.accountKeys) ? msg.accountKeys : []).map((k) => (typeof k === "string" ? k : k && k.pubkey));
  const loaded = tx && tx.meta && tx.meta.loadedAddresses;
  return keys.concat(loaded && Array.isArray(loaded.writable) ? loaded.writable : [], loaded && Array.isArray(loaded.readonly) ? loaded.readonly : []);
}

function unitsOf(bal) {
  const a = bal && bal.uiTokenAmount && bal.uiTokenAmount.amount;
  return typeof a === "string" && /^\d+$/.test(a) ? BigInt(a) : null;
}

// Checks one getTransaction result (fetched at commitment "finalized"). Returns { ok: true, receivedUnits } or { ok: false, reason }.
export function verifyPayment(tx, { reference, mint, recipient, priceUnits }) {
  if (!tx || typeof tx !== "object") return { ok: false, reason: "not_finalized" };
  const meta = tx.meta;
  if (!meta || typeof meta !== "object") return { ok: false, reason: "not_finalized" };
  if (meta.err !== null && meta.err !== undefined) return { ok: false, reason: "transaction_failed" };
  if (!allKeys(tx).includes(reference)) return { ok: false, reason: "reference_missing" };
  const pre = Array.isArray(meta.preTokenBalances) ? meta.preTokenBalances : [];
  const post = Array.isArray(meta.postTokenBalances) ? meta.postTokenBalances : [];
  const idx = new Set([...pre, ...post].map((b) => b && b.accountIndex));
  let received = 0n;
  let sawRecipientOtherMint = false;
  let sawMintOtherOwner = false;
  for (const i of idx) {
    const before = pre.find((b) => b && b.accountIndex === i);
    const after = post.find((b) => b && b.accountIndex === i);
    const b = after || before;
    if (!b) continue;
    const owner = (after && after.owner) || (before && before.owner);
    const isRecipient = owner === recipient;
    const isMint = b.mint === mint;
    if (!isRecipient || !isMint) {
      if (isRecipient && !isMint) sawRecipientOtherMint = true;
      if (isMint && !isRecipient) sawMintOtherOwner = true;
      continue;
    }
    // The account at this index must be a token account, not the wallet itself.
    if (keyAt(tx, i) === recipient) continue;
    const preU = before ? unitsOf(before) : 0n;
    const postU = after ? unitsOf(after) : 0n;
    if (preU === null || postU === null) return { ok: false, reason: "bad_token_balance" };
    received += postU - preU;
  }
  if (received <= 0n) {
    if (sawRecipientOtherMint) return { ok: false, reason: "wrong_mint" };
    if (sawMintOtherOwner) return { ok: false, reason: "wrong_recipient" };
    return { ok: false, reason: "no_payment_to_recipient" };
  }
  if (received < BigInt(priceUnits)) return { ok: false, reason: "short_amount" };
  return { ok: true, receivedUnits: received };
}

// ---- Storage ----
async function checkoutByReference(env, reference) {
  return env.DB.prepare("SELECT reference, member_id, amount, amount_units, mint, recipient, cluster, status, signature, created_at, expires_at, confirmed_at FROM solana_checkouts WHERE reference = ?").bind(reference).first();
}

async function signatureUsed(env, signature) {
  const r = await env.DB.prepare("SELECT reference FROM solana_checkouts WHERE signature = ?").bind(signature).first();
  return !!r;
}

function paidOut(row, replay) {
  return { status: 200, body: { ok: true, paid: true, membershipPaid: true, reference: row.reference, signature: row.signature, amount: row.amount, replay: !!replay } };
}

// ---- Handlers. deps: { json, writeGuard, libraryAccess, isOwnerKey, fetchImpl, nowMs } ----
export async function handleSolanaPay(env, req, url, deps) {
  const path = url.pathname;
  if (path !== SOLANA_PAY_START && path !== SOLANA_PAY_CONFIRM) return null;
  const { json } = deps;
  if (req.method !== "POST") return json(env, { ok: false, error: "method_not_allowed" }, 405);
  let g;
  try { g = await deps.writeGuard(env, req, 2048, path); }
  catch (err) { throw err; }
  if (g.res) return g.res;
  const memberId = g.m && g.m.discord_id;
  if (!memberId) return json(env, { signedIn: false }, 401);
  try {
    const out = path === SOLANA_PAY_START ? await startCheckout(env, memberId, deps) : await confirmCheckout(env, memberId, g.body, deps);
    const r = json(env, out.body, out.status);
    if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter));
    return r;
  } catch (err) {
    if (err && err.name === "RevocationCheckUnavailable") throw err;
    console.error("[solana-pay] route failed closed: " + String((err && err.message) || err).slice(0, 160));
    return json(env, { ok: false, error: "payment_check_unavailable", message: "Try again shortly." }, 503);
  }
}

async function startCheckout(env, memberId, deps) {
  const cfg = solanaConfig(env);
  if (cfg.error) return { status: 503, body: { ok: false, error: cfg.error === "wallet_not_configured" ? "wallet_not_configured" : "solana_pay_not_configured" } };
  const gl = await guestLockStatus(env, memberId);
  if (gl.failed) return { status: 503, body: { ok: false, error: "revocation_check_unavailable" }, retryAfter: 30 };
  if (gl.locked) return { status: 403, body: { ok: false, error: "guest_locked" } };
  const grp = await billingAcrossGroup(env, memberId);
  if (grp.failed) return { status: 503, body: { ok: false, error: "billing_unavailable" }, retryAfter: 30 };
  if (grp.row && isPaidStatus(grp.row.status)) return { status: 409, body: { ok: false, error: "already_active" } };
  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  try {
    const since = new Date(nowMs - 3600e3).toISOString();
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM solana_checkouts WHERE member_id = ? AND created_at >= ?").bind(memberId, since).first();
    if (n && Number(n.n) >= START_CAP_PER_HOUR) return { status: 429, body: { ok: false, error: "too_many_checkouts" } };
  } catch (_) {
    return { status: 503, body: { ok: false, error: "payment_check_unavailable" }, retryAfter: 30 };
  }
  const created = new Date(nowMs).toISOString();
  const expires = new Date(nowMs + CHECKOUT_TTL_MS).toISOString();
  let reference = null;
  for (let i = 0; i < 3 && !reference; i++) {
    const ref = newReference();
    try {
      await env.DB.prepare("INSERT INTO solana_checkouts (reference, member_id, amount, amount_units, mint, recipient, cluster, status, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)")
        .bind(ref, memberId, cfg.price, cfg.priceUnits.toString(), cfg.mint, cfg.recipient, cfg.cluster, created, expires).run();
      reference = ref;
    } catch (err) {
      if (!/UNIQUE|PRIMARY/i.test(String((err && err.message) || err))) throw err;
    }
  }
  if (!reference) return { status: 503, body: { ok: false, error: "payment_check_unavailable" }, retryAfter: 30 };
  const url = buildSolanaPayUrl({ recipient: cfg.recipient, amount: cfg.price, mint: cfg.mint, reference, label: cfg.label, message: "Clover Kingdom membership, 1 month" });
  return { status: 200, body: { ok: true, reference, url, amount: cfg.price, mint: cfg.mint, recipient: cfg.recipient, cluster: cfg.cluster, expiresAt: expires } };
}

async function confirmCheckout(env, memberId, body, deps) {
  const reference = body && typeof body.reference === "string" ? body.reference.trim() : "";
  if (!isPubkey(reference)) return { status: 400, body: { ok: false, error: "bad_reference" } };
  const row = await checkoutByReference(env, reference);
  // Unknown and someone else's reference look the same, so references cannot be probed.
  if (!row || row.member_id !== memberId) return { status: 404, body: { ok: false, error: "no_such_checkout" } };
  if (row.status === "confirmed") return paidOut(row, true);
  const nowMs = deps.nowMs ? deps.nowMs() : Date.now();
  if (!(Date.parse(row.expires_at) > nowMs)) return { status: 410, body: { ok: false, paid: false, error: "checkout_expired" } };
  const rpc = solanaConfig({ ...env, KINGDOM_WALLET_ADDRESS: row.recipient, USDC_MINT: row.mint, SOLANA_CLUSTER: row.cluster, MEMBER_PRICE_USDC: row.amount });
  if (rpc.error) return { status: 503, body: { ok: false, error: "solana_pay_not_configured" } };

  let sigs;
  try {
    sigs = await rpcCall(rpc.rpc, "getSignaturesForAddress", [reference, { limit: MAX_SIGNATURES_CHECKED, commitment: "finalized" }], deps.fetchImpl);
  } catch (_) {
    return { status: 503, body: { ok: false, paid: false, error: "rpc_unavailable" }, retryAfter: 15 };
  }
  if (!Array.isArray(sigs)) return { status: 503, body: { ok: false, paid: false, error: "rpc_unavailable" }, retryAfter: 15 };
  if (!sigs.length) return { status: 202, body: { ok: true, paid: false, status: "pending", error: "payment_not_found" } };

  let lastReason = "payment_not_found";
  for (const s of sigs.slice(0, MAX_SIGNATURES_CHECKED)) {
    const signature = s && typeof s.signature === "string" ? s.signature : "";
    if (!isSignature(signature)) continue;
    if (s.err !== null && s.err !== undefined) { lastReason = "transaction_failed"; continue; }
    if (s.confirmationStatus && s.confirmationStatus !== "finalized") { lastReason = "not_finalized"; continue; }
    let tx;
    try {
      tx = await rpcCall(rpc.rpc, "getTransaction", [signature, { encoding: "jsonParsed", commitment: "finalized", maxSupportedTransactionVersion: 0 }], deps.fetchImpl);
    } catch (_) {
      return { status: 503, body: { ok: false, paid: false, error: "rpc_unavailable" }, retryAfter: 15 };
    }
    // A null result at commitment "finalized" means the transaction is not finalized yet.
    if (tx === null) { lastReason = "not_finalized"; continue; }
    const v = verifyPayment(tx, { reference, mint: row.mint, recipient: row.recipient, priceUnits: row.amount_units });
    if (!v.ok) { lastReason = v.reason; continue; }
    if (await signatureUsed(env, signature)) { lastReason = "signature_already_used"; continue; }
    return grant(env, row, signature, v.receivedUnits, nowMs);
  }
  const code = lastReason === "signature_already_used" ? 409 : 402;
  return { status: code, body: { ok: false, paid: false, error: lastReason } };
}

async function grant(env, row, signature, receivedUnits, nowMs) {
  const at = new Date(nowMs).toISOString();
  const periodEnd = new Date(nowMs + 31 * 86400e3).toISOString();
  const stmts = [
    env.DB.prepare("UPDATE solana_checkouts SET status = 'confirmed', signature = ?, confirmed_at = ? WHERE reference = ? AND status = 'pending' AND signature IS NULL").bind(signature, at, row.reference),
    env.DB.prepare("INSERT INTO solana_sales_log (sold_at, amount_usdc, member_id, reference, signature, cluster) SELECT ?, ?, member_id, reference, signature, cluster FROM solana_checkouts WHERE reference = ? AND signature = ? AND status = 'confirmed'")
      .bind(at, unitsToUsdc(receivedUnits), row.reference, signature),
    // Same Member seat the card path uses: member_billing status 'active'. Never downgrades or touches Stripe ids.
    env.DB.prepare("INSERT INTO member_billing (member_key, status, price_id, current_period_end, created_at, updated_at) SELECT member_id, 'active', 'solana_usdc', ?, ?, ? FROM solana_checkouts WHERE reference = ? AND signature = ? AND status = 'confirmed' " +
      "ON CONFLICT(member_key) DO UPDATE SET status = 'active', price_id = 'solana_usdc', current_period_end = excluded.current_period_end, updated_at = excluded.updated_at")
      .bind(periodEnd, at, at, row.reference, signature),
  ];
  try {
    if (typeof env.DB.batch === "function") await env.DB.batch(stmts);
    else for (const st of stmts) await st.run();
  } catch (err) {
    // Lost a race (same signature claimed elsewhere, or a concurrent confirm). Re-read and answer from stored state.
    const again = await checkoutByReference(env, row.reference);
    if (again && again.status === "confirmed" && again.member_id === row.member_id) return paidOut(again, true);
    if (/UNIQUE/i.test(String((err && err.message) || err))) return { status: 409, body: { ok: false, paid: false, error: "signature_already_used" } };
    throw err;
  }
  const done = await checkoutByReference(env, row.reference);
  if (!done || done.status !== "confirmed") throw new Error("grant_not_recorded");
  if (done.signature !== signature) return paidOut(done, true);
  return paidOut(done, false);
}
