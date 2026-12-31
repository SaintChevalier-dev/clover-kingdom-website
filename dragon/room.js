/* DRAGON room UI: wallets, the ESS bank (ESS total and how it was generated, read-only), the Kingdom Cards tracker (Items & Places, with member add, edit and remove), the agentic money calendar, live money doors, money gates and money teks.
   Reads (GET with the session cookie): /api/ess/me, /api/calendar/posts, /api/offers, /api/cards/me. The only writes are the member's own Item and Place Kingdom Cards (POST /api/cards/me, PATCH and DELETE /api/cards/me/:cardId). The ESS bank only reads. Stores nothing in the browser. */
(function () {
  "use strict";
  var AUTH = "https://auth.cloverkingdom.net";
  var R = window.CKWDragonRoom;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function clear(n) { while (n && n.firstChild) n.removeChild(n.firstChild); }
  function get(path) {
    return fetch(AUTH + path, { method: "GET", credentials: "include", cache: "no-store", headers: { "X-CKW-Room": "vault" } })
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
    lastCards = body;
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
      if (c.cardId) {
        var acts = el("p", "dg-card-actions");
        var edit = el("button", "dg-card-edit", "Edit"); edit.type = "button";
        edit.setAttribute("data-card-id", c.cardId); edit.setAttribute("aria-label", "Edit " + c.name);
        var rm = el("button", "dg-card-remove", "Remove"); rm.type = "button";
        rm.setAttribute("data-card-id", c.cardId); rm.setAttribute("aria-label", "Remove " + c.name);
        acts.appendChild(edit); acts.appendChild(rm);
        li.appendChild(acts);
      }
      ul.appendChild(li);
    });
    list.appendChild(ul);
  }
  /* ---------- Kingdom Cards add / edit / remove (member's own Item and Place cards only) ---------- */
  var lastCards = null;
  var CARD_FIELDS = { name: "dg-card-name", nickname: "dg-card-nickname", subtype: "dg-card-subtype", status: "dg-card-status",
    readiness: "dg-card-readiness", quantity: "dg-card-quantity", edition: "dg-card-edition", acquired_at: "dg-card-acquired", note: "dg-card-note" };
  var ERRORS = { card_type_not_tracked: "Only Item and Place cards can be tracked here.", bad_card_type: "Choose Item or Place.",
    name_required: "Give the card a name.", name_too_long: "That name is too long (160 characters at most).",
    place_category_required: "Choose Real Life or Ethereal for a Place.", bad_place_category: "Choose Real Life or Ethereal for a Place.",
    place_category_only_for_place: "Only a Place has a place category.", bad_readiness: "Readiness must be a whole number from 0 to 100.",
    bad_quantity: "Quantity must be a whole number of 1 or more.", card_already_tracked: "That card is already tracked.",
    card_not_found: "That card is no longer tracked.", bad_origin: "This change was refused.", membership_required: "Kingdom Cards are for Members, Moderators and Admins.",
    cards_table_not_ready: "Kingdom Cards storage is not ready yet. Nothing was changed.", rate_limited: "Too many changes at once. Wait a minute and try again." };
  function feedback(msg, bad) { var f = $("dg-cards-feedback"); if (!f) return; f.textContent = msg || ""; f.className = "dg-cards-feedback" + (bad ? " dg-cards-feedback-bad" : ""); }
  function send(method, path, body) {
    var o = { method: method, credentials: "include", cache: "no-store", headers: { "X-CKW-Room": "vault" } };
    if (body) { o.headers["Content-Type"] = "application/json"; o.body = JSON.stringify(body); }
    return fetch(AUTH + path, o).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (b) { return { status: r.status, ok: r.ok, body: b }; });
    }).catch(function () { return { status: 0, ok: false, body: null }; });
  }
  function errorText(res) {
    if (res.status === 401) return "Your session ended. Sign in again to change your Kingdom Cards.";
    var e = res.body && res.body.error;
    return (e && ERRORS[e]) || "That change did not save. Nothing was changed.";
  }
  function placeWrap() {
    var wrap = $("dg-card-place-wrap"), type = $("dg-card-type");
    if (wrap && type) wrap.hidden = type.value !== "place";
  }
  function fillForm(c) {
    $("dg-card-edit-id").value = c && c.cardId ? c.cardId : "";
    $("dg-card-type").value = c && c.type === "place" ? "place" : "item";
    $("dg-card-place").value = c && c.placeCategory === "Ethereal" ? "ethereal" : "real_life";
    Object.keys(CARD_FIELDS).forEach(function (k) {
      var n = $(CARD_FIELDS[k]); if (!n) return;
      var v = "";
      if (c) {
        if (k === "readiness") v = c.readiness ? String(c.readiness).replace("%", "") : "";
        else if (k === "acquired_at") v = /^\d{4}-\d{2}-\d{2}/.test(c.acquired || "") ? c.acquired.slice(0, 10) : "";
        else if (k === "quantity") v = c.quantity != null ? String(c.quantity) : "";
        else v = c[k] || "";
      }
      n.value = v;
    });
    $("dg-card-form-title").textContent = c ? "Edit Kingdom Card" : "Add a Kingdom Card";
    $("dg-card-save").textContent = c ? "Save changes" : "Save card";
    placeWrap();
  }
  function openForm(c) {
    var f = $("dg-card-form"); if (!f) return;
    fillForm(c); f.hidden = false;
    var add = $("dg-card-add"); if (add) add.setAttribute("aria-expanded", "true");
    feedback("");
    try { $("dg-card-name").focus(); } catch (_) {}
  }
  function closeForm() {
    var f = $("dg-card-form"); if (f) f.hidden = true;
    var add = $("dg-card-add"); if (add) add.setAttribute("aria-expanded", "false");
  }
  function formBody() {
    var body = { card_type: $("dg-card-type").value === "place" ? "place" : "item" };
    if (body.card_type === "place") body.place_category = $("dg-card-place").value;
    Object.keys(CARD_FIELDS).forEach(function (k) { var n = $(CARD_FIELDS[k]); body[k] = n ? String(n.value || "").trim() : ""; });
    return body;
  }
  function checkBody(b) {
    if (!b.name) return "Give the card a name.";
    if (b.readiness && !(/^\d+$/.test(b.readiness) && Number(b.readiness) <= 100)) return "Readiness must be a whole number from 0 to 100.";
    if (b.quantity && !(/^\d+$/.test(b.quantity) && Number(b.quantity) >= 1)) return "Quantity must be a whole number of 1 or more.";
    return "";
  }
  function reloadCards() {
    return get("/api/cards/me").then(function (b) { renderCards(b); });
  }
  function saveForm(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var b = formBody(), bad = checkBody(b);
    if (bad) { feedback(bad, true); return Promise.resolve(); }
    var id = $("dg-card-edit-id").value;
    var save = $("dg-card-save"); if (save) save.disabled = true;
    feedback(id ? "Saving changes..." : "Saving card...");
    return send(id ? "PATCH" : "POST", id ? "/api/cards/me/" + encodeURIComponent(id) : "/api/cards/me", b).then(function (res) {
      if (save) save.disabled = false;
      if (!res.ok) { feedback(errorText(res), true); return; }
      closeForm();
      return reloadCards().then(function () { feedback(id ? "Card updated." : "Card added."); });
    });
  }
  function removeCard(id, name) {
    if (!id) return Promise.resolve();
    if (typeof confirm === "function" && !confirm("Remove " + (name || "this card") + " from your Kingdom Cards?")) return Promise.resolve();
    feedback("Removing card...");
    return send("DELETE", "/api/cards/me/" + encodeURIComponent(id)).then(function (res) {
      if (!res.ok) { feedback(errorText(res), true); return; }
      return reloadCards().then(function () { feedback("Card removed."); });
    });
  }
  function findCard(id) {
    var v = R.kingdomCards(lastCards);
    for (var i = 0; i < v.cards.length; i++) if (v.cards[i].cardId === id) return v.cards[i];
    return null;
  }
  function wireCards() {
    var add = $("dg-card-add"), form = $("dg-card-form"), cancel = $("dg-card-cancel"), type = $("dg-card-type"), list = $("dg-cards-list");
    if (add) add.addEventListener("click", function () { if (form && !form.hidden && !$("dg-card-edit-id").value) closeForm(); else openForm(null); });
    if (cancel) cancel.addEventListener("click", function () { closeForm(); feedback(""); });
    if (type) type.addEventListener("change", placeWrap);
    if (form) form.addEventListener("submit", saveForm);
    if (list) list.addEventListener("click", function (ev) {
      var t = ev && ev.target; if (!t || !t.getAttribute) return;
      var id = t.getAttribute("data-card-id"); if (!id) return;
      var cls = String(t.className || "");
      if (cls.indexOf("dg-card-edit") >= 0) { var c = findCard(id); if (c) openForm(c); }
      else if (cls.indexOf("dg-card-remove") >= 0) { var c2 = findCard(id); removeCard(id, c2 && c2.name); }
    });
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
    wireCards();
    readAll();
  }
  // Vault door: tell the server this login session left the Vault when the page closes (best effort).
  if (typeof window !== "undefined" && window.addEventListener) {
    window.addEventListener("pagehide", function () {
      try { fetch(AUTH + "/api/vault/leave", { method: "POST", credentials: "include", keepalive: true, headers: { "Content-Type": "application/json" }, body: "{}" }).catch(function () {}); } catch (_) {}
    });
  }
  if (document.documentElement.getAttribute("data-dragon-gate") === "open") start();
  else document.addEventListener("ckw:dragon-open", start, { once: true });
})();
