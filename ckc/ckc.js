/* CKC (Clover Kingdom Content) page behaviour, 2026-12-29.
   Tabs, card and picture lightbox, expandable character sheets. All text is set with textContent only. */
import { TABS, CARDS, QUEUED_CARDS, SHEETS, PICTURES, VIDEOS, SONGS, REPOS, POSTS } from "./ckc-data.js?v=1";

const $ = (id) => document.getElementById(id);
function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
function img(src, alt, cls, lazy) { const i = el("img", cls); i.src = src; i.alt = alt || ""; i.decoding = "async"; if (lazy !== false) i.loading = "lazy"; return i; }
function badge(kind, text) { return el("span", "ckc-badge is-" + kind, text); }

/* ---------- tabs ---------- */
const TAB_IDS = TABS.map((t) => t.id);
let current = "cards";
function buildTabs() {
  const list = $("ckc-tabs");
  TABS.forEach((t) => {
    const b = el("button", "ckc-tab", t.label); b.type = "button"; b.id = "ckc-tab-" + t.id;
    b.setAttribute("role", "tab"); b.setAttribute("aria-controls", "ckc-panel-" + t.id); b.setAttribute("data-tab", t.id);
    b.addEventListener("click", () => showTab(t.id, true));
    b.addEventListener("keydown", (e) => {
      const i = TAB_IDS.indexOf(current);
      let n = -1;
      if (e.key === "ArrowRight") n = (i + 1) % TAB_IDS.length;
      else if (e.key === "ArrowLeft") n = (i - 1 + TAB_IDS.length) % TAB_IDS.length;
      else if (e.key === "Home") n = 0;
      else if (e.key === "End") n = TAB_IDS.length - 1;
      if (n >= 0) { e.preventDefault(); showTab(TAB_IDS[n], true); const nb = $("ckc-tab-" + TAB_IDS[n]); if (nb) nb.focus(); }
    });
    list.appendChild(b);
  });
}
function showTab(id, push) {
  const tab = TAB_IDS.includes(id) ? id : "cards"; current = tab;
  TAB_IDS.forEach((t) => {
    const b = $("ckc-tab-" + t), p = $("ckc-panel-" + t), on = t === tab;
    if (b) { b.setAttribute("aria-selected", on ? "true" : "false"); b.tabIndex = on ? 0 : -1; }
    if (p) p.hidden = !on;
  });
  if (push) { try { history.replaceState(null, "", "#" + tab); } catch (_) {} }
}
function tabFromHash() { return (location.hash || "").replace(/^#/, "").split(/[?&]/)[0]; }

/* ---------- lightbox (cards and pictures) ---------- */
let lbItems = [], lbIndex = 0, lbReturn = null;
function openLightbox(items, index, opener) {
  lbItems = items; lbIndex = index; lbReturn = opener || null;
  paintLightbox();
  const d = $("ckc-lightbox");
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
  $("ckc-lb-close").focus();
}
function paintLightbox() {
  const it = lbItems[lbIndex]; if (!it) return;
  const im = $("ckc-lb-img"); im.src = it.src; im.alt = it.alt || "";
  $("ckc-lb-title").textContent = it.title || "";
  const meta = $("ckc-lb-meta"); meta.textContent = "";
  if (it.badge) meta.appendChild(badge(it.badgeKind || "review", it.badge));
  if (it.note) meta.appendChild(el("p", "", it.note));
  if (it.sub) meta.appendChild(el("p", "", it.sub));
  const many = lbItems.length > 1;
  $("ckc-lb-prev").hidden = !many; $("ckc-lb-next").hidden = !many;
}
function stepLightbox(dir) { if (lbItems.length < 2) return; lbIndex = (lbIndex + dir + lbItems.length) % lbItems.length; paintLightbox(); }
function closeDialog(d) { if (typeof d.close === "function") d.close(); else d.removeAttribute("open"); }

const cardLbItems = CARDS.map((c) => ({ src: c.img, alt: c.alt, title: c.number + " \u00b7 " + c.name, sub: c.subtitle, badge: c.status === "approved" ? "Approved" : "Awaiting look", badgeKind: c.status, note: c.statusText }));
const picLbItems = PICTURES.map((p) => ({ src: p.src, alt: p.alt, title: p.title }));

/* ---------- trading cards ---------- */
function renderCards() {
  const ul = $("ckc-cards");
  CARDS.forEach((c, i) => {
    const li = el("li", "ckc-tile"); li.setAttribute("data-card", c.id);
    const b = el("button", "ckc-tile-btn"); b.type = "button"; b.setAttribute("aria-label", "Inspect card " + c.number + " " + c.name + (c.subtitle ? ", " + c.subtitle : ""));
    b.appendChild(img(c.thumb, c.alt, "ckc-card-img"));
    b.addEventListener("click", () => openLightbox(cardLbItems, i, b));
    li.appendChild(b);
    const body = el("div", "ckc-tile-body");
    body.appendChild(el("p", "ckc-num", "CARD " + c.number));
    body.appendChild(el("p", "ckc-name", c.name));
    body.appendChild(el("p", "ckc-sub", c.subtitle));
    body.appendChild(badge(c.status, c.status === "approved" ? "Approved" : "Awaiting look"));
    body.appendChild(el("p", "ckc-status", c.statusText));
    li.appendChild(body);
    ul.appendChild(li);
  });
  QUEUED_CARDS.forEach((q) => {
    const li = el("li", "ckc-tile ckc-queued"); li.setAttribute("data-card-queued", q.name);
    li.appendChild(el("p", "ckc-queued-mark", "\u2726"));
    li.appendChild(el("p", "ckc-name", q.name));
    li.appendChild(badge("queued", "Card art queued"));
    li.appendChild(el("p", "ckc-status", q.note));
    ul.appendChild(li);
  });
}

/* ---------- character sheets ---------- */
function portraitBlock(s, cls) {
  const box = el("div", cls || "ckc-portrait");
  if (s.portrait) box.appendChild(img(s.portrait, s.portraitAlt));
  else {
    box.classList.add("is-empty");
    const e = el("div", "ckc-portrait-empty");
    const seal = img("/images/logo-crimson-seal-144.png", ""); seal.width = 64; seal.height = 64; e.appendChild(seal);
    e.appendChild(el("p", "", "No separate portrait saved yet"));
    box.appendChild(e);
  }
  return box;
}
function renderSheets() {
  const ul = $("ckc-sheets");
  SHEETS.forEach((s) => {
    const li = el("li", "ckc-tile"); li.setAttribute("data-sheet", s.id);
    const b = el("button", "ckc-sheet-btn"); b.type = "button"; b.setAttribute("aria-label", "Open the " + s.name + " character sheet");
    b.appendChild(portraitBlock(s));
    const body = el("div", "ckc-tile-body");
    body.appendChild(el("p", "ckc-name", s.title));
    body.appendChild(badge(s.look, s.look === "locked" ? "Look locked" : "Look open"));
    body.appendChild(el("p", "ckc-status", s.lookText));
    body.appendChild(el("p", "ckc-sub", s.role));
    body.appendChild(el("p", "ckc-open-hint", "Open character sheet \u2192"));
    b.appendChild(body);
    b.addEventListener("click", () => openSheet(s, b));
    li.appendChild(b);
    ul.appendChild(li);
  });
}
let svReturn = null;
function openSheet(s, opener) {
  svReturn = opener || null;
  $("ckc-sv-title").textContent = s.title + " \u00b7 character sheet";
  const body = $("ckc-sv-body"); body.textContent = "";
  body.appendChild(portraitBlock(s, "ckc-sv-art"));
  const info = el("div", "ckc-sv-info");
  info.appendChild(el("p", "ckc-sv-kicker", "SI archetype"));
  info.appendChild(badge(s.look, s.look === "locked" ? "Look locked" : "Look open"));
  info.appendChild(el("p", "ckc-status", s.lookText));
  info.appendChild(el("h3", "", "Lane"));
  info.appendChild(el("p", "", s.role));
  if (s.realm) { info.appendChild(el("h3", "", "Realm")); info.appendChild(el("p", "", s.realm)); }
  info.appendChild(el("h3", "", "Look"));
  const ul = el("ul");
  (s.lookDetails || []).forEach((d) => ul.appendChild(el("li", "", d)));
  info.appendChild(ul);
  info.appendChild(el("h3", "", "Trading cards"));
  const cards = (s.cards || []).map((id) => CARDS.find((c) => c.id === id)).filter(Boolean);
  if (!cards.length) info.appendChild(el("p", "ckc-status", "No trading card art yet: card art queued next."));
  else {
    const row = el("div", "ckc-sv-cards");
    cards.forEach((c) => {
      const cb = el("button", "ckc-sv-card"); cb.type = "button"; cb.setAttribute("aria-label", "Inspect card " + c.number + " " + c.name);
      cb.appendChild(img(c.thumb, c.alt));
      cb.appendChild(el("span", "", c.number + (c.subtitle.match(/v\d/) ? " " + c.subtitle.match(/v\d/)[0] : "")));
      cb.addEventListener("click", () => { closeDialog($("ckc-sheetview")); openLightbox(cardLbItems, CARDS.indexOf(c), opener); });
      row.appendChild(cb);
    });
    info.appendChild(row);
  }
  body.appendChild(info);
  const d = $("ckc-sheetview");
  if (typeof d.showModal === "function") d.showModal(); else d.setAttribute("open", "");
  $("ckc-sv-close").focus();
}

/* ---------- pictures, videos, songs, repos, posts ---------- */
function renderPictures() {
  const ul = $("ckc-pictures");
  PICTURES.forEach((p, i) => {
    const li = el("li", "ckc-tile");
    const b = el("button", "ckc-pic-btn"); b.type = "button"; b.setAttribute("aria-label", "View picture: " + p.title);
    b.appendChild(img(p.src, p.alt, "ckc-pic-img"));
    b.addEventListener("click", () => openLightbox(picLbItems, i, b));
    li.appendChild(b);
    li.appendChild(el("p", "ckc-pic-title", p.title));
    ul.appendChild(li);
  });
}
function emptyState(host, title, text) { const e = el("p", "ckc-empty"); e.appendChild(el("strong", "", title)); e.appendChild(document.createTextNode(text)); host.appendChild(e); }
function renderVideos() {
  const ul = $("ckc-videos");
  if (!VIDEOS.length) { emptyState(ul, "Ready for next approved drop", "No Kingdom video is published here yet."); return; }
  VIDEOS.forEach((v) => {
    const li = el("li", "ckc-tile"); li.classList.add("ckc-video-tile");
    const vid = el("video", "ckc-video"); vid.controls = true; vid.preload = "metadata"; vid.playsInline = true; if (v.poster) vid.poster = v.poster;
    const src = el("source"); src.src = v.src; src.type = "video/mp4"; vid.appendChild(src);
    vid.setAttribute("aria-label", v.title);
    li.appendChild(vid);
    li.appendChild(el("p", "ckc-video-title", v.title));
    li.appendChild(el("p", "ckc-video-note", v.note));
    ul.appendChild(li);
  });
}
function renderSongs() {
  const host = $("ckc-songs");
  if (!SONGS.length) { emptyState(host, "Ready for next approved drop", "No Kingdom song is published here yet."); return; }
}
function renderRepos() {
  const ul = $("ckc-repos");
  REPOS.forEach((r) => {
    const li = el("li", "ckc-item");
    const a = el("a", "ckc-item-name", r.name); a.href = r.url; a.target = "_blank"; a.rel = "noopener noreferrer";
    li.appendChild(a);
    li.appendChild(el("p", "ckc-item-text", r.description));
    li.appendChild(el("p", "ckc-item-url", r.url.replace(/^https:\/\//, "")));
    ul.appendChild(li);
  });
}
function renderPosts() {
  const ul = $("ckc-posts");
  if (!POSTS.length) { emptyState(ul, "Ready for next approved drop", "No Kingdom post is published here yet."); return; }
  POSTS.forEach((p) => {
    const li = el("li", "ckc-item");
    li.appendChild(el("p", "ckc-item-date", p.date));
    li.appendChild(el("p", "ckc-item-name", p.title));
    li.appendChild(el("p", "ckc-item-text", p.text));
    ul.appendChild(li);
  });
}

/* ---------- wire up ---------- */
function init() {
  buildTabs();
  renderCards(); renderSheets(); renderPictures(); renderVideos(); renderSongs(); renderRepos(); renderPosts();
  showTab(tabFromHash() || "cards", false);
  window.addEventListener("hashchange", () => showTab(tabFromHash() || "cards", false));

  const lb = $("ckc-lightbox"), sv = $("ckc-sheetview");
  $("ckc-lb-close").addEventListener("click", () => closeDialog(lb));
  $("ckc-lb-prev").addEventListener("click", () => stepLightbox(-1));
  $("ckc-lb-next").addEventListener("click", () => stepLightbox(1));
  $("ckc-sv-close").addEventListener("click", () => closeDialog(sv));
  [lb, sv].forEach((d) => d.addEventListener("click", (e) => { if (e.target === d) closeDialog(d); }));
  lb.addEventListener("keydown", (e) => { if (e.key === "ArrowLeft") stepLightbox(-1); else if (e.key === "ArrowRight") stepLightbox(1); });
  lb.addEventListener("close", () => { if (lbReturn && lbReturn.focus) { try { lbReturn.focus(); } catch (_) {} } });
  sv.addEventListener("close", () => { if (svReturn && svReturn.focus) { try { svReturn.focus(); } catch (_) {} } });
  document.body.setAttribute("data-ckc-ready", "1");
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
