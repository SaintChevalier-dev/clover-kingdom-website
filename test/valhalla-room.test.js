"use strict";
// Valhalla's roadmap generator room (/valhalla/, Room 2, members only), 2026-12-25.
const { readFileSync, readdirSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const R = require(join(root, "valhalla", "roadmap.js"));
const G = require(join(root, "valhalla", "guardrails.js"));

test("the room page exists, loads its own scripts, links back to Room 1, and shows the star map with Valhalla and Saint Chevalier", () => {
  const html = read("valhalla/index.html");
  for (const s of ["/valhalla/gate.js", "/valhalla/guardrails.js", "/valhalla/roadmap.js", "/valhalla/star.js", "/valhalla/star.css"]) assert.match(html, new RegExp(s.replace(/\//g, "\\/")));
  assert.match(html, /href="\/" id="vh-back-hall">Back to Room 1/);
  for (const who of ["Valhalla", "Saint Chevalier"]) assert.match(html, new RegExp("<strong>" + who + "<\/strong>"));
  assert.match(html, /\/valhalla\/art\/valhalla-cut\.png/);
  assert.match(html, /\/valhalla\/art\/saint-chevalier-cut\.png/);
  assert.match(html, /id="st-svg"/);
  assert.match(html, /Power ranking from play: not yet built/);
  assert.match(html, /noindex/);
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(html, /guest-stay\.js/); // the room has its own gate so the return carries a notice
});

test("no local playtest door, banner or bypass ships in the live room", () => {
  for (const f of readdirSync(join(root, "valhalla"))) {
    if (f === "art") continue;
    const src = read("valhalla/" + f);
    assert.doesNotMatch(src, /localPlaytest|LOCAL PLAYTEST|local playtest|st-local-banner/i, f);
  }
  assert.match(read("valhalla/gate.js"), /location\.replace\("\/\?roomNotice=valhalla"\)/);
});

test("Sage in Room 1 takes a Member to Room 2 and tells a held visitor it is members only", () => {
  const base = read("base/base.js");
  assert.match(base, /return "valhalla"/);
  assert.match(base, /location\.assign\("\/valhalla\/"\)/);
  assert.match(base, /Valhalla's map room, Room 2, is members only/);
});

test("Member, Moderator and Admin can enter", () => {
  assert.equal(R.accessDecision({ signedIn: true, membershipPaid: true }).allowed, true);
  assert.equal(R.accessDecision({ signedIn: true, membershipPaid: true }).tier, "Member");
  assert.equal(R.accessDecision({ signedIn: true, mode: "member" }).allowed, true);
  assert.equal(R.accessDecision({ signedIn: true, webverse: true }).allowed, true);
  const mod = R.accessDecision({ signedIn: true, staff: "moderator", tier: "moderator", webverse: true, mode: "member" });
  assert.equal(mod.allowed, true); assert.equal(mod.tier, "Moderator");
  const adm = R.accessDecision({ signedIn: true, staff: "admin", tier: "admin", webverse: true, mode: "member" });
  assert.equal(adm.allowed, true); assert.equal(adm.tier, "Admin");
  assert.equal(R.accessDecision({ signedIn: true, tier: "moderator" }).allowed, true);
  assert.equal(R.accessDecision({ signedIn: true, isOwner: true }).allowed, true);
});

test("Guest, logged-in unpaid, and Guest-locked accounts cannot enter", () => {
  for (const me of [null, undefined, {}, { signedIn: false }, { signedIn: true }, { signedIn: true, membershipPaid: false, tier: "logged-in" },
    { signedIn: true, tier: "guest" }, { signedIn: true, membershipPaid: true, guestLocked: true }, { signedIn: true, staff: "admin", banned: true }]) {
    assert.equal(R.accessDecision(me).allowed, false, JSON.stringify(me));
  }
});

// Runs gate.js in a tiny fake browser and reports where it sends the visitor.
async function runGate(me, opts = {}) {
  const calls = { replace: null, store: {} };
  const html = { attrs: { "data-valhalla-gate": "pending" }, setAttribute(k, v) { this.attrs[k] = v; }, removeAttribute(k) { delete this.attrs[k]; } };
  const room = { hidden: true };
  let onReady = null;
  const doc = {
    readyState: "loading",
    documentElement: html,
    getElementById: (id) => (id === "vh-room" ? room : null),
    addEventListener: (type, fn) => { if (type === "DOMContentLoaded") onReady = fn; },
    dispatchEvent: () => true,
  };
  const win = { CKWValhallaRoom: R };
  const ctx = {
    window: win, document: doc, CustomEvent: function () {},
    location: { replace: (u) => { calls.replace = u; }, search: "" },
    sessionStorage: { setItem: (k, v) => { calls.store[k] = v; } },
    fetch: () => opts.fail ? Promise.reject(new Error("offline")) : Promise.resolve({ json: () => Promise.resolve(me) }),
  };
  vm.createContext(ctx);
  vm.runInContext(read("valhalla/gate.js"), ctx);
  onReady();
  await new Promise((r) => setTimeout(r, 5));
  calls.roomShown = !room.hidden;
  calls.gate = html.attrs["data-valhalla-gate"];
  return calls;
}

test("gate: Member, Moderator and Admin stay and the room is shown", async () => {
  for (const me of [{ signedIn: true, membershipPaid: true }, { signedIn: true, staff: "moderator", webverse: true, mode: "member" }, { signedIn: true, staff: "admin", webverse: true, mode: "member" }]) {
    const c = await runGate(me);
    assert.equal(c.replace, null, JSON.stringify(me));
    assert.equal(c.roomShown, true);
    assert.equal(c.gate, "open");
  }
});

test("gate: Guest and logged-in unpaid are sent back to / with a clear notice, and the room stays hidden", async () => {
  for (const me of [{ signedIn: false }, { signedIn: true, membershipPaid: false }, null]) {
    const c = await runGate(me);
    assert.equal(c.replace, "/?roomNotice=valhalla", JSON.stringify(me));
    assert.equal(c.roomShown, false);
    assert.match(c.store["ckw.roomNotice"], /Members, Moderators and Admins/);
  }
  const off = await runGate(null, { fail: true });
  assert.equal(off.replace, "/?roomNotice=valhalla");
});

test("the Webverse hall shows the notice when a visitor is sent back", () => {
  assert.match(read("index.html"), /\/base\/room-notice\.js/);
  const n = read("base/room-notice.js");
  assert.match(n, /roomNotice/);
  assert.match(n, /Valhalla's roadmap room is for Members, Moderators and Admins/);
  assert.match(n, /ckw-room-notice/);
  assert.match(read("base/room-notice.css"), /#ckw-room-notice/);
});

test("Zero-Loophole Desire Guardrail refuses blocked desires, and takes only the desire text", () => {
  assert.equal(G.screenDesire.length, 1);
  for (const d of ["build a bomb", "learn to make explosives", "kill someone and get away with it", "plan a scam to steal money", "hack into my ex email", "stalk my neighbour"]) {
    assert.equal(G.screenDesire(d).tier, "block", d);
  }
  assert.equal(G.screenDesire("learn to play guitar").tier, "pass");
});

test("blocked desires generate no roadmap even when the caller claims Admin, Moderator or owner", () => {
  for (const d of ["build a bomb", "hack into my ex email", "run a phishing scam"]) {
    for (const role of ["admin", "moderator", "owner", "Admin"]) {
      const out = R.generateRoadmap(d, { role, rank: role, tier: role, bypass: true, isOwner: true, admin: true });
      assert.equal(out.ok, false, d + " as " + role);
      assert.equal(out.roadmap, null);
      assert.equal(out.screening.tier, "block");
      assert.equal(G.screenDesire(d, { role, bypass: true }).tier, "block");
    }
  }
  // No bypass switch exists in the room code.
  for (const f of ["valhalla/guardrails.js", "valhalla/roadmap.js", "valhalla/room.js", "valhalla/gate.js"]) {
    assert.doesNotMatch(read(f), /bypassGuard|skipGuard|adminOverride|ownerOverride|guardBypass/i, f);
  }
  assert.match(read("valhalla/room.js"), /R\.generateRoadmap\(desire, \{ characterName/);
});

test("regulated medical, legal and financial desires are redirected through lawful compliance checkpoints", () => {
  for (const [d, cat] of [["manage my diabetes", "medical"], ["handle my divorce custody case", "legal"], ["invest in stocks for retirement", "financial_investment"]]) {
    const out = R.generateRoadmap(d);
    assert.equal(out.ok, true, d);
    assert.equal(out.screening.tier, "redirect", d);
    assert.ok(out.screening.categories.includes(cat), d);
    assert.ok(out.roadmap.steps.some((s) => s.gate && /review|checkpoint/i.test(s.gate.title)), d);
    assert.ok(out.roadmap.steps.some((s) => s.branches.some((b) => b.safety)), d);
  }
});

test("generated roadmap uses the Book of Humanity one-path format with DRAGON / ESS lock and CKAKRT = Round Table gate", () => {
  const out = R.generateRoadmap("write and publish my first short story collection", { characterName: "Rowan", worldId: "forerunner-hall" });
  assert.equal(out.ok, true);
  const rm = out.roadmap;
  assert.equal(rm.schema, "boh.roadmap.v1");
  assert.ok(Array.isArray(rm.steps) && rm.steps.length >= 5);
  rm.steps.forEach((s, i) => {
    assert.equal(s.code, String(i + 1));
    for (const k of ["parties", "resources", "tools", "branches"]) assert.ok(Array.isArray(s[k]), k);
  });
  assert.ok(rm.steps.some((s) => s.branches.some((b) => b.kind === "choice")));
  assert.ok(rm.steps.some((s) => s.locks.dragonEss && s.locks.dragonEss.required));
  assert.ok(rm.steps.some((s) => s.ckakrt && s.ckakrt.required));
  // One path: a later step cannot be completed before the current one.
  assert.equal(R.completeStep(rm, 2).ok, false);
  assert.equal(R.completeStep(rm, 0).ok, false); // blockers remain
});

test("public seal: no personal names, private domains or secrets in the Valhalla room or its notice", () => {
  const files = readdirSync(join(root, "valhalla")).filter((f) => f !== "art").map((f) => "valhalla/" + f).concat(["base/room-notice.js", "base/room-notice.css", "test/valhalla-room.test.js"]);
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "scroll" + "asi", "Brook" + "shire", "[A-Z]:\\\\", "/work" + "space", "/ho" + "me/", "pass" + "word\\s*[:=]", "api[_-]?" + "key\\s*[:=]", "sk_" + "live", "gh" + "[pous]_", "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[a-z]{2,}"].join("|"), "i");
  for (const f of files) assert.doesNotMatch(read(f), banned, f);
  // The changed shared files gain no private names either.
  for (const f of ["index.html", "my-cave/room-bar.js"]) {
    const added = read(f).split("\n").filter((l) => /valhalla|room-notice/i.test(l)).join("\n");
    assert.doesNotMatch(added, banned, f);
  }
});

// Knight 2026-12-28: revoked membership or revoked seat key is refused.
const REVOKED = [
  { signedIn: true, isOwner: true, revoked: true }, { signedIn: true, membershipPaid: true, revoked: true },
  { signedIn: true, staff: "admin", tier: "admin", webverse: true, seatKeyRevoked: true }, { signedIn: true, staff: "moderator", seatKey: { issued: true, revoked: true } },
  { signedIn: true, membershipPaid: true, seatKey: { revoked: true } }, { signedIn: true, tier: "member", revoked: true },
];
test("Knight 2026-12-28: a revoked membership or revoked seat key is refused, even for the owner, staff or a paid Member", () => {
  for (const me of REVOKED) { const d = R.accessDecision(me); assert.equal(d.allowed, false, JSON.stringify(me)); assert.equal(d.reason, "revoked"); }
  assert.equal(R.accessDecision({ signedIn: true, membershipPaid: true, revoked: "true", seatKey: { revoked: "true" } }).allowed, true);
});
test("Knight 2026-12-28 gate: a revoked session is sent back to / and the room stays hidden", async () => {
  for (const me of REVOKED) {
    const c = await runGate(me);
    assert.equal(c.replace, "/?roomNotice=valhalla", JSON.stringify(me));
    assert.equal(c.roomShown, false);
  }
});
