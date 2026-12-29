import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const D = require("../base/sage-offer-dismiss.js");
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

function fakeStorage() {
  const mem = Object.create(null);
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(mem, k) ? mem[k] : null; },
    setItem(k, v) { mem[k] = String(v); },
    removeItem(k) { delete mem[k]; },
    dump() { return mem; }
  };
}
function blockedStorage() {
  return {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); }
  };
}
function fakeDoc() {
  function walk(node, out) {
    (node.children || []).forEach((c) => { out.push(c); walk(c, out); });
    return out;
  }
  function match(node, sel) {
    if (sel[0] === ".") return String(node.className || "").split(/\s+/).includes(sel.slice(1));
    return false;
  }
  function el(tag) {
    const node = {
      tagName: String(tag).toUpperCase(),
      className: "",
      textContent: "",
      children: [],
      attrs: {},
      href: "",
      target: "",
      rel: "",
      type: "",
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] == null ? null : this.attrs[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      addEventListener(type, fn) { (this._l || (this._l = {}))[type] = ((this._l[type] || []).concat(fn)); },
      click() { ((this._l && this._l.click) || []).forEach((fn) => fn({})); },
      querySelector(sel) { return walk(this, []).find((n) => match(n, sel)) || null; },
      querySelectorAll(sel) { return walk(this, []).filter((n) => match(n, sel)); }
    };
    return node;
  }
  return { createElement: el };
}
function collectText(node) {
  return [node.textContent || "", ...(node.children || []).map(collectText)].join(" ");
}

const KINGDOM = [
  { id: "roster", name: "Roster", price: "897", url: "https://buy.stripe.com/roster" },
  { id: "spark", name: "Spark", price: "27", url: "https://buy.stripe.com/spark" },
  { slug: "member-lamp", name: "Member lamp", price: "40", url: "https://cloverkingdom.net/offers/member-lamp" }
];

test("Not interested button renders on inline offer cards and the UI never mentions 24 hours", () => {
  const doc = fakeDoc();
  const buy = D.renderBuyCard(doc, KINGDOM[0], () => {});
  const more = D.renderMoreCard(doc, { id: "membership", title: "Membership" }, () => {}, () => {});
  const buyBtn = buy.querySelector(".not-interested");
  const moreBtn = more.querySelector(".not-interested");
  assert.equal(buyBtn.textContent, "Not interested");
  assert.equal(moreBtn.textContent, "Not interested");
  assert.equal(buyBtn.getAttribute("aria-label"), "Not interested");
  assert.equal(moreBtn.getAttribute("aria-label"), "Not interested");
  assert.equal(buyBtn.getAttribute("data-mute"), "roster");
  assert.equal(more.querySelector(".mute-chip").getAttribute("data-mute"), "membership");
  const ui = collectText(buy) + " " + collectText(more);
  assert.doesNotMatch(ui, /24\s*hours?/i);
  assert.doesNotMatch(ui, /Don't show again/);
  const src = rd("base/sage-offer-dismiss.js") + "\n" + rd("base/base.js") + "\n" + rd("base/sage-book.css");
  const uiBits = [
    ...src.matchAll(/textContent\s*=\s*"[^"]*"/g),
    ...src.matchAll(/aria-label",\s*"[^"]*"/g),
    ...src.matchAll(/BUTTON_LABEL = "[^"]*"/g)
  ].map((m) => m[0]).join("\n");
  assert.match(uiBits, /Not interested/);
  assert.doesNotMatch(uiBits, /24\s*hours?/i);
  assert.match(rd("base/base.js"), /renderBuyCard/);
  assert.match(rd("index.html"), /sage-offer-dismiss\.js\?v=2/);
  assert.match(rd("index.html"), /base\.js\?v=86"/); /* 2026-12-26: current base.js cache pin */
  assert.match(rd("index.html"), /sage-book\.css\?v=27/);
});

test("24-hour suppression stores an expiry in localStorage and filters the offer until the day has passed", () => {
  const storage = fakeStorage();
  const store = D.create(storage);
  const t0 = Date.parse("2026-12-19T12:00:00Z");
  store.suppress(KINGDOM[0], t0);
  const saved = JSON.parse(storage.getItem(D.STORE_KEY));
  assert.equal(saved["id:roster"], t0 + D.HIDE_MS);
  assert.equal(store.isSuppressed(KINGDOM[0], t0 + 60 * 60 * 1000), true);
  assert.deepEqual(store.eligible(KINGDOM, t0 + 60 * 60 * 1000).map((o) => o.id || o.slug), ["spark", "member-lamp"]);
  assert.equal(store.isSuppressed(KINGDOM[0], t0 + D.HIDE_MS), false);
  assert.deepEqual(store.eligible(KINGDOM, t0 + D.HIDE_MS).map((o) => o.id || o.slug), ["roster", "spark", "member-lamp"]);
});

test("suppression keys by id, then slug, then URL, and falls back to memory when localStorage is unavailable", () => {
  assert.equal(D.offerKey({ id: "roster", slug: "x", url: "https://buy.stripe.com/roster" }), "id:roster");
  assert.equal(D.offerKey({ slug: "member-lamp", url: "https://cloverkingdom.net/offers/member-lamp" }), "slug:member-lamp");
  assert.equal(D.offerKey({ url: "https://cloverkingdom.net/offers/member-lamp" }), "url:https://cloverkingdom.net/offers/member-lamp");
  const store = D.create(blockedStorage());
  const t0 = Date.parse("2026-12-19T15:00:00Z");
  store.suppress({ url: "https://cloverkingdom.net/offers/member-lamp" }, t0);
  assert.equal(store.isSuppressed({ url: "https://cloverkingdom.net/offers/member-lamp" }, t0 + 1000), true);
  assert.equal(store.eligible([{ url: "https://cloverkingdom.net/offers/member-lamp" }, KINGDOM[1]], t0 + 1000).length, 1);
  assert.equal(store.isSuppressed({ url: "https://cloverkingdom.net/offers/member-lamp" }, t0 + D.HIDE_MS), false);
});

test("dismissing an offer advances immediately to the next non-suppressed offer and clears when none remain", () => {
  const store = D.create(fakeStorage());
  const t0 = Date.parse("2026-12-19T18:00:00Z");
  store.suppress(KINGDOM[1], t0);
  const q = store.createQueue(KINGDOM, t0);
  assert.equal(q.current().id, "roster");
  const second = q.dismiss(t0 + 1000);
  assert.equal(second.slug, "member-lamp");
  assert.equal(q.current().slug, "member-lamp");
  const none = q.dismiss(t0 + 2000);
  assert.equal(none, null);
  assert.equal(q.current(), null);
  assert.deepEqual(q.remaining(), []);
});

test("the live Sage page wires Not interested to hide the card and paint the next eligible offer", () => {
  const base = rd("base/base.js");
  assert.match(base, /offerDismissApi\.renderBuyCard\(document, next, \(\) => \{/);
  assert.match(base, /if \(buyQueue\) buyQueue\.dismiss\(\);/);
  assert.match(base, /paintBuyCard\(\);/);
  assert.match(base, /if \(!next\) \{ if \(existing\) existing\.remove\(\); buyQueue = null; return null; \}/);
  assert.match(base, /existing\.replaceWith\(wrap\)/);
  assert.match(base, /if \(offerStore\) offerStore\.suppress\(offer\);/);
  assert.match(base, /clearOfferChips\(\);/);
  assert.doesNotMatch(base, /Don't show again/);
  assert.doesNotMatch(rd("base/sage-offer-dismiss.js"), /textContent = "[^"]*24/);
});
