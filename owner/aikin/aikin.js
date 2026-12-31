"use strict";
// Owner-only AIKin screen: pending applications (Approve / Decline), the current rising price and its append-only ledger.
// Nothing of the screen exists in the page unless the Worker answers as the owner. All text goes in as plain text.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");
  var filter = "pending";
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
  function money(c) { return c === null || c === undefined ? "-" : "$" + (c % 100 === 0 ? String(c / 100) : (c / 100).toFixed(2)); }
  function neutral(signedOut) {
    clear(card);
    card.appendChild(el("p", { text: "Nothing to see here." }));
    if (signedOut) card.appendChild(el("p", { class: "muted" }, [el("a", { href: "/gate/", text: "Sign in" })]));
  }
  function say(msg, ok) { var s = document.getElementById("status"); if (s) { s.textContent = msg; s.className = ok ? "ok" : "err"; } }
  var LABELS = { handle: "Discord handle or how to reach you", building: "What are you building or working on right now?", ai: "What is your relationship with AI and archetypes? How do you use them?", intel: "What does intelligence mean to you?", found: "How did you find the Clover Kingdom?" };
  function appCard(a) {
    var dl = el("dl");
    dl.appendChild(el("dt", { text: "Email" })); dl.appendChild(el("dd", { text: a.email + (a.emailVerified ? " (verified by email login)" : " (not verified)") }));
    dl.appendChild(el("dt", { text: "Login key" })); dl.appendChild(el("dd", { text: a.memberKey }));
    Object.keys(LABELS).forEach(function (k) { dl.appendChild(el("dt", { text: LABELS[k] })); dl.appendChild(el("dd", { text: (a.answers && a.answers[k]) || "" })); });
    var box = el("div", { class: "app" }, [el("p", { class: "muted", text: a.id + " · " + a.status + " · applied " + new Date(a.createdAt).toLocaleString() + (a.memberNumber ? " · member #" + a.memberNumber : "") + (a.quotedPriceCents ? " · quoted " + money(a.quotedPriceCents) : "") }), dl]);
    var row = el("div", { class: "row" });
    function decide(d) {
      return function () {
        if (d === "decline" && !confirm("Decline this application?")) return;
        api("POST", "/api/owner/aikin/decide", { id: a.id, decision: d }).then(function (r) {
          if (r.body && r.body.ok) { say(d === "approve" ? "Approved. They can pay at /gate/ now." : "Declined.", true); load(); }
          else say("Not changed (" + ((r.body && r.body.error) || r.status) + ").", false);
        });
      };
    }
    if (a.status === "pending") { var ap = el("button", { type: "button", text: "Approve" }); ap.addEventListener("click", decide("approve")); row.appendChild(ap); }
    if (a.status === "pending" || a.status === "approved") { var de = el("button", { type: "button", text: "Decline" }); de.addEventListener("click", decide("decline")); row.appendChild(de); }
    if (a.status === "admitted") row.appendChild(el("p", { text: "Paid. Add them to the AIKin X group by hand." }));
    box.appendChild(row);
    if (a.usdc) box.appendChild(usdcBlock(a));
    return box;
  }
  // USDC on Base reports: check the transaction on BaseScan, then confirm (marks the seat paid) or reject, by hand.
  function usdcBlock(a) {
    var u = a.usdc;
    var wrap = el("div", { class: "usdc" });
    wrap.appendChild(el("p", { text: "USDC on Base: " + u.status + " · " + money(u.amountCents) + " expected · reported " + new Date(u.reportedAt).toLocaleString() }));
    wrap.appendChild(el("p", {}, [el("code", { text: u.txHash }), document.createTextNode(" "), el("a", { href: "https://basescan.org/tx/" + encodeURIComponent(u.txHash), target: "_blank", rel: "noopener noreferrer", text: "View on BaseScan" })]));
    var r = el("div", { class: "row" });
    function check(d) {
      return function () {
        if (d === "confirm" && !confirm("Confirm this USDC payment and mark the seat paid? This admits them and raises the price one step.")) return;
        api("POST", "/api/owner/aikin/usdc", { id: a.id, decision: d }).then(function (res) {
          if (res.body && res.body.ok) { say(d === "confirm" ? "Confirmed. Seat marked paid. Add them to the AIKin X group by hand." : "Rejected. They can paste another hash.", true); load(); }
          else say("Not changed (" + ((res.body && res.body.error) || res.status) + ").", false);
        });
      };
    }
    if (u.status !== "confirmed" && (a.status === "approved" || a.status === "admitted")) { var c = el("button", { type: "button", text: a.status === "approved" ? "Confirm USDC payment (mark paid)" : "Confirm USDC payment" }); c.addEventListener("click", check("confirm")); r.appendChild(c); }
    if (u.status === "reported" && a.status !== "admitted") { var j = el("button", { type: "button", class: "secondary", text: "Reject" }); j.addEventListener("click", check("reject")); r.appendChild(j); }
    wrap.appendChild(r);
    return wrap;
  }
  function build(apps, price) {
    clear(card);
    card.appendChild(el("h1", { text: "AIKin applications" }));
    card.appendChild(el("p", { class: "muted", text: "Only you can see this page. Apply, you approve, they pay, you add them to AIKin by hand." }));
    card.appendChild(el("p", { id: "status", role: "status" }));
    var pick = el("select", { "aria-label": "Show" }, ["pending", "approved", "admitted", "declined", "all"].map(function (s) { var o = el("option", { value: s, text: s }); if (s === filter) o.selected = true; return o; }));
    pick.addEventListener("change", function () { filter = pick.value; load(); });
    card.appendChild(el("div", { class: "row" }, [el("span", { text: "Show" }), pick]));
    if (!apps.length) card.appendChild(el("p", { text: "No " + (filter === "all" ? "" : filter + " ") + "applications." }));
    apps.forEach(function (a) { card.appendChild(appCard(a)); });

    card.appendChild(el("h2", { text: "Price" }));
    if (price) {
      card.appendChild(el("p", { text: "Current price " + money(price.priceCents) + "/month · admitted " + price.admittedCount + " · gate " + (price.gateOn ? "ON" : "OFF") }));
      var c = price.config || {};
      if (price.usdc) card.appendChild(el("p", { class: "muted", text: "USDC on Base: " + (price.usdc.ready ? "open" : "coming soon (receiving wallet not set yet)") + "." }));
      card.appendChild(el("p", { class: "muted", text: "Start " + money(c.startCents) + ", +" + money(c.stepCents) + " per admitted member, ceiling " + (c.ceilingCents === null ? "none" : money(c.ceilingCents)) + (c.placeholder ? " (PLACEHOLDER numbers, not agreed yet)" : "") + ". The price only goes down when you set it here." }));
      var input = el("input", { type: "text", inputmode: "decimal", placeholder: "New price in dollars, e.g. 33", "aria-label": "New price in dollars" });
      var set = el("button", { type: "button", text: "Set price" });
      set.addEventListener("click", function () {
        var d = Number(String(input.value).replace(/[$,\s]/g, ""));
        if (!(d >= 0.5)) { say("Type a price of at least $0.50.", false); return; }
        var cents = Math.round(d * 100);
        if (!confirm("Set the AIKin price to " + money(cents) + "/month?")) return;
        api("POST", "/api/owner/aikin/price", { priceCents: cents }).then(function (r) {
          if (r.body && r.body.ok) { say("Price set to " + money(r.body.priceCents) + ".", true); load(); } else say("Not changed (" + ((r.body && r.body.error) || r.status) + ").", false);
        });
      });
      card.appendChild(el("div", { class: "row" }, [input, set]));
      var t = el("table", { class: "ledger" });
      t.appendChild(el("tr", {}, ["When", "Event", "Before", "After", "Admitted", "Member #"].map(function (h) { return el("th", { text: h }); })));
      (price.ledger || []).forEach(function (r) {
        t.appendChild(el("tr", {}, [new Date(r.at).toLocaleString(), r.event, money(r.price_before_cents), money(r.price_after_cents), String(r.admitted_count), r.member_number ? String(r.member_number) : "-"].map(function (v) { return el("td", { text: v }); })));
      });
      card.appendChild(el("h2", { text: "Price ledger (append-only)" }));
      card.appendChild(t);
    }
  }
  function load() {
    Promise.all([api("GET", "/api/owner/aikin/applications?status=" + encodeURIComponent(filter)), api("GET", "/api/owner/aikin/price")]).then(function (rs) {
      var a = rs[0], p = rs[1];
      if (a.status === 401) return neutral(true);
      if (a.status === 403 || !a.body || !a.body.ok) return neutral(false);
      build(a.body.applications || [], p.body && p.body.ok ? p.body : null);
    }, function () { neutral(false); });
  }
  load();
})();
