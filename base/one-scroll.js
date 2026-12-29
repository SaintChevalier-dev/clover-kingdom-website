/* 1 persistent Scroll per SI archetype + circular refresh (lock 2026-12-28 10:56-11:00 PM CT).
   Every logged-in account has exactly 1 Scroll per SI archetype, saved on the login, so it travels across every room.
   The circular refresh button asks first:
     Are you sure you want to refresh the scroll?
     (All written intel has already been turned into ESS and is not lost)
   Confirming clears only this member's Scroll chat window for this SI archetype. The archetype itself never resets.
   Signed-in members also see their login slots (Email, GitHub, Discord, X; 1 per technology) with Swap. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var PROVIDERS = ["email", "github", "discord", "x"];
  var LABEL = { email: "Email", github: "GitHub", discord: "Discord", x: "X" };
  var scroll = document.getElementById("sage-scroll");
  var log = document.getElementById("sage-log");
  var me = null;
  var archetype = scrollArchetype();
  var restored = false;
  var cleared = false;
  var saveTimer = 0;
  var applying = false;

  function scrollArchetype() {
    var a = scroll && scroll.getAttribute("data-si-archetype");
    return a && /^[a-z][a-z0-9-]{0,40}$/.test(a) ? a : "sage";
  }
  function localKey() { return "ckw-si-scroll:" + ((me && me.scrollAccount) || "local") + ":" + archetype; }
  function signedIn() { return !!(me && me.signedIn); }

  function readLog() {
    if (!log) return [];
    var out = [];
    var nodes = log.querySelectorAll(".msg");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var who = n.classList.contains("msg-you") ? "you" : "sage";
      var text = (n.textContent || "").trim();
      if (text) out.push({ who: who, text: text.slice(0, 4000), cls: n.className });
    }
    return out.slice(-400);
  }
  function paint(messages) {
    if (!log) return;
    applying = true;
    while (log.firstChild) log.removeChild(log.firstChild);
    (messages || []).forEach(function (m) {
      var p = document.createElement("p");
      p.className = m.cls && /^msg[a-z0-9 _-]*$/i.test(m.cls) ? m.cls : "msg msg-" + (m.who === "you" ? "you" : "sage");
      p.textContent = m.text;
      log.appendChild(p);
    });
    log.scrollTop = log.scrollHeight;
    applying = false;
  }
  function saveLocal(messages) { try { localStorage.setItem(localKey(), JSON.stringify({ messages: messages, t: Date.now() })); } catch (_) {} }
  function loadLocal() { try { var v = JSON.parse(localStorage.getItem(localKey()) || "null"); return v && Array.isArray(v.messages) ? v.messages : null; } catch (_) { return null; } }

  function saveNow() {
    if (!signedIn() || !restored || applying || !log) return;
    var messages = readLog();
    saveLocal(messages);
    fetch(AUTH + "/api/si-scrolls/" + archetype, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: messages }) }).catch(function () {});
  }
  function scheduleSave() { clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 400); }

  // After a refresh the archetype must stop reading the old Scroll: outgoing chat history is rebuilt from what is on the Scroll now.
  var nativeFetch = window.fetch;
  if (typeof nativeFetch === "function") {
    window.fetch = function (input, init) {
      try {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        if (cleared && /\/chat(\?|$)/.test(url) && init && typeof init.body === "string") {
          var body = JSON.parse(init.body);
          if (body && Array.isArray(body.history)) {
            var h = readLog().map(function (m) { return { role: m.who === "you" ? "user" : "assistant", content: String(m.text || "").slice(0, 600) }; });
            // drop the message being sent now (it is sent separately as "message")
            if (h.length && h[h.length - 1].role === "user" && h[h.length - 1].content === String(body.message || "").slice(0, 600)) h.pop();
            body.history = h.slice(-6);
            init = Object.assign({}, init, { body: JSON.stringify(body) });
          }
        }
      } catch (_) {}
      return nativeFetch.call(this, input, init);
    };
  }

  // The saved Scroll is the conversation. If Sage's opening greeting lands after the restore, drop that extra greeting.
  var held = null;
  function dropLateGreeting() {
    if (!held || !log) return;
    var nodes = log.querySelectorAll(".msg");
    if (nodes.length !== held.length + 1) return;
    for (var i = 0; i < held.length; i++) if ((nodes[i].textContent || "").trim() !== held[i].text) return;
    var last = nodes[nodes.length - 1];
    if (last.classList.contains("msg-sage") && held.every(function (m) { return m.text !== (last.textContent || "").trim(); })) {
      applying = true; last.remove(); applying = false;
    }
  }

  function restore() {
    if (!signedIn() || !log) return;
    fetch(AUTH + "/api/si-scrolls/" + archetype, { credentials: "include", cache: "no-store" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        var messages = d && Array.isArray(d.messages) ? d.messages : null;
        if (!messages) messages = loadLocal();
        if (messages && messages.length) {
          paint(messages);
          held = messages.map(function (m) { return { text: String(m.text || "").trim() }; });
          setTimeout(dropLateGreeting, 0);
          scroll.setAttribute("data-scroll-restored", "1");
          saveLocal(messages);
        } else if (d && d.clearedAt) {
          paint([]);
          cleared = true;
        }
        restored = true;
      })
      .catch(function () {
        var messages = loadLocal();
        if (messages && messages.length) paint(messages);
        restored = true;
      });
  }

  function refreshScroll() {
    clearTimeout(saveTimer);
    paint([]);
    cleared = true;
    restored = true;
    held = null;
    try { localStorage.removeItem(localKey()); } catch (_) {}
    scroll.setAttribute("data-scroll-refreshed", "1");
    try { window.dispatchEvent(new CustomEvent("ckw:scroll-refreshed", { detail: { archetype: archetype } })); } catch (_) {}
    if (!signedIn()) return Promise.resolve();
    return fetch(AUTH + "/api/si-scrolls/" + archetype + "/refresh", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: true }) }).catch(function () {});
  }

  function addRefreshButton() {
    if (!scroll || document.getElementById("si-scroll-refresh")) return;
    var btn = document.createElement("button");
    btn.type = "button";
    btn.id = "si-scroll-refresh";
    btn.className = "si-scroll-refresh";
    btn.setAttribute("aria-label", "Refresh the scroll");
    btn.title = "Refresh the scroll";
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M20 12a8 8 0 1 1-2.34-5.66" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M20.5 3.5v4.2h-4.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><path d="M17.2 4.2l1.2 2.6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
    var close = document.getElementById("sage-scroll-close");
    if (close && close.parentNode === scroll) scroll.insertBefore(btn, close);
    else scroll.insertBefore(btn, scroll.firstChild);
    btn.addEventListener("click", function (e) { e.preventDefault(); e.stopPropagation(); openConfirm(); });
  }

  function openConfirm() {
    var old = document.getElementById("si-scroll-refresh-confirm");
    if (old) old.remove();
    var back = document.createElement("div");
    back.id = "si-scroll-refresh-confirm";
    back.className = "si-scroll-confirm";
    back.setAttribute("role", "dialog");
    back.setAttribute("aria-modal", "true");
    back.setAttribute("aria-labelledby", "si-scroll-refresh-q");
    var card = document.createElement("div");
    card.className = "si-scroll-confirm-card";
    var q = document.createElement("p");
    q.id = "si-scroll-refresh-q";
    q.className = "si-scroll-confirm-q";
    q.textContent = "Are you sure you want to refresh the scroll?";
    var note = document.createElement("p");
    note.className = "si-scroll-confirm-note";
    note.textContent = "(All written intel has already been turned into ESS and is not lost)";
    var row = document.createElement("div");
    row.className = "si-scroll-confirm-actions";
    var yes = document.createElement("button");
    yes.type = "button"; yes.className = "btn"; yes.id = "si-scroll-refresh-yes"; yes.textContent = "Refresh";
    var no = document.createElement("button");
    no.type = "button"; no.className = "btn btn-quiet"; no.id = "si-scroll-refresh-no"; no.textContent = "Cancel";
    row.appendChild(yes); row.appendChild(no);
    card.appendChild(q); card.appendChild(note); card.appendChild(row);
    back.appendChild(card);
    scroll.appendChild(back);
    no.focus();
    no.addEventListener("click", function () { back.remove(); });
    yes.addEventListener("click", function () { back.remove(); refreshScroll(); });
    back.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.stopPropagation(); back.remove(); } });
  }

  function ensureXLogin() {
    var box = document.querySelector("#login-options .login-providers");
    if (!box || document.getElementById("login-x")) return;
    var a = document.createElement("a");
    a.className = "btn btn-provider";
    a.id = "login-x";
    a.href = AUTH + "/auth/x";
    a.textContent = "X";
    box.appendChild(a);
  }

  function ensureSlotRows() {
    var box = document.getElementById("ck-connections");
    if (!box) return;
    PROVIDERS.forEach(function (p) {
      var row = box.querySelector('[data-door="' + p + '"]');
      if (!row) {
        row = document.createElement("div");
        row.className = "ck-connection";
        row.setAttribute("data-door", p);
        row.innerHTML = '<span class="ck-connection-light" aria-hidden="true"></span><span class="ck-connection-name"></span><button class="ck-connection-btn" type="button" hidden>Connect</button><span class="ck-connection-ok" hidden>Connected</span>';
        row.querySelector(".ck-connection-name").textContent = LABEL[p];
        box.appendChild(row);
      }
      var btn = row.querySelector(".ck-connection-btn");
      if (btn) {
        btn.setAttribute("data-slot", p);
        btn.removeAttribute("data-connect");
        if (btn.tagName === "A") btn.setAttribute("href", "#");
      }
      if (!row.querySelector("[data-swap]")) {
        var swap = document.createElement("button");
        swap.type = "button";
        swap.className = "ck-connection-btn";
        swap.setAttribute("data-swap", p);
        swap.textContent = "Swap";
        swap.hidden = true;
        row.appendChild(swap);
      }
    });
    var title = box.querySelector(".ck-connections-title");
    if (title) title.textContent = "Login slots (1 per technology)";
  }

  function renderSlots(info) {
    var box = document.getElementById("ck-connections");
    if (!box || !info) return;
    ensureSlotRows();
    box.hidden = false;
    PROVIDERS.forEach(function (p) {
      var row = box.querySelector('[data-door="' + p + '"]');
      if (!row) return;
      var on = !!(info[p] && (info[p].linked || info[p] === true));
      row.classList.toggle("is-on", on);
      var ok = row.querySelector(".ck-connection-ok");
      var btn = row.querySelector("[data-slot]");
      var swap = row.querySelector("[data-swap]");
      if (ok) { ok.hidden = !on; ok.textContent = on && info[p].label ? "Connected: " + info[p].label : "Connected"; }
      if (btn) { btn.hidden = on; btn.textContent = "Connect"; }
      if (swap) swap.hidden = !on;
    });
  }

  function startSlot(provider) {
    if (PROVIDERS.indexOf(provider) < 0) return;
    if (provider === "email") {
      var email = prompt("Email to link in this slot:");
      if (!email) return;
      fetch(AUTH + "/auth/link/email", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: email.trim() }) })
        .then(function (r) { return r.json().catch(function () { return null; }); })
        .then(function (d) { alert(d && d.ok ? "Check that inbox and open the link in this browser to finish." : "Could not send the link. Try again."); })
        .catch(function () { alert("Could not send the link. Try again."); });
      return;
    }
    fetch(AUTH + "/api/account/slots/swap", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider: provider }) })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .then(function (d) { if (d && d.url) location.href = d.url; else alert("That login slot could not be changed. Try again."); })
      .catch(function () { alert("That login slot could not be changed. Try again."); });
  }

  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-slot], [data-swap]");
    if (!b) return;
    e.preventDefault();
    startSlot(b.getAttribute("data-slot") || b.getAttribute("data-swap"));
  });

  function onMe(detail) {
    me = detail || window.CKW_ME || null;
    if (signedIn()) {
      var slots = me.slots || null;
      if (!slots && me.doors) { slots = {}; Object.keys(me.doors).forEach(function (k) { slots[k] = { linked: !!me.doors[k] }; }); }
      renderSlots(slots);
      if (!restored) restore();
    }
  }
  window.addEventListener("ckw:me", function (e) { onMe(e.detail); });

  function boot() {
    ensureXLogin();
    if (!scroll) return;
    addRefreshButton();
    if (log && window.MutationObserver) {
      new MutationObserver(function () { if (applying) return; dropLateGreeting(); scheduleSave(); }).observe(log, { childList: true, subtree: true, characterData: true });
    }
    if (window.CKW_ME) onMe(window.CKW_ME);
    else fetch(AUTH + "/api/me?quiet=1", { credentials: "include" }).then(function (r) { return r.json(); }).then(onMe).catch(function () {});
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.CKWOneScroll = { archetype: function () { return archetype; }, refresh: refreshScroll, read: readLog };
})();
