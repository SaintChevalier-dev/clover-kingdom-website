import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("offer mute (2026-12-13): each Get it chip gets a 'Don't show again' control that hides the chip and remembers the id in page memory only", () => {
  const base = rd("base/base.js");
  assert.match(base, /const mutedOffers = new Set\(\)/);
  assert.match(base, /m\.textContent = "Don't show again"/);
  assert.match(base, /mutedOffers\.add\(o\.id\)/);
  assert.match(base, /if \(mutedOffers\.size\) body\.mutedOffers = mutedOfferList\(\)/);
  assert.match(base, /offers = offers\.filter\(\(o\) => !\(o\.id && mutedOffers\.has\(o\.id\)\)\)/);
  assert.match(base, /id: typeof o\.id === "string"/);
  // no persistence of any kind for the mute
  const block = base.slice(base.indexOf("const mutedOffers = new Set"), base.indexOf("function clearOfferChips"));
  assert.doesNotMatch(block, /localStorage|sessionStorage|indexedDB|document\.cookie|fetch\(/);
  assert.match(rd("base/sage-book.css"), /\.mute-chip/);
  assert.match(rd("index.html"), /base\.js\?v=(69|7[0-9])/);
});
