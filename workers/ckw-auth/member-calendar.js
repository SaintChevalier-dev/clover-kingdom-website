// MEMBER AGENTIC CALENDAR (CK Agentic Calendar 2027-01-02). Spec: GCKI pcki/notes/ck-calendar-join/SPEC_CKW_MEMBER_ONBOARDING_FLOW_2026-11-21.md
// section 17 (Guest / Member / owner views, quest placeholders, member-only sharing, purchase rows). Knight CONDITIONAL GREEN 2026-12-26:
//   1. server-side, fail-closed gate: no session, a missing login row, missing capability fields, a missing seat key (non-owner) or any
//      failed check reads as Guest. There is no legacy allow-by-default fallback and no Admin, staff, SI or header side door.
//   2. Guests and logged-in non-members get the identical Guest projection.
//   3. opt-in sharing keyed by opaque handles (never email, name or login id); nothing private is meant for localStorage.
//   4. strict allowlist serializer for spend rows.
//   5. past_due: 7-day grace with a billing banner, then Guest. canceled / unpaid: Guest at once. Lapsed rows frozen 90 days, then purged.
// Tables: migration 0041 (additive). Nothing here is scheduled; purgeLapsedMemberCalendars() exists in code only.
import { cleanText, validDate, validMonth, safeHttpsUrl, safeName, questGrantsFor, getPostRow, randomHex } from "./calendar.js";
import { readLoginRow, seatColumnsMissing } from "./seat-key.js";
import { billingAcrossGroup } from "./billing.js";

export const CALENDAR_ORIGIN = "https://cloverkingdom.net";
export const PAST_DUE_GRACE_DAYS = 7;
export const LAPSED_RETENTION_DAYS = 90;
export const CAPABILITY_FIELDS = Object.freeze(["paid", "seat_key_hash", "seat_key_revoked_at"]);
export const SPEND_STATUSES = Object.freeze(["wanted", "researching", "bought"]);
export const SPEND_FIELDS = Object.freeze(["id", "item", "date", "status", "amount", "running_total"]);
export const ROADMAP_FIELDS = Object.freeze(["id", "item", "lane", "owner_seat", "date", "time", "needs_jacob", "status", "map_link"]);
export const ITEMS_PER_DAY = 50;
export const QUEST_UPDATES_PER_HOUR = 10;
const DAY_MS = 86400e3;
const ID_RE = /^[a-z0-9][a-z0-9_-]{2,79}$/;
const HANDLE_RE = /^m_[a-f0-9]{16}$/;
const has = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

const guest = (reason, signedIn = false) => ({ signedIn, member: false, owner: false, view: "guest", reason, billing: null });
const memberView = (billing = null) => ({ signedIn: true, member: true, owner: false, view: "member", reason: billing ? "past_due_grace" : "paid", billing });

/* Pure decision (unit-tested). loginRow: the members row with the 0010 seat columns. acc: libraryAccess(). billingRow: the access row
   from billingAcrossGroup. pastDueSinceMs: when the calendar first saw past_due for this billing period (null if never). */
export function decideAccess({ owner = false, loginRow, acc, billingRow = null, pastDueSinceMs = null, nowMs = Date.now() } = {}) {
  if (!loginRow || typeof loginRow !== "object") return guest("missing_login_row", true);
  for (const f of CAPABILITY_FIELDS) if (!has(loginRow, f)) return guest("missing_capability_fields", true);
  if (loginRow.seat_key_revoked_at) return guest("seat_key_revoked", true);
  if (!acc || typeof acc !== "object" || typeof acc.libraryTier !== "string") return guest("missing_capability_fields", true);
  if (acc.revoked || acc.guestLocked) return guest("locked", true);
  if (owner) {
    // MK#0 owner: the owner key on a standard session, with the owner role confirmed by libraryAccess. Nothing else makes an owner.
    if (acc.libraryTier !== "members" || acc.owner !== true) return guest("owner_check_failed", true);
    return { signedIn: true, member: true, owner: true, view: "owner", reason: "owner", billing: null };
  }
  if (Number(loginRow.blocked) === 1 || loginRow.blocked === true || acc.blocked) return guest("blocked", true);
  if (typeof loginRow.seat_key_hash !== "string" || !loginRow.seat_key_hash) return guest("missing_seat_key", true);
  if (acc.libraryTier === "members" && acc.membershipPaid === true && Number(loginRow.paid) === 1) return memberView();
  const st = billingRow ? String(billingRow.status || "") : "";
  if (st === "past_due") {
    if (!Number.isFinite(pastDueSinceMs)) return guest("past_due_unknown_start", true);
    const ends = pastDueSinceMs + PAST_DUE_GRACE_DAYS * DAY_MS;
    if (nowMs <= ends) return memberView({ status: "past_due", grace_ends: new Date(ends).toISOString(), banner: "Your membership payment did not go through. Update your billing to keep the Members calendar." });
    return guest("past_due_grace_over", true);
  }
  return guest(st === "canceled" || st === "unpaid" ? "lapsed" : "not_paid", true);
}

async function stampPastDue(env, memberKey, periodEnd, nowIso) {
  const pe = String(periodEnd || "");
  await env.DB.prepare("INSERT INTO calendar_billing_grace (member_key, period_end, past_due_since) VALUES (?, ?, ?) ON CONFLICT(member_key, period_end) DO NOTHING").bind(memberKey, pe, nowIso).run();
  const r = await env.DB.prepare("SELECT past_due_since FROM calendar_billing_grace WHERE member_key = ? AND period_end = ?").bind(memberKey, pe).first();
  const t = Date.parse((r && r.past_due_since) || "");
  return Number.isFinite(t) ? t : null;
}

/* Access for one member key (no request). deps: { libraryAccess, isOwnerKey }. Any thrown error reads as Guest. */
export async function accessForKey(env, memberKey, deps, nowMs = Date.now()) {
  if (!memberKey) return guest("no_session");
  try {
    const owner = !!deps.isOwnerKey(memberKey);
    let loginRow;
    try { loginRow = await readLoginRow(env, memberKey); }
    catch (e) { return guest(seatColumnsMissing(e) ? "missing_capability_fields" : "check_unavailable", true); }
    const acc = await deps.libraryAccess(env, memberKey, owner);
    let billingRow = null, since = null;
    if (!owner && !(acc && acc.libraryTier === "members" && acc.membershipPaid === true && loginRow && Number(loginRow.paid) === 1)) {
      const g = await billingAcrossGroup(env, memberKey, { accessOnly: true });
      if (g.failed) return guest("check_unavailable", true);
      billingRow = g.row;
      if (billingRow && billingRow.status === "past_due" && loginRow && loginRow.seat_key_hash && !loginRow.seat_key_revoked_at) {
        since = await stampPastDue(env, memberKey, billingRow.current_period_end, new Date(nowMs).toISOString());
      }
    }
    return { ...decideAccess({ owner, loginRow, acc, billingRow, pastDueSinceMs: since, nowMs }), memberKey };
  } catch (_) {
    return guest("check_unavailable", true);
  }
}

/* Access for a request: standard session cookie only (deps.sessionMember). No header, query or token is ever read for access. */
export async function calendarAccess(env, req, deps, nowMs = Date.now()) {
  let m;
  try { m = await deps.sessionMember(env, req); } catch (_) { return guest("check_unavailable"); }
  if (!m || !m.discord_id) return guest("no_session");
  const a = await accessForKey(env, m.discord_id, deps, nowMs);
  const out = { ...a, memberKey: a.member ? m.discord_id : null, name: String(m.display_name || (a.owner ? "Wizard King" : "Member")) };
  if (out.member) { try { out.questGrants = out.owner ? new Set() : await questGrantsFor(env, m.discord_id); } catch (_) { out.questGrants = new Set(); } }
  return out;
}

/* Calendar API response headers (Knight): no-store, strict CORS to the site only, nosniff, CSP default-src 'none'. */
export function calendarHeaders(res) {
  res.headers.set("Cache-Control", "no-store");
  res.headers.set("Access-Control-Allow-Origin", CALENDAR_ORIGIN);
  res.headers.set("Access-Control-Allow-Credentials", "true");
  res.headers.set("Vary", "Origin");
  res.headers.set("X-Content-Type-Options", "nosniff");
  res.headers.set("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
  return res;
}

/* ---------- opaque handles ---------- */
export async function ensureHandle(env, memberId, nowIso) {
  const r = await env.DB.prepare("SELECT handle FROM calendar_member_handles WHERE member_id = ?").bind(memberId).first();
  if (r && r.handle) return r.handle;
  const h = "m_" + randomHex(8);
  await env.DB.prepare("INSERT INTO calendar_member_handles (member_id, handle, created_at) VALUES (?, ?, ?) ON CONFLICT(member_id) DO NOTHING").bind(memberId, h, nowIso).run();
  const again = await env.DB.prepare("SELECT handle FROM calendar_member_handles WHERE member_id = ?").bind(memberId).first();
  return (again && again.handle) || h;
}
async function memberByHandle(env, handle) {
  if (typeof handle !== "string" || !HANDLE_RE.test(handle)) return null;
  const r = await env.DB.prepare("SELECT member_id FROM calendar_member_handles WHERE handle = ?").bind(handle).first();
  return (r && r.member_id) || null;
}
async function handleOf(env, memberId) {
  const r = await env.DB.prepare("SELECT handle FROM calendar_member_handles WHERE member_id = ?").bind(memberId).first();
  return (r && r.handle) || null;
}
async function displayNameOf(env, memberId) {
  try { const r = await env.DB.prepare("SELECT display_name FROM members WHERE discord_id = ?").bind(memberId).first(); return safeName(r && r.display_name); }
  catch (_) { return "Member"; }
}

/* ---------- serializers (allowlists only; never spread a row) ---------- */
const itemOut = (r) => ({ id: r.id, date: r.item_date, time: r.item_time || null, title: r.title, body: r.body || null, archived: Number(r.archived) ? 1 : 0 });
export function spendOut(rows) {
  let total = 0;
  return rows.map((r) => {
    const cents = Math.max(0, Math.floor(Number(r.amount_cents) || 0));
    const status = SPEND_STATUSES.includes(r.status) ? r.status : "wanted";
    if (status === "bought") total += cents;
    return { id: String(r.id), item: String(r.item), date: String(r.entry_date), status, amount: cents / 100, running_total: total / 100 };
  });
}
export const roadmapOut = (r) => ({ id: r.id, item: r.item, lane: r.lane || null, owner_seat: r.owner_seat || null, date: r.item_date, time: r.item_time || null,
  needs_jacob: Number(r.needs_jacob) ? 1 : 0, status: r.status || "planned", map_link: r.map_link || null });

/* Card numbers, emails, long digit runs (account / receipt numbers) never enter a spend row. */
export const PERSONAL_RE = /@|\b\d(?:[ -]?\d){7,}\b/;

export function validateSpend(b) {
  if (!b || typeof b !== "object") return { ok: false, error: "bad_input" };
  const item = cleanText(b.item, 140);
  if (!item) return { ok: false, error: "bad_item" };
  if (PERSONAL_RE.test(item)) return { ok: false, error: "personal_data_refused" };
  if (!validDate(b.date)) return { ok: false, error: "bad_date" };
  if (!SPEND_STATUSES.includes(b.status)) return { ok: false, error: "bad_status" };
  const amt = b.amount === undefined || b.amount === null || b.amount === "" ? 0 : Number(b.amount);
  if (!Number.isFinite(amt) || amt < 0 || amt > 10000000) return { ok: false, error: "bad_amount" };
  return { ok: true, fields: { item, entry_date: b.date, status: b.status, amount_cents: Math.round(amt * 100) } };
}
export function validateRoadmap(b, { partial = false } = {}) {
  if (!b || typeof b !== "object") return { ok: false, error: "bad_input" };
  const f = {};
  if (!partial || has(b, "item")) { const t = cleanText(b.item, 200); if (!t) return { ok: false, error: "bad_item" }; f.item = t; }
  if (!partial || has(b, "date")) { if (!validDate(b.date)) return { ok: false, error: "date_required" }; f.item_date = b.date; }
  for (const [k, col, max] of [["lane", "lane", 60], ["owner_seat", "owner_seat", 60], ["time", "item_time", 32]]) {
    if (has(b, k)) f[col] = b[k] === null || b[k] === "" ? null : cleanText(b[k], max) || null; else if (!partial) f[col] = null;
  }
  if (has(b, "needs_jacob")) { if (![0, 1, true, false].includes(b.needs_jacob)) return { ok: false, error: "bad_needs_jacob" }; f.needs_jacob = b.needs_jacob === true || b.needs_jacob === 1 ? 1 : 0; }
  else if (!partial) f.needs_jacob = 0;
  if (has(b, "status")) { const s = cleanText(b.status, 32).toLowerCase(); if (!/^[a-z][a-z _-]{0,31}$/.test(s)) return { ok: false, error: "bad_status" }; f.status = s; }
  else if (!partial) f.status = "planned";
  if (has(b, "map_link")) { if (b.map_link === null || b.map_link === "") f.map_link = null; else { const u = safeHttpsUrl(b.map_link); if (!u) return { ok: false, error: "bad_map_link" }; f.map_link = u; } }
  else if (!partial) f.map_link = null;
  if (partial && has(b, "archived")) { if (![0, 1, true, false].includes(b.archived)) return { ok: false, error: "bad_archived" }; f.archived = b.archived === true || b.archived === 1 ? 1 : 0; }
  if (!partial) { if (has(b, "id")) { if (typeof b.id !== "string" || !ID_RE.test(b.id)) return { ok: false, error: "bad_id" }; f.id = b.id; } else f.id = "rm_" + randomHex(8); }
  if (partial && !Object.keys(f).length) return { ok: false, error: "nothing_to_change" };
  return { ok: true, fields: f };
}

/* ---------- lapsed members: freeze, hide, purge after 90 days (code only; not scheduled) ---------- */
export async function purgeLapsedMemberCalendars(env, deps, nowIso = new Date().toISOString()) {
  const nowMs = Date.parse(nowIso);
  const res = await env.DB.prepare("SELECT DISTINCT member_id FROM member_calendar_items").all();
  const out = { checked: 0, frozen: 0, restored: 0, purged: 0, skipped: 0 };
  for (const { member_id: id } of (res && res.results) || []) {
    out.checked++;
    const a = await accessForKey(env, id, deps, nowMs);
    if (["check_unavailable", "missing_capability_fields", "missing_login_row", "owner_check_failed"].includes(a.reason)) { out.skipped++; continue; }   // never freeze or purge on a failed or incomplete check
    if (a.member) {
      await env.DB.prepare("DELETE FROM calendar_member_lapses WHERE member_id = ?").bind(id).run();
      const u = await env.DB.prepare("UPDATE member_calendar_items SET frozen_at = NULL WHERE member_id = ? AND frozen_at IS NOT NULL").bind(id).run();
      if (u && u.meta && u.meta.changes) out.restored++;
      continue;
    }
    const purgeAfter = new Date(nowMs + LAPSED_RETENTION_DAYS * DAY_MS).toISOString();
    await env.DB.prepare("INSERT INTO calendar_member_lapses (member_id, lapsed_at, purge_after) VALUES (?, ?, ?) ON CONFLICT(member_id) DO NOTHING").bind(id, nowIso, purgeAfter).run();
    const lap = await env.DB.prepare("SELECT lapsed_at, purge_after FROM calendar_member_lapses WHERE member_id = ?").bind(id).first();
    if (lap && Date.parse(lap.purge_after) <= nowMs) {
      await env.DB.prepare("DELETE FROM member_calendar_items WHERE member_id = ?").bind(id).run();
      await env.DB.prepare("DELETE FROM calendar_shares WHERE sharer_id = ? OR viewer_id = ?").bind(id, id).run();
      await env.DB.prepare("DELETE FROM calendar_member_lapses WHERE member_id = ?").bind(id).run();
      out.purged++;
    } else {
      await env.DB.prepare("UPDATE member_calendar_items SET frozen_at = ? WHERE member_id = ? AND frozen_at IS NULL").bind(nowIso, id).run();
      out.frozen++;
    }
  }
  return out;
}

/* ---------- routes ---------- */
const ME = "/api/calendar/me", ME_ITEMS = /^\/api\/calendar\/me\/items(?:\/([a-z0-9][a-z0-9_-]{2,79}))?$/;
const SHARES = /^\/api\/calendar\/shares(?:\/(m_[a-f0-9]{16}))?$/, SHARED = /^\/api\/calendar\/shared\/(m_[a-f0-9]{16})$/;
const SPEND = "/api/calendar/spend", ROADMAP = /^\/api\/calendar\/roadmap(?:\/([a-z0-9][a-z0-9_-]{2,79}))?$/;
const QUEST = /^\/api\/calendar\/quests\/([a-z0-9][a-z0-9_-]{2,79})\/(members|updates|public-unlock)$/;
export function isMemberCalendarRoute(p) { return p === ME || p === SPEND || ME_ITEMS.test(p) || SHARES.test(p) || SHARED.test(p) || ROADMAP.test(p) || QUEST.test(p); }

/* deps: { json, sessionMember, libraryAccess, isOwnerKey, limited?, audit?, now? } */
export async function memberCalendarRoute(env, req, url, deps) {
  const p = url.pathname;
  if (!isMemberCalendarRoute(p)) return null;
  const j = (body, status = 200) => calendarHeaders(deps.json(env, body, status));
  const nowIso = deps.now ? deps.now() : new Date().toISOString();
  const write = req.method !== "GET" && req.method !== "HEAD";
  if (deps.limited && await deps.limited(env, req, "/api/calendar/member")) return j({ ok: false, error: "rate_limited" }, 429);
  let body = {};
  if (write) {
    if (req.headers.get("Origin") !== CALENDAR_ORIGIN) return j({ ok: false, error: "bad_origin" }, 403);
  }
  const who = await calendarAccess(env, req, deps, Date.parse(nowIso));
  const forbidden = (error) => j({ ok: false, error, access: "guest" }, 403);
  if (!who.member) return forbidden("members_only");
  if (write && req.method !== "DELETE") {
    const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
    if (ct !== "application/json") return j({ ok: false, error: "bad_content_type" }, 415);
    const raw = await req.text();
    if (raw.length > 8192) return j({ ok: false, error: "too_large" }, 413);
    try { body = JSON.parse(raw); } catch (_) { return j({ ok: false, error: "bad_json" }, 400); }
    if (!body || typeof body !== "object" || Array.isArray(body)) return j({ ok: false, error: "bad_json" }, 400);
  }
  const key = who.memberKey;
  const audit = async (action, detail) => { try { if (deps.audit) await deps.audit(env, key, action, detail); } catch (_) {} };

  // Personal Agentic Calendar: your own rows, your handle, who you share with and who shares with you.
  if (p === ME && req.method === "GET") {
    const handle = await ensureHandle(env, key, nowIso);
    const it = await env.DB.prepare("SELECT id, item_date, item_time, title, body, archived FROM member_calendar_items WHERE member_id = ? AND archived = 0 ORDER BY item_date ASC, created_at ASC LIMIT 500").bind(key).all();
    const so = await env.DB.prepare("SELECT viewer_id FROM calendar_shares WHERE sharer_id = ? AND revoked_at IS NULL").bind(key).all();
    const si = await env.DB.prepare("SELECT sharer_id FROM calendar_shares WHERE viewer_id = ? AND revoked_at IS NULL").bind(key).all();
    const sharesOut = [], sharesIn = [];
    for (const r of (so && so.results) || []) sharesOut.push({ handle: await handleOf(env, r.viewer_id), display_name: await displayNameOf(env, r.viewer_id) });
    for (const r of (si && si.results) || []) {
      const a = await accessForKey(env, r.sharer_id, deps, Date.parse(nowIso));
      if (a.member) sharesIn.push({ handle: await handleOf(env, r.sharer_id), display_name: await displayNameOf(env, r.sharer_id) });
    }
    return j({ ok: true, access: who.view, handle, items: ((it && it.results) || []).map(itemOut), shares_out: sharesOut, shares_in: sharesIn, billing: who.billing || null });
  }
  const mi = ME_ITEMS.exec(p);
  if (mi && req.method === "POST" && !mi[1]) {
    if (!validDate(body.date)) return j({ ok: false, error: "bad_date" }, 400);
    const title = cleanText(body.title, 140); if (!title) return j({ ok: false, error: "bad_title" }, 400);
    const since = new Date(Date.parse(nowIso) - DAY_MS).toISOString();
    const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_calendar_items WHERE member_id = ? AND created_at >= ?").bind(key, since).first();
    if (c && Number(c.n) >= ITEMS_PER_DAY) return j({ ok: false, error: "items_rate_limited" }, 429);
    const id = "mci_" + randomHex(10);
    await env.DB.prepare("INSERT INTO member_calendar_items (id, member_id, item_date, item_time, title, body, archived, frozen_at, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)")
      .bind(id, key, body.date, cleanText(body.time, 32) || null, title, cleanText(body.body, 2000, { multiline: true }) || null, nowIso, nowIso).run();
    return j({ ok: true, item: itemOut({ id, item_date: body.date, item_time: cleanText(body.time, 32) || null, title, body: cleanText(body.body, 2000, { multiline: true }) || null, archived: 0 }) }, 201);
  }
  if (mi && req.method === "PATCH" && mi[1]) {
    const row = await env.DB.prepare("SELECT id, member_id, item_date, item_time, title, body, archived, frozen_at FROM member_calendar_items WHERE id = ?").bind(mi[1]).first();
    if (!row || row.member_id !== key) return j({ ok: false, error: "no_such_item" }, 404);
    if (row.frozen_at) return j({ ok: false, error: "frozen" }, 409);
    const f = {};
    if (has(body, "date")) { if (!validDate(body.date)) return j({ ok: false, error: "bad_date" }, 400); f.item_date = body.date; }
    if (has(body, "time")) f.item_time = cleanText(body.time, 32) || null;
    if (has(body, "title")) { const t = cleanText(body.title, 140); if (!t) return j({ ok: false, error: "bad_title" }, 400); f.title = t; }
    if (has(body, "body")) f.body = cleanText(body.body, 2000, { multiline: true }) || null;
    if (has(body, "archived")) f.archived = body.archived === true || body.archived === 1 ? 1 : 0;
    const ks = Object.keys(f); if (!ks.length) return j({ ok: false, error: "nothing_to_change" }, 400);
    await env.DB.prepare("UPDATE member_calendar_items SET " + ks.map((k) => k + " = ?").join(", ") + ", updated_at = ? WHERE id = ? AND member_id = ?").bind(...ks.map((k) => f[k]), nowIso, mi[1], key).run();
    return j({ ok: true, item: itemOut({ ...row, ...f }) });
  }

  // Member-to-member sharing (opt-in by the sharer, revocable, both sides re-checked as paid Members or owner).
  const sh = SHARES.exec(p);
  if (sh && req.method === "POST" && !sh[1]) {
    const target = await memberByHandle(env, body.viewer_handle);
    if (!target || target === key) return j({ ok: false, error: "no_such_member" }, 404);
    const ta = await accessForKey(env, target, deps, Date.parse(nowIso));
    if (!ta.member) return j({ ok: false, error: "no_such_member" }, 404);
    await ensureHandle(env, key, nowIso);
    await env.DB.prepare("INSERT INTO calendar_shares (sharer_id, viewer_id, created_at, revoked_at) VALUES (?, ?, ?, NULL) ON CONFLICT(sharer_id, viewer_id) DO UPDATE SET revoked_at = NULL, created_at = excluded.created_at").bind(key, target, nowIso).run();
    await audit("calendar_share_on", { viewer: body.viewer_handle });
    return j({ ok: true, shared_with: body.viewer_handle }, 201);
  }
  if (sh && req.method === "DELETE" && sh[1]) {
    const target = await memberByHandle(env, sh[1]);
    if (target) await env.DB.prepare("UPDATE calendar_shares SET revoked_at = ? WHERE sharer_id = ? AND viewer_id = ? AND revoked_at IS NULL").bind(nowIso, key, target).run();
    await audit("calendar_share_off", { viewer: sh[1] });
    return j({ ok: true, revoked: sh[1] });
  }
  const sd = SHARED.exec(p);
  if (sd && req.method === "GET") {
    const sharer = await memberByHandle(env, sd[1]);
    const none = () => j({ ok: false, error: "not_shared" }, 404);
    if (!sharer || sharer === key) return none();
    const s = await env.DB.prepare("SELECT revoked_at FROM calendar_shares WHERE sharer_id = ? AND viewer_id = ?").bind(sharer, key).first();
    if (!s || s.revoked_at) return none();
    const sa = await accessForKey(env, sharer, deps, Date.parse(nowIso));
    if (!sa.member) return none();   // a lapsed sharer's rows are hidden from everyone
    const it = await env.DB.prepare("SELECT id, item_date, item_time, title, body, archived FROM member_calendar_items WHERE member_id = ? AND archived = 0 AND frozen_at IS NULL ORDER BY item_date ASC, created_at ASC LIMIT 500").bind(sharer).all();
    return j({ ok: true, handle: sd[1], display_name: await displayNameOf(env, sharer), items: ((it && it.results) || []).map(itemOut) });
  }

  // Kingdom purchases and wanted items: Members read, only the owner writes. Strict allowlist out.
  if (p === SPEND && req.method === "GET") {
    const r = await env.DB.prepare("SELECT id, item, entry_date, status, amount_cents FROM calendar_spend_rows WHERE archived = 0 ORDER BY entry_date ASC, created_at ASC LIMIT 1000").all();
    const rows = spendOut((r && r.results) || []);
    return j({ ok: true, rows, total: rows.length ? rows[rows.length - 1].running_total : 0 });
  }
  if (p === SPEND && req.method === "POST") {
    if (!who.owner) return forbidden("owner_only");
    const v = validateSpend(body); if (!v.ok) return j({ ok: false, error: v.error }, 400);
    const id = "spend_" + randomHex(8), f = v.fields;
    await env.DB.prepare("INSERT INTO calendar_spend_rows (id, item, entry_date, status, amount_cents, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 0, ?, ?)").bind(id, f.item, f.entry_date, f.status, f.amount_cents, nowIso, nowIso).run();
    await audit("calendar_spend_create", { id });
    return j({ ok: true, row: spendOut([{ id, ...f }])[0] }, 201);
  }

  // Owner-only roadmap overlay.
  const rm = ROADMAP.exec(p);
  if (rm) {
    if (!who.owner) return forbidden("owner_only");
    if (req.method === "GET" && !rm[1]) {
      const month = url.searchParams.get("month");
      if (month !== null && !validMonth(month)) return j({ ok: false, error: "bad_month" }, 400);
      const r = month
        ? await env.DB.prepare("SELECT * FROM calendar_roadmap_items WHERE archived = 0 AND item_date >= ? AND item_date <= ? ORDER BY item_date ASC, item_time ASC").bind(month + "-01", month + "-31").all()
        : await env.DB.prepare("SELECT * FROM calendar_roadmap_items WHERE archived = 0 ORDER BY item_date ASC, item_time ASC LIMIT 1000").all();
      return j({ ok: true, items: ((r && r.results) || []).map(roadmapOut) });
    }
    if (req.method === "POST" && !rm[1]) {
      const v = validateRoadmap(body); if (!v.ok) return j({ ok: false, error: v.error }, 400);
      const f = v.fields;
      const ex = await env.DB.prepare("SELECT id FROM calendar_roadmap_items WHERE id = ?").bind(f.id).first();
      if (ex) return j({ ok: false, error: "item_exists" }, 409);
      await env.DB.prepare("INSERT INTO calendar_roadmap_items (id, item, lane, owner_seat, item_date, item_time, needs_jacob, status, map_link, archived, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)")
        .bind(f.id, f.item, f.lane, f.owner_seat, f.item_date, f.item_time, f.needs_jacob, f.status, f.map_link, nowIso, nowIso).run();
      return j({ ok: true, item: roadmapOut(f) }, 201);
    }
    if (req.method === "PATCH" && rm[1]) {
      const row = await env.DB.prepare("SELECT * FROM calendar_roadmap_items WHERE id = ?").bind(rm[1]).first();
      if (!row) return j({ ok: false, error: "no_such_item" }, 404);
      const v = validateRoadmap(body, { partial: true }); if (!v.ok) return j({ ok: false, error: v.error }, 400);
      const ks = Object.keys(v.fields);
      await env.DB.prepare("UPDATE calendar_roadmap_items SET " + ks.map((k) => k + " = ?").join(", ") + ", updated_at = ? WHERE id = ?").bind(...ks.map((k) => v.fields[k]), nowIso, rm[1]).run();
      return j({ ok: true, item: roadmapOut({ ...row, ...v.fields }) });
    }
    return j({ ok: false, error: "method_not_allowed" }, 405);
  }

  // Quests: owner grants (Jacob's yes/no), dated updates, and the manual public unlock after a Knight-verified leak.
  const q = QUEST.exec(p);
  if (q && req.method === "POST") {
    const row = await getPostRow(env, q[1]);
    const nope = () => j({ ok: false, error: "no_such_quest" }, 404);
    if (!row || row.kind !== "quest" || Number(row.archived)) return nope();
    if (q[2] === "members") {
      if (!who.owner) return forbidden("owner_only");
      const target = await memberByHandle(env, body.member_handle);
      if (!target) return j({ ok: false, error: "no_such_member" }, 404);
      if (body.grant === true) {
        const ta = await accessForKey(env, target, deps, Date.parse(nowIso));
        if (!ta.member) return j({ ok: false, error: "paid_members_only" }, 409);
        await env.DB.prepare("INSERT INTO calendar_quest_members (post_id, member_id, granted_by, granted_at, revoked_at) VALUES (?, ?, ?, ?, NULL) ON CONFLICT(post_id, member_id) DO UPDATE SET revoked_at = NULL, granted_at = excluded.granted_at, granted_by = excluded.granted_by")
          .bind(row.id, target, key, nowIso).run();
      } else if (body.grant === false) {
        await env.DB.prepare("UPDATE calendar_quest_members SET revoked_at = ? WHERE post_id = ? AND member_id = ? AND revoked_at IS NULL").bind(nowIso, row.id, target).run();
      } else return j({ ok: false, error: "bad_grant" }, 400);
      await audit("calendar_quest_grant", { quest: row.id, member: body.member_handle, grant: body.grant });
      return j({ ok: true, quest: row.id, member_handle: body.member_handle, granted: body.grant });
    }
    if (q[2] === "updates") {
      const granted = who.owner || (who.questGrants && who.questGrants.has(row.id));
      if (!granted) return nope();
      const audience = body.audience === undefined ? "quest" : body.audience;
      if (audience !== "quest" && audience !== "public") return j({ ok: false, error: "bad_audience" }, 400);
      if (audience === "public" && !who.owner) return forbidden("owner_only");
      if (!validDate(body.date)) return j({ ok: false, error: "bad_date" }, 400);
      const text = cleanText(body.body, 1000, { multiline: true }); if (!text) return j({ ok: false, error: "bad_body" }, 400);
      if (!who.owner) {
        const since = new Date(Date.parse(nowIso) - 3600e3).toISOString();
        const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM calendar_quest_updates WHERE member_id = ? AND created_at >= ?").bind(key, since).first();
        if (c && Number(c.n) >= QUEST_UPDATES_PER_HOUR) return j({ ok: false, error: "update_rate_limited" }, 429);
      }
      const id = "qu_" + randomHex(8), author = who.owner ? "Wizard King" : safeName(who.name);
      await env.DB.prepare("INSERT INTO calendar_quest_updates (id, post_id, member_id, author_name, update_date, body, audience, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)").bind(id, row.id, key, author, body.date, text, audience, nowIso).run();
      return j({ ok: true, update: { id, date: body.date, body: text, audience, author_name: author, created_at: nowIso } }, 201);
    }
    if (q[2] === "public-unlock") {
      if (!who.owner) return forbidden("owner_only");
      if (body.knight_verified !== true) return j({ ok: false, error: "knight_verification_required" }, 400);
      const note = cleanText(body.note, 300) || null;
      await env.DB.prepare("UPDATE calendar_posts SET quest_public_unlocked = 1, quest_unlocked_at = ?, quest_unlock_note = ? WHERE id = ?").bind(nowIso, note, row.id).run();
      await audit("calendar_quest_public_unlock", { quest: row.id });
      return j({ ok: true, quest: row.id, public_unlocked: 1 });
    }
  }
  return j({ ok: false, error: "method_not_allowed" }, 405);
}
