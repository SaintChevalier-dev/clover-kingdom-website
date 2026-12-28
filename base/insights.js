"use strict";
/* Anonymous usage counters (2026-12-13, Saint Chevalier 4:52 PM CT): the Kingdom layers features on now and strips back by what people actually use.
   WHAT THIS DOES: counts "this feature was used / this room was opened" and sends the counts, batched, to auth.cloverkingdom.net POST /api/beacon.
   WHAT IT NEVER DOES: nothing kept in the browser, no cookie, no id of any kind, no text anyone types, no clicks' positions, no page URLs beyond the room name.
   Do Not Track and Global Privacy Control switch it off completely (nothing is queued or sent). The server adds Guest-or-Member itself and drops the Owner. */
(function () {
  var AUTH = "https://auth.cloverkingdom.net";
  var FLUSH_MS = 20000, MAX_KEYS = 24, MAX_PER_PAGE = 300, GAP_MS = 1500;
  var nav = (typeof navigator !== "undefined" && navigator) || {};
  var win = typeof window !== "undefined" ? window : {};
  var doc = typeof document !== "undefined" ? document : null;
  function optedOut() {
    return nav.doNotTrack === "1" || nav.doNotTrack === "yes" || win.doNotTrack === "1" || nav.msDoNotTrack === "1" || nav.globalPrivacyControl === true;
  }
  var api = { enabled: false, note: function () {}, flush: function () {}, pending: function () { return 0; } };
  if (optedOut() || !doc) { try { win.CKWInsights = api; } catch (_) {} return; }

  var queue = {}, keys = 0, sent = 0, last = {}, timer = null;
  function device() { var w = win.innerWidth || 1280; return w < 600 ? "phone" : w < 1024 ? "tablet" : "desktop"; }
  function clean(s) { s = String(s == null ? "" : s).toLowerCase().replace(/[^a-z0-9_:-]/g, "").slice(0, 32); return /^[a-z0-9]/.test(s) ? s : ""; }
  function note(event, detail) {
    if (sent >= MAX_PER_PAGE) return;
    detail = clean(detail);
    var k = event + "\u0001" + detail, now = Date.now();
    if (event !== "sage_chat" && last[k] && now - last[k] < GAP_MS) return; /* one tap, one count (a chip that clicks another chip is not two uses) */
    last[k] = now; sent++;
    if (!queue[k]) { queue[k] = [event, detail, 0]; keys++; }
    queue[k][2]++;
    if (keys >= MAX_KEYS) flush(); else if (!timer) timer = setTimeout(flush, FLUSH_MS);
  }
  function flush() {
    if (timer) { clearTimeout(timer); timer = null; }
    var e = []; for (var k in queue) if (Object.prototype.hasOwnProperty.call(queue, k)) e.push(queue[k]);
    queue = {}; keys = 0;
    if (!e.length || typeof fetch !== "function") return;
    try { fetch(AUTH + "/api/beacon", { method: "POST", credentials: "include", keepalive: true, cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ v: 1, d: device(), e: e }) }).catch(function () {}); } catch (_) {}
  }

  /* Rooms and pages. The room name is the first path part ("sage", "privacy") or, in the classic site, its own route ("classic:join"). */
  function pageRoom() { var p = String((win.location && win.location.pathname) || "/").split("/").filter(Boolean)[0] || "home"; return p === "index.html" ? "home" : p; }
  function openedClassicRoute() {
    var h = String((win.location && win.location.hash) || "").replace(/^#\/?/, "").split(/[/?]/)[0];
    note("room_open", "classic:" + (clean(h) || "front"));
    if (h === "join") note("join_page");
  }
  var room = pageRoom();
  note("room_open", room === "classic" ? "classic" : room);
  if (room === "classic") { openedClassicRoute(); win.addEventListener("hashchange", openedClassicRoute); }

  /* What the Kingdom's own pages already announce. These events carry no personal detail. */
  function on(name, fn) { try { win.addEventListener(name, fn); } catch (_) {} }
  on("ckw:chat-turn", function () { note("sage_chat"); });
  on("ckw:universe-search", function (ev) { var s = ev && ev.detail && ev.detail.search; if (ev && ev.detail && ev.detail.pulse && !(s && s.source === "find")) note("universe_search"); }); /* a find is counted by the server */
  on("ckw:calendar-click", function () { note("calendar_open"); note("room_open", "calendar"); });
  on("ckw:calendar-action", function (ev) { if (ev && ev.detail && ev.detail.action === "open") { note("calendar_open"); note("room_open", "calendar"); } });
  on("ckw:content-click", function () { note("content_shelf"); note("room_open", "content_shelf"); });
  on("ckw:content-open", function () { note("content_shelf"); note("room_open", "content_shelf"); });
  on("ckw:round-table-click", function () { note("round_table"); note("room_open", "round_table"); });
  on("ckw:universe-click", function () { note("room_open", "universe_portal"); });
  on("ckw:study", function (ev) { if (ev && ev.detail && ev.detail.enter) note("room_open", "study"); });
  on("ckw:realm", function (ev) { var r = ev && ev.detail && ev.detail.realm; if (r && String(r).toLowerCase().indexOf("outside") >= 0) { note("outside_realm"); note("room_open", "outside_realm"); } });
  on("ckw:sage-taught", function () { note("teach_sage"); });

  /* Taps on the offer chips and the Report an issue buttons. Capture phase, because some chips stop the click from bubbling. */
  function offerIdOf(chip) { var n = chip && chip.parentNode && chip.parentNode.querySelectorAll ? chip.parentNode.querySelectorAll(".mute-chip[data-mute]") : []; return n && n.length ? n[0].getAttribute("data-mute") : ""; }
  doc.addEventListener("click", function (e) {
    var t = e && e.target; if (!t || !t.closest) return;
    var c;
    if ((c = t.closest(".mute-chip"))) { note("offer_mute", c.getAttribute("data-mute")); return; }
    if ((c = t.closest(".buy-chip, .gated-chip"))) { note("offer_click", offerIdOf(c) || c.getAttribute("data-offer")); return; }
    if ((c = t.closest(".offer-chip[data-offer]"))) { note("offer_more_click", c.getAttribute("data-offer")); return; }
    if (t.closest("#bug-report-btn, #sage-report-btn, .sage-report-btn")) note("report_issue");
  }, true);

  /* Offers shown: a chip row appears under one of Sage's replies. */
  function scan(n) {
    if (!n || n.nodeType !== 1 || !n.querySelectorAll) return;
    var wraps = n.matches && n.matches(".msg-buy") ? [n] : n.querySelectorAll(".msg-buy");
    for (var i = 0; i < wraps.length; i++) { var m = wraps[i].querySelectorAll(".mute-chip[data-mute]"); for (var j = 0; j < m.length; j++) note("offer_shown", m[j].getAttribute("data-mute")); }
    var mores = n.matches && n.matches(".offer-chip[data-offer]") ? [n] : n.querySelectorAll(".offer-chip[data-offer]");
    for (var k = 0; k < mores.length; k++) note("offer_more_shown", mores[k].getAttribute("data-offer"));
  }
  try {
    if (typeof MutationObserver === "function" && doc.body) {
      new MutationObserver(function (list) { for (var i = 0; i < list.length; i++) for (var j = 0; j < list[i].addedNodes.length; j++) scan(list[i].addedNodes[j]); }).observe(doc.body, { childList: true, subtree: true });
    }
  } catch (_) {}

  /* Send what is left when the person leaves or hides the tab. */
  on("pagehide", flush);
  try { doc.addEventListener("visibilitychange", function () { if (doc.visibilityState === "hidden") flush(); }); } catch (_) {}

  api.enabled = true; api.note = note; api.flush = flush; api.pending = function () { return keys; };
  try { win.CKWInsights = api; } catch (_) {}
})();
