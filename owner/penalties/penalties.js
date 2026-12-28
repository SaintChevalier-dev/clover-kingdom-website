"use strict";
// Owner-only penalty panel (Kingdom penalty ladder). Nothing of the panel exists in the page unless GET /api/me says isOwner.
// All text goes in as plain text, never as markup. The auth Worker re-checks the owner session on every call.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");
  var picked = null; // { memberKey, name }
  var ERRORS = {
    reason_required: "A short reason is needed (3 to 300 characters).",
    would_block_your_own_network: "That network is the one you are on right now, so it was not blocked.",
    shared_with_owner_network: "One of your own keys signed in from that network, so it was not blocked.",
    owner_key_cannot_be_banned: "That is an owner key. It can never be penalised.",
    linked_to_owner_cannot_be_banned: "That account is linked to an owner key, so it can never be penalised.",
    already_applied: "That penalty is already active for this person.",
    level1_needs_account: "Level 1 needs an account or an email address. A Guest with no account can only be blocked (Level 2).",
    no_target: "Choose who this is for.",
    bad_ip: "That does not look like an IP address.",
    bad_email: "That does not look like an email address.",
    no_such_report: "There is no bug report with that number.",
    already_lifted: "That penalty was already lifted.",
    penalties_unavailable: "The penalty list could not be reached. Try again in a moment."
  };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function api(method, path, body) {
    return fetch(API + path, { method: method, credentials: "include", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function neutral(signedOut) {
    clear(card);
    card.appendChild(el("p", { text: "Nothing to see here." }));
    if (signedOut) card.appendChild(el("p", { class: "muted" }, [el("a", { href: API + "/auth/login", text: "Sign in" })]));
  }
  function say(msg, ok) { var s = document.getElementById("status"); if (s) { s.textContent = msg; s.className = ok ? "ok" : "err"; } }
  function errText(b) { return (b && ERRORS[b.error]) || (b && b.error ? "Something went wrong (" + b.error + ")." : "Something went wrong."); }

  function build() {
    clear(card);
    card.appendChild(el("h1", { text: "Penalties" }));
    card.appendChild(el("p", { class: "muted", text: "Only you can see this page. Every penalty can be lifted." }));
    card.appendChild(el("div", { class: "note" }, [
      el("p", { text: "Level 1, Guest lock: the person can still visit as a Guest but can never become or stay a Member (no Membership checkout, no Member rooms, no seat). It follows the account, its linked keys, and the email address itself." }),
      el("p", { text: "Level 2, Block from the Kingdom: the account is banned and its sessions end, and the networks it signed in from (or one you type) are refused by the Kingdom's servers, so they see \u201cYou can't enter the Clover Kingdom.\u201d" }),
      el("p", { class: "muted", text: "A network block is not airtight: someone on a VPN or a new network gets past it, so Knight keeps watch. A block on a shared network (school, café, phone carrier) can close the door on other people too." })
    ]));

    var who = el("select", { id: "who" }, [
      el("option", { value: "account", text: "An account (search by name)" }),
      el("option", { value: "email", text: "An email address" }),
      el("option", { value: "ip", text: "A network (IP address), Level 2 only" }),
      el("option", { value: "report", text: "Whoever sent a bug report (number), Level 2 for Guests" })
    ]);
    var whoInput = el("input", { type: "text", id: "whoInput", autocomplete: "off", placeholder: "Name to search" });
    var findBtn = el("button", { type: "button", text: "Find" });
    var results = el("div", { id: "results" });
    var l1 = el("input", { type: "radio", name: "level", value: "1", checked: "checked" });
    var l2 = el("input", { type: "radio", name: "level", value: "2" });
    var alsoNet = el("input", { type: "checkbox", id: "alsoNet", checked: "checked" });
    var reason = el("textarea", { id: "reason", maxlength: "300", placeholder: "Short reason (required, 3 to 300 characters)" });
    var applyBtn = el("button", { type: "button", text: "Apply" });
    var form = el("fieldset", {}, [
      el("legend", { text: "Apply a penalty" }),
      el("label", {}, [document.createTextNode("Who"), who]),
      el("div", { class: "row" }, [whoInput, findBtn]),
      results,
      el("label", {}, [l1, document.createTextNode(" Level 1, Guest lock")]),
      el("label", {}, [l2, document.createTextNode(" Level 2, Block from the Kingdom")]),
      el("label", {}, [alsoNet, document.createTextNode(" For an account or email: also close the networks it signed in from")]),
      el("label", {}, [document.createTextNode("Reason"), reason]),
      applyBtn,
      el("div", { id: "status", role: "status" })
    ]);
    card.appendChild(form);
    card.appendChild(el("p", { id: "edge", class: "muted" }));
    card.appendChild(el("h2", { text: "Active penalties" }));
    card.appendChild(el("div", { id: "active" }));
    card.appendChild(el("h2", { text: "Lifted (history)" }));
    card.appendChild(el("div", { id: "history" }));

    function syncWho() {
      picked = null; clear(results);
      var v = who.value;
      whoInput.value = "";
      whoInput.placeholder = v === "account" ? "Name to search" : v === "email" ? "name@example.com" : v === "ip" ? "203.0.113.5 or an IPv6 address" : "Bug report number";
      findBtn.style.display = v === "account" ? "" : "none";
      if (v === "ip") l2.checked = true;
    }
    who.addEventListener("change", syncWho); syncWho();

    findBtn.addEventListener("click", function () {
      var q = whoInput.value.trim(); clear(results);
      if (q.length < 2) { say("Type at least two letters.", false); return; }
      api("GET", "/api/owner/members?q=" + encodeURIComponent(q)).then(function (r) {
        if (r.status !== 200 || !r.body.members) { say(errText(r.body), false); return; }
        if (!r.body.members.length) { results.appendChild(el("p", { class: "muted", text: "Nobody by that name." })); return; }
        r.body.members.forEach(function (m) {
          var b = el("button", { type: "button", text: "Choose" });
          if (m.owner) b.disabled = true;
          b.addEventListener("click", function () { picked = { memberKey: m.memberKey, name: m.name }; clear(results); results.appendChild(el("p", { class: "ok", text: "Chosen: " + m.name + " (" + m.door + ")" })); });
          results.appendChild(el("div", { class: "pick" }, [b, el("span", { text: m.name + " (" + m.door + ")" + (m.owner ? " is an owner key" : "") + (m.banned ? " banned" : "") + (m.penaltyLevel ? " Level " + m.penaltyLevel + " active" : "") })]));
        });
      });
    });

    applyBtn.addEventListener("click", function () {
      var level = l2.checked ? 2 : 1, v = who.value, text = whoInput.value.trim();
      var body = { level: level, reason: reason.value.trim() };
      var label;
      if (v === "account") { if (!picked) { say("Find and choose an account first.", false); return; } body.memberKey = picked.memberKey; label = picked.name; }
      else if (v === "email") { if (!text) { say("Type the email address.", false); return; } body.email = text; label = "that email address"; }
      else if (v === "ip") { if (!text) { say("Type the IP address.", false); return; } body.ip = text; label = "that network"; }
      else { if (!/^\d+$/.test(text)) { say("Type the bug report number.", false); return; } body.bugReportId = Number(text); label = "the sender of report " + text; }
      if (body.reason.length < 3) { say(ERRORS.reason_required, false); return; }
      if (level === 2 && (v === "account" || v === "email")) body.blockIp = alsoNet.checked;
      var ask = level === 2 ? "Block " + label + " from the Kingdom (Level 2)?" : "Guest-lock " + label + " (Level 1)?";
      if (!window.confirm(ask + "\n\nYou can lift it any time from the list below.")) return;
      applyBtn.disabled = true;
      api("POST", "/api/owner/penalties/apply", body).then(function (r) {
        applyBtn.disabled = false;
        if (r.status === 200 && r.body.ok) {
          var extra = r.body.level === 2 ? " Networks closed: " + r.body.networksBlocked + "." : "";
          var sub = r.body.subscriptionStatus === "active" || r.body.subscriptionStatus === "trialing" ? " Note: this account has an active Membership. A penalty does not cancel or refund it; use Revoke membership if that is what you want." : "";
          var edgeNote = r.body.edge === "added" ? " Also closed at Cloudflare's edge, so the page itself will not load for that address." : r.body.edge === "not_connected" && v === "ip" ? " Not closed at Cloudflare's edge yet (that connection is not set up); the Kingdom's own servers still refuse it." : r.body.edge === "failed" ? " WARNING: the Cloudflare edge list could not be updated; the Kingdom's own servers still refuse it." : "";
          say("Applied." + extra + edgeNote + sub, true); reason.value = ""; load();
        } else say(errText(r.body), false);
      }).catch(function () { applyBtn.disabled = false; say("Could not reach the Kingdom's servers.", false); });
    });
    load();
  }

  function whoText(p) { return p.label ? p.label + (p.door ? " (" + p.door + ")" : "") : (p.networks ? "A network" : "Unknown"); }
  function when(iso) { return iso ? String(iso).slice(0, 10) : ""; }
  function table(rows, active) {
    if (!rows.length) return el("p", { class: "muted", text: active ? "No active penalties." : "Nothing lifted yet." });
    var head = el("tr", {}, ["Level", "Who", "Reason", "Applied", active ? "" : "Lifted"].map(function (h) { return el("th", { text: h }); }));
    var body = rows.map(function (p) {
      var cells = [
        el("td", {}, [el("span", { class: "pill" + (p.level === 2 ? " l2" : ""), text: p.level === 2 ? "2 Block" : "1 Guest lock" })]),
        el("td", { text: whoText(p) + (p.networks ? " + " + p.networks + " network" + (p.networks > 1 ? "s" : "") + (p.networkHints.length ? " (" + p.networkHints.join(", ") + ")" : "") : "") + (p.subscriptionStatus === "active" ? " [active Membership]" : "") }),
        el("td", { text: p.reason }),
        el("td", { text: when(p.createdAt) })
      ];
      if (active) {
        var b = el("button", { type: "button", class: "lift", text: "Lift" });
        b.addEventListener("click", function () {
          var note = window.prompt("Lift this penalty? You can add a short note (optional).", "");
          if (note === null) return;
          b.disabled = true;
          api("POST", "/api/owner/penalties/lift", { id: p.id, reason: note }).then(function (r) {
            if (r.status === 200 && r.body.ok) { say(r.body.edge === "failed" ? "Lifted, but the Cloudflare edge list could not be updated. Remove that address from the list ckw_level2_blocks by hand." : "Lifted.", r.body.edge !== "failed"); load(); } else { b.disabled = false; say(errText(r.body), false); }
          }).catch(function () { b.disabled = false; say("Could not reach the Kingdom's servers.", false); });
        });
        cells.push(el("td", {}, [b]));
      } else cells.push(el("td", { text: when(p.liftedAt) + (p.liftReason ? " - " + p.liftReason : "") }));
      return el("tr", {}, cells);
    });
    return el("table", {}, [el("thead", {}, [head]), el("tbody", {}, body)]);
  }
  function load() {
    api("GET", "/api/owner/penalties").then(function (r) {
      var a = document.getElementById("active"), h = document.getElementById("history");
      if (!a || !h) return;
      clear(a); clear(h);
      var e = document.getElementById("edge");
      if (e && r.body && r.body.edge) e.textContent = r.body.edge.connected ? "Cloudflare edge list: connected. A Level 2 on a typed IP address also stops the page loading for that address." : "Cloudflare edge list: not connected yet. A Level 2 is refused by the Kingdom's servers, and the page shows a closed-door message, but the page file still loads.";
      if (r.status !== 200 || !r.body.penalties) { a.appendChild(el("p", { class: "err", text: errText(r.body) })); return; }
      a.appendChild(table(r.body.penalties.filter(function (p) { return p.active; }), true));
      h.appendChild(table(r.body.penalties.filter(function (p) { return !p.active; }), false));
    }).catch(function () { var a = document.getElementById("active"); if (a) { clear(a); a.appendChild(el("p", { class: "err", text: "Could not reach the Kingdom's servers." })); } });
  }

  fetch(API + "/api/me?quiet=1", { credentials: "include", cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return {}; }); })
    .then(function (me) { if (me && me.signedIn && me.isOwner === true) build(); else neutral(!(me && me.signedIn)); })
    .catch(function () { neutral(false); });
})();
