// Sage Deterministic Guard
// Stage only. Deploy on typed yes.

const DOORS = {
  spark: { price: 27, name: "Spark" },
  sme: { price: 33, name: "SME Pack 1" },
  book: { price: 33, name: "Book 1" }
};

function stripStripe(input) {
  if (!input || typeof input !== "string") return "";
  return input.replace(/https?:\/\/(buy\.stripe\.com|checkout\.stripe\.com)\/[^\s]+/gi, "[link stripped]");
}

function matchDoor(text) {
  const lower = (text || "").toLowerCase();
  if (lower.includes("spark")) return "spark";
  if (lower.includes("sme") || lower.includes("pack")) return "sme";
  if (lower.includes("book")) return "book";
  return null;
}

function cardFor(door) {
  if (!door || !DOORS[door]) return null;
  const d = DOORS[door];
  return `${d.name} — $${d.price}. Exact.`;
}

function process(input, guestId) {
  const cleaned = stripStripe(input);
  const door = matchDoor(cleaned);
  if (!door) return { guestId, card: null, stripped: cleaned !== input };
  return { guestId, card: cardFor(door), stripped: cleaned !== input };
}

module.exports = { process, stripStripe, matchDoor, cardFor, DOORS };
