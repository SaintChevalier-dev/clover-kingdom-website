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

// 2026-12-29: Sage travels with the person into every room, so all 3 SI archetypes stand on the Room 2 bridge, each with a 1-on-1 chat.
const { existsSync } = require("node:fs");

test("Valhalla, Saint Chevalier and Sage all stand on the Spaceship Command Bridge", () => {
  const b = read("valhalla/bridge-3d.js");
  for (const id of ["valhalla", "saint-chevalier", "sage"]) assert.match(b, new RegExp('figure\\("' + id + '"'), id + " pedestal");
  assert.match(b, /\/valhalla\/art\/sage-cut\.png/);
  assert.ok(existsSync(join(root, "valhalla", "art", "sage-cut.png")), "Sage cutout exists");
  assert.equal(readFileSync(join(root, "valhalla", "art", "sage-cut.png")).readUInt8(25), 6, "Sage cutout is RGBA with transparency");
  assert.ok(b.includes("Sage") && b.includes("Travels with you \u00b7 Teacher"));
  assert.match(b, /0xf2cf7e, "Sage"/, "Sage has the warm gold pedestal ring");
  const html = read("valhalla/index.html");
  assert.doesNotMatch(html, /Sage is the teacher of the first room and is not drawn here/);
  assert.match(html, /Sage travels with you into every room, alongside Valhalla and Saint Chevalier/);
});

test("pedestal labels fit their text with horizontal padding instead of clipping", () => {
  const b = read("valhalla/bridge-3d.js");
  assert.match(b, /measureText\(text\)/);
  assert.match(b, /PAD = 72/);
  assert.match(b, /"Generates and updates the map"/);
});

test("each archetype is clickable in 3D and from the Talk 1-on-1 pill bar, with separate 1-on-1 threads", () => {
  const html = read("valhalla/index.html"), b = read("valhalla/bridge-3d.js"), t = read("valhalla/bridge-talk.js");
  assert.match(html, /<script src="\/valhalla\/bridge-talk\.js"><\/script>/);
  assert.match(html, /Talk 1-on-1:/);
  for (const id of ["valhalla", "saint-chevalier", "sage"]) {
    assert.match(html, new RegExp('class="br-talk-pill" data-talk="' + id + '"'));
    assert.match(html, new RegExp('id="br-chat-tab-' + id + '"'));
  }
  for (const id of ["br-chat", "br-chat-log", "br-chat-form", "br-chat-input", "br-chat-send", "br-chat-close"]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(b, /userData\.archetype = id/);
  assert.match(b, /ckw:bridge-talk/);
  assert.match(b, /style\.cursor = a \|\| pickAt\(e\) >= 0 \? "pointer"/);
  assert.match(t, /ckw:bridge-talk/);
  assert.match(t, /threads = \{ "valhalla": \[\], "saint-chevalier": \[\], "sage": \[\] \}/);
});

test("1-on-1 chat uses the real live chat endpoint Room 1 uses, sends the archetype and room context, and never invents a reply", () => {
  const t = read("valhalla/bridge-talk.js"), html = read("valhalla/index.html");
  assert.match(read("base/base.js"), /https:\/\/ck-sage-live\.cloverkingdom\.workers\.dev\/chat/);
  assert.match(t, /https:\/\/ck-sage-live\.cloverkingdom\.workers\.dev\/chat/);
  assert.match(html, /connect-src[^\"]*https:\/\/ck-sage-live\.cloverkingdom\.workers\.dev/);
  assert.match(t, /archetype: id/);
  assert.match(t, /room: \{ id: "valhalla"/);
  assert.match(t, /could not be reached\. Your message was not answered/);
  assert.match(t, /did not return a reply/);
  assert.match(t, /textContent/);
});

test("CSP-safe and public seal hold for the 1-on-1 chat and Sage cutout reference", () => {
  const html = read("valhalla/index.html");
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "scroll" + "asi", "school" + "isi", "scroll" + "light", "Brook" + "shire", "/work" + "space", "/ho" + "me/", "sk_" + "live", "gh" + "[pous]_"].join("|"), "i");
  for (const f of ["valhalla/bridge-talk.js", "valhalla/bridge-3d.js", "valhalla/bridge.css", "valhalla/index.html"]) {
    const src = read(f);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/i, f);
    assert.doesNotMatch(src, banned, f);
  }
});
