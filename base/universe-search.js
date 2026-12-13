/* Sage Web Search -> THE UNIVERSE screen (2026-12-13, Jacob: "the last internet web search is always showing on the universe screen").
   Owns the page's copy of the last search, talks to the auth Worker, and tells everything else:
     GET  https://auth.cloverkingdom.net/api/universe/last-search   on page load (public: every visitor sees the last search on the wall)
     POST https://auth.cloverkingdom.net/api/universe/search        { query, source } when Sage (or the portal's search box) runs one
   Hooks:  window.updateUniverseScreen(search, { pulse })  -> validates, stores, and fires window "ckw:universe-search" { search, pulse }
           window.ckwUniverseSearch = { get(), run(query, source), update(search, opts), load() }
   Listeners: sage-universe.js (the 3D wall + glow pulse), sage-portal.js (the portal modal), base.js (Sage's chat answer). */
import { cleanSearch, SEARCH_ERRORS, searchIntent, sageSearchLine } from "./universe-search-core.js?v=1";

const AUTH = "https://auth.cloverkingdom.net";
let last = null;

function emit(pulse) { try { window.dispatchEvent(new CustomEvent("ckw:universe-search", { detail: { search: last, pulse: !!pulse } })); } catch (_) {} }

export function get() { return last ? { ...last, results: last.results.map((r) => ({ ...r })) } : null; }

/* show a search on the 3D wall and in the portal. Anything that does not validate changes nothing. */
export function update(search, opts) {
  const c = cleanSearch(search); if (!c) return null;
  last = c;
  try { window.__CKW_LAST_SEARCH = c; } catch (_) {}
  emit(!opts || opts.pulse !== false);
  return get();
}

/* -> { ok:true, search } | { ok:false, error } . A successful search is shown on the wall right away (with a pulse). */
export async function run(query, source) {
  const q = String(query == null ? "" : query).trim();
  if (q.length < 2) return { ok: false, error: "query_required" };
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
  try {
    const r = await fetch(AUTH + "/api/universe/search", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q.slice(0, 200), source: source === "portal" ? "portal" : "sage" }), signal: ctl ? ctl.signal : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    if (!r.ok || !j || !j.ok) { const e = j && typeof j.error === "string" && SEARCH_ERRORS[j.error] ? j.error : (r.status === 429 ? "rate_limited" : "universe_unavailable"); return { ok: false, error: e, status: r.status }; }
    const shown = update(j.search, { pulse: true });
    return shown ? { ok: true, search: shown } : { ok: false, error: "search_unavailable" };
  } catch (_) { return { ok: false, error: "network" }; }
  finally { if (t) clearTimeout(t); }
}

/* the wall on page load: whatever search is stored, without a pulse */
export async function load() {
  try {
    const r = await fetch(AUTH + "/api/universe/last-search", { credentials: "include", cache: "no-store" });
    if (!r.ok) return null;
    const j = await r.json();
    return j && j.ok && j.search ? update(j.search, { pulse: false }) : null;
  } catch (_) { return null; }
}

const api = { get, run, update, load, intent: searchIntent, line: sageSearchLine, errors: SEARCH_ERRORS };
try {
  window.ckwUniverseSearch = api;
  window.updateUniverseScreen = (s, o) => update(s, o);
  window.dispatchEvent(new CustomEvent("ckw:universe-search-ready"));
  load();
} catch (_) {}
export default api;
