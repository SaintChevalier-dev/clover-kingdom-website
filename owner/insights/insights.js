"use strict";
// Owner-only usage insights. Nothing of the page exists unless GET /api/me says isOwner; the auth Worker and the Sage Worker each re-check the owner on every call.
// All text goes in as plain text, never as markup. Counts only: no person, no IP and no question text is ever shown here.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var SAGE = "https://ck-sage-live.cloverkingdom.workers.dev";
  var card = document.getElementById("card");
  var ROOMS = { home: "The Webverse (front page)", classic: "Classic site", "classic:front": "Classic: front", "classic:join": "Classic: Join", "classic:offers": "Classic: Offers", sage: "Sage guide page", privacy: "Privacy page", calendar: "Agentic Calendar", content_shelf: "Content shelf", round_table: "Round Table", universe_portal: "Universe portal", study: "Study", outside_realm: "Outside realm" };
  var OFFERS = { roster: "Tek Tribe Roster", "done-for-you": "Tek Tribe Done-for-you", guided: "Guided Job Bot Setup", spark: "Spark: First Job Bot", "sme-pack": "SME Pack 1", book: "My AI and I Against the World", membership: "Membership" };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function get(url, headers) {
    return fetch(url, { method: "GET", credentials: headers ? "omit" : "include", cache: "no-store", headers: headers || {} })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function neutral(signedOut) {
    clear(card);
    card.appendChild(el("p", { text: "Nothing to see here." }));
    if (signedOut) card.appendChild(el("p", { class: "muted" }, [el("a", { href: API + "/auth/login", text: "Sign in" })]));
  }
  var num = function (v) { return Number(v) > 0 ? Number(v) : 0; };
  function pct(a, b) { return b > 0 ? Math.round((a / b) * 100) + "%" : "n/a"; }
  function table(heads, rows, opts) {
    var t = el("table", {}, []);
    var tr = el("tr", {}, heads.map(function (h, i) { return el("th", { class: i > 0 && (!opts || !opts.textCols || opts.textCols.indexOf(i) < 0) ? "n" : "", text: h }); }));
    t.appendChild(el("thead", {}, [tr]));
    var tb = el("tbody", {}, []);
    rows.forEach(function (r) {
      var row = el("tr", { class: r.zero ? "zero" : "" }, r.cells.map(function (c, i) { return el("td", { class: i > 0 && (!opts || !opts.textCols || opts.textCols.indexOf(i) < 0) ? "n" : "", text: String(c) }); }));
      tb.appendChild(row);
    });
    t.appendChild(tb);
    return t;
  }
  function section(title, lead) {
    var s = el("div", {}, [el("h2", { text: title })]);
    if (lead) s.appendChild(el("p", { class: "muted", text: lead }));
    card.appendChild(s);
    return s;
  }

  // -- the sections (each one takes plain data, so a missing half just shows its own short line) --
  function usage(d) {
    var s = section("What people use", "Counts by feature. Your own visits are left out. Features with no uses still show, with 0.");
    var rows = d.features.slice().sort(function (a, b) { return b.d30 - a.d30; }).map(function (f) {
      return { zero: !f.d30, cells: [f.label, num(f.today), num(f.d7), num(f.d30), num(f.guests30), num(f.members30)] };
    });
    s.appendChild(table(["Feature", "Today", "7 days", "30 days", "Guests (30 days)", "Members (30 days)"], rows));
    var o = d.opens30 || {};
    s.appendChild(el("p", { class: "muted", text: "Rooms and pages opened in the last 30 days: " + num(o.guests30) + " by Guests, " + num(o.members30) + " by Members. Devices (opens, 30 days): " + num((d.devices || {}).phone) + " phone, " + num((d.devices || {}).tablet) + " tablet, " + num((d.devices || {}).desktop) + " desktop." }));
  }
  function rooms(d) {
    var s = section("Rooms and pages opened");
    if (!d.rooms.length) { s.appendChild(el("p", { class: "muted", text: "None counted yet." })); return; }
    s.appendChild(table(["Room or page", "Today", "7 days", "30 days", "Guests (30 days)", "Members (30 days)"], d.rooms.map(function (r) {
      return { cells: [ROOMS[r.room] || r.room, num(r.today), num(r.d7), num(r.d30), num(r.guests30), num(r.members30)] };
    })));
  }
  function topics(sg) {
    var s = section("What people ask Sage about", "Grouped from the questions Sage already keeps. Only the counts are shown here, never the questions.");
    if (!sg || !sg.ok) { s.appendChild(el("p", { class: "err", text: sg && sg.error === "unauthorized" ? "The Sage log would not open for this sign-in." : "The Sage log could not be reached just now." })); return; }
    var q = sg.questions || {};
    s.appendChild(el("p", { class: "muted", text: "Questions counted: " + num(q.today) + " today, " + num(q.d7) + " in 7 days, " + num(q.d30) + " in 30 days (" + num(q.guests30) + " from Guests, " + num(q.members30) + " from Members). Sage's own heartbeats and test markers are left out." }));
    if (!sg.topics.length) { s.appendChild(el("p", { class: "muted", text: "No questions in the last 30 days." })); return; }
    s.appendChild(table(["Topic", "Today", "7 days", "30 days", "Guests", "Members"], sg.topics.map(function (t) { return { cells: [t.label, num(t.today), num(t.d7), num(t.d30), num(t.guests30), num(t.members30)] }; })));
    if (sg.outcomes && sg.outcomes.length) {
      s.appendChild(el("p", { class: "muted", text: "How Sage handled them (30 days): " + sg.outcomes.slice(0, 8).map(function (o) { return o.outcome.replace(/_/g, " ") + " " + num(o.d30); }).join(", ") + "." }));
    }
  }
  function offers(d, sg) {
    var s = section("Offers: shown, clicked, muted", "Shown and clicked are counted on the page, so they mean a chip was really on someone's screen. \"Sage raised\" is how often Sage's own log says an offer came up.");
    var raised = {};
    if (sg && sg.ok) (sg.offers || []).forEach(function (o) { if (o.kind === "muted") return; raised[o.offerId] = (raised[o.offerId] || 0) + num(o.d30); });
    var ids = {}; (d.offers || []).forEach(function (o) { ids[o.id] = o; }); Object.keys(raised).forEach(function (k) { if (k !== "none" && !ids[k]) ids[k] = { id: k, d7: { shown: 0, clicked: 0, muted: 0 }, d30: { shown: 0, clicked: 0, muted: 0 } }; });
    var list = Object.keys(ids).map(function (k) { return ids[k]; }).sort(function (a, b) { return b.d30.shown - a.d30.shown; });
    if (!list.length) { s.appendChild(el("p", { class: "muted", text: "No offer has been shown yet." })); return; }
    s.appendChild(table(["Offer", "Sage raised (30 days)", "Shown (7 days)", "Clicked (7 days)", "Shown (30 days)", "Clicked (30 days)", "Click rate (30 days)", "Muted (30 days)"], list.map(function (o) {
      return { cells: [OFFERS[o.id] || o.id, sg && sg.ok ? num(raised[o.id]) : "n/a", num(o.d7.shown), num(o.d7.clicked), num(o.d30.shown), num(o.d30.clicked), pct(o.d30.clicked, o.d30.shown), num(o.d30.muted)] };
    })));
  }
  function wants(d) {
    var s = section("Looking for something we don't have", "Item searches in the Universe finder. \"Nothing found\" means the Kingdom catalogue and the open web both came back empty. The words are kept 90 days, with emails, links and long numbers left out.");
    var f = d.finds || {};
    function c(k, w) { return num(((f[k] || {})[w])); }
    s.appendChild(table(["Searches", "Today", "7 days", "30 days"], [
      { cells: ["Found in the Kingdom catalogue", c("hit", "today"), c("hit", "d7"), c("hit", "d30")] },
      { cells: ["Found only on the open web", c("web", "today"), c("web", "d7"), c("web", "d30")] },
      { cells: ["Nothing found", c("none", "today"), c("none", "d7"), c("none", "d30")] }
    ]));
    if (!d.wants.length) { s.appendChild(el("p", { class: "muted", text: "No unanswered searches in the last 30 days." })); return; }
    s.appendChild(table(["What they looked for", "7 days", "30 days", "Guests (30 days)", "Members (30 days)"], d.wants.map(function (w) { return { cells: [w.term, num(w.d7), num(w.d30), num(w.guests30), num(w.members30)] }; }), { textCols: [0] }));
  }
  function strip(d) {
    var s = section("Candidates to strip back", "The least-used features over the last 30 days. Read these with the numbers above: a feature few people could find is different from one people found and skipped.");
    var vis = ((d.opens30 || {}).guests30 || 0) + ((d.opens30 || {}).members30 || 0);
    if (vis < 30) s.appendChild(el("div", { class: "warn" }, [el("p", { text: "Only " + vis + " rooms or pages have been opened in the last 30 days, so these counts are still thin. Treat this as a first look, not a verdict." })]));
    s.appendChild(table(["Feature", "7 days", "30 days"], d.leastUsed.map(function (f) { return { zero: !f.d30, cells: [f.label, num(f.d7), num(f.d30)] }; })));
  }

  function build(d, sg) {
    clear(card);
    card.appendChild(el("h1", { text: "Usage insights" }));
    card.appendChild(el("p", { class: "muted", text: "Only you can see this page. Counts only: no names, no IP addresses, no personal text. Guests and Members are counted together by feature; your own visits are left out, and anyone whose browser says Do Not Track is not counted at all. Days run on Chicago time (today is " + d.today + (d.since ? "; counting began " + d.since : "; nothing counted yet") + ")." }));
    usage(d); rooms(d); topics(sg); offers(d, sg); wants(d); strip(d);
    var b = el("button", { type: "button", text: "Refresh" });
    b.addEventListener("click", load);
    card.appendChild(el("p", {}, [b]));
  }
  function load() {
    clear(card); card.appendChild(el("p", { text: "Loading the counts…" }));
    var mine = get(API + "/api/owner/insights");
    var sage = get(API + "/api/sage-pass").then(function (p) {
      if (!p.body || !p.body.pass) return { ok: false, error: "no_pass" };
      return get(SAGE + "/insights", { Authorization: "Bearer " + p.body.pass }).then(function (r) { return r.status === 200 ? r.body : { ok: false, error: r.status === 401 ? "unauthorized" : "unavailable" }; });
    }).catch(function () { return { ok: false, error: "unavailable" }; });
    Promise.all([mine, sage]).then(function (both) {
      var m = both[0];
      if (m.status === 401) return neutral(true);
      if (m.status === 403) return neutral(false);
      if (!m.body || !m.body.ok) { clear(card); card.appendChild(el("p", { class: "err", text: "The counts could not be read just now. Try again in a moment." })); return; }
      build(m.body, both[1]);
    }).catch(function () { neutral(false); });
  }

  // Nothing is built unless the session says owner.
  get(API + "/api/me").then(function (r) {
    if (r.status === 401 || !r.body || r.body.signedIn === false) return neutral(true);
    if (!r.body.isOwner) return neutral(false);
    load();
  }).catch(function () { neutral(false); });
})();
