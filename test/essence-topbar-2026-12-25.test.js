// 2026-12-25 DRAGON: top-bar Essence separation (Saint Chevalier, 2026-12-25).
// Guests (signed out) see ephemeral session Essence; signed-in users and Members see real ESS from GET /api/ess/me.
// Chat turns never inflate a signed-in person's ESS count.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../base/essence-drop.js", import.meta.url), "utf8");
const idx = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function el(id) {
  const listeners = {};
  return {
    id, hidden: true, textContent: "0", value: "1", dataset: {},
    classList: { add() {}, remove() {}, toggle() {} },
    setAttribute() {}, getAttribute() { return null; },
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    contains() { return false; }, blur() {}, focus() {},
    _listeners: listeners,
  };
}

function boot({ fetchImpl } = {}) {
  const ids = ["essence-tracks-btn", "essence-drop", "logout-btn", "essence-count", "move-speed-range", "move-speed-value", "controls-btn", "controls-view"];
  const els = Object.fromEntries(ids.map((i) => [i, el(i)]));
  const winL = {};
  const calls = [];
  const win = {
    addEventListener(type, fn) { (winL[type] ||= []).push(fn); },
    dispatchEvent() {},
    CKW_ESSENCE: undefined,
  };
  const ctx = {
    window: win,
    document: {
      getElementById: (id) => els[id] || null,
      addEventListener() {},
      activeElement: null,
    },
    localStorage: { getItem() { return null; }, setItem() {} },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } },
    fetch: (url, opts) => { calls.push({ url, opts }); return fetchImpl ? fetchImpl(url, opts) : Promise.reject(new Error("no fetch")); },
    setTimeout: () => 0,
  };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const fire = (type, detail) => { for (const fn of winL[type] || []) fn({ detail }); };
  return { els, fire, calls, win, count: () => els["essence-count"].textContent };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const ok = (body) => Promise.resolve({ status: 200, json: () => Promise.resolve(body) });

test("before the login check answers, the top bar shows 0", () => {
  const b = boot();
  assert.equal(b.count(), "0");
});

test("signed-out Guest: top bar shows session Essence that builds during the visit", async () => {
  const b = boot();
  b.fire("ckw:me", { signedIn: false });
  assert.equal(b.count(), "0");
  b.fire("ckw:essence", { turns: 1 });
  assert.equal(b.count(), "1");
  b.fire("ckw:essence", { turns: 3 });
  assert.equal(b.count(), "3");
  assert.equal(b.els["essence-count"].dataset.essenceKind, "session");
  assert.equal(b.calls.length, 0, "a Guest never calls /api/ess/me");
});

test("signed-out Guest: a fresh page load starts session Essence at 0 (resets when they leave)", () => {
  const b = boot();
  b.fire("ckw:me", { signedIn: false });
  b.fire("ckw:essence", { turns: 4 });
  assert.equal(b.count(), "4");
  const again = boot(); // new visit
  again.fire("ckw:me", { signedIn: false });
  assert.equal(again.count(), "0");
  assert.doesNotMatch(src, /localStorage[^;]*essence|sessionStorage/i);
});

test("signed-in Member: top bar shows real held ESS from /api/ess/me, not chat turns", async () => {
  const b = boot({ fetchImpl: () => ok({ signedIn: true, held_ess: 2, seat_essence: 7, tier: "Seed" }) });
  b.fire("ckw:essence", { turns: 9 });
  b.fire("ckw:me", { signedIn: true, membershipPaid: true });
  await tick(); await tick();
  assert.equal(b.calls.length, 1);
  assert.match(b.calls[0].url, /^https:\/\/auth\.cloverkingdom\.net\/api\/ess\/me$/);
  assert.equal(b.calls[0].opts.credentials, "include");
  assert.equal(b.count(), "2");
  b.fire("ckw:essence", { turns: 40 });
  assert.equal(b.count(), "2", "chat turns never change a signed-in ESS count");
  assert.equal(b.els["essence-count"].dataset.essenceKind, "ess");
});

test("signed-in user with no ESS yet honestly shows 0 even after many chat turns", async () => {
  const b = boot({ fetchImpl: () => ok({ signedIn: true, held_ess: 0, seat_essence: 0, tier: "Seed" }) });
  b.fire("ckw:me", { signedIn: true, membershipPaid: false });
  b.fire("ckw:essence", { turns: 12 });
  await tick(); await tick();
  assert.equal(b.count(), "0");
});

test("signed-in user whose /api/ess/me is refused (402) or fails shows 0, never chat turns", async () => {
  const b = boot({ fetchImpl: () => Promise.resolve({ status: 402, json: () => Promise.resolve({}) }) });
  b.fire("ckw:essence", { turns: 5 });
  b.fire("ckw:me", { signedIn: true });
  await tick(); await tick();
  assert.equal(b.count(), "0");
  const c = boot({ fetchImpl: () => Promise.reject(new Error("down")) });
  c.fire("ckw:essence", { turns: 5 });
  c.fire("ckw:me", { signedIn: true });
  await tick(); await tick();
  assert.equal(c.count(), "0");
});

test("signing out returns the top bar to Guest session Essence", async () => {
  const b = boot({ fetchImpl: () => ok({ held_ess: 3 }) });
  b.fire("ckw:me", { signedIn: true });
  await tick(); await tick();
  assert.equal(b.count(), "3");
  b.fire("ckw:essence", { turns: 0 });
  b.fire("ckw:me", { signedIn: false });
  assert.equal(b.count(), "0");
  b.fire("ckw:essence", { turns: 2 });
  assert.equal(b.count(), "2");
});

test("top bar no longer reads public ESS supply, and the Your Essence note no longer calls the top bar chat turns", () => {
  assert.doesNotMatch(src, /public-ess\.json/);
  assert.doesNotMatch(idx, /top bar is your chat turns/);
  assert.match(idx, /id="essence-count"/);
});
