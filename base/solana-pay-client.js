// Solana USDC payment helper (2026-12-31). Room-agnostic: the Join screen and any future room panel (for example
// the Vault, DRAGON's room) call mountSolanaPay(container, options) and pass the container element to draw in.
// It only asks the auth Worker to start a checkout and to confirm it on-chain. It never holds keys, never signs,
// and never decides that a payment is paid: only the Worker's on-chain confirm grants a seat.
// Every node is created with the DOM API and every value is set with textContent or checked attributes.

export const SOLANA_AUTH_ORIGIN = "https://auth.cloverkingdom.net";

const REFERENCE_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

// A Solana Pay URL is shown only if it is exactly "solana:<base58 recipient>?..." with no whitespace.
export function safeSolanaPayUrl(url) {
  if (typeof url !== "string" || url.length > 1024 || /\s/.test(url)) return null;
  const m = /^solana:([1-9A-HJ-NP-Za-km-z]{32,44})\?/.exec(url);
  return m ? url : null;
}

async function postJson(fetchImpl, authOrigin, path, body) {
  const r = await fetchImpl(authOrigin + path, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  const data = await r.json().catch(() => null);
  return { status: r.status, data };
}

export async function startSolanaCheckout(opts = {}) {
  return postJson(opts.fetchImpl || fetch, opts.authOrigin || SOLANA_AUTH_ORIGIN, "/api/pay/solana/start", {});
}

export async function confirmSolanaCheckout(reference, opts = {}) {
  if (typeof reference !== "string" || !REFERENCE_RE.test(reference)) return { status: 400, data: { ok: false, error: "bad_reference" } };
  return postJson(opts.fetchImpl || fetch, opts.authOrigin || SOLANA_AUTH_ORIGIN, "/api/pay/solana/confirm", { reference });
}

function el(doc, tag, props = {}) {
  const n = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "text") n.textContent = v;
    else n.setAttribute(k, v);
  }
  return n;
}

export function messageFor(status, data) {
  const err = data && data.error;
  if (status === 401) return "Log in first, then pay with USDC.";
  if (err === "already_active") return "You're already a member.";
  if (err === "wallet_not_configured" || err === "solana_pay_not_configured") return "Paying with USDC isn't open yet. You can pay by card.";
  if (err === "checkout_expired") return "This payment request expired. Start a new one.";
  if (err === "payment_not_found" || status === 202) return "No payment found yet. If you just paid, wait a few seconds and press I've paid again.";
  if (err === "not_finalized") return "The payment is still being finalized. Wait a few seconds and press I've paid again.";
  if (err === "short_amount") return "The payment was less than the price. Nothing was unlocked.";
  if (err === "wrong_mint") return "That payment wasn't in USDC. Nothing was unlocked.";
  if (err === "wrong_recipient" || err === "no_payment_to_recipient") return "That payment didn't reach the right wallet. Nothing was unlocked.";
  if (err === "signature_already_used") return "That payment was already used. Nothing new was unlocked.";
  if (err === "guest_locked") return "This account can't start membership right now.";
  if (status === 429) return "Too many tries. Wait a bit and try again.";
  if (status >= 500) return "Couldn't check the payment right now. Try again shortly.";
  return "Something went wrong. Please try again.";
}

// Draws the flow inside "container" and returns { reset }. options:
//   authOrigin, fetchImpl, doc, buttonLabel, onPaid(result), onNeedLogin()
export function mountSolanaPay(container, options = {}) {
  if (!container) throw new Error("container_required");
  const doc = options.doc || container.ownerDocument || document;
  while (container.firstChild) container.removeChild(container.firstChild);
  let reference = null;

  const startBtn = el(doc, "button", { type: "button", class: "btn solana-pay-start", text: options.buttonLabel || "Pay with USDC (Solana)" });
  const panel = el(doc, "div", { class: "solana-pay-panel", hidden: "" });
  const lead = el(doc, "p", { class: "solana-pay-lead", text: "Open this link in your Solana wallet, or copy it, and approve the USDC payment there. Then press I've paid." });
  const link = el(doc, "a", { class: "solana-pay-link", rel: "noopener noreferrer" });
  const code = el(doc, "code", { class: "solana-pay-url" });
  const paidBtn = el(doc, "button", { type: "button", class: "btn solana-pay-confirm", text: "I've paid" });
  const note = el(doc, "p", { class: "solana-pay-note", role: "status" });
  link.appendChild(code);
  panel.appendChild(lead);
  panel.appendChild(link);
  panel.appendChild(paidBtn);
  container.appendChild(startBtn);
  container.appendChild(panel);
  container.appendChild(note);

  const say = (t) => { note.textContent = t || ""; };

  startBtn.addEventListener("click", async () => {
    startBtn.disabled = true;
    say("Making your payment request…");
    try {
      const { status, data } = await startSolanaCheckout(options);
      const url = data && data.ok ? safeSolanaPayUrl(data.url) : null;
      if (url && typeof data.reference === "string" && REFERENCE_RE.test(data.reference)) {
        reference = data.reference;
        link.setAttribute("href", url);
        code.textContent = url;
        panel.hidden = false;
        say("Send " + String(data.amount || "").replace(/[^0-9.]/g, "").slice(0, 20) + " USDC. This request expires in 30 minutes.");
      } else {
        if (status === 401 && typeof options.onNeedLogin === "function") options.onNeedLogin();
        say(messageFor(status, data));
      }
    } catch (_) {
      say("Couldn't reach the payment service. Try again shortly.");
    } finally {
      startBtn.disabled = false;
    }
  });

  paidBtn.addEventListener("click", async () => {
    if (!reference) return;
    paidBtn.disabled = true;
    say("Checking the payment on Solana…");
    try {
      const { status, data } = await confirmSolanaCheckout(reference, options);
      if (data && data.ok && data.paid) {
        panel.hidden = true;
        startBtn.hidden = true;
        say("Payment confirmed. Your membership is active. Welcome in.");
        if (typeof options.onPaid === "function") options.onPaid(data);
      } else {
        say(messageFor(status, data));
        if (data && data.error === "checkout_expired") { panel.hidden = true; reference = null; }
      }
    } catch (_) {
      say("Couldn't check the payment right now. Try again shortly.");
    } finally {
      paidBtn.disabled = false;
    }
  });

  return {
    reset() {
      reference = null;
      panel.hidden = true;
      startBtn.hidden = false;
      code.textContent = "";
      link.removeAttribute("href");
      say("");
    },
  };
}
