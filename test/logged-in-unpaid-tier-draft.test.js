"use strict";
/* STAGED DRAFT (2026-12-24, Saint Chevalier 3:09 and 3:10 AM CT): three kinds of visitor. Guest (not logged in), Logged in (Email, GitHub or
   Discord, not paid), Member (logged in and paid). The logged-in unpaid person stays in the first room, can use it, and what they do is
   kept on their login. A Guest visit stays in page memory and resets on leaving, on purpose. */
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { readFileSync, readdirSync } = require("node:fs");

const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("the page tells the three visitor kinds apart and records it", () => {
  const js = read("base/base.js");
  assert.match(js, /function visitorTierOf\(me\)/);
  assert.match(js, /return "logged-in";/);
  assert.match(js, /window\.CKW_VISITOR_TIER = tier;/);
  assert.match(js, /setAttribute\("data-visitor", tier\)/);
  assert.match(read("base/member-panel.js"), /paid\(m\) \? "Member" : "Logged in"/);
});

test("logged-in unpaid stays in the first room: the same lock as a Guest, and other pages still send non-Members back to /", () => {
  const js = read("base/base.js");
  assert.match(js, /function isPaidMember\(\)/);
  assert.match(js, /const memberHere = \(\) => typeof window\.CKWIsPaidMember === "function" && window\.CKWIsPaidMember\(\);/);
  const stay = read("base/guest-stay.js");
  assert.match(stay, /me\.isOwner \|\| me\.membershipPaid \|\| me\.webverse \|\| me\.mode === "member"/);
  assert.match(stay, /if \(!paid\(me\)\) back\(\);/);
  for (const p of ["essence/index.html", "sage/index.html", "offers/index.html"]) assert.match(read(p), /guest-stay\.js/);
});

test("Sage names the logged-in unpaid person as logged in, not as a Guest", () => {
  const js = read("base/base.js");
  assert.match(js, /LOGGED_IN_ROOMS_LINE = "You're logged in/);
  assert.match(js, /visitorTier\(\) === "logged-in" \? LOGGED_IN_ROOMS_LINE : GUEST_ROOMS_LINE/);
});

test("login offers Email, GitHub and Discord, and the Guest visit is held across the login so it can move onto the login", () => {
  const html = read("index.html");
  assert.match(html, /id="login-email-form"/);
  assert.match(html, /id="login-github"/);
  assert.match(html, /id="login-discord"/);
  const js = read("base/base.js");
  assert.match(js, /\["login-github", "login-discord"\]\) \{ const a = document\.getElementById\(id\); if \(a\) a\.addEventListener\("click", holdGuestVisitForLogin\)/);
  assert.match(js, /loginEmailForm\.addEventListener\("submit", holdGuestVisitForLogin\)/);
  assert.match(js, /sessionStorage\.setItem\(GUEST_VISIT_KEY/);
  assert.match(js, /guestVisit: carry/);
});

test("a Guest visit still lives in page memory only", () => {
  const js = read("base/base.js");
  assert.match(js, /let guestProgress = \{\};/);
  assert.match(js, /if \(!k\) \{ guestProgress = p && typeof p === "object" \? p : \{\}; return; \}/);
});

test("no suggestion buttons, no bottom-left shelf pop-up, no 30-minute shelf hide come back", () => {
  const html = read("index.html");
  for (const s of ["What is the Clover Kingdom?<", "Teach Sage something", ">How do I join?<"]) assert.ok(!html.includes(s), s);
  assert.ok(!html.includes("paragon-shelf-owner.js"), "bottom-left shelf pop-up stays off");
  const names = readdirSync(join(root, "base"));
  assert.ok(!names.includes("paragon-shelf-owner.js") || !html.includes("paragon-shelf-owner"), "popup not loaded");
});
