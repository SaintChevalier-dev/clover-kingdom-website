import { handlePost as paragonCapacityPost, handleGet as paragonCapacityGet, handleOwnerRefresh as paragonCapacityOwnerRefresh } from "./paragon-capacity.js";
import {
  chargesAllowed,
  createCheckout,
  createPortal,
  handleWebhook,
  billingAcrossGroup,
  membershipRow,
  membershipView,
  syncCheckoutSession,
} from "./billing.js";
import { ownerRevoke, ownerUnrevoke } from "./revoke.js";
import { aliasGroupResult, revocationStatus } from "./revoke-state.js";
import { safeName, listPosts, questCount, createPost, patchPost, createReply, signUp, leave, validMonth, validDate, CALENDAR_POST_ROUTE, CALENDAR_REPLY_ROUTE, CALENDAR_SIGNUP_ROUTE } from "./calendar.js";
import { calendarAccess, accessForKey, memberCalendarRoute, isMemberCalendarRoute, calendarHeaders, purgeLapsedMemberCalendars } from "./member-calendar.js";
import { handleMemberRooms, MEMBER_ROOMS_NOTE } from "./member-rooms.js";
import { isOwnerKey, OWNER_DISCORD_ID, OWNER_EMAIL_ID, OWNER_GITHUB_ID, bindOwnerEnv } from "./owner-keys.js";
import { handleSiBridge } from "./si-bridge.js";
import { TIERS, STAFF_CODES, staffRankOf, siAccountFor, tierFromMe, logStaff, publicStaffLog, fullStaffLog, listRanks, listSiAccounts, grantRank, revokeRank, checkSiLogin, rankLevel } from "./ranks.js";
import { submitBugReport, listBugReports } from "./bug-reports.js";
import { applyPenalty, liftPenalty, listPenalties, searchMembers, guestLockStatus, recordIpSeen, ipIsBlocked, edgeInfo, BLOCK_MESSAGE } from "./penalties.js";
import { submitUniverseSearch } from "./universe-search.js";
import { universeFind, submitCatalog, ownCatalog, noteCatalog, catalogQueue, reviewCatalog, CATALOG_VERSION } from "./catalog.js";
import { buyStatus, startAssist, finishAssist } from "./buy.js";
import { createItemCheckout, readOrder, listConsumables, addConsumable, patchConsumable, MEMBER_ONLY_NOTE } from "./checkout.js";
import { safetyCheck } from "./safety-check.js";
import { createPurchaseIntent, syncPurchase, readPurchase, fulfillPurchase, fulfillmentQueue, MEMBER_PURCHASE_NOTE } from "./member-purchase.js";
import {
  listPublicOffers, createOfferCheckout, readOfferDelivery, upsertOfferDelivery, offerIdOk,
} from "./offers.js";
import { handleBeacon, ownerInsights, noteCatalogUse } from "./insights.js";
import { listScrolls, saveScroll, deleteScroll, SCROLL_ROUTE, SCROLL_BODY_MAX } from "./round-table-scrolls.js";
import { readOwnEss } from "./ess-me.js";
import { readOwnCards, addOwnCard, editOwnCard, removeOwnCard, validCardId } from "./cards-me.js";
import { publishLedger, setMkMap } from "./ess-publish.js";
import { essAudit } from "./ess-audit.js";
import {
  capabilitiesFor, meSeatKeyFields, readLoginRow, resolveOperator, revealSeatKey, revokeSeatKey, rotateSeatKey, seatColumnsMissing,
  SI_PER_MEMBER_LOGIN,
} from "./seat-key.js";
import {
  LOGIN_PROVIDERS, providerAllowed, providerOfKey, ensureSlotTables, retiredDoorTarget, rootFor, readSlots, publicSlots, doorsOf, applySlotSwap,
} from "./account-slots.js";
import { handleScrolls, isScrollRoute } from "./si-scrolls.js";
import { handleTribe, isTribeRoute } from "./tribe-manager.js";
import { slotRootFor } from "./account-slots.js";
import {
  aikinGateOn, gateView, submitApplication, listApplications, decideApplication, checkoutQuote, recordQuote, priceState, readLedger, ownerSetPrice,
  aikinPriceConfig, AIKIN_GATE_PATH, aikinSafe, reportUsdcTx, ownerCheckUsdc, attachUsdcReports,
} from "./aikin-gate.js";

// CKW auth Worker: Sign in with Discord (OAuth2 code flow + state + PKCE).
// Deploy target: auth.cloverkingdom.net ONLY (workers_dev = false). Never workers.dev.
// Scopes: identify + guilds.members.read (user token checks CKD membership; no bot token in this Worker).
// Routes: GET /auth/login, GET /auth/callback, POST /auth/logout, GET /api/me,
// GET /auth/github, GET /auth/github/callback (GitHub OAuth, PKCE, same session as Discord),
// POST /auth/email, GET /auth/email/verify (confirm page, read-only: mail scanners cannot burn the link),
// POST /auth/email/verify (the one-time link is used only here, after a human taps the button; same session as Discord),
// GET /api/roundtable, GET /api/feed (members only), POST /api/roundtable/vote (one member vote per open poll),
// GET /api/quests, POST /api/quests, POST /api/quests/update (a member's own quest cards).
// GET /api/essence, POST /api/essence (a member's own webverse progress; additive 2026-11-29).
// GET|POST /api/sage-pass, /api/sage-pass/verify carry Member recognition: mode member|public, operator, adaptiveBrainAllowed (2026-12-12).
// POST /api/seat-key/rotate (1 SI per Member login: replaces the one seat key; 2026-12-12).
// POST /api/essence/turn (server awards one chat turn: 3 s gap, 60 a day), POST /api/essence/carry (one-time guest carry, max 20; additive 2026-12-10).
// GET /api/library-access (read-only: paid/owner library tier for Sage; additive 2026-11-29).
// POST /auth/billing/checkout, POST /auth/billing/portal, POST /auth/billing/sync (logged-in member; inert without Stripe keys).
// POST /auth/billing/webhook (Stripe signatures; no cookie).
// AIKin gate (aikin-gate.js, schema 0039; local build 2026-12-31): GET /api/aikin/gate, POST /api/aikin/apply (signed in),
// GET /api/owner/aikin/applications, POST /api/owner/aikin/decide, GET|POST /api/owner/aikin/price (owner session only),
// GET /api/login-providers (public: which login doors are configured). With AIKIN_GATE=on, POST /auth/billing/checkout opens
// only for an approved applicant, at the current rising price.
// GET /api/offers (public metadata + live status; signed-in members also get owned). POST /api/offers/:offerId/checkout (one-time, fail closed).
// GET /api/offers/entitlements/:offerId/delivery (paid or owner only). POST /api/owner/offers/delivery (owner vault upsert).
// POST /api/owner/membership/revoke, POST /api/owner/membership/unrevoke (owner session only).
// PAID_LOGIN_GATE stays off: guests keep free public Sage; joining unlocks member tier.
// When the gate is later turned on, login still works so an unpaid person can check out (SL9: checkout requires a logged-in session, never anonymous).
// Member-tier routes then re-check paid status on each request (SL8) instead of trusting an old session.
// Owner keys stay exempt from the Sage lease and are not given a special rate-limit bypass in this Worker (design choice for Saint Chevalier; SL12/SL16 left as is).
// GET|POST /api/round-table/scrolls, DELETE /api/round-table/scrolls/:id (a paid Member's own tabled Round Table Scrolls; migration 0016, 2026-12-13).
// The only delete route is a Member removing their own saved scroll. Quests archive by flag. Polls, seat votes and SI feed items stay read-only.
// Tokens: the Discord access token is used once in memory; the refresh token is never read or stored.
const COOKIE = "__Host-ckw_session";
const FLOW = "__Host-ckw_oauth";
const GH_FLOW = "__Host-ckw_ghoauth";
const GITHUB = "https://github.com";
const GH_API = "https://api.github.com";
export const SESSION_HOURS = 24;
// Owner recognition (Saint Chevalier, the Wizard King): Discord, email-door, and GitHub keys.
// GitHub member key gh:223178989 is from the 2026-11-27 playtest record and the live library owner list.
// Owner keys live in owner-keys.js (shared with billing.js and revoke-state.js). Re-exported for existing callers.
export { isOwnerKey };
const DISCORD = "https://discord.com";
const API = "https://discord.com/api/v10";

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const rand = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const now = () => new Date().toISOString();

export function parseCookies(h) {
  const out = {};
  (h || "").split(/;\s*/).forEach((p) => { const i = p.indexOf("="); if (i > 0) out[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
  return out;
}
const setCookie = (name, val, maxAge) => `${name}=${encodeURIComponent(val)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

export const SECURITY_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cache-Control": "no-store",
};
// A route may set its own CSP / Referrer-Policy (the email confirm page does); everything else gets the strict defaults.
function secure(res) { for (const [k, v] of Object.entries(SECURITY_HEADERS)) { if ((k === "Content-Security-Policy" || k === "Referrer-Policy") && res.headers.has(k)) continue; res.headers.set(k, v); } return res; }
function cors(env, res) {
  res.headers.set("Access-Control-Allow-Origin", env.SITE_ORIGIN);
  res.headers.set("Access-Control-Allow-Credentials", "true");
  res.headers.set("Vary", "Origin");
  return res;
}
const json = (env, body, status = 200) => cors(env, new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } }));
const redirect = (url, cookies = []) => { const h = new Headers({ Location: url }); cookies.forEach((c) => h.append("Set-Cookie", c)); return new Response(null, { status: 302, headers: h }); };

export async function audit(env, actor, action, detail) {
  await env.DB.prepare("INSERT INTO audit_log (at, actor_discord_id, action, detail) VALUES (?, ?, ?, ?)").bind(now(), actor, action, detail ? JSON.stringify(detail) : null).run();
}

// B2: the revocation check could not be completed (database error, or the revocation table missing in live
// mode). Access is not granted, but the session is kept and the caller gets 503 "try again shortly" instead of
// being treated as logged out or revoked.
export class RevocationCheckUnavailable extends Error {
  constructor() { super("revocation_check_unavailable"); this.name = "RevocationCheckUnavailable"; }
}
export const TRY_AGAIN_MESSAGE = "Try again shortly.";
function unavailableJson(env) {
  const r = json(env, { error: "revocation_check_unavailable", message: TRY_AGAIN_MESSAGE }, 503);
  r.headers.set("Retry-After", "30");
  return r;
}
async function revocationGate(env, memberKey) {
  const s = await revocationStatus(env, memberKey);
  if (s.failed) throw new RevocationCheckUnavailable();
  return s.revoked;
}

// E1: a ban follows the link on every request, not only at login. If ANY key in the member's linked group
// (the session's own key, its canonical member, other aliases) is blocked, the session is not accepted. A failed
// alias or members read is a failed check (RevocationCheckUnavailable, so retryable 503), never "not banned".
// A missing member_aliases table just means there are no links (aliasGroupResult already treats it that way).
export async function groupBlocked(env, memberKey) {
  const group = await aliasGroupResult(env, memberKey);
  if (group.failed) throw new RevocationCheckUnavailable();
  for (const k of group.keys) {
    let r;
    try { r = await env.DB.prepare("SELECT blocked FROM members WHERE discord_id = ?").bind(k).first(); }
    catch (_) { throw new RevocationCheckUnavailable(); }
    if (r && r.blocked) return true;
  }
  return false;
}

// Knight fix 2 (2026-12-12): a revoked seat key beats an active paid subscription. If the member's own login row,
// or any row in its linked group, has seat_key_revoked_at, the session is not accepted (same reach as E1 bans).
// Owner keys can never be seat-key revoked and ignore revocations inherited from linked keys (G2 rule).
// Migration 0010 not applied yet ("no such column") means no seat key data: not revoked. Any other read error is a
// failed check (retryable 503), never "not revoked".
export async function groupSeatKeyRevoked(env, memberKey) {
  if (!memberKey || isOwnerKey(memberKey)) return false;
  const group = await aliasGroupResult(env, memberKey);
  if (group.failed) throw new RevocationCheckUnavailable();
  for (const k of [memberKey, ...group.keys]) {
    if (isOwnerKey(k)) continue;
    let r;
    try { r = await env.DB.prepare("SELECT seat_key_revoked_at FROM members WHERE discord_id = ?").bind(k).first(); }
    catch (e) {
      if (seatColumnsMissing(e)) return false;
      throw new RevocationCheckUnavailable();
    }
    if (r && r.seat_key_revoked_at) return true;
  }
  return false;
}

export async function sessionMember(env, req) {
  const tok = parseCookies(req.headers.get("Cookie"))[COOKIE];
  if (!tok) return null;
  let row;
  try {
    row = await env.DB.prepare(
      "SELECT m.discord_id, m.display_name, m.is_si, m.owner_discord_id FROM sessions s JOIN members m ON m.discord_id = s.discord_id " +
      "WHERE s.id_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ? AND m.blocked = 0 AND s.session_epoch = m.session_epoch"
    ).bind(await sha256(tok), now()).first();
  } catch (err) {
    // F3: the session lookup could not be read. That is not "signed out": throw so the caller answers a retryable
    // 503 (Retry-After: 30) instead of 401. A genuinely missing, expired, revoked or banned session is still null.
    console.error("[auth][db-error] session lookup failed; answering 503 try again: " + String((err && err.message) || err).slice(0, 160));
    throw new RevocationCheckUnavailable();
  }
  if (!row) return null;
  if (await revocationGate(env, row.discord_id)) return null;
  // G2: an owner key is exempt from bans inherited from OTHER keys in its linked group (a blocked alias must not lock
  // the owner out). A ban on the owner key itself still applies: the session query above requires m.blocked = 0.
  if (!isOwnerKey(row.discord_id) && await groupBlocked(env, row.discord_id)) return null;
  if (await groupSeatKeyRevoked(env, row.discord_id)) return null;
  return row;
}

// Rate limit (Workers rate-limit binding). Missing binding = fail closed (deploy gate).
async function limited(env, req, route) {
  if (!env.AUTH_LIMITER) return true;
  const ip = req.headers.get("CF-Connecting-IP") || "unknown";
  const { success } = await env.AUTH_LIMITER.limit({ key: route + ":" + ip });
  return !success;
}

async function login(env) {
  const state = rand(), verifier = rand(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const u = new URL(DISCORD + "/oauth2/authorize");
  u.search = new URLSearchParams({ response_type: "code", client_id: env.DISCORD_CLIENT_ID, scope: "identify guilds.members.read",
    redirect_uri: env.AUTH_ORIGIN + "/auth/callback", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  return redirect(u.toString(), [setCookie(FLOW, state + "." + verifier, 600)]);
}

// Revoke the session from any previous cookie (flag, not delete).
async function revokePrev(env, req) {
  const prev = parseCookies(req.headers.get("Cookie"))[COOKIE];
  if (prev) await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id_hash = ? AND revoked_at IS NULL").bind(now(), await sha256(prev)).run();
}

// Audit-safe error code: only our own short snake_case codes pass; anything else (which could carry a token) becomes "unexpected".
export function safeErr(err) {
  const m = String((err && err.message) || "");
  return /^[a-z_]{1,32}(_\d{3})?$/.test(m) ? m : "unexpected";
}

async function callback(env, req, url) {
  const clear = setCookie(FLOW, "", 0);
  const back = (why) => redirect(env.SITE_ORIGIN + "/base/?login=" + why, [clear, setCookie(LINK_FLOW, "", 0)]);
  let actor = null;
  try {
    const flow = parseCookies(req.headers.get("Cookie"))[FLOW] || "";
    const [state, verifier] = flow.split(".");
    const code = url.searchParams.get("code");
    if (!state || !verifier || !code || url.searchParams.get("state") !== state) { await audit(env, null, "login_bad_state", null); return back("failed"); }
    const tr = await fetch(API + "/oauth2/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: env.AUTH_ORIGIN + "/auth/callback",
        client_id: env.DISCORD_CLIENT_ID, client_secret: env.DISCORD_CLIENT_SECRET, code_verifier: verifier }) });
    if (!tr.ok) throw new Error("token_status_" + tr.status);
    const access_token = (await tr.json()).access_token; // refresh_token deliberately ignored, never stored
    if (typeof access_token !== "string" || !access_token) throw new Error("no_access_token");
    const auth = { headers: { Authorization: "Bearer " + access_token } };
    const ur = await fetch(API + "/users/@me", auth);
    if (!ur.ok) throw new Error("user_status_" + ur.status);
    const user = await ur.json();
    if (!user || typeof user.id !== "string") throw new Error("no_user_id");
    actor = user.id;
    // A Discord login swapped out of its slot opens its own separate account, never the old root account.
    const retiredDoor = await retiredDoorTarget(env, user.id);
    const doorId = retiredDoor.key;
    // Server-side gate, re-checked on every login: must be in the CKD server.
    const gr = await fetch(`${API}/users/@me/guilds/${env.CKD_GUILD_ID}/member`, auth);
    if (!gr.ok) { await revokePrev(env, req); await audit(env, user.id, "login_not_ckd_member", null); return back("not_member"); }
    const gm = await gr.json();
    const name = String(gm.nick || user.global_name || user.username || "member").slice(0, 64);
    const linkFlow = readLinkFlow(req, url, "discord");
    if (linkFlow) return finishLink(env, req, linkFlow, user.id, name, [clear, setCookie(LINK_FLOW, "", 0)]);
    const avatar = typeof user.avatar === "string" && /^(a_)?[0-9a-f]{32}$/.test(user.avatar) ? user.avatar : null; // identify scope, no new scope
    const t = now();
    // Add or edit, never delete. is_si stays 0 (no setter until an owner-confirm flow exists).
    await env.DB.prepare("INSERT INTO members (discord_id, display_name, is_si, owner_discord_id, blocked, session_epoch, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, NULL, 0, 0, ?, ?, ?) " +
      "ON CONFLICT(discord_id) DO UPDATE SET display_name = excluded.display_name, last_verified_at = excluded.last_verified_at, updated_at = excluded.updated_at")
      .bind(doorId, name, t, t, t).run();
    let m = await env.DB.prepare("SELECT blocked, session_epoch FROM members WHERE discord_id = ?").bind(doorId).first();
    if (!m || m.blocked) { await audit(env, user.id, "login_blocked", null); return back("failed"); }
    try {
      if (await revocationGate(env, doorId)) { await audit(env, user.id, "login_revoked", null); return back("failed"); }
    } catch (e) {
      if (e instanceof RevocationCheckUnavailable) return unavailableJson(env);
      throw e;
    }
    // C2: resolve a Discord id that is an alias to its canonical member, same as the GitHub and email doors.
    // Revocation on the alias pair is already covered by revocationGate above (it reads every alias key).
    const canon = retiredDoor.retired ? { sessionId: doorId, member: m } : await canonicalFor(env, user.id, m);
    if (canon.denied) { await audit(env, user.id, "login_blocked", { linked: true }); return back("failed"); }
    const sessionId = canon.sessionId;
    m = canon.member;
    const paidGate = await mayIssueSession(env, sessionId);
    if (!paidGate.ok) { await audit(env, sessionId, "login_not_paid", null); return back("not_paid"); }
    await env.DB.prepare("INSERT INTO member_profile (discord_id, avatar_hash, updated_at) VALUES (?, ?, ?) ON CONFLICT(discord_id) DO UPDATE SET avatar_hash = excluded.avatar_hash, updated_at = excluded.updated_at")
      .bind(user.id, avatar, t).run();
    // Revoke the session from any previous cookie (flag, not delete).
    await revokePrev(env, req);
    const tok = rand(32);
    const exp = new Date(Date.now() + SESSION_HOURS * 3600e3).toISOString();
    await env.DB.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(await sha256(tok), sessionId, m.session_epoch, t, exp).run();
    await recordIpSeen(env, sessionId, req.headers.get("CF-Connecting-IP") || "");
    await audit(env, user.id, "login", null);
    return redirect(env.SITE_ORIGIN + "/base/?login=ok", [clear, setCookie(COOKIE, tok, SESSION_HOURS * 3600)]);
  } catch (err) {
    if (err instanceof RevocationCheckUnavailable) return unavailableJson(env);
    try { await audit(env, actor, "login_error", { error: safeErr(err) }); } catch (_) { /* still fail closed */ }
    return back("failed");
  }
}

// One member, every door: if this door key is a proven alias of a canonical member, the session belongs to the
// canonical member. Used by the Discord callback and by the GitHub/email path (issueSession).
// SL6: a ban follows the link. If ANY member in the alias group (door key, canonical member, other aliases) is
// blocked, the login is denied ({ denied: "blocked" }); a blocked canonical member is never skipped.
// D1: an alias read error is a failed check (RevocationCheckUnavailable, so 503 "try again"), never a silent
// fall back to the door key. A missing member_aliases table just means there are no links.
async function slotRootForSafe(env, id) { try { return await slotRootFor(env, id); } catch (_) { return null; } }

export async function canonicalFor(env, id, m) {
  const group = await aliasGroupResult(env, id);
  if (group.failed) throw new RevocationCheckUnavailable();
  // G2: a login door that is an owner key skips bans inherited from linked keys (its own ban was checked by the
  // caller: `if (!m || m.blocked)`). A non-owner door still follows every linked ban, even one linked to the owner.
  const doorIsOwner = isOwnerKey(id);
  for (const k of group.keys) {
    if (doorIsOwner) break;
    const r = await env.DB.prepare("SELECT blocked FROM members WHERE discord_id = ?").bind(k).first();
    if (r && r.blocked) return { denied: "blocked", sessionId: id, member: m };
  }
  let al = null;
  try {
    al = await env.DB.prepare("SELECT member_key FROM member_aliases WHERE alias_key = ?").bind(id).first();
  } catch (err) {
    const msg = String((err && err.message) || err || "");
    if (!(/no such table/i.test(msg) && /member_aliases/i.test(msg))) throw new RevocationCheckUnavailable();
  }
  // Login slots (1 per technology): a door linked through the slot table lands on its root account too.
  if (!al || !al.member_key) {
    const slotRoot = await slotRootForSafe(env, id);
    if (slotRoot) al = { member_key: slotRoot };
  }
  let sessionId = id;
  if (al && al.member_key && al.member_key !== id) {
    const cm = await env.DB.prepare("SELECT blocked, session_epoch FROM members WHERE discord_id = ?").bind(al.member_key).first();
    // H1: never move a non-owner door key onto an owner main account. Owner rights come only from a door key that is
    // itself in the owner list. The session stays on the door key (no owner rights). Choice documented in GO_LIVE.md.
    if (isOwnerKey(al.member_key) && !doorIsOwner) { /* stay on the non-owner door key */ }
    // Amber 1: an owner door key is never moved onto a non-owner main account (it would lose its owner rights).
    else if (doorIsOwner && !isOwnerKey(al.member_key)) { /* stay on the owner door key */ }
    // G2: an owner door never takes a session on a blocked canonical member; it keeps its own (unbanned) key.
    else if (cm && cm.blocked && doorIsOwner) { /* stay on the owner door key */ }
    else if (cm) { if (cm.blocked) return { denied: "blocked", sessionId: id, member: m }; sessionId = al.member_key; m = cm; }
  }
  return { sessionId, member: m };
}

// Shared member upsert + session issue for the non-Discord doors (GitHub, email).
// Same members/sessions tables, same hashed-token session, same 24h window as the Discord callback.
// The member key rides the discord_id column with a provider prefix: "gh:<github id>", "em:<sha256 of email>".
async function issueSession(env, req, id, name) {
  const t = now();
  const retiredDoor = await retiredDoorTarget(env, id);
  const doorKey = id;
  id = retiredDoor.key;
  await env.DB.prepare("INSERT INTO members (discord_id, display_name, is_si, owner_discord_id, blocked, session_epoch, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, NULL, 0, 0, ?, ?, ?) " +
    "ON CONFLICT(discord_id) DO UPDATE SET display_name = excluded.display_name, last_verified_at = excluded.last_verified_at, updated_at = excluded.updated_at")
    .bind(id, String(name || "member").slice(0, 64), t, t, t).run();
  let m = await env.DB.prepare("SELECT blocked, session_epoch FROM members WHERE discord_id = ?").bind(id).first();
  if (!m || m.blocked) return null;
  if (await revocationGate(env, id)) { try { await audit(env, id, "login_revoked", null); } catch (_) {} return null; }
  // One member, every door: if this door key is a proven alias of a canonical member,
  // the session is issued to the canonical member, so the instance is one and persistent.
  const canon = retiredDoor.retired ? { sessionId: id, member: m } : await canonicalFor(env, id, m);
  if (canon.denied) { try { await audit(env, id, "login_blocked", { linked: true }); } catch (_) {} return null; }
  const sessionId = canon.sessionId;
  m = canon.member;
  if (await revocationGate(env, sessionId)) { try { await audit(env, sessionId, "login_revoked", null); } catch (_) {} return null; }
  const paidGate = await mayIssueSession(env, sessionId);
  if (!paidGate.ok) { try { await audit(env, sessionId, "login_not_paid", null); } catch (_) {} return null; }
  await revokePrev(env, req);
  const tok = rand(32);
  const exp = new Date(Date.now() + SESSION_HOURS * 3600e3).toISOString();
  await env.DB.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(await sha256(tok), sessionId, m.session_epoch, t, exp).run();
  await recordIpSeen(env, sessionId, req.headers.get("CF-Connecting-IP") || "");
  return tok;
}

async function githubLogin(env) {
  const back = () => redirect(env.SITE_ORIGIN + "/base/?login=failed");
  if (!env.GITHUB_CLIENT_ID) return back();
  const state = rand(), verifier = rand(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const u = new URL(GITHUB + "/login/oauth/authorize");
  u.search = new URLSearchParams({ response_type: "code", client_id: env.GITHUB_CLIENT_ID, scope: "read:user",
    redirect_uri: env.AUTH_ORIGIN + "/auth/github/callback", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  return redirect(u.toString(), [setCookie(GH_FLOW, state + "." + verifier, 600)]);
}

async function githubCallback(env, req, url) {
  const clear = setCookie(GH_FLOW, "", 0);
  const back = (why) => redirect(env.SITE_ORIGIN + "/base/?login=" + why, [clear, setCookie(LINK_FLOW, "", 0)]);
  let actor = null;
  try {
    if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET) { await audit(env, null, "login_github_not_configured", null); return back("failed"); }
    const flow = parseCookies(req.headers.get("Cookie"))[GH_FLOW] || "";
    const [state, verifier] = flow.split(".");
    const code = url.searchParams.get("code");
    if (!state || !verifier || !code || url.searchParams.get("state") !== state) { await audit(env, null, "login_github_bad_state", null); return back("failed"); }
    const tr = await fetch(GITHUB + "/login/oauth/access_token", { method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: env.AUTH_ORIGIN + "/auth/github/callback",
        client_id: env.GITHUB_CLIENT_ID, client_secret: env.GITHUB_CLIENT_SECRET, code_verifier: verifier }) });
    if (!tr.ok) throw new Error("token_status_" + tr.status);
    const access_token = (await tr.json()).access_token;
    if (typeof access_token !== "string" || !access_token) throw new Error("no_access_token");
    const ur = await fetch(GH_API + "/user", { headers: { Authorization: "Bearer " + access_token, "User-Agent": "ckw-auth", "Accept": "application/vnd.github+json" } });
    if (!ur.ok) throw new Error("user_status_" + ur.status);
    const user = await ur.json();
    if (!user || (typeof user.id !== "number" && typeof user.id !== "string")) throw new Error("no_user_id");
    actor = "gh:" + user.id;
    const linkFlow = readLinkFlow(req, url, "github");
    if (linkFlow) return finishLink(env, req, linkFlow, actor, String(user.login || user.name || "").slice(0, 64), [clear, setCookie(LINK_FLOW, "", 0)]);
    const tok = await issueSession(env, req, actor, user.name || user.login || "member");
    if (!tok) { await audit(env, actor, "login_blocked", null); return back("failed"); }
    await audit(env, actor, "login_github", null);
    return redirect(env.SITE_ORIGIN + "/base/?login=ok", [clear, setCookie(COOKIE, tok, SESSION_HOURS * 3600)]);
  } catch (err) {
    if (err instanceof RevocationCheckUnavailable) return unavailableJson(env);
    try { await audit(env, actor, "login_github_error", { error: safeErr(err) }); } catch (_) { /* still fail closed */ }
    return back("failed");
  }
}

async function emailRequest(env, req) {
  // The site sends the form with fetch + Accept: application/json so the page never reloads (2026-11-28 fix);
  // a plain form post (no JS) still gets the old redirect.
  const wantsJson = (req.headers.get("Accept") || "").includes("application/json");
  const back = (why) => wantsJson ? json(env, { ok: why === "email_sent", login: why }, why === "email_sent" ? 200 : 400) : redirect(env.SITE_ORIGIN + "/base/?login=" + why);
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { error: "bad_origin" }, 403);
  let email = "";
  try { const fd = await req.formData(); email = String(fd.get("email") || "").trim().toLowerCase(); } catch (_) { email = ""; }
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return back("failed");
  if (!env.RESEND_API_KEY) { await audit(env, null, "email_login_not_configured", null); return json(env, { error: "email_not_configured" }, 503); }
  const token = rand(32);
  const t = now();
  const exp = new Date(Date.now() + 15 * 60e3).toISOString();
  await env.DB.prepare("DELETE FROM email_tokens WHERE email = ?").bind(email).run();
  await env.DB.prepare("INSERT INTO email_tokens (token_hash, email, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)").bind(await sha256(token), email, t, exp).run();
  const link = env.AUTH_ORIGIN + "/auth/email/verify?token=" + encodeURIComponent(token);
  const sr = await fetch("https://api.resend.com/emails", { method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.RESEND_API_KEY },
    body: JSON.stringify({ from: "Clover Kingdom <login@cloverkingdom.net>", to: [email],
      subject: "Your Clover Kingdom login link",
      text: "Here is your one-time login link for the Clover Kingdom. It works once and expires in 15 minutes.\n\n" + link + "\n\nOpen it in the same browser you used on cloverkingdom.net, then tap Log me in.\nIf you did not ask for this, ignore this email.",
      html: "<p>Here is your one-time login link for the Clover Kingdom. It works once and expires in 15 minutes.</p><p><a href=\"" + link + "\">Log in to the Clover Kingdom</a></p><p>Open it in the same browser you used on cloverkingdom.net, then tap <b>Log me in</b>.</p><p>If you did not ask for this, ignore this email.</p>" }) });
  if (!sr.ok) { await audit(env, null, "email_send_error", { error: "send_status_" + sr.status }); return json(env, { error: "email_send_failed" }, 502); }
  await audit(env, null, "email_login_sent", null);
  return back("email_sent");
}

// GET: a read-only confirm page. Mail scanners and link previews (Outlook, Gmail, Defender) fetch links with GET;
// before 2026-11-28 that GET used the one-time token. Now GET only checks it and shows a button.
async function emailVerifyPage(env, url) {
  const token = url.searchParams.get("token") || "";
  const ok = /^[A-Za-z0-9_-]{20,64}$/.test(token) &&
    !!(await env.DB.prepare("SELECT 1 AS x FROM email_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").bind(await sha256(token), now()).first());
  const site = env.SITE_ORIGIN;
  const body = ok
    ? '<h1>Log in to the Clover Kingdom</h1><p>Tap the button to finish logging in.</p>' +
      '<form method="post" action="/auth/email/verify"><input type="hidden" name="token" value="' + token + '"><button type="submit">Log me in</button></form>'
    : '<h1>This login link has expired or was already used</h1><p>Links work once and last 15 minutes. Ask for a new one on the site.</p>' +
      '<p><a href="' + site + '/">Back to cloverkingdom.net</a></p>';
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex"><title>Clover Kingdom login</title><style>' +
    'body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0a0b;color:#e8e4d8;font:16px/1.5 system-ui,sans-serif}' +
    'main{max-width:420px;padding:28px;border:1px solid rgba(201,164,76,.5);border-radius:10px;text-align:center}' +
    'h1{font-size:1.25rem;color:#ffd98a;margin:0 0 8px}a{color:#ffd98a}' +
    'button{margin-top:12px;font:inherit;font-weight:600;padding:10px 22px;border-radius:8px;border:1px solid #c9a44c;background:#c9a44c;color:#111;cursor:pointer}' +
    '</style></head><body><main>' + body + '</main></body></html>';
  return new Response(html, { status: ok ? 200 : 410, headers: {
    "Content-Type": "text/html; charset=utf-8",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' " + site + "; frame-ancestors 'none'; base-uri 'none'",
    "Referrer-Policy": "same-origin",
  } });
}

// POST (from the confirm page): uses the one-time token, issues the session cookie, sends the visitor home signed in.
async function emailVerify(env, req) {
  const back = (why) => redirect(env.SITE_ORIGIN + "/base/?login=" + why);
  const origin = req.headers.get("Origin");
  if (origin && origin !== env.AUTH_ORIGIN) return json(env, { error: "bad_origin" }, 403);
  let token = "";
  try { const fd = await req.formData(); token = String(fd.get("token") || ""); } catch (_) { token = ""; }
  if (!token) return back("failed");
  const row = await env.DB.prepare("SELECT email FROM email_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").bind(await sha256(token), now()).first();
  if (!row) { await audit(env, null, "email_verify_bad", null); return back("failed"); }
  const email = String(row.email);
  const id = "em:" + (await sha256(email));
  /* never show any part of the email publicly (Knight 2026-12-13): an email-door member is "Member" plus 4 random letters until they pick a name */
  const name = "Member " + id.slice(3, 7).toUpperCase(); /* steady across logins, derived from the one-way hash, never the address */
  const tokenHash = await sha256(token);
  // C1: atomic claim BEFORE the session is issued. Of two concurrent posts of the same link, only the one
  // whose UPDATE changes a row goes on; the other is refused.
  const claimedAt = now();
  const claim = await env.DB.prepare(
    "UPDATE email_tokens SET used_at = ? WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?"
  ).bind(claimedAt, tokenHash, claimedAt).run();
  if (!claim || !claim.meta || Number(claim.meta.changes || 0) !== 1) {
    await audit(env, null, "email_verify_already_used", null);
    return back("failed");
  }
  // B2/C1: if the revocation check cannot be completed, answer 503 "try again" and release the claim
  // (only if it still holds the value this request set), so the link can be retried.
  const releaseClaim = async () => {
    try {
      await env.DB.prepare("UPDATE email_tokens SET used_at = NULL WHERE token_hash = ? AND used_at = ?").bind(tokenHash, claimedAt).run();
    } catch (_) { /* link stays used; the member can ask for a new one */ }
  };
  // Email slot swap: a pending link confirmation attaches this address to the signed-in root account and keeps the current session.
  const slotLink = await takeEmailSlotLink(env, tokenHash);
  if (slotLink) {
    const m = await sessionMember(env, req);
    const root = await rootFor(env, slotLink.root_key);
    if (!m || (await rootFor(env, m.discord_id)) !== root) return redirect(env.SITE_ORIGIN + "/base/?slot=signed_out&provider=email");
    const out = await applySlotSwap(env, root, "email", id, null, { checkLinkAllowed, audit });
    const res = redirect(env.SITE_ORIGIN + "/base/?slot=" + (out.ok ? "swapped" : (out.error === "slot_taken" ? "taken" : "failed")) + "&provider=email");
    return new Response(null, { status: 303, headers: res.headers });
  }
  let tok;
  try {
    tok = await issueSession(env, req, id, name);
  } catch (e) {
    if (e instanceof RevocationCheckUnavailable) { await releaseClaim(); return unavailableJson(env); }
    throw e;
  }
  // Email slot swap: a pending link confirmation attaches this address to the signed-in root account instead of logging in.
  if (!tok) { await audit(env, id, "login_blocked", null); return back("failed"); }
  await audit(env, id, "login_email", null);
  const res = redirect(env.SITE_ORIGIN + "/base/?login=ok", [setCookie(COOKIE, tok, SESSION_HOURS * 3600)]);
  return new Response(null, { status: 303, headers: res.headers }); // 303: the browser follows with GET
}

async function logout(env, req) {
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { error: "bad_origin" }, 403); // CSRF guard
  const tok = parseCookies(req.headers.get("Cookie"))[COOKIE];
  if (tok) {
    let m = null;
    // Logging out must always work: an unreadable revocation log only costs the audit name, not the logout.
    try { m = await sessionMember(env, req); } catch (e) { if (!(e instanceof RevocationCheckUnavailable)) throw e; }
    await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE id_hash = ? AND revoked_at IS NULL").bind(now(), await sha256(tok)).run();
    await audit(env, m ? m.discord_id : null, "logout", null);
  }
  const res = json(env, { ok: true });
  res.headers.append("Set-Cookie", setCookie(COOKIE, "", 0));
  return res;
}

// Members-only reads. Same session check as /api/me; 401 with no data otherwise.
export async function roundtable(env, member) {
  const seats = (await env.DB.prepare("SELECT seat, lane, crest FROM roundtable_seats ORDER BY sort_key").all()).results || [];
  const polls = (await env.DB.prepare("SELECT id, title, question, opened_on, venue, status, outcome, human_note, tally_note, options_json FROM roundtable_polls ORDER BY sort_key DESC").all()).results || [];
  const votes = (await env.DB.prepare("SELECT poll_id, seat, pick, backup, reason FROM roundtable_votes").all()).results || [];
  const mv = (await env.DB.prepare("SELECT poll_id, pick, COUNT(*) AS n FROM member_votes GROUP BY poll_id, pick").all()).results || [];
  const mine = member ? ((await env.DB.prepare("SELECT poll_id, pick FROM member_votes WHERE discord_id = ?").bind(member.discord_id).all()).results || []) : [];
  const tally = {}, my = {};
  for (const r of mv) (tally[r.poll_id] = tally[r.poll_id] || {})[r.pick] = Number(r.n) || 0;
  for (const r of mine) my[r.poll_id] = r.pick;
  const by = {};
  for (const v of votes) (by[v.poll_id] = by[v.poll_id] || []).push({ seat: v.seat, pick: v.pick, backup: v.backup, reason: v.reason });
  return {
    seats,
    polls: polls.map((p) => {
      let options = [];
      try { options = JSON.parse(p.options_json); } catch (_) { options = []; }
      return { id: p.id, title: p.title, question: p.question, openedOn: p.opened_on, venue: p.venue, status: p.status,
        outcome: p.outcome, humanNote: p.human_note, tallyNote: p.tally_note, options, votes: by[p.id] || [],
        memberVotes: tally[p.id] || {}, myPick: my[p.id] || null };
    }),
  };
}
// Member quest cards for the members-only feed. Hides banned members (m.blocked) and members with an
// active revocation, decided from the revocation log by the same check the access paths use
// (isRevokedForMember: targeted unrevokes, legacy unrevokes, aliases and email-hash keys).
// The revocation filter runs before the 100 cap, so hidden cards do not take a visible slot.
export async function feedMemberQuests(env) {
  const rows = (await env.DB.prepare("SELECT q.id, q.discord_id, q.title, q.note, q.status, q.bot_name, q.updated_at, m.display_name FROM member_quests q JOIN members m ON m.discord_id = q.discord_id " +
    "WHERE q.archived = 0 AND m.blocked = 0 ORDER BY q.updated_at DESC").all()).results || [];
  const decided = new Map();
  const out = [];
  for (const q of rows) {
    if (out.length >= 100) break;
    if (!decided.has(q.discord_id)) decided.set(q.discord_id, await revocationGate(env, q.discord_id));
    if (decided.get(q.discord_id)) continue;
    out.push(q);
  }
  return out;
}

export async function feed(env, member) {
  const items = (await env.DB.prepare("SELECT id, seat, quest, status, detail, updated_on FROM feed_items ORDER BY sort_key").all()).results || [];
  const mq = await feedMemberQuests(env);
  return { items: items.map((i) => ({ id: i.id, seat: i.seat, quest: i.quest, status: i.status, detail: i.detail, updatedOn: i.updated_on })),
    memberItems: mq.map((q) => questOut(q, member)) };
}

/* ---- Member writes (Round Table votes, My Quests). Same guards on every write:
   POST only, Origin must be the site, Content-Type application/json, body <= 4 KB, rate limited, session required. ---- */
export const QUEST_LIMITS = { title: 120, note: 500, bot: 40, activeCap: 20, totalCap: 200 };
const QUEST_STATUS = ["active", "waiting", "done"];
const questOut = (q, member) => ({ id: q.id, by: q.display_name, title: q.title, note: q.note || null, status: q.status, botName: q.bot_name || null,
  archived: !!q.archived, updatedAt: q.updated_at, mine: !!(member && member.discord_id === q.discord_id) });

// Plain text only: strip control characters (keep newlines in notes), trim. Returns null if not a string.
function cleanText(v, keepNewlines) {
  if (typeof v !== "string") return null;
  const re = keepNewlines ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
  return v.replace(re, "").trim();
}

async function writeGuard(env, req, maxBytes = 4096, limitKey = "/api/write") {
  if (await limited(env, req, limitKey)) return { res: json(env, { error: "rate_limited" }, 429) };
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return { res: json(env, { error: "bad_origin" }, 403) };
  const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (ct !== "application/json") return { res: json(env, { error: "bad_content_type" }, 415) };
  const m = await sessionMember(env, req);
  if (!m) return { res: json(env, { signedIn: false }, 401) };
  const raw = await req.text();
  if (raw.length > maxBytes) return { res: json(env, { error: "too_large" }, 413) };
  let body;
  try { body = JSON.parse(raw); } catch (_) { return { res: json(env, { error: "bad_json" }, 400) }; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return { res: json(env, { error: "bad_json" }, 400) };
  return { m, body };
}

export async function castVote(env, m, body) {
  const pollId = typeof body.pollId === "string" ? body.pollId : "";
  const pick = typeof body.pick === "string" ? body.pick : "";
  if (!/^[a-z0-9-]{1,80}$/.test(pollId) || !pick || pick.length > 80) return json(env, { error: "bad_input" }, 400);
  const p = await env.DB.prepare("SELECT status, options_json FROM roundtable_polls WHERE id = ?").bind(pollId).first();
  if (!p) return json(env, { error: "no_such_poll" }, 404);
  if (p.status !== "open") return json(env, { error: "poll_closed" }, 409);
  let opts = [];
  try { opts = JSON.parse(p.options_json); } catch (_) { opts = []; }
  if (!Array.isArray(opts) || !opts.some((o) => o && o.key === pick)) return json(env, { error: "bad_option" }, 400);
  const t = now();
  await env.DB.prepare("INSERT INTO member_votes (poll_id, discord_id, pick, created_at, updated_at) VALUES (?, ?, ?, ?, ?) " +
    "ON CONFLICT(poll_id, discord_id) DO UPDATE SET pick = excluded.pick, updated_at = excluded.updated_at").bind(pollId, m.discord_id, pick, t, t).run();
  await audit(env, m.discord_id, "rt_member_vote", { poll: pollId });
  const rows = (await env.DB.prepare("SELECT pick, COUNT(*) AS n FROM member_votes WHERE poll_id = ? GROUP BY pick").bind(pollId).all()).results || [];
  const memberVotes = {};
  for (const r of rows) memberVotes[r.pick] = Number(r.n) || 0;
  return json(env, { ok: true, pollId, myPick: pick, memberVotes });
}

// Validate quest fields. partial = update (only given fields). Returns { fields } or { error }.
function questFields(body, partial) {
  const f = {};
  if (!partial || body.title !== undefined) {
    const t = cleanText(body.title, false);
    if (!t) return { error: "title_required" };
    if (t.length > QUEST_LIMITS.title) return { error: "title_too_long" };
    f.title = t;
  }
  if (body.note !== undefined && body.note !== null) {
    const n = cleanText(body.note, true);
    if (n === null) return { error: "bad_note" };
    if (n.length > QUEST_LIMITS.note) return { error: "note_too_long" };
    f.note = n || null;
  } else if (body.note === null) f.note = null;
  if (!partial || body.status !== undefined) {
    const s = body.status === undefined && !partial ? "active" : body.status;
    if (!QUEST_STATUS.includes(s)) return { error: "bad_status" };
    f.status = s;
  }
  if (body.botName !== undefined && body.botName !== null) {
    const b = cleanText(body.botName, false);
    if (b === null) return { error: "bad_bot_name" };
    if (b.length > QUEST_LIMITS.bot) return { error: "bot_name_too_long" };
    f.bot_name = b || null;
  } else if (body.botName === null) f.bot_name = null;
  if (partial && body.archived !== undefined) {
    if (typeof body.archived !== "boolean") return { error: "bad_archived" };
    f.archived = body.archived ? 1 : 0;
  }
  return { fields: f };
}

async function activeCount(env, id, exceptId) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_quests WHERE discord_id = ? AND archived = 0 AND status <> 'done' AND id <> ?").bind(id, exceptId || "").first();
  return Number(r && r.n) || 0;
}

export async function myQuests(env, m) {
  const rows = (await env.DB.prepare("SELECT q.*, m.display_name FROM member_quests q JOIN members m ON m.discord_id = q.discord_id WHERE q.discord_id = ? ORDER BY q.archived, q.updated_at DESC LIMIT 200").bind(m.discord_id).all()).results || [];
  return json(env, { items: rows.map((q) => questOut(q, m)), limits: QUEST_LIMITS });
}

export async function createQuest(env, m, body) {
  const v = questFields(body, false);
  if (v.error) return json(env, { error: v.error }, 400);
  const f = v.fields;
  const total = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_quests WHERE discord_id = ?").bind(m.discord_id).first();
  if ((Number(total && total.n) || 0) >= QUEST_LIMITS.totalCap) return json(env, { error: "total_cap" }, 409);
  if (f.status !== "done" && (await activeCount(env, m.discord_id)) >= QUEST_LIMITS.activeCap) return json(env, { error: "active_cap" }, 409);
  const id = "mq_" + rand(12);
  const t = now();
  await env.DB.prepare("INSERT INTO member_quests (id, discord_id, title, note, status, bot_name, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)")
    .bind(id, m.discord_id, f.title, f.note || null, f.status, f.bot_name || null, t, t).run();
  await audit(env, m.discord_id, "quest_create", { id });
  const row = await env.DB.prepare("SELECT q.*, m.display_name FROM member_quests q JOIN members m ON m.discord_id = q.discord_id WHERE q.id = ?").bind(id).first();
  return json(env, { ok: true, item: questOut(row, m) }, 201);
}

export async function updateQuest(env, m, body) {
  const id = typeof body.id === "string" ? body.id : "";
  if (!/^mq_[A-Za-z0-9_-]{8,40}$/.test(id)) return json(env, { error: "bad_input" }, 400);
  // Ownership: only the member who wrote it. Someone else's id looks the same as a missing one.
  const cur = await env.DB.prepare("SELECT * FROM member_quests WHERE id = ? AND discord_id = ?").bind(id, m.discord_id).first();
  if (!cur) return json(env, { error: "not_found" }, 404);
  const v = questFields(body, true);
  if (v.error) return json(env, { error: v.error }, 400);
  const f = v.fields;
  if (!Object.keys(f).length) return json(env, { error: "nothing_to_change" }, 400);
  const next = { ...cur, ...f };
  const wasCounted = !cur.archived && cur.status !== "done";
  const isCounted = !next.archived && next.status !== "done";
  if (isCounted && !wasCounted && (await activeCount(env, m.discord_id, id)) >= QUEST_LIMITS.activeCap) return json(env, { error: "active_cap" }, 409);
  const t = now();
  await env.DB.prepare("UPDATE member_quests SET title = ?, note = ?, status = ?, bot_name = ?, archived = ?, updated_at = ? WHERE id = ? AND discord_id = ?")
    .bind(next.title, next.note, next.status, next.bot_name, next.archived, t, id, m.discord_id).run();
  await audit(env, m.discord_id, "quest_update", { id, fields: Object.keys(f) });
  const row = await env.DB.prepare("SELECT q.*, m.display_name FROM member_quests q JOIN members m ON m.discord_id = q.discord_id WHERE q.id = ?").bind(id).first();
  return json(env, { ok: true, item: questOut(row, m) });
}

// Sage library member pass (added 2026-11-27 with Saint Chevalier's yes): read-only. Turns a logged-in session into a 10-minute
// HMAC-signed pass that the ck-sage-library Worker can check. Writes nothing. Secret: SAGE_PASS_KEY.
export async function makeSagePass(secret, claims, ttlSec = 600) {
  const enc = new TextEncoder();
  const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const body = b64(enc.encode(JSON.stringify({ ...claims, exp: Math.floor(Date.now() / 1000) + ttlSec })));
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return body + "." + b64(await crypto.subtle.sign("HMAC", key, enc.encode(body)));
}

// Verify a sage-pass issued by makeSagePass. Used by /api/sage-pass/verify so other first-party
// workers can check owner identity without a client-side flag. Returns claims or null.
export async function verifySagePass(secret, pass) {
  if (!secret || typeof pass !== "string" || pass.length > 2000) return null;
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  const unb64 = (s) => {
    const pad = s.length % 4 === 0 ? "" : "=".repeat(4 - (s.length % 4));
    const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + pad);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  };
  const parts = pass.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [body, sig] = parts;
  let ok = false;
  try {
    const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
    ok = await crypto.subtle.verify("HMAC", key, unb64(sig), enc.encode(body));
  } catch (_) { return null; }
  if (!ok) return null;
  let c;
  try { c = JSON.parse(dec.decode(unb64(body))); } catch (_) { return null; }
  if (!c || typeof c.mid !== "string" || !(c.exp > Date.now() / 1000)) return null;
  return c;
}

// Member essence (2026-11-29, Saint Chevalier t1803u: "once actually logged in thats when the essence doesn't reset"). Additive only:
// table member_essence, GET/POST /api/essence. Both read or write ONLY the row of the session's own member (discord_id from
// sessionMember); there is no id in the request, so no member can name another's row. Guests get 401 and keep nothing here.
// Progress only ratchets forward (an open passage stays open; turns never go down), so a stale browser cannot reset it.
// ESSENCE LOCK-DOWN (2026-12-13, Saint Chevalier t4514u): the server alone decides every Essence a Member earns. The page can no longer send a
// count (POST /api/essence ignores turns and ec), a question must arrive with its text and a one-time id (the rules in essence-rules.js
// judge it: a real, new question, a teach-back, or a first visit to an area), every write is compare-and-swap so parallel requests
// cannot double-credit, and there is no Guest carry-over (Guests keep nothing). All numbers live in essence-config.js.
import { ESSENCE_CONFIG } from "./essence-config.js";
import { judge } from "./essence-rules.js";
import { verifyTicket } from "./essence-ticket.js";
const ESSENCE_ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/;
const ESSENCE_INT = (n, max) => Number.isInteger(n) && n >= 0 && n <= max;
/* fields only the server writes (a browser's copy of them is always thrown away) */
const ESSENCE_SERVER_FIELDS = ["lastTurnAt", "carriedAt", "turnDay", "turnDayCount", "dayEc", "ec", "teachDay", "topics", "recent", "fp", "ids", "areas"];
export function essenceClean(p) {
  if (!p || typeof p !== "object" || Array.isArray(p)) return null;
  const out = {};
  if (p.passage !== undefined) { if (typeof p.passage !== "boolean") return null; out.passage = p.passage; }
  if (p.turns !== undefined) { if (!Number.isInteger(p.turns) || p.turns < 0 || p.turns > 10000000) return null; out.turns = p.turns; }
  if (p.askedNextAt !== undefined && p.askedNextAt !== null) { if (typeof p.askedNextAt !== "string" || !ESSENCE_ISO.test(p.askedNextAt)) return null; out.askedNextAt = p.askedNextAt; }
  // additive 2026-11-29 (study notes and objects): when the first talk and the passage happened, and which of Sage's
  // offered next steps the member took. Step ids come from a fixed list; only dates are stored, never free text.
  for (const f of ["firstTalkAt", "passageAt"]) {
    if (p[f] !== undefined && p[f] !== null) { if (typeof p[f] !== "string" || !ESSENCE_ISO.test(p[f])) return null; out[f] = p[f]; }
  }
  // server-owned bookkeeping (never trusted from a browser; saveEssence drops them from input). Lenient on read: a bad value is dropped, not fatal.
  if (typeof p.lastTurnAt === "string" && ESSENCE_ISO.test(p.lastTurnAt)) out.lastTurnAt = p.lastTurnAt;
  if (typeof p.carriedAt === "string" && ESSENCE_ISO.test(p.carriedAt)) out.carriedAt = p.carriedAt;
  if (typeof p.turnDay === "string" && /^\d{4}-\d{2}-\d{2}$/.test(p.turnDay)) out.turnDay = p.turnDay;
  if (ESSENCE_INT(p.turnDayCount, 100000)) out.turnDayCount = p.turnDayCount;
  if (ESSENCE_INT(p.dayEc, 100000000)) out.dayEc = p.dayEc;
  if (ESSENCE_INT(p.ec, 1000000000)) out.ec = p.ec;
  if (ESSENCE_INT(p.teachDay, 1000)) out.teachDay = p.teachDay;
  if (p.topics && typeof p.topics === "object" && !Array.isArray(p.topics)) {
    const t = {}; for (const [k, v] of Object.entries(p.topics)) if (/^[a-z]{1,20}$/.test(k) && ESSENCE_INT(v, 100000)) t[k] = v;
    out.topics = t;
  }
  if (Array.isArray(p.recent)) out.recent = p.recent.filter((n) => ESSENCE_INT(n, 4102444800)).slice(-50);
  if (Array.isArray(p.fp)) out.fp = p.fp.filter((a) => Array.isArray(a) && a.length <= 32 && a.every((n) => ESSENCE_INT(n, 4294967295))).slice(0, 60);
  if (Array.isArray(p.ids)) out.ids = p.ids.filter((x) => typeof x === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(x)).slice(0, 100);
  if (Array.isArray(p.areas)) out.areas = p.areas.filter((x) => typeof x === "string" && ESSENCE_CONFIG.explore.areas.includes(x));
  if (p.steps !== undefined && p.steps !== null) {
    if (typeof p.steps !== "object" || Array.isArray(p.steps)) return null;
    const st = {};
    for (const [id, v] of Object.entries(p.steps)) {
      if (!ESSENCE_STEPS.includes(id) || !v || typeof v !== "object" || Array.isArray(v)) return null;
      const one = {};
      for (const f of ["offeredAt", "takenAt"]) {
        if (v[f] !== undefined && v[f] !== null) { if (typeof v[f] !== "string" || !ESSENCE_ISO.test(v[f])) return null; one[f] = v[f]; }
      }
      st[id] = one;
    }
    out.steps = st;
  }
  return out;
}
export const ESSENCE_STEPS = ["study", "archetypes", "join", "return"];
const essenceFirst = (...xs) => xs.filter((x) => typeof x === "string" && ESSENCE_ISO.test(x)).sort()[0];
export function essenceMerge(cur, inc) {
  const a = cur || {}, b = inc || {}, out = {};
  if (a.passage || b.passage) out.passage = true;
  const asked = [a.askedNextAt, b.askedNextAt].filter((x) => typeof x === "string" && ESSENCE_ISO.test(x)).sort()[0]; if (asked) out.askedNextAt = asked;
  for (const f of ["firstTalkAt", "passageAt"]) { const v = essenceFirst(a[f], b[f]); if (v) out[f] = v; }
  /* turns and every server-owned field come from the stored row only: nothing a browser sends can raise them */
  if (Number(a.turns)) out.turns = Number(a.turns);
  for (const f of ESSENCE_SERVER_FIELDS) if (a[f] !== undefined) out[f] = a[f];
  const sa = a.steps || {}, sb = b.steps || {}, st = {};
  for (const id of ESSENCE_STEPS) {
    if (!sa[id] && !sb[id]) continue;
    const x = sa[id] || {}, y = sb[id] || {}, one = {};
    const o = essenceFirst(x.offeredAt, y.offeredAt); if (o) one.offeredAt = o;
    const tk = essenceFirst(x.takenAt, y.takenAt); if (tk) one.takenAt = tk;
    st[id] = one;
  }
  if (Object.keys(st).length) out.steps = st;
  return out;
}
/* what a browser is allowed to see: the totals and the member's own steps, never the repeat-detection sketches or request ids */
export function essenceView(p) {
  const q = p || {}, o = {};
  for (const f of ["passage", "askedNextAt", "firstTalkAt", "passageAt", "steps", "lastTurnAt", "carriedAt", "areas"]) if (q[f] !== undefined) o[f] = q[f];
  o.turns = Number(q.turns) || 0;
  const day = new Date().toISOString().slice(0, 10);
  o.today = { earned: q.turnDay === day ? (q.dayEc || 0) : 0, cap: ESSENCE_CONFIG.dailyCap, unit: ESSENCE_CONFIG.unit };
  if (q.ec !== undefined) o.ec = q.ec;
  return o;
}
async function essenceRow(env, id) {
  const r = await env.DB.prepare("SELECT progress_json, updated_at FROM member_essence WHERE discord_id = ?").bind(id).first();
  if (!r) return null;
  try { const v = JSON.parse(r.progress_json); return { progress: essenceClean(v) || {}, updatedAt: r.updated_at, raw: r.progress_json }; } catch (_) { return { progress: {}, updatedAt: r.updated_at, raw: r.progress_json }; }
}
/* One atomic write: only succeeds if the row is still exactly what this request read (or still absent). Two parallel requests can
   never both win; the loser re-reads and re-judges. */
async function essenceCas(env, id, raw, next) {
  const t = now(), body = JSON.stringify(next);
  const r = raw === null || raw === undefined
    ? await env.DB.prepare("INSERT INTO member_essence (discord_id, progress_json, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(discord_id) DO NOTHING").bind(id, body, t, t).run()
    : await env.DB.prepare("UPDATE member_essence SET progress_json = ?, updated_at = ? WHERE discord_id = ? AND progress_json = ?").bind(body, t, id, raw).run();
  return { ok: !!(r && r.meta && r.meta.changes > 0), t };
}
const ESSENCE_TRIES = 4;
const essenceStable = (o) => JSON.stringify(o, (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => (x < y ? -1 : 1))) : v));
export async function getEssence(env, m) {
  const r = await essenceRow(env, m.discord_id);
  // joinedAt: the member's own account date (members.created_at, read by the session's id only), for the study's first note.
  const j = await env.DB.prepare("SELECT created_at FROM members WHERE discord_id = ?").bind(m.discord_id).first();
  return json(env, { signedIn: true, progress: essenceView(r ? r.progress : {}), updatedAt: r ? r.updatedAt : null, joinedAt: (j && j.created_at) || null });
}
export async function saveEssence(env, m, body) {
  const inc = essenceClean(body && body.progress);
  if (!inc) return json(env, { error: "bad_input" }, 400);
  /* a browser can set steps and the passage, never a count or any server bookkeeping */
  delete inc.turns;
  for (const f of ESSENCE_SERVER_FIELDS) delete inc[f];
  for (let i = 0; i < ESSENCE_TRIES; i++) {
    const cur = await essenceRow(env, m.discord_id);
    const next = essenceMerge(cur && cur.progress, inc);
    if (cur && cur.raw && essenceStable(next) === essenceStable(cur.progress)) return json(env, { ok: true, progress: essenceView(next), updatedAt: cur.updatedAt });
    const w = await essenceCas(env, m.discord_id, cur ? cur.raw : null, next);
    if (!w.ok) continue;
    if (next.passage && !(cur && cur.progress && cur.progress.passage)) await audit(env, m.discord_id, "essence_passage_open", null);
    return json(env, { ok: true, progress: essenceView(next), updatedAt: w.t });
  }
  return json(env, { error: "busy" }, 409);
}

// Chat turns, teach-backs and first visits to an area are credited HERE, by the rules in essence-rules.js, for the session's own member
// only. The request must carry a one-time id; a question must carry its text (the page sends no number and nothing else counts).
// A question earns nothing unless it is real, new (not a repeat of a recent one), not too fast, inside the burst and daily limits.
async function producedToday(env, id, nowMs) {
  const since = new Date(nowMs - 24 * 3600 * 1000).toISOString();
  try {
    const s = await env.DB.prepare("SELECT 1 AS p FROM round_table_scrolls WHERE member_id = ? AND updated_at >= ? AND json_array_length(turns_json) >= 3 LIMIT 1").bind(id, since).first();
    if (s) return true;
    const q = await env.DB.prepare("SELECT 1 AS p FROM member_quests WHERE discord_id = ? AND status = 'done' AND updated_at >= ? LIMIT 1").bind(id, since).first();
    return !!q;
  } catch (_) { return false; }
}
/* One row per redeemed Sage ticket, across all Members (single use everywhere). Rows older than a day are swept now and then. */
async function ticketUse(env, tid, nowMs) {
  try {
    const r = await env.DB.prepare("INSERT OR IGNORE INTO essence_tickets (id, used_at) VALUES (?, ?)").bind(tid, nowMs).run();
    if (Math.random() < 0.02) { try { await env.DB.prepare("DELETE FROM essence_tickets WHERE used_at < ?").bind(nowMs - 86400000).run(); } catch (_) {} }
    return !!(r && r.meta && r.meta.changes === 1);
  } catch (_) { return false; }
}
export async function awardTurn(env, m, body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  let kind = b.kind === "teach" || b.kind === "explore" ? b.kind : "ask";
  let id = typeof b.id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(b.id) ? b.id : null;
  const none = async (reason) => { const r = await essenceRow(env, m.discord_id); return json(env, { ok: true, awarded: false, reason, progress: essenceView(r ? r.progress : {}) }); };
  const text = typeof b.q === "string" ? b.q : "";
  if (kind !== "explore" && !text.trim()) return none("no_text");
  const nowMs = Date.now();
  /* Sage-signed credits (2026-12-13): a question or teach-back earns only with a valid, fresh, never-used ticket that ck-sage-live signed
     for this very text when she really answered it. Sage decides ask vs teach. Unsigned, forged, stale or replayed tickets earn nothing. */
  if (kind !== "explore") {
    const tv = await verifyTicket(env.ESSENCE_TICKET_KEY, b.t, text, nowMs);
    if (!tv.ok) return none(tv.reason);
    kind = tv.kind; id = tv.id;
    if (!(await ticketUse(env, tv.id, nowMs))) return none("duplicate");
  }
  if (!id) return none("no_id");
  const produced = kind === "ask" ? await producedToday(env, m.discord_id, nowMs) : false;
  for (let i = 0; i < ESSENCE_TRIES; i++) {
    const cur = await essenceRow(env, m.discord_id);
    const res = judge(cur ? cur.progress : {}, { kind, id, text, area: typeof b.area === "string" ? b.area : "", produced }, nowMs);
    if (!res.changed) return json(env, { ok: true, awarded: false, reason: res.reason, progress: essenceView(cur ? cur.progress : {}) });
    const p = res.state;
    if (!p.firstTalkAt && kind !== "explore") p.firstTalkAt = new Date(nowMs).toISOString().replace(/\.\d{3}Z$/, "Z");
    const w = await essenceCas(env, m.discord_id, cur ? cur.raw : null, p);
    if (!w.ok) continue;
    return json(env, { ok: true, awarded: true, reason: "ok", centi: res.centi, kind, progress: essenceView(p), updatedAt: w.t });
  }
  return none("busy");
}
// Guest carry-over is closed (Saint Chevalier 2026-12-13: Guests keep nothing, Guests get no rewards). Old pages may still call this; it changes nothing.
export async function carryGuestEssence(env, m) {
  const cur = await essenceRow(env, m.discord_id);
  return json(env, { ok: true, carried: 0, disabled: true, progress: essenceView(cur ? cur.progress : {}) });
}


// Sage library access (2026-11-29, t1809u/t1810u). Read-only. Paying members (and the owner, for testing)
// get the members pack. Until PAI-29's member_billing table/rows exist, paid is false and only the owner
// unlocks the members pack. Never trusts a client-sent tier. No change to login or sessions while
// PAID_LOGIN_GATE is off (the default).
export const PAID_MEMBERSHIP_STATUSES = new Set(["active", "trialing"]);
export function paidLoginGateOn(env) {
  return String((env && env.PAID_LOGIN_GATE) || "off").toLowerCase() === "on";
}
export function libraryAccessFromBilling(isOwner, row, tableMissing) {
  const paid = !tableMissing && !!(row && PAID_MEMBERSHIP_STATUSES.has(String(row.status || "")));
  const members = !!(isOwner || paid);
  return { signedIn: true, owner: !!isOwner, membershipPaid: paid, libraryTier: members ? "members" : "public" };
}
export async function libraryAccess(env, memberKey, isOwner) {
  if (!memberKey) return { signedIn: false, owner: false, membershipPaid: false, libraryTier: "public" };
  if (await revocationGate(env, memberKey)) {
    return { signedIn: true, owner: !!isOwner, membershipPaid: false, libraryTier: "public", revoked: true };
  }
  if (!isOwner && await groupSeatKeyRevoked(env, memberKey)) {
    return { signedIn: true, owner: false, membershipPaid: false, libraryTier: "public", revoked: true, seatKeyRevoked: true };
  }
  // Level 1 penalty ("Guest lock", penalties.js): the person stays a Guest. Never member tier, paid or not. Owner keys are exempt.
  if (!isOwner) {
    const gl = await guestLockStatus(env, memberKey);
    if (gl.failed) throw new RevocationCheckUnavailable();
    if (gl.locked) return { signedIn: true, owner: false, membershipPaid: false, libraryTier: "public", guestLocked: true };
  }
  // F4: billing stored under a linked key counts for the main member and the reverse. F3: a read error is not
  // "public": it is a failed check (RevocationCheckUnavailable, retryable 503 with Retry-After: 30).
  const g = await billingAcrossGroup(env, memberKey, { accessOnly: true });
  // The owner keys get member tier without billing, so a billing read error cannot change their answer.
  if (g.failed && !isOwner) throw new RevocationCheckUnavailable();
  const acc = libraryAccessFromBilling(!!isOwner, g.failed ? null : g.row, false);
  // A blocked member anywhere in the linked group never grants member tier (the owner keys are not affected).
  if (g.blocked && !isOwner && acc.libraryTier === "members") {
    return { ...acc, membershipPaid: false, libraryTier: "public", blocked: true };
  }
  return acc;
}
export async function mayIssueSession(env, memberKey) {
  // Revoked members cannot log in, even to check out (they also cannot re-subscribe).
  if (memberKey && await revocationGate(env, memberKey)) return { ok: false, reason: "revoked" };
  if (memberKey && await groupSeatKeyRevoked(env, memberKey)) return { ok: false, reason: "seat_key_revoked" };
  // Always allow a session so unpaid people can reach checkout (SL9). Member tier is re-checked per request when the gate is on (SL8).
  return { ok: true, reason: paidLoginGateOn(env) ? "login_for_checkout" : "gate_off" };
}

/* Logged-in unpaid tier (Saint Chevalier 2026-12-24 3:09 and 3:10 AM CT): logging in, even without paid membership, is what keeps what a person is
   doing. So the essence kept on the account is open to any signed-in login, paid or not. A Level 1 Guest lock still keeps the person a
   Guest (402). Member rooms (round table, feed, quests) keep the paid membership gate. */
export async function essenceKeepResponse(env, m) {
  if (!paidLoginGateOn(env) || !m) return null;
  const acc = await libraryAccess(env, m.discord_id, isOwnerKey(m.discord_id));
  if (acc.guestLocked) return json(env, { signedIn: true, error: "guest_locked", membershipPaid: false, webverse: false, libraryTier: acc.libraryTier }, 402);
  return null;
}
const GUEST_VISIT_CARRY_MAX_CENTI = 2000; /* at most 20 Essence carried from the Guest visit that led to this login, once per account */
export async function carryGuestVisit(env, m, visit) {
  const turns = visit && Number.isInteger(visit.turns) ? visit.turns : 0;
  let centi = visit && Number.isInteger(visit.ec) ? visit.ec : turns * 100;
  centi = Math.max(0, Math.min(centi, GUEST_VISIT_CARRY_MAX_CENTI));
  for (let i = 0; i < ESSENCE_TRIES; i++) {
    const cur = await essenceRow(env, m.discord_id);
    const p = Object.assign({}, cur ? cur.progress : {});
    if (p.carriedAt || Number(p.turns) || Number(p.ec)) return; /* once only, and never on top of essence already kept */
    if (centi <= 0) return;
    p.ec = centi; p.turns = Math.floor(centi / 100); p.carriedAt = now();
    const w = await essenceCas(env, m.discord_id, cur ? cur.raw : null, p);
    if (w.ok) { try { await audit(env, m.discord_id, "essence_guest_visit_carried", { centi }); } catch (_) {} return; }
  }
}

/* Staff (Moderator tier 3, Admin tier 4, and every SI archetype Admin) get Member rooms and keep their Essence without paying.
   A ban, revocation or Guest lock still wins, because libraryAccess already answers those. */
async function staffOf(env, m) { try { return m ? await staffRankOf(env, m.discord_id) : null; } catch (_) { return null; } }

export async function membershipRequiredResponse(env, m) {
  if (!paidLoginGateOn(env) || !m) return null;
  const acc = await libraryAccess(env, m.discord_id, isOwnerKey(m.discord_id));
  if (acc.libraryTier === "members") return null;
  if (!acc.revoked && !acc.blocked && !acc.guestLocked && await staffOf(env, m)) return null;
  return json(env, { signedIn: true, error: "membership_required", membershipPaid: false, webverse: false, libraryTier: acc.libraryTier }, 402);
}

// G2 (a): a key that is an owner key, or is linked (directly or through its group) to an owner key, must never be
// banned: a ban on it would lock the owner out or be a way to attack the owner. There is no ban route in this Worker
// today (members.blocked is only set by hand or by tests); any code that sets members.blocked must call this first.
// Returns { ok: true } or { ok: false, status, error }. A failed alias read refuses too (503, fail closed).
export async function checkBanAllowed(env, memberKey) {
  if (!memberKey) return { ok: false, status: 400, error: "missing_member" };
  if (isOwnerKey(memberKey)) return { ok: false, status: 409, error: "owner_key_cannot_be_banned" };
  const group = await aliasGroupResult(env, memberKey);
  if (group.failed) return { ok: false, status: 503, error: "alias_group_unavailable" };
  if (group.keys.some((k) => isOwnerKey(k))) return { ok: false, status: 409, error: "linked_to_owner_cannot_be_banned" };
  return { ok: true };
}

// H1: GO_LIVE rule: never link a non-owner key to an owner key. There is no link route in this Worker today
// (member_aliases is only written by hand); any future link route, script or manual D1 step must call this first.
// Refuses when exactly one of the two keys is an owner key (409). Two owner keys, or two non-owner keys, are allowed.
// Returns { ok: true } or { ok: false, status, error }. It reads no database, so there is no 503 case.
export function checkLinkAllowed(aliasKey, memberKey) {
  if (!aliasKey || !memberKey) return { ok: false, status: 400, error: "missing_member" };
  if (aliasKey === memberKey) return { ok: false, status: 400, error: "same_key" };
  if (isOwnerKey(aliasKey) !== isOwnerKey(memberKey)) return { ok: false, status: 409, error: "owner_link_refused" };
  return { ok: true };
}

// Member recognition for Sage's operating system (Saint Chevalier 2026-12-12 6:45 AM CT: "recognizing the member. we can just call
// it that"). One server-side answer used by /api/me, GET/POST /api/sage-pass and /api/sage-pass/verify, never a client flag:
//   mode "member"  : an active paid (or owner) login, not banned, not revoked; with PAID_LOGIN_GATE on (and migration
//                    0010 applied) the login row must also be paid with a live seat key. adaptiveBrainAllowed: true.
//   mode "public"  : everyone else (signed in but unpaid, cancelled, guest). adaptiveBrainAllowed: false, operator "none".
// Banned or revoked logins never get here as members: sessionMember / sagePassHolder already answer 401.
// operator "seated_si" only when the login's one seat key was presented and matches (1 SI per Member login).
// The website calls paying people "Member"; it never assigns "Magic Knight" (that is the Discord community's name for now).
export const MEMBER_LABEL = "Member";
export async function memberIdentity(env, m, { seatKey, claimedOperator } = {}) {
  const isOwner = isOwnerKey(m.discord_id);
  const acc = await libraryAccess(env, m.discord_id, isOwner);
  let row = null, seatCols = true;
  try { row = await readLoginRow(env, m.discord_id); }
  catch (e) {
    if (seatColumnsMissing(e)) seatCols = false;
    else throw new RevocationCheckUnavailable();
  }
  const banned = !isOwner && !!row && (Number(row.blocked) === 1 || row.blocked === true);
  const revoked = !!(row && row.seat_key_revoked_at) || !!acc.revoked;
  let member = acc.libraryTier === "members" && !acc.blocked && !banned && !revoked;
  if (member && paidLoginGateOn(env) && seatCols) member = capabilitiesFor(row, { signedIn: true, isOwner }).memberRooms;
  let operator = member ? "member" : "none";
  let seatKeyStatus = "none";
  if (member && seatKey !== undefined && seatKey !== null && seatKey !== "") {
    if (!seatCols) seatKeyStatus = "unavailable";
    else {
      const op = await resolveOperator(env, m, seatKey);
      if (op.status === 503) throw new RevocationCheckUnavailable();
      seatKeyStatus = op.seatKey;
      if (op.operator === "seated_si") operator = "seated_si";
    }
  } else if (member && claimedOperator === "seated_si" && seatCols) {
    // Re-checked on every verify: the pass said seated_si, so the row must still hold a live, paid, unrevoked key.
    if (capabilitiesFor(row, { signedIn: true, operator: "seated_si", isOwner }).seatedSiOperation) operator = "seated_si";
  }
  return {
    mode: member ? "member" : "public",
    memberStatus: member ? MEMBER_LABEL : null,
    displayName: String(m.display_name || "").slice(0, 64) || null,
    operator,
    adaptiveBrainAllowed: member,
    siLimit: SI_PER_MEMBER_LOGIN,
    seatKey: seatKeyStatus,
    owner: isOwner,
    membershipPaid: !!acc.membershipPaid,
    libraryTier: acc.libraryTier,
  };
}
const identityOut = (id) => ({ mode: id.mode, memberStatus: id.memberStatus, operator: id.operator, adaptiveBrainAllowed: id.adaptiveBrainAllowed, siLimit: id.siLimit });

// SP11 / SP12: a sage-pass is not enough on its own. Ban and logout must take effect immediately.
export async function sagePassHolder(env, mid) {
  if (!mid) return { ok: false, reason: "missing_mid" };
  let m;
  try {
    m = await env.DB.prepare("SELECT discord_id, display_name, blocked, session_epoch FROM members WHERE discord_id = ?").bind(mid).first();
  } catch (_) {
    return { ok: false, reason: "lookup_failed" };
  }
  if (!m) return { ok: false, reason: "no_member" };
  if (await revocationGate(env, mid)) return { ok: false, reason: "revoked" };
  if (m.blocked) return { ok: false, reason: "banned" };
  // G2: same owner exemption as sessionMember: only bans inherited from other keys in the group are skipped.
  if (!isOwnerKey(mid) && await groupBlocked(env, mid)) return { ok: false, reason: "banned" };
  if (await groupSeatKeyRevoked(env, mid)) return { ok: false, reason: "seat_key_revoked" };
  let sess;
  try {
    sess = await env.DB.prepare(
      "SELECT id_hash FROM sessions WHERE discord_id = ? AND revoked_at IS NULL AND expires_at > ? AND session_epoch = ? LIMIT 1"
    ).bind(mid, now(), m.session_epoch).first();
  } catch (_) {
    return { ok: false, reason: "lookup_failed" };
  }
  if (!sess) return { ok: false, reason: "logged_out" };
  return { ok: true, member: m };
}


/* Five-tier answer on /api/me (ranks.js). Staff get Member rooms without paying: webverse, mode and capabilities.memberRooms. */
async function addTier(env, m, out) {
  let staff = null, si = null;
  try { staff = await staffRankOf(env, m.discord_id); si = await siAccountFor(env, m.discord_id); } catch (_) { staff = null; }
  if (staff && (out.guestLocked || out.banned)) staff = isOwnerKey(m.discord_id) ? staff : null;
  if (staff) {
    out.webverse = true;
    out.mode = "member";
    out.memberStatus = out.memberStatus || "Member";
    out.staff = staff;
    out.freeMembership = !out.membershipPaid;
    if (out.capabilities && typeof out.capabilities === "object") out.capabilities = { ...out.capabilities, memberRooms: true, privateCalendar: true };
    else out.capabilities = { publicWall: true, memberRooms: true, privateCalendar: true, adaptiveBrainUpdates: true, seatedSiOperation: false };
  }
  if (si) { out.isSI = true; out.siSlug = si.slug; }
  const t = tierFromMe(true, out, staff);
  out.tier = t.tier; out.tierLevel = t.level; out.tierName = t.name;
}

async function membershipPayload(env, m) {
  const isOwner = isOwnerKey(m.discord_id);
  // F4: the membership status shown to the member follows links too (billing under a linked key counts).
  const g = await billingAcrossGroup(env, m.discord_id, { accessOnly: true });
  if (g.failed && !isOwner) throw new RevocationCheckUnavailable();
  const row = g.failed ? null : g.row;
  const acc = await libraryAccess(env, m.discord_id, isOwner);
  // Level 1 penalty: a Guest-locked account shows as a Guest (no Membership, no Webverse rooms), whatever billing says.
  const view = acc.guestLocked ? membershipView(null, false) : membershipView(row, isOwner);
  return {
    isOwner,
    membershipStatus: view.membershipStatus,
    membershipPaid: !!acc.membershipPaid,
    webverse: !!view.webverse,
    libraryTier: acc.libraryTier,
    guestLocked: !!acc.guestLocked,
  };
}

async function meSeatKey(env, m, isOwner) {
  let row;
  try { row = await readLoginRow(env, m.discord_id); }
  catch (e) {
    if (seatColumnsMissing(e)) return {};
    throw new RevocationCheckUnavailable();
  }
  const gl = isOwner ? { locked: false, failed: false } : await guestLockStatus(env, m.discord_id);
  if (gl.failed) throw new RevocationCheckUnavailable();
  return meSeatKeyFields(row, capabilitiesFor(row, { signedIn: true, isOwner: !!isOwner, guestLocked: !!gl.locked }));
}

function billingError(env, out) {
  const r = json(env, { error: out.error }, out.status || 400);
  if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter));
  return r;
}

/* Calendar reader (member-calendar.js, 2027-01-02): the strict fail-closed gate. Guests, unpaid logins (staff, free SI Admin included),
   sessions missing capability fields or a seat key, past_due beyond 7 days, canceled and unpaid all read the identical Guest projection.
   Paid Members (and past_due within 7 days) read the Member view; the MK#0 owner, through the standard session only, reads the owner view. */
const calendarDeps = () => ({ json, sessionMember, libraryAccess, isOwnerKey, audit, limited, now });
// Migration 0041 (or an earlier calendar migration) not applied yet: D1 says "no such table" / "no such column".
function calendarSchemaMissing(err) {
  const msg = String((err && err.message) || err || "") + " " + String((err && err.cause && err.cause.message) || "");
  return /no such (table|column)/i.test(msg);
}
function calendarUnavailable(env) { return calendarHeaders(json(env, { ok: false, error: "calendar_unavailable" }, 503)); }
// Daily cron (wrangler.toml [triggers]): freeze / restore / purge lapsed Members' personal calendars after 90 days. Never throws.
export async function runCalendarPurge(env) {
  try {
    await bindOwnerEnv(env);
    const result = await purgeLapsedMemberCalendars(env, calendarDeps());
    console.log("[calendar][purge]", JSON.stringify(result));
    return { ok: true, ...result };
  } catch (err) {
    const missing = calendarSchemaMissing(err);
    console.log("[calendar][purge] " + (missing ? "skipped: calendar schema (0041) not applied" : "failed"), String((err && err.message) || err).slice(0, 200));
    return { ok: false, error: missing ? "calendar_unavailable" : "purge_failed" };
  }
}
async function calendarViewer(env, req) {
  return calendarAccess(env, req, calendarDeps());
}
/* Calendar writer (schedule, edit own, sign up): the same strict gate; not a Member -> 402 as before */
async function calendarWriter(env, m) {
  const a = await accessForKey(env, m.discord_id, calendarDeps());
  if (!a.member) return { res: json(env, { ok: false, signedIn: true, error: "membership_required", membershipPaid: false }, 402) };
  return { memberKey: m.discord_id, name: String(m.display_name || (a.owner ? "Wizard King" : "Member")), owner: !!a.owner };
}

async function siBridgeRoute(env, req, url) {
  if (req.method === "OPTIONS") return null;
  let out;
  try {
    out = await handleSiBridge(env, req, url, {
      sessionMember,
      isOwnerKey,
      activeMember: async (memberKey) => (await memberIdentity(env, { discord_id: memberKey, display_name: null })).mode === "member",
    });
  } catch (err) {
    if (err instanceof RevocationCheckUnavailable) throw err;
    return json(env, { ok: false, error: "si_bridge_unavailable" }, 503);
  }
  if (!out) return null;
  const r = json(env, out.body, out.status);
  if (out.headers) for (const [h, v] of Object.entries(out.headers)) r.headers.set(h, v);
  return cors(env, r);
}

async function route(req, env) {
  const url = new URL(req.url);
  const k = req.method + " " + url.pathname;
  // Member external-AI room bridge (VRA-72, staged): Member SI Seat Keys and the bearer-key room bridge.
  if (url.pathname === "/api/member/si-keys" || url.pathname.startsWith("/api/member/si-keys/") || url.pathname.startsWith("/api/room-bridge/")) {
    const out = await siBridgeRoute(env, req, url);
    if (out) return out;
  }
  /* Paragon bookshelf disk readings (draft 2026-12-22): secret-guarded write from Paragon, read by the hall page. */
  if (req.method !== "OPTIONS" && (url.pathname === "/internal/paragon-capacity" || url.pathname === "/api/paragon-capacity")) {
    const deps = { json, sessionMember, libraryAccess, isOwnerKey };
    if (req.method === "POST" && url.pathname === "/internal/paragon-capacity") return paragonCapacityPost(req, env, deps);
    if (req.method === "GET" && url.pathname === "/api/paragon-capacity") return paragonCapacityGet(req, env, deps);
    return json(env, { ok: false, error: "method_not_allowed" }, 405);
  }
  if (req.method === "OPTIONS") {
    const r = cors(env, new Response(null, { status: 204 }));
    r.headers.set("Access-Control-Allow-Methods", "GET, POST, PATCH, DELETE, OPTIONS");
    r.headers.set("Access-Control-Allow-Headers", "Content-Type, Authorization");
    return r;
  }
  if (k === "GET /auth/login" || k === "GET /auth/callback" || k === "GET /auth/github" || k === "GET /auth/github/callback" || k === "POST /auth/email" || k === "GET /auth/email/verify" || k === "POST /auth/email/verify") {
    if (await limited(env, req, url.pathname)) return new Response("Too many tries. Wait a minute.", { status: 429 });
    if (k === "GET /auth/login") return login(env);
    if (k === "GET /auth/callback") return callback(env, req, url);
    if (k === "GET /auth/github") return githubLogin(env);
    if (k === "GET /auth/github/callback") return githubCallback(env, req, url);
    if (k === "POST /auth/email") return emailRequest(env, req);
    if (k === "GET /auth/email/verify") return emailVerifyPage(env, url);
    return emailVerify(env, req);
  }
  // Webverse login slots and 1 Scroll per SI archetype (local draft 2026-12-29).
  if (refusedProviderRoute(url)) return json(env, { error: "provider_not_allowed", providers: LOGIN_PROVIDERS.slice() }, 404);
  if (k === "GET /auth/x" || k === "GET /auth/x/callback") {
    if (await limited(env, req, url.pathname)) return new Response("Too many tries. Wait a minute.", { status: 429 });
    return k === "GET /auth/x" ? xLogin(env) : xCallback(env, req, url);
  }
  if (k === "GET /auth/link/github" || k === "GET /auth/link/discord" || k === "GET /auth/link/x") return startSlotLink(env, req, url.pathname.slice("/auth/link/".length));
  if (k === "POST /auth/link/email") return startEmailSlotLink(env, req);
  if (k === "GET /auth/link/email") return json(env, { error: "method_not_allowed" }, 405);
  if (k === "GET /api/account/slots") return listSlots(env, req);
  if (k === "POST /api/account/slots/swap") return swapSlotRoute(env, req);
  if (isScrollRoute(url.pathname)) {
    if (req.method === "OPTIONS") return json(env, {}, 204);
    return handleScrolls(req, env, url, { json, sessionMember, writeGuard });
  }
  // Tribe Manager, Member Inbox and in-game SI claim -> approve (local draft 2026-12-29, schema 0036).
  if (isTribeRoute(url.pathname)) {
    let tout;
    try {
      tout = await handleTribe(env, req, url, {
        sessionMember,
        activeMember: async (memberKey) => (await memberIdentity(env, { discord_id: memberKey, display_name: null })).mode === "member",
      });
    } catch (err) {
      if (err instanceof RevocationCheckUnavailable) throw err;
      return json(env, { ok: false, error: "tribe_unavailable" }, 503);
    }
    if (!tout) return json(env, { ok: false, error: "not_found" }, 404);
    const tr = json(env, tout.body, tout.status);
    if (tout.headers) for (const [h, v] of Object.entries(tout.headers)) tr.headers.set(h, v);
    return tr;
  }
  if (k === "POST /auth/logout") return logout(env, req);
  // Five tiers, transparent admin codes, public staff audit trail, staff actions and SI Admin login (ranks.js, schema update 0028).
  if (k === "GET /api/ranks") {
    const r = json(env, { ok: true, tiers: TIERS, adminCodes: STAFF_CODES, audit: "https://auth.cloverkingdom.net/api/ranks/audit", rule: "The moment there's a loophole for the top, it stops being a standard and becomes a suggestion." });
    r.headers.set("Cache-Control", "no-store"); return r;
  }
  if (k === "GET /api/ranks/audit") {
    let entries = [];
    try { entries = await publicStaffLog(env, url.searchParams.get("limit")); } catch (_) { return json(env, { ok: false, error: "audit_unavailable" }, 503); }
    const r = json(env, { ok: true, entries }); r.headers.set("Cache-Control", "no-store"); return r;
  }
  if (k === "POST /api/si/login") {
    if (await limited(env, req, "/api/si/login")) return json(env, { ok: false, error: "rate_limited" }, 429);
    const origin = req.headers.get("Origin");
    if (origin && origin !== env.SITE_ORIGIN && origin !== env.AUTH_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    let body = null;
    try { const raw = await req.text(); if (raw.length > 1024) return json(env, { ok: false, error: "too_large" }, 413); body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    let si = null;
    try { si = await checkSiLogin(env, body); } catch (_) { return json(env, { ok: false, error: "login_unavailable" }, 503); }
    if (!si) { try { await audit(env, null, "si_login_failed", { slug: String((body && body.slug) || "").slice(0, 64) }); } catch (_) {} return json(env, { ok: false, error: "bad_login" }, 401); }
    const t = now();
    await env.DB.prepare("INSERT INTO members (discord_id, display_name, is_si, owner_discord_id, blocked, session_epoch, last_verified_at, created_at, updated_at) VALUES (?, ?, 1, NULL, 0, 0, ?, ?, ?) " +
      "ON CONFLICT(discord_id) DO UPDATE SET is_si = 1, last_verified_at = excluded.last_verified_at, updated_at = excluded.updated_at")
      .bind(si.member_key, si.display_name, t, t, t).run();
    const row = await env.DB.prepare("SELECT blocked, session_epoch FROM members WHERE discord_id = ?").bind(si.member_key).first();
    if (!row || row.blocked) return json(env, { ok: false, error: "blocked" }, 403);
    const tok = rand(32);
    const exp = new Date(Date.now() + SESSION_HOURS * 3600e3).toISOString();
    await env.DB.prepare("INSERT INTO sessions (id_hash, discord_id, session_epoch, created_at, expires_at) VALUES (?, ?, ?, ?, ?)").bind(await sha256(tok), si.member_key, row.session_epoch, t, exp).run();
    const rank = await staffRankOf(env, si.member_key);
    await logStaff(env, { code: "SI-ADMIN-LOGIN", actor: si.member_key, actorName: si.display_name, actorRank: rank || "none", target: si.slug, outcome: "done" });
    // siAgentToken: the same session token as the HttpOnly cookie, returned to the SI agent that proved its login secret,
    // so a server-side SI can call the Tribe Manager with "Authorization: Bearer <siAgentToken>".
    const r = json(env, { ok: true, si: si.slug, name: si.display_name, rank: rank || null, siAgentToken: tok, siAgentTokenUse: "Authorization: Bearer <siAgentToken>" });
    r.headers.append("Set-Cookie", setCookie(COOKIE, tok, SESSION_HOURS * 3600));
    r.headers.set("Cache-Control", "no-store");
    return r;
  }
  if (url.pathname.startsWith("/api/staff/")) {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const rank = await staffOf(env, m);
    const lvl = rankLevel(rank);
    const deny = async (code) => { await logStaff(env, { code, actor: m.discord_id, actorName: m.display_name, actorRank: rank || "none", outcome: "refused" }); return json(env, { error: "forbidden" }, 403); };
    const need = (min) => lvl >= (min === "admin" ? 4 : 3);
    const actorRank = isOwnerKey(m.discord_id) ? "owner" : (rank || "none");
    if (req.method === "GET") {
      if (k === "GET /api/staff/bug-reports") { if (!need("moderator")) return deny("MOD-BUG-REPORTS-READ"); return json(env, { ok: true, reports: await listBugReports(env, { limit: url.searchParams.get("limit") }) }); }
      if (k === "GET /api/staff/catalog/queue") { if (!need("moderator")) return deny("MOD-CATALOG-QUEUE-READ"); return json(env, { ok: true, ...(await catalogQueue(env, { status: url.searchParams.get("status") })) }); }
      if (k === "GET /api/staff/penalties") { if (!need("moderator")) return deny("MOD-PENALTY-LIST"); return json(env, { ok: true, penalties: await listPenalties(env, { limit: url.searchParams.get("limit") }) }); }
      if (k === "GET /api/staff/log") { if (!need("moderator")) return deny("ADM-STAFF-LOG-READ"); return json(env, { ok: true, entries: await fullStaffLog(env, url.searchParams.get("limit")) }); }
      if (k === "GET /api/staff/ranks") { if (!need("admin")) return deny("ADM-RANK-LIST"); return json(env, { ok: true, ranks: await listRanks(env) }); }
      if (k === "GET /api/staff/si-accounts") { if (!need("admin")) return deny("ADM-SI-ROSTER-READ"); return json(env, { ok: true, accounts: await listSiAccounts(env) }); }
      return json(env, { error: "not_found" }, 404);
    }
    if (req.method !== "POST") return json(env, { error: "method_not_allowed" }, 405);
    const g = await writeGuard(env, req, 8192, "/api/staff");
    if (g.res) return g.res;
    const body = g.body || {};
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 300) : "";
    if (k === "POST /api/staff/catalog/review") {
      if (!need("moderator")) return deny("MOD-CATALOG-REVIEW");
      const out = await reviewCatalog(env, { reviewer: (rank || "staff") + ":" + String(m.display_name || "").slice(0, 30), body });
      await logStaff(env, { code: "MOD-CATALOG-REVIEW", actor: m.discord_id, actorName: m.display_name, actorRank, target: String(body.kind || "") + ":" + String(body.id || ""), reason: String(body.action || ""), outcome: out.error ? "failed:" + out.error : "done" });
      return json(env, out.error ? { ok: false, error: out.error } : out, out.error ? (out.status || 400) : 200);
    }
    if (k === "POST /api/staff/penalties/apply" || k === "POST /api/staff/penalties/lift") {
      const apply = k.endsWith("/apply");
      let level = Number(body.level);
      if (!apply) {
        const row = await env.DB.prepare("SELECT level FROM kingdom_penalties WHERE id = ?").bind(Number(body.id)).first().catch(() => null);
        level = row ? Number(row.level) : 0;
      }
      const code = apply ? (level === 2 ? "ADM-BLOCK-APPLY" : "MOD-GUEST-LOCK-APPLY") : (level === 2 ? "ADM-BLOCK-LIFT" : "MOD-GUEST-LOCK-LIFT");
      if (!need("moderator")) return deny(code);
      if (level === 2 && !need("admin")) return deny(code);
      if (reason.length < 3) return json(env, { ok: false, error: "reason_required" }, 400);
      if (apply && typeof body.memberKey === "string") {
        if (body.memberKey === m.discord_id) return json(env, { ok: false, error: "cannot_penalize_yourself" }, 409);
        const tr = await staffRankOf(env, body.memberKey);
        if (tr === "admin" && !isOwnerKey(m.discord_id)) return json(env, { ok: false, error: "cannot_penalize_admin" }, 409);
      }
      const deps = { checkBanAllowed, callerIp: req.headers.get("CF-Connecting-IP") || "", staffAuthorized: true };
      const out = apply ? await applyPenalty(env, m, body, deps) : await liftPenalty(env, m, body, deps);
      await logStaff(env, { code, actor: m.discord_id, actorName: m.display_name, actorRank, target: apply ? String(body.memberKey || body.email || body.bugReportId || body.ip ? "given" : "") : "penalty #" + String(body.id || ""), reason, outcome: out.error ? "failed:" + out.error : "done" });
      if (out.error) return json(env, { ok: false, error: out.error, id: out.id || undefined }, out.status || 400);
      const { audit: _a, ...pub } = out;
      return json(env, pub);
    }
    if (k === "POST /api/staff/ranks/grant" || k === "POST /api/staff/ranks/revoke") {
      const grant = k.endsWith("/grant");
      const code = grant ? "ADM-RANK-GRANT" : "ADM-RANK-REVOKE";
      if (!need("admin")) return deny(code);
      const out = grant ? await grantRank(env, m, body) : await revokeRank(env, m, body);
      await logStaff(env, { code, actor: m.discord_id, actorName: m.display_name, actorRank, target: out.target || String(body.memberKey || body.email || body.si || ""), reason: out.reason || reason, outcome: out.error ? "failed:" + out.error : "done" });
      if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
      return json(env, { ok: true, rank: out.rank || null });
    }
    return json(env, { error: "not_found" }, 404);
  }
  if (k === "GET /api/me") {
    const m = await sessionMember(env, req);
    /* ?quiet=1 (the Webverse page, 2026-12-13): a Guest is a normal answer, not an error, so the browser console stays clean.
       Without it the old 401 stays for every other caller. Either way no member data is sent. */
    if (!m) { const r = json(env, { signedIn: false, guest: true, tier: "guest", tierLevel: 0, tierName: "Guest" }, url.searchParams.get("quiet") === "1" ? 200 : 401); r.headers.set("Cache-Control", "private, no-store"); return r; }
    const pr = await env.DB.prepare("SELECT avatar_hash FROM member_profile WHERE discord_id = ?").bind(m.discord_id).first();
    const avatarUrl = pr && pr.avatar_hash ? `https://cdn.discordapp.com/avatars/${m.discord_id}/${pr.avatar_hash}.png?size=128` : null;
    const mem = await membershipPayload(env, m);
    const out = { signedIn: true, name: m.display_name, isSI: !!m.is_si, isOwner: mem.isOwner, avatarUrl, membershipStatus: mem.membershipStatus, membershipPaid: mem.membershipPaid, webverse: mem.webverse, libraryTier: mem.libraryTier };
    if (mem.guestLocked) out.guestLocked = true; /* Level 1 penalty: still a Guest, Membership is not available */
    // Paid login + seat key fields (Webverse Phase 1). Sent only once PAID_LOGIN_GATE is on (gate 3, Saint Chevalier's typed yes),
    // so today's page keeps its legacy behaviour until then. Never the key or its hash.
    if (paidLoginGateOn(env)) Object.assign(out, await meSeatKey(env, m, mem.isOwner));
    // Member recognition (additive 2026-12-12): "Member" on the website, 1 SI per Member login.
    const ident = await memberIdentity(env, m);
    out.mode = ident.mode; out.memberStatus = ident.memberStatus; out.siLimit = ident.siLimit;
    await addTier(env, m, out);
    // Login slots (Email, GitHub, Discord, X; 1 per technology). Never fails /api/me.
    try {
      const root = await rootFor(env, m.discord_id);
      const slots = await readSlots(env, root);
      out.doors = doorsOf(slots);
      out.slots = publicSlots(slots);
      out.loginProviders = LOGIN_PROVIDERS.slice();
      out.scrollAccount = (await sha256("scroll:" + root)).slice(0, 24);
    } catch (_) { /* slots unavailable: page keeps the panel hidden */ }
    return json(env, out);
  }
  if (k === "GET /api/sage-pass" || k === "POST /api/sage-pass") {
    // GET: the logged-in person. POST { seatKey }: the same login operated by its one seated SI (1 SI per Member login).
    let m, seatKey;
    if (k === "POST /api/sage-pass") {
      const g = await writeGuard(env, req);
      if (g.res) return g.res;
      m = g.m; seatKey = typeof g.body.seatKey === "string" ? g.body.seatKey : undefined;
    } else m = await sessionMember(env, req);
    if (!m || !env.SAGE_PASS_KEY) return json(env, { signedIn: false }, 401);
    const ident = await memberIdentity(env, m, { seatKey });
    const claims = { mid: m.discord_id, name: m.display_name, mode: ident.mode, op: ident.operator };
    const out = { pass: await makeSagePass(env.SAGE_PASS_KEY, claims), name: m.display_name, owner: isOwnerKey(m.discord_id), ...identityOut(ident) };
    if (seatKey !== undefined) out.seatKey = ident.seatKey;
    const r = json(env, out);
    r.headers.set("Cache-Control", "no-store");
    return r;
  }
  // First-party workers (talk-to-edit, later self-build) verify a sage-pass here. No cookie, no client flag.
  if (k === "GET /api/sage-pass/verify" || k === "POST /api/sage-pass/verify") {
    if (!env.SAGE_PASS_KEY) return json(env, { signedIn: false }, 401);
    const pass = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    const c = await verifySagePass(env.SAGE_PASS_KEY, pass);
    if (!c) return json(env, { signedIn: false }, 401);
    const holder = await sagePassHolder(env, c.mid);
    if (!holder.ok) return json(env, { signedIn: false, error: holder.reason }, 401);
    // Never trusts the pass's mode: recomputed from the login row and billing right now (a cancel or revoke flips it back).
    const ident = await memberIdentity(env, holder.member, { claimedOperator: c.op });
    return json(env, { signedIn: true, mid: c.mid, name: String(c.name || "member").slice(0, 64), owner: ident.owner, membershipPaid: ident.membershipPaid, libraryTier: ident.libraryTier, ...identityOut(ident) });
  }
  if (k === "GET /api/library-access") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false, owner: false, membershipPaid: false, libraryTier: "public" }, 401);
    return json(env, await libraryAccess(env, m.discord_id, isOwnerKey(m.discord_id)));
  }
  // AIKin members-only gate (aikin-gate.js, schema 0039). Apply -> owner approves -> pay -> added to AIKin by hand.
  if (k === "GET /api/login-providers") {
    const r = json(env, { ok: true, email: true, github: true, discord: true, x: !!env.X_CLIENT_ID });
    r.headers.set("Cache-Control", "no-store"); return r;
  }
  if (k === "GET /api/aikin/gate") {
    const m = await sessionMember(env, req);
    let body;
    try { body = await gateView(env, m, { isOwner: !!(m && isOwnerKey(m.discord_id)) }); }
    catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
    const r = json(env, body); r.headers.set("Cache-Control", "private, no-store"); return r;
  }
  if (k === "POST /api/aikin/apply") {
    const g = await writeGuard(env, req, 12288, "/api/aikin/apply");
    if (g.res) return g.res;
    let out;
    try { out = await submitApplication(env, g.m, g.body, { guestLockStatus }); }
    catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
    if (out.error) { const { status, retryAfter, ...pub } = out; const r = json(env, { ok: false, ...pub }, status || 400); if (retryAfter) r.headers.set("Retry-After", String(retryAfter)); return r; }
    try { await audit(env, g.m.discord_id, "aikin_apply", { id: out.id, notified: !!(out.notified && out.notified.sent) }); } catch (_) {}
    return json(env, { ok: true, id: out.id, status: out.status }, 201);
  }
  if (k === "GET /api/owner/aikin/applications" || k === "GET /api/owner/aikin/price") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!isOwnerKey(m.discord_id)) return json(env, { error: "forbidden" }, 403);
    try {
      const body = k === "GET /api/owner/aikin/applications"
        ? { ok: true, applications: await attachUsdcReports(env, await listApplications(env, { status: url.searchParams.get("status") || "pending", limit: url.searchParams.get("limit") })) }
        : { ok: true, ...(await priceState(env)), config: aikinPriceConfig(env), gateOn: aikinGateOn(env), usdc: { ready: aikinSafe(env).ready }, ledger: await readLedger(env, url.searchParams.get("limit")) };
      const r = json(env, body); r.headers.set("Cache-Control", "private, no-store"); return r;
    } catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
  }
  if (k === "POST /api/owner/aikin/decide" || k === "POST /api/owner/aikin/price") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    let out;
    try { out = k.endsWith("/decide") ? await decideApplication(env, g.m, g.body) : await ownerSetPrice(env, g.body); }
    catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
    if (out.error) { const { status, ...pub } = out; return json(env, { ok: false, ...pub }, status || 400); }
    try { await audit(env, g.m.discord_id, k.endsWith("/decide") ? "aikin_decide" : "aikin_price_set", k.endsWith("/decide") ? { id: out.id, status: out.status } : { priceCents: out.priceCents }); } catch (_) {}
    return json(env, out);
  }
  // AIKin "Pay with USDC on Base" (schema 0040): the approved applicant saves their transaction hash; the owner confirms or rejects it by hand.
  if (k === "POST /api/aikin/usdc-tx") {
    const g = await writeGuard(env, req, 2048, "/api/aikin/usdc-tx");
    if (g.res) return g.res;
    let out;
    try { out = await reportUsdcTx(env, g.m, g.body); }
    catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
    if (out.error) { const { status, ...pub } = out; return json(env, { ok: false, ...pub }, status || 400); }
    try { await audit(env, g.m.discord_id, "aikin_usdc_report", { txHash: out.report && out.report.txHash }); } catch (_) {}
    return json(env, out);
  }
  if (k === "POST /api/owner/aikin/usdc") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    let out;
    try { out = await ownerCheckUsdc(env, g.m, g.body); }
    catch (_) { return json(env, { ok: false, error: "gate_unavailable" }, 503); }
    if (out.error) { const { status, ...pub } = out; return json(env, { ok: false, ...pub }, status || 400); }
    try { await audit(env, g.m.discord_id, "aikin_usdc_" + g.body.decision, { id: out.id, memberNumber: out.memberNumber || null }); } catch (_) {}
    return json(env, out);
  }
  // Billing is inert without Stripe secrets. Live keys cannot charge unless STRIPE_LIVE_CHARGES === "1".
  if (k === "POST /auth/billing/webhook") {
    const raw = await req.text();
    if (raw.length > 512000) return json(env, { error: "too_large" }, 413);
    const out = await handleWebhook(env, raw, req.headers.get("Stripe-Signature"), undefined, undefined, { isOwner: isOwnerKey });
    if (!out.ok) return json(env, { error: out.error || "bad_signature" }, out.status || 400);
    if (out.type) {
      try { await audit(env, "stripe", "billing_webhook", { type: out.type, duplicate: !!out.duplicate }); } catch (_) {}
    }
    return json(env, { received: true });
  }
  if (k === "POST /auth/billing/checkout" || k === "POST /auth/billing/portal" || k === "POST /auth/billing/sync") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (k === "POST /auth/billing/checkout") {
      // AIKin gate: nobody goes straight in. Only an approved applicant gets checkout, at the current rising price.
      let aikin = null;
      if (aikinGateOn(env) && !isOwnerKey(g.m.discord_id)) {
        let q;
        try { q = await checkoutQuote(env, g.m.discord_id); }
        catch (_) { const r = json(env, { error: "gate_unavailable" }, 503); r.headers.set("Retry-After", "30"); return r; }
        if (q.error) return json(env, { error: q.error, gate: env.SITE_ORIGIN + AIKIN_GATE_PATH, applicationStatus: q.applicationStatus }, q.status);
        aikin = { applicationId: q.applicationId, priceCents: q.priceCents };
        try { await recordQuote(env, aikin.applicationId, aikin.priceCents); }
        catch (_) { const r = json(env, { error: "gate_unavailable" }, 503); r.headers.set("Retry-After", "30"); return r; }
      }
      const out = await createCheckout(env, g.m, { returnTo: g.body.returnTo, aikin });
      if (out.error) return billingError(env, out);
      try { await audit(env, g.m.discord_id, "billing_checkout", { mode: chargesAllowed(env) ? "open" : "blocked" }); } catch (_) {}
      return json(env, { url: out.url });
    }
    if (k === "POST /auth/billing/portal") {
      const out = await createPortal(env, g.m, { returnTo: g.body.returnTo });
      if (out.error) return billingError(env, out);
      try { await audit(env, g.m.discord_id, "billing_portal", {}); } catch (_) {}
      return json(env, { url: out.url });
    }
    const out = await syncCheckoutSession(env, g.m, g.body.sessionId);
    if (out.error) return billingError(env, out);
    const mem = await membershipPayload(env, g.m);
    return json(env, { ok: true, membershipStatus: mem.membershipStatus, membershipPaid: mem.membershipPaid, webverse: mem.webverse, libraryTier: mem.libraryTier });
  }
  if (k === "GET /api/offers") {
    let memberKey = null;
    try {
      const m = await sessionMember(env, req);
      if (m) memberKey = m.discord_id;
    } catch (err) {
      if (err instanceof RevocationCheckUnavailable) return unavailableJson(env);
      throw err;
    }
    const out = await listPublicOffers(env, memberKey);
    if (out.error) {
      const r = json(env, { ok: false, error: out.error }, out.status || 503);
      if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter));
      return r;
    }
    const r = json(env, { ok: true, signedIn: !!memberKey, offers: out.offers });
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  const offerCheckout = req.method === "POST" ? /^\/api\/offers\/([a-z0-9_-]+)\/checkout$/.exec(url.pathname) : null;
  if (offerCheckout) {
    const g = await writeGuard(env, req, 4096, "/api/offers/checkout");
    if (g.res) return g.res;
    if (!offerIdOk(offerCheckout[1])) return json(env, { error: "unknown_offer" }, 404);
    const out = await createOfferCheckout(env, g.m, offerCheckout[1]);
    if (out.error) return billingError(env, out);
    try { await audit(env, g.m.discord_id, "offer_checkout", { offerId: offerCheckout[1] }); } catch (_) {}
    return json(env, { url: out.url, offerId: out.offerId });
  }
  const offerDelivery = req.method === "GET" ? /^\/api\/offers\/entitlements\/([a-z0-9_-]+)\/delivery$/.exec(url.pathname) : null;
  if (offerDelivery) {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!offerIdOk(offerDelivery[1])) return json(env, { error: "unknown_offer" }, 404);
    const out = await readOfferDelivery(env, m.discord_id, offerDelivery[1]);
    if (out.error) {
      const r = json(env, { error: out.error }, out.status || 403);
      if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter));
      r.headers.set("Cache-Control", "private, no-store");
      return r;
    }
    const r = json(env, out);
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  if (k === "POST /api/owner/offers/delivery") {
    const g = await writeGuard(env, req, 8192, "/api/owner/offers/delivery");
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const out = await upsertOfferDelivery(env, g.m.discord_id, g.body);
    if (out.error) return json(env, { error: out.error }, out.status || 400);
    try { await audit(env, g.m.discord_id, "offer_delivery_upsert", { offerId: out.offerId }); } catch (_) {}
    return json(env, out);
  }
  /* Owner-only: re-read the latest Paragon disk reading for the bookshelf bars (Dec 23 2026). */
  if (k === "POST /api/owner/paragon-capacity/refresh") {
    return paragonCapacityOwnerRefresh(req, env, { json, writeGuard, isOwnerKey });
  }
  if (k === "POST /api/owner/membership/revoke" || k === "POST /api/owner/membership/unrevoke") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const out = k.endsWith("/revoke")
      ? await ownerRevoke(env, g.m, g.body)
      : await ownerUnrevoke(env, g.m, g.body);
    if (out.error) return json(env, { error: out.error }, out.status || 400);
    try {
      await audit(env, g.m.discord_id, k.endsWith("/revoke") ? "membership_revoke" : "membership_unrevoke", {
        memberKeyHash: out.memberKeyHash,
        revocationId: out.revocationId || out.undoneRevocationId || null,
        stripe: out.stripe || null,
      });
    } catch (_) {}
    return json(env, out);
  }
  if (k === "GET /api/essence") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const blocked = await essenceKeepResponse(env, m);
    if (blocked) return blocked;
    return getEssence(env, m);
  }
  if (k === "POST /api/essence/turn" || k === "POST /api/essence/carry") {
    const g = await writeGuard(env, req, 4096, "/api/essence/turn");
    if (g.res) return g.res;
    const blocked = await essenceKeepResponse(env, g.m);
    if (blocked) return blocked;
    return k === "POST /api/essence/turn" ? awardTurn(env, g.m, g.body) : carryGuestEssence(env, g.m);
  }
  if (k === "POST /api/essence") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    const blocked = await essenceKeepResponse(env, g.m);
    if (blocked) return blocked;
    if (g.body && g.body.guestVisit && typeof g.body.guestVisit === "object") await carryGuestVisit(env, g.m, g.body.guestVisit);
    return saveEssence(env, g.m, g.body);
  }
  if (k === "GET /api/roundtable" || k === "GET /api/feed" || k === "GET /api/quests") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const blocked = await membershipRequiredResponse(env, m);
    if (blocked) return blocked;
    if (k === "GET /api/quests") return myQuests(env, m);
    return json(env, k === "GET /api/feed" ? await feed(env, m) : await roundtable(env, m));
  }
  if (k === "POST /api/roundtable/vote" || k === "POST /api/quests" || k === "POST /api/quests/update") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    const blocked = await membershipRequiredResponse(env, g.m);
    if (blocked) return blocked;
    if (k === "POST /api/roundtable/vote") return castVote(env, g.m, g.body);
    return k === "POST /api/quests" ? createQuest(env, g.m, g.body) : updateQuest(env, g.m, g.body);
  }
  // Seat key routes (Webverse Phase 1, seat-key.js SEAT_KEY_ROUTES). None of them opens or skips a room.
  if (k === "GET /api/seat-key") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const out = await revealSeatKey(env, m);
    if (out.error) return json(env, { error: out.error }, out.status || 400);
    const r = json(env, { seatKey: out.seatKey });
    r.headers.set("Cache-Control", "no-store");
    return r;
  }
  if (k === "POST /api/seat-key/operator") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    const out = await resolveOperator(env, g.m, typeof g.body.seatKey === "string" ? g.body.seatKey : undefined);
    if (out.status === 503) return unavailableJson(env);
    return json(env, { signedIn: out.signedIn, operator: out.operator, seatKey: out.seatKey, reason: out.reason || null });
  }
  if (k === "POST /api/seat-key/rotate") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    const out = await rotateSeatKey(env, g.m);
    if (out.error) return json(env, { error: out.error }, out.status || 400);
    const r = json(env, { ok: true, seatKey: out.seatKey, replaced: true, siLimit: out.siLimit });
    r.headers.set("Cache-Control", "no-store");
    return r;
  }
  if (k === "POST /api/owner/seat-key/revoke") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const target = typeof g.body.memberKey === "string" ? g.body.memberKey : "";
    // Same rule as bans (G2): a key linked to an owner key is never cut off this way.
    if (target) {
      const allowed = await checkBanAllowed(env, target);
      if (!allowed.ok) return json(env, { error: allowed.error }, allowed.status);
    }
    const out = await revokeSeatKey(env, g.m, g.body, { isOwnerKey });
    if (out.error) return json(env, { error: out.error }, out.status || 400);
    return json(env, out);
  }
  // Sage Web Search -> 3D UNIVERSE screen (universe-search.js, migration 0015). The wall shows the last search anyone ran: public read,
  // guests and members can search (12 an hour per guest, 60 per member), nothing personal is stored.
  // PRIVATE INSTANCE (Dec 13): always null, even for older cached pages that still ask on load, so the portal opens clean purple.
  if (k === "GET /api/universe/last-search") {
    return json(env, { ok: true, search: null });
  }
  if (k === "POST /api/universe/search") {
    if (await limited(env, req, "/api/universe/search")) return json(env, { ok: false, error: "rate_limited" }, 429);
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    let body;
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    let tier = "guest", memberKey = null;
    try {
      const m = await sessionMember(env, req);
      if (m) {
        if (isOwnerKey(m.discord_id)) { tier = "wizard_king"; memberKey = m.discord_id; }
        else { const acc = await libraryAccess(env, m.discord_id, false); if (acc.libraryTier === "members") { tier = "member"; memberKey = m.discord_id; } }
      }
    } catch (_) { tier = "guest"; memberKey = null; } /* a search never needs a login */
    const out = await submitUniverseSearch(env, { tier, memberKey, ip: req.headers.get("CF-Connecting-IP") || "unknown", body });
    if (out.error) { const r = json(env, { ok: false, error: out.error }, out.status || 400); if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter)); return r; }
    return json(env, { ok: true, search: out.search });
  }
  // Kingdom community catalogue + universe item finder (catalog.js, migration 0017, 2026-12-13). Guests and Members alike; a find or a
  // submission never needs a login. Submissions and XP notes wait for owner review; only the owner reads the queue and approves.
  // Anonymous usage counters (insights.js, migration 0020): counts only, no id of any kind. 204 whether the visit was counted or dropped on purpose.
  if (k === "POST /api/beacon") {
    const tierOf = async () => { const m = await sessionMember(env, req); if (!m) return "guest"; if (isOwnerKey(m.discord_id)) return "owner"; const acc = await libraryAccess(env, m.discord_id, false); return acc.libraryTier === "members" ? "member" : "guest"; };
    const out = await handleBeacon(env, req, { limited: () => limited(env, req, "beacon"), tierOf });
    if (out.status === 204) { const r = cors(env, new Response(null, { status: 204 })); r.headers.set("Cache-Control", "no-store"); return r; }
    return json(env, { ok: false, error: out.error }, out.status);
  }
  // Owner-only usage insights (insights.js): counts by feature, rooms, offers, finds with no result, least used. Owner session only.
  if (k === "GET /api/owner/insights") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!isOwnerKey(m.discord_id)) return json(env, { error: "forbidden" }, 403);
    try { const r = json(env, await ownerInsights(env)); r.headers.set("Cache-Control", "private, no-store"); return r; }
    catch (_) { return json(env, { ok: false, error: "insights_unavailable" }, 503); }
  }
  if (k === "POST /api/universe/find" || k === "POST /api/catalog/submit" || k === "POST /api/catalog/own" || k === "POST /api/catalog/note" || k === "POST /api/catalog/review" || k === "POST /api/buy/start" || k === "POST /api/buy/finish") {
    if (await limited(env, req, url.pathname)) return json(env, { ok: false, error: "rate_limited" }, 429);
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    if (Number(req.headers.get("Content-Length") || "0") > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    let body;
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    let tier = "guest", memberKey = null, owner = false;
    try {
      const m = await sessionMember(env, req);
      if (m) {
        if (isOwnerKey(m.discord_id)) { tier = "wizard_king"; memberKey = m.discord_id; owner = true; }
        else { const acc = await libraryAccess(env, m.discord_id, false); if (acc.libraryTier === "members") { tier = "member"; memberKey = m.discord_id; } }
      }
    } catch (_) { tier = "guest"; memberKey = null; owner = false; }
    const ip = req.headers.get("CF-Connecting-IP") || "unknown";
    let out;
    try {
      if (k === "POST /api/universe/find") out = await universeFind(env, { tier, memberKey, ip, body });
      else if (k === "POST /api/catalog/submit") out = await submitCatalog(env, { tier, memberKey, ip, body });
      else if (k === "POST /api/catalog/own") out = await ownCatalog(env, { memberKey, ip, body });
      else if (k === "POST /api/catalog/note") out = await noteCatalog(env, { tier, memberKey, ip, body });
      else if (k === "POST /api/buy/start") out = await startAssist(env, { tier, memberKey, ip, body });
      else if (k === "POST /api/buy/finish") out = await finishAssist(env, { memberKey, ip, body });
      else {
        if (!owner) return json(env, { error: "forbidden" }, 403);
        out = await reviewCatalog(env, { reviewer: "owner", body });
      }
    } catch (_) { return json(env, { ok: false, error: "catalog_unavailable" }, 503); }
    await noteCatalogUse(env, k, { tier, body, out }); /* anonymous counters (insights.js); skips errors, never throws */
    if (out.error) { const r = json(env, { ok: false, error: out.error }, out.status || 400); if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter)); return r; }
    if (out.state === "not_live") { const { status: _s, ...pub } = out; const r = json(env, pub, 200); r.headers.set("Cache-Control", "private, no-store"); return r; } /* buy-for-you switched off */
    const { status: _st, ...outPub } = out;
    const r = json(env, { ...outPub, ok: true }, k === "POST /api/catalog/submit" && !out.already ? 201 : 200);
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  // Member-built rooms: first capped Member-only creation / preview path (member-rooms.js, schema update 0030, staged).
  // Guests and logged-in unpaid accounts get 403 member_required, always, on the server. Zero outside calls, zero charges.
  if (url.pathname === "/api/member-rooms" || url.pathname.startsWith("/api/member-rooms/")) {
    const out = await memberRoomsRoute(env, req, url);
    if (out) return out;
  }
  // Members-only in-Webverse checkout + consumables (checkout.js, schema update 0029, members-only rule 2026-12-25).
  // Guests and logged-in unpaid accounts are search-only: 403 member_required here, always, on the server.
  if (url.pathname === "/api/checkout/session" || url.pathname.startsWith("/api/checkout/orders/") || url.pathname === "/api/consumables" || url.pathname.startsWith("/api/consumables/")) {
    const out = await memberCheckoutRoute(env, req, url, k);
    if (out) return out;
  }
  // WWW item safety check (safety-check.js, 2026-12-28). Guests and Members alike; nothing is stored.
  if (k === "POST /api/universe/safety-check") {
    if (await limited(env, req, "/api/universe/safety-check")) return json(env, { ok: false, error: "rate_limited" }, 429);
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    let body;
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    let out;
    try { out = await safetyCheck(env, { body, siteOrigin: env.SITE_ORIGIN }); }
    catch (_) { return json(env, { ok: false, error: "safety_check_unavailable" }, 503); }
    const { status: _ss, ...pub } = out;
    const r = json(env, out.error ? { ok: false, ...pub } : pub, out.error ? (out.status || 400) : 200);
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  // Member in-chat assisted purchase (member-purchase.js, schema update 0033, 2026-12-28). Members only.
  if (url.pathname === "/api/member/purchase-intent" || url.pathname.startsWith("/api/member/purchase-orders/") || url.pathname === "/api/owner/purchase-queue" || url.pathname.startsWith("/api/owner/purchase-orders/")) {
    const out = await memberPurchaseRoute(env, req, url, k);
    if (out) return out;
  }
  // "Sage buys it for you" (buy.js): guided checkout, SWITCHED OFF unless BUY_FOR_YOU=on. Public status read; no money is ever taken here.
  if (k === "GET /api/buy/status") { const r = json(env, buyStatus(env)); r.headers.set("Cache-Control", "no-store"); return r; }
  if (k === "GET /api/catalog/queue") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!isOwnerKey(m.discord_id)) return json(env, { error: "forbidden" }, 403);
    let q;
    try { q = await catalogQueue(env, { status: url.searchParams.get("status") }); }
    catch (_) { return json(env, { ok: false, error: "catalog_unavailable" }, 503); }
    const r = json(env, { ok: true, version: CATALOG_VERSION, ...q });
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  // Essence Tracks (ess-me.js, migration 0025; build order 2026-12-19 step 3). Read-only: the signed-in member's own
  // held ESS and seat Essence / tier. Defaults 0 / 0 / Seed when there is no row. Guests 401. Members have no write route; only the owner publish route writes.
  if (k === "GET /api/ess/me") {
    const m = await sessionMember(env, req);
    if (!m) { const r = json(env, { signedIn: false }, 401); r.headers.set("Cache-Control", "private, no-store"); return r; }
    const blocked = await membershipRequiredResponse(env, m);
    if (blocked) return blocked;
    const r = json(env, await readOwnEss(env, m.discord_id));
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  if (url.pathname === "/api/ess/me") return json(env, { error: "method_not_allowed" }, 405);
  // Read-only ESS audit for the owner / HEALER (ess-audit.js, local draft 2026-12-29). Owner session only.
  // Counts and flags only; SELECT statements only. Never writes, seals, mints or publishes.
  if (k === "GET /api/owner/ess/audit") {
    const m = await sessionMember(env, req);
    if (!m) { const r = json(env, { signedIn: false }, 401); r.headers.set("Cache-Control", "private, no-store"); return r; }
    if (!isOwnerKey(m.discord_id)) { const r = json(env, { error: "forbidden" }, 403); r.headers.set("Cache-Control", "private, no-store"); return r; }
    try { const r = json(env, await essAudit(env)); r.headers.set("Cache-Control", "private, no-store"); return r; }
    catch (_) { return json(env, { ok: false, error: "ess_audit_unavailable" }, 503); }
  }
  if (url.pathname === "/api/owner/ess/audit") return json(env, { error: "method_not_allowed" }, 405);
  // Kingdom Cards tracker (cards-me.js, migration 0032; local draft 2026-12-28). Read-only: the signed-in member's own
  // tracked Item and Place Kingdom cards only. People cards and every other card type are never returned. Guests 401.
  // Missing table answers cards: []. No write route.
  if (k === "GET /api/cards/me") {
    const m = await sessionMember(env, req);
    if (!m) { const r = json(env, { signedIn: false }, 401); r.headers.set("Cache-Control", "private, no-store"); return r; }
    const blocked = await membershipRequiredResponse(env, m);
    if (blocked) return blocked;
    const r = json(env, await readOwnCards(env, m.discord_id));
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  // Member card writes (cards-me.js, migration 0032; local draft 2026-12-28, owner typed "do both" 2:13 AM CT): a member adds,
  // edits or removes their own Item and Place Kingdom cards. Same session and membership rule as the read above.
  // Writes need Origin = the site (CSRF guard) and JSON. People and every other card type are refused with 400.
  if (url.pathname === "/api/cards/me" || url.pathname.startsWith("/api/cards/me/")) {
    const out = await cardsWriteRoute(env, req, url);
    if (out) return out;
  }
  // Essence ledger publish (ess-publish.js, migrations 0025 + 0026; build order 2026-12-19 step 4). Operator (owner
  // session) only. Recomputes held_ess / seat_essence from the sealed ledger under the sealed rules and writes ess_accounts.
  // Never mints or seals. dryRun: true returns the plan and writes nothing.
  if (k === "POST /api/owner/ess/publish") {
    const g = await writeGuard(env, req, 262144, "/api/owner/ess/publish");
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const out = await publishLedger(env, g.body, () => new Date().toISOString());
    if (out.out.written) { try { await audit(env, g.m.discord_id, "ess_publish", { supply: out.out.supply, rowsWritten: out.out.rowsWritten, rowsZeroed: out.out.rowsZeroed }); } catch (_) {} }
    const r = json(env, out.out, out.status); r.headers.set("Cache-Control", "private, no-store"); return r;
  }
  // Operator records one MK# -> website login key link, only from a real record. member_key null removes it.
  if (k === "POST /api/owner/ess/mk-map") {
    const g = await writeGuard(env, req, 4096, "/api/owner/ess/mk-map");
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const out = await setMkMap(env, g.m.discord_id, g.body, () => new Date().toISOString());
    if (out.status === 200) { try { await audit(env, g.m.discord_id, "ess_mk_map", { mk: out.out.mk, removed: !!out.out.removed }); } catch (_) {} }
    const r = json(env, out.out, out.status); r.headers.set("Cache-Control", "private, no-store"); return r;
  }
  if (url.pathname === "/api/owner/ess/publish" || url.pathname === "/api/owner/ess/mk-map") return json(env, { error: "method_not_allowed" }, 405);
  // Round Table Scrolls (round-table-scrolls.js, migration 0016). Paid Members (and the owner) only: guests 401, unpaid logins 402.
  // member_id is always the session's login row; its own rate-limit bucket so saving a scroll never eats the essence/quest write budget.
  if (k === "GET /api/round-table/scrolls") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const blocked = await membershipRequiredResponse(env, m);
    if (blocked) return blocked;
    const out = await listScrolls(env, m.discord_id);
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    const r = json(env, { ok: true, scrolls: out.scrolls });
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  if (k === "POST /api/round-table/scrolls") {
    const g = await writeGuard(env, req, SCROLL_BODY_MAX, "/api/round-table");
    if (g.res) return g.res;
    const blocked = await membershipRequiredResponse(env, g.m);
    if (blocked) return blocked;
    const out = await saveScroll(env, g.m.discord_id, g.body, now());
    if (out.error) { const r = json(env, { ok: false, error: out.error }, out.status || 400); if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter)); return r; }
    return json(env, { ok: true, created: out.created, scroll: out.scroll }, out.created ? 201 : 200);
  }
  const rtsDel = req.method === "DELETE" ? SCROLL_ROUTE.exec(url.pathname) : null;
  if (rtsDel || (req.method === "DELETE" && url.pathname.startsWith("/api/round-table/scrolls"))) {
    if (await limited(env, req, "/api/round-table")) return json(env, { ok: false, error: "rate_limited" }, 429);
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    const blocked = await membershipRequiredResponse(env, m);
    if (blocked) return blocked;
    if (!rtsDel) return json(env, { ok: false, error: "bad_id" }, 400);
    const out = await deleteScroll(env, m.discord_id, rtsDel[1]);
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    return json(env, { ok: true, deleted: out.deleted });
  }
  // Webverse bug reports (bug-reports.js, migration 0014). Guests and members can file; only the owner reads.
  if (k === "POST /api/bug-report") {
    if (await limited(env, req, "/api/bug-report")) return json(env, { ok: false, error: "rate_limited" }, 429);
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const declared = Number(req.headers.get("Content-Length") || "0");
    if (declared > 8192) return json(env, { ok: false, error: "too_large" }, 413); /* refuse before reading the body (Knight 2026-12-13) */
    const raw = await req.text();
    if (raw.length > 8192) return json(env, { ok: false, error: "too_large" }, 413);
    let body;
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    let m = null;
    try { m = await sessionMember(env, req); } catch (_) { m = null; } /* a report never needs a login */
    let out;
    try { out = await submitBugReport(env, { member: m, ip: req.headers.get("CF-Connecting-IP") || "unknown", body }); }
    catch (_) { return json(env, { ok: false, error: "bug_reports_unavailable" }, 503); }
    if (out.error) { const r = json(env, { ok: false, error: out.error }, out.status || 400); if (out.retryAfter) r.headers.set("Retry-After", String(out.retryAfter)); return r; }
    return json(env, { ok: true, id: out.id }, 201);
  }
  // Kingdom penalty ladder (penalties.js, migration 0018). Owner session only; every penalty can be lifted.
  if (k === "GET /api/owner/penalties" || k === "GET /api/owner/members") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!isOwnerKey(m.discord_id)) return json(env, { error: "forbidden" }, 403);
    try {
      const body = k === "GET /api/owner/penalties"
        ? { ok: true, penalties: await listPenalties(env, { limit: url.searchParams.get("limit") }), edge: edgeInfo(env) }
        : { ok: true, members: await searchMembers(env, url.searchParams.get("q") || "") };
      const r = json(env, body); r.headers.set("Cache-Control", "private, no-store"); return r;
    } catch (_) { return json(env, { ok: false, error: "penalties_unavailable" }, 503); }
  }
  if (k === "POST /api/owner/penalties/apply" || k === "POST /api/owner/penalties/lift") {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    if (!isOwnerKey(g.m.discord_id)) return json(env, { error: "forbidden" }, 403);
    const deps = { checkBanAllowed, callerIp: req.headers.get("CF-Connecting-IP") || "" };
    const out = k.endsWith("/apply") ? await applyPenalty(env, g.m, g.body, deps) : await liftPenalty(env, g.m, g.body, deps);
    if (out.error) return json(env, { ok: false, error: out.error, id: out.id || undefined }, out.status || 400);
    try { await audit(env, g.m.discord_id, k.endsWith("/apply") ? "penalty_apply" : "penalty_lift", out.audit || null); } catch (_) {}
    const { audit: _a, ...pub } = out;
    return json(env, pub);
  }
  if (k === "GET /api/bug-reports") {
    const m = await sessionMember(env, req);
    if (!m) return json(env, { signedIn: false }, 401);
    if (!isOwnerKey(m.discord_id)) return json(env, { error: "forbidden" }, 403);
    let reports;
    try { reports = await listBugReports(env, { limit: url.searchParams.get("limit") }); }
    catch (_) { return json(env, { ok: false, error: "bug_reports_unavailable" }, 503); }
    const r = json(env, { ok: true, reports, total: reports.length });
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  // Agentic Calendar (calendar.js, migrations 0011 + 0012). Guests read public posts; paid Members and the owner read public + member posts,
  // sign up / leave, and schedule (Members: member-only activities, 5 a day, their own to edit or archive; owner: everything). Owner and
  // paid Members reply. No likes, views or engagement counters: sign-ups are an RSVP roster.
  // Member Agentic Calendar (member-calendar.js, migration 0041): personal rows, member-to-member sharing, spend rows, owner-only
  // roadmap overlay, quest grants / updates / manual public unlock. Every route answers Guests and unpaid logins with 403.
  if (isMemberCalendarRoute(url.pathname)) {
    // Knight AMBER 2027-01-02: before 0041 is applied, answer 503 calendar_unavailable (calendar headers), never a bare 500.
    let out;
    try { out = await memberCalendarRoute(env, req, url, calendarDeps()); }
    catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
    if (out) return out;
  }
  if (k === "GET /api/calendar/posts") {
    const month = url.searchParams.get("month"), date = url.searchParams.get("date");
    if (month !== null && !validMonth(month)) return json(env, { ok: false, error: "bad_month" }, 400);
    if (date !== null && !validDate(date)) return json(env, { ok: false, error: "bad_date" }, 400);
    const viewer = await calendarViewer(env, req);
    let posts, quests;
    try { posts = await listPosts(env, { month: month || null, date: date || null, viewer }); quests = await questCount(env, viewer); }
    catch (_) { return json(env, { ok: false, error: "calendar_unavailable" }, 503); }
    const r = json(env, { ok: true, access: viewer.view, posts, total: posts.length, quests, billing: viewer.billing || null,
      viewer: { signedIn: !!viewer.signedIn, member: !!viewer.member, owner: !!viewer.owner, canSchedule: !!viewer.member } });
    r.headers.set("Cache-Control", "private, no-store");
    return r;
  }
  if (k === "POST /api/calendar/posts") {
    const g = await writeGuard(env, req, 16384);
    if (g.res) return g.res;
    const who = await calendarWriter(env, g.m);
    if (who.res) return who.res;
    let out;
    try { out = await createPost(env, g.body, now(), who); }
    catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    try { await audit(env, g.m.discord_id, "calendar_post_create", { id: out.post.id, visibility: out.post.visibility }); } catch (_) {}
    return json(env, { ok: true, post: out.post }, 201);
  }
  const calEdit = req.method === "PATCH" ? CALENDAR_POST_ROUTE.exec(url.pathname) : null;
  if (calEdit) {
    const g = await writeGuard(env, req, 16384);
    if (g.res) return g.res;
    const who = await calendarWriter(env, g.m);
    if (who.res) return who.res;
    let out;
    try { out = await patchPost(env, calEdit[1], g.body, now(), who); }
    catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    try { await audit(env, g.m.discord_id, "calendar_post_edit", { id: out.post.id, revision: out.post.revision }); } catch (_) {}
    return json(env, { ok: true, post: out.post });
  }
  const calSignup = req.method === "POST" || req.method === "DELETE" ? CALENDAR_SIGNUP_ROUTE.exec(url.pathname) : null;
  if (calSignup) {
    const g = await writeGuard(env, req, 2048);
    if (g.res) return g.res;
    if (req.method === "DELETE") {
      const lw = await accessForKey(env, g.m.discord_id, calendarDeps());
      let out;
      try { out = await leave(env, calSignup[1], { memberKey: g.m.discord_id, owner: !!lw.owner }); }
      catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
      if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
      return json(env, { ok: true, post: out.post });
    }
    const who = await calendarWriter(env, g.m);
    if (who.res) return who.res;
    let out;
    try { out = await signUp(env, calSignup[1], who, g.body, now()); }
    catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    return json(env, { ok: true, post: out.post });
  }
  const calReply = req.method === "POST" ? CALENDAR_REPLY_ROUTE.exec(url.pathname) : null;
  if (calReply) {
    const g = await writeGuard(env, req);
    if (g.res) return g.res;
    const cw = await calendarWriter(env, g.m);
    if (cw.res) return cw.res;
    const owner = cw.owner;
    const who = { memberKey: g.m.discord_id, name: owner ? "Wizard King" : safeName(String(g.m.display_name || "Member")), role: owner ? "owner" : "member" };
    let out;
    try { out = await createReply(env, calReply[1], who, g.body, now()); }
    catch (err) { if (calendarSchemaMissing(err)) return calendarUnavailable(env); throw err; }
    if (out.error) return json(env, { ok: false, error: out.error }, out.status || 400);
    return json(env, { ok: true, reply: out.reply }, 201);
  }
  return json(env, { error: "not_found" }, 404);
}

// Level 2 penalty, network side: a refused network gets no answer from any route (403, calm text). GET /api/gate lets the site
// show the "You can't enter the Clover Kingdom" page; it answers { blocked } to everyone and reads no cookie. The Stripe webhook is never gated.
function timingSafeEqual(a, b) { let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
async function networkGate(req, env) {
  const url = new URL(req.url);
  const isGate = req.method === "GET" && url.pathname === "/api/gate";
  // ck-sage-live asks here whether an address is closed (so Sage's chat refuses a closed network too). Shared key, never a cookie; answers a yes/no only.
  if (req.method === "POST" && url.pathname === "/internal/ip-gate") {
    const key = req.headers.get("X-Gate-Key") || "";
    if (!env.GATE_SHARED_KEY || !key || key.length !== env.GATE_SHARED_KEY.length || !timingSafeEqual(key, env.GATE_SHARED_KEY)) return new Response(JSON.stringify({ error: "forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
    let ip = ""; try { ip = String((await req.json()).ip || "").slice(0, 64); } catch (_) {}
    return new Response(JSON.stringify({ blocked: ip ? await ipIsBlocked(env, ip) : false }), { headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });
  }
  if (!isGate && (req.method === "OPTIONS" || url.pathname === "/auth/billing/webhook")) return null;
  const blocked = await ipIsBlocked(env, req.headers.get("CF-Connecting-IP") || "");
  if (isGate) { const r = json(env, { blocked }); r.headers.set("Cache-Control", "no-store"); return r; }
  if (!blocked) return null;
  if ((req.headers.get("Accept") || "").includes("text/html")) {
    return new Response("<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>Clover Kingdom</title><body style='font-family:Georgia,serif;background:#14101f;color:#e8e2f4;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center'><main><h1 style='font-weight:normal'>" + BLOCK_MESSAGE + "</h1><p>This door is closed for you right now.</p></main>", { status: 403, headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'" } });
  }
  return json(env, { ok: false, error: "kingdom_blocked", message: BLOCK_MESSAGE }, 403);
}

// Kingdom Cards writes: POST /api/cards/me (add), PATCH /api/cards/me/:cardId (edit), DELETE /api/cards/me/:cardId (remove).
async function cardsWriteRoute(env, req, url) {
  const reply = (body, status) => { const r = json(env, body, status); r.headers.set("Cache-Control", "private, no-store"); return r; };
  const isAdd = url.pathname === "/api/cards/me";
  const cardId = isAdd ? null : validCardId(url.pathname.slice("/api/cards/me/".length));
  if (!isAdd && !cardId) return reply({ ok: false, error: "card_not_found" }, 404);
  const allowed = isAdd ? ["POST"] : ["PATCH", "DELETE"];
  if (!allowed.includes(req.method)) return reply({ error: "method_not_allowed" }, 405);
  if (await limited(env, req, "/api/cards/me")) return reply({ ok: false, error: "rate_limited" }, 429);
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return reply({ ok: false, error: "bad_origin" }, 403);
  let body = {};
  if (req.method !== "DELETE") {
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return reply({ ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return reply({ ok: false, error: "too_large" }, 413);
    try { body = raw ? JSON.parse(raw) : {}; } catch (_) { return reply({ ok: false, error: "bad_json" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return reply({ ok: false, error: "bad_json" }, 400);
  }
  const m = await sessionMember(env, req);
  if (!m) return reply({ signedIn: false }, 401);
  const blocked = await membershipRequiredResponse(env, m);
  if (blocked) return blocked;
  let out;
  try {
    if (isAdd) out = await addOwnCard(env, m.discord_id, body);
    else if (req.method === "PATCH") out = await editOwnCard(env, m.discord_id, cardId, body);
    else out = await removeOwnCard(env, m.discord_id, cardId);
  } catch (_) { return reply({ ok: false, error: "cards_unavailable" }, 503); }
  const { status, ...pub } = out;
  return reply(pub, status);
}

// Member gate for /api/member-rooms/*: the same Member test as checkoutMember (paid Membership, an owner key, or a
// Moderator / Admin rank), but a blocked account never gets in, whatever its rank. Caps and safety are not decided here.
async function memberRoomsRoute(env, req, url) {
  if (req.method === "OPTIONS") return null;
  if (await limited(env, req, "/api/member-rooms")) return json(env, { ok: false, error: "rate_limited" }, 429);
  const isWrite = req.method === "POST" || req.method === "PATCH";
  let body = {};
  if (isWrite) {
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    try { body = raw ? JSON.parse(raw) : {}; } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(env, { ok: false, error: "bad_json" }, 400);
  }
  const m = await sessionMember(env, req);
  if (!m) return json(env, { ok: false, error: "member_required", note: MEMBER_ROOMS_NOTE }, 403);
  const owner = isOwnerKey(m.discord_id);
  const acc = await libraryAccess(env, m.discord_id, owner);
  let member = null;
  if (acc.libraryTier === "members" && !acc.blocked) member = { m, rank: owner ? "admin" : "member" };
  else if (!acc.revoked && !acc.guestLocked && !acc.blocked) {
    try {
      const r = await env.DB.prepare("SELECT rank FROM kingdom_ranks WHERE member_key = ? AND revoked_at IS NULL").bind(m.discord_id).first();
      if (r && (r.rank === "moderator" || r.rank === "admin")) member = { m, rank: r.rank };
    } catch (_) { /* schema update 0028 not applied: paid members and owner keys only */ }
  }
  if (!member) return json(env, { ok: false, error: "member_required", signedIn: true, note: MEMBER_ROOMS_NOTE }, 403);
  let out;
  try { out = await handleMemberRooms(env, req, url, { member: m, body }); }
  catch (_) { return json(env, { ok: false, error: "member_rooms_unavailable" }, 503); }
  const r = json(env, out.body, out.status);
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}

// Members-only gate for /api/checkout/* and /api/consumables/* (checkout.js). Member = paid Membership, an owner key, or
// (once schema update 0028 lands) a Moderator / Admin rank. Anyone else gets 403 member_required.
async function checkoutMember(env, req) {
  const m = await sessionMember(env, req);
  if (!m) return { res: json(env, { ok: false, error: "member_required", note: MEMBER_ONLY_NOTE }, 403) };
  const owner = isOwnerKey(m.discord_id);
  const acc = await libraryAccess(env, m.discord_id, owner);
  if (acc.libraryTier === "members") return { m, rank: owner ? "admin" : "member" };
  if (!acc.revoked && !acc.guestLocked) {
    try {
      const r = await env.DB.prepare("SELECT rank FROM kingdom_ranks WHERE member_key = ? AND revoked_at IS NULL").bind(m.discord_id).first();
      if (r && (r.rank === "moderator" || r.rank === "admin")) return { m, rank: r.rank };
    } catch (_) { /* kingdom_ranks not there yet (schema update 0028 not applied): paid members and owner keys only */ }
  }
  return { res: json(env, { ok: false, error: "member_required", signedIn: true, note: MEMBER_ONLY_NOTE }, 403) };
}
async function memberPurchaseRoute(env, req, url, k) {
  const ownerPath = url.pathname === "/api/owner/purchase-queue" || url.pathname.startsWith("/api/owner/purchase-orders/");
  const isRead = req.method === "GET";
  if (!isRead && req.method !== "POST") return json(env, { ok: false, error: "method_not_allowed" }, 405);
  if (await limited(env, req, "/api/member/purchase")) return json(env, { ok: false, error: "rate_limited" }, 429);
  let body = {};
  if (!isRead) {
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(env, { ok: false, error: "bad_json" }, 400);
  }
  let out;
  try {
    if (ownerPath) {
      const m = await sessionMember(env, req);
      if (!m) return json(env, { ok: false, error: "forbidden" }, 401);
      if (!isOwnerKey(m.discord_id)) return json(env, { ok: false, error: "forbidden" }, 403);
      if (k === "GET /api/owner/purchase-queue") out = await fulfillmentQueue(env);
      else if (req.method === "POST" && url.pathname.endsWith("/fulfill")) out = await fulfillPurchase(env, { id: decodeURIComponent(url.pathname.slice("/api/owner/purchase-orders/".length, -"/fulfill".length)), body });
      else return json(env, { ok: false, error: "method_not_allowed" }, 405);
    } else {
      const g = await checkoutMember(env, req);
      if (g.res) {
        if (g.res.status === 403) { const r = json(env, { ok: false, error: "member_required", note: MEMBER_PURCHASE_NOTE }, 403); r.headers.set("Cache-Control", "private, no-store"); return r; }
        return g.res;
      }
      const memberKey = g.m.discord_id;
      if (k === "POST /api/member/purchase-intent") out = await createPurchaseIntent(env, { memberKey, body });
      else if (req.method === "POST" && url.pathname.startsWith("/api/member/purchase-orders/") && url.pathname.endsWith("/sync")) out = await syncPurchase(env, { memberKey, id: decodeURIComponent(url.pathname.slice("/api/member/purchase-orders/".length, -"/sync".length)) });
      else if (isRead && url.pathname.startsWith("/api/member/purchase-orders/")) out = await readPurchase(env, { memberKey, id: decodeURIComponent(url.pathname.slice("/api/member/purchase-orders/".length)) });
      else return json(env, { ok: false, error: "method_not_allowed" }, 405);
    }
  } catch (err) {
    console.error("[member-purchase] route failed: " + String((err && err.message) || err).slice(0, 160));
    return json(env, { ok: false, error: "purchase_unavailable" }, 503);
  }
  const status = out.error ? (out.status || 400) : 200;
  const { status: _s, ...pub } = out;
  const r = json(env, pub, status);
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}

async function memberCheckoutRoute(env, req, url, k) {
  const isRead = req.method === "GET";
  const isWrite = req.method === "POST" || req.method === "PATCH";
  if (!isRead && !isWrite) return json(env, { ok: false, error: "method_not_allowed" }, 405);
  if (await limited(env, req, url.pathname.startsWith("/api/consumables") ? "/api/consumables" : "/api/checkout")) return json(env, { ok: false, error: "rate_limited" }, 429);
  let body = {};
  if (isWrite) {
    if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { ok: false, error: "bad_origin" }, 403);
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return json(env, { ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 4096) return json(env, { ok: false, error: "too_large" }, 413);
    try { body = JSON.parse(raw); } catch (_) { return json(env, { ok: false, error: "bad_json" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json(env, { ok: false, error: "bad_json" }, 400);
  }
  let g;
  try { g = await checkoutMember(env, req); }
  catch (_) { return json(env, { ok: false, error: "membership_check_unavailable" }, 503); }
  if (g.res) { g.res.headers.set("Cache-Control", "private, no-store"); return g.res; }
  const memberKey = g.m.discord_id;
  let out;
  try {
    if (k === "POST /api/checkout/session") out = await createItemCheckout(env, { memberKey, body });
    else if (isRead && url.pathname.startsWith("/api/checkout/orders/")) out = await readOrder(env, { memberKey, id: decodeURIComponent(url.pathname.slice("/api/checkout/orders/".length)) });
    else if (k === "GET /api/consumables") out = await listConsumables(env, { memberKey });
    else if (k === "POST /api/consumables") out = await addConsumable(env, { memberKey, body });
    else if (req.method === "PATCH" && url.pathname.startsWith("/api/consumables/")) out = await patchConsumable(env, { memberKey, id: decodeURIComponent(url.pathname.slice("/api/consumables/".length)), body });
    else return json(env, { ok: false, error: "method_not_allowed" }, 405);
  } catch (err) {
    console.error("[checkout] route failed: " + String((err && err.message) || err).slice(0, 160));
    return json(env, { ok: false, error: "checkout_unavailable" }, 503);
  }
  const status = out.error ? (out.status || 400) : (out.status_code || 200);
  const { status: _s, status_code: _c, ...pub } = out;
  const r = json(env, pub, status);
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}

// ---- Webverse login slots: Email, GitHub, Discord, X only; 1 linked account per technology; swap keeps root + Scrolls ----
const LINK_FLOW = "__Host-ckw_link";
const X_FLOW = "__Host-ckw_xoauth";
const X_AUTHORIZE = "https://x.com/i/oauth2/authorize";
const X_TOKEN = "https://api.x.com/2/oauth2/token";
const X_ME = "https://api.x.com/2/users/me";

function refusedProviderRoute(url) {
  const m = /^\/auth\/(?:link\/)?([a-z]+)(?:\/callback)?$/.exec(url.pathname);
  return !!(m && (m[1] === "google" || m[1] === "apple"));
}

async function xLogin(env) {
  if (!env.X_CLIENT_ID) {
    try { await audit(env, null, "login_x_not_configured", null); } catch (_) {}
    return redirect(env.SITE_ORIGIN + "/base/?login=x_unavailable");
  }
  const state = rand(), verifier = rand(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const u = new URL(X_AUTHORIZE);
  u.search = new URLSearchParams({ response_type: "code", client_id: env.X_CLIENT_ID, redirect_uri: env.AUTH_ORIGIN + "/auth/x/callback",
    scope: "users.read tweet.read", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
  return redirect(u.toString(), [setCookie(X_FLOW, state + "." + verifier, 600)]);
}

async function xIdentity(env, req, url) {
  const flow = parseCookies(req.headers.get("Cookie"))[X_FLOW] || "";
  const [state, verifier] = flow.split(".");
  const code = url.searchParams.get("code");
  if (!env.X_CLIENT_ID || !state || !verifier || !code || url.searchParams.get("state") !== state) throw new Error("x_bad_state");
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: env.AUTH_ORIGIN + "/auth/x/callback", code_verifier: verifier, client_id: env.X_CLIENT_ID });
  if (env.X_CLIENT_SECRET) headers.Authorization = "Basic " + btoa(env.X_CLIENT_ID + ":" + env.X_CLIENT_SECRET);
  const tr = await fetch(X_TOKEN, { method: "POST", headers, body });
  if (!tr.ok) throw new Error("token_status_" + tr.status);
  const access_token = (await tr.json()).access_token;
  if (typeof access_token !== "string" || !access_token) throw new Error("no_access_token");
  const ur = await fetch(X_ME, { headers: { Authorization: "Bearer " + access_token } });
  if (!ur.ok) throw new Error("user_status_" + ur.status);
  const user = (await ur.json()).data;
  if (!user || (typeof user.id !== "string" && typeof user.id !== "number")) throw new Error("no_user_id");
  return { key: "x:" + user.id, label: String(user.username || user.name || "").slice(0, 64) };
}

async function xCallback(env, req, url) {
  const clear = [setCookie(X_FLOW, "", 0), setCookie(LINK_FLOW, "", 0)];
  const back = (why) => redirect(env.SITE_ORIGIN + "/base/?login=" + why, clear);
  let actor = null;
  try {
    if (!env.X_CLIENT_ID) return back("x_unavailable");
    const who = await xIdentity(env, req, url);
    actor = who.key;
    const link = readLinkFlow(req, url, "x");
    if (link) return finishLink(env, req, link, who.key, who.label, clear);
    const tok = await issueSession(env, req, who.key, who.label || "member");
    if (!tok) { await audit(env, actor, "login_blocked", null); return back("failed"); }
    await audit(env, actor, "login_x", null);
    return redirect(env.SITE_ORIGIN + "/base/?login=ok", [...clear, setCookie(COOKIE, tok, SESSION_HOURS * 3600)]);
  } catch (err) {
    if (err instanceof RevocationCheckUnavailable) return unavailableJson(env);
    try { await audit(env, actor, "login_x_error", { error: safeErr(err) }); } catch (_) {}
    return back("failed");
  }
}

function readLinkFlow(req, url, provider) {
  const raw = parseCookies(req.headers.get("Cookie"))[LINK_FLOW];
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || v.provider !== provider || typeof v.root !== "string" || typeof v.state !== "string") return null;
    if (url.searchParams.get("state") !== v.state) return null;
    return v;
  } catch (_) { return null; }
}

async function finishLink(env, req, link, newKey, label, clearCookies) {
  const done = (why) => redirect(env.SITE_ORIGIN + "/base/?slot=" + why + "&provider=" + link.provider, clearCookies);
  const m = await sessionMember(env, req);
  if (!m) return done("signed_out");
  const root = await rootFor(env, m.discord_id);
  if (root !== link.root && m.discord_id !== link.root) return done("failed");
  const out = await applySlotSwap(env, link.root, link.provider, newKey, label, { checkLinkAllowed, audit });
  return done(out.ok ? "swapped" : (out.error === "slot_taken" ? "taken" : "failed"));
}

// GET /auth/link/github | /auth/link/discord | /auth/link/x : signed-in member starts proving the new login for that slot.
async function startSlotLink(env, req, provider) {
  const m = await sessionMember(env, req);
  if (!m) return redirect(env.SITE_ORIGIN + "/base/?slot=signed_out&provider=" + provider);
  const root = await rootFor(env, m.discord_id);
  const state = rand(), verifier = rand(48);
  const challenge = b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)));
  const linkCookie = setCookie(LINK_FLOW, JSON.stringify({ root, provider, state }), 600);
  if (provider === "github") {
    if (!env.GITHUB_CLIENT_ID) return redirect(env.SITE_ORIGIN + "/base/?slot=unavailable&provider=github");
    const u = new URL(GITHUB + "/login/oauth/authorize");
    u.search = new URLSearchParams({ response_type: "code", client_id: env.GITHUB_CLIENT_ID, scope: "read:user",
      redirect_uri: env.AUTH_ORIGIN + "/auth/github/callback", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    return redirect(u.toString(), [setCookie(GH_FLOW, state + "." + verifier, 600), linkCookie]);
  }
  if (provider === "discord") {
    const u = new URL(DISCORD + "/oauth2/authorize");
    u.search = new URLSearchParams({ response_type: "code", client_id: env.DISCORD_CLIENT_ID, scope: "identify guilds.members.read",
      redirect_uri: env.AUTH_ORIGIN + "/auth/callback", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    return redirect(u.toString(), [setCookie(FLOW, state + "." + verifier, 600), linkCookie]);
  }
  if (provider === "x") {
    if (!env.X_CLIENT_ID) return redirect(env.SITE_ORIGIN + "/base/?slot=unavailable&provider=x");
    const u = new URL(X_AUTHORIZE);
    u.search = new URLSearchParams({ response_type: "code", client_id: env.X_CLIENT_ID, redirect_uri: env.AUTH_ORIGIN + "/auth/x/callback",
      scope: "users.read tweet.read", state, code_challenge: challenge, code_challenge_method: "S256" }).toString();
    return redirect(u.toString(), [setCookie(X_FLOW, state + "." + verifier, 600), linkCookie]);
  }
  return json(env, { error: "provider_not_allowed" }, 400);
}

// POST /auth/link/email {email} or form email: sends a one-time confirmation to the new address.
async function startEmailSlotLink(env, req) {
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return json(env, { error: "bad_origin" }, 403);
  const m = await sessionMember(env, req);
  if (!m) return json(env, { signedIn: false }, 401);
  let email = "";
  const ct = (req.headers.get("Content-Type") || "").toLowerCase();
  try {
    if (ct.includes("application/json")) { const b = await req.json(); email = String((b && b.email) || ""); }
    else { const fd = await req.formData(); email = String(fd.get("email") || ""); }
  } catch (_) { email = ""; }
  email = email.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(env, { ok: false, error: "bad_email" }, 400);
  if (!env.RESEND_API_KEY) return json(env, { ok: false, error: "email_not_configured" }, 503);
  if (!(await ensureSlotTables(env))) return json(env, { ok: false, error: "slots_unavailable" }, 503);
  const root = await rootFor(env, m.discord_id);
  const token = rand(32);
  const t = now();
  const exp = new Date(Date.now() + 15 * 60e3).toISOString();
  await env.DB.prepare("INSERT INTO email_tokens (token_hash, email, created_at, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)").bind(await sha256(token), email, t, exp).run();
  await env.DB.prepare("INSERT INTO webverse_email_links (token_hash, root_key, email, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)").bind(await sha256(token), root, email, exp).run();
  const link = env.AUTH_ORIGIN + "/auth/email/verify?token=" + encodeURIComponent(token);
  const sr = await fetch("https://api.resend.com/emails", { method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.RESEND_API_KEY },
    body: JSON.stringify({ from: env.EMAIL_FROM || "Clover Kingdom <login@cloverkingdom.net>", to: [email],
      subject: "Confirm your Clover Kingdom email slot",
      text: "Open this one-time link in the same browser where you are signed in to link this email to your account. It works once and expires in 15 minutes.\n\n" + link,
      html: "<p>Open this one-time link in the same browser where you are signed in to link this email to your account.</p><p><a href=\"" + link + "\">Link this email</a></p>" }) });
  if (!sr.ok) return json(env, { ok: false, error: "email_send_failed" }, 502);
  try { await audit(env, root, "slot_email_link_sent", null); } catch (_) {}
  return json(env, { ok: true, sent: true });
}

async function takeEmailSlotLink(env, tokenHash) {
  try {
    const r = await env.DB.prepare("SELECT root_key FROM webverse_email_links WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?").bind(tokenHash, now()).first();
    if (!r) return null;
    await env.DB.prepare("UPDATE webverse_email_links SET used_at = ? WHERE token_hash = ?").bind(now(), tokenHash).run();
    return r;
  } catch (_) { return null; }
}

async function listSlots(env, req) {
  const m = await sessionMember(env, req);
  if (!m) return json(env, { signedIn: false }, 401);
  const root = await rootFor(env, m.discord_id);
  const slots = await readSlots(env, root);
  const r = json(env, { ok: true, providers: LOGIN_PROVIDERS.slice(), slots: publicSlots(slots), doors: doorsOf(slots), maxPerProvider: 1 });
  r.headers.set("Cache-Control", "private, no-store");
  return r;
}

// POST /api/account/slots/swap { provider } -> where to prove the new login. Email may include { email }.
async function swapSlotRoute(env, req) {
  const g = await writeGuard(env, req, 2048, "/api/account/slots");
  if (g.res) return g.res;
  const provider = String(g.body.provider || "").toLowerCase();
  if (!providerAllowed(provider)) return json(env, { ok: false, error: "provider_not_allowed", providers: LOGIN_PROVIDERS.slice() }, 400);
  if (provider === "email") {
    return json(env, { ok: true, provider, action: "email", endpoint: "/auth/link/email" });
  }
  return json(env, { ok: true, provider, action: "redirect", url: env.AUTH_ORIGIN + "/auth/link/" + provider });
}

export default {
  async fetch(req, env) {
    try {
      await bindOwnerEnv(env);
      const gate = await networkGate(req, env);
      if (gate) return secure(gate);
      const res = secure(await route(req, env));
      // Calendar API (Knight 2026-12-26): no-store, CORS to https://cloverkingdom.net only, nosniff, CSP default-src 'none'.
      return new URL(req.url).pathname.startsWith("/api/calendar/") ? calendarHeaders(res) : res;
    }
    catch (err) {
      if (err instanceof RevocationCheckUnavailable) return secure(unavailableJson(env));
      return secure(new Response("error", { status: 500 }));
    }
  },
  // Daily cron: 90-day purge of lapsed Members' personal calendars (Knight AMBER 2027-01-02). Never throws.
  async scheduled(event, env, ctx) {
    const job = runCalendarPurge(env).catch(() => ({ ok: false, error: "purge_failed" }));
    try { if (ctx && typeof ctx.waitUntil === "function") ctx.waitUntil(job); } catch (_) {}
    await job;
  },
};
