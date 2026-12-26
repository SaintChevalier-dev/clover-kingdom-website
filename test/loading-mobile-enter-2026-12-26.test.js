import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

/* 2026-12-26 read-only playtest of live /loading/ at 390px: the Enter Clover Kingdom button sat on top of the brand title.
   On narrow phones the button now drops under the title; wide screens keep the top-right spot. */
test("/loading/ keeps the Enter button off the brand title on narrow phones", () => {
  const h = rd("loading/index.html");
  assert.match(h, /#enter\{position:fixed;right:18px;top:max\(16px,env\(safe-area-inset-top\)\)/, "wide screens unchanged");
  assert.match(h, /@media \(max-width:520px\)\{#enter\{top:calc\(max\(16px,env\(safe-area-inset-top\)\) \+ 54px\)\}\.brand\{letter-spacing:\.3em\}\}/);
  assert.match(h, /<a id="enter" href="\/\?noload=1">Enter Clover Kingdom &#8594;<\/a>/);
});
