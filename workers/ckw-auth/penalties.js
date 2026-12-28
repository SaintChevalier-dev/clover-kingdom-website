// Kingdom penalty ladder (2026-12-13, Saint Chevalier 4:29 PM CT). Owner-only controls; every penalty is reversible (lift).
//   Level 1 "Guest lock": still a Guest (can visit), can never become or stay a Member. Follows the account, its linked keys and,
//     for the email door, the email itself (the email key is the hash of the address, so a fresh signup with it stays locked).
//   Level 2 "Block from the Kingdom": the account is banned (members.blocked, sessions ended) AND the network is refused by this
//     Worker on every request. Guests have no account, so the network is their only handle.
// IPs are kept only as salted hashes (BUG_IP_SALT) plus a masked hint. This is a safety net, not a wall: a VPN or a new network gets past it.
// No imports from index.js (no cycle); the few index.js helpers come in through `deps`.
import { isOwnerKey, OWNER_DISCORD_ID, OWNER_EMAIL_ID, OWNER_GITHUB_ID } from "./owner-keys.js";
import { aliasGroupResult } from "./revoke-state.js";
import { ipHash } from "./bug-reports.js";
import { edgeAdd, edgeRemove, edgeConfigured } from "./edge-list.js";

export const REASON_MIN = 3;
export const REASON_MAX = 300;
export const BLOCK_MESSAGE = "You can't enter the Clover Kingdom.";
const IP_CACHE_MS = 15000;
const SEEN_DAYS = 90;
const nowIso = () => new Date().toISOString();
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const errText = (e) => String((e && e.message) || e || "");
const noTable = (e) => /no such table/i.test(errText(e));
const cleanText = (v, max) => String(v == null ? "" : v).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

/* ---------- networks ---------- */
const V4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;
// Returns { v: 4|6, text } in canonical form, or null. IPv6 is compressed/lowercased by the URL parser so typed and header forms agree.
export function canonIp(raw) {
  const s = String(raw == null ? "" : raw).trim().replace(/^\[|\]$/g, "");
  if (!s || s === "unknown") return null;
  if (V4.test(s)) return { v: 4, text: s };
  if (s.includes(":") && /^[0-9a-f:.]+$/i.test(s)) {
    try { const h = new URL("http://[" + s + "]/").hostname.replace(/^\[|\]$/g, "").toLowerCase(); return { v: 6, text: h }; } catch (_) { return null; }
  }
  return null;
}
// First four groups of an IPv6 address, fully expanded: the /64 a household or phone usually rotates inside.
function v6Prefix64(text) {
  let [head, tail] = text.split("::");
  const h = head ? head.split(":") : [];
  const t = tail !== undefined && tail ? tail.split(":") : [];
  const missing = 8 - h.length - t.length;
  const groups = tail === undefined ? h : [...h, ...Array(Math.max(0, missing)).fill("0"), ...t];
  return groups.slice(0, 4).map((g) => (g || "0").padStart(4, "0")).join(":");
}
// What goes in the Cloudflare IP List for a typed address: a v4 address, or the v6 /64 (same reach as the Worker-side hash).
export function edgeEntry(raw) {
  const c = canonIp(raw);
  if (!c) return null;
  if (c.v === 4) return c.text;
  return v6Prefix64(c.text).split(":").map((g) => g.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}
export function maskIp(c) {
  if (!c) return null;
  if (c.v === 4) { const p = c.text.split("."); return p[0] + "." + p[1] + ".x.x"; }
  return v6Prefix64(c.text).split(":").slice(0, 2).join(":") + ":…";
}
// The hashes a request is checked against. full = same string as the bug-report ip_hash; net = the IPv6 /64 (v6 only).
export async function requestIpHashes(env, ip) {
  const c = canonIp(ip);
  if (!c) return { full: null, net: null, c: null };
  const salt = env && env.BUG_IP_SALT;
  const full = await ipHash(c.text, salt);
  const net = c.v === 6 ? await ipHash("v6/64:" + v6Prefix64(c.text), salt) : null;
  return { full, net, c };
}
// The hash we STORE for an address the owner names or an account used: v4 = the address, v6 = its /64.
export async function blockHashFor(env, ip) {
  const h = await requestIpHashes(env, ip);
  if (!h.c) return null;
  return { hash: h.net || h.full, hint: maskIp(h.c) };
}

/* ---------- the network gate (every request) ---------- */
let ipCache = { at: 0, set: new Set(), ok: true };
export function resetPenaltyCache() { ipCache = { at: 0, set: new Set(), ok: true }; }
async function activeIpSet(env) {
  if (Date.now() - ipCache.at < IP_CACHE_MS) return ipCache.set;
  const set = new Set();
  try {
    const rows = (await env.DB.prepare("SELECT ip_hashes FROM kingdom_penalties WHERE lifted_at IS NULL AND level = 2 AND ip_hashes IS NOT NULL").all()).results || [];
    for (const r of rows) { try { for (const h of JSON.parse(r.ip_hashes)) set.add(String(h)); } catch (_) {} }
    ipCache = { at: Date.now(), set, ok: true };
  } catch (e) {
    // A network gate that cannot be read must not take the whole Kingdom down: it fails OPEN (and says so in the log).
    if (!noTable(e)) console.error("[penalties][ip-gate-unreadable] failing open: " + errText(e).slice(0, 160));
    ipCache = { at: Date.now() - IP_CACHE_MS + 3000, set: new Set(), ok: false };
    return ipCache.set;
  }
  return set;
}
export async function ipIsBlocked(env, ip) {
  const set = await activeIpSet(env);
  if (!set.size) return false;
  const h = await requestIpHashes(env, ip);
  return !!((h.full && set.has(h.full)) || (h.net && set.has(h.net)));
}

/* ---------- Level 1 / Level 2 on an account ---------- */
// { locked, level, failed }. Owner keys are never locked. Follows linked keys. A missing table (migration not applied) = not locked.
export async function guestLockStatus(env, memberKey) {
  if (!memberKey || isOwnerKey(memberKey)) return { locked: false, level: 0, failed: false };
  const g = await aliasGroupResult(env, memberKey);
  if (g.failed) return { locked: false, level: 0, failed: true };
  const keys = [memberKey, ...g.keys].filter((k) => !isOwnerKey(k));
  try {
    const ph = keys.map(() => "?").join(",");
    const r = await env.DB.prepare("SELECT level FROM kingdom_penalties WHERE lifted_at IS NULL AND member_key IN (" + ph + ") ORDER BY level DESC LIMIT 1").bind(...keys).first();
    return { locked: !!r, level: r ? Number(r.level) : 0, failed: false };
  } catch (e) {
    if (noTable(e)) return { locked: false, level: 0, failed: false };
    console.error("[penalties][db-error] guest-lock read failed; answering try again: " + errText(e).slice(0, 160));
    return { locked: false, level: 0, failed: true };
  }
}

// Best effort, on sign-in: remember the network an account used (hash + hint only) so Level 2 can reach it later.
export async function recordIpSeen(env, memberKey, ip) {
  try {
    if (!memberKey) return;
    const b = await blockHashFor(env, ip);
    if (!b) return;
    const t = nowIso();
    await env.DB.prepare("INSERT INTO member_ip_seen (member_key, ip_hash, ip_hint, first_seen, last_seen) VALUES (?, ?, ?, ?, ?) ON CONFLICT(member_key, ip_hash) DO UPDATE SET last_seen = excluded.last_seen")
      .bind(String(memberKey).slice(0, 200), b.hash, b.hint, t, t).run();
  } catch (_) { /* never breaks a login */ }
}

async function seenHashes(env, memberKey) {
  const since = new Date(Date.now() - SEEN_DAYS * 86400e3).toISOString();
  try {
    return ((await env.DB.prepare("SELECT ip_hash, ip_hint FROM member_ip_seen WHERE member_key = ? AND last_seen >= ? ORDER BY last_seen DESC LIMIT 3").bind(memberKey, since).all()).results) || [];
  } catch (e) { if (noTable(e)) return []; throw e; }
}
async function ownerNetworkHas(env, hashes) {
  if (!hashes.length) return false;
  const ph = hashes.map(() => "?").join(",");
  try {
    const r = await env.DB.prepare("SELECT 1 AS x FROM member_ip_seen WHERE ip_hash IN (" + ph + ") AND member_key IN (?, ?, ?) LIMIT 1").bind(...hashes, OWNER_DISCORD_ID, OWNER_EMAIL_ID, OWNER_GITHUB_ID).first();
    return !!r;
  } catch (e) { if (noTable(e)) return false; throw e; }
}

const err = (error, status) => ({ error, status });
const keyKind = (k) => (String(k).startsWith("em:") ? "email" : String(k).startsWith("gh:") ? "github" : "discord");

export async function applyPenalty(env, owner, body, deps) {
  const level = Number(body && body.level);
  if (level !== 1 && level !== 2) return err("bad_level", 400);
  const reason = cleanText(body.reason, REASON_MAX);
  if (reason.length < REASON_MIN) return err("reason_required", 400);
  if (!owner || !(isOwnerKey(owner.discord_id) || (deps && deps.staffAuthorized === true))) return err("forbidden", 403); /* staff: Moderator / Admin route checked the rank first (ranks.js) */

  // Who is the target? An account key, an email address (becomes the email-door key), a network, or a bug report (its filer).
  let memberKey = typeof body.memberKey === "string" ? body.memberKey.trim().slice(0, 200) : "";
  let ipHashes = [], ipHints = [], edgeEntries = [];
  if (!memberKey && typeof body.email === "string" && body.email.trim()) {
    const email = body.email.trim().toLowerCase();
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return err("bad_email", 400);
    memberKey = "em:" + (await sha256(email));
  }
  if (body.bugReportId != null && body.bugReportId !== "") {
    let rep;
    try { rep = await env.DB.prepare("SELECT member_key, ip_hash FROM webverse_bug_reports WHERE id = ?").bind(Number(body.bugReportId)).first(); }
    catch (_) { return err("bug_reports_unavailable", 503); }
    if (!rep) return err("no_such_report", 404);
    if (!memberKey && rep.member_key) memberKey = String(rep.member_key);
    if (level === 2 && rep.ip_hash) { ipHashes.push(String(rep.ip_hash)); ipHints.push("from report #" + Number(body.bugReportId)); }
  }
  if (typeof body.ip === "string" && body.ip.trim()) {
    if (level !== 2) return err("level1_needs_account", 400);
    const b = await blockHashFor(env, body.ip);
    if (!b) return err("bad_ip", 400);
    ipHashes.push(b.hash); ipHints.push(b.hint);
    const ee = edgeEntry(body.ip); if (ee) edgeEntries.push(ee);
  }
  if (level === 1 && !memberKey) return err("level1_needs_account", 400);
  if (!memberKey && !ipHashes.length) return err("no_target", 400);

  let label = null, prior = 0, existingMember = null;
  if (memberKey) {
    const allowed = await deps.checkBanAllowed(env, memberKey);
    if (!allowed.ok) return err(allowed.error, allowed.status);
    try {
      existingMember = await env.DB.prepare("SELECT discord_id, display_name, blocked FROM members WHERE discord_id = ?").bind(memberKey).first();
      const dup = await env.DB.prepare("SELECT id FROM kingdom_penalties WHERE lifted_at IS NULL AND level = ? AND member_key = ?").bind(level, memberKey).first();
      if (dup) return { error: "already_applied", status: 409, id: Number(dup.id) };
    } catch (_) { return err("penalties_unavailable", 503); }
    label = existingMember ? cleanText(existingMember.display_name, 64) : (keyKind(memberKey) === "email" ? "Member " + memberKey.slice(3, 7).toUpperCase() : "Unknown member");
    prior = existingMember && Number(existingMember.blocked) === 1 ? 1 : 0;
    // "Block from the Kingdom" on an account also reaches the networks it signed in from (switchable off).
    if (level === 2 && body.blockIp !== false) {
      try { for (const s of await seenHashes(env, memberKey)) { ipHashes.push(String(s.ip_hash)); ipHints.push(s.ip_hint || "seen on sign-in"); } }
      catch (_) { return err("penalties_unavailable", 503); }
    }
  }
  ipHashes = [...new Set(ipHashes)];
  // Never lock the owner out: refuse a block that touches the network Saint Chevalier is on now, or any network his own keys signed in from.
  if (ipHashes.length) {
    const mine = await requestIpHashes(env, deps.callerIp);
    if ((mine.full && ipHashes.includes(mine.full)) || (mine.net && ipHashes.includes(mine.net))) return err("would_block_your_own_network", 409);
    let shared = false;
    try { shared = await ownerNetworkHas(env, ipHashes); } catch (_) { return err("penalties_unavailable", 503); }
    if (shared) return err("shared_with_owner_network", 409);
  }

  const t = nowIso();
  let id;
  try {
    const res = await env.DB.prepare(
      "INSERT INTO kingdom_penalties (level, member_key, member_label, ip_hashes, ip_hints, reason, prior_blocked, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind(level, memberKey || null, label, ipHashes.length ? JSON.stringify(ipHashes) : null, ipHints.length ? JSON.stringify(ipHints) : null, reason, prior, t, owner.discord_id).run();
    id = Number(res && res.meta ? res.meta.last_row_id : 0);
    if (level === 2 && memberKey) {
      if (!existingMember) {
        await env.DB.prepare("INSERT INTO members (discord_id, display_name, is_si, owner_discord_id, blocked, session_epoch, last_verified_at, created_at, updated_at) VALUES (?, ?, 0, NULL, 1, 0, ?, ?, ?) ON CONFLICT(discord_id) DO UPDATE SET blocked = 1, updated_at = excluded.updated_at")
          .bind(memberKey, label || "Member", t, t, t).run();
      } else {
        await env.DB.prepare("UPDATE members SET blocked = 1, updated_at = ? WHERE discord_id = ?").bind(t, memberKey).run();
      }
      await env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE discord_id = ? AND revoked_at IS NULL").bind(t, memberKey).run();
    }
  } catch (e) {
    console.error("[penalties][apply-failed] " + errText(e).slice(0, 160));
    return err("penalties_unavailable", 503);
  }
  resetPenaltyCache();
  // The edge (Cloudflare IP List + WAF rule): only owner-typed addresses go in, with the penalty's comment so a Lift can find them.
  const edge = level === 2 ? await edgeAdd(env, id, edgeEntries) : { status: "none" };
  let sub = null;
  if (memberKey) { try { const b = await env.DB.prepare("SELECT status FROM member_billing WHERE member_key = ?").bind(memberKey).first(); sub = b ? String(b.status) : null; } catch (_) {} }
  return { ok: true, id, level, edge: edge.status, memberKey: memberKey || null, label, networksBlocked: level === 2 ? ipHashes.length : 0, subscriptionStatus: sub, audit: { id, level, memberKeyHash: memberKey ? await sha256(memberKey) : null, networks: level === 2 ? ipHashes.length : 0 } };
}

export async function liftPenalty(env, owner, body, deps) {
  if (!owner || !(isOwnerKey(owner.discord_id) || (deps && deps.staffAuthorized === true))) return err("forbidden", 403); /* staff: Admin route checked the rank first (ranks.js) */
  const id = Number(body && body.id);
  if (!Number.isInteger(id) || id < 1) return err("bad_id", 400);
  const note = cleanText(body.reason, REASON_MAX) || null;
  let row;
  try { row = await env.DB.prepare("SELECT id, level, member_key, prior_blocked, lifted_at FROM kingdom_penalties WHERE id = ?").bind(id).first(); }
  catch (_) { return err("penalties_unavailable", 503); }
  if (!row) return err("no_such_penalty", 404);
  if (row.lifted_at) return err("already_lifted", 409);
  const t = nowIso();
  try {
    const up = await env.DB.prepare("UPDATE kingdom_penalties SET lifted_at = ?, lifted_by = ?, lift_reason = ? WHERE id = ? AND lifted_at IS NULL").bind(t, owner.discord_id, note, id).run();
    if (up && up.meta && up.meta.changes === 0) return err("already_lifted", 409);
    if (Number(row.level) === 2 && row.member_key && Number(row.prior_blocked) !== 1) {
      const other = await env.DB.prepare("SELECT id FROM kingdom_penalties WHERE lifted_at IS NULL AND level = 2 AND member_key = ? LIMIT 1").bind(row.member_key).first();
      if (!other) await env.DB.prepare("UPDATE members SET blocked = 0, updated_at = ? WHERE discord_id = ?").bind(t, row.member_key).run();
    }
  } catch (e) {
    console.error("[penalties][lift-failed] " + errText(e).slice(0, 160));
    return err("penalties_unavailable", 503);
  }
  resetPenaltyCache();
  const edge = Number(row.level) === 2 ? await edgeRemove(env, id) : { status: "none" };
  return { ok: true, id, level: Number(row.level), edge: edge.status, audit: { id, level: Number(row.level), edge: edge.status } };
}

export async function listPenalties(env, { limit = 200 } = {}) {
  const lim = Math.max(1, Math.min(500, Number(limit) || 200));
  const rows = ((await env.DB.prepare(
    "SELECT id, level, member_key, member_label, ip_hashes, ip_hints, reason, created_at, created_by, lifted_at, lifted_by, lift_reason FROM kingdom_penalties ORDER BY id DESC LIMIT ?"
  ).bind(lim).all()).results) || [];
  const out = [];
  for (const r of rows) {
    let nets = 0, hints = [];
    try { nets = r.ip_hashes ? JSON.parse(r.ip_hashes).length : 0; } catch (_) {}
    try { hints = r.ip_hints ? JSON.parse(r.ip_hints) : []; } catch (_) {}
    let sub = null;
    if (r.member_key && !r.lifted_at) { try { const b = await env.DB.prepare("SELECT status FROM member_billing WHERE member_key = ?").bind(r.member_key).first(); sub = b ? String(b.status) : null; } catch (_) {} }
    out.push({
      id: Number(r.id), level: Number(r.level), active: !r.lifted_at,
      memberKey: r.member_key || null, label: r.member_label || null, door: r.member_key ? keyKind(r.member_key) : null,
      networks: nets, networkHints: hints, reason: r.reason, createdAt: r.created_at,
      liftedAt: r.lifted_at || null, liftReason: r.lift_reason || null, subscriptionStatus: sub,
    });
  }
  return out;
}

// Owner-only finder: pick the account by name (or paste its key).
export async function searchMembers(env, q) {
  const s = cleanText(q, 64);
  if (s.length < 2) return [];
  const like = "%" + s.replace(/[\\%_]/g, (c) => "\\" + c) + "%";
  const rows = ((await env.DB.prepare(
    "SELECT discord_id, display_name, blocked FROM members WHERE display_name LIKE ? ESCAPE '\\' OR discord_id = ? ORDER BY updated_at DESC LIMIT 20"
  ).bind(like, s).all()).results) || [];
  const out = [];
  for (const r of rows) {
    let lvl = 0;
    try { const p = await env.DB.prepare("SELECT level FROM kingdom_penalties WHERE lifted_at IS NULL AND member_key = ? ORDER BY level DESC LIMIT 1").bind(r.discord_id).first(); lvl = p ? Number(p.level) : 0; } catch (_) {}
    out.push({ memberKey: r.discord_id, name: cleanText(r.display_name, 64), door: keyKind(r.discord_id), owner: isOwnerKey(r.discord_id), banned: Number(r.blocked) === 1, penaltyLevel: lvl });
  }
  return out;
}

export const edgeInfo = (env) => ({ connected: edgeConfigured(env) });
