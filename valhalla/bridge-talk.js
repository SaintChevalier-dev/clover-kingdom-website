/* Room 2 (/valhalla/): 1-on-1 Archetype Chat Drawer, 2026-12-29.
   Valhalla, Saint Chevalier and Sage stand on the Spaceship Command Bridge. Clicking one of them in 3D (bridge-3d.js sends
   "ckw:bridge-talk") or pressing its "Talk 1-on-1" HUD pill opens this drawer on that archetype's own thread.
   Each archetype keeps a separate 1-on-1 thread for this page session.
   Messages go to the same live chat endpoint Room 1 uses (ck-sage-live POST /chat), carrying the chosen archetype and the
   room/map context. If the live chat cannot be reached or returns no real reply, the drawer says so plainly; it never
   invents a reply. All message text is written with textContent. Plain script, CSP-safe. */
(function () {
  "use strict";
  var LIVE = "https://ck-sage-live.cloverkingdom.workers.dev/chat";
  var AUTH = "https://auth.cloverkingdom.net";
  var ARCH = {
    "valhalla": { name: "Valhalla", role: "generates and updates the roadmap" },
    "saint-chevalier": { name: "Saint Chevalier", role: "sets the standards" },
    "sage": { name: "Sage", role: "travels with you and teaches" }
  };
  var ORDER = ["valhalla", "saint-chevalier", "sage"];
  var threads = { "valhalla": [], "saint-chevalier": [], "sage": [] };
  var drafts = { "valhalla": "", "saint-chevalier": "", "sage": "" };
  var busy = { "valhalla": false, "saint-chevalier": false, "sage": false };
  var current = null;
  var SESSION = (function () {
    var s = "";
    try { var a = new Uint8Array(12); crypto.getRandomValues(a); for (var i = 0; i < a.length; i++) s += (a[i] % 36).toString(36); } catch (_) {}
    return "r2" + (s || String(Date.now())) + "-" + Math.random().toString(36).slice(2, 8);
  })();

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

  var drawer, log, input, form, title, status, sendBtn, pills;

  function mapTitle() {
    var t = $("br-map-title");
    var s = t ? String(t.textContent || "").trim() : "";
    return s.slice(0, 120);
  }

  function renderThread() {
    while (log.firstChild) log.removeChild(log.firstChild);
    var list = threads[current] || [];
    if (!list.length) {
      log.appendChild(el("p", "br-chat-empty", "This is your 1-on-1 thread with " + ARCH[current].name + ". Type a message and press Send."));
    }
    list.forEach(function (m) {
      var row = el("div", "br-chat-msg " + (m.role === "user" ? "is-user" : m.role === "note" ? "is-note" : "is-them"));
      if (m.role !== "note") row.appendChild(el("span", "br-chat-who", m.role === "user" ? "You" : ARCH[current].name));
      row.appendChild(el("p", "br-chat-text", m.text));
      log.appendChild(row);
    });
    if (busy[current]) log.appendChild(el("p", "br-chat-wait", ARCH[current].name + " is answering through the live chat\u2026"));
    log.scrollTop = log.scrollHeight;
    sendBtn.disabled = !!busy[current];
  }

  function setPressed() {
    pills.forEach(function (b) {
      var on = !drawer.hidden && b.getAttribute("data-talk") === current;
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    ORDER.forEach(function (id) {
      var tab = $("br-chat-tab-" + id);
      if (tab) tab.setAttribute("aria-selected", current === id && !drawer.hidden ? "true" : "false");
    });
  }

  function open(id, via) {
    if (!ARCH[id]) return;
    if (current && input) drafts[current] = input.value;
    current = id;
    drawer.hidden = false;
    document.documentElement.setAttribute("data-talk", id);
    title.textContent = "1-on-1 with " + ARCH[id].name;
    var sub = $("br-chat-sub");
    if (sub) sub.textContent = ARCH[id].name + " " + ARCH[id].role + ". Room 2 \u00b7 Valhalla Spaceship \u00b7 Command Bridge";
    input.value = drafts[id] || "";
    status.textContent = "";
    renderThread();
    setPressed();
    /* keep the bridge clear: opening the chat closes the Map Console */
    var con = $("br-console");
    if (con && !con.hidden) { var c = $("br-console-close"); if (c) c.click(); }
    try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); }
    drawer.setAttribute("data-opened-via", via || "pill");
  }

  function close() {
    if (current && input) drafts[current] = input.value;
    drawer.hidden = true;
    document.documentElement.removeAttribute("data-talk");
    setPressed();
    var b = current && document.querySelector('.br-talk-pill[data-talk="' + current + '"]');
    if (b) { try { b.focus({ preventScroll: true }); } catch (_) {} }
  }

  /* Sage-pass, same as Room 1: fetched from auth with the session cookie and sent as Bearer. Optional; the worker decides. */
  var pass = null, passUntil = 0;
  function getPass() {
    if (pass && Date.now() < passUntil) return Promise.resolve(pass);
    return fetch(AUTH + "/api/sage-pass", { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (j) { if (j && j.pass) { pass = j.pass; passUntil = Date.now() + 8 * 60 * 1000; return pass; } return null; })
      .catch(function () { return null; });
  }

  function historyFor(id) {
    return threads[id].filter(function (m) { return m.role === "user" || m.role === "them"; })
      .map(function (m) { return { role: m.role === "user" ? "user" : "assistant", content: String(m.text).slice(0, 600) }; })
      .slice(-6);
  }

  function send(id, text) {
    var a = ARCH[id];
    var map = mapTitle();
    var history = historyFor(id);
    threads[id].push({ role: "user", text: text });
    busy[id] = true;
    if (current === id) renderThread();
    var prefix = "[Room 2 Spaceship Command Bridge, 1-on-1 with " + a.name + ", who " + a.role + ". Please answer as " + a.name + "." + (map ? " Active map: " + map.replace(/[\[\]\n]/g, " ") + "." : "") + "]\n";
    var message = (prefix + text).slice(0, 500);
    var body = {
      message: message,
      history: history,
      session: SESSION,
      page: "base",
      archetype: id,
      room: { id: "valhalla", name: "Room 2 \u00b7 Valhalla Spaceship \u00b7 Command Bridge", map: map }
    };
    var ctl = typeof AbortController === "function" ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctl) ctl.abort(); }, 20000);
    return getPass().then(function (p) {
      var headers = { "Content-Type": "application/json" };
      if (p) headers.Authorization = "Bearer " + p;
      var opt = { method: "POST", headers: headers, body: JSON.stringify(body) };
      if (ctl) opt.signal = ctl.signal;
      return fetch(LIVE, opt);
    }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (data) { return { status: r.status, data: data }; });
    }).then(function (res) {
      var d = res.data;
      var real = d && typeof d.reply === "string" && d.reply.trim() && !d.fallback && !(res.status >= 400 && res.status !== 429);
      if (real) threads[id].push({ role: "them", text: d.reply.trim() });
      else if (res.status === 429) threads[id].push({ role: "note", text: "The live chat is limiting messages right now. No reply came back. Please try again in a little while." });
      else threads[id].push({ role: "note", text: "The live chat did not return a reply from " + a.name + ". Nothing was answered." });
    }).catch(function () {
      threads[id].push({ role: "note", text: "The live chat could not be reached. Your message was not answered." });
    }).then(function () {
      clearTimeout(timer);
      busy[id] = false;
      if (current === id && !drawer.hidden) renderThread();
    });
  }

  function start() {
    drawer = $("br-chat"); log = $("br-chat-log"); input = $("br-chat-input"); form = $("br-chat-form");
    title = $("br-chat-title"); status = $("br-chat-status"); sendBtn = $("br-chat-send");
    if (!drawer || !log || !input || !form) return;
    pills = Array.prototype.slice.call(document.querySelectorAll(".br-talk-pill"));
    pills.forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-talk");
        if (!drawer.hidden && current === id) close(); else open(id, "pill");
      });
    });
    ORDER.forEach(function (id) {
      var tab = $("br-chat-tab-" + id);
      if (tab) tab.addEventListener("click", function () { open(id, "tab"); });
    });
    var closeBtn = $("br-chat-close");
    if (closeBtn) closeBtn.addEventListener("click", close);
    document.addEventListener("ckw:bridge-talk", function (e) { if (e.detail) open(e.detail.archetype, e.detail.via); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !drawer.hidden) close(); });
    var conToggle = $("br-console-toggle");
    if (conToggle) conToggle.addEventListener("click", function () { if (!drawer.hidden) { drawer.hidden = true; document.documentElement.removeAttribute("data-talk"); setPressed(); } });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      if (!current || busy[current]) return;
      var text = String(input.value || "").trim().slice(0, 400);
      if (!text) { status.textContent = "Type a message first."; return; }
      status.textContent = "";
      input.value = ""; drafts[current] = "";
      send(current, text);
    });
    window.__CKW_BRIDGE_TALK = {
      current: function () { return drawer.hidden ? null : current; },
      thread: function (id) { return (threads[id] || []).map(function (m) { return { role: m.role, text: m.text }; }); },
      open: open
    };
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
  else start();
})();
