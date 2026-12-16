/* Sage Web Search -> THE UNIVERSE screen (2026-12-13). PRIVATE INSTANCE (Jacob, Dec 13 9:22 AM CT): every load/refresh starts as the
   clean purple portal with nothing searched; the screen only changes when THIS visitor talks to Sage (or uses the portal search box)
   in this browser tab. Nothing is loaded from a shared global search on page load.
   Owns the page's copy of this visitor's last search, talks to the auth Worker, and tells everything else:
     POST https://auth.cloverkingdom.net/api/universe/search        { query, source } when Sage (or the portal's search box) runs one
   Hooks:  window.updateUniverseScreen(search, { pulse })  -> validates, stores, and fires window "ckw:universe-search" { search, pulse }
           window.ckwUniverseSearch = { get(), run(query, source), update(search, opts), load() }
   Listeners: sage-universe.js (the 3D wall + glow pulse), sage-portal.js (the portal modal), base.js (Sage's chat answer). */
import { cleanSearch, SEARCH_ERRORS, searchIntent, sageSearchLine } from "./universe-search-core.js?v=2";

const AUTH = "https://auth.cloverkingdom.net";
let last = null;

function emit(pulse, source) { try { window.dispatchEvent(new CustomEvent("ckw:universe-search", { detail: { search: last, pulse: !!pulse, source: source || "" } })); } catch (_) {} }

/* Kingdom intel first, in this tab, then the internet search below. The hook is optional and local. */
async function kingdomFirst(query) {
  let notes = [];
  try {
    const hook = window.ckwKingdomIntel;
    if (hook && hook.ready && typeof hook.ready.then === "function") await hook.ready;
    if (hook && typeof hook.match === "function") {
      const m = hook.match(query);
      if (Array.isArray(m)) notes = m.filter((x) => typeof x === "string").slice(0, 3);
    }
  } catch (_) { notes = []; }
  try { window.dispatchEvent(new CustomEvent("ckw:kingdom-intel", { detail: { query: String(query).slice(0, 200), notes } })); } catch (_) {}
}

export function get() { return last ? { ...last, results: last.results.map((r) => ({ ...r })) } : null; }

/* show a search on the 3D wall and in the portal. Anything that does not validate changes nothing. */
export function update(search, opts) {
  const c = cleanSearch(search); if (!c) return null;
  last = c;
  try { window.__CKW_LAST_SEARCH = c; } catch (_) {}
  emit(!opts || opts.pulse !== false, opts && opts.source);
  return get();
}

/* -> { ok:true, search } | { ok:false, error } . A successful search is shown on the wall right away (with a pulse). */
export async function run(query, source) {
  const q = String(query == null ? "" : query).trim();
  if (q.length < 2) return { ok: false, error: "query_required" };
  await kingdomFirst(q);
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
  const posted = source === "portal" || source === "purchase" ? "portal" : "sage";
  const heard = source === "purchase" ? "purchase" : posted;
  try {
    const r = await fetch(AUTH + "/api/universe/search", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ query: q.slice(0, 200), source: posted }), signal: ctl ? ctl.signal : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    if (!r.ok || !j || !j.ok) { const e = j && typeof j.error === "string" && SEARCH_ERRORS[j.error] ? j.error : (r.status === 429 ? "rate_limited" : "universe_unavailable"); return { ok: false, error: e, status: r.status }; }
    const shown = update(j.search, { pulse: true, source: heard });
    return shown ? { ok: true, search: shown } : { ok: false, error: "search_unavailable" };
  } catch (_) { return { ok: false, error: "network" }; }
  finally { if (t) clearTimeout(t); }
}

/* PRIVATE INSTANCE: never hydrate a stored/global search. Kept as a no-op hook so older callers stay safe; always resolves null. */
export async function load() { return null; }

const api = { get, run, update, load, intent: searchIntent, line: sageSearchLine, errors: SEARCH_ERRORS };
try {
  window.ckwUniverseSearch = api;
  window.updateUniverseScreen = (s, o) => update(s, o);
  window.dispatchEvent(new CustomEvent("ckw:universe-search-ready"));
  /* no load() on page start: the UNIVERSE portal always opens as the clean purple portal */
} catch (_) {}
export default api;
