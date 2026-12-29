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


  /* 2026-12-29 stashed card fix. WWW find cards and Job-First briefs are structured blocks. Saving only textContent
     mashed them into one plain line ("From the WWWMouthology ToothpasteFrom the listing:..."). Now each structured
     message is saved as readable text PLUS a compact structured payload after a marker; restore re-draws the structure
     with DOM builders (textContent only, links re-checked https). The payload rides inside "text" because the saved
     Scroll keeps only who / text / cls. Legacy mashed text (saved before this fix) is split back into readable lines. */
  var STRUCT_MARK = "\u2063ckw-struct1:";
  function visibleText(n) {
    var c = n.cloneNode(true);
    var drop = c.querySelectorAll("details:not([open]) > :not(summary), [hidden], script, style, iframe");
    for (var i = 0; i < drop.length; i++) drop[i].parentNode.removeChild(drop[i]);
    var blocks = c.querySelectorAll("div, span, p, li, ol, strong, a, button, summary, details");
    for (var j = 0; j < blocks.length; j++) blocks[j].insertAdjacentText("beforebegin", "\n");
    return (c.textContent || "").split("\n").map(function (l) { return l.replace(/\s+/g, " ").trim(); }).filter(Boolean).join("\n").slice(0, 3000);
  }
  function httpsOnly(u) { try { var x = new URL(String(u || "")); return x.protocol === "https:" && !x.username && !x.password ? x.href.slice(0, 600) : null; } catch (_) { return null; } }
  function briefData(b) {
    if (!b) return null;
    var checks = [];
    var lis = b.querySelectorAll(".job-first-check");
    for (var i = 0; i < lis.length && i < 5; i++) {
      var li = lis[i], t = li.querySelector(".job-first-check-title"), st = li.querySelector(".job-first-check-status"), no = li.querySelector(".job-first-check-note");
      checks.push({ id: li.getAttribute("data-check") || "", title: t ? t.textContent : "", statusText: st ? st.textContent : "", note: no ? no.textContent : "" });
    }
    return { job: b.getAttribute("data-job") || "", item: b.getAttribute("data-item") || "", checks: checks };
  }
  function cardData(c) {
    var name = c.querySelector(".find-name"), why = c.querySelector(".find-why"), price = c.querySelector(".find-price"), tag = c.querySelector(".find-tag");
    var a = c.querySelector("a.find-buy") || c.querySelector("a[href]");
    var panel = c.querySelector(".www-handoff");
    var safety = null;
    if (panel && panel.getAttribute("data-safety")) {
      var lines = [];
      var ls = panel.querySelectorAll(".www-safety-line");
      for (var i = 0; i < ls.length && i < 8; i++) lines.push((ls[i].textContent || "").slice(0, 260));
      safety = { cls: panel.getAttribute("data-safety"), verdict: panel.getAttribute("data-verdict") || "", lines: lines };
    }
    return {
      kind: c.classList.contains("find-community") ? "community" : "web",
      tag: tag ? tag.textContent : "",
      name: name ? name.textContent : "",
      why: why ? why.textContent.slice(0, 240) : "",
      price: price ? price.textContent : "",
      url: a ? httpsOnly(a.getAttribute("href")) : null,
      safety: safety
    };
  }
  function structureOf(n) {
    var isFind = n.classList.contains("msg-find");
    var isBrief = n.classList.contains("job-first");
    if (!isFind && !isBrief) return null;
    if (isBrief) return { t: "brief", brief: briefData(n) };
    var st = { t: "find", query: n.getAttribute("data-find") || "", brief: briefData(n.querySelector(".job-first")), parts: [] };
    var kids = n.children;
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      if (k.classList.contains("job-first")) continue;
      if (k.classList.contains("find-card")) st.parts.push({ card: cardData(k) });
      else if (k.classList.contains("find-compare")) {
        var lines = [];
        var cl = k.querySelectorAll(".find-compare-line");
        for (var j = 0; j < cl.length && j < 12; j++) lines.push((cl[j].textContent || "").slice(0, 400));
        st.parts.push({ compare: lines });
      } else if (k.classList.contains("find-tail") || k.classList.contains("find-form") || k.hidden) continue;
      else { var tx = (k.textContent || "").replace(/\s+/g, " ").trim(); if (tx) st.parts.push({ line: tx.slice(0, 400), head: k.classList.contains("find-head") }); }
    }
    return st;
  }
  function mk(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }
  var BADGE = { ok: ["\u2713", "Safe signals"], unknown: ["\u25cb", "Not verified"], unsafe: ["\u2715", "Not safe"] };
  function drawBrief(b) {
    if (!b || !b.job) return null;
    var box = mk("div", "job-first");
    box.setAttribute("data-job-first", "1"); box.setAttribute("data-job", b.job);
    var head = mk("div", "job-first-head");
    head.appendChild(mk("span", "job-first-kicker", "Job-First"));
    head.appendChild(mk("strong", "job-first-job", "Job: " + b.job));
    if (b.item) head.appendChild(mk("span", "job-first-item", "Item: " + b.item));
    box.appendChild(head);
    var ol = mk("ol", "job-first-checks");
    (b.checks || []).slice(0, 5).forEach(function (c) {
      var li = mk("li", "job-first-check");
      if (c.id) li.setAttribute("data-check", c.id);
      li.appendChild(mk("span", "job-first-check-title", c.title));
      if (c.statusText) li.appendChild(mk("span", "job-first-check-status", c.statusText));
      if (c.note) li.appendChild(mk("span", "job-first-check-note", c.note));
      ol.appendChild(li);
    });
    box.appendChild(ol);
    return box;
  }
  function drawCard(c) {
    var card = mk("div", "find-card " + (c.kind === "community" ? "find-community" : "find-web") + " www-restored");
    if (c.tag) card.appendChild(mk("span", "find-tag", c.tag));
    card.appendChild(mk("strong", "find-name", c.name));
    if (c.why) card.appendChild(mk("span", "find-why", c.why));
    if (c.price) card.appendChild(mk("span", "find-price", c.price));
    if (c.safety && BADGE[c.safety.cls]) {
      var panel = mk("div", "www-handoff");
      panel.setAttribute("data-safety", c.safety.cls); panel.setAttribute("data-verdict", c.safety.verdict || "");
      var badge = mk("span", "www-handoff-title www-safety-badge");
      badge.setAttribute("data-safety", c.safety.cls);
      var m = mk("span", "www-safety-mark", BADGE[c.safety.cls][0]); m.setAttribute("aria-hidden", "true");
      badge.appendChild(m); badge.appendChild(mk("span", "www-safety-label", BADGE[c.safety.cls][1]));
      panel.appendChild(badge);
      if (c.safety.lines && c.safety.lines.length) {
        var d = mk("details", "www-safety-details");
        d.appendChild(mk("summary", "www-safety-summary", "Safety details"));
        c.safety.lines.forEach(function (l) { d.appendChild(mk("span", "www-safety-line", l)); });
        panel.appendChild(d);
      }
      card.appendChild(panel);
    }
    var url = httpsOnly(c.url);
    if (url) {
      var row = mk("span", "find-row www-actions");
      var a = mk("a", "offer-chip find-buy www-open-seller", "Open seller");
      a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer nofollow ugc";
      row.appendChild(a); card.appendChild(row);
    }
    return card;
  }
  function drawStruct(p, cls, who) {
    var node;
    if (p.t === "brief") {
      node = drawBrief(p.brief) || mk("p");
      node.classList.add("msg");
    } else {
      node = mk("div", "msg msg-find");
      if (p.query) node.setAttribute("data-find", p.query);
      var jb = drawBrief(p.brief); if (jb) node.appendChild(jb);
      (p.parts || []).forEach(function (part) {
        if (!part) return;
        if (part.card) node.appendChild(drawCard(part.card));
        else if (part.compare) { var cb = mk("div", "find-compare"); part.compare.forEach(function (l) { cb.appendChild(mk("span", "find-compare-line", l)); }); node.appendChild(cb); }
        else if (part.line) node.appendChild(mk("span", part.head ? "find-head" : "find-status", part.line));
      });
    }
    node.className = cls && /^msg[a-z0-9 _-]*$/i.test(cls) ? cls + (node.classList.contains("msg-find") || p.t === "brief" ? "" : "") : node.className;
    /* Keep restored sections separate in extracted and copied text. Flex ignores whitespace-only nodes. */
    if (p.t !== "brief") {
      var restoredChildren = Array.prototype.slice.call(node.children);
      for (var ri = 1; ri < restoredChildren.length; ri++) node.insertBefore(document.createTextNode("\n"), restoredChildren[ri]);
    }
    node.setAttribute("data-restored-struct", p.t);
    return node;
  }
  var LEGACY_LABELS = ["From the Kingdom catalogue", "From the WWW", "From the listing:", "Listing shows", "Community item", "WWW item", "Safety check", "The WWW item", "Buy direct at", "Check & leave on the WWW", "Leave this on the WWW", "Use in WWW", "Go to Website Directly", "Add to the Kingdom catalogue", "Buy in Kingdom", "Track as Consumable", "Buy with Sage", "Check this page", "Found one yourself?", "You buy directly from the seller", "Job-First", "Job:"];
  function legacyUnmash(text) {
    var t = String(text || "");
    if (!/From the WWW|From the Kingdom catalogue|WWW item \u00b7/.test(t)) return null;
    for (var i = 0; i < LEGACY_LABELS.length; i++) {
      var lab = LEGACY_LABELS[i];
      t = t.split(lab).join("\n" + lab);
      if (lab === "From the WWW" || lab === "From the Kingdom catalogue") t = t.split(lab).join(lab + "\n");
    }
    t = t.replace(/\n(From the listing:)/g, "\n$1").replace(/(\S)(Buy direct at)/g, "$1\n$2");
    return t.split("\n").map(function (l) { return l.trim(); }).filter(Boolean).join("\n");
  }

  function readLog() {
    if (!log) return [];
    var out = [];
    var nodes = log.querySelectorAll(".msg");
    for (var i = 0; i < nodes.length; i++) {
      var n = nodes[i];
      var who = n.classList.contains("msg-you") ? "you" : "sage";
      var st = null;
      try { st = structureOf(n); } catch (_) { st = null; }
      var text = st ? visibleText(n) : (n.textContent || "").trim();
      if (st) {
        var payload = "";
        try { payload = JSON.stringify(st); } catch (_) { payload = ""; }
        if (payload && payload.length + STRUCT_MARK.length < 3900) {
          var room = 4000 - payload.length - STRUCT_MARK.length;
          text = text.slice(0, room).trim() + STRUCT_MARK + payload;
        }
      }
      if (text) out.push({ who: who, text: text.slice(0, 4000), cls: n.className });
    }
    return out.slice(-400);
  }
  function paint(messages) {
    if (!log) return;
    applying = true;
    while (log.firstChild) log.removeChild(log.firstChild);
    (messages || []).forEach(function (m) {
      var raw = String(m.text == null ? "" : m.text);
      var at = raw.indexOf(STRUCT_MARK);
      if (at >= 0) {
        var parsed = null;
        try { parsed = JSON.parse(raw.slice(at + STRUCT_MARK.length)); } catch (_) { parsed = null; }
        if (parsed && (parsed.t === "find" || parsed.t === "brief")) {
          try { log.appendChild(drawStruct(parsed, m.cls, m.who)); return; } catch (_) {}
        }
        raw = raw.slice(0, at);
      }
      var p = document.createElement("p");
      p.className = m.cls && /^msg[a-z0-9 _-]*$/i.test(m.cls) ? m.cls : "msg msg-" + (m.who === "you" ? "you" : "sage");
      var legacy = m.cls && /msg-find/.test(m.cls) ? legacyUnmash(raw) : null;
      if (legacy) { p.textContent = legacy; p.setAttribute("data-legacy-unmashed", "1"); }
      else p.textContent = raw;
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
    for (var i = 0; i < held.length; i++) { if (held[i].struct) { if (nodes[i].getAttribute("data-restored-struct")) continue; return; } if ((nodes[i].textContent || "").trim() !== held[i].text) return; }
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
          held = messages.map(function (m) { var t = String(m.text || ""); var k = t.indexOf(STRUCT_MARK); return { text: (k >= 0 ? t.slice(0, k) : t).trim(), struct: k >= 0 }; });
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
