// Kingdom community catalogue + universe item finder (Jacob 2026-12-13 4:23 PM CT). Migration 0017_catalog.sql. No imports beyond universe-search.js.
// Every step is optional for the person: search only, buy direct at the seller, add the item to the Kingdom catalogue, tap "I own this",
// write a short XP intel note, or stop anywhere. Sage never pitches.
// - POST /api/universe/find   { query, web? }  approved community items first, then the open web (product results with the seller's own link).
// - POST /api/catalog/submit  { name, url, why?, query? }  -> pending, for owner/mod review only. Quiet confirmation, same answer for a duplicate.
// - POST /api/catalog/own     { id, visit }  +1 contact (one per visit per item; a Member counts once per item; per-IP cap per item per day).
// - POST /api/catalog/note    { id, visit, note }  -> pending note (mod-reviewed before it shows) and +1 contact (same dedupe as own).
// - GET  /api/catalog/queue  (owner)   POST /api/catalog/review { kind: "item"|"note", id, action: "approve"|"reject", note? } (owner)
// - GET  /api/catalog/items   approved community items (public). GET /api/catalog/kits  approved kits with their approved items (public).
// - GET  /api/catalog/kit?slug=  one approved kit (public). GET /api/catalog/kits/queue (owner) every kit, any status.
// - POST /api/catalog/kit  { id?, slug?, title, room_type, ability?, status? } (owner) create or update a kit.
// - POST /api/catalog/kit/delete { id } (owner)   POST /api/catalog/kit/item { action: "attach"|"detach", kit, item, quantity?, note?, sort_order? } (owner)
// Community items never get a Kingdom buy link: they link out to the seller. Buying, delivery, shipping and returns are between the person
// and the seller's site; the Kingdom is not part of that order. Guests keep nothing: no cookie or storage is written for them; a Guest's
// count tap and note are recorded anonymously (salted hashes only, never the IP or the visit id itself).
import { clean, safeResultUrl, unsafeReason, PROVIDERS } from "./universe-search.js";

export const CATALOG_VERSION = "catalog-v2-2026-12-19";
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

// ---- kits and room-conversion packs (migration 0022) -------------------------------------------------------------------------
const slugOk = (v) => typeof v === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v) && v.length >= 2 && v.length <= 60;
export function slugFromTitle(title) {
  return String(title || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
}
const noLink = (s) => !s || !/https?:\/\/|www\./i.test(s);
export function validateKit(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_body", status: 400 };
  const title = clean(b.title, 120);
  if (title.length < 2 || title.length > 80) return { error: "title_required", status: 400 };
  if (unsafeReason(title) || !noLink(title)) return { error: "not_allowed", status: 400 };
  let slug = typeof b.slug === "string" ? clean(b.slug, 80).toLowerCase() : "";
  if (!slug) slug = slugFromTitle(title);
  if (!slugOk(slug)) return { error: "bad_slug", status: 400 };
  const room_type = clean(b.room_type, 60);
  if (room_type.length < 2 || room_type.length > 40) return { error: "room_type_required", status: 400 };
  if (unsafeReason(room_type) || !noLink(room_type)) return { error: "not_allowed", status: 400 };
  const ability = clean(b.ability, 400).slice(0, 280);
  if (ability && (unsafeReason(ability) || !noLink(ability))) return { error: "not_allowed", status: 400 };
  const status = b.status == null || b.status === "" ? null : String(b.status);
  if (status && !STATUSES.includes(status)) return { error: "bad_status", status: 400 };
  const id = b.id == null || b.id === "" ? null : b.id;
  if (id && !idOk(id)) return { error: "bad_id", status: 400 };
  return { ok: true, id, slug, title, room_type, ability, status };
}
export function validateKitItem(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b) return { error: "bad_body", status: 400 };
  if (!["attach", "detach"].includes(b.action)) return { error: "bad_action", status: 400 };
  const kit = typeof b.kit === "string" ? b.kit : "";
  if (!idOk(kit) && !slugOk(kit)) return { error: "bad_id", status: 400 };
  if (!idOk(b.item)) return { error: "bad_id", status: 400 };
  if (b.action === "detach") return { ok: true, action: "detach", kit, item: b.item };
  let quantity = null;
  if (b.quantity != null && b.quantity !== "") {
    const n = Number(b.quantity);
    if (!Number.isInteger(n) || n < 1 || n > 99) return { error: "bad_quantity", status: 400 };
    quantity = n;
  }
  const note = clean(b.note, 240).slice(0, 200);
  if (note && (unsafeReason(note) || !noLink(note))) return { error: "not_allowed", status: 400 };
  let sort_order = null;
  if (b.sort_order != null && b.sort_order !== "") {
    const n = Number(b.sort_order);
    if (!Number.isInteger(n) || n < 0 || n > 999) return { error: "bad_sort", status: 400 };
    sort_order = n;
  }
  return { ok: true, action: "attach", kit, item: b.item, quantity, note, sort_order };
}
function publicKit(row, items) {
  return { id: row.id, slug: row.slug, title: row.title, room_type: row.room_type, ability: row.ability || "", items: items || [] };
}
function ownerKit(row, items) {
  return { ...publicKit(row, items), status: row.status, created_at: row.created_at, updated_at: row.updated_at };
}
async function kitRow(env, key) {
  if (idOk(key)) return env.DB.prepare("SELECT id, slug, title, room_type, ability, status, created_at, updated_at FROM catalog_kits WHERE id = ?").bind(key).first();
  if (slugOk(key)) return env.DB.prepare("SELECT id, slug, title, room_type, ability, status, created_at, updated_at FROM catalog_kits WHERE slug = ?").bind(key).first();
  return null;
}
async function kitItems(env, kitId, { owner } = {}) {
  const sql = owner
    ? "SELECT i.item_id, i.sort_order, i.quantity, i.note, s.name, s.url, s.domain, s.why, s.status FROM catalog_kit_items i LEFT JOIN catalog_submissions s ON s.id = i.item_id WHERE i.kit_id = ? ORDER BY i.sort_order ASC, i.item_id ASC"
    : "SELECT i.item_id, i.sort_order, i.quantity, i.note, s.name, s.url, s.domain, s.why FROM catalog_kit_items i JOIN catalog_submissions s ON s.id = i.item_id WHERE i.kit_id = ? AND s.status = 'approved' ORDER BY i.sort_order ASC, i.item_id ASC";
  const r = await env.DB.prepare(sql).bind(kitId).all();
  return (r.results || []).filter((row) => row.name).map((row) => {
    const item = { id: row.item_id, name: row.name, url: row.url, domain: row.domain, why: row.why || "", community: true, buy: "Buy direct at " + row.domain, quantity: row.quantity == null ? null : Number(row.quantity), note: row.note || "", sort_order: Number(row.sort_order) || 0 };
    if (owner) item.status = row.status;
    return item;
  });
}
export async function listApprovedItems(env, limit) {
  const r = await env.DB.prepare("SELECT id, name, url, domain, why, query FROM catalog_submissions WHERE status = 'approved' ORDER BY reviewed_at DESC LIMIT ?").bind(limit || 200).all();
  const out = [];
  for (const row of r.results || []) out.push(publicItem(row, await countFor(env, row.id), await notesFor(env, row.id, 3)));
  return out;
}
export async function listKits(env, { owner, status } = {}) {
  const st = owner && STATUSES.includes(status) ? status : null;
  const sql = owner
    ? (st ? "SELECT id, slug, title, room_type, ability, status, created_at, updated_at FROM catalog_kits WHERE status = ? ORDER BY updated_at DESC LIMIT 100" : "SELECT id, slug, title, room_type, ability, status, created_at, updated_at FROM catalog_kits ORDER BY updated_at DESC LIMIT 100")
    : "SELECT id, slug, title, room_type, ability, status, created_at, updated_at FROM catalog_kits WHERE status = 'approved' ORDER BY updated_at DESC LIMIT 100";
  const r = st ? await env.DB.prepare(sql).bind(st).all() : await env.DB.prepare(sql).all();
  const kits = [];
  for (const row of r.results || []) {
    const items = await kitItems(env, row.id, { owner: !!owner });
    kits.push(owner ? ownerKit(row, items) : publicKit(row, items));
  }
  return { kits };
}
export async function readKit(env, { slug, id, owner } = {}) {
  const key = idOk(id) ? id : slug;
  const row = await kitRow(env, key);
  if (!row) return { error: "not_found", status: 404 };
  if (!owner && row.status !== "approved") return { error: "not_found", status: 404 };
  const items = await kitItems(env, row.id, { owner: !!owner });
  return { ok: true, kit: owner ? ownerKit(row, items) : publicKit(row, items) };
}
export async function saveKit(env, { reviewer, body, now }) {
  const v = validateKit(body);
  if (v.error) return v;
  const at = now || new Date().toISOString();
  if (v.id) {
    const cur = await kitRow(env, v.id);
    if (!cur) return { error: "not_found", status: 404 };
    const clash = await env.DB.prepare("SELECT id FROM catalog_kits WHERE slug = ? AND id != ?").bind(v.slug, v.id).first();
    if (clash) return { error: "slug_taken", status: 409 };
    const st = v.status || cur.status;
    await env.DB.prepare("UPDATE catalog_kits SET slug = ?, title = ?, room_type = ?, ability = ?, status = ?, updated_at = ? WHERE id = ?")
      .bind(v.slug, v.title, v.room_type, v.ability || "", st, at, v.id).run();
    return { ok: true, id: v.id, slug: v.slug, kit_status: st, created: false };
  }
  const clash = await env.DB.prepare("SELECT id FROM catalog_kits WHERE slug = ?").bind(v.slug).first();
  if (clash) return { error: "slug_taken", status: 409 };
  const id = rid();
  const st = v.status || "pending";
  await env.DB.prepare("INSERT INTO catalog_kits (id, slug, title, room_type, ability, status, created_at, updated_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
    .bind(id, v.slug, v.title, v.room_type, v.ability || "", st, at, at, String(reviewer || "owner").slice(0, 40)).run();
  return { ok: true, id, slug: v.slug, kit_status: st, created: true };
}
export async function deleteKit(env, { body }) {
  const b = body || {};
  const key = idOk(b.id) ? b.id : (slugOk(b.slug) ? b.slug : null);
  if (!key) return { error: "bad_id", status: 400 };
  const row = await kitRow(env, key);
  if (!row) return { error: "not_found", status: 404 };
  await env.DB.prepare("DELETE FROM catalog_kit_items WHERE kit_id = ?").bind(row.id).run();
  await env.DB.prepare("DELETE FROM catalog_kits WHERE id = ?").bind(row.id).run();
  return { ok: true, id: row.id, deleted: true };
}
export async function kitItemChange(env, { body }) {
  const v = validateKitItem(body);
  if (v.error) return v;
  const kit = await kitRow(env, v.kit);
  if (!kit) return { error: "not_found", status: 404 };
  if (v.action === "detach") {
    const r = await env.DB.prepare("DELETE FROM catalog_kit_items WHERE kit_id = ? AND item_id = ?").bind(kit.id, v.item).run();
    if (!Number((r && r.meta && r.meta.changes) || 0)) return { error: "not_found", status: 404 };
    return { ok: true, kit: kit.id, item: v.item, detached: true };
  }
  if (!(await approvedItem(env, v.item))) return { error: "not_found", status: 404 };
  const existing = await env.DB.prepare("SELECT sort_order FROM catalog_kit_items WHERE kit_id = ? AND item_id = ?").bind(kit.id, v.item).first();
  let sort = v.sort_order;
  if (sort == null) {
    if (existing) sort = Number(existing.sort_order) || 0;
    else {
      const m = await env.DB.prepare("SELECT MAX(sort_order) AS n FROM catalog_kit_items WHERE kit_id = ?").bind(kit.id).first();
      sort = Number((m && m.n) == null ? -1 : m.n) + 1;
    }
  }
  await env.DB.prepare("INSERT INTO catalog_kit_items (kit_id, item_id, sort_order, quantity, note) VALUES (?, ?, ?, ?, ?) ON CONFLICT(kit_id, item_id) DO UPDATE SET sort_order = excluded.sort_order, quantity = excluded.quantity, note = excluded.note")
    .bind(kit.id, v.item, sort, v.quantity, v.note || null).run();
  return { ok: true, kit: kit.id, item: v.item, attached: true, sort_order: sort };
}
