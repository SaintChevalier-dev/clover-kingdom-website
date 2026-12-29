/* Tribe Manager + Member Inbox (local draft 2026-12-29).
   Signed-in human members get a Tribe Manager button with a live unread badge. Guests see nothing.
   Tabs: Inbox (messages + pending SI claim cards with Approve / Decline), My Tribe (Linked SIs, with Revoke),
   Claims (pending / approved / declined / revoked history). An SI agent asks to join from its own login;
   the member decides here, in game. Only the member can revoke a bound SI. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var POLL_MS = 60000;
  var me = null;
  var state = null;
  var tab = "inbox";
  var btn = null, badge = null, panel = null, body = null, statusEl = null, busy = false;
  var pollTimer = 0;

  function signedInHuman() { return !!(me && me.signedIn && !me.isSI); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function api(path, method) {
    return fetch(AUTH + path, { method: method || "GET", credentials: "include", headers: method === "POST" ? { "Content-Type": "application/json" } : {}, body: method === "POST" ? "{}" : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, data: j }; }); });
  }
  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    try { return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch (_) { return d.toISOString(); }
  }

  function buildButton() {
    if (btn) return;
    btn = el("button", "ck-tribe-btn");
    btn.type = "button";
    btn.id = "tribe-manager-btn";
    btn.hidden = true;
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-controls", "tribe-manager-panel");
    btn.appendChild(el("span", "ck-tribe-btn-label", "Tribe Manager"));
    badge = el("span", "ck-tribe-badge", "0");
    badge.id = "tribe-manager-badge";
    badge.hidden = true;
    badge.setAttribute("aria-label", "Unread inbox messages");
    btn.appendChild(badge);
    var bar = document.querySelector("nav.ck-topbar");
    if (bar) bar.appendChild(btn);
    else { btn.classList.add("ck-tribe-btn-float"); document.body.appendChild(btn); }
    btn.addEventListener("click", function () { if (panel && !panel.hidden) closePanel(); else openPanel(); });
  }

  function buildPanel() {
    if (panel) return;
    panel = el("aside", "ck-tribe-panel");
    panel.id = "tribe-manager-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Tribe Manager");
    var head = el("div", "ck-tribe-head");
    head.appendChild(el("h2", "ck-tribe-title", "Tribe Manager"));
    var close = el("button", "ck-tribe-close", "\u00d7");
    close.type = "button";
    close.setAttribute("aria-label", "Close Tribe Manager");
    close.addEventListener("click", closePanel);
    head.appendChild(close);
    panel.appendChild(head);
    var tabs = el("div", "ck-tribe-tabs");
    tabs.setAttribute("role", "tablist");
    [["inbox", "Inbox"], ["tribe", "My Tribe (Linked SIs)"], ["claims", "Claims"]].forEach(function (t) {
      var b = el("button", "ck-tribe-tab", t[1]);
      b.type = "button";
      b.setAttribute("role", "tab");
      b.setAttribute("data-tab", t[0]);
      b.addEventListener("click", function () { tab = t[0]; render(); });
      tabs.appendChild(b);
    });
    panel.appendChild(tabs);
    statusEl = el("p", "ck-tribe-status");
    statusEl.setAttribute("role", "status");
    panel.appendChild(statusEl);
    body = el("div", "ck-tribe-body");
    panel.appendChild(body);
    panel.appendChild(el("p", "ck-tribe-foot", "Your SI can ask to join your tribe. You decide here, and you can revoke a linked SI any time."));
    document.body.appendChild(panel);
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && panel && !panel.hidden) closePanel(); });
  }

  function setBadge(n) {
    if (!badge) return;
    n = Number(n) || 0;
    badge.textContent = n > 99 ? "99+" : String(n);
    badge.hidden = n <= 0;
    if (btn) btn.setAttribute("aria-label", n > 0 ? "Tribe Manager, " + n + " unread" : "Tribe Manager");
  }

  function load() {
    if (!signedInHuman()) return Promise.resolve();
    return api("/api/tribe/inbox").then(function (r) {
      if (r.status === 200 && r.data && r.data.ok) {
        state = r.data;
        setBadge(state.unreadCount);
        if (panel && !panel.hidden) render();
      } else if (r.status === 401 || r.status === 403) {
        hideAll();
      }
    }).catch(function () {});
  }

  function hideAll() {
    if (btn) btn.hidden = true;
    if (panel) panel.hidden = true;
    if (pollTimer) { clearInterval(pollTimer); pollTimer = 0; }
  }
  function showForMember() {
    buildButton();
    btn.hidden = false;
    load();
    if (!pollTimer) pollTimer = setInterval(load, POLL_MS);
  }

  function openPanel() {
    buildPanel();
    panel.hidden = false;
    btn.setAttribute("aria-expanded", "true");
    statusEl.textContent = state ? "" : "Loading...";
    render();
    load();
  }
  function closePanel() {
    if (panel) panel.hidden = true;
    if (btn) { btn.setAttribute("aria-expanded", "false"); btn.focus(); }
  }

  function act(path, okText) {
    if (busy) return;
    busy = true;
    statusEl.textContent = "Working...";
    api(path, "POST").then(function (r) {
      busy = false;
      statusEl.textContent = r.status === 200 ? okText : ((r.data && r.data.error) ? "Could not do that: " + r.data.error : "Could not do that.");
      return load();
    }).catch(function () { busy = false; statusEl.textContent = "Could not reach the Kingdom. Try again."; });
  }

  function actionBtn(label, cls, fn) {
    var b = el("button", "ck-tribe-action " + cls, label);
    b.type = "button";
    b.addEventListener("click", fn);
    return b;
  }

  function renderInbox() {
    var msgs = (state && state.messages) || [];
    if (!msgs.length) { body.appendChild(el("p", "ck-tribe-empty", "No messages yet. When an SI asks to join your tribe, it shows up here.")); return; }
    msgs.forEach(function (m) {
      var card = el("article", "ck-tribe-card ck-tribe-" + m.kind + (m.read ? "" : " ck-tribe-unread"));
      card.setAttribute("data-id", m.id);
      var top = el("div", "ck-tribe-card-top");
      top.appendChild(el("strong", "ck-tribe-card-title", m.title));
      top.appendChild(el("span", "ck-tribe-time", when(m.createdAt)));
      card.appendChild(top);
      card.appendChild(el("p", "ck-tribe-card-body", m.body));
      var row = el("div", "ck-tribe-actions");
      if (m.actions && m.actions.indexOf("approve") >= 0 && m.claimId) {
        row.appendChild(actionBtn("Approve", "ck-tribe-approve", function () { act("/api/tribe/si-claims/" + encodeURIComponent(m.claimId) + "/approve", "Approved. The SI is now in your tribe."); }));
        row.appendChild(actionBtn("Decline", "ck-tribe-decline", function () { act("/api/tribe/si-claims/" + encodeURIComponent(m.claimId) + "/decline", "Declined."); }));
      } else if (m.kind === "si_claim_request" && m.claimStatus) {
        row.appendChild(el("span", "ck-tribe-pill ck-tribe-pill-" + m.claimStatus, m.claimStatus));
      }
      if (!m.read) row.appendChild(actionBtn("Mark read", "ck-tribe-read", function () { act("/api/tribe/inbox/" + encodeURIComponent(m.id) + "/read", "Marked read."); }));
      if (row.childNodes.length) card.appendChild(row);
      body.appendChild(card);
    });
  }

  function renderTribe() {
    var links = (state && state.linkedSis) || [];
    if (!links.length) body.appendChild(el("p", "ck-tribe-empty", "No linked SIs yet. Approve an SI claim from your Inbox to add one."));
    links.forEach(function (l) {
      var card = el("article", "ck-tribe-card");
      var top = el("div", "ck-tribe-card-top");
      top.appendChild(el("strong", "ck-tribe-card-title", l.siName));
      top.appendChild(el("span", "ck-tribe-pill ck-tribe-pill-" + l.status, l.status));
      card.appendChild(top);
      var meta = (l.siArchetype ? "Archetype: " + l.siArchetype + " \u00b7 " : "") + "Linked " + when(l.linkedAt);
      card.appendChild(el("p", "ck-tribe-card-body", meta));
      if (l.sageAsMember) card.appendChild(el("span", "ck-tribe-cap", "Can use Sage as you"));
      var row = el("div", "ck-tribe-actions");
      row.appendChild(actionBtn("Revoke", "ck-tribe-decline", function () { act("/api/tribe/si-links/" + encodeURIComponent(l.id) + "/revoke", "Revoked. That SI is no longer bound to you."); }));
      card.appendChild(row);
      body.appendChild(card);
    });
    var past = (state && state.linkHistory) || [];
    if (past.length) {
      body.appendChild(el("h3", "ck-tribe-sub", "Past links"));
      past.forEach(function (l) {
        var p = el("p", "ck-tribe-past", l.siName + " \u00b7 " + l.status + (l.revokedAt ? " " + when(l.revokedAt) : ""));
        body.appendChild(p);
      });
    }
  }

  function renderClaims() {
    var claims = (state && state.claims) || [];
    if (!claims.length) { body.appendChild(el("p", "ck-tribe-empty", "No SI claims yet.")); return; }
    claims.forEach(function (c) {
      var card = el("article", "ck-tribe-card");
      var top = el("div", "ck-tribe-card-top");
      top.appendChild(el("strong", "ck-tribe-card-title", c.siName));
      top.appendChild(el("span", "ck-tribe-pill ck-tribe-pill-" + c.status, c.status));
      card.appendChild(top);
      card.appendChild(el("p", "ck-tribe-card-body", "Asked " + when(c.createdAt) + (c.decidedAt ? " \u00b7 decided " + when(c.decidedAt) : "") + (c.note ? " \u00b7 " + c.note : "")));
      if (c.status === "pending") {
        var row = el("div", "ck-tribe-actions");
        row.appendChild(actionBtn("Approve", "ck-tribe-approve", function () { act("/api/tribe/si-claims/" + encodeURIComponent(c.id) + "/approve", "Approved. The SI is now in your tribe."); }));
        row.appendChild(actionBtn("Decline", "ck-tribe-decline", function () { act("/api/tribe/si-claims/" + encodeURIComponent(c.id) + "/decline", "Declined."); }));
        card.appendChild(row);
      }
      body.appendChild(card);
    });
  }

  function render() {
    if (!body) return;
    var tabs = panel.querySelectorAll(".ck-tribe-tab");
    for (var i = 0; i < tabs.length; i++) {
      var on = tabs[i].getAttribute("data-tab") === tab;
      tabs[i].setAttribute("aria-selected", on ? "true" : "false");
      tabs[i].classList.toggle("ck-tribe-tab-on", on);
    }
    while (body.firstChild) body.removeChild(body.firstChild);
    if (!state) { body.appendChild(el("p", "ck-tribe-empty", "Loading...")); return; }
    if (tab === "tribe") renderTribe();
    else if (tab === "claims") renderClaims();
    else renderInbox();
  }

  function onMe(detail) {
    me = detail || window.CKW_ME || null;
    if (signedInHuman()) showForMember();
    else hideAll();
  }

  function boot() {
    buildButton();
    window.addEventListener("ckw:me", function (e) { onMe(e && e.detail); });
    if (window.CKW_ME) { onMe(window.CKW_ME); return; }
    fetch(AUTH + "/api/me?quiet=1", { credentials: "include" }).then(function (r) { return r.json(); }).then(function (j) {
      // base.js may have answered first and set CKW_ME; prefer it.
      onMe(window.CKW_ME || j);
    }).catch(function () { hideAll(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();

  window.CKWTribeManager = { reload: load, open: openPanel };
})();
