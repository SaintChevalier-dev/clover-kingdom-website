/* Sage Web Search -> THE UNIVERSE screen (2026-12-13): pure helpers (no DOM, no three.js, no network) shared by universe-search.js (state + fetch),
   sage-universe.js (the 3D wall), sage-portal.js (the portal modal), base.js (Sage chat) and the tests.
   A search object is { query, summary, results:[{title,url,domain,snippet}], searched_at, actor_tier, source }. The page never trusts it:
   cleanSearch() re-validates every field (http/https URLs only, text clamped, control characters and markup stripped). */

export const MAX_SHOWN = 4;           /* result rows drawn on the wall / listed in chat */
export const QUERY_MAX = 200;

const CTRL = /[\u0000-\u001f\u007f\u0080-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const txt = (v, max) => String(v == null ? "" : v).replace(/<[^>]*>/g, " ").replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);

function safeHttp(raw) {
  let u; try { u = new URL(String(raw || "").trim()); } catch (_) { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || !host.includes(".")) return null;
  return { url: u.href.slice(0, 600), domain: host.replace(/^www\./, "") };
}

/* -> a clean search object, or null when it has no query or no usable result */
export function cleanSearch(s) {
  if (!s || typeof s !== "object" || Array.isArray(s)) return null;
  const query = txt(s.query, QUERY_MAX); if (!query) return null;
  const results = [];
  for (const r of Array.isArray(s.results) ? s.results : []) {
    if (!r || typeof r !== "object") continue;
    const u = safeHttp(r.url); if (!u) continue;
    results.push({ title: txt(r.title, 140) || u.domain, url: u.url, domain: u.domain, snippet: txt(r.snippet, 280) });
    if (results.length >= 8) break;
  }
  if (!results.length) return null;
  const at = typeof s.searched_at === "string" && !isNaN(Date.parse(s.searched_at)) ? s.searched_at : null;
  const tier = ["guest", "member", "wizard_king"].includes(s.actor_tier) ? s.actor_tier : "guest";
  return { query, summary: txt(s.summary, 320), results, searched_at: at, actor_tier: tier, source: txt(s.source, 30) || null };
}

/* local time for the wall footer / chat, e.g. "Dec 13, 7:27 AM" */
export function formatLocalTime(iso, locale, tz) {
  const d = new Date(iso); if (!iso || isNaN(d.getTime())) return "";
  try { return d.toLocaleString(locale || undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: tz || undefined }); }
  catch (_) { return d.toISOString(); }
}

/* "search the web for X" / "look up X" / "google X" / "what's the latest on X" ... -> the query, or null.
   Only short, plain asks match (<= 300 chars); a portal command ("open google in the portal") is handled before this. */
export function searchIntent(text) {
  const raw = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
  if (!raw || raw.length > 300) return null;
  const pre = "^(?:(?:hey|ok|okay|so)[,\\s]+)?(?:sage[,:]?\\s+)?(?:please\\s+)?(?:(?:can|could|would|will) you\\s+)?(?:please\\s+)?(?:sage[,:]?\\s+)?(?:please\\s+)?(?:go\\s+)?";
  const WEB = "(?:the\\s+)?(?:web|internet|net|www|universe|online)";
  const pats = [
    new RegExp(pre + "(?:search|browse|check|look|scour|surf|find|research)\\s+(?:on\\s+|in\\s+)?" + WEB + "\\s+(?:for|about|on|up)\\s+(.+)$", "i"),
    new RegExp(pre + "(?:search|google|bing|duckduckgo|ddg|look\\s?up|lookup|web[- ]?search|research)\\s+(?:for\\s+|up\\s+)?(.+)$", "i"),
    new RegExp(pre + "find\\s+(?:me\\s+)?(?:some\\s+)?(?:info(?:rmation)?\\s+|articles?\\s+|links?\\s+|results?\\s+)?(?:on\\s+|about\\s+|for\\s+)?(.+?)\\s+(?:online|on\\s+" + WEB + ")$", "i"),
    new RegExp(pre + "find\\s+online\\s+(.+)$", "i"),
    new RegExp(pre + "what(?:'s|\\s+is|\\s+are)\\s+the\\s+latest\\s+(?:news\\s+)?(?:on|about|with|in|for)\\s+(.+)$", "i"),
    new RegExp(pre + "(?:any\\s+|what\\s+(?:is|'s)\\s+the\\s+)?(?:latest\\s+)?news\\s+(?:on|about|for)\\s+(.+)$", "i"),
  ];
  for (const re of pats) {
    const m = re.exec(raw); if (!m) continue;
    let q = m[1].replace(/\s+(?:please|now|for me|thanks|thank you)$/i, "").replace(/^(?:for|about)\s+/i, "").replace(/[\s.!?,;:]+$/, "").replace(/^["'\u201c\u2018]+|["'\u201d\u2019]+$/g, "").trim();
    /* "search your memory" / "search the chalkboard" / "search the library" are not web searches */
    if (/^(?:your|my)\s+(?:memory|notes?|history)\b|^(?:the\s+)?(?:chalk\s?board|board|library|shelves|shelf|room|hall|calendar)\b/i.test(q)) return null;
    if (/\bin\s+the\s+(?:universe\s+)?portal$/i.test(q)) return null;
    if (q.length < 2) continue;
    return q.slice(0, QUERY_MAX);
  }
  return null;
}

/* the plain-text part of Sage's chat answer (the links are added as DOM nodes by base.js) */
export function sageSearchLine(s) {
  const c = cleanSearch(s); if (!c) return "";
  const top = c.results.slice(0, MAX_SHOWN);
  const lead = c.summary ? c.summary : top[0].snippet || top[0].title;
  return "I searched the web for \u201c" + c.query + "\u201d. " + lead + (lead.length && !/[.!?\u2026]$/.test(lead) ? "." : "") + " Sources below. It's now showing on the UNIVERSE screen behind you.";
}
export const SEARCH_ERRORS = Object.freeze({
  rate_limited: "I've searched a lot for you this hour, so I need to rest the Universe for a bit. Try again in a little while.",
  query_not_allowed: "I can't put that one on the Universe wall. Ask me for something else and I'll look it up.",
  query_too_long: "That's a long one. Give me a shorter search and I'll look it up.",
  query_required: "Tell me what to search for, like \u201Csearch the web for five leaf clovers\u201D.",
  search_unavailable: "I couldn't find anything for that just now. Try different words.",
  universe_unavailable: "The Universe isn't answering right now. Try again in a moment.",
  network: "I couldn't reach the Universe just now. Try again in a moment."
});

/* ---- the canvas card on the 3D UNIVERSE screen -------------------------------------------------------------------------------
   Drawn at 1024 x 640 logical px (the caller's canvas is scaled to fit). Dark cosmic + gold. g is a CanvasRenderingContext2D. */
function fit(g, str, maxW) {
  let s = String(str || ""); if (g.measureText(s).width <= maxW) return s;
  while (s.length > 1 && g.measureText(s + "\u2026").width > maxW) s = s.slice(0, -1);
  return s.trimEnd() + "\u2026";
}
function wrapLines(g, str, maxW, maxLines) {
  const words = String(str || "").split(/\s+/).filter(Boolean), lines = []; let line = "";
  for (let i = 0; i < words.length; i++) {
    const t = line ? line + " " + words[i] : words[i];
    if (g.measureText(t).width > maxW && line) { lines.push(line); line = words[i]; if (lines.length === maxLines - 1) { line = words.slice(i).join(" "); break; } } else line = t;
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) lines.length = maxLines;
  if (lines.length) lines[lines.length - 1] = fit(g, lines[lines.length - 1], maxW);
  return lines;
}
export function drawSearchCard(g, w, h, search, opts) {
  const o = opts || {}, c = cleanSearch(search);
  g.save(); g.scale(w / 1024, h / 640); w = 1024; h = 640;
  const bg = g.createLinearGradient(0, 0, 0, h); bg.addColorStop(0, "#150b2b"); bg.addColorStop(0.55, "#0c0718"); bg.addColorStop(1, "#05030c"); g.fillStyle = bg; g.fillRect(0, 0, w, h);
  /* a few fixed stars (deterministic, no random) */
  for (let i = 0; i < 46; i++) { const sx = (Math.sin(i * 12.9898) * 43758.5453) % 1, sy = (Math.sin(i * 78.233) * 12345.6789) % 1; g.fillStyle = "rgba(235,215,160," + (0.12 + ((i * 37) % 10) / 40) + ")"; g.fillRect(Math.abs(sx) * w, Math.abs(sy) * h, i % 5 === 0 ? 2 : 1.2, i % 5 === 0 ? 2 : 1.2); }
  /* safe-area margins (Dec 13): the obsidian bezel overlaps the recessed screen's edges, especially on the right when seen at an angle,
     so all text sits ~8% in from each side (84 px on the 1024-wide logical canvas) and nothing is clipped under the frame. */
  const ML = 84, MR = w - 84;
  g.textBaseline = "middle"; g.textAlign = "left";
  g.fillStyle = "rgba(232,197,106,0.14)"; g.fillRect(0, 0, w, 66);
  g.fillStyle = "#e8c56a"; g.fillRect(0, 66, w, 2);
  g.fillStyle = "#e8c56a"; g.font = "700 25px Georgia, serif"; g.fillText("UNIVERSE \u00b7 LIVE WEB SEARCH", ML, 34);
  if (!c) { g.fillStyle = "#cbb3ff"; g.font = "600 30px Georgia, serif"; g.fillText("Ask Sage to search the web.", ML, 120); g.restore(); return false; }
  g.textAlign = "right"; g.fillStyle = "#b7a06a"; g.font = "500 18px ui-monospace, monospace";
  g.fillText(c.source ? "via " + c.source : "", MR, 34); g.textAlign = "left";
  /* the query */
  g.font = "700 38px Georgia, serif"; g.fillStyle = "#fff6dc";
  const ql = wrapLines(g, "\u201c" + c.query + "\u201d", MR - ML, 2); let y = 108;
  for (const l of ql) { g.fillText(l, ML, y); y += 44; }
  y = Math.max(y + 2, 150);
  g.fillStyle = "rgba(232,197,106,0.35)"; g.fillRect(ML, y - 12, MR - ML, 1.5);
  /* results */
  const rows = c.results.slice(0, MAX_SHOWN), rowH = (548 - y) / Math.max(rows.length, 1) > 98 ? 98 : (548 - y) / Math.max(rows.length, 1);
  rows.forEach((r, i) => {
    const ry = y + 4 + i * rowH;
    g.font = "600 17px ui-monospace, monospace"; const dom = fit(g, r.domain, 250), dw = g.measureText(dom).width + 20;
    g.fillStyle = "rgba(232,197,106,0.16)"; g.fillRect(ML, ry + 6, dw, 26); g.strokeStyle = "#e8c56a"; g.lineWidth = 1.2; g.strokeRect(ML + 0.5, ry + 6.5, dw, 26);
    g.fillStyle = "#f2dc9c"; g.fillText(dom, ML + 10, ry + 20);
    g.font = "700 25px Georgia, serif"; g.fillStyle = "#f3ecff"; g.fillText(fit(g, r.title, MR - ML - dw - 18), ML + dw + 14, ry + 20);
    g.font = "400 20px system-ui, sans-serif"; g.fillStyle = "#c9bde6"; g.fillText(fit(g, r.snippet, MR - ML - 14), ML + 12, ry + 52);
  });
  /* footer */
  g.fillStyle = "rgba(232,197,106,0.5)"; g.fillRect(ML, h - 52, MR - ML, 1.5);
  g.fillStyle = "#b7a06a"; g.font = "500 19px system-ui, sans-serif"; g.textAlign = "left";
  g.fillText(c.searched_at ? formatLocalTime(c.searched_at, o.locale, o.timeZone) : "", ML, h - 26);
  g.textAlign = "right"; g.fillStyle = "#e8c56a"; g.fillText("Click portal to open links", MR, h - 26); g.textAlign = "left";
  g.restore(); return true;
}
