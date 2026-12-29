"use strict";
// Owner-only SI intake list. Nothing of the list exists unless GET /api/me says isOwner; the Worker re-checks the owner on every call.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k];
      else if (k === "class") n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function get(url, opts) {
    return fetch(url, Object.assign({ method: "GET", credentials: "include", cache: "no-store" }, opts || {}))
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function neutral(signedOut) {
    clear(card);
    card.appendChild(el("p", { text: "Nothing to see here." }));
    if (signedOut) card.appendChild(el("p", { class: "muted" }, [el("a", { href: API + "/auth/login", text: "Sign in" })]));
  }
  function foundLabel(v) {
    if (v === "x_post") return "an X post";
    if (v === "site") return "the site";
    if (v === "referral") return "a referral";
    return "other";
  }

  function render(list) {
    clear(card);
    card.appendChild(el("h1", { text: "SI intake" }));
    card.appendChild(el("p", { class: "muted", text: "Only you can see this page. Newest notes first. Flagged people are the ones the trust policy says you should talk to." }));
    if (!list.length) {
      card.appendChild(el("p", { text: "No intakes yet." }));
      return;
    }
    list.forEach(function (row) {
      var box = el("div", { class: "item" });
      box.appendChild(el("h2", { class: row.flagged ? "flag" : "", text: row.name + (row.flagged ? " · flagged" : "") }));
      box.appendChild(el("p", { class: "muted", text: (row.created_at || "") + " · " + (row.trust_tier_label || row.trust_tier) + " · score " + row.trust_score + (row.handled ? " · handled" : "") }));
      box.appendChild(el("p", { text: "Found the Kingdom through " + foundLabel(row.found_via) + (row.found_via_detail ? " (" + row.found_via_detail + ")" : "") + "." }));
      if (row.x_handle) box.appendChild(el("p", { text: "X: @" + row.x_handle }));
      if (row.member_name || row.member_key) box.appendChild(el("p", { text: "Member: " + (row.member_name || "signed in") + (row.member_days != null ? " · " + row.member_days + " days" : "") }));
      box.appendChild(el("p", { text: "Wants: " + (row.want || "") }));
      box.appendChild(el("p", { text: row.message || "" }));
      (row.reasons || []).forEach(function (reason) { box.appendChild(el("p", { class: "muted", text: reason })); });
      (row.follow_ups || []).forEach(function (f) {
        box.appendChild(el("p", { text: (f.question || "SI question") + " " + (f.answer || "") }));
      });
      if (!row.handled) {
        var b = el("button", { type: "button", text: "Mark handled" });
        b.addEventListener("click", function () {
          b.disabled = true;
          fetch(API + "/api/owner/intakes/handled", {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json", Accept: "application/json" },
            body: JSON.stringify({ id: row.id })
          }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); })
            .then(function (out) {
              if (!out.body || !out.body.ok) { b.disabled = false; return; }
              load();
            }).catch(function () { b.disabled = false; });
        });
        box.appendChild(b);
      }
      card.appendChild(box);
    });
  }

  function load() {
    clear(card);
    card.appendChild(el("p", { text: "Loading intakes..." }));
    get(API + "/api/owner/intakes").then(function (r) {
      if (r.status === 401) return neutral(true);
      if (r.status === 403) return neutral(false);
      if (!r.body || !r.body.ok) { clear(card); card.appendChild(el("p", { class: "err", text: "The intake list could not be read just now." })); return; }
      render(r.body.intakes || []);
    }).catch(function () { neutral(false); });
  }

  get(API + "/api/me").then(function (r) {
    if (r.status === 401 || !r.body || r.body.signedIn === false) return neutral(true);
    if (!r.body.isOwner) return neutral(false);
    load();
  }).catch(function () { neutral(false); });
})();
