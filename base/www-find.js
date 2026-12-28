/* Universe item finder + Kingdom community catalogue (2026-12-13, Saint Chevalier 4:23 PM CT). Sage's reply carries find: { query } when a Guest or a
   Member is looking for an item; base.js hands it here. This asks auth.cloverkingdom.net POST /api/universe/find (approved community items
   first, then the open web) and draws real results only: the seller's own link, a price only when the listing itself shows one.
   Every step is the person's choice: look, buy direct at the seller, add it to the Kingdom catalogue, tap "I own this", write XP intel, or stop.
   Guests keep nothing: the visit id below lives in page memory only (nothing is written to browser storage or cookies) and resets on refresh.
   Buying, delivery, shipping and returns are between the person and the seller's site; the Kingdom is not part of that order.
   All text goes in with textContent; links are re-checked (https only) before they are drawn. */
import { decorate as kingdomCheckoutDecorate } from "./member-checkout.js?v=1";
const AUTH = "https://auth.cloverkingdom.net";
const VISIT = (crypto && crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + String(Date.now())).replace(/[^A-Za-z0-9-]/g, "").slice(0, 64);
export const DELIVERY_NOTE = "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order.";
const CTRL = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g;
const txt = (v, max) => String(v == null ? "" : v).replace(CTRL, " ").replace(/\s+/g, " ").trim().slice(0, max);
export function safeLink(raw) {
  let u; try { u = new URL(String(raw || "")); } catch (_) { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase();
  if (!host.includes(".") || /(^|\.)(cloverkingdom\.net|stripe\.com)$/.test(host)) return null;
  return { url: u.href.slice(0, 600), domain: host.replace(/^www\./, "") };
}
export function countLine(n) { n = Number(n) || 0; return n === 1 ? "1 person has owned or used this" : n + " people have owned or used this"; }

async function post(path, body) {
  const ctl = typeof AbortController === "function" ? new AbortController() : null;
  const t = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
  try {
    const r = await fetch(AUTH + path, { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined });
    let j = null; try { j = await r.json(); } catch (_) { j = null; }
    return { status: r.status, j: j || {} };
  } catch (_) { return { status: 0, j: { error: "network" } }; }
  finally { if (t) clearTimeout(t); }
}
const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
function btn(label, cls) { const b = el("button", "offer-chip find-btn " + (cls || ""), label); b.type = "button"; return b; }
function outLink(link, label) { const a = el("a", "offer-chip find-buy", label || ("Buy direct at " + link.domain)); a.href = link.url; a.target = "_blank"; a.rel = "noopener noreferrer nofollow ugc"; return a; }
function quiet(box, line) { let q = box.querySelector(".find-quiet"); if (!q) { q = el("span", "find-quiet"); q.setAttribute("role", "status"); box.appendChild(q); } q.textContent = line; }

/* "Sage buys it for you" (Phase 2, guided checkout). Shown only when GET /api/buy/status says live (BUY_FOR_YOU=on on the auth Worker;
   it is OFF until the tax question is settled). Sage walks the person through buying on the seller's own site with their own card: the
   Kingdom never touches the item money and never asks for a shipping address. The assistance fee checkout is a stub ("not live yet"). */
let buyStatusP = null;
function buyStatus() {
  if (!buyStatusP) buyStatusP = fetch(AUTH + "/api/buy/status", { credentials: "include", cache: "no-store" }).then((r) => r.json()).catch(() => null);
  return buyStatusP;
}
const BUY_ERRORS = { over_guest_cap: "Guests can use this for items up to $500. You can still buy directly from the seller.", price_needed_for_guests: "Add the price you see on the seller's page first.",
  bad_price: "That price doesn't look right. Use a number like 249.99.", rate_limited: "That's a lot of walk-throughs for today. Try again tomorrow.", bad_url: "That link can't be used for this." };
function assistPanel(c, item, st) {
  const old = c.querySelector(".find-assist-panel"); if (old) { old.remove(); return; }
  const fee = st && st.fee ? st.fee : { usd: 3, placeholder: true };
  const p = el("div", "find-form find-assist-panel");
  p.appendChild(el("span", "find-why", "Sage walks you through buying it on " + item.domain + " with your own card. You type your address and card into the seller's site; the Kingdom never sees them."));
  p.appendChild(el("span", "find-price", "Assistance fee: $" + fee.usd + (fee.placeholder ? " (placeholder)" : "") + ". Fee checkout isn't live yet, so nothing is charged."));
  if (st && st.refundRule) p.appendChild(el("span", "find-why", txt(st.refundRule, 240)));
  p.appendChild(el("span", "find-disclaimer", DELIVERY_NOTE));
  const price = el("input"); price.name = "price"; price.inputMode = "decimal"; price.maxLength = 12; price.placeholder = "Price you see on the seller's page"; price.setAttribute("aria-label", "Price you see on the seller's page");
  if (item.price) price.value = String(item.price).replace(/^\$/, "");
  const go = btn("Start the walk-through", "find-assist-go");
  p.append(price, go);
  go.addEventListener("click", async () => {
    go.disabled = true;
    const r = await post("/api/buy/start", { name: item.name, url: item.url, price: txt(price.value, 12) });
    go.disabled = false;
    if (r.j && r.j.state === "not_live") { quiet(p, txt(r.j.message, 200) || "This isn't switched on yet."); return; }
    if (!r.j || !r.j.ok) { quiet(p, BUY_ERRORS[r.j && r.j.error] || "That couldn't start just now."); return; }
    price.remove(); go.remove();
    const ol = el("ol", "find-steps"); (Array.isArray(r.j.steps) ? r.j.steps : []).slice(0, 8).forEach((s) => ol.appendChild(el("li", null, txt(s, 300))));
    p.appendChild(ol);
    const link = safeLink(item.url); if (link) p.appendChild(outLink(link, "Open " + link.domain));
    if (r.j.fee && r.j.fee.line) p.appendChild(el("span", "find-price", txt(r.j.fee.line, 200)));
    const row = el("span", "find-row"), placed = btn("Placed", "find-assist-placed"), nope = btn("I couldn't finish", "find-assist-couldnt");
    const finish = async (outcome) => {
      placed.disabled = nope.disabled = true;
      const f = await post("/api/buy/finish", { id: r.j.id, outcome });
      if (f.j && f.j.ok) { row.remove(); quiet(p, txt(f.j.fee && f.j.fee.line, 240) || "Noted."); } else { placed.disabled = nope.disabled = false; quiet(p, "That didn't save. Try again."); }
    };
    placed.addEventListener("click", () => finish("placed")); nope.addEventListener("click", () => finish("couldnt"));
    row.append(placed, nope); p.appendChild(row);
  });
  c.appendChild(p);
}
async function addBuyButton(row, c, item) {
  const st = await buyStatus();
  if (!st || st.live !== true) return; /* switched off: no button at all */
  const b = btn("Have Sage walk you through buying", "find-assist");
  b.addEventListener("click", () => assistPanel(c, item, st));
  row.appendChild(b);
}

/* the submit form: name + link prefilled from a result (editable), or empty for something the person found themselves */
function submitForm(box, pre, query) {
  const old = box.querySelector(".find-form"); if (old) { old.remove(); return; }
  const f = el("form", "find-form");
  const n = el("input"); n.name = "name"; n.maxLength = 120; n.placeholder = "Item name"; n.value = pre ? pre.name : ""; n.setAttribute("aria-label", "Item name");
  const u = el("input"); u.name = "url"; u.type = "url"; u.maxLength = 600; u.placeholder = "https:// link to the seller's page"; u.value = pre ? pre.url : ""; u.setAttribute("aria-label", "Seller link");
  const w = el("input"); w.name = "why"; w.maxLength = 280; w.placeholder = "Why it's good (optional)"; w.value = pre && pre.why ? pre.why.slice(0, 280) : ""; w.setAttribute("aria-label", "Why it's good (optional)");
  const send = el("button", "offer-chip", "Send for review"); send.type = "submit";
  f.append(n, u, w, send);
  f.addEventListener("submit", async (e) => {
    e.preventDefault(); e.stopPropagation();
    const link = safeLink(u.value.trim());
    if (txt(n.value, 120).length < 2 || !link) { quiet(box, "Add a name and an https link to the seller's own page."); return; }
    send.disabled = true;
    const r = await post("/api/catalog/submit", { name: txt(n.value, 120), url: link.url, why: txt(w.value, 280), query: txt(query, 120) });
    send.disabled = false;
    if (r.j && r.j.ok) { f.remove(); quiet(box, r.j.already === "approved" ? "That one is already in the Kingdom catalogue. Thank you." : "Thanks. It's in the review queue, and mods check it before anyone else sees it."); }
    else quiet(box, r.status === 429 ? "That's a lot of adds for now. Try again later." : "That couldn't be sent. Check the name and link and try again.");
  });
  box.appendChild(f);
  try { n.focus(); } catch (_) {}
}

function catalogCard(item) {
  const link = safeLink(item.url); if (!link) return null;
  const c = el("div", "find-card find-community"); c.setAttribute("data-item", txt(item.id, 30));
  c.appendChild(el("span", "find-tag", "Community item"));
  c.appendChild(el("strong", "find-name", txt(item.name, 120)));
  if (item.why) c.appendChild(el("span", "find-why", txt(item.why, 280)));
  const cnt = el("span", "find-count", countLine(item.count)); c.appendChild(cnt);
  (Array.isArray(item.notes) ? item.notes : []).slice(0, 3).forEach((n) => c.appendChild(el("span", "find-note", "XP intel: " + txt(n.note, 500))));
  const row = el("span", "find-row");
  row.appendChild(outLink(link));
  const own = btn("I own this", "find-own");
  own.addEventListener("click", async () => {
    own.disabled = true;
    const r = await post("/api/catalog/own", { id: item.id, visit: VISIT });
    if (r.j && r.j.ok) { cnt.textContent = countLine(r.j.count); quiet(c, r.j.counted ? "Counted. Thank you." : "Already counted for this visit."); }
    else { own.disabled = false; quiet(c, "That didn't go through. Try again in a bit."); }
  });
  const xp = btn("Write XP intel", "find-xp");
  xp.addEventListener("click", () => {
    const old = c.querySelector(".find-form"); if (old) { old.remove(); return; }
    const f = el("form", "find-form"); const ta = el("textarea"); ta.maxLength = 500; ta.rows = 2; ta.placeholder = "What was it like? (optional, short; mods review it before it shows)"; ta.setAttribute("aria-label", "XP intel note");
    const s = el("button", "offer-chip", "Send"); s.type = "submit"; f.append(ta, s);
    f.addEventListener("submit", async (e) => {
      e.preventDefault(); e.stopPropagation();
      if (txt(ta.value, 500).length < 3) { quiet(c, "Write a few words first."); return; }
      s.disabled = true;
      const r = await post("/api/catalog/note", { id: item.id, visit: VISIT, note: txt(ta.value, 500) });
      s.disabled = false;
      if (r.j && r.j.ok) { f.remove(); cnt.textContent = countLine(r.j.count); quiet(c, "Thanks. Your note is in the review queue."); }
      else quiet(c, r.status === 429 ? "That's a lot of notes for now. Try again later." : "That note couldn't be sent (links aren't allowed).");
    });
    c.appendChild(f); try { ta.focus(); } catch (_) {}
  });
  row.append(own, xp); c.appendChild(row);
  addBuyButton(row, c, { name: txt(item.name, 120), url: link.url, domain: link.domain, price: null });
  kingdomCheckoutDecorate(row, c, { name: txt(item.name, 120), url: link.url, domain: link.domain, priceCents: null }); /* members-only Buy in Kingdom / Track as Consumable (member-checkout.js) */
  return c;
}
function webCard(res, query) {
  const link = safeLink(res.url); if (!link) return null;
  const c = el("div", "find-card find-web");
  c.appendChild(el("strong", "find-name", txt(res.name, 140)));
  if (res.why) c.appendChild(el("span", "find-why", "From the listing: " + txt(res.why, 240)));
  if (res.price && /^\$[\d,]+(?:\.\d{2})?$/.test(res.price)) c.appendChild(el("span", "find-price", "Listing shows " + res.price + " (check the seller for today's price)"));
  const row = el("span", "find-row");
  row.appendChild(outLink(link));
  const add = btn("Add to the Kingdom catalogue", "find-add");
  add.addEventListener("click", () => submitForm(c, { name: txt(res.name, 120), url: link.url, why: txt(res.why, 280) }, query));
  row.appendChild(add); c.appendChild(row);
  addBuyButton(row, c, { name: txt(res.name, 120), url: link.url, domain: link.domain, price: res.price && /^\$[\d,]+(?:\.\d{2})?$/.test(res.price) ? res.price : null });
  kingdomCheckoutDecorate(row, c, { name: txt(res.name, 120), url: link.url, domain: link.domain, priceCents: res.price && /^\$[\d,]+(?:\.\d{2})?$/.test(res.price) ? Math.round(Number(res.price.replace(/[$,]/g, "")) * 100) : null }); /* members-only (member-checkout.js) */
  return c;
}

/* -> the drawn box (or null). Shows results under Sage's reply and on the Universe screen. */
export async function show(log, query, opts) {
  if (!log || !query) return null;
  const q = txt(query, 120);
  const box = el("div", "msg msg-find"); box.setAttribute("data-find", q);
  const status = el("span", "find-status", "Checking the Kingdom catalogue" + (opts && opts.web ? " and the open web" : "") + "\u2026"); box.appendChild(status);
  const near = log.scrollHeight - log.scrollTop - log.clientHeight < 48;
  log.appendChild(box); if (near) log.scrollTop = log.scrollHeight;
  const r = await post("/api/universe/find", { query: q, ...(opts && opts.web ? { web: true } : {}) });
  status.remove();
  if (!r.j || !r.j.ok) { box.appendChild(el("span", "find-status", r.status === 429 ? "That's a lot of searches for now. Try again in a while." : "I couldn't search just now.")); return box; }
  const catalog = Array.isArray(r.j.catalog) ? r.j.catalog : [], web = r.j.web || {}, results = Array.isArray(web.results) ? web.results : [];
  if (catalog.length) {
    box.appendChild(el("span", "find-head", "From the Kingdom catalogue"));
    catalog.forEach((i) => { const c = catalogCard(i); if (c) box.appendChild(c); });
  }
  if (results.length) {
    box.appendChild(el("span", "find-head", "From the WWW"));
    results.forEach((x) => { const c = webCard(x, q); if (c) box.appendChild(c); });
  } else if (!catalog.length || (opts && opts.web)) {
    box.appendChild(el("span", "find-status", web.reason === "web_search_key_missing" || web.reason === "web_off"
      ? "I can't search stores on the open web yet, so I won't guess at products, prices or links."
      : "I didn't find a clear match out there, and I won't guess."));
  }
  const tail = el("span", "find-row find-tail");
  if (catalog.length && web.reason === "catalog_first") {
    const more = btn("Search the open web too", "find-more");
    more.addEventListener("click", () => { more.remove(); show(log, q, { web: true }); });
    tail.appendChild(more);
  }
  const mine = btn("Found one yourself? Add it", "find-own-add");
  mine.addEventListener("click", () => submitForm(box, null, q));
  tail.appendChild(mine); box.appendChild(tail);
  box.appendChild(el("span", "find-disclaimer", DELIVERY_NOTE));
  /* the Universe screen: the same real links, nothing more */
  const wall = catalog.map((i) => ({ title: "Community item: " + txt(i.name, 120), url: i.url, snippet: txt(i.why, 200) || countLine(i.count) }))
    .concat(results.map((x) => ({ title: txt(x.name, 140), url: x.url, snippet: txt(x.why, 200) })));
  if (wall.length && typeof window.updateUniverseScreen === "function") {
    try { window.updateUniverseScreen({ query: q, summary: catalog.length ? "From the Kingdom catalogue" : "From the WWW", results: wall, searched_at: r.j.searched_at, actor_tier: "guest", source: "find" }, { pulse: true }); } catch (_) {}
  }
  if (near) log.scrollTop = log.scrollHeight;
  return box;
}
const api = { show, countLine, safeLink };
try { window.ckwUniverseFind = api; } catch (_) {}
export default api;
