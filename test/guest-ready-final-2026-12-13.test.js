// Guest readiness final pass (2026-12-13, Saint Chevalier pt4517u): dialogs show over the open chat; no "public" in classic Guest copy; Sage-signed turns.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const rd = (p) => readFileSync(join(root, p), "utf8");
test("an open dialog inside main (Report an issue, Become a member) stays visible while Sage's chat hides main", () => {
  assert.match(rd("base/sage-book.css"), /body\.sage-open main \{ visibility: hidden; \}/);
  assert.match(rd("base/member-panel.css"), /body\.sage-open main > \[role="dialog"\]:not\(\[hidden\]\) \{ visibility: visible; z-index: 60; \}/);
  assert.match(rd("index.html"), /member-panel\.css\?v=5/);
  const idx = rd("index.html"), main = idx.slice(idx.indexOf("<main"), idx.indexOf("</main>"));
  for (const id of ["bug-report", "membership-required"]) assert.match(main, new RegExp('<section[^>]*id="' + id + '"[^>]*role="dialog"'));
});
test("classic Guest copy never says 'public' for the Guest side", () => {
  const app = rd("app.js");
  for (const s of ["A public Sage answers", "the public site today", "not bought on a public page", "The public <a href=\"#/tek\">", "This public mouth"]) assert.ok(!app.includes(s), s);
  /* 2026-12-23: classic/index.html is now only a redirect to the Webverse. */
});
test("a Member question is sent to the server only with Sage's ticket, and a tabled frame signs the visitor's own words", () => {
  const base = rd("base/base.js");
  assert.match(base, /countTurn\(q, TEACH_RE\.test\(q \|\| ""\) \? "teach" : "ask", data_last && data_last\.essence\)/);
  /* 2026-12-24 (Saint Chevalier): the 500-character cut became the visitor-kind cap (Guest 2000, logged in 8000, Member no cap). */
  assert.match(base, /if \(historyText != null && String\(historyText\) !== String\(userText\)\) body\.essenceText = cutToSageCap\(historyText\);/);
  assert.match(base, /const SAGE_MESSAGE_CAP = \{ guest: 2000, "logged-in": 8000, member: null \};/);
  assert.match(base, /import\("\.\/essence-rules\.js\?v=2"\)/);
});
test("the content shelf says 'open to Guests', never 'public'; walking stops 0.9 m from the wall and never drifts further out", () => {
  assert.match(rd("base/content-shelf.js"), /OWN SHELF \\u00b7 open to Guests/);
  assert.doesNotMatch(rd("base/content-shelf.json").replace(/"_note": "[^"]*"/, ""), /\b[Pp]ublic\b/);
  assert.doesNotMatch(rd("base/content-shelf-core.js"), /our public, open-source/);
  const w = rd("base/walk.js");
  assert.match(w, /const outerR = \(\) => WALL_R - 0\.9;/);
  assert.match(w, /function hallR\(\) \{ const here = Math\.hypot\(S\.x, S\.z\); if \(here <= outerR\(\)\) S\.limit = 0; return Math\.max\(outerR\(\), Math\.min\(S\.limit \|\| 0, here\)\); \}/);
  assert.equal((w.match(/const R = hallR\(\)/g) || []).length, 2);
});
test("Terms is final (Saint Chevalier 2026-12-13): effective line, no DRAFT banner or placeholders, no-refunds small print kept", () => {
  const t = rd("terms/index.html");
  assert.match(t, /Effective December 13, 2026\./);
  assert.doesNotMatch(t, /DRAFT|first draft|not final|JACOB DECIDES|open decision|draft refund|consider a refund/i);
  assert.match(t, /Membership is \$33 a month\. No refunds\. Cancel any time to stop the next charge\./);
  assert.match(t, /Membership payments are not refunded\./);
});
test("short landscape phones keep Sage's input on screen", () => {
  const c = rd("base/sage-book.css");
  assert.match(c, /@media \(max-height: 520px\) and \(orientation: landscape\)/);
  assert.match(rd("index.html"), /sage-book\.css\?v=28/);
});
