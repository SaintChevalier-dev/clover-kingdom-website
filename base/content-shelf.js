/* CLOVER KINGDOM CONTENT: the bookshelf's modal (2026-12-13). Opens when the visitor clicks the 3D bookshelf from anywhere in the room
   (sage-3d.js fires "ckw:content-click"; no walking up, no proximity), or when Sage opens it from chat:
     window.openContentShelf(tab?)   tab = "repos" | "socials" | "discord" | "posts"
     window.CKWContentShelf = { open(tab), close(), state(), data(), load() }
   Everything shown comes from /base/content-shelf.json, which must pass validateShelf() (the PUBLIC-SEAL check) or nothing is drawn.
   All text is set with textContent; every external link is target="_blank" rel="noopener noreferrer". */
import { TAB_IDS, TAB_LABELS, SHELF_TITLE, validateShelf, isPublicUrl } from "./content-shelf-core.js?v=6";

const DATA_URL = "/base/content-shelf.json?v=3";
const MEMBER_URL = "https://auth.cloverkingdom.net/api/content-shelf";
const REPO_URL = /^https:\/\/github\.com\/SaintChevalier-dev\/[A-Za-z0-9._-]+$/;
let ui = null, DATA = null, loading = null, loadError = "", cur = "repos", lastFocus = null;
let memberItems = [], memberNote = "";

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function link(href, label, cls) { const a = el("a", cls || "cs-link", label); a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }

function memberLikely(me) {
  const m = me || (typeof window !== "undefined" && window.CKW_ME) || null;
  if (!m || !m.signedIn) return false;
  return !!(m.isOwner || m.owner || m.libraryTier === "members" || m.membershipPaid || m.webverse || m.mode === "member");
}
function acceptMemberItem(it) {
  if (!it || typeof it.name !== "string" || typeof it.description !== "string" || typeof it.url !== "string") return false;
  const name = it.name.trim(), description = it.description.trim(), url = it.url.trim();
  if (!name || name.length > 80 || !description || description.length > 320) return false;
  if (!isPublicUrl(url) || !REPO_URL.test(url)) return false;
  if (/gcki|pcki/i.test(url) || /gcki|pcki/i.test(name)) return false;
  return true;
}
function viewData() {
  if (!DATA) return null;
  const items = DATA.tabs.repos.items.concat(memberItems);
  return { ...DATA, memberNote, tabs: { ...DATA.tabs, repos: { ...DATA.tabs.repos, items } } };
}
function loadPublic() {
  if (DATA) return Promise.resolve(DATA);
  if (loading) return loading;
  loading = fetch(DATA_URL, { credentials: "omit" }).then((r) => { if (!r.ok) throw new Error("http " + r.status); return r.json(); }).then((d) => {
    const v = validateShelf(d); if (!v.ok) throw new Error("shelf failed the public-seal check");
    DATA = d; loadError = ""; return d;
  }).catch((e) => { loadError = "The shelf couldn't load just now."; loading = null; return null; });
  return loading;
}
/* Member repos come only from the auth worker, and only when that response says tier "members". A guest never stores them. */
function loadMember() {
  if (!memberLikely()) { memberItems = []; memberNote = ""; return Promise.resolve(); }
  return fetch(MEMBER_URL, { credentials: "include", cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((body) => {
    if (!memberLikely()) { memberItems = []; memberNote = ""; return; }
    if (!body || body.tier !== "members" || !Array.isArray(body.items)) {
      memberItems = []; memberNote = "Member repos are unavailable."; return;
    }
    memberItems = body.items.filter(acceptMemberItem).map((it) => ({ name: it.name.trim(), description: it.description.trim(), url: it.url.trim(), member: true }));
    memberNote = memberItems.length ? "" : "Member repos are unavailable. Nothing extra is listed.";
  }).catch(() => { memberItems = []; memberNote = memberLikely() ? "Member repos are unavailable." : ""; });
}
function load() {
  return loadPublic().then((d) => loadMember().then(() => d ? viewData() : null));
}

function build() {
  if (ui) return ui;
  const overlay = el("div", "cs-overlay"); overlay.id = "content-shelf"; overlay.hidden = true;
  const panel = el("div", "cs-panel"); panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); panel.setAttribute("aria-labelledby", "cs-title");
  const head = el("div", "cs-head");
  const titles = el("div", "cs-titles");
  titles.appendChild(el("p", "cs-eyebrow", "THE KINGDOM'S OWN SHELF \u00b7 open to Guests"));
  const title = el("h2", "cs-title", SHELF_TITLE); title.id = "cs-title"; titles.appendChild(title);
  head.appendChild(titles);
  const x = el("button", "cs-x", "\u00d7"); x.type = "button"; x.id = "cs-close"; x.setAttribute("aria-label", "Close the Clover Kingdom Content shelf"); head.appendChild(x);
  panel.appendChild(head);
  const tabs = el("div", "cs-tabs"); tabs.setAttribute("role", "tablist"); tabs.id = "cs-tabs";
  TAB_IDS.forEach((id) => {
    const b = el("button", "cs-tab", TAB_LABELS[id]); b.type = "button"; b.id = "cs-tab-" + id; b.setAttribute("role", "tab"); b.setAttribute("data-tab", id); b.setAttribute("aria-selected", "false");
    b.addEventListener("click", () => show(id)); tabs.appendChild(b);
  });
  panel.appendChild(tabs);
  const body = el("div", "cs-body"); body.id = "cs-body"; body.setAttribute("role", "tabpanel"); panel.appendChild(body);
  const foot = el("div", "cs-foot");
  const ask = el("button", "cs-ask", "Ask Sage about this"); ask.type = "button"; ask.id = "cs-ask";
  const close = el("button", "cs-done", "Close"); close.type = "button"; close.id = "cs-done";
  foot.appendChild(ask); foot.appendChild(close); panel.appendChild(foot);
  overlay.appendChild(panel); document.body.appendChild(overlay);
  x.addEventListener("click", () => closeShelf()); close.addEventListener("click", () => closeShelf());
  overlay.addEventListener("click", (e) => { if (e.target === overlay) closeShelf(); });
  ask.addEventListener("click", askSage);
  ui = { overlay, panel, tabs, body, ask };
  return ui;
}

function renderItems(body, items, withDate) {
  const ul = el("ul", "cs-list");
  items.forEach((it) => {
    const li = el("li", "cs-item");
    if (it.url) li.appendChild(link(it.url, it.name || it.title, "cs-link cs-item-name")); else li.appendChild(el("p", "cs-item-name", it.name || it.title));
    if (withDate && it.date) li.appendChild(el("p", "cs-item-date", it.date));
    li.appendChild(el("p", "cs-item-text", it.description || it.text));
    if (it.url) li.appendChild(el("p", "cs-item-url", it.url.replace(/^https:\/\//, "")));
    ul.appendChild(li);
  });
  body.appendChild(ul);
}

function render(tab) {
  const u = build(), body = u.body; body.textContent = "";
  const view = viewData();
  if (!view) { body.appendChild(el("p", "cs-loading", loadError || "Opening the shelf\u2026")); return; }
  const t = view.tabs[tab];
  body.appendChild(el("h3", "cs-tab-title", t.title)); body.appendChild(el("p", "cs-intro", t.intro));
  if (tab === "repos") {
    const pub = t.items.filter((i) => !i.member), mem = t.items.filter((i) => i.member);
    renderItems(body, pub, false);
    if (mem.length) { body.appendChild(el("h3", "cs-tab-title", "Member repos")); renderItems(body, mem, false); }
    else if (view.memberNote) body.appendChild(el("p", "cs-intro", view.memberNote));
  } else if (tab === "socials") renderItems(body, t.items, false);
  else if (tab === "posts") renderItems(body, t.items.map((p) => ({ title: p.title, text: p.text, date: p.date, url: p.url })), true);
  else if (tab === "discord") {
    const ul = el("ul", "cs-list cs-steps");
    t.sections.forEach((s) => { const li = el("li", "cs-item"); li.appendChild(el("p", "cs-item-name", s.heading)); li.appendChild(el("p", "cs-item-text", s.text)); ul.appendChild(li); });
    body.appendChild(ul);
    const row = el("div", "cs-actions");
    (t.actions || []).forEach((a) => {
      if (a.url && isPublicUrl(a.url)) row.appendChild(link(a.url, a.label, "cs-btn"));
      else if (a.ask) { const b = el("button", "cs-btn", a.label); b.type = "button"; b.setAttribute("data-ask", a.ask); b.addEventListener("click", () => askSage(a.ask)); row.appendChild(b); }
    });
    body.appendChild(row);
  }
}

function show(tab) {
  const id = TAB_IDS.includes(tab) ? tab : "repos"; cur = id;
  const u = build();
  u.tabs.querySelectorAll("button").forEach((b) => { const on = b.getAttribute("data-tab") === id; b.setAttribute("aria-selected", on ? "true" : "false"); b.classList.toggle("is-active", on); });
  render(id);
  try { window.dispatchEvent(new CustomEvent("ckw:content-shelf", { detail: state() })); } catch (_) {}
  return state();
}

function open(tab) {
  const u = build(); lastFocus = document.activeElement || null;
  u.overlay.hidden = false; document.body.classList.add("cs-open");
  show(tab);
  load().then(() => { if (!u.overlay.hidden) show(cur); });
  const first = document.getElementById("cs-tab-" + cur); if (first && first.focus) first.focus();
  return state();
}
function closeShelf() {
  if (!ui) return state();
  ui.overlay.hidden = true; document.body.classList.remove("cs-open");
  if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (_) {} }
  try { window.dispatchEvent(new CustomEvent("ckw:content-shelf", { detail: state() })); } catch (_) {}
  return state();
}
function askSage(q) {
  const text = typeof q === "string" && q ? q : "Tell me about the " + (TAB_LABELS[cur] || "Clover Kingdom Content") + " shelf";
  closeShelf();
  try { if (window.CKWSageBook && window.CKWSageBook.open) window.CKWSageBook.open(); } catch (_) {}
  const input = document.getElementById("sage-input");
  if (input) { input.value = text; try { input.dispatchEvent(new Event("input", { bubbles: true })); } catch (_) {} if (input.focus) input.focus(); }
}
function state() { return { open: !!(ui && !ui.overlay.hidden), tab: cur, loaded: !!DATA }; }
function data() { return viewData(); }

const api = { open, close: closeShelf, state, data, load, show };
try {
  window.CKWContentShelf = api;
  window.openContentShelf = (tab) => open(tab);
  window.addEventListener("ckw:me", () => { load().then(() => { if (ui && !ui.overlay.hidden) show(cur); }); });
  window.addEventListener("ckw:content-click", () => open("repos"));
  window.addEventListener("ckw:content-open", (ev) => open(ev && ev.detail && ev.detail.tab));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && ui && !ui.overlay.hidden) { e.stopPropagation(); closeShelf(); } }, true);
  load(); /* warm the file so the first click paints at once */
} catch (_) {}
export { open, closeShelf as close, state, data, load };
