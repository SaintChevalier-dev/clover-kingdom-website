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

test("index.html loads sage-3d.js v105", () => {
  assert.match(index, /sage-3d\.js\?v=105"/);
});
