import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("Guest cleanup 2026-12-13: report rule points to Report an issue, quiet /api/me, Guests label, hint chips, no dev note", () => {
  const base = rd("base/base.js"), idx = rd("index.html"), feed = rd("base/sage-calendar-feed.js");
  assert.match(base, /re: \/\\b\(report\|reporting\|bugs\?\)\\b\/, a: "Press Report an issue/);
  assert.match(base, /report: \{ label: "Report an issue", act: "report"/);
  assert.equal((base.match(/CKW_AUTH \+ "\/api\/me"/g) || []).length, 0, "every /api/me call is the quiet one");
  assert.match(feed, /m \? "Members" : "Guests"/); assert.doesNotMatch(feed, /"Public"/);
  /* 2026-12-15 (fb87d49): the first-hint welcome chips were removed from the front page on purpose; the art stays on disk. */
  for (const k of ["calendar", "bookshelf", "outside"]) { assert.doesNotMatch(idx, new RegExp("hint-" + k + "-128\\.png")); assert.ok(fs.existsSync(new URL("../base/assets/hint/hint-" + k + "-256.png", import.meta.url))); }
  assert.match(base, /ckw-hint-seen/); assert.doesNotMatch(idx, /Auto-delivery not wired/);
  assert.doesNotMatch(base, /Join or apply to the Clover Kingdom Discord/);
});
test("Knight fixes: plots carry no internal keys and only SI seat names as assignee; feed has no security titles", async () => {
  const plots = JSON.parse(rd("base/domain-plots.json"));
  assert.deepEqual(Object.keys(plots), ["plots"]);
  const core = await import("../base/outside-realm-core.js");
  assert.equal(core.plotAssignee("Sage"), "Sage"); assert.equal(core.plotAssignee("Some Member"), "unassigned");
  const feed = JSON.parse(rd("base/assets/intel-feed.json"));
  assert.ok(feed.entries.every((e) => !/revocation|attack|ban follows|Knight amber/i.test(e.title)));
  assert.ok(!fs.existsSync(new URL("../docs/WEBVERSE_P1_READY_ON_MAIN.md", import.meta.url)));
});
