"use strict";
// Public offers storefront (2026-12-19). Live Scroll doors keep their Stripe Payment Links.
// Grok Bot archetype templates are paid and gated: never free, no invented price, no buy link until live.
// Owned templates fetch delivery only after the Worker confirms TemplateAccess. Text is plain text, never markup.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var REG = window.CKWKingdomOffers;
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
  function safeHttps(u) {
    try { var x = new URL(u); return x.protocol === "https:" ? x.href : null; } catch (_) { return null; }
  }
  function get(path, creds) {
    return fetch(API + path, { method: "GET", credentials: creds || "include", cache: "no-store" })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function post(path, body) {
    return fetch(API + path, {
      method: "POST", credentials: "include", cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body || {})
    }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }

  function unlockView(offer, box) {
    var slot = el("div", { class: "unlock" });
    slot.appendChild(el("p", { class: "muted", text: "Checking paid access…" }));
    box.appendChild(slot);
    get("/api/offers/entitlements/" + encodeURIComponent(offer.id) + "/delivery").then(function (r) {
      clear(slot);
      if (r.status === 401) {
        slot.appendChild(el("p", { text: "Sign in to open what you paid for." }));
        return;
      }
      if (r.status === 403) {
        slot.appendChild(el("p", { text: "This template stays closed without a paid order." }));
        return;
      }
      if (!r.body || !r.body.ok) {
        slot.appendChild(el("p", { class: "muted", text: "Delivery is not ready yet. Try again in a moment." }));
        return;
      }
      slot.appendChild(el("p", { text: "Paid access is open for this template." }));
      var href = safeHttps(r.body.shareUrl);
      if (href) slot.appendChild(el("p", {}, [el("a", { href: href, target: "_blank", rel: "noopener noreferrer", text: "Open the template" })]));
      if (r.body.setupNotes) slot.appendChild(el("p", { text: r.body.setupNotes }));
    }, function () {
      clear(slot);
      slot.appendChild(el("p", { class: "muted", text: "Delivery could not be reached. Try again in a moment." }));
    });
  }

  function offerBlock(offer) {
    var box = el("div", { class: "item", "data-id": offer.id || "" });
    box.appendChild(el("strong", { text: offer.name || "Offer" }));
    if (offer.summary) box.appendChild(el("p", { text: offer.summary }));
    var badges = el("p");
    if (offer.kind === "grok_bot_template") {
      badges.appendChild(el("span", { class: "badge paid", text: "Paid" }));
      badges.appendChild(el("span", { class: "badge paid", text: "Gated" }));
      if (offer.state !== "live") badges.appendChild(el("span", { class: "badge staged", text: "Not open yet" }));
    } else if (offer.priceLabel) {
      badges.appendChild(el("span", { class: "badge paid", text: offer.priceLabel }));
    }
    if (offer.owned) badges.appendChild(el("span", { class: "badge owned", text: "Owned" }));
    box.appendChild(badges);

    var row = el("div", { class: "row" });
    if (offer.kind !== "grok_bot_template") {
      var href = safeHttps(offer.buyUrl);
      if (href) row.appendChild(el("a", { class: "buy", href: href, target: "_blank", rel: "noopener noreferrer", text: "Buy on Stripe" }));
      if (offer.id === "membership") {
        row.appendChild(el("a", { class: "buy", href: "/?membership=1", text: "Membership checkout" }));
      }
    } else if (offer.owned) {
      unlockView(offer, box);
    } else if (offer.state === "live" && offer.checkoutOpen) {
      var btn = el("button", { type: "button", text: "Checkout" });
      btn.addEventListener("click", function () {
        btn.disabled = true;
        post("/api/offers/" + encodeURIComponent(offer.id) + "/checkout", {}).then(function (r) {
          btn.disabled = false;
          if (r.status === 401) { window.location.href = "/"; return; }
          var url = r.body && r.body.url;
          try {
            var dest = new URL(url);
            if (r.status === 200 && dest.protocol === "https:" && (dest.hostname === "checkout.stripe.com" || dest.hostname.endsWith(".stripe.com"))) {
              window.location.href = dest.href;
              return;
            }
          } catch (_) {}
          if (r.body && r.body.error === "offer_not_live") {
            row.appendChild(el("span", { class: "muted", text: "This template is not open for checkout yet." }));
            return;
          }
          row.appendChild(el("span", { class: "muted", text: "Checkout could not start. Sign in and try again." }));
        }, function () {
          btn.disabled = false;
          row.appendChild(el("span", { class: "muted", text: "Checkout could not start. Try again in a moment." }));
        });
      });
      row.appendChild(btn);
    } else {
      row.appendChild(el("span", { class: "muted", text: "Paid template. Checkout stays closed until a live price is set." }));
    }
    if (row.childNodes.length) box.appendChild(row);
    return box;
  }

  function draw(offers) {
    clear(card);
    card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
    card.appendChild(el("h1", { text: "Clover Kingdom offers" }));
    card.appendChild(el("p", { class: "muted", text: "Live paid offers open Stripe checkout. Grok Bot archetype templates are paid and gated. They are never free." }));
    card.appendChild(el("h2", { text: "Live offers" }));
    offers.filter(function (o) { return o.kind !== "grok_bot_template"; }).forEach(function (o) { card.appendChild(offerBlock(o)); });
    card.appendChild(el("h2", { text: "Grok Bot archetype templates" }));
    offers.filter(function (o) { return o.kind === "grok_bot_template"; }).forEach(function (o) { card.appendChild(offerBlock(o)); });
    card.appendChild(el("p", { class: "note muted", text: "Paid templates stay closed until checkout is open and the order is paid." }));
  }

  function fallback() {
    var local = REG && REG.listOffers ? REG.listOffers() : [];
    if (local.length) draw(local);
    else {
      clear(card);
      card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
      card.appendChild(el("h1", { text: "Clover Kingdom offers" }));
      card.appendChild(el("p", { class: "muted", text: "The offer list could not be reached. Try again in a moment." }));
    }
  }

  get("/api/offers").then(function (r) {
    if (r.body && r.body.ok && Array.isArray(r.body.offers) && r.body.offers.length) draw(r.body.offers);
    else fallback();
  }, fallback);
})();
