// Knight 2026-12-28: Dec 13 calendar amber. Reply author names are filtered with safeName() on write and again on read.
import { test } from "node:test";
import assert from "node:assert/strict";
import { publicReply, safeName } from "../calendar.js";
import { readFileSync } from "node:fs";

test("a stored reply name that looks like an email is shown as Member", () => {
  const r = publicReply({ id: "rep_1", post_id: "p1", author_name: "first.last@example.com", author_role: "member", body: "hi", created_at: "2026-12-13T00:00:00Z" });
  assert.equal(r.author_name, "Member");
  assert.equal(r.author_role, "member");
  assert.equal("member_key" in r, false);
});

test("a normal member reply name is unchanged, and the owner's label stays", () => {
  assert.equal(publicReply({ id: "r", post_id: "p", author_name: "Sage", author_role: "member" }).author_name, "Sage");
  assert.equal(publicReply({ id: "r", post_id: "p", author_name: "Wizard King", author_role: "owner" }).author_name, "Wizard King");
  assert.equal(safeName(""), "Member");
});

test("new replies are stored through safeName() for members, and the email door never uses the email as a name", () => {
  const cal = readFileSync(new URL("../calendar.js", import.meta.url), "utf8");
  assert.match(cal, /author_role: who\.role === "owner" \? "owner" : "member"/);
  assert.match(cal, /: safeName\(who\.name\), author_role/);
  const idx = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.doesNotMatch(idx, /email\.split\("@"\)\[0\]/);
  assert.match(idx, /const name = "Member " \+ id\.slice\(3, 7\)\.toUpperCase\(\)/);
});
