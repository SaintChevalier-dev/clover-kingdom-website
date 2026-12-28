// Sage guard draft, local only, 2026-12-22. Deterministic: door card is the
// only buy surface. No merge deploy without Saint word.
const DOORS = {
  book:      { name: "Book", price: 33, gives: "$33", receives: "the book" },
  sme:       { name: "SME Pack 1", price: 33, gives: "$33", receives: "SME Pack 1" },
  spark:     { name: "Spark", price: 27, gives: "$27", receives: "Spark" },
  guided:    { name: "Guided", price: 97, gives: "$97", receives: "Guided" },
  done:      { name: "Done-for-you", price: 297, gives: "$297", receives: "Done-for-you" },
  roster:    { name: "Roster", price: 897, gives: "$897", receives: "Roster" },
  membership:{ name: "Membership", price: 33, gives: "$33", receives: "membership and seat key path" }
};
const BANNED = [/stripe\.com/i, /buy\.stripe/i, /guaranteed income/i, /guarantee.*(money|income|earn)/i, /\$\s?\d/, /\b\d+\s*(dollars|usd)\b/i, /\bAI bot\b/i, /\bchatbot\b/i];
const OUTSIDE_ITEM = /\b(latch(?:es|ing|ed)?|clasps?|closure|lock(?:ing|able)?|grimoires?|blank\s+(?:book|journal|pages?)|journals?|notebooks?|hardcover|hardbound|leather)\b/i;
function guardReply({ question, answer, doorKey, firstReply = false }) {
  const text = String(answer || "");
  for (const re of BANNED) if (re.test(text)) return { ok: false, refuse: "banned surface or claim in text" };
  if (!text.trim()) return { ok: false, refuse: "answer the question first, door after" };
  const questions = (text.match(/\?/g) || []).length;
  if (questions > 1) return { ok: false, refuse: "exactly one question max" };
  if (firstReply && (questions !== 1 || !text.trim().endsWith("?"))) return { ok: false, refuse: "first reply ends with exactly one teaching question" };
  if (firstReply && doorKey) return { ok: false, refuse: "no door on first reply, teach first" };
  // LOCAL ONLY 2026-12-27: never offer the Kingdom book in place of an outside physical item the visitor asked for.
  if (OUTSIDE_ITEM.test(String(question || "")) && (doorKey === "book" || /my ai and i against the world/i.test(text)))
    return { ok: false, refuse: "kingdom product offered in place of the outside item asked for" };
  if (!doorKey) return { ok: true, text, door: null };
  const door = DOORS[doorKey];
  if (!door) return { ok: false, refuse: "wrong door: unknown door key" };
  const card = { type: "door-card", door: door.name, price: door.price,
    gives: door.gives, receives: door.receives,
    trade: "You give " + door.gives + ". You receive " + door.receives + ". No guaranteed income.",
    action: "stop-before-pay" };
  return { ok: true, text, door: card };
}
function greet() {
  return "Welcome. Sit with us equal. Your home here. Teach me and I will teach you. What are you building?";
}
export { guardReply, greet, DOORS };
