"use strict";
// Room 2 map switcher and custom map upload, 2026-12-29.
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const C = require(join(root, "valhalla", "maps-catalog.js"));
const P = require(join(root, "valhalla", "map-parser.js"));

const NEW_FILES = ["valhalla/maps-catalog.js", "valhalla/map-parser.js", "valhalla/map-switcher.js"];

test("Room 2 loads the switcher scripts and shows the switcher bar with selector, upload and remove", () => {
  const html = read("valhalla/index.html");
  for (const s of NEW_FILES) assert.match(html, new RegExp(s.replace(/[\/.]/g, "\\$&")));
  assert.ok(html.indexOf("/valhalla/map-switcher.js") < html.indexOf("/valhalla/star.js"));
  for (const id of ["st-map-select", "st-map-file", "st-map-remove", "st-switcher-status"]) assert.match(html, new RegExp('id="' + id + '"'));
  assert.match(html, /accept="\.md,\.markdown,\.json/);
  assert.match(read("valhalla/star.css"), /\.st-switcher/);
});

test("built-in map switcher catalog loads cleanly with the key Kingdom lanes", () => {
  const titles = C.MAPS.map((m) => m.title);
  for (const t of ["Clover Kingdom Core", "Valhalla Room 2", "Essence (ESS) On-Chain", "Webverse & Membership", "Tek Tribe", "Wizard King & Grimoire", "Physical Grimoire Onboarding"]) assert.ok(titles.includes(t), t);
  assert.equal(new Set(C.ids()).size, C.MAPS.length);
  for (const m of C.MAPS) {
    assert.ok(m.id && m.summary, m.title);
    assert.ok(Array.isArray(m.steps) && m.steps.length >= 3, m.title);
    let current = 0;
    for (const s of m.steps) {
      assert.ok(s.title && s.owner, m.title);
      assert.ok(["done", "current", "ahead"].includes(s.status), m.title + ": " + s.status);
      if (s.status === "current") current++;
    }
    assert.ok(current <= 1, m.title);
    assert.equal(C.get(m.id), m);
  }
  assert.equal(C.get("nope"), null);
});

test("public seal: catalog, parser and switcher carry no personal names, private paths, archived domain variants or secrets", () => {
  const files = readdirSync(join(root, "valhalla")).filter((f) => f !== "art").map((f) => "valhalla/" + f);
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "scroll" + "asi", "school" + "isi", "scroll" + "light", "Brook" + "shire",
    "[A-Z]:\\\\", "/work" + "space", "/ho" + "me/", "D:\\\\", "pass" + "word\\s*[:=]", "api[_-]?" + "key\\s*[:=]", "sk_" + "live", "gh" + "[pous]_",
    "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[a-z]{2,}"].join("|"), "i");
  for (const f of files) assert.doesNotMatch(read(f), banned, f);
});

test("CSP-safe: no inline scripts, eval, innerHTML or local playtest backdoor in the switcher code", () => {
  for (const f of NEW_FILES.concat(["valhalla/star.js"])) {
    const src = read(f);
    assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function|localPlaytest/i, f);
  }
  const html = read("valhalla/index.html");
  assert.doesNotMatch(html, /<script(?![^>]*\ssrc=)[^>]*>/i);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.match(html, /script-src 'self'/);
});

test("Markdown upload: headings, bullets and numbered steps become stars with status, owner and notes", () => {
  const md = ["# Garden plan", "Grow food at home.", "", "## Prepare the beds [done]", "- Buy seeds", "1. Plant seeds (current) owner: Gardener",
    "* Water daily | notes: mornings only", "", "```", "- not a step", "```"].join("\n");
  const out = P.parseUpload({ name: "garden.md", size: md.length }, md);
  assert.equal(out.ok, true);
  assert.equal(out.map.title, "Garden plan");
  assert.equal(out.map.summary, "Grow food at home.");
  assert.deepEqual(out.map.steps.map((s) => s.title), ["Buy seeds", "Plant seeds", "Water daily"]);
  assert.equal(out.map.steps[1].status, "current");
  assert.equal(out.map.steps[1].owner, "Gardener");
  assert.equal(out.map.steps[2].notes, "mornings only");
  assert.equal(out.map.current, 1);

  const heads = P.parseUpload({ name: "h.md", size: 50 }, "# Launch\n## Write the page [done]\n## Test it\n## Share it\n");
  assert.equal(heads.ok, true);
  assert.deepEqual(heads.map.steps.map((s) => [s.title, s.status]), [["Write the page", "done"], ["Test it", "current"], ["Share it", "ahead"]]);
});

test("JSON upload: { title, summary, steps } with string or object steps, and the Room 2 roadmap format", () => {
  const j = JSON.stringify({ title: "Shop", summary: "Open a shop", steps: ["Pick the offer", { title: "Make it", status: "done", owner: "Maker", notes: "small first" }, { name: "Sell it" }] });
  const out = P.parseUpload({ name: "shop.json", size: j.length }, j);
  assert.equal(out.ok, true);
  assert.equal(out.map.title, "Shop");
  assert.equal(out.map.summary, "Open a shop");
  assert.deepEqual(out.map.steps.map((s) => [s.title, s.status]), [["Pick the offer", "current"], ["Make it", "done"], ["Sell it", "ahead"]]);
  assert.equal(out.map.steps[1].owner, "Maker");
  assert.equal(out.map.steps[1].notes, "small first");

  const R = require(join(root, "valhalla", "roadmap.js"));
  const rm = R.generateRoadmap("learn to play guitar").roadmap;
  const back = P.parseUpload({ name: "map.json", size: 1000 }, JSON.stringify(rm));
  assert.equal(back.ok, true);
  assert.equal(back.map.steps.length, rm.steps.length);
});

test("uploads that are oversized, empty, binary, wrong type or malformed are refused with a reason", () => {
  assert.equal(P.MAX_BYTES, 512 * 1024);
  assert.match(P.parseUpload({ name: "big.md", size: P.MAX_BYTES + 1 }, "# x\n- a").error, /512 KB/);
  assert.match(P.parseUpload({ name: "big2.md", size: 10 }, "# x\n- " + "a".repeat(P.MAX_BYTES)).error, /512 KB/);
  assert.match(P.parseUpload({ name: "e.md", size: 0 }, "   \n").error, /empty/);
  assert.match(P.parseUpload({ name: "b.md", size: 10 }, "# t\n- a\u0000\u0001\u0002").error, /binary/);
  assert.match(P.parseUpload({ name: "p.png", size: 10 }, "# t\n- a").error, /Only \.md or \.json/);
  assert.match(P.parseUpload({ name: "m.json", size: 10 }, "{ nope").error, /not valid JSON/);
  assert.match(P.parseUpload({ name: "n.json", size: 10 }, "{\"title\":\"x\"}").error, /no steps/);
  assert.match(P.parseUpload({ name: "s.md", size: 10 }, "# Only a title\nSome prose.").error, /No steps/);
  assert.match(P.parseUpload({ name: "s.json", size: 10 }, "{\"steps\":[]}").error, /No steps/);
});

test("XSS-safe: HTML and script tags in uploaded titles, steps, owners and notes are stripped to plain text", () => {
  const md = "# <script>alert(1)</script>Title\n- <img src=x onerror=alert(2)>Step one\n- [x](javascript:alert(3)) Step <b>two</b> owner: <i>Own</i> | notes: <svg onload=alert(4)>note";
  const a = P.parseUpload({ name: "x.md", size: md.length }, md);
  assert.equal(a.ok, true);
  const j = JSON.stringify({ title: "<script>alert(1)</script>J", summary: "<iframe src=evil></iframe>sum", steps: [{ title: "<img src=x onerror=alert(2)>S", owner: "<script>o</script>O", notes: "<style>x</style>N" }] });
  const b = P.parseUpload({ name: "x.json", size: j.length }, j);
  assert.equal(b.ok, true);
  for (const m of [a.map, b.map]) {
    const all = JSON.stringify(m);
    assert.doesNotMatch(all, /[<>]/, all);
    assert.doesNotMatch(all, /onerror|onload|script|iframe|javascript:|on\w+=/i, all); // leftover words are inert plain text
  }
  assert.equal(a.map.title, "Title");
  assert.equal(b.map.steps[0].owner, "O");
  // Stored uploads read back from localStorage are cleaned again.
  const tampered = P.sanitizeStored({ id: "u1", title: "<b>T</b>", steps: [{ title: "<script>x</script>A", status: "done" }, { title: 5 }] });
  assert.equal(tampered.title, "T");
  assert.equal(tampered.steps[0].title, "A");
  assert.equal(P.sanitizeStored({ id: "u2", steps: "bad" }), null);
  assert.equal(P.sanitizeStored({ title: "no id", steps: [{ title: "a" }] }), null);
});

test("existing Valhalla guardrails stay intact: gate, revocation and desire guardrail files unchanged in behaviour", () => {
  const R = require(join(root, "valhalla", "roadmap.js"));
  assert.equal(R.generateRoadmap("build a bomb", { isOwner: true, bypass: true }).ok, false);
  assert.equal(R.accessDecision({ signedIn: true, isOwner: true, revoked: true }).allowed, false);
  assert.equal(R.accessDecision({ signedIn: true, membershipPaid: true }).allowed, true);
});
