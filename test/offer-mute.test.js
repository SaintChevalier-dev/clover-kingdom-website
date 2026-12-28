import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("offer dismiss: each inline Sage offer gets a 'Not interested' control and hidden ids still ride on later chat requests", () => {
  const base = rd("base/base.js");
  const dismiss = rd("base/sage-offer-dismiss.js");
  assert.match(dismiss, /BUTTON_LABEL = "Not interested"/);
  assert.match(base, /offerDismissApi\.renderBuyCard/);
  assert.match(base, /offerDismissApi\.renderMoreCard/);
  assert.match(base, /body\.mutedOffers = hidden/);
  assert.match(base, /offerStore\.createQueue\(offers\)/);
  assert.match(rd("base/sage-book.css"), /\.mute-chip/);
  assert.match(rd("index.html"), /base\.js\?v=83"/); /* 2026-12-26: cache pin follows the current base.js v=80 (dictation fix 2026-12-24 moved it past v=76) */
  assert.match(rd("index.html"), /sage-offer-dismiss\.js\?v=2/);
});
