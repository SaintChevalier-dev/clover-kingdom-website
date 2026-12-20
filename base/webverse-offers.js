/* Webverse offer doors (2026-12-20).
   Paints the 7 live Scroll Stripe doors and the 4 gated Grok Bot archetype templates
   from the unified registry. Live doors keep their exact Payment Links. Templates stay
   Paid / Gated / Not open yet, with no invented price and no checkout link.
   GET /api/offers may refresh live status and signed-in owned flags. Checkout for a
   template stays on /offers/ and still fails closed on the Worker. */
(function () {
  "use strict";
  var API = "https://auth.cloverkingdom.net";
  var REG = window.CKWKingdomOffers;
  var listEl = document.getElementById("webverse-offers");
  if (!listEl || !REG) return;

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
  function safeStripe(u) {
    try {
      var x = new URL(u);
      return x.protocol === "https:" && x.hostname === "buy.stripe.com" ? x.href : null;
    } catch (_) { return null; }
  }

  function liveItem(offer) {
    var li = el("li", { "data-offer": offer.id || "" });
    var href = safeStripe(offer.buyUrl);
    var label = (offer.name || "Offer") + (offer.priceLabel ? " — " + offer.priceLabel : "");
    if (href) li.appendChild(el("a", { href: href, target: "_blank", rel: "noopener noreferrer", text: label }));
    else li.appendChild(el("span", { text: label }));
    return li;
  }

  function templateItem(offer) {
    var li = el("li", { "data-offer": offer.id || "", class: "door-template" });
    var name = offer.name || "Grok Bot archetype template";
    li.appendChild(el("a", { href: "/offers/", text: name }));
    li.appendChild(document.createTextNode(" — "));
    li.appendChild(el("span", { class: "door-badge", text: "Paid" }));
    li.appendChild(document.createTextNode(" · "));
    li.appendChild(el("span", { class: "door-badge", text: "Gated" }));
    if (offer.owned) {
      li.appendChild(document.createTextNode(" · "));
      li.appendChild(el("span", { class: "door-badge owned", text: "Owned" }));
    } else if (offer.state === "live" && offer.checkoutOpen) {
      li.appendChild(document.createTextNode(" · "));
      li.appendChild(el("span", { class: "door-badge", text: "Checkout on the Offers page" }));
    } else {
      li.appendChild(document.createTextNode(" · "));
      li.appendChild(el("span", { class: "door-badge staged", text: "Not open yet" }));
    }
    return li;
  }

  function paint(offers) {
    clear(listEl);
    var live = offers.filter(function (o) { return o.kind !== "grok_bot_template"; });
    var templates = offers.filter(function (o) { return o.kind === "grok_bot_template"; });
    live.forEach(function (o) { listEl.appendChild(liveItem(o)); });
    if (templates.length) {
      var head = el("li", { class: "door-templates-head" });
      head.appendChild(el("strong", { text: "Grok Bot archetype templates" }));
      listEl.appendChild(head);
      templates.forEach(function (o) { listEl.appendChild(templateItem(o)); });
    }
    try { window.CKWLiveOffers = offers; } catch (_) {}
  }

  var toggle = document.getElementById("doors-toggle");
  var panel = document.getElementById("doors-panel");
  var closeBtn = document.getElementById("doors-close");
  function setOpen(on) {
    if (!panel || !toggle) return;
    panel.hidden = !on;
    toggle.setAttribute("aria-expanded", on ? "true" : "false");
  }
  if (toggle) toggle.addEventListener("click", function () { setOpen(panel && panel.hidden); });
  if (closeBtn) closeBtn.addEventListener("click", function () { setOpen(false); });
  document.addEventListener("keydown", function (e) { if (e.key === "Escape") setOpen(false); });
  if (location.hash === "#doors" || /(?:\?|&)offers=1(?:&|$)/.test(location.search)) setOpen(true);

  paint(REG.listOffers());

  fetch(API + "/api/offers", { method: "GET", credentials: "include", cache: "no-store" })
    .then(function (r) { return r.json().catch(function () { return {}; }); })
    .then(function (body) {
      if (body && body.ok && Array.isArray(body.offers) && body.offers.length) {
        paint(REG.mergeLiveOffers(body.offers));
      }
    })
    .catch(function () {});
})();
