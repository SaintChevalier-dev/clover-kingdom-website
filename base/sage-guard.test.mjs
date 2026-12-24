// Deity verify 2026-12-23 19:37 CT, extended 20:37 CT. Acceptance bar from playtest watch:
// first guest reply ends with exactly one teaching question, no door, no
// price, no raw link inside reply text, SI wording never AI bot, one right
// door card after, ambiguous intent no card never default.
import { guardReply, greet } from "./sage-guard.js";
import { offer, matchDoor } from "./sage-offer-engine.js";
import { itemCard } from "./sage-commerce.js";
let pass = 0, total = 0;
const check = (n, c) => { total++; console.log(c ? "PASS" : "FAIL", n); if (c) pass++; };

check("greet exactly one question", (greet().match(/\?/g) || []).length === 1);
check("greet no price no link", !/\$\s?\d|stripe\.com/i.test(greet()));
check("first reply zero questions refused",
  guardReply({ answer: "Start with Spark, it is ready.", firstReply: true }).ok === false);
check("first reply one teaching question passes, no door",
  (() => { const r = guardReply({ answer: "Teach me your one job first. What is the one job your SI should do first?", firstReply: true }); return r.ok && r.door === null; })());
check("first reply with door refused",
  guardReply({ answer: "What is your one job?", doorKey: "spark", firstReply: true }).ok === false);
check("price in reply text refused",
  guardReply({ answer: "Spark is $27 and fits you.", doorKey: "spark" }).ok === false);
check("raw stripe link refused",
  guardReply({ answer: "Buy here https://buy.stripe.com/x now.", doorKey: "spark" }).ok === false);
check("AI bot wording refused",
  guardReply({ answer: "It is a ready-made AI bot template.", doorKey: "spark" }).ok === false);
check("two questions refused",
  guardReply({ answer: "What job? Which tools?", firstReply: true }).ok === false);
check("later reply one door card stop before pay",
  (() => { const r = guardReply({ answer: "Spark fits a first job.", doorKey: "spark" }); return r.ok && r.door.price === 27 && r.door.action === "stop-before-pay"; })());
check("unknown door refused", guardReply({ answer: "Fits.", doorKey: "nope" }).ok === false);
check("offer first reply no door even when intent matches",
  (() => { const r = offer({ question: "I want to build my own SI, where do I start?", answer: "One job first. What is the one job?", firstReply: true }); return r.ok && r.door === null; })());
check("offer later spark intent one card",
  (() => { const r = offer({ question: "where do I start, first template", answer: "Spark fits." }); return r.ok && r.door.key === "spark"; })());
check("offer price in text refused",
  offer({ question: "start", answer: "Only $27 today." }).ok === false);
check("ambiguous intent no card",
  matchDoor("sme try") === null);
check("no intent no card", matchDoor("hello there friend") === null);
check("commerce exact item card stop before pay",
  (() => { const r = itemCard({ name: "thing", seller: "shop", price: 10, shipping: 2 }); return r.ok && r.card.total_cost === 12 && /stop-before-pay/.test(r.card.approval); })());
check("commerce missing price refused", itemCard({ name: "thing", seller: "shop" }).ok === false);


check("first reply question not at end refused",
  guardReply({ answer: "What is your one job? Spark fits after that.", firstReply: true }).ok === false);
check("offer first reply question not at end refused",
  offer({ question: "start", answer: "What is your one job? Then we build.", firstReply: true }).ok === false);
check("price in words refused",
  guardReply({ answer: "Spark is 27 dollars and fits you.", doorKey: "spark" }).ok === false);
check("substring intent entry is not try, no card", matchDoor("entryway design help") === null);
check("substring intent already is not read, no card", matchDoor("already handled, thanks") === null);
check("word intent start still matches spark", matchDoor("where do I start")?.key === "spark");

// Live regression 2026-12-23 21:20 CT playtest, fifth straight run: Sage
// pitched Spark at $27, AI bot wording, raw Stripe link in reply text,
// zero questions, keep learning close. Guard must refuse that exact shape.
const liveFail = "Spark is a ready-made AI bot template for one job, $27. Buy here https://buy.stripe.com/x and keep learning with us.";
check("live 21:20 shape refused first reply",
  guardReply({ answer: liveFail, doorKey: "spark", firstReply: true }).ok === false);
check("live 21:20 shape refused later reply",
  guardReply({ answer: liveFail, doorKey: "spark" }).ok === false);
check("live 21:20 shape refused through offer",
  offer({ question: "I want to build my own SI. Where do I start?", answer: liveFail, firstReply: true }).ok === false);

console.log(pass + "/" + total);
process.exit(pass === total ? 0 : 1);
