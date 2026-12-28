/* Members-only in-Webverse checkout + consumables card (2026-12-25, Track 4). Standing rule 2026-12-25: checkout inside the
   Kingdom is for membered players only. Guests and logged-in unpaid accounts are search-only: they see the seller's own link and a
   short members-only note, never a checkout button. The auth Worker enforces the same rule on the server (403 member_required),
   so hiding the buttons here is only the visible half.
   Members see "Buy in Kingdom" and "Track as Consumable" beside the direct seller link. "Buy in Kingdom" opens an in-page drawer
   where the member confirms the item, quantity and the price shown on the seller's page, then continues to Stripe Checkout.
   Nothing is charged until the member confirms on Stripe. Reorders are only ever prompted, never charged automatically. */
const AUTH = "https://auth.cloverkingdom.net";
export const MEMBER_ONLY_NOTE = "Buying inside the Kingdom is for members. You can still buy directly from the seller.";
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
function btn(label, cls) { const b = el("button", "offer-chip find-btn " + (cls || ""), label); b.type = "button"; return b; }
const money = (c) => "$" + (Number(c) / 100).toFixed(2);
export function priceToCents(p) {
  const m = /^\$?\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)$/.exec(String(p || "").trim());
  if (!m) return null;
  return Math.round(Number(m[1].replace(/,/g, "")) * 100);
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

async function call(method, path, body) {
  try {
    const r = await fetch(AUTH + path, { method, credentials: "include", cache: "no-store", headers: body !== undefined ? { "Content-Type": "application/json" } : {}, body: body !== undefined ? JSON.stringify(body) : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, j: j || {} };
  } catch (_) { return { status: 0, j: { error: "network" } }; }
}

const ERRORS = {
  member_required: MEMBER_ONLY_NOTE,
  stripe_not_configured: "Checkout isn't connected yet, so nothing was charged. You can still buy directly from the seller.",
  item_checkout_live_off: "Buying inside the Kingdom isn't switched on yet, so nothing was charged. You can still buy directly from the seller.",
  live_charges_disabled: "Buying inside the Kingdom isn't switched on yet, so nothing was charged. You can still buy directly from the seller.",
  unit_price_cents_required: "Enter the price shown on the seller's page.",
  checkout_unavailable: "Checkout couldn't open just now, so nothing was charged. Try again in a bit.",
  stripe_error: "Checkout couldn't open just now, so nothing was charged. Try again in a bit.",
};

function field(label, inp) { const l = el("label", "ckw-co-field"); l.appendChild(el("span", null, label)); l.appendChild(inp); return l; }
function input(type, value, attrs = {}) { const i = el("input"); i.type = type; if (value != null) i.value = value; for (const [k, v] of Object.entries(attrs)) i.setAttribute(k, v); return i; }

function drawer() {
  let d = document.getElementById("ckw-checkout-drawer");
  if (d) return d;
  d = el("aside", "ckw-checkout-drawer"); d.id = "ckw-checkout-drawer";
  d.setAttribute("role", "dialog"); d.setAttribute("aria-label", "Buy in Kingdom");
  const head = el("div", "ckw-co-head");
  head.appendChild(el("strong", null, "Buy in Kingdom"));
  const x = btn("Close", "ckw-co-close"); x.addEventListener("click", () => { d.hidden = true; });
  head.appendChild(x); d.appendChild(head);
  d.appendChild(el("div", "ckw-co-body"));
  d.appendChild(el("div", "ckw-co-consumables"));
  document.body.appendChild(d);
  return d;
}
function body(d) { return d.querySelector(".ckw-co-body"); }
function say(box, line) { let s = box.querySelector(".ckw-co-status"); if (!s) { s = el("p", "ckw-co-status"); s.setAttribute("role", "status"); box.appendChild(s); } s.textContent = line; }

export function openCheckout(item, opts = {}) {
  const d = drawer(); d.hidden = false;
  const b = body(d); b.textContent = "";
  b.appendChild(el("p", "ckw-co-item", item.name));
  b.appendChild(el("p", "ckw-co-seller", "Seller: " + item.domain));
  const qty = input("number", String(opts.quantity || 1), { min: "1", max: "20", step: "1", "aria-label": "Quantity" });
  const price = input("text", item.priceCents ? (item.priceCents / 100).toFixed(2) : "", { inputmode: "decimal", placeholder: "Price on the seller's page, e.g. 28.79", "aria-label": "Price per pack in dollars" });
  const track = input("checkbox", null, { "aria-label": "Track as consumable" }); track.checked = !!opts.track;
  const pack = input("number", String((opts.consumable && opts.consumable.pack_size) || 3), { min: "1", max: "100", step: "1", "aria-label": "Units per pack" });
  const thr = input("number", String((opts.consumable && opts.consumable.reorder_threshold) != null ? opts.consumable.reorder_threshold : 1), { min: "0", max: "100", step: "1", "aria-label": "Reorder when down to" });
  b.append(field("Quantity (packs)", qty), field("Price per pack ($)", price));
  const tl = el("label", "ckw-co-check"); tl.append(track, el("span", null, "Track as Consumable")); b.appendChild(tl);
  const cons = el("div", "ckw-co-cons"); cons.append(field("Units per pack", pack), field("Remind me to reorder when down to", thr));
  cons.hidden = !track.checked; track.addEventListener("change", () => { cons.hidden = !track.checked; });
  b.appendChild(cons);
  const total = el("p", "ckw-co-total"); b.appendChild(total);
  const upd = () => { const c = priceToCents(price.value); const q = Number(qty.value) || 1; total.textContent = c ? "Total before shipping and tax: " + money(c * q) : ""; };
  price.addEventListener("input", upd); qty.addEventListener("input", upd); upd();
  const go = btn(opts.reorder ? "Confirm reorder and continue to payment" : "Continue to payment", "ckw-co-go");
  go.addEventListener("click", async () => {
    const c = priceToCents(price.value);
    if (!c) { say(b, "Enter the price shown on the seller's page."); return; }
    go.disabled = true;
    const payload = { item_name: item.name, seller_url: item.url, unit_price_cents: c, quantity: Math.max(1, Math.min(20, Number(qty.value) || 1)), track_as_consumable: track.checked };
    if (track.checked) payload.consumable = { pack_size: Number(pack.value) || 3, reorder_threshold: Number(thr.value), reorder_qty: Number(pack.value) || 3, variant: item.variant || (opts.consumable && opts.consumable.variant) || undefined };
    const r = await call("POST", "/api/checkout/session", payload);
    if (r.j && r.j.ok && typeof r.j.checkout_url === "string" && /^https:\/\/checkout\.stripe\.com\//.test(r.j.checkout_url)) { window.location.assign(r.j.checkout_url); return; }
    go.disabled = false;
    say(b, ERRORS[r.j && r.j.error] || "Checkout couldn't open just now, so nothing was charged.");
  });
  b.appendChild(go);
  b.appendChild(el("p", "ckw-co-note", "You confirm the order on the payment page. The Kingdom then orders it from " + item.domain + " and ships it to the address you enter there."));
  renderConsumables(d);
  try { price.focus(); } catch (_) {}
}

export async function trackConsumable(item, card) {
  const r = await call("POST", "/api/consumables", { item_name: item.name, seller_url: item.url, pack_size: 3, current_stock: 3, reorder_threshold: 1, reorder_qty: 3, unit_price_cents: item.priceCents || undefined, variant: item.variant || undefined });
  const line = r.j && r.j.ok ? "Tracking it. Reorder 3-pack when down to 1." : (r.j && r.j.error === "already_tracked" ? "You're already tracking this one." : (r.status === 403 ? MEMBER_ONLY_NOTE : "That couldn't be saved. Try again in a bit."));
  let q = card.querySelector(".find-quiet"); if (!q) { q = el("span", "find-quiet"); q.setAttribute("role", "status"); card.appendChild(q); }
  q.textContent = line;
  const d = document.getElementById("ckw-checkout-drawer"); if (d && !d.hidden) renderConsumables(d);
}

export async function renderConsumables(d) {
  d = d || drawer();
  const box = d.querySelector(".ckw-co-consumables"); box.textContent = "";
  const r = await call("GET", "/api/consumables");
  if (!r.j || !r.j.ok) return;
  const list = Array.isArray(r.j.consumables) ? r.j.consumables : [];
  box.appendChild(el("strong", "ckw-co-sub", "Your consumables"));
  if (!list.length) { box.appendChild(el("p", null, "Nothing tracked yet.")); return; }
  for (const c of list) {
    const row = el("div", "ckw-co-crow"); row.setAttribute("data-consumable", c.id);
    row.appendChild(el("span", "ckw-co-cname", c.item_name + (c.variant ? " (" + c.variant + ")" : "")));
    const stock = el("span", "ckw-co-stock", c.current_stock + " left"); row.appendChild(stock);
    const used = btn("Used one", "ckw-co-used");
    used.addEventListener("click", async () => {
      used.disabled = true;
      const p = await call("PATCH", "/api/consumables/" + encodeURIComponent(c.id), { action: "use" });
      used.disabled = false;
      if (!p.j || !p.j.ok) { stock.textContent = "Couldn't update. Try again."; return; }
      stock.textContent = p.j.consumable.current_stock + " left";
      const old = row.querySelector(".ckw-co-reorder"); if (old) old.remove();
      if (p.j.needs_reorder && p.j.reorder) row.appendChild(reorderAsk(p.j.reorder));
    });
    row.appendChild(used);
    if (c.status === "needs_reorder") {
      const hit = (r.j.needs_reorder || []).find((n) => n.id === c.id);
      if (hit) row.appendChild(reorderAsk(hit.reorder));
    } else if (c.status === "paused") row.appendChild(el("span", "ckw-co-paused", "Paused"));
    box.appendChild(row);
  }
}

function reorderAsk(ro) {
  const w = el("div", "ckw-co-reorder");
  w.appendChild(el("span", null, ro.line));
  let domain = ""; try { domain = new URL(ro.seller_url).hostname.replace(/^www\./, ""); } catch (_) {}
  const yes = btn("Reorder " + ro.reorder_qty, "ckw-co-reorder-yes");
  yes.addEventListener("click", () => openCheckout({ name: ro.item_name, url: ro.seller_url, domain, priceCents: ro.unit_price_cents, variant: ro.variant }, { quantity: ro.quantity, track: true, consumable: ro.consumable, reorder: true }));
  w.appendChild(yes);
  return w;
}

/* Called by www-find.js for every result card. Members get the two buttons; everyone else gets the members-only note. */
export async function decorate(row, card, item) {
  if (!row || !card || !item || !item.url) return;
  if (await isMember()) {
    const buy = btn("Buy in Kingdom", "find-kingdom-buy");
    buy.addEventListener("click", () => openCheckout(item));
    const tr = btn("Track as Consumable", "find-kingdom-track");
    tr.addEventListener("click", () => trackConsumable(item, card));
    row.append(buy, tr);
  } else {
    row.appendChild(el("span", "find-member-only", MEMBER_ONLY_NOTE));
  }
}

/* Return from Stripe: show the real order status from the server, never a guessed "placed". */
async function onReturn() {
  try {
    const u = new URL(window.location.href);
    const st = u.searchParams.get("ckw_order"), id = u.searchParams.get("order");
    if (!st || !id || !(await isMember())) return;
    const d = drawer(); d.hidden = false; const b = body(d); b.textContent = "";
    if (st === "cancel") { say(b, "Checkout was cancelled. Nothing was charged."); return; }
    const r = await call("GET", "/api/checkout/orders/" + encodeURIComponent(id));
    const s = r.j && r.j.order && r.j.order.status;
    say(b, s === "paid_pending_fulfillment" || s === "fulfilled" ? "Payment received. The Kingdom is ordering it from the seller for you."
      : s === "pending_payment" ? "Payment is still being confirmed. Check back in a moment."
      : "We couldn't confirm this order yet.");
    renderConsumables(d);
  } catch (_) {}
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", onReturn); else onReturn();
}
