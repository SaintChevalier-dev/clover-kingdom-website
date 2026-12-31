"use strict";
// The Gate (AIKin, local build 2026-12-31). Log in -> five questions -> Saint Chevalier approves -> pay the current price
// -> added to AIKin by hand. All text goes in as plain text. The auth Worker checks everything again on every call.
(function () {
  var API = "https://auth.cloverkingdom.net";
  var card = document.getElementById("card");
  var AFTER_LOGIN = "ck_after_login";
  var ERRORS = {
    email_required: "Please give an email address we can reach you at.",
    consent_required: "Please tick the box to confirm you understand and agree.",
    answer_required: "Please answer every question (at least a couple of words).",
    already_applied: "You already have an application in.",
    reapply_later: "You can apply again later.",
    guest_locked: "This account can't apply right now.",
    rate_limited: "Too many tries. Wait a minute and try again.",
    gate_unavailable: "The Gate couldn't be reached. Try again in a moment.",
    aikin_gate_required: "Checkout opens once your application is approved.",
    already_active: "You're already a member.",
    already_admitted: "You're already in.",
    missing_stripe_key: "Checkout isn't open yet. Try again later.",
    live_charges_disabled: "Checkout isn't open yet. Try again later.",
    aikin_product_unavailable: "Checkout isn't open yet. Try again later.",
    bad_tx_hash: "That doesn't look like a transaction hash. It starts with 0x and is 66 characters long.",
    tx_already_used: "That transaction hash was already used for another seat.",
    usdc_coming_soon: "Paying with USDC is coming soon.",
    already_confirmed: "This payment is already confirmed."
  };
  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") n.textContent = attrs[k]; else if (k === "class") n.className = attrs[k]; else n.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { n.appendChild(c); });
    return n;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); }
  function api(method, path, body) {
    return fetch(API + path, { method: method, credentials: "include", cache: "no-store", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { return { status: r.status, body: j }; }); });
  }
  function errText(b) { return (b && ERRORS[b.error]) || (b && b.error ? "Something went wrong (" + b.error + ")." : "Something went wrong."); }
  function head() {
    clear(card);
    card.appendChild(el("p", {}, [el("a", { class: "home", href: "/", text: "Clover Kingdom" })]));
    card.appendChild(el("h1", { text: "The Gate" }));
  }
  function steps(v) {
    return el("ol", { class: "steps" }, [
      el("li", { text: "Apply here: five questions." }),
      el("li", { text: "Saint Chevalier reads every application and approves or declines." }),
      el("li", { text: "Once approved, pay the current price: " + v.priceLabel + ". It rises with each member admitted." }),
      el("li", { text: "You're added to AIKin by hand." })
    ]);
  }
  function intro(v) {
    card.appendChild(el("p", { text: "AIKin: one chat, two people, one shared AI. Members only. Nobody goes straight in." }));
    card.appendChild(steps(v));
    card.appendChild(el("p", { class: "muted", text: "A form is not a rank." }));
  }
  function remember() { try { localStorage.setItem(AFTER_LOGIN, JSON.stringify({ path: "/gate/", t: Date.now() })); } catch (_) {} }
  function loginView(v, why) {
    card.appendChild(el("h2", { text: "Log in to apply" }));
    card.appendChild(el("p", { text: "Your application is tied to your login. Email is the simplest: we send a one-time link." }));
    var email = el("input", { type: "email", name: "email", required: "required", autocomplete: "email", placeholder: "Email", "aria-label": "Email" });
    var form = el("form", { class: "loginrow", method: "post", action: API + "/auth/email" }, [email, el("button", { type: "submit", text: "Send link" })]);
    form.addEventListener("submit", remember);
    card.appendChild(form);
    var prov = el("p", { class: "providers" }, [
      el("a", { class: "btn secondary", href: API + "/auth/github", text: "GitHub" }),
      el("a", { class: "btn secondary", href: API + "/auth/login", text: "Discord" })
    ]);
    if (v.xLogin) prov.appendChild(el("a", { class: "btn secondary", href: API + "/auth/x", text: "X" }));
    Array.prototype.forEach.call(prov.querySelectorAll("a"), function (a) { a.addEventListener("click", remember); });
    card.appendChild(prov);
    card.appendChild(el("p", { class: "muted", text: "Discord login works for people already in the Clover Kingdom Discord. " + (v.xLogin ? "" : "X login isn't available yet.") }));
    if (why) card.appendChild(el("p", { class: "err", text: why }));
  }
  function applyView(v) {
    card.appendChild(el("h2", { text: "Five questions" }));
    var status = el("p", { id: "status", role: "status" });
    var form = el("form", { novalidate: "novalidate" });
    form.appendChild(el("div", { class: "field" }, [
      el("label", { for: "g-email", text: "Email (so Saint Chevalier can reach you)" }),
      el("input", { id: "g-email", name: "email", type: "email", required: "required", maxlength: "254", autocomplete: "email" })
    ]));
    v.questions.forEach(function (q) {
      var input = q.input === "text"
        ? el("input", { id: "g-" + q.key, name: q.key, type: "text", required: "required", maxlength: String(q.max), autocomplete: "off" })
        : el("textarea", { id: "g-" + q.key, name: q.key, required: "required", maxlength: String(q.max), rows: "3" });
      var kids = [el("label", { for: "g-" + q.key, text: q.label }), input];
      if (q.hint) kids.push(el("div", { class: "hint", text: q.hint }));
      form.appendChild(el("div", { class: "field" }, kids));
    });
    form.appendChild(el("div", { class: "note" }, [el("p", { class: "muted", text: "What you send is read by a person, with the Kingdom's archetypes. Do not send passwords, ID numbers, or anything you are not comfortable sharing. To delete it, send a direct message to the Wizard King on the Clover Kingdom Discord." })]));
    var consent = el("input", { id: "g-consent", type: "checkbox", required: "required" });
    form.appendChild(el("div", { class: "consent" }, [consent, el("label", { for: "g-consent", text: v.consent })]));
    var submit = el("button", { type: "submit", text: "Apply" });
    form.appendChild(submit);
    form.appendChild(status);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      var answers = {};
      v.questions.forEach(function (q) { answers[q.key] = form.querySelector("#g-" + q.key).value; });
      submit.disabled = true; status.textContent = "Sending…"; status.className = "";
      api("POST", "/api/aikin/apply", { email: form.querySelector("#g-email").value, answers: answers, consent: consent.checked }).then(function (r) {
        submit.disabled = false;
        if (r.status === 201 && r.body && r.body.ok) { load(); return; }
        status.textContent = errText(r.body); status.className = "err";
      }, function () { submit.disabled = false; status.textContent = ERRORS.gate_unavailable; status.className = "err"; });
    });
    card.appendChild(form);
  }
  function payView(v) {
    card.appendChild(el("h2", { text: "You're approved" }));
    card.appendChild(el("p", { text: "The current price is" }));
    card.appendChild(el("p", { class: "price", text: v.priceLabel }));
    card.appendChild(el("p", { class: "muted", text: "Paying is your skin in the game. The price rises with each member admitted, and you keep the price you join at." }));
    var status = el("p", { role: "status" });
    var pay = el("button", { type: "button", text: "Pay and join" });
    pay.addEventListener("click", function () {
      pay.disabled = true; status.textContent = "Opening checkout…"; status.className = "";
      api("POST", "/auth/billing/checkout", { returnTo: "/" }).then(function (r) {
        var url = r.body && r.body.url;
        try { var u = new URL(url); if (u.protocol === "https:" && (u.hostname === "checkout.stripe.com" || /\.stripe\.com$/.test(u.hostname))) { location.href = url; return; } } catch (_) {}
        pay.disabled = false; status.textContent = errText(r.body); status.className = "err";
      }, function () { pay.disabled = false; status.textContent = ERRORS.gate_unavailable; status.className = "err"; });
    });
    card.appendChild(pay);
    card.appendChild(status);
    if (v.usdc) usdcView(v.usdc);
  }
  // Second door: pay the seat price in USDC on Base, straight to the receiving wallet. Stripe stays the main way to pay.
  function qrInto(box, text) {
    if (typeof qrcode !== "function") return;
    try {
      var q = qrcode(0, "M"); q.addData(text); q.make();
      var doc = new DOMParser().parseFromString(q.createSvgTag({ cellSize: 4, margin: 16, scalable: true }), "image/svg+xml");
      var svg = doc.documentElement;
      if (!svg || svg.nodeName.toLowerCase() !== "svg") return;
      svg.removeAttribute("width"); svg.removeAttribute("height");
      svg.setAttribute("role", "img"); svg.setAttribute("aria-label", "QR code of the receiving wallet");
      box.appendChild(document.importNode(svg, true));
    } catch (_) {}
  }
  function usdcView(u) {
    var box = el("section", { class: "usdc", "aria-labelledby": "usdc-h" });
    box.appendChild(el("h2", { id: "usdc-h", text: "Pay with USDC on Base" }));
    if (!u.ready) {
      box.appendChild(el("p", { class: "muted", text: "Coming soon. For now, pay with the button above." }));
      card.appendChild(box);
      return;
    }
    box.appendChild(el("p", { text: "Or send the seat price in USDC on Base, straight to the receiving wallet." }));
    box.appendChild(el("p", { class: "price", text: u.amountLabel }));
    box.appendChild(el("p", { class: "warn", text: u.warning || "Send USDC on the Base network only. Other networks or tokens can be lost." }));
    var qr = el("div", { class: "qr" });
    qrInto(qr, u.safeAddress);
    if (qr.firstChild) box.appendChild(qr);
    box.appendChild(el("p", { class: "lbl", text: "Receiving wallet (Base)" }));
    var copy = el("button", { type: "button", class: "secondary", text: "Copy" });
    var addr = el("code", { class: "addr", text: u.safeAddress });
    copy.addEventListener("click", function () {
      var done = function () { copy.textContent = "Copied"; setTimeout(function () { copy.textContent = "Copy"; }, 1500); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(u.safeAddress).then(done, function () { selectText(addr); });
      else selectText(addr);
    });
    box.appendChild(el("div", { class: "addrrow" }, [addr, copy]));
    box.appendChild(el("p", { class: "hint", text: "USDC on Base contract (for checking): " }, [el("code", { text: u.usdcContract })]));

    var rep = u.report;
    var state = el("p", { role: "status" });
    if (rep) showReport(state, rep);
    var input = el("input", { id: "usdc-tx", type: "text", maxlength: "80", autocomplete: "off", spellcheck: "false", placeholder: "0x…" });
    if (rep && rep.status !== "rejected") input.value = rep.txHash;
    var send = el("button", { type: "submit", class: "secondary", text: rep && rep.status !== "rejected" ? "Update transaction hash" : "Send transaction hash" });
    var form = el("form", { novalidate: "novalidate" }, [
      el("div", { class: "field" }, [el("label", { for: "usdc-tx", text: "After sending, paste your transaction hash here" }), input]),
      send, state
    ]);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      send.disabled = true; state.textContent = "Saving…"; state.className = "";
      api("POST", "/api/aikin/usdc-tx", { txHash: input.value }).then(function (r) {
        send.disabled = false;
        if (r.status === 200 && r.body && r.body.ok) { showReport(state, r.body.report); send.textContent = "Update transaction hash"; return; }
        state.textContent = errText(r.body); state.className = "err";
      }, function () { send.disabled = false; state.textContent = ERRORS.gate_unavailable; state.className = "err"; });
    });
    box.appendChild(form);
    card.appendChild(box);
  }
  function showReport(state, rep) {
    clear(state);
    state.className = rep.status === "rejected" ? "err" : "ok";
    var msg = rep.status === "confirmed" ? "Payment confirmed. " : rep.status === "rejected" ? "That transaction couldn't be matched. Check it and paste the hash again. " : "Got it. Your payment is being checked by hand. ";
    state.appendChild(document.createTextNode(msg));
    state.appendChild(el("a", { href: "https://basescan.org/tx/" + encodeURIComponent(rep.txHash), target: "_blank", rel: "noopener noreferrer", text: "View on BaseScan" }));
  }
  function selectText(n) {
    try { var r = document.createRange(); r.selectNodeContents(n); var s = window.getSelection(); s.removeAllRanges(); s.addRange(r); } catch (_) {}
  }
  function render(v, why) {
    head();
    if (v.owner) card.appendChild(el("p", { class: "note" }, [el("a", { href: "/owner/aikin/", text: "Owner: open the applications screen" })]));
    var a = v.application;
    if (!v.signedIn) { intro(v); loginView(v, why); return; }
    if (a && a.status === "admitted") {
      card.appendChild(el("p", { class: "price", text: "You're in. You'll be added to AIKin by hand." }));
      if (a.memberNumber) card.appendChild(el("p", { class: "muted", text: "Member number " + a.memberNumber + "." }));
      return;
    }
    if (a && a.status === "approved") { payView(v); return; }
    if (a && a.status === "pending") {
      card.appendChild(el("h2", { text: "Your application is in" }));
      card.appendChild(el("p", { text: "Saint Chevalier reads every application. Come back to this page to see the answer." }));
      card.appendChild(steps(v));
      return;
    }
    intro(v);
    if (a && a.status === "declined") {
      var later = a.reapplyAfter && Date.parse(a.reapplyAfter) > Date.now();
      card.appendChild(el("p", { class: "note", text: later ? "Not this time. You can apply again after " + new Date(a.reapplyAfter).toLocaleDateString() + "." : "Not last time. You can apply again." }));
      if (later) return;
    }
    applyView(v);
  }
  function load(why) {
    api("GET", "/api/aikin/gate").then(function (r) {
      if (r.status === 200 && r.body && r.body.ok) { render(r.body, why); return; }
      head(); card.appendChild(el("p", { class: "err", text: errText(r.body) }));
    }, function () { head(); card.appendChild(el("p", { class: "err", text: ERRORS.gate_unavailable })); });
  }
  load();
})();
