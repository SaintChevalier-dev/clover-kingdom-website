// Sage Web Search -> 3D UNIVERSE screen (2026-12-13). POST /api/universe/search (guests and members), GET /api/universe/last-search (public).
// Tables: migrations/0015_universe_last_search.sql. No imports: Workers runtime and Node (globalThis.crypto.subtle, globalThis.fetch).
// Provider chain (no secret required): [Brave Search API only if env.BRAVE_SEARCH_API_KEY is set] -> DuckDuckGo HTML (safe search on) ->
// Wikipedia search with intro extracts -> DuckDuckGo Instant Answer. The first provider that returns real results wins.

export const QUERY_MIN = 2, QUERY_MAX = 200;
export const GUEST_PER_HOUR = 12, MEMBER_PER_HOUR = 60;
export const MAX_RESULTS = 6;
const UA = "Mozilla/5.0 (compatible; CloverKingdomUniverse/1.0; +https://cloverkingdom.net)";
const CTRL = /[\u0000-\u001f\u007f\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;

export const clean = (v, max) => String(v == null ? "" : v).replace(/<[^>]*>/g, " ").replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "\u2013", mdash: "\u2014", hellip: "\u2026", rsquo: "\u2019", lsquo: "\u2018", ldquo: "\u201c", rdquo: "\u201d" };
export function decodeEntities(s) {
  return String(s == null ? "" : s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") { const n = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : " "; }
    const k = e.toLowerCase(); return Object.prototype.hasOwnProperty.call(ENT, k) ? ENT[k] : m;
  });
}
const text = (html, max) => clean(decodeEntities(String(html == null ? "" : html).replace(/<[^>]*>/g, " ")), max);

// ---- safe search -------------------------------------------------------------------------------------------------------------
const EXPLICIT = /\b(porn\w*|xxx|nsfw|hentai|nudes?|naked|erotic\w*|onlyfans|cam ?girls?|blow ?jobs?|hand ?jobs?|sex ?(videos?|tapes?|chat|cams?)|incest|rape\w*|loli\w*|shota|cp|gore|beheadings?|snuff|n[i1]gg(?:a|er)\w*|f[a4]gg?ots?|kill yourself|kys|suicide methods?|how to (?:make|build) (?:a )?(?:bomb|explosives?|pipe bomb)|buy (?:cocaine|heroin|meth|fentanyl)|escort services?)\b/i;
const SPAM = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(?:com|net|org|io|xyz|ru|top|click)\/)|(.)\2{7,}|\b(viagra|cialis|casino|free money|airdrop|click here|crypto giveaway|work from home \$)\b/i;
export function unsafeReason(q) {
  if (EXPLICIT.test(q)) return "query_not_allowed";
  if (SPAM.test(q)) return "query_not_allowed";
  const letters = (q.match(/[\p{L}\p{N}]/gu) || []).length;
  if (letters < 2 || letters / q.length < 0.5) return "query_not_allowed";
  return null;
}
export function validateQuery(body) {
  const b = body && typeof body === "object" && !Array.isArray(body) ? body : null;
  if (!b || typeof b.query !== "string") return { error: "query_required", status: 400 };
  const query = clean(b.query, 1000);
  if (query.length < QUERY_MIN) return { error: "query_required", status: 400 };
  if (query.length > QUERY_MAX) return { error: "query_too_long", status: 400 };
  if (unsafeReason(query)) return { error: "query_not_allowed", status: 400 };
  const source = ["sage", "portal"].includes(b.source) ? b.source : "sage";
  return { ok: true, query, source };
}

// ---- result cleaning ---------------------------------------------------------------------------------------------------------
export function safeResultUrl(raw) {
  let u; try { u = new URL(String(raw || "").trim()); } catch (_) { return null; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".") || host.includes(":") || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || /\.(local|internal|lan|home|corp|localdomain|test|invalid|onion)$/.test(host) || host === "localhost") return null;
  const href = u.href; if (href.length > 600) return null;
  return { url: href, domain: host.replace(/^www\./, "") };
}
export function cleanResult(r) {
  if (!r || typeof r !== "object") return null;
  const su = safeResultUrl(r.url); if (!su) return null;
  const title = clean(decodeEntities(r.title), 140) || su.domain;
  const snippet = clean(decodeEntities(r.snippet), 280);
  if (EXPLICIT.test(title + " " + snippet)) return null;
  return { title, url: su.url, domain: su.domain, snippet };
}
export function cleanResults(list) {
  const out = [], seen = new Set();
  for (const r of Array.isArray(list) ? list : []) {
    const c = cleanResult(r); if (!c) continue;
    const key = c.url.replace(/#.*$/, "").replace(/\/$/, ""); if (seen.has(key)) continue; seen.add(key);
    out.push(c); if (out.length >= MAX_RESULTS) break;
  }
  return out;
}

// ---- providers ---------------------------------------------------------------------------------------------------------------
async function getText(f, url, headers, ms) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), ms || 5000) : null;
  try {
    const r = await f(url, { method: "GET", headers: { "User-Agent": UA, "Accept-Language": "en-US,en;q=0.8", ...(headers || {}) }, redirect: "follow", signal: ctl ? ctl.signal : undefined });
    if (!r.ok) throw new Error("http_" + r.status);
    return await r.text();
  } finally { if (t) clearTimeout(t); }
}

// DuckDuckGo HTML: <a class="result__a" href="//duckduckgo.com/l/?uddg=ENCODED...">Title</a> ... <a class="result__snippet">Snippet</a>
export function parseDdgHtml(html) {
  const s = String(html || "");
  const parts = s.split(/<a\b(?=[^>]*\bclass="[^"]*\bresult__a\b)/).slice(1);
  const out = [];
  for (const part of parts) {
    const tagEnd = part.indexOf(">"); if (tagEnd < 0) continue;
    const attrs = part.slice(0, tagEnd);
    const hm = /\bhref="([^"]+)"/.exec(attrs); if (!hm) continue;
    let href = decodeEntities(hm[1]);
    if (href.startsWith("//")) href = "https:" + href;
    const m = /[?&]uddg=([^&]+)/.exec(href);
    if (m) { try { href = decodeURIComponent(m[1]); } catch (_) { continue; } }
    else if (/^https?:\/\/(?:[a-z]+\.)?duckduckgo\.com\//i.test(href)) continue; // ads (y.js) and internal links
    const close = part.indexOf("</a>", tagEnd); if (close < 0) continue;
    const title = text(part.slice(tagEnd + 1, close), 140);
    const rest = part.slice(close);
    const sm = /class="[^"]*\bresult__snippet\b[^"]*"[^>]*>([\s\S]*?)<\/(?:a|td|div)>/.exec(rest);
    out.push({ title, url: href, snippet: sm ? text(sm[1], 280) : "" });
  }
  return out;
}
export function parseWikipedia(json) {
  const pages = json && json.query && Array.isArray(json.query.pages) ? json.query.pages.slice() : [];
  pages.sort((a, b) => (a.index || 0) - (b.index || 0));
  return pages.map((p) => ({ title: p.title, url: p.fullurl || ("https://en.wikipedia.org/wiki/" + encodeURIComponent(String(p.title || "").replace(/ /g, "_"))), snippet: p.extract || "" }));
}
export function parseDdgInstant(json) {
  const out = [];
  if (json && json.AbstractURL && (json.AbstractText || json.Heading)) out.push({ title: json.Heading || json.AbstractSource || json.AbstractURL, url: json.AbstractURL, snippet: json.AbstractText || "" });
  const walk = (list) => { for (const t of Array.isArray(list) ? list : []) { if (t && t.Topics) walk(t.Topics); else if (t && t.FirstURL) out.push({ title: String(t.Text || "").split(" - ")[0], url: t.FirstURL, snippet: t.Text || "" }); } };
  walk(json && json.Results); walk(json && json.RelatedTopics);
  return out;
}
export function parseBrave(json) {
  const list = json && json.web && Array.isArray(json.web.results) ? json.web.results : [];
  return list.map((r) => ({ title: r.title, url: r.url, snippet: r.description }));
}

export const PROVIDERS = [
  { name: "brave", enabled: (env) => !!(env && env.BRAVE_SEARCH_API_KEY),
    run: async (q, env, f) => parseBrave(JSON.parse(await getText(f, "https://api.search.brave.com/res/v1/web/search?count=8&safesearch=strict&q=" + encodeURIComponent(q), { Accept: "application/json", "X-Subscription-Token": env.BRAVE_SEARCH_API_KEY }, 6000))) },
  { name: "duckduckgo", enabled: () => true,
    run: async (q, env, f) => { const html = await getText(f, "https://html.duckduckgo.com/html/?kp=1&q=" + encodeURIComponent(q), null, 5000); return parseDdgHtml(html); } },
  { name: "wikipedia", enabled: () => true,
    run: async (q, env, f) => parseWikipedia(JSON.parse(await getText(f, "https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=8&prop=extracts%7Cinfo&exintro=1&explaintext=1&exlimit=max&exsentences=2&inprop=url&redirects=1&format=json&formatversion=2&gsrsearch=" + encodeURIComponent(q), { Accept: "application/json" }, 6000))) },
  { name: "duckduckgo-instant", enabled: () => true,
    run: async (q, env, f) => parseDdgInstant(JSON.parse(await getText(f, "https://api.duckduckgo.com/?format=json&no_html=1&skip_disambig=1&kp=1&q=" + encodeURIComponent(q), { Accept: "application/json" }, 5000))) },
];

// -> { provider, results } (results cleaned, never empty) or throws Error("no_results")
export async function liveSearch(env, query, fetchFn) {
  const f = fetchFn || globalThis.fetch;
  const tried = [];
  for (const p of PROVIDERS) {
    if (!p.enabled(env)) continue;
    try {
      const results = cleanResults(await p.run(query, env, f));
      if (results.length) return { provider: p.name, results, tried };
      tried.push(p.name + ":empty");
    } catch (e) { tried.push(p.name + ":" + String((e && e.message) || e).slice(0, 40)); }
  }
  const err = new Error("no_results"); err.tried = tried; throw err;
}

// ---- storage + rate limit ----------------------------------------------------------------------------------------------------
async function bucketHash(kind, v) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("ckw-universe/v1/" + kind + "\n" + String(v || "unknown")));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export function summarize(results) {
  const r = results && results[0]; if (!r) return "";
  return clean(r.snippet || r.title, 300);
}
function rowToSearch(row) {
  if (!row) return null;
  let results = [];
  try { results = cleanResults(JSON.parse(row.results_json)); } catch (_) { results = []; }
  return { query: row.query, summary: row.summary || "", results, searched_at: row.searched_at, actor_tier: row.actor_tier, source: row.source || null };
}
export async function getLastSearch(env) {
  try {
    const row = await env.DB.prepare("SELECT query, summary, results_json, searched_at, actor_tier, source FROM universe_last_search WHERE id = 1").first();
    return rowToSearch(row);
  } catch (_) { return null; }
}

// tier: "guest" | "member" | "wizard_king". memberKey is only used to hash a member's own rate bucket and is never stored.
export async function submitUniverseSearch(env, { tier, memberKey, ip, body, now, fetchFn }) {
  const v = validateQuery(body);
  if (v.error) return { error: v.error, status: v.status };
  const at = now || new Date().toISOString();
  const isGuest = tier !== "member" && tier !== "wizard_king";
  const limit = isGuest ? GUEST_PER_HOUR : MEMBER_PER_HOUR;
  const bucket = isGuest ? await bucketHash("ip", ip) : await bucketHash("member", memberKey || ip);
  const since = new Date(Date.parse(at) - 3600e3).toISOString();
  try {
    await env.DB.prepare("DELETE FROM universe_search_rate WHERE searched_at < ?").bind(new Date(Date.parse(at) - 7200e3).toISOString()).run();
    const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM universe_search_rate WHERE bucket = ? AND searched_at >= ?").bind(bucket, since).first();
    if (Number((row && row.n) || 0) >= limit) return { error: "rate_limited", status: 429, retryAfter: 3600, limit };
    await env.DB.prepare("INSERT INTO universe_search_rate (bucket, searched_at) VALUES (?, ?)").bind(bucket, at).run();
  } catch (_) { return { error: "universe_unavailable", status: 503 }; }
  let found;
  try { found = await liveSearch(env, v.query, fetchFn); }
  catch (e) { return { error: "search_unavailable", status: 502, detail: e && e.tried }; }
  const summary = summarize(found.results);
  const search = { query: v.query, summary, results: found.results, searched_at: at, actor_tier: isGuest ? "guest" : tier, source: found.provider };
  try {
    await env.DB.prepare(
      "INSERT INTO universe_last_search (id, query, summary, results_json, searched_at, actor_tier, source) VALUES (1, ?, ?, ?, ?, ?, ?) " +
      "ON CONFLICT(id) DO UPDATE SET query = excluded.query, summary = excluded.summary, results_json = excluded.results_json, searched_at = excluded.searched_at, actor_tier = excluded.actor_tier, source = excluded.source"
    ).bind(search.query, search.summary, JSON.stringify(search.results), search.searched_at, search.actor_tier, search.source).run();
  } catch (_) { return { error: "universe_unavailable", status: 503 }; }
  return { ok: true, search };
}
