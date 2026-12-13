// Anonymous usage counters + the owner's insights read (2026-12-13, Jacob 4:52 PM CT: layer features on now, strip back by what people
// actually use, ask about and want). Migration 0020.
// PRIVACY: only counts are stored (day, feature, detail, Guest/Member, device size, number). No IP, cookie id, account id or user agent is
// read into storage. The Owner's own visits are dropped, a browser that sends Do Not Track / Global Privacy Control is dropped, and the
// beacon is rate-limited. "Wants" are the stripped words of a catalogue search that found nothing, kept 90 days, never with an email, link
// or long number. No imports from index.js (no cycle); the few index.js helpers come in through `deps`.
export const INSIGHTS_VERSION = "b1-2026-12-13";
export const BEACON_MAX_BYTES = 2048;
export const BEACON_MAX_ENTRIES = 30;
export const COUNT_MAX = 20;
export const DISTINCT_DETAIL_CAP = 1500; // distinct (event, detail, tier, device) rows allowed per day
export const WANTS_PER_DAY_CAP = 400;
export const USAGE_KEEP_DAYS = 400;
export const WANTS_KEEP_DAYS = 90;
const TZ = "America/Chicago";
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
export const chicagoDay = (t) => { const d = new Date(t); return Number.isNaN(d.getTime()) ? "" : dayFmt.format(d); };
const addDays = (day, n) => { const d = new Date(day + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

// What the page may report. `detail` says what the optional second field may hold.
export const CLIENT_EVENTS = {
  room_open: { label: "Room or page opened", detail: "room" },
  sage_chat: { label: "Chatted with Sage", detail: null },
  universe_search: { label: "Universe screen search", detail: null },
  offer_shown: { label: "Offer shown", detail: "id" },
  offer_click: { label: "Offer clicked (Get it)", detail: "id" },
  offer_mute: { label: "Offer muted (Don't show again)", detail: "id" },
  offer_more_shown: { label: "Offer follow-up chip shown", detail: "id" },
  offer_more_click: { label: "Offer follow-up chip tapped", detail: "id" },
  calendar_open: { label: "Agentic Calendar opened", detail: null },
  report_issue: { label: "Report an issue opened", detail: null },
  teach_sage: { label: "Taught Sage something", detail: null },
  join_page: { label: "Join page opened", detail: null },
  content_shelf: { label: "Content shelf opened", detail: null },
  round_table: { label: "Round Table opened", detail: null },
  outside_realm: { label: "Outside realm entered", detail: null },
};
// What only the server can see (counted in index.js after a real, successful call).
export const SERVER_EVENTS = {
  universe_find: { label: "Universe find (Sage looked for an item)", detail: "find" },
  catalog_add: { label: "Catalogue item added", detail: null },
  catalog_own: { label: "Catalogue: I own this", detail: null },
  catalog_xp: { label: "Catalogue: XP intel written", detail: null },
};
export const ALL_EVENTS = { ...CLIENT_EVENTS, ...SERVER_EVENTS };
// Features the owner compares (so a feature nobody used still shows up with a 0). Rooms and offer details are listed on their own.
export const FEATURES = ["sage_chat", "universe_find", "universe_search", "catalog_add", "catalog_own", "catalog_xp", "offer_shown", "offer_click", "offer_mute",
  "calendar_open", "report_issue", "teach_sage", "join_page", "content_shelf", "round_table", "outside_realm"];
const DEVICES = new Set(["phone", "tablet", "desktop"]);
const DETAIL_RE = /^[a-z0-9][a-z0-9_:-]{0,31}$/;
const FIND_DETAILS = new Set(["hit", "web", "none"]);

const isDnt = (req) => req.headers.get("DNT") === "1" || req.headers.get("Sec-GPC") === "1";

/** Pure: a parsed beacon body -> clean entries [{event, detail, n}] and a device bucket. Anything unknown is dropped, nothing is trusted. */
export function cleanBeacon(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const device = DEVICES.has(b.d) ? b.d : "desktop";
  const out = [];
  const seen = new Map();
  for (const e of (Array.isArray(b.e) ? b.e : []).slice(0, BEACON_MAX_ENTRIES)) {
    if (!Array.isArray(e)) continue;
    const ev = String(e[0] == null ? "" : e[0]);
    const spec = CLIENT_EVENTS[ev];
    if (!spec) continue;
    let detail = "";
    if (spec.detail) { const d = String(e[1] == null ? "" : e[1]).toLowerCase(); detail = DETAIL_RE.test(d) ? d : ""; }
    let n = Math.floor(Number(e[2]));
    if (!(n >= 1)) n = 1;
    if (n > COUNT_MAX) n = COUNT_MAX;
    const key = ev + "\u0000" + detail;
    if (seen.has(key)) { const r = seen.get(key); r.n = Math.min(COUNT_MAX, r.n + n); continue; }
    const r = { event: ev, detail, n }; seen.set(key, r); out.push(r);
  }
  return { device, entries: out };
}

async function bump(env, day, event, detail, tier, device, n) {
  await env.DB.prepare("INSERT INTO site_usage_daily (day, event, detail, tier, device, n) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(day, event, detail, tier, device) DO UPDATE SET n = n + excluded.n")
    .bind(day, event, detail, tier, device, n).run();
}

/** Counts one server-side event (a real catalogue call). tier: "guest" | "member" | "wizard_king" (the owner is never counted). Never throws. */
export async function recordServerEvent(env, { event, detail = "", tier, now }) {
  try {
    if (!env || !env.DB || tier === "wizard_king" || tier === "owner") return false;
    const spec = SERVER_EVENTS[event]; if (!spec) return false;
    let d = ""; if (spec.detail === "find") d = FIND_DETAILS.has(detail) ? detail : "";
    await bump(env, chicagoDay(now || Date.now()), event, d, tier === "member" ? "member" : "guest", "na", 1);
    return true;
  } catch (_) { return false; }
}

/** Words of a search that found nothing -> a short plain term, or "" if it could carry something personal. */
export function wantTerm(raw) {
  let s = String(raw == null ? "" : raw).toLowerCase().normalize("NFKC").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  if (s.length < 2) return "";
  if (/@|https?:|www\.|\.(com|net|org|io|co|ai)\b|\d{5,}|\b\d{3}[-. ]\d{3,4}\b|[a-z0-9_-]{25,}/.test(s)) return "";
  s = s.replace(/[^\p{L}\p{N}\s'&+.-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 60);
  return s.length >= 2 ? s : "";
}
/** Counts a catalogue search that found nothing (what people want that the Kingdom lacks). Never throws. */
export async function recordWant(env, { query, tier, now }) {
  try {
    if (!env || !env.DB || tier === "wizard_king" || tier === "owner") return false;
    const term = wantTerm(query); if (!term) return false;
    const day = chicagoDay(now || Date.now());
    const have = await env.DB.prepare("SELECT 1 AS x FROM site_wants_daily WHERE day = ? AND term = ? AND tier = ?").bind(day, term, tier === "member" ? "member" : "guest").first();
    if (!have) {
      const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM site_wants_daily WHERE day = ?").bind(day).first();
      if (Number((n && n.n) || 0) >= WANTS_PER_DAY_CAP) return false;
    }
    await env.DB.prepare("INSERT INTO site_wants_daily (day, term, tier, n) VALUES (?, ?, ?, 1) ON CONFLICT(day, term, tier) DO UPDATE SET n = n + 1").bind(day, term, tier === "member" ? "member" : "guest").run();
    return true;
  } catch (_) { return false; }
}

/** What index.js calls after a successful catalogue call. Maps the route to counters. Never throws. */
export async function noteCatalogUse(env, route, { tier, body, out }) {
  try {
    if (!out || out.error) return;
    if (route === "POST /api/universe/find") {
      const cat = Array.isArray(out.catalog) ? out.catalog.length : 0;
      const web = out.web && Array.isArray(out.web.results) ? out.web.results.length : 0;
      const kind = cat ? "hit" : web ? "web" : "none";
      await recordServerEvent(env, { event: "universe_find", detail: kind, tier });
      if (kind === "none") await recordWant(env, { query: out.query || (body && body.query), tier });
    } else if (route === "POST /api/catalog/submit") { if (!out.already) await recordServerEvent(env, { event: "catalog_add", tier }); }
    else if (route === "POST /api/catalog/own") { if (out.counted) await recordServerEvent(env, { event: "catalog_own", tier }); }
    else if (route === "POST /api/catalog/note") { await recordServerEvent(env, { event: "catalog_xp", tier }); }
  } catch (_) { /* counting must never break the call */ }
}

/**
 * POST /api/beacon. deps: { limited(): Promise<boolean>, tierOf(): Promise<"guest"|"member"|"owner"> }. Returns { status, error? }.
 * 204 on success, also 204 when the visit is dropped on purpose (Do Not Track, the owner) so the page never learns which.
 */
export async function handleBeacon(env, req, deps) {
  if (req.headers.get("Origin") !== env.SITE_ORIGIN) return { status: 403, error: "bad_origin" };
  if (isDnt(req)) return { status: 204 };
  const ct = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
  if (ct !== "application/json") return { status: 415, error: "bad_content_type" };
  if (Number(req.headers.get("Content-Length") || "0") > BEACON_MAX_BYTES) return { status: 413, error: "too_large" };
  if (await deps.limited()) return { status: 429, error: "rate_limited" };
  const raw = await req.text();
  if (raw.length > BEACON_MAX_BYTES) return { status: 413, error: "too_large" };
  let body; try { body = JSON.parse(raw); } catch (_) { return { status: 400, error: "bad_json" }; }
  const { device, entries } = cleanBeacon(body);
  if (!entries.length) return { status: 204 };
  let tier = "guest"; try { tier = await deps.tierOf(); } catch (_) { tier = "guest"; }
  if (tier === "owner") return { status: 204 };
  tier = tier === "member" ? "member" : "guest";
  const day = chicagoDay(Date.now());
  try {
    let room = true;
    if (entries.some((e) => e.detail)) { const c = await env.DB.prepare("SELECT COUNT(*) AS n FROM site_usage_daily WHERE day = ?").bind(day).first(); room = Number((c && c.n) || 0) < DISTINCT_DETAIL_CAP; }
    for (const e of entries) { if (e.detail && !room) continue; await bump(env, day, e.event, e.detail, tier, device, e.n); }
    if (Math.random() < 0.01) { // keep the tables small: counts older than the keep window go
      await env.DB.prepare("DELETE FROM site_usage_daily WHERE day < ?").bind(addDays(day, -USAGE_KEEP_DAYS)).run();
      await env.DB.prepare("DELETE FROM site_wants_daily WHERE day < ?").bind(addDays(day, -WANTS_KEEP_DAYS)).run();
    }
  } catch (_) { return { status: 503, error: "insights_unavailable" }; }
  return { status: 204 };
}

/** The owner's read: counts by feature for today / 7 days / 30 days, rooms, offers, finds, wants, least used. Counts only. */
export async function ownerInsights(env, { now } = {}) {
  const today = chicagoDay(now || Date.now()), d7 = addDays(today, -6), d30 = addDays(today, -29);
  const rangeRows = async (from) => ((await env.DB.prepare("SELECT event, detail, tier, device, SUM(n) AS n FROM site_usage_daily WHERE day >= ? AND day <= ? GROUP BY event, detail, tier, device LIMIT 6000").bind(from, today).all()).results) || [];
  const [rT, r7, r30] = [await rangeRows(today), await rangeRows(d7), await rangeRows(d30)];
  const first = await env.DB.prepare("SELECT MIN(day) AS d FROM site_usage_daily").first();
  const feat = new Map(); // event -> {today,d7,d30,guests30,members30}
  const blank = () => ({ today: 0, d7: 0, d30: 0, guests30: 0, members30: 0 });
  const get = (m, k) => { let r = m.get(k); if (!r) { r = blank(); m.set(k, r); } return r; };
  const rooms = new Map(), finds = { hit: blank(), web: blank(), none: blank() }, offers = new Map(), devices = { phone: 0, tablet: 0, desktop: 0 };
  const apply = (rows, key) => {
    for (const r of rows) {
      const n = Number(r.n) || 0;
      const f = get(feat, r.event); f[key] += n;
      if (key === "d30") { if (r.tier === "member") f.members30 += n; else f.guests30 += n; if (r.event === "room_open" && devices[r.device] != null) devices[r.device] += n; }
      if (r.event === "room_open" && r.detail) { const x = get(rooms, r.detail); x[key] += n; if (key === "d30") { if (r.tier === "member") x.members30 += n; else x.guests30 += n; } }
      if (r.event === "universe_find" && finds[r.detail]) finds[r.detail][key] += n;
      if (/^offer_/.test(r.event) && r.detail) { let o = offers.get(r.detail); if (!o) { o = { id: r.detail, d7: { shown: 0, clicked: 0, muted: 0 }, d30: { shown: 0, clicked: 0, muted: 0 } }; offers.set(r.detail, o); }
        const slot = key === "d7" ? o.d7 : key === "d30" ? o.d30 : null;
        if (slot) { if (r.event === "offer_shown") slot.shown += n; else if (r.event === "offer_click") slot.clicked += n; else if (r.event === "offer_mute") slot.muted += n; } }
    }
  };
  apply(rT, "today"); apply(r7, "d7"); apply(r30, "d30");
  const features = FEATURES.map((id) => ({ id, label: ALL_EVENTS[id].label, ...(feat.get(id) || blank()) }));
  const leastUsed = [...features].sort((a, b) => a.d30 - b.d30 || a.d7 - b.d7 || a.id.localeCompare(b.id)).slice(0, 6).map((f) => ({ id: f.id, label: f.label, d30: f.d30, d7: f.d7 }));
  const roomList = [...rooms.entries()].map(([room, v]) => ({ room, ...v })).sort((a, b) => b.d30 - a.d30 || a.room.localeCompare(b.room)).slice(0, 40);
  const offerList = [...offers.values()].sort((a, b) => b.d30.shown - a.d30.shown || a.id.localeCompare(b.id));
  const wantsRows = ((await env.DB.prepare("SELECT term, tier, SUM(n) AS n, SUM(CASE WHEN day >= ? THEN n ELSE 0 END) AS n7 FROM site_wants_daily WHERE day >= ? AND day <= ? GROUP BY term, tier LIMIT 3000").bind(d7, d30, today).all()).results) || [];
  const wants = new Map();
  for (const r of wantsRows) { let w = wants.get(r.term); if (!w) { w = { term: r.term, d7: 0, d30: 0, guests30: 0, members30: 0 }; wants.set(r.term, w); } w.d30 += Number(r.n) || 0; w.d7 += Number(r.n7) || 0; if (r.tier === "member") w.members30 += Number(r.n) || 0; else w.guests30 += Number(r.n) || 0; }
  const wantList = [...wants.values()].sort((a, b) => b.d30 - a.d30 || a.term.localeCompare(b.term)).slice(0, 25);
  const tiers = { guests30: 0, members30: 0 };
  for (const r of r30) { if (r.event === "room_open") { if (r.tier === "member") tiers.members30 += Number(r.n) || 0; else tiers.guests30 += Number(r.n) || 0; } }
  return { ok: true, version: INSIGHTS_VERSION, today, since: (first && first.d) || null, features, leastUsed, rooms: roomList, offers: offerList, finds, wants: wantList, devices, opens30: tiers, ownerLeftOut: true };
}
