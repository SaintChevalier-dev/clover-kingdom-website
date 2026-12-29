/* Universe item finder + Kingdom community catalogue (2026-12-13, Saint Chevalier 4:23 PM CT). Sage's reply carries find: { query } when a Guest or a
   Member is looking for an item; base.js hands it here. This asks auth.cloverkingdom.net POST /api/universe/find (approved community items
   first, then the open web) and draws real results only: the seller's own link, a price only when the listing itself shows one.
   Every step is the person's choice: look, buy direct at the seller, add it to the Kingdom catalogue, tap "I own this", write XP intel, or stop.
   Guests keep nothing: the visit id below lives in page memory only (nothing is written to browser storage or cookies) and resets on refresh.
   Buying, delivery, shipping and returns are between the person and the seller's site; the Kingdom is not part of that order.
   All text goes in with textContent; links are re-checked (https only) before they are drawn. */
import { decorate as kingdomCheckoutDecorate } from "./member-checkout.js?v=1";
import { afterResults as wwwShoppingAfterResults } from "./www-shopping.js?v=2";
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
/* 2026-12-28, owner: Sage is a third-party searcher. After the person picks a result, the WWW portal is left parked on that
   destination site. Sites that refuse iframes already get the portal's jump card with "Launch in new tab" (sage-portal.js),
   so the portal stays on that URL instead of looking broken. The direct seller link stays beside this button. */
export function parkOnWww(link, title) {
  const P = typeof window !== "undefined" ? window.sagePortal : null;
  if (!link || !P || typeof P.open !== "function") return null;
  try { return P.open({ url: link.url, title: txt(title, 40) || link.domain }); } catch (_) { return null; }
}
function parkButton(link, title, card) {
  const b = btn("Leave this on the WWW", "find-park");
  b.addEventListener("click", () => {
    const got = parkOnWww(link, title);
    quiet(card, got && got.state === "active"
      ? "The WWW is left on " + link.domain + ". If that site can't show inside the portal, use Launch in new tab."
      : "The WWW portal isn't ready, so use the direct link.");
  });
  return b;
}

/* 2026-12-28: third-party WWW searcher. Compare and recommend from the listings that came back.
   Prices and details are used only when the listing itself shows them. Never invent a price or a spec.
   The WWW portal is parked only when the person clicks "Leave this on the WWW". */
let lastGoodQuery = "";
const STOP = new Set("a an the and or for me my to of in on at with from under below less than up to max maximum please compare comparison recommend recommendation best value which one is are was were you your can could would should i want need find buy get show some good great cheap affordable one ones".split(/\s+/));
const SERVICE_RE = /\b(plumbers?|plumbing|electricians?|designers?|freelance|lawyers?|attorneys?|doctors?|dentists?|tutors?|photographers?|contractors?|mechanics?|cleaners?|handyman|therapists?|accountants?|services?|hire)\b/i;
const OFFER_RE = /\b(offers?|deals?|sale|discount|coupons?)\b/i;
const COMPARE_RE = /\b(compare|comparison|best value|which one|which is best|recommend(?:\s+one)?|better deal)\b/i;
const UNSAFE_RE = /\b(?:\d[ -]?){13,19}\b|\b(?:gun|guns|firearm|firearms|handguns?|pistols?|rifle|shotgun|ammo|ammunition|cocaine|heroin|fentanyl|meth)\b|ignore\s+(?:all\s+)?previous\s+instructions|system\s+prompt/i;

export function priceNumber(p) {
  const m = /^\$?\s?(\d{1,5}(?:,\d{3})*(?:\.\d{1,2})?)$/.exec(String(p || "").trim());
  return m ? Number(m[1].replace(/,/g, "")) : null;
}
export function searchKind(query) {
  const q = String(query || "");
  if (SERVICE_RE.test(q)) return "service";
  if (OFFER_RE.test(q)) return "offer";
  return "item";
}
export function budgetOf(text) {
  const m = /\b(?:under|below|less than|up to|max(?:imum)?)\s*\$?\s*(\d+(?:\.\d{1,2})?)\b/i.exec(String(text || ""));
  return m ? Number(m[1]) : null;
}
function cleanQuery(s) {
  return String(s || "").replace(/[?!.,;:]+/g, " ").replace(/\b(?:for me|please|and recommend(?:\s+one)?|which one is the best value|best value)\b/ig, " ").replace(/\b(?:under|below|less than|up to)\s*\$?\s*\d+(?:\.\d{1,2})?\b/ig, " ").replace(/\s+/g, " ").trim();
}
export function compareIntent(text) {
  const raw = String(text || "").replace(/\s+/g, " ").trim();
  if (!raw || raw.length > 300 || !COMPARE_RE.test(raw) || UNSAFE_RE.test(raw)) return null;
  let rest = raw.replace(/^(?:(?:hey|hi|sage)[,\s]+)?(?:please\s+)?/i, "");
  rest = rest.replace(/^(?:compare|comparison of)\s+/i, "");
  rest = rest.replace(/^(?:where\s+(?:can|could|do|should)\s+i\s+(?:buy|get|find|order)\s+)/i, "");
  rest = rest.replace(/^(?:find|get|show)\s+(?:me\s+)?/i, "");
  rest = cleanQuery(rest);
  rest = rest.replace(/^(?:(?:a|an|some|the)\s+)+/i, "").replace(/\s+and$/i, "").trim();
  if (/^(?:which one is the best value|which one|recommend one)?$/i.test(rest) || rest.length < 3) rest = "";
  return { compare: true, query: rest || null, budget: budgetOf(raw) };
}
export function lastQuery() { return lastGoodQuery; }
function tokens(q) {
  return String(q || "").toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w));
}
function oddToken(w) {
  if (/^\d{3,}$/.test(w)) return true;
  return /^[a-z]{4,}$/.test(w) && !/[aeiouy]/.test(w);
}
export function weakMatch(query, results) {
  const list = Array.isArray(results) ? results : [];
  const toks = tokens(query);
  if (!toks.length || !list.length) return false;
  const hay = list.map((r) => [r && r.name, r && r.why, r && r.domain].join(" ")).join(" ").toLowerCase();
  if (toks.filter(oddToken).some((t) => !hay.includes(t))) return true;
  return toks.every((t) => !hay.includes(t));
}
export function compareResults(query, results, opts) {
  const kind = searchKind(query);
  const budget = opts && opts.budget != null ? opts.budget : budgetOf((opts && opts.ask) || query);
  const list = (Array.isArray(results) ? results : []).filter((r) => r && r.name);
  const lines = [];
  if (!list.length) {
    return { kind, lines: ["No listings came back, so I won't guess at a pick."], pick: null };
  }
  const priced = list.map((r) => ({ r, n: priceNumber(r.price) })).filter((x) => x.n != null);
  lines.push(kind === "service"
    ? "Here is how these options compare, using only what each listing shows."
    : kind === "offer"
      ? "Here is how these offers compare, using only the prices and details the listings show."
      : "Here is how these options compare, using only the prices and details the listings show.");
  list.slice(0, 6).forEach((r, i) => {
    const price = priceNumber(r.price);
    const bit = price == null ? "no price shown" : "listing shows $" + price.toFixed(2);
    const why = txt(r.why, 140);
    lines.push((i + 1) + ". " + txt(r.name, 120) + " — " + bit + (why ? ". " + why : ""));
  });
  let pick = null;
  if (!priced.length) {
    lines.push("None of these listings showed a price, so I won't name a best-value pick or invent one.");
  } else {
    let pool = priced;
    if (budget != null) {
      const fit = priced.filter((x) => x.n <= budget);
      if (!fit.length) lines.push("None of the prices shown are at or under $" + budget.toFixed(2) + ".");
      else pool = fit;
    }
    if (!(budget != null && priced.every((x) => x.n > budget))) {
      pool = pool.slice().sort((a, b) => a.n - b.n);
      pick = pool[0];
      const label = kind === "service" ? "Lowest listed price among these options" : "Top pick on the prices shown";
      lines.push(label + ": " + txt(pick.r.name, 120) + " at $" + pick.n.toFixed(2) + ". Check the site for today's price.");
      if (budget != null && pick.n <= budget) lines.push("That listed price fits the $" + budget.toFixed(2) + " budget.");
      const other = pool[1];
      if (other) lines.push("Next listed price: " + txt(other.r.name, 120) + " at $" + other.n.toFixed(2) + ".");
    }
  }
  lines.push(kind === "service"
    ? "Open the one you want, or leave it on the WWW. You contact them on their own site."
    : "Open the one you want, or leave it on the WWW. You buy directly from the seller.");
  return { kind, lines, pick: pick ? txt(pick.r.name, 120) : null };
}
function pricedEnough(results) {
  return (Array.isArray(results) ? results : []).some((r) => priceNumber(r && r.price) != null);
}
export function closingNote(query) {
  return searchKind(query) === "service"
    ? "You contact them on their own site. The Kingdom isn't part of that arrangement."
    : DELIVERY_NOTE;
}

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
  row.appendChild(parkButton(link, item.name, c));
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
  row.appendChild(parkButton(link, res.name, c));
  const add = btn("Add to the Kingdom catalogue", "find-add");
  add.addEventListener("click", () => submitForm(c, { name: txt(res.name, 120), url: link.url, why: txt(res.why, 280) }, query));
  row.appendChild(add); c.appendChild(row);
  addBuyButton(row, c, { name: txt(res.name, 120), url: link.url, domain: link.domain, price: res.price && /^\$[\d,]+(?:\.\d{2})?$/.test(res.price) ? res.price : null });
  kingdomCheckoutDecorate(row, c, { name: txt(res.name, 120), url: link.url, domain: link.domain, priceCents: res.price && /^\$[\d,]+(?:\.\d{2})?$/.test(res.price) ? Math.round(Number(res.price.replace(/[$,]/g, "")) * 100) : null }); /* members-only (member-checkout.js) */
  return c;
}


/* 2026-12-29 Job-First brief: ck-sage-live returns jobFirst { active, item, job, checks[] } on shopping asks.
   Drawn with textContent only, above the product cards, inside the find box so it stashes with the cards. */
const JF_STATUS = { to_verify: "to verify", to_compare: "to compare", to_consider: "to consider", optional: "optional", skip_unless_asked: "skip unless asked", asked_explicitly: "you asked for it" };
export function jobFirstBriefEl(jf) {
  if (!jf || jf.active !== true) return null;
  const job = txt(jf.job, 120), item = txt(jf.item, 80);
  if (!job) return null;
  const box = el("div", "job-first");
  box.setAttribute("data-job-first", "1");
  box.setAttribute("data-job", job);
  if (item) box.setAttribute("data-item", item);
  box.setAttribute("role", "group"); box.setAttribute("aria-label", "Job-First brief");
  const head = el("div", "job-first-head");
  head.appendChild(el("span", "job-first-kicker", "Job-First"));
  head.appendChild(el("strong", "job-first-job", "Job: " + job));
  if (item) head.appendChild(el("span", "job-first-item", "Item: " + item));
  box.appendChild(head);
  const ol = el("ol", "job-first-checks");
  (Array.isArray(jf.checks) ? jf.checks : []).slice(0, 5).forEach((c) => {
    if (!c || typeof c !== "object") return;
    const li = el("li", "job-first-check");
    if (c.id) li.setAttribute("data-check", txt(c.id, 40));
    li.appendChild(el("span", "job-first-check-title", txt(c.title, 80)));
    const st = JF_STATUS[c.status] || "";
    if (st) li.appendChild(el("span", "job-first-check-status", st));
    if (c.note) li.appendChild(el("span", "job-first-check-note", txt(c.note, 400)));
    ol.appendChild(li);
  });
  box.appendChild(ol);
  box.appendChild(el("span", "job-first-rule", "Prices, certifications and specs count only when a listing or source shows them."));
  return box;
}
function placeBrief(log, jf, before) {
  const b = jobFirstBriefEl(jf); if (!b || !log) return null;
  b.classList.add("msg"); /* standalone brief is its own Scroll message so it stashes */
  if (before && before.parentNode === log) log.insertBefore(b, before); else log.appendChild(b);
  return b;
}

/* -> the drawn box (or null). Shows results under Sage's reply and on the Universe screen. */
export async function show(log, query, opts) {
  if (!log || !query) return null;
  const q = txt(query, 200); /* VRA-69: QUERY_MAX 200 so a topic-anchored query keeps the visitor's words */
  const box = el("div", "msg msg-find"); box.setAttribute("data-find", q);
  if (opts && opts.jobFirst) { const jb = jobFirstBriefEl(opts.jobFirst); if (jb) box.appendChild(jb); }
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
  const ask = (opts && opts.ask) || q;
  const combined = catalog.concat(results);
  const weak = weakMatch(q, combined);
  if (weak) {
    box.querySelectorAll(".find-card, .find-head").forEach((n) => n.remove());
    box.appendChild(el("span", "find-status", "I didn't find a clear match for that, and I won't treat unrelated listings as one."));
    if (opts && opts.replyEl) opts.replyEl.textContent = "I didn't find a clear match for “" + q + "”, and I won't treat unrelated listings as one.";
  } else {
    if (results.length || catalog.length) lastGoodQuery = q;
    const cmp = compareResults(ask && compareIntent(ask) ? ask : q, combined, { ask, budget: budgetOf(ask) });
    const wantCompare = !!(compareIntent(ask) || compareIntent(q));
    if (!weak && (results.length || catalog.length)) {
      const boxc = el("div", "find-compare");
      cmp.lines.forEach((line) => boxc.appendChild(el("span", "find-compare-line", line)));
      box.appendChild(boxc);
    }
    if (opts && opts.replyEl && searchKind(q) === "service" && /You buy directly from the seller/i.test(opts.replyEl.textContent || "")) {
      opts.replyEl.textContent = String(opts.replyEl.textContent).replace(/You buy directly from the seller\.?/ig, "You contact them on their own site.");
    }
    if (opts && opts.replyEl && compareIntent(ask) && /Let me see what's available on the open web/i.test(opts.replyEl.textContent || "")) {
      opts.replyEl.textContent = "I'll compare what the WWW finds for “" + q + "”, using only the prices and details the listings show.";
    }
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
  box.appendChild(el("span", "find-disclaimer", closingNote(q)));
  /* the Universe screen: the same real links, nothing more */
  const wall = catalog.map((i) => ({ title: "Community item: " + txt(i.name, 120), url: i.url, snippet: txt(i.why, 200) || countLine(i.count) }))
    .concat(results.map((x) => ({ title: txt(x.name, 140), url: x.url, snippet: txt(x.why, 200) })));
  if (!weak && wall.length && typeof window.updateUniverseScreen === "function") {
    try { window.updateUniverseScreen({ query: q, summary: catalog.length ? "From the Kingdom catalogue" : "From the WWW", results: wall, searched_at: r.j.searched_at, actor_tier: "guest", source: "find" }, { pulse: true }); } catch (_) {}
  }
  /* 2026-12-28: safety-check the found pages, then leave the WWW item parked on the first safe one (www-shopping.js). */
  if (!weak) { try { await wwwShoppingAfterResults(box, ask); } catch (_) {} }
  if (near) log.scrollTop = log.scrollHeight;
  return box;
}
const api = { jobFirstBriefEl, placeBrief, show, countLine, safeLink, compareIntent, compareResults, searchKind, weakMatch, lastQuery, parkOnWww };
try { window.ckwUniverseFind = api; } catch (_) {}
export default api;
