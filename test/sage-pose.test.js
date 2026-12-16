const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");

const root = join(__dirname, "..");
const sage3d = readFileSync(join(root, "base", "sage-3d.js"), "utf8");
const index = readFileSync(join(root, "index.html"), "utf8");

test("pass 4 flag is on by default and chained after pass 3 (?p4=0 compares with pass 3)", () => {
  assert.match(sage3d, /const P4 = flags\.p4 !== "0" && P3;/);
});

test("pass 4 hang targets bring both wrists inside the shoulder line and pass 3 targets stay for ?p4=0", () => {
  assert.match(sage3d, /L: \{ t: \[0\.215, -0\.012, 0\.125\]/);
  assert.match(sage3d, /R: \{ t: \[-0\.215, -0\.012, 0\.125\]/);
  assert.match(sage3d, /L: \{ t: \[0\.285, -0\.05, 0\.085\]/);
});

test("right thumb has its own curl axis in pass 4 only", () => {
  assert.match(sage3d, /P4 \? \{ thumbRz: 1\.25,/);
  assert.match(sage3d, /\(m < 0 && RELAX\.thumbRz != null\) \? RELAX\.thumbRz : \(th\[2\] \+ d \+ LS\.th\) \* m/);
});

test("arm life runs before the arm IK and can be switched off with ?armlife=0", () => {
  assert.match(sage3d, /const LIFE = \{ on: P4 && flags\.armlife !== "0"/);
  const life = sage3d.indexOf("armLife(dt, t);");
  const fix = sage3d.indexOf("if (MH.w > 0.002) fixMocapArms(br, MH.w);");
  assert.ok(life > 0 && fix > life);
});

test("index.html loads sage-3d.js v112 or later", () => {
  assert.match(index, /sage-3d\.js\?v=(11[2-9]|12[0-9])"/);
});

const shelves = readFileSync(join(root, "base", "sage-shelves.js"), "utf8");
const intel = readFileSync(join(root, "base", "sage-intel.js"), "utf8");

test("floating hover is 0.20 m with a +/-0.025 bob (0.175-0.225 off the tile), not 0.45", () => {
  assert.match(sage3d, /const FLOAT_LIFT = 0\.20, FLOAT_BOB = 0\.025;/);
  assert.doesNotMatch(sage3d, /const FLOAT_LIFT = 0\.45/);
});

test("floating pose: legs together (thighs adducted, shins converge, pointed toes) and arms crossed over the waist, right forearm in front", () => {
  assert.match(sage3d, /function aimBone\(b, child, dirW, w\)/);
  const fp = sage3d.slice(sage3d.indexOf("function floatPose(dt, mode, t)"), sage3d.indexOf("function angDiff"));
  for (const bone of ["UpLeg", "Leg", "Foot", "Arm", "ForeArm"]) assert.ok(fp.includes('aimBone(by[P_ + "' + bone + '"]'), "aims " + bone);
  assert.ok(fp.includes("ToeBase"), "toes pointed");
  const pose = sage3d.match(/const FLOAT_POSE = \{([^}]*)\}/)[1];
  const g = (k) => Number((pose.match(new RegExp(k + ": (-?[\\d.]+)")) || [])[1]);
  assert.ok(g("thighIn") > 0.1 && g("shinIn") > 0.05, "thighs and shins converge toward the midline");
  assert.ok(g("foreAcross") >= 0.9, "forearms cross the body");
  assert.ok(g("foreFwd") > 0 && g("upperFwd") > 0.3, "forearms ride in front of the breastplate");
  assert.match(fp, /front = side === "R" \? 1 : 0/, "right forearm in front of the left");
});

test("shelf standoff: Sage floats 1.85 m from the case front (was 0.95), +0.90 m", () => {
  assert.match(shelves, /const SHELF_STANDOFF = 1\.85;/);
  assert.match(shelves, /CASE_D \+ SHELF_STANDOFF, out\)/);
  assert.doesNotMatch(shelves, /CASE_D \+ 0\.95, out\)/);
  const so = Number(shelves.match(/SHELF_STANDOFF = ([\d.]+)/)[1]);
  assert.ok(so - 0.95 >= 0.75 && so - 0.95 <= 0.95, "standoff grew by 0.75-0.95 m");
});

test("prompt-driven only: feed/research never send her to the shelf, free will no longer stands her up, a prompted visit returns her to the chair", () => {
  assert.match(sage3d, /const FW_CHOICES = \[\["note", 0\.5\], \["closeopen", 0\.24\], \["adjust", 0\.26\]\];/);
  assert.doesNotMatch(sage3d, /FW_CHOICES = [^;]*"stretch"/);
  assert.match(sage3d, /const DIRECT_SRC = \(x\) => x === "prompt" \|\| x === "debug";/);
  assert.match(sage3d, /if \(!DIRECT_SRC\(src\)\) \{ lib\.caseGlow\(caseId, 1\);/, "feed and research only glow the case");
  assert.match(sage3d, /window\.addEventListener\("ckw:content-shelf", \(ev\) => \{[^\n]*shelveRequest\("github", [^\n]*"prompt"\); \}\);/);
  assert.match(sage3d, /if \(J\.req\.src === "prompt"\) SH\.sitAt = D\.clock \+ 5;/);
  assert.match(sage3d, /SH\.sitAt && D\.clock > SH\.sitAt && !busy && !D\.talk && !SH\.q\.length\) \{ SH\.sitAt = 0; D\.forceSit = true;/);
  assert.match(intel, /idle "research" loop is OFF by default/);
});
