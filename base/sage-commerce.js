// Sage commerce packet, local only, 2026-12-23. Wire after guard + offer
// engine. No deploy, no purchase. Sage finds, compares, brings the door,
// stops before pay. Approval is Saint word on exact item and live price.
// WWW premise: spend trade make. Gives and receives plain. No guaranteed
// income. ESS event pending Dragon seal, never minted by this packet.
function itemCard({ name, seller, url, price, shipping = 0, tax = 0, fees = 0, comps = [], targetSell = null, daysToSell = null, risk = null }) {
  if (!name || !seller || typeof price !== "number") return { ok:false, refuse:"name, seller, exact price required" };
  const totalCost = round(price + shipping + tax + fees);
  const sold = comps.filter(c => c && typeof c.price === "number");
  const compMedian = sold.length ? median(sold.map(c => c.price)) : null;
  const maxBuy = compMedian === null ? null : round(compMedian * 0.7 - shipping - tax - fees);
  const net = targetSell === null ? null : round(targetSell - totalCost);
  return { ok:true, card:{
    item:name, seller, url:url || null,
    price, shipping, tax, fees, total_cost:totalCost,
    comps:sold, comp_median:compMedian,
    max_buy:maxBuy,
    target_sell:targetSell, net,
    days_to_sell:daysToSell, risk:risk || "UNKNOWN",
    trade:"You give $" + totalCost + " total. You receive " + name + " from " + seller + ". No guaranteed income.",
    approval:"stop-before-pay, Saint word on exact item and live rechecked price",
    kingdom_card:"catalogue entry on arrival, XP intel filed",
    ess:"pending seal, 1 ESS sealed money event if sealed, not minted here"
  }};
}
function receipt({ card, sessionId, buyerEmail, deliveredAt }) {
  if (!card || !sessionId) return { ok:false, refuse:"card and session required" };
  return { ok:true, receipt:{ item:card.item, seller:card.seller, total_cost:card.total_cost,
    session:sessionId, buyer:buyerEmail || null,
    delivered_at:deliveredAt || new Date().toISOString(),
    kingdom_card:"filed on arrival", ess:"pending seal" }};
}
const round = n => Math.round(n * 100) / 100;
function median(a){ const s=[...a].sort((x,y)=>x-y); const m=Math.floor(s.length/2); return s.length%2 ? s[m] : round((s[m-1]+s[m])/2); }
export { itemCard, receipt };
