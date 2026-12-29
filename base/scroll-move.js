/* Movable open Scroll with snap-lock back to its default right-half position (Jacob 2026-12-29 9:53-9:56 AM CT).
   Wide screens only (the right-half layout, min-width 900px):
   - drag the open Scroll by its top wooden roller / top bar to move it anywhere, clamped inside the viewport;
   - snap/lock it back to the default right-half position with the dock button beside refresh + close,
     by double-clicking the top bar, or by letting go within ~36px of the default spot (magnetic snap);
   - a moved position is kept for this browser session only (sessionStorage), re-clamped on restore and resize.
   Untouched default: while the Scroll has never been moved, no inline style or class is added, so the CSS
   geometry from sage-book.css (and the 0cc1e99 fix) stays exactly as it was. Compact screens (<= 899px, where the
   Scroll is full width) and the closed floating book are not affected. */
(function () {
  "use strict";
  var scroll = document.getElementById("sage-scroll");
  if (!scroll) return;
  var book = document.getElementById("sage-book");
  var WIDE = window.matchMedia ? window.matchMedia("(min-width: 900px)") : { matches: true, addEventListener: function () {} };
  var POS_KEY = "ckw-sage-scroll-pos";
  var EDGE = 0, DRAG_PX = 4, SNAP_PX = 36, HEADER_PX = 44;
  var saved = load();
  var drag = null;
  var dockBtn = null;

  function vw() { return document.documentElement.clientWidth || window.innerWidth; }
  function vh() { return document.documentElement.clientHeight || window.innerHeight; }
  function isOpen() { return document.body.classList.contains("sage-open") && !scroll.hidden; }
  function active() { return WIDE.matches && isOpen(); }
  function load() {
    try {
      var v = JSON.parse(sessionStorage.getItem(POS_KEY) || "null");
      if (v && isFinite(v.left) && isFinite(v.top)) return { left: Number(v.left), top: Number(v.top) };
    } catch (_) {}
    return null;
  }
  function store() {
    try {
      if (saved) sessionStorage.setItem(POS_KEY, JSON.stringify({ left: Math.round(saved.left), top: Math.round(saved.top) }));
      else sessionStorage.removeItem(POS_KEY);
    } catch (_) {}
  }
  function clearInline() {
    ["left", "top", "right", "bottom", "width", "height", "transform"].forEach(function (p) { scroll.style.removeProperty(p); });
    if (!scroll.getAttribute("style")) scroll.removeAttribute("style");
  }
  /* Default geometry = whatever the CSS gives the open Scroll right now (measured with our inline overrides removed). */
  function defaultRect() {
    /* restore through the CSSOM (cssText): the site CSP (style-src 'self') blocks style attributes set via setAttribute */
    var keep = scroll.style.cssText;
    var moved = scroll.classList.contains("sage-scroll-moved");
    clearInline();
    var r = scroll.getBoundingClientRect();
    if (keep) scroll.style.cssText = keep;
    if (moved) scroll.classList.add("sage-scroll-moved");
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }
  function minTop() {
    /* keep the top roller + dock/refresh/close buttons below the always-visible top bar so they stay reachable */
    var tb = document.querySelector(".ck-topbar");
    if (!tb) return EDGE;
    var r = tb.getBoundingClientRect();
    return r.height > 0 && r.top <= 0 ? Math.max(EDGE, Math.ceil(r.bottom) + 2) : EDGE;
  }
  function clamp(p, d) {
    var maxL = Math.max(EDGE, vw() - d.width - EDGE);
    var mt = minTop();
    var maxT = Math.max(mt, vh() - d.height - EDGE);
    return { left: Math.min(Math.max(EDGE, p.left), maxL), top: Math.min(Math.max(mt, p.top), maxT) };
  }
  function nearDefault(p, d) { return Math.hypot(p.left - d.left, p.top - d.top) <= SNAP_PX; }
  function placeBook() {
    /* the wax seal rides on the Scroll's top roller (same math as sage-book.js dock()) */
    if (!book || document.body.classList.contains("sage-globe")) return;
    var r = scroll.getBoundingClientRect();
    var w = book.offsetWidth || 56, h = book.offsetHeight || 56;
    book.style.left = Math.round(r.left + r.width / 2 - w / 2) + "px";
    book.style.top = Math.round(r.top - h / 2 + 2) + "px";
  }
  function syncButton() {
    if (!dockBtn) return;
    var moved = !!saved && active();
    dockBtn.hidden = !WIDE.matches;
    dockBtn.classList.toggle("is-moved", moved);
    dockBtn.setAttribute("aria-pressed", moved ? "true" : "false");
  }
  function put(p, d) {
    scroll.classList.add("sage-scroll-moved");
    scroll.style.setProperty("right", "auto");
    scroll.style.setProperty("bottom", "auto");
    scroll.style.setProperty("transform", "none");
    scroll.style.setProperty("width", Math.round(d.width) + "px");
    scroll.style.setProperty("height", Math.round(d.height) + "px");
    scroll.style.setProperty("left", Math.round(p.left) + "px");
    scroll.style.setProperty("top", Math.round(p.top) + "px");
  }
  /* Called by sage-book.js place() after it clears the Scroll's inline style, and on boot/resize. */
  function applySaved() {
    if (!saved) { if (scroll.classList.contains("sage-scroll-moved")) { clearInline(); scroll.classList.remove("sage-scroll-moved"); } syncButton(); return; }
    if (!active()) {
      /* compact layout or closed: show the normal CSS placement, keep the saved spot for when wide + open again */
      if (scroll.classList.contains("sage-scroll-moved")) { clearInline(); scroll.classList.remove("sage-scroll-moved"); }
      syncButton();
      return;
    }
    var d = defaultRect();
    var p = clamp(saved, d);
    if (Math.abs(p.left - d.left) < 1 && Math.abs(p.top - d.top) < 1) { saved = null; store(); clearInline(); scroll.classList.remove("sage-scroll-moved"); syncButton(); return; }
    saved = p;
    put(p, d);
    syncButton();
  }
  function snapToDefault() {
    saved = null;
    store();
    clearInline();
    scroll.classList.remove("sage-scroll-moved", "sage-scroll-moving");
    syncButton();
    placeBook();
  }
  function commit(p, d) {
    if (nearDefault(p, d)) { snapToDefault(); return; }
    saved = clamp(p, d);
    store();
    put(saved, d);
    syncButton();
    placeBook();
  }

  function inHeader(target, y) {
    if (!target || !scroll.contains(target)) return false;
    if (target.closest && target.closest("button, a, input, textarea, select, label, [contenteditable], .si-scroll-confirm")) return false;
    var rods = scroll.querySelectorAll(".scroll-rod");
    if (rods.length && target === rods[0]) return true; /* the top wooden roller (it sits slightly above the Scroll box) */
    var r = scroll.getBoundingClientRect();
    return y >= r.top - 4 && y <= r.top + HEADER_PX;
  }

  scroll.addEventListener("pointerdown", function (e) {
    if (!active() || (e.button !== undefined && e.button !== 0) || e.isPrimary === false) return;
    if (!inHeader(e.target, e.clientY)) return;
    var d = defaultRect();
    var r = scroll.getBoundingClientRect();
    drag = { id: e.pointerId, sx: e.clientX, sy: e.clientY, ol: r.left, ot: r.top, d: d, moved: false };
    try { scroll.setPointerCapture(e.pointerId); } catch (_) {}
  });
  scroll.addEventListener("pointermove", function (e) {
    if (!drag || e.pointerId !== drag.id) return;
    var dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_PX) return;
    if (!active()) { drag = null; return; }
    drag.moved = true;
    scroll.classList.add("sage-scroll-moving");
    var p = clamp({ left: drag.ol + dx, top: drag.ot + dy }, drag.d);
    drag.last = p;
    put(p, drag.d);
    scroll.classList.toggle("sage-scroll-snap-ready", nearDefault(p, drag.d));
    placeBook();
    e.preventDefault();
  });
  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var was = drag;
    drag = null;
    scroll.classList.remove("sage-scroll-moving", "sage-scroll-snap-ready");
    if (!was.moved) return;
    if (e && e.type === "pointercancel") { if (saved) applySaved(); else snapToDefault(); placeBook(); return; }
    commit(was.last || { left: was.ol, top: was.ot }, was.d);
  }
  scroll.addEventListener("pointerup", endDrag);
  scroll.addEventListener("pointercancel", endDrag);
  scroll.addEventListener("dblclick", function (e) {
    if (!active() || !inHeader(e.target, e.clientY)) return;
    e.preventDefault();
    snapToDefault();
  });

  function addDockButton() {
    if (dockBtn || document.getElementById("si-scroll-dock")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "si-scroll-dock";
    btn.className = "si-scroll-dock";
    btn.setAttribute("aria-label", "Snap Scroll to default position");
    btn.title = "Snap Scroll to default position";
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M14 4v16h7V4z" fill="currentColor" opacity=".85"/><path d="M10.5 12H6m0 0l2-2m-2 2l2 2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    var refresh = document.getElementById("si-scroll-refresh");
    var close = document.getElementById("sage-scroll-close");
    if (refresh && refresh.parentNode === scroll) scroll.insertBefore(btn, refresh);
    else if (close && close.parentNode === scroll) scroll.insertBefore(btn, close);
    else scroll.appendChild(btn);
    btn.addEventListener("pointerdown", function (e) { e.stopPropagation(); });
    btn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); snapToDefault(); });
    dockBtn = btn;
  }

  function onResize() { applySaved(); if (saved && active()) placeBook(); }
  window.addEventListener("resize", onResize);
  if (WIDE.addEventListener) WIDE.addEventListener("change", onResize);
  else if (WIDE.addListener) WIDE.addListener(onResize);
  /* opening / closing the Scroll toggles body.sage-open and the hidden attribute */
  if (window.MutationObserver) {
    new MutationObserver(function () { applySaved(); if (saved && active()) placeBook(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
    new MutationObserver(function () { applySaved(); if (saved && active()) placeBook(); }).observe(scroll, { attributes: true, attributeFilter: ["hidden"] });
  }

  function boot() {
    addDockButton();
    applySaved();
    if (saved && active()) placeBook();
  }
  window.CKWScrollMove = { applySaved: applySaved, snapToDefault: snapToDefault, saved: function () { return saved ? { left: saved.left, top: saved.top } : null; } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
