/* Stripe Payment Element host page (2026-12-28). Loaded only inside the Member "Buy with Sage" card on cloverkingdom.net.
   Card details are typed into Stripe's iframe inside this page. This page never reads them, never stores them, and only tells the
   parent card (same origin) that Stripe confirmed, so the parent can ask the server for the real order status. */
(function () {
  var status = document.getElementById("pay-status"), go = document.getElementById("pay-go");
  var parentOrigin = window.location.origin;
  var stripe = null, elements = null, started = false;
  function tell(msg) { try { if (window.parent && window.parent !== window) window.parent.postMessage(msg, parentOrigin); } catch (_) {} }
  function say(t) { status.textContent = t; }
  function loadStripeJs() {
    return new Promise(function (resolve, reject) {
      if (window.Stripe) return resolve(window.Stripe);
      var s = document.createElement("script");
      s.src = "https://js.stripe.com/v3/"; s.async = true;
      s.onload = function () { window.Stripe ? resolve(window.Stripe) : reject(new Error("stripe_missing")); };
      s.onerror = function () { reject(new Error("stripe_load_failed")); };
      document.head.appendChild(s);
    });
  }
  window.addEventListener("message", function (ev) {
    if (ev.origin !== parentOrigin || ev.source !== window.parent || !ev.data || ev.data.type !== "ckw-pay-init" || started) return;
    var pk = String(ev.data.publishableKey || ""), cs = String(ev.data.clientSecret || "");
    if (!/^pk_(test|live)_[A-Za-z0-9]{8,}$/.test(pk) || !/^pi_[A-Za-z0-9]+_secret_[A-Za-z0-9]+$/.test(cs)) { say("Secure payment isn't configured correctly."); tell({ type: "ckw-pay-error", message: "Secure payment isn't configured correctly. Nothing was charged." }); return; }
    started = true;
    loadStripeJs().then(function (Stripe) {
      stripe = Stripe(pk);
      elements = stripe.elements({ clientSecret: cs, appearance: { theme: "stripe" } });
      var pe = elements.create("payment", { layout: "tabs" });
      pe.mount("#pay-element");
      pe.on("ready", function () { go.hidden = false; say("Enter your card in Stripe's secure form, then authorize payment."); tell({ type: "ckw-pay-mounted" }); });
      go.addEventListener("click", function () {
        go.disabled = true; say("Authorizing with Stripe…");
        stripe.confirmPayment({ elements: elements, redirect: "if_required" }).then(function (res) {
          if (res.error) { go.disabled = false; say(String(res.error.message || "The payment wasn't authorized.").slice(0, 200)); return; }
          var st = res.paymentIntent && res.paymentIntent.status;
          if (st === "requires_capture" || st === "succeeded" || st === "processing") { go.hidden = true; say("Sent to Stripe. Checking the order…"); tell({ type: "ckw-pay-confirmed" }); }
          else { go.disabled = false; say("The payment isn't authorized yet."); }
        }).catch(function () { go.disabled = false; say("The payment couldn't be confirmed. Try again."); });
      });
    }).catch(function () { say("Stripe's secure form couldn't load. Nothing was charged."); tell({ type: "ckw-pay-error", message: "Stripe's secure form couldn't load. Nothing was charged." }); });
  });
  tell({ type: "ckw-pay-ready" });
})();
