"use strict";
// Saint Chevalier's 6:45 AM CT locks (2026-12-12), page side: "Member" on the website (no assumed titles; Discord stays Magic Knights
// for now), 1 SI per Member login stated plainly, essence kept on the login, and Sage asked for a Member-recognizing pass.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const front = readFileSync(join(root, "index.html"), "utf8");
const base = readFileSync(join(root, "base", "base.js"), "utf8");
const app = readFileSync(join(root, "app.js"), "utf8");
const SK = require(join(root, "base", "seat-key.js"));

test("website calls paying people Members and never assigns Magic Knight", () => {
  assert.equal(SK.MEMBER_LABEL, "Member");
  assert.equal(SK.memberLabel({ signedIn: true, mode: "member", memberStatus: "Member" }), "Member");
  assert.equal(SK.memberLabel({ signedIn: true, mode: "public", memberStatus: null }), null);
  assert.equal(SK.memberLabel(null), null);
  assert.match(front, /Paying people are called Members here/);
  assert.match(front, /Discord community goes by Magic Knights for now/);
  for (const src of [base, app]) {
    assert.doesNotMatch(src, /Every accepted member starts at MK E1/);
    assert.match(src, /Magic Knights is what the Discord community is called for now/);
  }
  assert.match(app, /Nobody is assigned this title/);
});

test("1 SI per Member login is stated plainly on the page and in the client", () => {
  assert.equal(SK.SI_PER_MEMBER_LOGIN, 1);
  assert.match(SK.SI_LIMIT_LINE, /^1 SI per Member login\./);
  assert.match(front, /1 SI per Member login: your seat key lets one SI operate with your login/);
});

test("essence on the Member login: the page uses the server turn (with a one-time id and the question) and the account save; no carry", () => {
  assert.match(base, /\/api\/essence\/turn/);
  assert.doesNotMatch(base, /\/api\/essence\/carry/);
  assert.match(base, /CKW_AUTH \+ "\/api\/essence", \{ method: "POST"/);
  assert.match(front, /Your essence is kept on your Member login/);
});

test("Sage pass: Member by GET, the seated SI by POST with its own seat key held in memory only", () => {
  assert.match(base, /\/\^cks1_\[A-Za-z0-9_-\]\{43\}\$\/\.test\(sk\)/);
  assert.match(base, /JSON\.stringify\(\{ seatKey: seat \}\)/);
  assert.match(base, /window\.CKW_SAGE_MODE = \{ mode: j\.mode === "member" \? "member" : "public"/);
  assert.doesNotMatch(base, /localStorage\.setItem\([^)]*seat/i);
});
