"use strict";
// Room 2 3D Spaceship Command Bridge, the exterior vista, and the Valhalla Spaceship over the Domain Street, 2026-12-29.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("Room 2 loads the 3D bridge module, its stylesheet, and the same local vendored three.js as Room 1", () => {
  const html = read("valhalla/index.html");
  assert.match(html, /<script type="module" src="\/valhalla\/bridge-3d\.js"><\/script>/);
  assert.match(html, /\/valhalla\/bridge\.css/);
  assert.match(read("valhalla/bridge-3d.js"), /from "\/base\/vendor\/three\.module\.min\.js"/);
  assert.match(read("base/sage-3d.js"), /\.\/vendor\/three\.module\.min\.js/);
  assert.doesNotMatch(read("valhalla/bridge-3d.js"), /https?:\/\/(?!www\.w3\.org)/);
});

test("bridge HUD has the rank badge, Map Console toggle, Reset View and Back to Room 1, and the console holds every Room 2 control", () => {
  const html = read("valhalla/index.html");
  for (const id of ["br-canvas", "br-rank-tier", "br-console-toggle", "br-reset", "br-back-room1", "br-console", "br-console-close"]) assert.match(html, new RegExp('id="' + id + '"'));
  const start = html.indexOf('id="br-console"'), end = html.indexOf("</main>");
  for (const id of ["st-map-select", "st-map-file", "st-map-remove", "st-step", "vh-form", "vh-desire", "vh-generate"]) {
    const at = html.indexOf('id="' + id + '"');
    assert.ok(at > start && at < end, id + " stays inside the Map Console");
  }
});

test("3D stars and the star map share one selection path, and the bridge falls back to the 2D map without WebGL", () => {
  const star = read("valhalla/star.js"), bridge = read("valhalla/bridge-3d.js");
  assert.match(star, /ckw:valhalla-map/);
  assert.match(star, /ckw:valhalla-pick/);
  assert.match(bridge, /ckw:valhalla-pick/);
  assert.match(bridge, /new THREE\.Raycaster\(\)/);
  assert.match(bridge, /data-bridge", "fallback"/);
  assert.match(read("valhalla/bridge.css"), /html\[data-bridge="3d"\]/);
});

test("the bridge viewport looks out on the castle keep, Domain Street plots and lamps, mountains and stars", () => {
  const b = read("valhalla/bridge-3d.js");
  assert.match(b, /KingdomVista/);
  for (const s of ["castle", "avenue", "domain plots", "street lamps", "mountains"]) assert.ok(b.toLowerCase().includes(s), s);
  assert.match(b, /Math\.PI \* 1\.5, Math\.PI \* 1\.0/, "front hull wall is open for the viewport");
});

test("the Valhalla Spaceship is built into the Outside Realm at capital-ship scale with a docking beam", () => {
  const out = read("base/outside-realm.js"), ship = read("base/valhalla-ship.js");
  assert.match(out, /from "\.\/valhalla-ship\.js/);
  assert.match(out, /buildValhallaShip\(THREE, out/);
  assert.match(ship, /ValhallaSpaceship/);
  assert.match(ship, /length: 170/);
  assert.match(ship, /docking beam/i);
  assert.match(ship, /VALHALLA/);
});

test("CSP-safe and public seal hold for the bridge and the ship", () => {
  const html = read("valhalla/index.html");
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "scroll" + "asi", "school" + "isi", "scroll" + "light", "Brook" + "shire", "/work" + "space", "/ho" + "me/", "sk_" + "live", "gh" + "[pous]_"].join("|"), "i");
  for (const f of ["valhalla/bridge-3d.js", "valhalla/bridge.css", "base/valhalla-ship.js", "base/outside-realm.js", "valhalla/index.html"]) {
    const src = read(f);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|localPlaytest/i, f);
    assert.doesNotMatch(src, banned, f);
  }
});

test("Room 2 gate, revocation and Zero-Loophole Desire Guardrail are unchanged", () => {
  const R = require(join(root, "valhalla", "roadmap.js"));
  assert.equal(R.generateRoadmap("build a bomb", { isOwner: true, bypass: true }).ok, false);
  assert.equal(R.accessDecision({ signedIn: true, isOwner: true, revoked: true }).allowed, false);
  assert.match(read("valhalla/gate.js"), /location\.replace\("\/\?roomNotice=valhalla"\)/);
});
