/* DRAGON room UI: wallets, the ESS bank (ESS total and how it was generated, read-only), the Kingdom Cards tracker (Items & Places, read-only), the agentic money calendar, live money doors, money gates and money teks.
   Reads only (GET with the session cookie): /api/ess/me, /api/calendar/posts, /api/offers, /api/cards/me. Writes nothing, stores nothing. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var R = window.CKWDragonRoom;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); }
  function get(path) {
    return fetch(AUTH + path, { method: "GET", credentials: "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return null; }); })
      .catch(function () { return null; });
  }
  function todayCT() {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); }
    catch (_) { return new Date().toISOString().slice(0, 10); }
  }

  function renderWallets(ess) {
    var box = $("dg-wallets"); clear(box);
    R.walletRows(ess).forEach(function (w) {
      var card = el("div", "dg-wallet");
      card.appendChild(el("p", "dg-wallet-label", w.label));
      card.appendChild(el("p", "dg-wallet-value", w.value));
      card.appendChild(el("p", "dg-wallet-note", w.note));
      box.appendChild(card);
    });
  }
  function renderBank(ess) {
    var box = $("dg-bank"); if (!box) return; clear(box);
    var view = R.essBreakdown(ess);
    var total = $("dg-bank-total");
    if (total) {
      clear(total);
      total.appendChild(el("p", "dg-wallet-label", "Your ESS total"));
      total.appendChild(el("p", "dg-bank-total-value", view.total == null ? "Not read" : view.total));
      total.appendChild(el("p", "dg-wallet-note", view.totalNote));
    }
    if (!view.read && view.total == null && !view.details.length) {
      R.essBank(ess).rows.forEach(function (w) {
        var card = el("div", "dg-wallet dg-bank-card");
        card.appendChild(el("p", "dg-wallet-label", w.label));
        card.appendChild(el("p", "dg-wallet-value", w.value));
        card.appendChild(el("p", "dg-wallet-note", w.note));
        box.appendChild(card);
      });
    }
    view.details.forEach(function (w) {
      var card = el("div", "dg-wallet dg-bank-card");
      card.appendChild(el("p", "dg-wallet-label", w.label));
      card.appendChild(el("p", "dg-wallet-value", w.value));
      card.appendChild(el("p", "dg-wallet-note", w.note));
      box.appendChild(card);
    });
    var list = $("dg-bank-breakdown"); if (!list) return; clear(list);
    var b = view.breakdown;
    if (b.message) list.appendChild(el("p", "dg-bank-breakdown-message", b.message));
    if (b.entries.length) {
      var ul = el("ul", "dg-bank-entries");
      b.entries.forEach(function (e) {
        var li = el("li", "dg-bank-entry");
        li.appendChild(el("span", "dg-bank-entry-source", e.source));
        li.appendChild(el("span", "dg-bank-entry-amount", e.amountText + " ESS"));
        var meta = [e.when, e.status, e.note].filter(function (x) { return !!x; }).join(" · ");
        if (meta) li.appendChild(el("span", "dg-bank-entry-meta", meta));
        ul.appendChild(li);
      });
      list.appendChild(ul);
    }
    if (b.check) list.appendChild(el("p", "dg-bank-check", b.check));
  }
  function renderCards(body) {
    var counts = $("dg-cards-counts"), list = $("dg-cards-list");
    if (!counts || !list) return;
    clear(counts); clear(list);
    var v = R.kingdomCards(body);
    [["Tracked Item & Place cards", v.total], ["Items", v.items], ["Places", v.places]].forEach(function (pair) {
      var card = el("div", "dg-wallet dg-cards-count");
      card.appendChild(el("p", "dg-wallet-label", pair[0]));
      card.appendChild(el("p", "dg-wallet-value", pair[1] == null ? "Not read" : String(pair[1])));
      counts.appendChild(card);
    });
    if (v.message) { list.appendChild(el("p", v.read ? "dg-empty dg-cards-message" : "dg-cards-message", v.message)); return; }
    var ul = el("ul", "dg-cards-list");
    v.cards.forEach(function (c) {
      var li = el("li", "dg-card dg-card-" + c.type);
      var head = el("div", "dg-card-head");
      head.appendChild(el("span", "dg-card-name", c.name + (c.nickname ? " (" + c.nickname + ")" : "")));
      head.appendChild(el("span", "dg-card-badge dg-card-badge-" + c.type, c.typeLabel));
      li.appendChild(head);
      var facts = [];
      if (c.placeCategory) facts.push("Place category: " + c.placeCategory);
      if (c.subtype) facts.push("Type: " + c.subtype);
      if (c.status) facts.push("Status: " + c.status);
      if (c.readiness) facts.push("Readiness: " + c.readiness);
      if (c.quantity != null) facts.push("Quantity: " + c.quantity);
      if (c.edition) facts.push("Edition: " + c.edition);
      if (c.acquired) facts.push("Acquired: " + c.acquired);
      if (c.trackStatus) facts.push("Tracking: " + c.trackStatus);
      if (facts.length) li.appendChild(el("p", "dg-card-facts", facts.join(" · ")));
      if (c.note) li.appendChild(el("p", "dg-card-note", c.note));
      ul.appendChild(li);
    });
    list.appendChild(ul);
  }
  function calItem(i) {
    var li = el("li", "dg-cal-item");
    li.appendChild(el("span", "dg-cal-date", i.date + (i.time ? " · " + i.time : "")));
    li.appendChild(el("span", "dg-cal-title", i.title));
    li.appendChild(el("span", "dg-cal-tag", i.kind + " · " + i.visibility));
    return li;
  }
  function renderCalendar(body) {
    var up = $("dg-cal-upcoming"), past = $("dg-cal-past"); clear(up); clear(past);
    if (!body || body.ok !== true) { up.appendChild(el("li", "dg-empty", "The calendar did not answer. Nothing was changed.")); return; }
    var cal = R.moneyCalendar(body.posts, todayCT());
    if (!cal.upcoming.length) up.appendChild(el("li", "dg-empty", "No money dates ahead on the Kingdom calendar."));
    cal.upcoming.forEach(function (i) { up.appendChild(calItem(i)); });
    if (!cal.past.length) past.appendChild(el("li", "dg-empty", "No past money dates."));
    cal.past.slice(0, 12).forEach(function (i) { past.appendChild(calItem(i)); });
  }
  function renderDoors(body) {
    var ul = $("dg-doors"); clear(ul);
    var doors = R.moneyDoors(body && body.ok ? body.offers : []);
    if (!doors.length) { ul.appendChild(el("li", "dg-empty", "The offers list did not answer.")); return; }
    doors.forEach(function (d) {
      var li = el("li", "dg-door");
      li.appendChild(el("span", "dg-door-name", d.name));
      li.appendChild(el("span", "dg-door-price", d.price));
      ul.appendChild(li);
    });
    $("dg-doors-count").textContent = doors.length + " live doors";
  }
  function renderStatic() {
    var locks = $("dg-locks"); clear(locks);
    R.LOCKS.forEach(function (l) { var li = el("li", "dg-lock"); li.appendChild(el("strong", "", l.title)); li.appendChild(el("span", "", " " + l.detail)); locks.appendChild(li); });
    var teks = $("dg-teks"); clear(teks);
    R.MONEY_TEKS.forEach(function (t) { var d = el("div", "dg-tek"); d.appendChild(el("h3", "", t.lane)); d.appendChild(el("p", "", t.text)); teks.appendChild(d); });
  }
  function readAll() {
    var s = $("dg-status"); s.textContent = "Reading...";
    return Promise.all([get("/api/ess/me"), get("/api/calendar/posts"), get("/api/offers"), get("/api/cards/me")]).then(function (r) {
      renderWallets(r[0]); renderBank(r[0]); renderCalendar(r[1]); renderDoors(r[2]); renderCards(r[3]);
      s.textContent = "Read at " + new Date().toLocaleTimeString("en-US", { timeZone: "America/Chicago" }) + " CT. Read-only: nothing was changed.";
    });
  }
  function start() {
    renderStatic();
    var btn = $("dg-refresh"); if (btn) btn.addEventListener("click", readAll);
    readAll();
  }
  if (document.documentElement.getAttribute("data-dragon-gate") === "open") start();
  else document.addEventListener("ckw:dragon-open", start, { once: true });
})();
