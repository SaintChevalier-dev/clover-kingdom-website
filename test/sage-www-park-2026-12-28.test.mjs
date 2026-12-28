import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanPortalAction } from "../base/sage-portal-core.js";

const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("find results offer Leave this on the WWW, and the direct seller link stays", () => {
  const f = rd("base/www-find.js");
  assert.match(f, /Leave this on the WWW/);
  assert.equal((f.match(/row\.appendChild\(parkButton\(link/g) || []).length, 2, "web result and community item rows");
  assert.match(f, /Buy direct at " \+ link\.domain/);
  assert.doesNotMatch(f, /innerHTML/);
  assert.doesNotMatch(f, /localStorage|sessionStorage|indexedDB|document\.cookie/);
});

test("parking hands the chosen https result to the WWW portal and rejects unsafe links", async () => {
  const calls = [];
  globalThis.window = { sagePortal: { open(site) { calls.push(site); return { state: "active", url: site.url }; } } };
  globalThis.document = {};
  const m = await import("../base/www-find.js?park=1");
  const link = m.safeLink("https://www.walmart.com/browse/home/desk-lamps");
  const got = m.parkOnWww(link, "Desk lamps");
  assert.equal(got.state, "active");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.walmart.com/browse/home/desk-lamps");
  assert.equal(m.safeLink("javascript:alert(1)"), null);
  assert.equal(m.parkOnWww(null, "x"), null);
  globalThis.window = {};
  assert.equal(m.parkOnWww(link, "Desk lamps"), null, "no portal: direct link remains the path");
});

test("a destination that blocks iframes stays parked as a jump card, Wikipedia can embed", () => {
  for (const u of ["https://www.walmart.com/", "https://corkcicle.com/", "https://www.amazon.com/", "https://www.yelp.com/", "https://www.bestbuy.com/"]) {
    const a = cleanPortalAction({ action: "open", url: u, title: "pick" });
    assert.equal(a.mode, "jump", u);
    assert.equal(a.url, u);
  }
  const wiki = cleanPortalAction({ action: "open", url: "https://en.wikipedia.org/wiki/Main_Page", title: "Wikipedia" });
  assert.equal(wiki.mode, "embed");
  const portal = rd("base/sage-portal.js");
  assert.match(portal, /Launch in new tab/);
  assert.match(portal, /doesn't allow being shown inside other sites/);
});
