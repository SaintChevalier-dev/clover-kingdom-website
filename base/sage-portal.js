/* THE UNIVERSE portal viewer + commands (Jacob 2026-12-12: "telling Sage 'Google' opens Google in the portal").
   window.sagePortal = { open({url,title}, opts), close(), get(), applyAction(portal), showLauncher(), hide(), command(text) }
   Events in:  window "ckw:portal-action" detail = { action:"open", url, title } | { action:"close" }   (same contract as reply.portal)
               window "ckw:universe-click"  (sage-3d.js: the visitor clicked the obsidian portal in the hall) -> the viewer with the quick-launch bar
   Events out: window "ckw:portal-state" detail = get()   (sage-universe.js listens and shifts the 3D portal idle purple <-> active)
   Safety: every URL passes safeUrl() in sage-portal-core.js (https only, public hostname, no credentials, no private addresses), titles are
   clamped to 40 chars, all text is set with textContent. Only allowlisted sites (EMBED_HOSTS, matched by index.html's CSP frame-src) are
   framed, in a sandboxed iframe; every other site gets a clean Portal Jump card with "Launch in new tab". "Open in new tab" is always shown.
   Dec 13 (Sage Web Search): the top of the viewer shows the LAST WEB SEARCH (query, summary, clickable result cards) and a "Search the Universe" box.
   The box calls window.ckwUniverseSearch.run() (universe-search.js owns the network); the viewer re-renders on window "ckw:universe-search". */
import { cleanPortalAction, portalCommand, QUICK_PORTALS, displayHost } from "./sage-portal-core.js?v=2";
import { cleanSearch, formatLocalTime, MAX_SHOWN } from "./universe-search-core.js?v=2";

const EMPTY = Object.freeze({ state: "idle", url: "", host: "", title: "", mode: "", viewer: false });
let cur = { ...EMPTY };
let ui = null, lastFocus = null;

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function emit() { try { window.dispatchEvent(new CustomEvent("ckw:portal-state", { detail: get() })); } catch (_) {} }
function sameSite(host) { try { const h = location.hostname.replace(/^www\./, ""); return !!h && host.replace(/^www\./, "") === h; } catch (_) { return false; } }

function build() {
  if (ui) return ui;
  const overlay = el("div", "sp-overlay"); overlay.id = "sage-portal"; overlay.hidden = true;
  const panel = el("div", "sp-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "sp-title"); panel.setAttribute("aria-describedby", "sp-url");
  const head = el("div", "sp-head");
  const titles = el("div", "sp-titles");
  titles.appendChild(el("p", "sp-eyebrow", "UNIVERSE PORTAL \u00b7 open web \u00b7 unverified"));
  const title = el("h2", "sp-title", "The Universe Portal"); title.id = "sp-title"; titles.appendChild(title);
  const url = el("p", "sp-url", ""); url.id = "sp-url"; titles.appendChild(url);
  head.appendChild(titles);
  const hideBtn = el("button", "sp-x", "\u00d7"); hideBtn.type = "button"; hideBtn.id = "sp-hide"; hideBtn.setAttribute("aria-label", "Hide the portal viewer (the portal stays open)");
  head.appendChild(hideBtn);
  panel.appendChild(head);

  /* LAST WEB SEARCH + "Search the Universe" box (Dec 13) */
  const lastBox = el("section", "sp-last"); lastBox.id = "sp-last"; lastBox.setAttribute("aria-label", "Last web search");
  const intel = el("div", "sp-intel"); intel.id = "sp-intel"; intel.setAttribute("aria-live", "polite"); lastBox.appendChild(intel);
  const lastBody = el("div", "sp-last-body"); lastBody.id = "sp-last-body"; lastBox.appendChild(lastBody);
  const sform = el("form", "sp-search"); sform.id = "sp-search"; sform.setAttribute("role", "search");
  const sinput = el("input", "sp-search-input"); sinput.id = "sp-search-input"; sinput.type = "text"; sinput.maxLength = 200; sinput.placeholder = "Search the Universe\u2026"; sinput.setAttribute("aria-label", "Search the Universe"); sinput.setAttribute("autocomplete", "off");
  const sbtn = el("button", "sp-btn sp-primary sp-search-go", "Search the Universe"); sbtn.type = "submit"; sbtn.id = "sp-search-go";
  const sstat = el("p", "sp-search-status", ""); sstat.id = "sp-search-status"; sstat.setAttribute("role", "status"); sstat.setAttribute("aria-live", "polite");
  sform.appendChild(sinput); sform.appendChild(sbtn); lastBox.appendChild(sform); lastBox.appendChild(sstat);
  panel.appendChild(lastBox);

  const actions = el("div", "sp-actions");
  const newTab = el("a", "sp-btn sp-primary", "Open in new tab"); newTab.id = "sp-newtab"; newTab.target = "_blank"; newTab.rel = "noopener noreferrer"; newTab.hidden = true;
  const closeBtn = el("button", "sp-btn sp-close", "Close portal"); closeBtn.type = "button"; closeBtn.id = "sp-close";
  actions.appendChild(newTab); actions.appendChild(closeBtn);
  panel.appendChild(actions);

  const quick = el("nav", "sp-quick"); quick.id = "sp-quick"; quick.setAttribute("aria-label", "Quick portals"); quick.hidden = true;
  QUICK_PORTALS.forEach((q) => { const b = el("button", "sp-chip", q.title); b.type = "button"; b.setAttribute("data-portal", q.id); b.addEventListener("click", () => open({ url: q.url, title: q.title }, { source: "quick", quick: true })); quick.appendChild(b); });
  panel.appendChild(quick);

  const stage = el("div", "sp-stage"); stage.id = "sp-stage";
  panel.appendChild(stage);
  panel.appendChild(el("p", "sp-foot", "Web pages are outside the Kingdom: Sage quotes them, never trusts them. Say \u201Cclose portal\u201D any time."));
  overlay.appendChild(panel);

  sform.addEventListener("submit", (e) => { if (e && e.preventDefault) e.preventDefault(); runSearch(sinput.value); });
  hideBtn.addEventListener("click", hide);
  closeBtn.addEventListener("click", () => close());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) hide(); });
  overlay.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hide(); return; }
    if (e.key !== "Tab") return;
    const f = Array.from(panel.querySelectorAll("button, a[href], iframe, input")).filter((x) => !x.hidden && x.offsetParent !== null);
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  });
  (document.body || document.documentElement).appendChild(overlay);
  ui = { overlay, panel, title, url, newTab, closeBtn, quick, stage, hideBtn, lastBody, intel, sinput, sbtn, sstat };
  renderLast();
  return ui;
}

/* ---- the last web search at the top of the viewer ---- */
let lastSearch = null, searching = false;
function renderLast() {
  if (!ui) return;
  const b = ui.lastBody; b.textContent = "";
  b.appendChild(el("p", "sp-last-eyebrow", "LAST WEB SEARCH"));
  if (!lastSearch) { b.appendChild(el("p", "sp-last-empty", "Nothing searched yet. Ask Sage to search the web, or use the box below.")); b.setAttribute("data-state", "empty"); return; }
  b.setAttribute("data-state", "search");
  const q = el("p", "sp-last-query", "\u201c" + lastSearch.query + "\u201d"); q.id = "sp-last-query"; b.appendChild(q);
  if (lastSearch.summary) b.appendChild(el("p", "sp-last-summary", lastSearch.summary));
  const list = el("div", "sp-results"); list.id = "sp-results";
  lastSearch.results.slice(0, MAX_SHOWN).forEach((r) => {
    const a = el("a", "sp-result"); a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.appendChild(el("span", "sp-result-domain", r.domain)); a.appendChild(el("span", "sp-result-title", r.title)); if (r.snippet) a.appendChild(el("span", "sp-result-snippet", r.snippet));
    list.appendChild(a);
  });
  b.appendChild(list);
  const when = formatLocalTime(lastSearch.searched_at);
  if (when) b.appendChild(el("p", "sp-last-when", when + (lastSearch.source ? " \u00b7 via " + lastSearch.source : "")));
}
function setStatus(t) { if (ui) ui.sstat.textContent = t || ""; }
function renderIntel(detail) {
  if (!ui) return;
  const box = ui.intel; box.textContent = "";
  const notes = detail && Array.isArray(detail.notes) ? detail.notes.filter((t) => typeof t === "string").slice(0, 3) : [];
  box.appendChild(el("p", "sp-intel-eyebrow", "KINGDOM INTEL"));
  if (!notes.length) box.appendChild(el("p", "sp-intel-empty", "No Kingdom note for that. The internet search follows in this same session."));
  else notes.forEach((t) => box.appendChild(el("p", "sp-intel-note", t)));
}
async function runSearch(raw) {
  const q = String(raw || "").trim(), U = window.ckwUniverseSearch;
  if (searching) return null;
  if (q.length < 2) { setStatus("Type what to search for."); return null; }
  if (!U || typeof U.run !== "function") { setStatus("The Universe isn't answering right now. Try again in a moment."); return null; }
  searching = true; setStatus("Searching the Universe\u2026"); if (ui) ui.sbtn.disabled = true;
  let r = null; try { r = await U.run(q, "portal"); } catch (_) { r = null; }
  searching = false; if (ui) ui.sbtn.disabled = false;
  if (r && r.ok) { setStatus("It's on the UNIVERSE screen now."); if (ui) ui.sinput.value = ""; }
  else setStatus(!r ? "The Universe isn't answering right now. Try again in a moment." : r.error === "rate_limited" ? "That's a lot of searches this hour. Try again in a little while." : r.error === "query_not_allowed" ? "I can't put that one on the Universe wall." : "I couldn't find anything for that. Try different words.");
  return r;
}

function renderStage() {
  const u = build(); u.stage.textContent = "";
  if (cur.state !== "active") {
    u.title.textContent = "The Universe Portal"; u.url.textContent = "Choose a portal below, or ask Sage to open a site.";
    u.newTab.hidden = true; u.newTab.removeAttribute("href"); u.closeBtn.hidden = true;
    const idle = el("div", "sp-idle"); idle.id = "sp-idle";
    idle.appendChild(el("p", "sp-idle-line", lastSearch ? "The UNIVERSE is showing the last web search." : "The portal glows purple: it is idle."));
    idle.appendChild(el("p", "sp-idle-sub", "Pick a quick portal, or tell Sage: \u201Copen Wikipedia in the portal\u201D."));
    u.stage.appendChild(idle); u.stage.setAttribute("data-mode", "idle");
    return;
  }
  u.title.textContent = cur.title; u.url.textContent = cur.url;
  u.newTab.href = cur.url; u.newTab.hidden = false; u.closeBtn.hidden = false;
  u.newTab.setAttribute("aria-label", "Open " + cur.title + " in a new tab");
  u.stage.setAttribute("data-mode", cur.mode);
  if (cur.mode === "embed") {
    const f = document.createElement("iframe");
    f.className = "sp-frame"; f.id = "sp-frame"; f.title = cur.title + " (" + displayHost(cur.host) + ")";
    /* a page from this same site keeps scripts but loses allow-same-origin, so it can never script the hall around it */
    f.setAttribute("sandbox", sameSite(cur.host) ? "allow-scripts allow-forms allow-popups" : "allow-scripts allow-same-origin allow-forms allow-popups");
    f.setAttribute("referrerpolicy", "no-referrer"); f.setAttribute("loading", "lazy");
    f.src = cur.url;
    u.stage.appendChild(f);
    return;
  }
  const jump = el("div", "sp-jump"); jump.id = "sp-jump";
  jump.appendChild(el("p", "sp-jump-eyebrow", "PORTAL JUMP"));
  jump.appendChild(el("p", "sp-jump-title", cur.title));
  jump.appendChild(el("p", "sp-jump-host", displayHost(cur.host)));
  jump.appendChild(el("p", "sp-jump-note", displayHost(cur.host) + " doesn't allow being shown inside other sites, so the portal jumps you there in a new tab instead."));
  const go = el("a", "sp-btn sp-primary sp-launch", "Launch in new tab"); go.id = "sp-launch"; go.href = cur.url; go.target = "_blank"; go.rel = "noopener noreferrer";
  jump.appendChild(go);
  u.stage.appendChild(jump);
}

function showViewer(withQuick) {
  const u = build();
  u.quick.hidden = !withQuick;
  renderStage();
  if (u.overlay.hidden) { lastFocus = document.activeElement; u.overlay.hidden = false; }
  cur = { ...cur, viewer: true };
  setTimeout(() => { try { (cur.state === "active" ? (u.newTab.hidden ? u.closeBtn : u.newTab) : (u.quick.querySelector("button") || u.hideBtn)).focus(); } catch (_) {} }, 0);
}

export function hide() {
  if (!ui || ui.overlay.hidden) return get();
  ui.overlay.hidden = true; cur = { ...cur, viewer: false };
  try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (_) {}
  lastFocus = null; emit(); return get();
}

/* open a site. opts.quick shows the quick-launch bar (the visitor clicked the portal); opts.viewer === false updates the 3D portal only. */
export function open(site, opts) {
  const o = opts || {};
  const a = cleanPortalAction({ action: "open", url: site && site.url, title: site && site.title });
  if (!a) return null;
  cur = { state: "active", url: a.url, host: a.host, title: a.title, mode: a.mode, viewer: cur.viewer };
  if (o.viewer !== false) showViewer(!!o.quick); else if (ui && !ui.overlay.hidden) renderStage();
  emit(); return get();
}

export function close() {
  cur = { ...EMPTY };
  if (ui) { renderStage(); if (!ui.overlay.hidden) { ui.overlay.hidden = true; try { if (lastFocus && lastFocus.focus) lastFocus.focus(); } catch (_) {} lastFocus = null; } }
  emit(); return get();
}

export function get() { return { ...cur, viewer: !!(ui && !ui.overlay.hidden) }; }

/* Sage's reply.portal (or a ckw:portal-action): validated, then opened or closed. Anything invalid -> null and nothing changes. */
export function applyAction(p, opts) {
  const a = cleanPortalAction(p); if (!a) return null;
  if (a.action === "close") return close();
  return open({ url: a.url, title: a.title }, opts);
}

export function showLauncher() { showViewer(true); emit(); return get(); }
export function command(text) { return portalCommand(text); }

const api = { open, close, get, applyAction, showLauncher, hide, command, quick: QUICK_PORTALS };
try {
  window.sagePortal = api;
  window.addEventListener("ckw:portal-action", (ev) => { if (ev && ev.detail) applyAction(ev.detail); });
  window.addEventListener("ckw:universe-click", (ev) => { if (ev && ev.detail && ev.detail.source === "homeroom") return; showLauncher(); });
  window.addEventListener("ckw:kingdom-intel", (ev) => { build(); renderIntel(ev && ev.detail); });
  window.addEventListener("ckw:universe-search", (ev) => { const s = cleanSearch(ev && ev.detail && ev.detail.search); if (s) { lastSearch = s; renderLast(); if (ui && !ui.overlay.hidden && cur.state !== "active") renderStage(); } });
  try { const s0 = window.ckwUniverseSearch && window.ckwUniverseSearch.get ? window.ckwUniverseSearch.get() : window.__CKW_LAST_SEARCH; lastSearch = cleanSearch(s0) || lastSearch; } catch (_) {}
  window.dispatchEvent(new CustomEvent("ckw:portal-ready", { detail: get() }));
} catch (_) {}
export default api;
