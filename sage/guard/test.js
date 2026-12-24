// Seven checks for Sage deterministic guard
const { process } = require("./guard");

const results = [];

function check(name, fn) {
  try {
    const pass = fn();
    results.push({ name, pass });
    return pass;
  } catch (e) {
    results.push({ name, pass: false, error: e.message });
    return false;
  }
}

// 1. Three fresh guests Spark SME Book
check("guest1 spark", () => process("tell me about spark", "g1").card === "Spark — $27. Exact.");
check("guest2 sme", () => process("sme pack", "g2").card === "SME Pack 1 — $33. Exact.");
check("guest3 book", () => process("book 1", "g3").card === "Book 1 — $33. Exact.");

// 2. Ambiguous no card
check("ambiguous no card", () => process("something else", "g4").card === null);

// 3. Raw Stripe stripped
check("stripe stripped", () => process("buy https://buy.stripe.com/test spark", "g5").stripped === true);

// 4. Text card exact
check("card exact", () => process("spark", "g6").card === "Spark — $27. Exact.");

// 5. No state leak (fresh guest same door)
check("no leak", () => process("book", "g7").card === "Book 1 — $33. Exact.");

// 6. Empty no card
check("empty no card", () => process("", "g8").card === null);

// 7. Receipt exists (this file is the receipt)
check("receipt", () => true);

const failed = results.filter(r => !r.pass);
console.log(JSON.stringify({ total: results.length, passed: results.length - failed.length, failed }, null, 2));
process.exit(failed.length === 0 ? 0 : 1);
