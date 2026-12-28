"use strict";
// Owner-only Kingdom catalogue review (2026-12-13). Community item submissions and XP intel notes wait here as pending; one click approves or
// rejects. Nothing of the panel exists in the page unless GET /api/me says isOwner, and the auth Worker re-checks the owner session on every
// call (GET /api/catalog/queue, POST /api/catalog/review). All text goes in as plain text, never as markup. No Discord ping: a quiet in-panel badge only.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");
  var view = "pending";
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
  function safeHref(u) { try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (_) { return null; } }
  function when(iso) { var d = new Date(iso); return isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function setBadge(n) { var b = document.getElementById("pending-badge"); if (!b) return; b.textContent = String(n); b.className = "badge" + (n ? "" : " zero"); b.setAttribute("aria-label", n + " pending"); }
  function review(kind, id, action, note) {
    say("Saving…", true);
    return api("POST", "/api/catalog/review", { kind: kind, id: id, action: action, note: note || undefined }).then(function (r) {
      if (r.body && r.body.ok) { say((action === "approve" ? "Approved" : "Rejected") + ".", true); load(); }
      else say(r.status === 403 ? "Only the owner can review." : "That didn't save (" + ((r.body && r.body.error) || r.status) + ").", false);
    });
  }
  function itemRow(it) {
    var href = safeHref(it.url);
    var box = el("div", { class: "item", "data-id": it.id }, [
      el("strong", { text: it.name }),
      href ? el("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow", text: it.url }) : el("span", { class: "muted", text: it.url }),
      it.why ? el("p", { text: it.why }) : el("span"),
      el("p", { class: "muted", text: "From a " + (it.submitter_tier || "guest") + (it.query ? ", searching for \u201c" + it.query + "\u201d" : "") + " \u00b7 " + when(it.created_at) + (it.review_note ? " \u00b7 note: " + it.review_note : "") })
    ]);
    if (it.status === "pending") {
      var note = el("input", { type: "text", maxlength: "200", placeholder: "Reason (optional, for reject)", "aria-label": "Reason" });
      var ok = el("button", { type: "button", class: "approve", text: "Approve" }), no = el("button", { type: "button", class: "reject", text: "Reject" });
      ok.addEventListener("click", function () { ok.disabled = no.disabled = true; review("item", it.id, "approve"); });
      no.addEventListener("click", function () { ok.disabled = no.disabled = true; review("item", it.id, "reject", note.value.trim()); });
      box.appendChild(el("div", { class: "row" }, [ok, no, note]));
    }
    return box;
  }
  function noteRow(n) {
    var box = el("div", { class: "item", "data-note": n.id }, [
      el("strong", { text: "XP intel on " + (n.item_name || "an item") }),
      el("p", { text: n.body }),
      el("p", { class: "muted", text: "From a " + (n.submitter_tier || "guest") + " \u00b7 " + when(n.created_at) })
    ]);
    if (n.status === "pending") {
      var ok = el("button", { type: "button", class: "approve", text: "Approve" }), no = el("button", { type: "button", class: "reject", text: "Reject" });
      ok.addEventListener("click", function () { ok.disabled = no.disabled = true; review("note", n.id, "approve"); });
      no.addEventListener("click", function () { ok.disabled = no.disabled = true; review("note", n.id, "reject"); });
      box.appendChild(el("div", { class: "row" }, [ok, no]));
    }
    return box;
  }
  function load() {
    var list = document.getElementById("list"); if (!list) return;
    api("GET", "/api/catalog/queue?status=" + view).then(function (r) {
      clear(list);
      if (!r.body || !r.body.ok) { list.appendChild(el("p", { class: "muted", text: r.status === 403 ? "Only the owner can see this." : "The queue couldn't be reached. Try again in a moment." })); return; }
      var items = r.body.items || [], notes = r.body.notes || [];
      if (view === "pending") setBadge(items.length + notes.length);
      list.appendChild(el("h2", { text: "Items (" + items.length + ")" }));
      if (!items.length) list.appendChild(el("p", { class: "muted", text: "None." }));
      items.forEach(function (it) { list.appendChild(itemRow(it)); });
      list.appendChild(el("h2", { text: "XP intel notes (" + notes.length + ")" }));
      if (!notes.length) list.appendChild(el("p", { class: "muted", text: "None." }));
      notes.forEach(function (n) { list.appendChild(noteRow(n)); });
    });
  }
  function build() {
    clear(card);
    card.appendChild(el("h1", {}, [document.createTextNode("Kingdom catalogue review"), el("span", { id: "pending-badge", class: "badge zero", text: "0" })]));
    card.appendChild(el("p", { class: "muted", text: "Community items and XP intel notes from Guests and Members wait here. Approved items become quick-searchable for everyone and link out to the seller; they never get a Kingdom buy link." }));
    var tabs = el("div", { class: "tabs", role: "group", "aria-label": "Show" });
    ["pending", "approved", "rejected"].forEach(function (v) {
      var b = el("button", { type: "button", "aria-pressed": String(v === view), text: v.charAt(0).toUpperCase() + v.slice(1) });
      b.addEventListener("click", function () { view = v; Array.prototype.forEach.call(tabs.children, function (c) { c.setAttribute("aria-pressed", String(c === b)); }); load(); });
      tabs.appendChild(b);
    });
    card.appendChild(tabs);
    card.appendChild(el("p", { id: "status", role: "status" }));
    card.appendChild(el("div", { id: "list" }));
    if (view !== "pending") api("GET", "/api/catalog/queue?status=pending").then(function (r) { if (r.body && r.body.ok) setBadge((r.body.items || []).length + (r.body.notes || []).length); });
    load();
  }
  api("GET", "/api/me?quiet=1").then(function (r) { return r.body; }, function () { return null; })
    .then(function (me) { if (me && me.signedIn && me.isOwner === true) build(); else neutral(!(me && me.signedIn)); });
})();
