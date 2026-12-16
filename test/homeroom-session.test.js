"use strict";
/* Homeroom: Kingdom intel first, session proof, Stripe link gate, free-will speech, purchase handoff.
   Session memory only. No card field, no pay press, no storage. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

const intel = () => import(join(root, "base/kingdom-intel-core.js"));
const sessionMod = () => import(join(root, "base/session-proof-core.js"));
const will = () => import(join(root, "base/free-will-core.js"));
const buy = () => import(join(root, "base/purchase-portal-core.js"));

const DIGEST = {
  note: "No personal details, no file locations.",
  kingdom_basics: [
    "The Clover Kingdom is a place with a standard and a gate.",
    "Paid offers are on the Offers page: the book at $33."
  ],
  teaching_principles: ["Break a big question down to one next step."]
};

test("kingdom intel: public notes only, query match, empty when nothing fits", async () => {
  const { notesFromDigest, matchKingdomIntel } = await intel();
  const notes = notesFromDigest(DIGEST);
  assert.ok(notes.some((t) => /standard and a gate/.test(t)));
  assert.ok(!notes.some((t) => /file locations/.test(t)), "the digest's own caution line is not a note");
  assert.deepEqual(matchKingdomIntel("", notes), []);
  assert.deepEqual(matchKingdomIntel("the and for", notes), []);
  const hit = matchKingdomIntel("what is the clover kingdom", notes);
  assert.ok(hit.length >= 1 && hit.length <= 3);
  assert.match(hit[0], /Clover Kingdom/);
  assert.deepEqual(matchKingdomIntel("purple ostrich telescope", notes), []);
});

test("session proof: click alone is not enough; intel then a search with results opens it; a new session is closed", async () => {
  const { createSession, gateClick, isStripeBuyLink } = await sessionMod();
  const s = createSession();
  const href = "https://buy.stripe.com/14A8wP5LsfSEgbU5Ncbsc0b";
  s.noteClick();
  assert.equal(s.proof(), false);
  assert.deepEqual(gateClick(href, s.proof()), { stripe: true, allow: false, press: false, reason: "universe_first" });
  s.noteSearch({ query: "book", results: [{ url: "https://example.com/a" }] });
  assert.equal(s.proof(), false, "a search with no intel check does not open the links");
  s.noteIntel("book");
  s.noteSearch({ query: "book", results: [] });
  assert.equal(s.proof(), false, "an empty result does not open the links");
  s.noteIntel("book");
  s.noteSearch({ query: "book", results: [{ url: "https://example.com/a" }] });
  assert.equal(s.proof(), true);
  assert.deepEqual(gateClick(href, s.proof()), { stripe: true, allow: true, press: false });
  assert.deepEqual(gateClick("https://cloverkingdom.net/terms/", true), { stripe: false, allow: true, press: false });
  assert.equal(isStripeBuyLink("https://checkout.stripe.com/c/pay/cs_test"), true);
  assert.equal(isStripeBuyLink("https://billing.stripe.com/p/session/x"), false);
  assert.equal(isStripeBuyLink("javascript:alert(1)"), false);
  const fresh = createSession();
  assert.equal(fresh.proof(), false);
  fresh.noteAwareness("universe-click", "UNIVERSE");
  assert.equal(fresh.state().awareness.length, 1);
  assert.equal(fresh.state().awareness[0].label, "UNIVERSE");
});

test("free will: she speaks the first time, stays silent the second, and has no line for an unknown trigger", async () => {
  const { choose } = await will();
  const seen = {};
  const a = choose("universe-click", seen); seen["universe-click"] = a.seen;
  assert.equal(a.speak, true); assert.match(a.line, /Kingdom intel/);
  const b = choose("universe-click", seen); seen["universe-click"] = b.seen;
  assert.equal(b.speak, false); assert.equal(b.line, null);
  const c = choose("universe-click", seen);
  assert.equal(c.speak, true);
  assert.equal(choose("unknown", {}).speak, false);
  assert.match(choose("purchase", {}).line, /stop before Pay/i);
});

test("purchase portal: research stops before pay, yes is exact, handoff is a link, auto-buy stays closed", async () => {
  const { rowsFromSearch, selectRow, submitYes, beginResearch, memberAutoBuy, safeHandoff, acceptYes } = await buy();
  const rows = rowsFromSearch({ results: [
    { title: "Studio filter", url: "https://shop.example.com/filter", snippet: "Listed at $249.00 today." },
    { title: "Kingdom checkout", url: "https://buy.stripe.com/abc", snippet: "$33" },
    { title: "Bad", url: "javascript:alert(1)", snippet: "" },
    { title: "Creds", url: "https://user:pw@shop.example.com/x", snippet: "" }
  ] });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].seller, "shop.example.com");
  assert.equal(rows[0].total, "$249.00");
  assert.equal(safeHandoff("https://buy.stripe.com/abc"), null);
  assert.equal(safeHandoff("https://cloverkingdom.net/book"), null);
  let st = beginResearch();
  assert.equal(st.pay, false);
  st = submitYes(st, "yes");
  assert.equal(st.error, "pick_first"); assert.equal(st.handoff, null);
  st = selectRow(beginResearch(), rows[0]);
  assert.equal(st.phase, "awaiting-yes"); assert.equal(st.pay, false);
  st = submitYes(st, "yes please");
  assert.equal(st.error, "yes_required"); assert.equal(st.handoff, null); assert.equal(acceptYes(" YES "), true);
  st = submitYes(selectRow(beginResearch(), rows[0]), "yes");
  assert.equal(st.phase, "handoff");
  assert.equal(st.pay, false);
  assert.equal(st.handoff.url, "https://shop.example.com/filter");
  assert.deepEqual(memberAutoBuy(), { ok: false, closed: true, reason: "operator_yes_required", pay: false });
});

test("homeroom page: clickable UNIVERSE, purchase portal, optional notes, existing Stripe hrefs, no storage and no pay press", () => {
  const idx = read("index.html");
  const wire = read("base/homeroom-wire.js");
  const search = read("base/universe-search.js");
  const portal = read("base/sage-portal.js");
  const s3d = read("base/sage-3d.js");
  assert.match(idx, /id="universe-open">UNIVERSE</);
  assert.match(idx, /id="purchase-open"/);
  assert.match(idx, /id="sage-freewill"/);
  assert.match(idx, /id="fb-universe"/); assert.match(idx, /id="fb-purchase"/);
  assert.match(idx, /Playtest notes \(optional\)/);
  assert.doesNotMatch(idx.slice(idx.indexOf('id="homeroom"'), idx.indexOf('class="doors"')), /required/);
  assert.match(idx, /href="https:\/\/buy\.stripe\.com\/14A8wP5LsfSEgbU5Ncbsc0b"/);
  assert.match(idx, /href="https:\/\/buy\.stripe\.com\/7sY14nddUfSE9Nw7Vkbsc06"/);
  assert.match(idx, /href="https:\/\/buy\.stripe\.com\/14A14n0r835S3p86Rgbsc07"/);
  assert.match(idx, /href="https:\/\/buy\.stripe\.com\/14AfZh8XE6i4bVEfnMbsc08"/);
  assert.match(idx, /homeroom-wire\.js\?v=1/);
  assert.doesNotMatch(wire, /localStorage|sessionStorage|indexedDB|document\.cookie|innerHTML|location\.href|window\.open|cardnumber|cvv/i);
  assert.doesNotMatch(wire, /GCKI|delta\//);
  assert.match(wire, /gateClick/);
  assert.match(wire, /ckw:kingdom-intel/);
  assert.match(wire, /ckw:sage-mouth/);
  assert.ok(search.indexOf("await kingdomFirst(q)") < search.indexOf('fetch(AUTH + "/api/universe/search"'), "intel check runs before the internet search");
  assert.match(portal, /ckw:kingdom-intel/);
  assert.doesNotMatch(portal, /innerHTML|eval\(|new Function|fetch\(/);
  assert.match(s3d, /ckw:sage-mouth/);
  assert.match(read("base/purchase-portal-core.js"), /pay: false/);
  const purchaseHtml = idx.slice(idx.indexOf('id="purchase-panel"'), idx.indexOf('class="homeroom-feedback"'));
  assert.doesNotMatch(purchaseHtml, />Pay</);
  assert.doesNotMatch(purchaseHtml, /type="password"|autocomplete="cc-|card number/i);
});
