/* Sage purchase portal, guest research on the homeroom.
   Discovery and handoff only. No card field, no pay action, no profile save, no auto-buy.
   Typed "yes" reveals the seller's own link. The page does not open it. */

export const THIRD_PARTY = "We are a third party. This hands you to the seller's site. Payment, delivery, and whether the item is real stay between you and that site.";
export const STOP_BEFORE_PAY = "Guest research stops before Pay.";
export const DELIVERY = "Delivery, shipping, and returns are between you and the seller's site.";
export const CLOSED_BUY = "Buying on request stays closed on this page.";

const PRICE_RE = /\$\d{1,5}(?:,\d{3})?(?:\.\d{2})?/;

export function visiblePrice(text) {
  const m = PRICE_RE.exec(String(text || ""));
  return m ? m[0] : "";
}

function privateIPv4(host) {
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!m) return false;
  const o = m.slice(1).map(Number);
  if (o.some((n) => n > 255)) return true;
  const [a, b] = o;
  return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
}

/* https public seller page. Kingdom checkouts and this site are not seller handoffs. */
export function safeHandoff(raw) {
  let u;
  try { u = new URL(String(raw || "")); } catch (_) { return null; }
  if (u.protocol !== "https:" || u.username || u.password) return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!host || host.includes(":") || host === "localhost" || host.endsWith(".localhost") || privateIPv4(host)) return null;
  if (/(^|\.)(stripe\.com|cloverkingdom\.net)$/.test(host)) return null;
  return { url: u.href.slice(0, 600), domain: host.replace(/^www\./, "") };
}

export function rowsFromSearch(search) {
  const results = search && Array.isArray(search.results) ? search.results : [];
  const rows = [];
  results.slice(0, 6).forEach((r) => {
    if (!r || typeof r !== "object") return;
    const link = safeHandoff(r.url);
    if (!link) return;
    const name = String(r.title || r.name || link.domain).replace(/\s+/g, " ").trim().slice(0, 140);
    const snippet = String(r.snippet || r.why || "").replace(/\s+/g, " ").trim().slice(0, 240);
    const total = visiblePrice(r.price) || visiblePrice(name + " " + snippet);
    rows.push({ name, seller: link.domain, url: link.url, snippet, total });
  });
  return rows.slice(0, 4);
}

export function approvalCard(row) {
  if (!row || !safeHandoff(row.url)) return null;
  return {
    item: row.name,
    seller: row.seller,
    total: row.total || "not shown on this page",
    delivery: DELIVERY,
    pay: false
  };
}

export function acceptYes(text) {
  return String(text || "").trim().toLowerCase() === "yes";
}

export function beginResearch() {
  return { phase: "research", row: null, handoff: null, error: "", pay: false };
}

export function selectRow(state, row) {
  const base = state && typeof state === "object" ? state : beginResearch();
  if (!approvalCard(row)) return { ...base, phase: "research", row: null, handoff: null, error: "bad_link", pay: false };
  return { phase: "awaiting-yes", row, handoff: null, error: "", pay: false };
}

/* Person's typed yes reveals the handoff. It does not pay, navigate, or store a card. */
export function submitYes(state, text) {
  const base = state && typeof state === "object" ? state : beginResearch();
  if (base.phase !== "awaiting-yes" || !base.row) return { ...base, handoff: null, error: "pick_first", pay: false };
  if (!acceptYes(text)) return { ...base, handoff: null, error: "yes_required", pay: false };
  const link = safeHandoff(base.row.url);
  if (!link) return { ...base, handoff: null, error: "bad_link", pay: false };
  return { phase: "handoff", row: base.row, handoff: link, error: "", pay: false };
}

/* Membered auto-buy stays closed. Operator typed yes is still required, and this page has no spend action. */
export function memberAutoBuy() {
  return { ok: false, closed: true, reason: "operator_yes_required", pay: false };
}
