// Kingdom community catalogue + universe item finder (Saint Chevalier 2026-12-13 4:23 PM CT). Migration 0017_catalog.sql. No imports beyond universe-search.js.
// Every step is optional for the person: search only, buy direct at the seller, add the item to the Kingdom catalogue, tap "I own this",
// write a short XP intel note, or stop anywhere. Sage never pitches.
// - POST /api/universe/find   { query, web? }  approved community items first, then the open web (product results with the seller's own link).
// - POST /api/catalog/submit  { name, url, why?, query? }  -> pending, for owner/mod review only. Quiet confirmation, same answer for a duplicate.
// - POST /api/catalog/own     { id, visit }  +1 contact (one per visit per item; a Member counts once per item; per-IP cap per item per day).
// - POST /api/catalog/note    { id, visit, note }  -> pending note (mod-reviewed before it shows) and +1 contact (same dedupe as own).
// - GET  /api/catalog/queue  (owner)   POST /api/catalog/review { kind: "item"|"note", id, action: "approve"|"reject", note? } (owner)
// Community items never get a Kingdom buy link: they link out to the seller. Buying, delivery, shipping and returns are between the person
// and the seller's site; the Kingdom is not part of that order. Guests keep nothing: no cookie or storage is written for them; a Guest's
// count tap and note are recorded anonymously (salted hashes only, never the IP or the visit id itself).
import { clean, safeResultUrl, unsafeReason, PROVIDERS } from "./universe-search.js";

export const CATALOG_VERSION = "catalog-v1-2026-12-13";
export const FIND_GUEST_PER_HOUR = 12, FIND_MEMBER_PER_HOUR = 60;
export const SUBMIT_PER_DAY = 10, NOTES_PER_DAY = 10, CONTACTS_PER_IP_ITEM_DAY = 2;
export const WEB_SHOWN = 3, CATALOG_SHOWN = 3;
export const DELIVERY_NOTE = "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order.";

const STATUSES = ["pending", "approved", "rejected"];
// hosts a community item may never point at: the Kingdom's own pages and checkout stay the six Kingdom offers only
const DENY_HOST = /(^|\.)(cloverkingdom\.net|stripe\.com|workers\.dev|pages\.dev)$/i;
const SKIP_WEB_HOST = /(^|\.)(wikipedia\.org|wikimedia\.org|duckduckgo\.com)$/i;
const STOP = new Set("a an the and or for of to in on with my me some good great best decent solid cheap affordable quality new set sets".split(" "));

async function h(kind, v) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ckw-catalog/v1/" + kind + "\n" + String(v || "unknown")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
const rid = () => { const b = new Uint8Array(12); crypto.getRandomValues(b); return [...b].map((x) => x.toString(16).padStart(2, "0")).join(""); };
const day = (at) => String(at).slice(0, 10);
export const stem = (w) => w.replace(/(?:es|s)$/i, (m, i, s) => (s.length > 4 ? "" : m));
export function tokens(s) {
  return [...new Set(String(s || "").toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w)).map(stem))];
}
// how well an approved item matches a query: share of the query's words found in the item's name/why/search words
export function matchScore(query, item) {
  const q = tokens(query); if (!q.length) return 0;
  const hay = new Set(tokens([item.name, item.why, item.query].join(" ")));
  const hit = q.filter((w) => hay.has(w)).length;
  return hit / q.length;
}
export function urlKey(u) {
  try { const x = new URL(u); return (x.hostname.toLowerCase().replace(/^www\./, "") + x.pathname.replace(/\/+$/, "")).slice(0, 300); } catch (_) { return String(u).slice(0, 300); }
}
// "$249.99" seen in the seller's own title or snippet; null when none (never guessed)
export function priceSeen(text) {
  const m = /(?:US)?\$\s?(\d{1,5}(?:,\d{3})?(?:\.\d{2})?)\b/.exec(String(text || ""));
  return m ? "$" + m[1] : null;
}
export function cleanUrlForCatalog(raw) {
  const su = safeResultUrl(raw);
  if (!su) return null;
  if (!/^https:\/\//i.test(su.url)) return null;
  if (DENY_HOST.test(new URL(su.url).hostname)) return null;
  return su;
}
export function validateSubmission(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_body", status: 400 };
  const name = clean(b.name, 200);
  if (name.length < 2 || name.length > 120) return { error: "name_required", status: 400 };
  if (unsafeReason(name)) return { error: "not_allowed", status: 400 };
  const su = cleanUrlForCatalog(b.url);
  if (!su) return { error: "bad_url", status: 400 };
  const why = clean(b.why, 400).slice(0, 280);
  if (why && /https?:\/\/|www\./i.test(why)) return { error: "not_allowed", status: 400 };
  const query = clean(b.query, 200).slice(0, 120);
  return { ok: true, name, url: su.url, domain: su.domain, why, query };
}
export function validateNote(body) {
  const note = clean(body && body.note, 1200);
  if (note.length < 3) return { error: "note_required", status: 400 };
  if (note.length > 500) return { error: "note_too_long", status: 400 };
  if (/https?:\/\/|www\./i.test(note)) return { error: "not_allowed", status: 400 };
  if (unsafeReason(note)) return { error: "not_allowed", status: 400 };
  return { ok: true, note };
}
const idOk = (v) => typeof v === "string" && /^[a-f0-9]{24}$/.test(v);
const visitOk = (v) => typeof v === "string" && /^[A-Za-z0-9-]{16,64}$/.test(v);

// ---- reads -------------------------------------------------------------------------------------------------------------------
async function countFor(env, id) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM catalog_contacts WHERE item_id = ?").bind(id).first();
  return Number((r && r.n) || 0);
}
async function notesFor(env, id, limit) {
  const r = await env.DB.prepare("SELECT body, created_at FROM catalog_notes WHERE item_id = ? AND status = 'approved' ORDER BY reviewed_at DESC LIMIT ?").bind(id, limit || 3).all();
  return (r.results || []).map((n) => ({ note: n.body, at: n.created_at }));
}
export function publicItem(row, count, notes) {
  return { id: row.id, name: row.name, url: row.url, domain: row.domain, why: row.why || "", community: true, count, notes: notes || [], buy: "Buy direct at " + row.domain };
}
export async function catalogMatches(env, query, limit) {
  const r = await env.DB.prepare("SELECT id, name, url, domain, why, query FROM catalog_submissions WHERE status = 'approved' ORDER BY reviewed_at DESC LIMIT 500").all();
  const scored = (r.results || []).map((row) => ({ row, s: matchScore(query, row) })).filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, limit || CATALOG_SHOWN);
  const out = [];
  for (const x of scored) out.push(publicItem(x.row, await countFor(env, x.row.id), await notesFor(env, x.row.id, 3)));
  return out;
}

// ---- rate buckets (shared universe_search_rate table: one budget for searches and finds) --------------------------------------
async function takeFind(env, { isGuest, memberKey, ip, at }) {
  const limit = isGuest ? FIND_GUEST_PER_HOUR : FIND_MEMBER_PER_HOUR;
  const bucket = isGuest ? await h("find-ip", ip) : await h("find-member", memberKey || ip);
  const since = new Date(Date.parse(at) - 3600e3).toISOString();
  await env.DB.prepare("DELETE FROM universe_search_rate WHERE searched_at < ?").bind(new Date(Date.parse(at) - 7200e3).toISOString()).run();
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM universe_search_rate WHERE bucket = ? AND searched_at >= ?").bind(bucket, since).first();
  if (Number((row && row.n) || 0) >= limit) return false;
  await env.DB.prepare("INSERT INTO universe_search_rate (bucket, searched_at) VALUES (?, ?)").bind(bucket, at).run();
  return true;
}

// web product search: Brave (when BRAVE_SEARCH_API_KEY is set) then DuckDuckGo HTML. Never Wikipedia for an item hunt.
// UNIVERSE_FIND_WEB = "off" switches the web half off entirely (the catalogue still answers).
export function webFindState(env) {
  if (String((env && env.UNIVERSE_FIND_WEB) || "on").toLowerCase() === "off") return "off";
  return env && env.BRAVE_SEARCH_API_KEY ? "brave" : "keyless";
}
export async function webFind(env, query, fetchFn) {
  if (webFindState(env) === "off") return { ok: false, reason: "web_off", results: [] };
  const f = fetchFn || globalThis.fetch;
  const tried = [];
  for (const p of PROVIDERS.filter((p) => p.name === "brave" || p.name === "duckduckgo")) {
    if (!p.enabled(env)) continue;
    try {
      const raw = await p.run(query + " buy", env, f);
      const out = [], seen = new Set();
      for (const r of Array.isArray(raw) ? raw : []) {
        const su = safeResultUrl(r && r.url); if (!su || !/^https:/i.test(su.url)) continue;
        const host = new URL(su.url).hostname;
        if (SKIP_WEB_HOST.test(host) || DENY_HOST.test(host) || seen.has(su.domain)) continue;
        const title = clean(r.title, 140) || su.domain, snippet = clean(r.snippet, 240);
        if (unsafeReason(title) === "query_not_allowed" && /porn|xxx|nsfw/i.test(title)) continue;
        seen.add(su.domain);
        out.push({ name: title, url: su.url, domain: su.domain, why: snippet, price: priceSeen(title + " " + snippet), buy: "Buy direct at " + su.domain });
        if (out.length >= WEB_SHOWN) break;
      }
      if (out.length) return { ok: true, provider: p.name, results: out };
      tried.push(p.name + ":empty");
    } catch (e) { tried.push(p.name + ":" + String((e && e.message) || e).slice(0, 30)); }
  }
  return { ok: false, reason: webFindState(env) === "brave" ? "no_results" : "web_search_key_missing", tried, results: [] };
}

export async function universeFind(env, { tier, memberKey, ip, body, now, fetchFn }) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const query = clean(b.query, 400);
  if (query.length < 2) return { error: "query_required", status: 400 };
  if (query.length > 120) return { error: "query_too_long", status: 400 };
  if (unsafeReason(query)) return { error: "query_not_allowed", status: 400 };
  const at = now || new Date().toISOString();
  const isGuest = tier !== "member" && tier !== "wizard_king";
  try { if (!(await takeFind(env, { isGuest, memberKey, ip, at }))) return { error: "rate_limited", status: 429, retryAfter: 3600 }; }
  catch (_) { return { error: "catalog_unavailable", status: 503 }; }
  let catalog = [];
  try { catalog = await catalogMatches(env, query, CATALOG_SHOWN); } catch (_) { catalog = []; }
  let web = { ok: false, reason: "catalog_first", results: [] };
  if (!catalog.length || b.web === true) web = await webFind(env, query, fetchFn);
  return { ok: true, query, catalog, web: { ok: web.ok, reason: web.ok ? null : web.reason, provider: web.provider || null, results: web.results }, note: DELIVERY_NOTE, searched_at: at };
}

// ---- writes ------------------------------------------------------------------------------------------------------------------
export async function submitCatalog(env, { tier, memberKey, ip, body, now }) {
  const v = validateSubmission(body);
  if (v.error) return v;
  const at = now || new Date().toISOString();
  const who = memberKey ? await h("member", memberKey) : await h("ip", ip);
  const key = urlKey(v.url);
  const dup = await env.DB.prepare("SELECT id, status FROM catalog_submissions WHERE url_key = ? AND status IN ('pending','approved') LIMIT 1").bind(key).first();
  if (dup) return { ok: true, id: dup.id, already: dup.status };
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM catalog_submissions WHERE submitter_hash = ? AND created_at >= ?").bind(who, day(at)).first();
  if (Number((n && n.n) || 0) >= SUBMIT_PER_DAY) return { error: "rate_limited", status: 429, retryAfter: 86400 };
  const id = rid();
  await env.DB.prepare("INSERT INTO catalog_submissions (id, name, url, url_key, domain, why, query, status, submitter_tier, submitter_hash, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)")
    .bind(id, v.name, v.url, key, v.domain, v.why || null, v.query || null, tier === "member" || tier === "wizard_king" ? tier : "guest", who, at).run();
  return { ok: true, id, already: null };
}

async function approvedItem(env, id) {
  if (!idOk(id)) return null;
  return env.DB.prepare("SELECT id FROM catalog_submissions WHERE id = ? AND status = 'approved'").bind(id).first();
}
// one contact per visit per item (Members: once per item), and at most CONTACTS_PER_IP_ITEM_DAY a day from one IP for one item
async function addContact(env, { id, kind, memberKey, ip, visit, at }) {
  const visitHash = memberKey ? await h("member-contact", memberKey + "\n" + id) : await h("visit", visit + "\n" + id);
  const ipHash = await h("contact-ip", ip + "\n" + id + "\n" + day(at));
  const seen = await env.DB.prepare("SELECT 1 AS x FROM catalog_contacts WHERE item_id = ? AND visit_hash = ?").bind(id, visitHash).first();
  if (seen) return { counted: false, why: "already" };
  if (!memberKey) {
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM catalog_contacts WHERE ip_day_hash = ?").bind(ipHash).first();
    if (Number((n && n.n) || 0) >= CONTACTS_PER_IP_ITEM_DAY) return { counted: false, why: "already" };
  }
  await env.DB.prepare("INSERT OR IGNORE INTO catalog_contacts (item_id, visit_hash, ip_day_hash, kind, created_at) VALUES (?, ?, ?, ?, ?)").bind(id, visitHash, ipHash, kind, at).run();
  return { counted: true };
}
export async function ownCatalog(env, { memberKey, ip, body, now }) {
  const b = body || {};
  if (!memberKey && !visitOk(b.visit)) return { error: "bad_visit", status: 400 };
  if (!(await approvedItem(env, b.id))) return { error: "not_found", status: 404 };
  const at = now || new Date().toISOString();
  const c = await addContact(env, { id: b.id, kind: "own", memberKey, ip, visit: b.visit, at });
  return { ok: true, counted: c.counted, count: await countFor(env, b.id) };
}
export async function noteCatalog(env, { tier, memberKey, ip, body, now }) {
  const b = body || {};
  if (!memberKey && !visitOk(b.visit)) return { error: "bad_visit", status: 400 };
  const v = validateNote(b); if (v.error) return v;
  if (!(await approvedItem(env, b.id))) return { error: "not_found", status: 404 };
  const at = now || new Date().toISOString();
  const who = memberKey ? await h("member", memberKey) : await h("ip", ip);
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM catalog_notes WHERE submitter_hash = ? AND created_at >= ?").bind(who, day(at)).first();
  if (Number((n && n.n) || 0) >= NOTES_PER_DAY) return { error: "rate_limited", status: 429, retryAfter: 86400 };
  const nid = rid();
  await env.DB.prepare("INSERT INTO catalog_notes (id, item_id, body, status, submitter_tier, submitter_hash, created_at) VALUES (?, ?, ?, 'pending', ?, ?, ?)")
    .bind(nid, b.id, v.note, tier === "member" || tier === "wizard_king" ? tier : "guest", who, at).run();
  const c = await addContact(env, { id: b.id, kind: "note", memberKey, ip, visit: b.visit, at });
  return { ok: true, id: nid, counted: c.counted, count: await countFor(env, b.id) };
}

// ---- owner / mod review ------------------------------------------------------------------------------------------------------
export async function catalogQueue(env, { status } = {}) {
  const st = STATUSES.includes(status) ? status : "pending";
  const items = await env.DB.prepare("SELECT id, name, url, domain, why, query, status, submitter_tier, created_at, reviewed_at, review_note FROM catalog_submissions WHERE status = ? ORDER BY created_at ASC LIMIT 100").bind(st).all();
  const notes = await env.DB.prepare("SELECT n.id, n.item_id, s.name AS item_name, n.body, n.status, n.submitter_tier, n.created_at FROM catalog_notes n LEFT JOIN catalog_submissions s ON s.id = n.item_id WHERE n.status = ? ORDER BY n.created_at ASC LIMIT 100").bind(st).all();
  return { items: items.results || [], notes: notes.results || [] };
}
export async function reviewCatalog(env, { reviewer, body, now }) {
  const b = body || {};
  if (!["item", "note"].includes(b.kind)) return { error: "bad_kind", status: 400 };
  if (!["approve", "reject"].includes(b.action)) return { error: "bad_action", status: 400 };
  if (!idOk(b.id)) return { error: "bad_id", status: 400 };
  const at = now || new Date().toISOString();
  const st = b.action === "approve" ? "approved" : "rejected";
  const table = b.kind === "item" ? "catalog_submissions" : "catalog_notes";
  const extra = b.kind === "item" ? ", review_note = ?" : "";
  const args = [st, at, String(reviewer || "owner").slice(0, 40)];
  if (b.kind === "item") args.push(clean(b.note, 200) || null);
  args.push(b.id);
  const r = await env.DB.prepare("UPDATE " + table + " SET status = ?, reviewed_at = ?, reviewed_by = ?" + extra + " WHERE id = ?").bind(...args).run();
  const changed = Number((r && r.meta && r.meta.changes) || 0);
  if (!changed) return { error: "not_found", status: 404 };
  return { ok: true, id: b.id, status: st };
}
