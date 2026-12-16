/* Session proof for the homeroom. Page memory only.
   A finished Kingdom-intel check followed by an internet search with results sets the flag.
   A click by itself does not. The flag is not written to storage and dies with the tab.
   Stripe buy links keep their href. This module never navigates and never presses them. */

export function isStripeBuyLink(href) {
  try {
    const u = new URL(String(href || ""), "https://cloverkingdom.net");
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    return host === "buy.stripe.com" || host === "checkout.stripe.com";
  } catch (_) { return false; }
}

/* allow: the browser may follow the existing href. press is always false: callers must not navigate. */
export function gateClick(href, proof) {
  if (!isStripeBuyLink(href)) return { stripe: false, allow: true, press: false };
  if (!proof) return { stripe: true, allow: false, press: false, reason: "universe_first" };
  return { stripe: true, allow: true, press: false };
}

export function createSession() {
  const s = { click: false, pendingIntel: "", proof: false, awareness: [], lastSearch: "" };
  return {
    state() { return { click: s.click, proof: s.proof, pendingIntel: s.pendingIntel, lastSearch: s.lastSearch, awareness: s.awareness.map((a) => ({ kind: a.kind, label: a.label })) }; },
    noteClick() { s.click = true; },
    noteIntel(query) { s.pendingIntel = String(query || "").trim().slice(0, 200); },
    noteSearch(search) {
      const ok = !!(search && Array.isArray(search.results) && search.results.length);
      if (ok && s.pendingIntel.length >= 2) s.proof = true;
      s.pendingIntel = "";
      s.lastSearch = search && typeof search.query === "string" ? search.query.slice(0, 200) : "";
    },
    noteAwareness(kind, label) {
      s.awareness.push({ kind: String(kind || "").slice(0, 40), label: String(label || "").replace(/\s+/g, " ").trim().slice(0, 140) });
      if (s.awareness.length > 12) s.awareness.splice(0, s.awareness.length - 12);
    },
    proof() { return s.proof; }
  };
}
