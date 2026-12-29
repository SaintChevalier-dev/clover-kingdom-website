/* Sage WWW shopping (2026-12-28, Saint Chevalier 2:45 PM CT).
   Guest: Sage safety-checks a found page (auth.cloverkingdom.net POST /api/universe/safety-check) BEFORE the WWW item is left
   parked on that exact page. The parked WWW item then offers "Use in WWW" (embedded only when the merchant allows framing AND the
   Webverse frame is allowed to show that site; otherwise an honest direct-open handoff, never a blank frame) and
   "Go to Website Directly", plus the third-party separation notice.
   Member: "Buy with Sage" opens a compact in-chat purchase card: item + verified merchant + shipping, then Stripe's own secure
   Payment Element (card details never touch this code, Sage, or storage), then an order tracker that says "on its way" only when
   the server's order record says on_its_way. Guests who ask Sage to buy get the WWW handoff plus one line: full in-chat assisted
   purchasing is a Member perk.
   All text is set with textContent. Nothing is written to browser storage. */
import { canEmbed } from "./sage-portal-core.js?v=1";

const AUTH = "https://auth.cloverkingdom.net";
export const THIRD_PARTY_NOTICE = "The WWW item checks a site's safety signals to help keep you away from malicious or scam sites. Third-party websites are outside Clover Kingdom's jurisdiction, and the Kingdom takes no responsibility for them. Anything you buy there is between you and that site.";
export const MEMBER_PERK_LINE = "Buying all the way through inside Sage chat is a Member perk. As a guest, the WWW item takes you to the checked page so you can finish shopping there.";
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const txt = (v, max) => String(v == null ? "" : v).replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
function btn(label, cls) { const b = el("button", "offer-chip find-btn " + (cls || ""), label); b.type = "button"; return b; }
function extLink(url, label, cls) { const a = el("a", "offer-chip " + (cls || "find-buy"), label); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer nofollow ugc"; return a; }

export function httpsUrl(raw) {
  let u; try { u = new URL(String(raw || "")); } catch (_) { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  return u.href;
}

async function post(path, body) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
  try {
    const r = await fetch(AUTH + path, { method: body === undefined ? "GET" : "POST", credentials: "include", cache: "no-store", headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, j: j || {} };
  } catch (_) { return { status: 0, j: { error: "network" } }; }
  finally { if (t) clearTimeout(t); }
}
async function get(path) {
  try {
    const r = await fetch(AUTH + path, { method: "GET", credentials: "include", cache: "no-store" });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, j: j || {} };
  } catch (_) { return { status: 0, j: { error: "network" } }; }
}

let memberP = null;
export function isMember() {
  if (!memberP) memberP = fetch(AUTH + "/api/me?quiet=1", { credentials: "include", cache: "no-store" }).then((r) => r.json()).then((j) => {
    if (!j || j.signedIn !== true) return false;
    if (j.isOwner === true || j.membershipPaid === true || j.libraryTier === "members") return true;
    const t = String(j.tierName || j.tier || "").toLowerCase();
    return t === "moderator" || t === "admin" || Number(j.tierLevel) >= 3;
  }).catch(() => false);
  return memberP;
}

const checks = new Map();
export function safetyCheck(url) {
  const key = String(url || "");
  if (!checks.has(key)) checks.set(key, post("/api/universe/safety-check", { url: key }).then((r) => (r.j && r.j.ok ? r.j : { ok: false, error: (r.j && r.j.error) || "unavailable", status: r.status })));
  return checks.get(key);
}

/* 2026-12-29: one crisp safety badge per WWW card.
   ok      ✓  safe / verified signals
   unknown ○  unable to detect / unverified (includes caution: not confirmed either way)
   unsafe  ✕  definitely not safe, tread carefully (warning signs or blocked) */
export const SAFETY_BADGE = {
  ok: { mark: "✓", label: "Safe signals", title: "Safety check passed: no warning signs found. A safety-signal check, not a guarantee." },
  unknown: { mark: "○", label: "Not verified", title: "Safety couldn't be verified for this page." },
  unsafe: { mark: "✕", label: "Not safe", title: "Warning signs found. Tread carefully." },
};
export function safetyClass(v) {
  if (!v || !v.ok) return "unknown";
  if (v.verdict === "passed") return "ok";
  if (v.verdict === "warning" || v.verdict === "blocked") return "unsafe";
  return "unknown";
}
export function safetyBadge(v) {
  const cls = safetyClass(v);
  const b = SAFETY_BADGE[cls];
  const verdict = v && v.ok ? String(v.verdict || "unverified") : "unavailable";
  return { cls, mark: b.mark, label: b.label, title: b.title, verdict };
}

export const VERDICT_LABEL = { passed: "Safety check passed", caution: "Safety check: caution", warning: "Safety check: warning signs", blocked: "Safety check: blocked", unverified: "Safety check: couldn't verify" };
export function verdictLines(v) {
  if (!v || !v.ok) return ["The safety check couldn't run just now, so the WWW item wasn't left on that page."];
  const lines = [];
  lines.push((v.https ? "Verified HTTPS" : "Not HTTPS") + (v.final_domain ? " · final site: " + txt(v.final_domain, 120) : "") + (v.http_status ? " · HTTP " + Number(v.http_status) : ""));
  if (Array.isArray(v.redirects) && v.redirects.length > 1) lines.push("Redirects followed: " + (v.redirects.length - 1) + " (each hop re-checked)");
  (Array.isArray(v.warnings) ? v.warnings : []).slice(0, 5).forEach((w) => lines.push((w.level === "danger" ? "⚠ " : "• ") + txt(w.text, 240)));
  if (v.verdict === "passed") lines.push("No warning signs found. This is a safety-signal check, not a guarantee.");
  return lines;
}

/* Can the WWW frame really show this page? Needs the merchant to allow framing AND this site's CSP frame-src to allow the host. */
export function frameDecision(v, url) {
  let host = ""; try { host = new URL(url).hostname.toLowerCase(); } catch (_) {}
  const merchantAllows = !!(v && v.ok && v.embed && v.embed.embeddable === true);
  const frameAllows = canEmbed(host);
  if (merchantAllows && frameAllows) return { embed: true, note: "" };
  if (!merchantAllows) return { embed: false, note: txt((v && v.final_domain) || host, 120) + " doesn't allow its pages to be shown inside other sites, so the WWW item hands you off to open it directly instead of showing a blank frame." };
  return { embed: false, note: txt((v && v.final_domain) || host, 120) + " allows embedding, but the Webverse WWW frame is limited to approved sites, so the WWW item hands you off to open it directly instead of showing a blank frame." };
}

function parkPortal(url, title, show) {
  const P = typeof window !== "undefined" ? window.sagePortal : null;
  if (!P || typeof P.open !== "function") return null;
  try { /* park the portal on the page without throwing its viewer over Sage's chat; "Use in WWW" opens the viewer when the page can embed */
  return P.open({ url, title: txt(title, 40) }, { viewer: false }); } catch (_) { return null; }
}

/* The parked WWW item panel for one result. Runs the safety check first; parks only when the check says safe_to_park. */
export async function handoff(card, item, opts = {}) {
  const old = card.querySelector(".www-handoff"); if (old) { old.remove(); if (!opts.rerun) return null; }
  const panel = el("div", "www-handoff"); panel.setAttribute("data-www-item", "checking");
  panel.appendChild(el("span", "www-handoff-title", "WWW item · checking this page before leaving it here…"));
  card.appendChild(panel);
  const v = await safetyCheck(item.url);
  panel.textContent = "";
  const parkUrl = httpsUrl(v && v.final_url) || httpsUrl(item.url);
  const verdict = v && v.ok ? v.verdict : "unavailable";
  panel.setAttribute("data-verdict", verdict);
  const sb = safetyBadge(v);
  panel.setAttribute("data-safety", sb.cls);
  const head = el("span", "www-handoff-title www-safety-badge");
  head.setAttribute("data-verdict", verdict); head.setAttribute("data-safety", sb.cls);
  head.setAttribute("title", sb.title);
  const mark = el("span", "www-safety-mark", sb.mark); mark.setAttribute("aria-hidden", "true");
  head.append(mark, el("span", "www-safety-label", sb.label));
  head.setAttribute("aria-label", "Safety: " + sb.label + ". " + sb.title);
  panel.appendChild(head);
  const det = el("details", "www-safety-details");
  det.appendChild(el("summary", "www-safety-summary", "Safety details"));
  det.appendChild(el("span", "www-safety-line", VERDICT_LABEL[verdict] || "Safety check unavailable"));
  verdictLines(v).forEach((l) => det.appendChild(el("span", "www-safety-line", l)));
  panel.appendChild(det);
  const safe = !!(v && v.ok && v.safe_to_park && parkUrl);
  if (safe) {
    panel.setAttribute("data-www-item", "parked");
    const parked = opts.noPark ? null : parkPortal(parkUrl, item.name, opts.auto !== false);
    const pl = el("span", "www-parked-line", "Left on the WWW: " + txt(v.final_domain, 120)); pl.hidden = true; panel.appendChild(pl);
    const row = el("span", "find-row www-choices");
    const use = btn("Use in WWW", "www-use");
    const direct = extLink(parkUrl, "Open seller", "www-direct");
    const stage = el("div", "www-stage"); stage.hidden = true;
    use.addEventListener("click", () => {
      stage.hidden = false; stage.textContent = "";
      const d = frameDecision(v, parkUrl);
      stage.setAttribute("data-frame", d.embed ? "embedded" : "direct_handoff");
      if (d.embed) {
        const P = window.sagePortal; if (P && typeof P.open === "function") { try { P.open({ url: parkUrl, title: txt(item.name, 40) }); } catch (_) {} }
        const f = document.createElement("iframe");
        f.className = "www-frame"; f.title = txt(item.name, 80) + " on " + txt(v.final_domain, 120);
        f.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms allow-popups");
        f.setAttribute("referrerpolicy", "no-referrer");
        f.src = parkUrl;
        stage.appendChild(f);
      } else {
        stage.appendChild(el("p", "www-frame-blocked", d.note));
        stage.appendChild(extLink(parkUrl, "Open " + txt(v.final_domain, 120) + " directly", "www-direct"));
      }
    });
    row.append(use, direct);
    panel.append(row, stage);
  } else {
    panel.setAttribute("data-www-item", "not_parked");
    if (sb.cls === "unsafe") panel.appendChild(el("span", "www-parked-line", "Not left on this page: warning signs found."));
    if (parkUrl && v && v.ok && v.verdict === "caution") panel.appendChild(extLink(parkUrl, "Open " + txt(v.final_domain, 120) + " yourself", "www-direct"));
  }
  const member = await isMember();
  if (safe && member) {
    const buy = btn("Buy with Sage", "www-buy-sage");
    buy.addEventListener("click", () => openPurchase(card, { ...item, url: parkUrl, domain: txt(v.final_domain, 120) || item.domain, verdict }));
    panel.appendChild(buy);
  } else if (!member && opts.buyAsk) {
    panel.appendChild(el("span", "www-member-perk", MEMBER_PERK_LINE));
  }
  const tp = el("details", "www-third-party-details");
  tp.appendChild(el("summary", null, "About third-party sites"));
  tp.appendChild(el("span", "www-third-party", THIRD_PARTY_NOTICE));
  panel.appendChild(tp);
  try { await streamlineCard(card); } catch (_) {}
  return { verdict, parked: safe, panel };
}

export function buyIntent(text) {
  const s = String(text || "");
  return /\b(?:buy|purchase|order)\b/i.test(s) && !/\b(?:compare|which one)\b/i.test(s);
}

/* 2026-12-29: streamlined card actions.
   Guest: safety badge + "Open seller".
   Member / owner: primary "Buy with Sage" + "Open seller" + a compact "More" menu (WWW view, catalogue, Kingdom checkout, consumable tracking).
   Secondary actions move into the menu; duplicates are hidden. */
const moved = new WeakSet();
function menuItem(node) { node.classList.add("www-more-item"); return node; }
export async function streamlineCard(card) {
  if (!card) return;
  const member = await isMember();
  card.setAttribute("data-viewer", member ? "member" : "guest");
  card.classList.add("www-streamlined");
  const mainRow = card.querySelector(":scope > .find-row");
  const seller = card.querySelector("a.find-buy:not(.www-direct)") || card.querySelector("a.find-buy");
  if (seller && !seller.hasAttribute("data-open-seller")) { seller.setAttribute("data-open-seller", "1"); seller.textContent = "Open seller"; seller.classList.add("www-open-seller"); }
  let actions = card.querySelector(":scope > .www-actions");
  if (!actions) { actions = el("span", "find-row www-actions"); if (mainRow) mainRow.insertAdjacentElement("afterend", actions); else card.appendChild(actions); }
  let more = actions.querySelector(".www-more");
  if (!more) {
    more = el("details", "www-more");
    more.appendChild(el("summary", "offer-chip find-btn www-more-toggle", "More"));
    more.appendChild(el("span", "www-more-list"));
  }
  const list = more.querySelector(".www-more-list");
  const move = (n) => { if (n && !moved.has(n)) { moved.add(n); list.appendChild(menuItem(n)); } };
  const panel = card.querySelector(".www-handoff");
  card.querySelectorAll(".www-direct").forEach((a) => { if (seller && a !== seller) a.hidden = true; else a.textContent = "Open seller"; });
  const buySage = panel ? panel.querySelector(".www-buy-sage") : null;
  if (member && buySage && buySage.parentNode !== actions) actions.appendChild(buySage);
  if (buySage) buySage.classList.add("www-primary");
  if (seller && seller.parentNode !== actions) actions.appendChild(seller);
  if (member && buySage && actions.firstChild !== buySage) actions.insertBefore(buySage, actions.firstChild);
  if (panel) {
    const use = panel.querySelector(".www-use");
    if (use) { if (member) move(use); else use.hidden = true; }
    const stage = panel.querySelector(".www-stage"); if (stage && stage.parentNode === panel) card.appendChild(stage);
  }
  card.querySelectorAll(".find-park, .www-check").forEach((b) => { if (member) move(b); else b.hidden = true; });
  if (member) card.querySelectorAll(".find-add, .find-own, .find-xp, .find-kingdom-buy, .find-kingdom-track, .find-assist").forEach((b) => move(b));
  if (!member) card.querySelectorAll(".find-add, .find-assist").forEach((n) => { n.hidden = true; });
  card.querySelectorAll(".find-member-only").forEach((n) => { n.hidden = true; });
  /* member buttons (member-checkout.js) and the assist button arrive asynchronously: fold them in when they land */
  if (!card.__wwwWatch && typeof MutationObserver === "function") {
    card.__wwwWatch = true;
    let queued = false;
    new MutationObserver(() => {
      if (queued) return; queued = true;
      setTimeout(() => { queued = false; const late = [...card.querySelectorAll(".find-add, .find-own, .find-xp, .find-kingdom-buy, .find-kingdom-track, .find-assist, .www-check")].some((n) => !moved.has(n) && !n.hidden && !n.closest(".www-more")); if (late) streamlineCard(card).catch(() => {}); }, 30);
    }).observe(card, { childList: true, subtree: true });
  }
  if (list.children.length) { if (more.parentNode !== actions) actions.appendChild(more); } else if (more.parentNode) more.remove();
  if (mainRow && ![...mainRow.children].some((n) => !n.hidden)) mainRow.hidden = true;
  card.setAttribute("data-streamlined", "1");
}

/* Called by www-find.js after results are drawn. Safety-checks every drawn result; auto-parks the first safe one. */
export async function afterResults(box, ask) {
  if (!box) return;
  const cards = Array.from(box.querySelectorAll(".find-card"));
  const buyAsk = buyIntent(ask);
  let autoDone = false;
  for (const c of cards) {
    const a = c.querySelector("a.find-buy"); if (!a) continue;
    const url = httpsUrl(a.getAttribute("href")); if (!url) continue;
    let domain = ""; try { domain = new URL(url).hostname.replace(/^www\./, ""); } catch (_) {}
    const nameEl = c.querySelector(".find-name");
    const priceEl = c.querySelector(".find-price");
    const pm = priceEl ? /\$([\d,]+(?:\.\d{2})?)/.exec(priceEl.textContent || "") : null;
    const item = { name: txt(nameEl ? nameEl.textContent : domain, 140), url, domain, price: pm ? pm[1] : null };
    const park = c.querySelector(".find-park");
    if (park) {
      const nb = park.cloneNode(true); nb.textContent = "Check & leave on the WWW";
      nb.addEventListener("click", () => handoff(c, item, { rerun: true, buyAsk }));
      park.replaceWith(nb);
    }
    /* 2026-12-29: every card gets its safety badge. Only the first safe page is parked, as before. */
    const parkedBefore = autoDone;
    const res = await handoff(c, item, { buyAsk, noPark: parkedBefore });
    if (res && res.parked) autoDone = true;
    try { await streamlineCard(c); } catch (_) {}
  }
}

/* ---------------- Member in-chat assisted purchase ---------------- */
const money = (c) => "$" + (Number(c) / 100).toFixed(2);
export function priceToCents(p) {
  const m = /^\$?\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)$/.exec(String(p || "").trim());
  return m ? Math.round(Number(m[1].replace(/,/g, "")) * 100) : null;
}
const PAY_ERRORS = {
  member_required: MEMBER_PERK_LINE,
  stripe_not_configured: "Secure payment isn't connected yet, so nothing was charged or authorized.",
  stripe_publishable_key_missing: "Stripe's secure card form isn't configured yet (publishable key missing), so nothing was charged or authorized.",
  item_checkout_live_off: "Member item purchases aren't switched on for live payments yet, so nothing was charged or authorized.",
  live_charges_disabled: "Live payments aren't switched on yet, so nothing was charged or authorized.",
  card_data_not_accepted: "Card details go only into Stripe's secure form.",
  shipping_required: "Add the shipping details.",
};
function field(label, input) { const l = el("label", "mp-field"); l.appendChild(el("span", null, label)); l.appendChild(input); return l; }
function inp(attrs) { const i = el("input"); for (const [k, v] of Object.entries(attrs)) i.setAttribute(k, v); return i; }

export function statusView(order) {
  const s = order && order.status;
  const steps = [
    { key: "awaiting_payment", label: "Payment" },
    { key: "payment_authorized", label: "Payment authorized" },
    { key: "order_queued_for_fulfillment", label: "Queued for the Kingdom to order from the seller" },
    { key: "on_its_way", label: "On its way" },
  ];
  const idx = steps.findIndex((x) => x.key === s);
  return { status: s, line: txt(order && order.status_line, 300), steps: steps.map((x, i) => ({ ...x, done: idx >= 0 && i <= idx && !(s === "awaiting_payment" && i === 0) })), ended: ["canceled", "failed", "refunded"].includes(s) };
}

function renderTracker(card, order) {
  let t = card.querySelector(".mp-tracker"); if (!t) { t = el("div", "mp-tracker"); card.appendChild(t); }
  t.textContent = "";
  const sv = statusView(order);
  t.setAttribute("data-status", String(sv.status || ""));
  t.appendChild(el("strong", "mp-order", "Order " + txt(order.id, 60)));
  const ol = el("ol", "mp-steps");
  sv.steps.forEach((s) => { const li = el("li", "mp-step" + (s.done ? " mp-done" : ""), s.label); li.setAttribute("data-step", s.key); ol.appendChild(li); });
  t.appendChild(ol);
  t.appendChild(el("p", "mp-status-line", sv.line));
  if (order.shipping_ref) t.appendChild(el("p", "mp-shipref", "Shipping ref: " + txt(order.shipping_ref, 60) + (order.ship_to ? " · ship to " + txt(order.ship_to.city, 80) + ", " + txt(order.ship_to.state, 2) : "")));
  if (!sv.ended && sv.status !== "on_its_way") {
    const r = btn("Refresh status", "mp-refresh");
    r.addEventListener("click", async () => {
      r.disabled = true;
      const got = await get("/api/member/purchase-orders/" + encodeURIComponent(order.id));
      r.disabled = false;
      if (got.j && got.j.ok && got.j.order) renderTracker(card, got.j.order);
    });
    t.appendChild(r);
  }
}

function mountStripe(card, intent) {
  const wrap = el("div", "mp-pay"); wrap.setAttribute("data-pay", "loading");
  wrap.appendChild(el("p", "mp-note", "Card details go only into Stripe's secure form below. Sage and the Kingdom never see or store your card number."));
  const frame = document.createElement("iframe");
  frame.className = "mp-pay-frame"; frame.title = "Secure card payment (Stripe)";
  frame.src = "/base/member-pay.html?v=1";
  frame.setAttribute("referrerpolicy", "no-referrer");
  wrap.appendChild(frame);
  const status = el("p", "mp-pay-status", "Loading Stripe's secure form…"); status.setAttribute("role", "status"); wrap.appendChild(status);
  const onMsg = async (ev) => {
    if (ev.origin !== window.location.origin || ev.source !== frame.contentWindow || !ev.data || typeof ev.data !== "object") return;
    const d = ev.data;
    if (d.type === "ckw-pay-ready") {
      frame.contentWindow.postMessage({ type: "ckw-pay-init", clientSecret: intent.client_secret, publishableKey: intent.publishable_key, amount: intent.order && intent.order.total_cents }, window.location.origin);
    } else if (d.type === "ckw-pay-mounted") { wrap.setAttribute("data-pay", "mounted"); status.textContent = "Enter your card in Stripe's secure form, then authorize payment."; }
    else if (d.type === "ckw-pay-error") { wrap.setAttribute("data-pay", "error"); status.textContent = txt(d.message, 240) || "Stripe's secure form couldn't load. Nothing was charged."; }
    else if (d.type === "ckw-pay-confirmed") {
      status.textContent = "Checking the payment with Stripe…";
      const s = await post("/api/member/purchase-orders/" + encodeURIComponent(intent.order.id) + "/sync", {});
      if (s.j && s.j.ok && s.j.order) { wrap.remove(); window.removeEventListener("message", onMsg); renderTracker(card, s.j.order); }
      else status.textContent = "We couldn't confirm the payment status yet. Use Refresh status in a moment.";
    }
  };
  window.addEventListener("message", onMsg);
  /* If the secure form never reports ready (for example this page isn't served from cloverkingdom.net, so the frame is refused),
     say so honestly instead of leaving an empty box. */
  setTimeout(() => {
    if (wrap.isConnected && wrap.getAttribute("data-pay") === "loading") {
      wrap.setAttribute("data-pay", "unavailable");
      frame.hidden = true;
      status.textContent = "Stripe's secure card form couldn't open on this page, so no card details can be entered here and nothing was charged or authorized. It opens on cloverkingdom.net once Stripe is configured.";
      const chk = btn("Check order status", "mp-check");
      chk.addEventListener("click", async () => {
        chk.disabled = true;
        const g = await post("/api/member/purchase-orders/" + encodeURIComponent(intent.order.id) + "/sync", {});
        chk.disabled = false;
        if (g.j && g.j.ok && g.j.order) { wrap.remove(); window.removeEventListener("message", onMsg); renderTracker(card, g.j.order); }
        else status.textContent = "The order status couldn't be read just now.";
      });
      wrap.appendChild(chk);
    }
  }, 8000);
  return wrap;
}

export async function openPurchase(host, item) {
  const old = host.querySelector(".mp-card"); if (old) { old.remove(); return; }
  const card = el("div", "mp-card"); card.setAttribute("data-step", "1");
  card.setAttribute("role", "group"); card.setAttribute("aria-label", "Buy with Sage");
  if (!(await isMember())) { card.appendChild(el("p", "www-member-perk", MEMBER_PERK_LINE)); host.appendChild(card); return card; }
  card.appendChild(el("strong", "mp-title", "Buy with Sage · Member"));
  card.appendChild(el("p", "mp-item", txt(item.name, 140)));
  card.appendChild(el("p", "mp-merchant", "Verified merchant: " + txt(item.domain, 120) + (item.verdict ? " · " + (VERDICT_LABEL[item.verdict] || "") : "")));
  const u = httpsUrl(item.url); if (u) card.appendChild(extLink(u, "See the page on " + txt(item.domain, 120), "mp-link"));
  const qty = inp({ type: "number", min: "1", max: "20", step: "1", "aria-label": "Quantity" }); qty.value = "1";
  const price = inp({ type: "text", inputmode: "decimal", maxlength: "12", placeholder: "Price on the seller's page, e.g. 28.79", "aria-label": "Price per item in dollars" });
  if (item.price) price.value = String(item.price);
  const name = inp({ type: "text", maxlength: "100", autocomplete: "shipping name", "aria-label": "Ship to name" });
  const line1 = inp({ type: "text", maxlength: "150", autocomplete: "shipping address-line1", "aria-label": "Street address" });
  const line2 = inp({ type: "text", maxlength: "150", autocomplete: "shipping address-line2", "aria-label": "Apartment, suite (optional)" });
  const city = inp({ type: "text", maxlength: "80", autocomplete: "shipping address-level2", "aria-label": "City" });
  const state = inp({ type: "text", maxlength: "2", autocomplete: "shipping address-level1", "aria-label": "State (2 letters)" });
  const zip = inp({ type: "text", maxlength: "10", inputmode: "numeric", autocomplete: "shipping postal-code", "aria-label": "ZIP code" });
  const grid = el("div", "mp-grid");
  grid.append(field("Quantity", qty), field("Price per item ($)", price), field("Ship to (name)", name), field("Street address", line1), field("Apt / suite (optional)", line2), field("City", city), field("State", state), field("ZIP", zip));
  card.appendChild(grid);
  const total = el("p", "mp-total"); card.appendChild(total);
  const upd = () => { const c = priceToCents(price.value); const q = Math.max(1, Math.min(20, Number(qty.value) || 1)); total.textContent = c ? "Total before shipping and tax: " + money(c * q) : ""; };
  price.addEventListener("input", upd); qty.addEventListener("input", upd); upd();
  const status = el("p", "mp-status"); status.setAttribute("role", "status");
  const next = btn("Confirm item & shipping", "mp-next");
  next.addEventListener("click", async () => {
    const c = priceToCents(price.value);
    if (!c) { status.textContent = "Enter the price shown on the seller's page."; return; }
    if (!u) { status.textContent = "That item link can't be used."; return; }
    next.disabled = true;
    const r = await post("/api/member/purchase-intent", {
      item_name: txt(item.name, 140), item_url: u, unit_price_cents: c, quantity: Math.max(1, Math.min(20, Number(qty.value) || 1)),
      shipping: { name: txt(name.value, 100), line1: txt(line1.value, 150), line2: txt(line2.value, 150), city: txt(city.value, 80), state: txt(state.value, 2), postal_code: txt(zip.value, 10), country: "US" },
    });
    next.disabled = false;
    if (r.j && r.j.ok && r.j.client_secret && r.j.publishable_key) {
      card.setAttribute("data-step", "2"); grid.remove(); next.remove(); total.remove(); status.remove();
      card.appendChild(el("p", "mp-step-label", "Step 2 · Secure payment · " + money(r.j.order.total_cents)));
      card.appendChild(mountStripe(card, r.j));
      return;
    }
    if (r.j && r.j.order) { card.setAttribute("data-step", "2"); grid.remove(); next.remove(); total.remove(); status.remove(); renderTracker(card, r.j.order); }
    const err = r.j && r.j.error;
    const line = PAY_ERRORS[err] || (err && /^shipping_/.test(err) ? "Check the shipping details (US addresses, 2-letter state, 5-digit ZIP)." : r.status === 403 ? MEMBER_PERK_LINE : "Payment couldn't be set up just now, so nothing was charged or authorized.");
    let s2 = card.querySelector(".mp-status") || el("p", "mp-status"); s2.setAttribute("role", "status"); s2.textContent = line; if (!s2.parentNode) card.appendChild(s2);
  });
  card.append(next, status);
  card.appendChild(el("p", "mp-note", "The Kingdom authorizes your payment through Stripe, then places the order with " + txt(item.domain, 120) + " for you. You'll see \"on its way\" here only once that order has actually shipped."));
  host.appendChild(card);
  try { price.focus(); } catch (_) {}
  return card;
}

const api = { safetyClass, safetyBadge, streamlineCard, handoff, afterResults, safetyCheck, verdictLines, frameDecision, buyIntent, openPurchase, statusView, isMember, THIRD_PARTY_NOTICE, MEMBER_PERK_LINE };
try { window.ckwWwwShopping = api; } catch (_) {}
export default api;
