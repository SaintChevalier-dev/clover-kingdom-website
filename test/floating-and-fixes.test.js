"use strict";
/* 2026-12-13: Sage floats (no more walking), Member Seat Key panel, tier awareness, Send button, post-checkout refresh, bug report modal. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const rd = (p) => readFileSync(join(root, p), "utf8");
const s3d = rd("base/sage-3d.js"), base = rd("base/base.js"), walk = rd("base/walk.js"), panel = rd("base/member-panel.js"), front = rd("index.html");

test("Sage floats by default: the procedural walk cycle is off unless ?walk=1, and the lift is 0.20 m (0.175-0.225 with the hover bob, no longer 0.45)", () => {
  assert.match(s3d, /const FLOAT_ON = flags\.walk !== "1";/);
  assert.match(s3d, /const GAIT_OFF = flags\.walk === "0" \|\| FLOAT_ON;/);
  const lift = Number((s3d.match(/const FLOAT_LIFT = ([\d.]+), FLOAT_BOB = ([\d.]+);/) || [])[1]);
  const bob = Number((s3d.match(/FLOAT_BOB = ([\d.]+);/) || [])[1]);
  assert.ok(lift - bob >= 0.175 - 1e-9 && lift + bob <= 0.225 + 1e-9 && lift !== 0.45, "lift " + lift + " +/- " + bob);
  assert.equal(lift, 0.20); assert.equal(bob, 0.025);
  assert.match(s3d, /if \(FLOAT_ON\) floatPose\(dt, mode, t\); else gait\(dt, mode\);/);
  assert.match(s3d, /function floatLift\(dt\)/);
  assert.match(s3d, /directorBody\(dt\); floatLift\(dt\);/);
  assert.match(s3d, /kStance = on \* w \* T\.stand \* \(1 - FLOAT\.w\)/, "no floor plants while floating");
  assert.match(s3d, /FLOAT\.w > 0\.05\) D\.tuckT/, "wings swept back while floating");
  assert.match(s3d, /reduce\.matches \? 0 :/, "reduced motion never lifts her");
});

test("Send button: walk.js only swallows the click that ends a look-drag on the canvas, never the next click elsewhere", () => {
  assert.doesNotMatch(walk, /if \(suppressClick\) \{ suppressClick = false;/);
  assert.match(walk, /e\.target === canvas && performance\.now\(\) - t < 400/);
  assert.match(front, /<button class="btn" id="sage-send" type="submit">Send<\/button>/);
});

test("tier awareness: a paid Member or the owner is told their status from /api/me and never pitched membership", () => {
  const re = eval((base.match(/const TIER_RE = (\/.*\/i);/) || [])[1]);
  assert.ok(re.test("Testing live paid member chat \u2014 what tier am I on?"));
  assert.ok(re.test("am I a member?"));
  assert.ok(!re.test("How do I join?"));
  assert.ok(!re.test("What is membership?"));
  assert.match(base, /You're an active Clover Kingdom Member/);
  assert.match(base, /You're the Wizard King/);
  assert.match(base, /!isPaidMember\(\) && MEMBERSHIP_RE\.test\(q\)/);
  assert.match(base, /!\(paid && k === "membership"\)/);
});

test("post-checkout: billing sync re-reads /api/me at once and the active modal hides Join", () => {
  assert.match(base, /await rehydrateMe\(\);/);
  assert.match(base, /async function rehydrateMe\(\)/);
  assert.match(base, /membershipJoinBtn\.hidden = signed && paid/);
  assert.match(front, /id="membership-manage-btn" hidden>Manage membership/);
});

test("Member Seat Key panel and signed-in indicator live in the top-bar menu; the key is masked until Reveal and never stored", () => {
  for (const id of ["ck-account", "ck-account-name", "seat-key-btn", "seat-key-panel", "seat-key-reveal", "seat-key-copy", "seat-key-rotate", "bug-report-btn", "logout-btn"]) assert.match(front, new RegExp('id="' + id + '"'));
  assert.match(front, /<script src="\/base\/member-panel\.js\?v=\d+" defer><\/script>/);
  assert.match(front, /member-panel\.css\?v=\d+/);
  assert.match(panel, /"\/api\/seat-key"/); assert.match(panel, /"\/api\/seat-key\/rotate"/);
  assert.match(panel, /Confirm rotate/);
  assert.doesNotMatch(panel, /localStorage|sessionStorage|innerHTML|eval\(/);
});

test("Report a bug modal: required description, five categories, optional contact, posts to /api/bug-report with URL, time and browser", () => {
  assert.match(front, /id="bug-report" hidden role="dialog"/);
  assert.match(front, /<textarea id="bug-desc"[^>]*required/);
  for (const c of ["3D Room / Sage", "Login / Billing", "Seat Key / SI", "Calendar / Chat", "Other"]) assert.ok(front.includes('<option value="' + c + '"'), c);
  assert.match(front, /id="bug-contact"/);
  assert.match(panel, /"\/api\/bug-report"/);
  assert.match(panel, /url: location\.href/); assert.match(panel, /userAgent:/); assert.match(panel, /clientTime:/);
});

test("Sage never stands flat-footed on the floor: out-of-chair modes hover continuously while seated/sitting stay in her chair", () => {
  assert.match(s3d, /const hovering = m === "standing" \|\| m === "shelve" \|\| m === "writing" \|\| sitApproach \|\| riseLift;/);
  assert.match(s3d, /const want = reduce\.matches \? 0 : \(FLOAT\.hold \|\| hovering\) \? 1 : 0;/);
  assert.match(s3d, /FLOAT\.p = 1; FLOAT\.w = 1; FLOAT\.want = 1; FLOAT\.lift = FLOAT_LIFT;/, "boots directly into hover when starting out of chair");
});
