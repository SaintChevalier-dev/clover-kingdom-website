import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");

test("www-find hands drawn results to the WWW shopping module after the safety-checked flow", () => {
  const f = rd("base/www-find.js");
  assert.match(f, /www-shopping\.js\?v=2/);
  assert.match(f, /await wwwShoppingAfterResults\(box, ask\)/);
  assert.match(rd("index.html"), /\/base\/www-find\.js\?v=7/);
  assert.match(rd("index.html"), /\/base\/sage-book\.css\?v=28/);
});

test("guest handoff: safety check first, parked WWW item, two choices, third-party separation notice", () => {
  const s = rd("base/www-shopping.js");
  assert.match(s, /\/api\/universe\/safety-check/);
  assert.match(s, /safe_to_park/);
  assert.match(s, /"Use in WWW"/);
  assert.match(s, /"Go to Website Directly"/);
  assert.match(s, /outside Clover Kingdom's jurisdiction, and the Kingdom takes no responsibility/);
  assert.match(s, /Buying all the way through inside Sage chat is a Member perk/);
  assert.doesNotMatch(s, /innerHTML/);
  assert.doesNotMatch(s, /localStorage|sessionStorage|indexedDB|document\.cookie/);
});

test("frame decision is honest: merchant block vs Webverse frame limit", async () => {
  globalThis.window = {};
  const m = await import("../base/www-shopping.js?t=1");
  const blocked = m.frameDecision({ ok: true, final_domain: "walmart.com", embed: { embeddable: false } }, "https://www.walmart.com/ip/1");
  assert.equal(blocked.embed, false);
  assert.match(blocked.note, /doesn't allow its pages to be shown inside other sites/);
  const limited = m.frameDecision({ ok: true, final_domain: "lamps.example.com", embed: { embeddable: true } }, "https://lamps.example.com/p");
  assert.equal(limited.embed, false);
  assert.match(limited.note, /limited to approved sites/);
  const ok = m.frameDecision({ ok: true, final_domain: "wikipedia.org", embed: { embeddable: true } }, "https://en.wikipedia.org/wiki/Lamp");
  assert.equal(ok.embed, true);
  assert.equal(m.buyIntent("buy me a desk lamp"), true);
  assert.equal(m.buyIntent("compare desk lamps"), false);
});

test("member purchase card: no card inputs in our code, Stripe Element page holds the card form, honest statuses", () => {
  const s = rd("base/www-shopping.js");
  assert.match(s, /"Buy with Sage"/);
  assert.match(s, /\/api\/member\/purchase-intent/);
  assert.doesNotMatch(s, /autocomplete: "cc-/);
  assert.doesNotMatch(s, /card_?number|cvc|cvv/i);
  assert.match(s, /on its way\\\" here only once|on its way/);
  const pay = rd("base/member-pay.html") + rd("base/member-pay.js");
  assert.match(pay, /https:\/\/js\.stripe\.com/);
  assert.match(pay, /confirmPayment/);
  assert.doesNotMatch(pay, /localStorage|sessionStorage|document\.cookie/);
  assert.match(rd("base/member-pay.html"), /frame-src https:\/\/js\.stripe\.com https:\/\/hooks\.stripe\.com/);
  // hall CSP unchanged: Stripe frames live only inside the same-origin payment page
  assert.doesNotMatch(rd("index.html"), /js\.stripe\.com/);
});

test("tracker never marks on its way before the server says so", async () => {
  globalThis.window = {};
  const m = await import("../base/www-shopping.js?t=2");
  const q = m.statusView({ status: "order_queued_for_fulfillment", status_line: "queued" });
  assert.equal(q.steps.find((s) => s.key === "on_its_way").done, false);
  const o = m.statusView({ status: "on_its_way", status_line: "Your item is on its way." });
  assert.equal(o.steps.find((s) => s.key === "on_its_way").done, true);
  const a = m.statusView({ status: "awaiting_payment", status_line: "waiting" });
  assert.ok(a.steps.every((s) => !s.done));
});
