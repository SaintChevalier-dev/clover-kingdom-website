"use strict";
// Public Kingdom catalogue (2026-12-19). Approved community items and approved kits only. Each item links out to the seller;
// a kit never adds a Kingdom checkout. All text goes in as plain text, never as markup. Guests and Members see the same list.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var NOTE = "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order.";
  var card = document.getElementById("card");
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) { if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]); });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function get(path) {
    return fetch(API + path, { method: "GET", credentials: "omit", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function safeHref(u) { try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (_) { return null; } }
  function itemBlock(it) {
    var href = safeHref(it.url);
    var box = el("div", { class: "item", "data-id": it.id || "" }, [
      el("strong", { text: it.name || "Item" }),
      href ? el("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow ugc", text: "Buy direct at " + (it.domain || "the seller") }) : el("span", { class: "muted", text: "Seller link unavailable" }),
      it.why ? el("p", { text: it.why }) : el("span")
    ]);
    return box;
  }
  function kitBlock(kit) {
    var box = el("div", { class: "item kit", "data-kit": kit.slug || kit.id || "" }, [
      el("strong", { text: kit.title || "Kit" }),
      el("p", { class: "muted", text: (kit.room_type || "area") + (kit.slug ? " \u00b7 " + kit.slug : "") }),
      kit.ability ? el("p", { text: kit.ability }) : el("span")
    ]);
    (kit.items || []).forEach(function (it) {
      var line = el("div", { class: "kit-item" });
      line.appendChild(el("span", { text: (it.quantity ? it.quantity + " \u00d7 " : "") + (it.name || "Item") + (it.note ? " \u2014 " + it.note : "") }));
      var href = safeHref(it.url);
      if (href) line.appendChild(document.createTextNode(" "));
      if (href) line.appendChild(el("a", { href: href, target: "_blank", rel: "noopener noreferrer nofollow ugc", text: "Buy direct at " + (it.domain || "the seller") }));
      box.appendChild(line);
    });
    if (!(kit.items || []).length) box.appendChild(el("p", { class: "muted", text: "No approved items in this kit yet." }));
    return box;
  }
  function draw(kits, items, note) {
    clear(card);
    card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
    card.appendChild(el("h1", { text: "Kingdom catalogue" }));
    card.appendChild(el("p", { class: "muted", text: "Approved community items, and kits that group those items for a room or area of operation. Each item links out to the seller." }));
    card.appendChild(el("h2", { text: "Kits (" + kits.length + ")" }));
    if (!kits.length) card.appendChild(el("p", { class: "muted", text: "No approved kits yet." }));
    kits.forEach(function (k) { card.appendChild(kitBlock(k)); });
    card.appendChild(el("h2", { text: "Community items (" + items.length + ")" }));
    if (!items.length) card.appendChild(el("p", { class: "muted", text: "No approved items yet." }));
    items.forEach(function (it) { card.appendChild(itemBlock(it)); });
    card.appendChild(el("p", { class: "note muted", text: note || NOTE }));
  }
  Promise.all([get("/api/catalog/kits"), get("/api/catalog/items")]).then(function (pair) {
    var kitsR = pair[0], itemsR = pair[1];
    if ((!kitsR.body || !kitsR.body.ok) && (!itemsR.body || !itemsR.body.ok)) {
      clear(card);
      card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
      card.appendChild(el("h1", { text: "Kingdom catalogue" }));
      card.appendChild(el("p", { class: "muted", text: "The catalogue couldn't be reached. Try again in a moment." }));
      return;
    }
    draw((kitsR.body && kitsR.body.kits) || [], (itemsR.body && itemsR.body.items) || [], (itemsR.body && itemsR.body.note) || NOTE);
  }, function () {
    clear(card);
    card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
    card.appendChild(el("h1", { text: "Kingdom catalogue" }));
    card.appendChild(el("p", { class: "muted", text: "The catalogue couldn't be reached. Try again in a moment." }));
  });
})();
