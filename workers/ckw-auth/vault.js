// The Vault (DRAGON's room, /dragon/) door. Draft 2026-12-31.
// Rules: highest security. Each person who enters gets their own private session. Nobody can invite or bring in other
// members. Anything else that tries to enter is refused (403), closes that member's active Vault session, and is
// written to the owner-only flag log. While a member has an uncleared flag, their Vault stays shut.
// Fail closed: any read or write error denies.
// These routes never move money and never grant seats. They only read the session and write vault_sessions / vault_flags.
//
// Routes (index.js passes them here):
//   POST /api/vault/enter            open (or keep) this login session's Vault session
//   POST /api/vault/leave            close this login session's Vault session
//   GET  /api/vault/state            is this login session inside the Vault
//   GET  /api/vault/flags            owner only: the flag log and its chain check
//   POST /api/vault/flags/:id/clear  owner only: append a clear row for one flag
//   any /api/vault/(invite|share|visit)... or a request carrying invite/share/visit/guest -> refused and flagged
//
// Vault data routes: the /dragon/ page reads shared member routes (/api/ess/me, /api/cards/me, ...), which other pages
// also use. A request to one of those that says it comes from the Vault (header X-CKW-Room: vault, or Referer path
// /dragon/) must hold this login session's active Vault session, or it is refused.

export const VAULT_IDLE_MS = 30 * 60 * 1000; // a Vault session nobody used for 30 minutes is no longer active
export const VAULT_DATA_PATHS = Object.freeze(["/api/ess/me", "/api/cards/me", "/api/calendar/posts", "/api/offers"]);
export const GENESIS_HASH = "0".repeat(64);

const INVITE_PATH = /^\/api\/vault\/(invite|invites|share|visit|guest)(\/|$)/;
const INVITE_KEYS = ["invite", "share", "visit", "guest", "invitee", "with"];
const MEMBER_KEYS = ["member", "memberId", "member_id", "for"];
const CLEAR_PATH = /^\/api\/vault\/flags\/(\d{1,12})\/clear$/;

export function isVaultRoute(pathname) {
  return pathname === "/api/vault" || pathname.startsWith("/api/vault/");
}

export function invitesEnabled(env) {
  return String((env && env.VAULT_INVITES_ENABLED) || "false").toLowerCase() === "true";
}

const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function sha256Hex(s) {
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

// The hashed content of one flag row. Only the stored, never-changed fields.
export function flagContent(r) {
  return JSON.stringify([Number(r.id), String(r.created_at), r.member_id == null ? null : String(r.member_id), String(r.reason), String(r.path), String(r.kind || "flag"), r.clears_id == null ? null : Number(r.clears_id)]);
}

async function all(env, sql, binds = []) {
  const st = env.DB.prepare(sql);
  const r = await (binds.length ? st.bind(...binds) : st).all();
  return (r && r.results) || [];
}
async function one(env, sql, binds = []) {
  const st = env.DB.prepare(sql);
  return (await (binds.length ? st.bind(...binds) : st).first()) || null;
}
async function run(env, sql, binds = []) {
  const st = env.DB.prepare(sql);
  return (binds.length ? st.bind(...binds) : st).run();
}

export async function readFlags(env) {
  return all(env, "SELECT id, created_at, member_id, reason, path, kind, clears_id, prev_hash, row_hash FROM vault_flags ORDER BY id ASC");
}

// Recompute the chain. -> { ok, rows, brokenAt }
export async function verifyFlagChain(rows) {
  let prev = GENESIS_HASH;
  for (const r of rows) {
    if (r.prev_hash !== prev) return { ok: false, rows: rows.length, brokenAt: Number(r.id) };
    const h = await sha256Hex(prev + flagContent(r));
    if (h !== r.row_hash) return { ok: false, rows: rows.length, brokenAt: Number(r.id) };
    prev = r.row_hash;
  }
  return { ok: true, rows: rows.length, brokenAt: null };
}

// Append one row to the chain. Throws on any error (callers deny).
export async function appendFlag(env, { memberId = null, reason, path, kind = "flag", clearsId = null }, nowIso) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const last = await one(env, "SELECT id, row_hash FROM vault_flags ORDER BY id DESC LIMIT 1");
    const id = last ? Number(last.id) + 1 : 1;
    const prev = last ? String(last.row_hash) : GENESIS_HASH;
    const row = { id, created_at: nowIso, member_id: memberId, reason, path, kind, clears_id: clearsId };
    const rowHash = await sha256Hex(prev + flagContent(row));
    try {
      await run(env, "INSERT INTO vault_flags (id, created_at, member_id, reason, path, kind, clears_id, prev_hash, row_hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [id, nowIso, memberId, reason, path, kind, clearsId, prev, rowHash]);
      return { id, rowHash };
    } catch (e) {
      if (attempt === 2 || !/UNIQUE|PRIMARY KEY/i.test(String((e && e.message) || e))) throw e;
    }
  }
  throw new Error("vault_flag_append_failed");
}

function clearedIds(rows) {
  return new Set(rows.filter((r) => r.kind === "clear" && r.clears_id != null).map((r) => Number(r.clears_id)));
}
export function unclearedFlagsFor(rows, memberId) {
  const cleared = clearedIds(rows);
  return rows.filter((r) => (r.kind || "flag") === "flag" && r.member_id != null && String(r.member_id) === String(memberId) && !cleared.has(Number(r.id)));
}

async function closeVaultSession(env, memberId, reason, nowIso) {
  await run(env, "UPDATE vault_sessions SET closed_at = ?, closed_reason = ? WHERE member_id = ? AND closed_at IS NULL", [nowIso, reason, memberId]);
}

function cookieToken(req) {
  const c = req.headers.get("Cookie") || "";
  const m = /(?:^|;\s*)__Host-ckw_session=([^;]+)/.exec(c);
  return m ? m[1] : null;
}

// Look at the login session, even when it is expired or revoked, so a refused try can still be tied to its member.
// -> { state: "ok"|"missing"|"expired"|"revoked", memberId, sessionHash, member }
async function loginState(env, req, deps) {
  const tok = cookieToken(req);
  if (!tok) return { state: "missing", memberId: null };
  const h = await deps.sha256(tok);
  const row = await one(env,
    "SELECT s.discord_id, s.revoked_at, s.expires_at, s.session_epoch AS se, m.session_epoch AS me, m.blocked FROM sessions s JOIN members m ON m.discord_id = s.discord_id WHERE s.id_hash = ?", [h]);
  if (!row) return { state: "missing", memberId: null, sessionHash: h };
  const base = { memberId: row.discord_id, sessionHash: h };
  if (row.revoked_at || Number(row.blocked) === 1 || row.se !== row.me) return { ...base, state: "revoked" };
  if (!(row.expires_at > deps.now())) return { ...base, state: "expired" };
  let m;
  try { m = await deps.sessionMember(env, req); }
  catch (e) { if (e instanceof deps.RevocationCheckUnavailable) throw e; throw e; }
  if (!m) return { ...base, state: "revoked" }; // revoked membership, revoked seat key, or banned linked key
  if (!deps.isOwnerKey(m.discord_id)) {
    // A seat key that was issued and then revoked is caught above. Here: a paid member whose seat key is missing.
    let seat = null;
    try { seat = await one(env, "SELECT seat_key_hash, seat_key_revoked_at FROM members WHERE discord_id = ?", [m.discord_id]); }
    catch (e) { if (!deps.seatColumnsMissing(e)) throw e; seat = { seat_key_hash: "n/a" }; }
    if (seat && seat.seat_key_revoked_at) return { ...base, state: "revoked" };
    const acc = await deps.libraryAccess(env, m.discord_id, false);
    const paid = acc && acc.libraryTier === "members";
    if (paid && seat && !seat.seat_key_hash && !(await deps.staffOf(env, m))) return { ...base, state: "seat_missing", member: m };
  }
  return { ...base, state: "ok", member: m };
}

function requestedOtherMember(url, body, memberId) {
  for (const k of MEMBER_KEYS) {
    const v = url.searchParams.get(k);
    if (v != null && v !== "" && v !== memberId) return true;
    if (body && typeof body === "object" && body[k] != null && String(body[k]) !== String(memberId)) return true;
  }
  return false;
}
function inviteAsked(url, body) {
  if (INVITE_PATH.test(url.pathname)) return true;
  for (const k of INVITE_KEYS) {
    if (url.searchParams.has(k)) return true;
    if (body && typeof body === "object" && body[k] != null) return true;
  }
  return false;
}

async function readBody(req) {
  if (req.method !== "POST") return null;
  const raw = await req.text();
  if (!raw) return null;
  if (raw.length > 4096) return { __tooLarge: true };
  try { const b = JSON.parse(raw); return b && typeof b === "object" && !Array.isArray(b) ? b : { __bad: true }; } catch (_) { return { __bad: true }; }
}

function fromVault(req) {
  if (String(req.headers.get("X-CKW-Room") || "").toLowerCase() === "vault") return true;
  const ref = req.headers.get("Referer");
  if (ref) { try { const p = new URL(ref).pathname; return p === "/dragon" || p.startsWith("/dragon/"); } catch (_) { return false; } }
  return false;
}

export async function handleVault(req, env, url, deps) {
  const { json } = deps;
  const deny = (error, status = 403, extra = {}) => { const r = json(env, { ok: false, open: false, error, ...extra }, status); r.headers.set("Cache-Control", "private, no-store"); return r; };
  const ok = (body) => { const r = json(env, { ok: true, ...body }, 200); r.headers.set("Cache-Control", "private, no-store"); return r; };
  const nowIso = () => new Date().toISOString();
  const path = url.pathname.slice(0, 200);

  // Refuse + flag + close the member's active Vault session.
  const refuse = async (memberId, reason) => {
    const t = nowIso();
    if (memberId) await closeVaultSession(env, memberId, reason, t);
    await appendFlag(env, { memberId, reason, path }, t);
    return deny("vault_refused", 403, { reason });
  };

  try {
    // ---- owner-only flag log ----
    const clearMatch = CLEAR_PATH.exec(url.pathname);
    if (url.pathname === "/api/vault/flags" || clearMatch || url.pathname.startsWith("/api/vault/flags")) {
      if (req.method === "POST" && clearMatch) {
        if (req.headers.get("Origin") !== env.SITE_ORIGIN) return deny("bad_origin", 403);
      } else if (!(req.method === "GET" && url.pathname === "/api/vault/flags")) {
        return deny("method_not_allowed", 405);
      }
      const m = await deps.sessionMember(env, req);
      if (!m) return deny("signed_out", 401);
      if (!deps.isOwnerKey(m.discord_id)) return deny("forbidden", 403);
      const rows = await readFlags(env);
      if (req.method === "GET") {
        const cleared = clearedIds(rows);
        const chain = await verifyFlagChain(rows);
        return ok({ chain, flags: rows.map((r) => ({ id: Number(r.id), createdAt: r.created_at, memberId: r.member_id, reason: r.reason, path: r.path, kind: r.kind || "flag", clearsId: r.clears_id == null ? null : Number(r.clears_id), cleared: (r.kind || "flag") === "flag" ? cleared.has(Number(r.id)) : undefined, rowHash: r.row_hash })) });
      }
      const id = Number(clearMatch[1]);
      const target = rows.find((r) => Number(r.id) === id && (r.kind || "flag") === "flag");
      if (!target) return deny("no_such_flag", 404);
      if (clearedIds(rows).has(id)) return ok({ cleared: id, alreadyCleared: true });
      await appendFlag(env, { memberId: target.member_id, reason: "owner_cleared", path, kind: "clear", clearsId: id }, nowIso());
      return ok({ cleared: id });
    }

    // ---- member door ----
    const isEnter = req.method === "POST" && url.pathname === "/api/vault/enter";
    const isLeave = req.method === "POST" && url.pathname === "/api/vault/leave";
    const isState = req.method === "GET" && url.pathname === "/api/vault/state";
    const invitePath = INVITE_PATH.test(url.pathname);
    if (!isEnter && !isLeave && !isState && !invitePath) {
      if (["/api/vault/enter", "/api/vault/leave", "/api/vault/state"].includes(url.pathname)) return deny("method_not_allowed", 405);
      return deny("not_found", 404);
    }
    if (isEnter || isLeave) {
      if (req.headers.get("Origin") !== env.SITE_ORIGIN) return deny("bad_origin", 403);
    }
    const body = await readBody(req);
    const who = await loginState(env, req, deps);

    if (inviteAsked(url, body)) {
      // Invites are not built. While VAULT_INVITES_ENABLED is not "true" every invite, share or visit try is refused and flagged.
      return refuse(who.memberId, invitesEnabled(env) ? "invite_not_built" : "invite_attempt");
    }
    if (who.state === "missing") return refuse(null, "seat_missing");
    if (who.state === "expired") return refuse(who.memberId, "seat_expired");
    if (who.state === "revoked") return refuse(who.memberId, "seat_revoked");
    if (who.state === "seat_missing") return refuse(who.memberId, "seat_missing");
    const memberId = who.memberId;

    if (requestedOtherMember(url, body, memberId)) return refuse(memberId, "cross_member");

    const flags = await readFlags(env);
    const chain = await verifyFlagChain(flags);
    if (!chain.ok) {
      await closeVaultSession(env, memberId, "flag_chain_broken", nowIso());
      return deny("vault_shut", 403, { reason: "flag_chain_broken" });
    }
    if (unclearedFlagsFor(flags, memberId).length) {
      await closeVaultSession(env, memberId, "vault_shut", nowIso());
      return deny("vault_shut", 403, { reason: "uncleared_flag" });
    }

    const blocked = await deps.membershipRequiredResponse(env, who.member);
    if (blocked) return deny("membership_required", 403);

    const vs = await one(env, "SELECT member_id, session_hash, last_seen_at, closed_at FROM vault_sessions WHERE member_id = ?", [memberId]);
    const active = vs && !vs.closed_at && Date.parse(vs.last_seen_at) + VAULT_IDLE_MS > Date.now();
    const t = nowIso();

    if (isLeave) {
      if (active && vs.session_hash !== who.sessionHash) return refuse(memberId, "second_session");
      if (vs && vs.session_hash === who.sessionHash) await closeVaultSession(env, memberId, "left", t);
      return ok({ open: false });
    }
    if (active && vs.session_hash !== who.sessionHash) return refuse(memberId, "second_session");
    if (isState) {
      if (!active) return ok({ open: false });
      await run(env, "UPDATE vault_sessions SET last_seen_at = ? WHERE member_id = ?", [t, memberId]);
      return ok({ open: true, enteredAt: undefined });
    }
    // enter
    await run(env,
      "INSERT INTO vault_sessions (member_id, session_hash, entered_at, last_seen_at, closed_at, closed_reason) VALUES (?, ?, ?, ?, NULL, NULL) " +
      "ON CONFLICT(member_id) DO UPDATE SET session_hash = excluded.session_hash, entered_at = excluded.entered_at, last_seen_at = excluded.last_seen_at, closed_at = NULL, closed_reason = NULL",
      [memberId, who.sessionHash, t, t]);
    return ok({ open: true, invitesEnabled: invitesEnabled(env) });
  } catch (_) {
    return deny("vault_unavailable", 403, { reason: "check_failed" });
  }
}

// Guard for shared member data routes when the request comes from the Vault page.
// -> a Response to refuse with, or null to let the route answer as usual.
export async function vaultDataGuard(req, env, url, deps) {
  if (!VAULT_DATA_PATHS.includes(url.pathname) || !fromVault(req)) return null;
  const { json } = deps;
  const deny = (reason) => { const r = json(env, { ok: false, error: "vault_refused", reason }, 403); r.headers.set("Cache-Control", "private, no-store"); return r; };
  try {
    const path = url.pathname;
    const who = await loginState(env, req, deps);
    const t = new Date().toISOString();
    const refuse = async (reason) => {
      if (who.memberId) await closeVaultSession(env, who.memberId, reason, t);
      await appendFlag(env, { memberId: who.memberId, reason, path }, t);
      return deny(reason);
    };
    for (const k of INVITE_KEYS) if (url.searchParams.has(k)) return refuse("invite_attempt");
    if (who.state !== "ok") return refuse(who.state === "expired" ? "seat_expired" : who.state === "missing" ? "seat_missing" : "seat_revoked");
    if (requestedOtherMember(url, null, who.memberId)) return refuse("cross_member");
    const flags = await readFlags(env);
    const chain = await verifyFlagChain(flags);
    if (!chain.ok) return deny("flag_chain_broken");
    if (unclearedFlagsFor(flags, who.memberId).length) return deny("uncleared_flag");
    const vs = await one(env, "SELECT session_hash, last_seen_at, closed_at FROM vault_sessions WHERE member_id = ?", [who.memberId]);
    const active = vs && !vs.closed_at && Date.parse(vs.last_seen_at) + VAULT_IDLE_MS > Date.now();
    if (!active) return deny("vault_not_entered");
    if (vs.session_hash !== who.sessionHash) return refuse("second_session");
    await run(env, "UPDATE vault_sessions SET last_seen_at = ? WHERE member_id = ?", [t, who.memberId]);
    return null;
  } catch (_) {
    return deny("check_failed");
  }
}
