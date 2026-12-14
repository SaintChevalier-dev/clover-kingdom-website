"use strict";
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const front = readFileSync(join(root, "index.html"), "utf8");
const terms = readFileSync(join(root, "terms", "index.html"), "utf8");
const privacy = readFileSync(join(root, "privacy", "index.html"), "utf8");
const js = readFileSync(join(root, "base", "base.js"), "utf8");

test("front door has a Terms link, a membership screen without the DRAFT banner, and a join button", () => {
  assert.match(front, /href="\/terms\/"/);
  assert.match(front, /id="membership-required"/);
  assert.match(front, /id="join-membership-btn"/);
  assert.doesNotMatch(front, /DRAFT/); /* Jacob 2026-12-13 7:48 PM CT: Membership is open; the DRAFT banner is gone */
  assert.match(front, /\$33 per month/);
  assert.doesNotMatch(front, /essence score|proctored Kingdom courses/i);
  assert.match(front, /src="\/base\/base\.js\?v=\w+"/);
});

test("Terms page states the fee, canceling, draft refund policy, and no coupons", () => {
  assert.match(terms, /\$33 per month/);
  assert.match(terms, /Cancel anytime|cancel anytime/i);
  assert.match(terms, /DRAFT refund policy/);
  assert.match(terms, /Membership is never free/);
  assert.match(terms, /no coupon codes/i);
  assert.match(terms, /Stripe Tax is an open decision/);
  assert.match(terms, /href="\/privacy\/"/);
  assert.match(terms, /Rules of conduct/);
  assert.match(terms, /Breaking these rules can end your membership/);
  assert.match(terms, /illegal content/i);
  assert.match(terms, /harass/i);
  assert.match(terms, /private information/i);
  assert.match(terms, /jailbreak or abuse Sage/i);
  assert.match(terms, /\[JACOB DECIDES\]/);
  assert.match(terms, /not decided yet/);
});

test("Privacy links to Terms and says Stripe handles cards", () => {
  assert.match(privacy, /href="\/terms\/"/);
  assert.match(privacy, /payment is handled by Stripe/i);
});

test("join posts to billing checkout and the review flag opens the screen", () => {
  assert.match(js, /\/auth\/billing\/checkout/);
  assert.match(js, /membership"\) === "review"/);
  assert.match(js, /checkout\.stripe\.com/);
  assert.match(js, /PAID_LOGIN_GATE stays off/);
});
