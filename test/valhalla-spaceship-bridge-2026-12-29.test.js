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

// 2026-12-29 VRA-76: dedicated Worker personas via a structured archetype field, Stage 2 Bridge Handoff cards, and the confer button.
const vm = require("node:vm");

test("1-on-1 chat sends a clean message with structured archetype and Room 2 map context, no persona prefix hack", () => {
  const t = read("valhalla/bridge-talk.js");
  assert.doesNotMatch(t, /Please answer as/);
  assert.doesNotMatch(t, /var prefix/);
  assert.match(t, /var message = String\(text\)\.slice\(0, 400\)/);
  assert.match(t, /archetype: id/);
  assert.match(t, /room: \{ id: "valhalla", name: "Valhalla Spaceship Command Bridge", map: mapCtx \}/);
  assert.match(t, /body\.bridgeTrigger = true/);
});

test("Stage 2 bridgeExchange renders as a Bridge Handoff card, and the confer button shows only for Valhalla and Saint Chevalier", () => {
  const t = read("valhalla/bridge-talk.js"), css = read("valhalla/bridge.css");
  assert.match(t, /cleanExchange\(d\.bridgeExchange\)/);
  assert.match(t, /"br-chat-handoff"/);
  assert.match(t, /Bridge Handoff/);
  assert.match(t, /Ask Saint Chevalier \+ Valhalla to confer/);
  assert.match(t, /current === "valhalla" \|\| current === "saint-chevalier"/);
  assert.match(css, /\.br-chat-handoff/);
  assert.match(css, /\.br-chat-confer/);
});

function fakeEl(tag) {
  const e = { tagName: tag, children: [], attrs: {}, hidden: false, disabled: false, value: "", className: "", _text: "", listeners: {}, parentNode: null,
    appendChild(c) { c.parentNode = e; e.children.push(c); return c; },
    removeChild(c) { e.children = e.children.filter(x => x !== c); },
    get firstChild() { return e.children[0] || null; },
    set textContent(v) { e._text = String(v); e.children = []; }, get textContent() { return e._text + e.children.map(c => c.textContent).join(""); },
    setAttribute(k, v) { e.attrs[k] = String(v); }, getAttribute(k) { return e.attrs[k] == null ? null : e.attrs[k]; }, removeAttribute(k) { delete e.attrs[k]; },
    addEventListener(k, f) { (e.listeners[k] = e.listeners[k] || []).push(f); },
    insertBefore(c) { c.parentNode = e; e.children.push(c); },
    querySelector() { return null; }, focus() {} };
  return e;
}

async function runDrawer(responses) {
  const ids = ["br-chat", "br-chat-log", "br-chat-input", "br-chat-form", "br-chat-title", "br-chat-status", "br-chat-send", "br-chat-close", "br-chat-sub", "br-map-title",
    "br-chat-tab-valhalla", "br-chat-tab-saint-chevalier", "br-chat-tab-sage"];
  const byId = {}; ids.forEach(i => { byId[i] = fakeEl("div"); });
  byId["br-chat"].hidden = true; byId["br-map-title"]._text = "Scroll Lite launch map";
  const drawer = byId["br-chat"]; drawer.parentNode = fakeEl("div");
  byId["br-chat-form"].parentNode = drawer;
  const sent = [];
  const doc = { readyState: "complete", documentElement: fakeEl("html"),
    getElementById: i => byId[i] || null, createElement: fakeEl, querySelector: () => null, querySelectorAll: () => [], addEventListener() {} };
  const fetchStub = async (url, opt) => {
    if (String(url).includes("sage-pass")) return { json: async () => null };
    sent.push(JSON.parse(opt.body));
    const r = responses.shift();
    return { status: 200, json: async () => r };
  };
  const win = {};
  vm.runInNewContext(read("valhalla/bridge-talk.js"), { document: doc, window: win, fetch: fetchStub, crypto: require("node:crypto").webcrypto, setTimeout, clearTimeout, AbortController, Uint8Array, Math, Date, Promise, JSON, String, Array });
  const tick = () => new Promise(r => setTimeout(r, 5));
  return { byId, sent, api: win.__CKW_BRIDGE_TALK, tick, drawer };
}

test("drawer behavior: clean payload, Bridge Handoff card from bridgeExchange, confer button sends bridgeTrigger", async () => {
  const d = await runDrawer([
    { reply: "Valhalla here. The standard matters.", bridgeExchange: [
      { speaker: "valhalla", label: "Valhalla", role: "Map engine", text: "Valhalla here. The standard matters." },
      { speaker: "saint-chevalier", label: "<b>x</b>", role: "Standards", text: "<img src=x onerror=alert(1)> The standard holds for everyone." },
      { speaker: "intruder", text: "drop me" } ] },
    { reply: "Conferred." }
  ]);
  d.api.open("valhalla", "pill");
  const confer = d.drawer.children.find(c => c.id === "br-chat-confer");
  assert.ok(confer, "confer button created");
  assert.equal(confer.hidden, false, "confer visible for Valhalla");
  d.byId["br-chat-input"].value = "Does this meet the standard?";
  d.byId["br-chat-form"].listeners.submit[0]({ preventDefault() {} });
  await d.tick(); await d.tick();
  assert.equal(d.sent[0].message, "Does this meet the standard?");
  assert.equal(d.sent[0].archetype, "valhalla");
  assert.equal(d.sent[0].room.id, "valhalla");
  assert.equal(d.sent[0].room.map.title, "Scroll Lite launch map");
  assert.equal(d.sent[0].bridgeTrigger, undefined);
  const thread = d.api.thread("valhalla");
  assert.equal(thread[1].role, "handoff");
  assert.equal(thread[1].exchange.length, 2, "unknown speaker dropped");
  assert.equal(thread[1].exchange[1].label, "Saint Chevalier", "label comes from the known speaker, not the response");
  const logText = d.byId["br-chat-log"].textContent;
  assert.match(logText, /Bridge Handoff/);
  assert.match(logText, /<img src=x onerror=alert\(1\)> The standard holds/, "response text kept as plain text");
  confer.listeners.click[0]();
  await d.tick(); await d.tick();
  assert.equal(d.sent[1].bridgeTrigger, true);
  assert.equal(d.sent[1].archetype, "valhalla");
  d.api.open("sage", "pill");
  assert.equal(confer.hidden, true, "confer hidden for Sage");
});

test("Bridge Handoff code stays CSP-safe and public-sealed", () => {
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "scroll" + "asi", "school" + "isi", "scroll" + "light", "/work" + "space", "D:\\\\"].join("|"), "i");
  for (const f of ["valhalla/bridge-talk.js", "valhalla/bridge.css"]) {
    assert.doesNotMatch(read(f), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/i, f);
    assert.doesNotMatch(read(f), banned, f);
  }
});
