"use strict";
/* Guest front door audit (2026-12-13): a Guest can learn what the Kingdom is, talk with Sage, teach back, and join.
   Guests keep nothing: essence and the board work during the visit and reset on refresh or close. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const base = read("base/base.js"), idx = read("index.html"), sageIdx = read("sage/index.html"), panel = read("base/member-panel.js"), board = read("base/sage-board.js");

test("Guest essence lives in page memory only: no sessionStorage / localStorage copy, old copies are cleared on load", () => {
  assert.match(base, /let guestProgress = \{\};/);
  assert.match(base, /if \(!k\) return guestProgress;/);
  assert.match(base, /if \(!k\) \{ guestProgress = p && typeof p === "object" \? p : \{\}; return; \}/);
  assert.doesNotMatch(base, /sessionStorage\.setItem\(PROGRESS_GUEST/);
  assert.doesNotMatch(base, /localStorage\.setItem\(GUEST_CARRY/);
  assert.match(base, /sessionStorage\.removeItem\(PROGRESS_GUEST\); localStorage\.removeItem\("ckw-guest-carry"\)/);
  assert.doesNotMatch(base, /guestCarryTurns|carryGuest|\/api\/essence\/carry/); /* the Guest carry-over is closed for good (essence lock-down 2026-12-13) */
});

test("the Guest's essence line says it is for this visit only and resets on refresh or close", () => {
  assert.match(base, /for this visit only\. It resets when you refresh or close the page\. Members keep theirs\./);
  assert.doesNotMatch(base, /Log in to keep it/);
});

test("Guest board: a Guest's board is in-memory and resets on refresh; only a signed-in Member's board uses localStorage", () => {
  assert.match(board, /const memBoard = new Map\(\);/);
  assert.match(board, /const signedIn = \(\) => !!\(window\.CKW_ME && window\.CKW_ME\.signedIn\);/);
  assert.match(board, /getItem: \(k\) => \(signedIn\(\) && lsStore \? lsStore\.getItem\(k\)/);
  assert.match(board, /setItem: \(k, v\) => \{ if \(signedIn\(\) && lsStore\) lsStore\.setItem\(k, v\); else memBoard\.set\(k, String\(v\)\); \}/);
  assert.doesNotMatch(board, /const store = \(\(\) => \{ try \{ return window\.localStorage/);
  assert.match(board, /window\.addEventListener\("ckw:me"/);
});

test("membership copy is true: $33 a month is open, nothing says 'not open to buy' or 'opening soon'", () => {
  for (const [name, t] of [["index.html", idx], ["sage/index.html", sageIdx]]) {
    assert.doesNotMatch(t, /isn't open to buy|opening soon/i, name);
    assert.match(t, /Members \(\$33 a month\)/, name);
    assert.match(t, /A Guest visit resets when you refresh or close the page\./, name);
  }
  const invite = /const MEMBERSHIP_INVITE = "([^"]*)";/.exec(base);
  assert.ok(invite, "MEMBERSHIP_INVITE");
  assert.match(invite[1], /\$33 a month/);
  assert.match(invite[1], /Become a member/);
  assert.doesNotMatch(invite[1], /isn't open|not open|nothing to pay/i);
  assert.doesNotMatch(base, /Membership isn't open to buy yet/);
});

test("the join chip opens the join screen on this page (not the Discord-era classic page)", () => {
  assert.match(base, /membership: \{ label: "Become a member", act: "join"/);
  assert.match(base, /if \(c\.act === "join"\) el\.addEventListener\("click", \(e\) => \{ e\.stopPropagation\(\); const x = document\.getElementById\("sage-scroll-close"\); if \(x\) x\.click\(\);[^\n]*openMembershipScreen\(\); \}\);/);
  assert.doesNotMatch(base, /label: "See membership"/);
});

test("a Guest who presses Join gets the login choices in front of them, with a line that says why", () => {
  assert.match(base, /closeMembershipScreen\(\);\n\s+setTimeout\(\(\) => \{ loginWhyOn = true; if \(loginOptions && loginOptions\.hidden && loginBtn\) loginBtn\.click\(\); loginWhyOn = false; \}, 0\);/);
  assert.match(base, /whyEl\.hidden = !loginWhyOn/);
  assert.match(idx, /<p class="login-why" id="login-why" hidden>Log in with Email, GitHub or Discord, then press Become a member again to join\.<\/p>/);
  assert.match(read("base/login-options.css"), /\.login-why\[hidden\] \{ display: none; \}/);
});

test("report path: Report an issue stays in the Essence Tracks menu, and a plain bug / issue default (no feedback framing)", () => {
  assert.doesNotMatch(idx, /data-q=/, "no starter suggestion buttons (owner 2026-12-23: no more suggestions)");
  assert.doesNotMatch(idx, /id="sage-report-btn"/, "no Report an issue button under the chat (owner 2026-12-23: no more suggestion buttons)");
  assert.match(idx, /<h2 id="bug-title">Report an issue or bug<\/h2>/);
  assert.match(idx, /aria-controls="bug-report">Report an issue or bug<\/button>/);
  assert.match(idx, /<option value="Other" selected>Bug \/ issue \(general\)<\/option>/);
  for (const c of ["3D Room / Sage", "Login / Billing", "Seat Key / SI", "Calendar / Chat", "Other"]) assert.ok(idx.includes('<option value="' + c + '"'), c);
  assert.doesNotMatch(idx, /Send feedback|Feedback \/ idea|sage-feedback-btn/);
  assert.doesNotMatch(panel, /\[Feedback\]|FEEDBACK/);
  assert.match(panel, /description: desc\.slice\(0, 2000\), category: cat,/);
  assert.match(panel, /\$\("sage-report-btn"\)/);
  assert.doesNotMatch(panel, /localStorage|sessionStorage/);
});

test("the front door says Guests and Members, never 'public' or 'membered', in what a Guest reads", () => {
  const at = idx.indexOf('id="guest-card"');
  const surface = idx.slice(at, at + 900) + " " + /const MEMBERSHIP_INVITE = "[^"]*"/.exec(base)[0];
  assert.doesNotMatch(surface, /\bpublic\b|membered/i);
});

test("cache-busts moved with the changes", () => {
  assert.match(idx, /base\.js\?v=(6[2-9]|7[0-9]|8[0-9])/); assert.match(idx, /member-panel\.js\?v=4/); assert.match(idx, /login-options\.css\?v=27/);
  assert.match(read("base/sage-hall.js"), /sage-board\.js\?v=(5|6)/); assert.match(read("base/sage-3d.js"), /sage-hall\.js\?v=(2[89]|[3-9]\d)/);
  assert.match(base, /content-shelf-core\.js\?v=(4|5|6)/); assert.match(read("base/content-shelf.js"), /content-shelf-core\.js\?v=(4|5|6)/);
});
