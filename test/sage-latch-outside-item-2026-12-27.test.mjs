// LOCAL ONLY 2026-12-27. Saint Chevalier's 9:14 and 9:15 AM CT latch-book playtest as unit checks.
import { guardReply } from "../base/sage-guard.js";
import { matchDoor, offer } from "../base/sage-offer-engine.js";
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const K = require("../base/kingdom-offers.js");
const Q1 = "hey sage i need help buying a book that can latch";
const Q2 = "it needs to look like a grimoire. a clasp or closure, something that allows the book to no longer open if i can stop it from doing so.";
const R2 = "You're looking for a book with a closure mechanism, like a clasp or a latch, that can keep it shut when you want it to be. That's a practical feature, not something I've seen in the Kingdom's written intelligence, but I can try to help you with that. One thing that may suit you: the book My AI and I Against the World, in the Clover Kingdom as an offer. Would you like to hear about it?";
test("latch ask gets no Kingdom book door", () => { assert.equal(matchDoor(Q1), null); assert.equal(matchDoor(Q2), null); });
test("plain book ask still gets the Kingdom book door", () => { assert.equal(matchDoor("tell me about the book").key, "book"); });
test("9:15 substitution reply is refused by the guard", () => { const g = guardReply({ question: Q2, answer: R2 }); assert.equal(g.ok, false); assert.match(g.refuse, /in place of/); });
test("book door refused on a latch ask through the engine path", () => { assert.equal(guardReply({ question: Q1, answer: "A clasp book fits.", doorKey: "book" }).ok, false); });
test("latch ask surfaces no Kingdom book chip", () => {
  const picked = K.catalogSageOffers(null, [], [], { q: Q1, reply: "" });
  assert.ok(!picked.buy.some((o) => o.id === "book"));
  assert.ok(K.outsideItemAsk(Q1));
});
