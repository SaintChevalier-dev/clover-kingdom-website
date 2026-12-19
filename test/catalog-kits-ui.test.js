import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("public catalogue page: kits and approved items, seller links only, no markup injection, no storage", () => {
  const html = rd("catalogue/index.html"), js = rd("catalogue/catalogue.js"), css = rd("catalogue/catalogue.css");
  assert.match(html, /Kingdom catalogue/); assert.match(html, /catalogue\.js\?v=1/);
  assert.match(html, /connect-src https:\/\/cloudflareinsights\.com https:\/\/auth\.cloverkingdom\.net/);
  assert.match(html, /Delivery, shipping and returns are between you and the seller's site/);
  assert.match(js, /\/api\/catalog\/kits/); assert.match(js, /\/api\/catalog\/items/);
  assert.match(js, /Buy direct at /); assert.match(js, /Kits \(/); assert.match(js, /Community items/);
  assert.match(js, /credentials: "omit"/);
  assert.doesNotMatch(js, /innerHTML|localStorage|sessionStorage|document\.cookie/);
  assert.doesNotMatch(js + html + css, /stripe\.com|buy\.stripe/i);
  assert.doesNotMatch(js + html, /\$\d/);
  assert.match(rd("sitemap.xml"), /https:\/\/cloverkingdom\.net\/catalogue\//);
});

test("owner catalogue kits UI hooks: create, attach, remove, delete; still owner-only", () => {
  const js = rd("owner/catalogue/catalogue.js"), html = rd("owner/catalogue/index.html");
  assert.match(html, /noindex, nofollow/);
  assert.match(js, /me\.isOwner === true\) build\(\); else neutral/);
  assert.match(js, /id: "kit-form"/); assert.match(js, /id: "kit-list"/);
  assert.match(js, /room_type/); assert.match(js, /What this unlocks/);
  assert.match(js, /action: "attach"/); assert.match(js, /action: "detach"/);
  assert.match(js, /Delete kit/);
  assert.doesNotMatch(js, /innerHTML/);
});

test("migration 0022 is the next catalogue kits file and stays additive", () => {
  const sql = rd("workers/ckw-auth/migrations/0022_catalog_kits.sql");
  assert.match(sql, /CREATE TABLE IF NOT EXISTS catalog_kits/);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS catalog_kit_items/);
  assert.match(sql, /room_type TEXT NOT NULL/);
  assert.match(sql, /status TEXT NOT NULL DEFAULT 'pending'/);
  assert.doesNotMatch(sql, /DROP TABLE|DELETE FROM catalog_submissions/);
});
