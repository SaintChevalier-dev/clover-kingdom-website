"use strict";
// Kingdom penalty ladder, page side (2026-12-13): the Guest door (kingdom-gate.js) and the owner-only panel (/owner/penalties/).
// A tiny fake DOM and a fake fetch: no browser, no network.
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");

class Node {
  constructor(tag) { this.tagName = tag; this.children = []; this.attrs = {}; this.listeners = {}; this._text = ""; this.style = {}; this.className = ""; this.value = ""; this.disabled = false; this.checked = false; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === "checked") this.checked = true; }
  appendChild(c) { this.children.push(c); return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); }
  replaceChildren(...c) { this.children = c; }
  get firstChild() { return this.children[0] || null; }
  set textContent(v) { this._text = String(v); }
  get textContent() { return this._text + this.children.map((c) => (c.textContent !== undefined ? c.textContent : String(c.data || ""))).join(""); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  get classList() { const s = this; return { add(c) { s.className += " " + c; } }; }
  all(out = []) { out.push(this); this.children.forEach((c) => c.all && c.all(out)); return out; }
}
function makeDom() {
  const body = new Node("body"), head = new Node("head");
  const doc = { body, head, documentElement: new Node("html"), title: "", createElement: (t) => new Node(t), createTextNode: (t) => ({ data: t, textContent: String(t) }),
    getElementById: (id) => body.all().find((n) => n.attrs.id === id) || null };
  return doc;
}
function run(file, { me, gate, penalties } = {}) {
  const doc = makeDom();
  if (file.includes("penalties")) doc.body.appendChild(Object.assign(new Node("main"), { attrs: { id: "card" } }));
  const calls = [];
  const fetch = (url, opts) => {
    calls.push({ url, opts });
    const body = /\/api\/gate$/.test(url) ? gate : /\/api\/me/.test(url) ? me : /\/api\/owner\/penalties/.test(url) ? penalties : {};
    return body === "fail" ? Promise.reject(new Error("net")) : Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
  let stopped = 0;
  const win = { stop: () => { stopped++; } };
  const ctx = vm.createContext({ document: doc, window: Object.assign(win, { confirm: () => true, prompt: () => "" }), fetch, setTimeout, clearTimeout, console, module: { exports: {} }, AbortController });
  vm.runInContext(readFileSync(join(root, file), "utf8"), ctx);
  return { doc, calls, stopped: () => stopped };
}
const tick = () => new Promise((r) => setTimeout(r, 20));

test("the Guest door: a closed network sees one calm message; an open one, a slow one and a failing one are left alone", async () => {
  const closed = run("base/kingdom-gate.js", { gate: { blocked: true } }); await tick();
  assert.match(closed.doc.body.textContent, /You can't enter the Clover Kingdom\./); assert.match(closed.doc.body.textContent, /This door is closed for you right now\./);
  assert.equal(closed.stopped(), 1);
  const open = run("base/kingdom-gate.js", { gate: { blocked: false } }); await tick();
  assert.equal(open.doc.body.children.length, 0); assert.equal(open.stopped(), 0);
  const failing = run("base/kingdom-gate.js", { gate: "fail" }); await tick();
  assert.equal(failing.doc.body.children.length, 0, "fails open: the Guest sees the Kingdom");
  const call = closed.calls[0];
  assert.equal(call.url, "https://auth.cloverkingdom.net/api/gate"); assert.equal(call.opts.credentials, "omit");
});

test("the Guest door stores nothing and is on the front page and the classic page", () => {
  const src = read("base/kingdom-gate.js");
  assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie|innerHTML/);
  for (const f of ["index.html", "classic/index.html"]) assert.match(read(f), /<script src="\/base\/kingdom-gate\.js\?v=1" defer><\/script>/);
  assert.doesNotMatch(src + read("base/kingdom-gate.css"), /\bpublic\b/i);
});

test("owner panel: a Guest, a signed-out visitor and a Member see only 'Nothing to see here.' and no panel", async () => {
  for (const me of [{ signedIn: false, guest: true }, { signedIn: true, isOwner: false, name: "A Member" }, { signedIn: true }]) {
    const p = run("owner/penalties/penalties.js", { me }); await tick();
    const text = p.doc.getElementById("card").textContent;
    assert.match(text, /Nothing to see here\./); assert.doesNotMatch(text, /Penalties|Apply|Level 1|Level 2/);
    assert.equal(p.calls.some((c) => /\/api\/owner\//.test(c.url)), false, "no owner call is made for a non-owner");
  }
  const out = run("owner/penalties/penalties.js", { me: { signedIn: false } }); await tick();
  assert.ok(out.doc.getElementById("card").all().some((n) => n.tagName === "a" && /auth\/login/.test(n.attrs.href)), "signed-out visitors get the sign-in link");
});

test("owner panel: for the owner it shows both levels, a required reason box, Apply, the active list with Lift, and the honest limits", async () => {
  const pen = { ok: true, penalties: [
    { id: 4, level: 1, active: true, label: "Zed Quill", door: "github", networks: 0, networkHints: [], reason: "Spam", createdAt: "2026-12-13T22:00:00Z", liftedAt: null, liftReason: null, subscriptionStatus: "active" },
    { id: 3, level: 2, active: false, label: null, door: null, networks: 1, networkHints: ["203.0.x.x"], reason: "Test entry", createdAt: "2026-12-12T10:00:00Z", liftedAt: "2026-12-12T11:00:00Z", liftReason: "removed", subscriptionStatus: null } ] };
  const p = run("owner/penalties/penalties.js", { me: { signedIn: true, isOwner: true }, penalties: pen }); await tick();
  const text = p.doc.getElementById("card").textContent;
  for (const s of ["Penalties", "Level 1, Guest lock", "Level 2, Block from the Kingdom", "Reason", "Apply", "Active penalties", "Lifted (history)", "not airtight", "VPN", "Knight keeps watch", "Zed Quill", "[active Membership]", "203.0.x.x", "removed"]) assert.ok(text.includes(s), "missing: " + s);
  assert.ok(p.doc.getElementById("active").all().some((n) => n.tagName === "button" && n.textContent === "Lift"), "an active penalty has a Lift button");
  assert.doesNotMatch(text, /\bpublic\b/i, "Guests and Members, never Public");
});

test("owner panel source: text goes in as text only, nothing stored, only the auth Worker is called, page is noindex with a tight CSP", () => {
  const src = read("owner/penalties/penalties.js"), html = read("owner/penalties/index.html");
  assert.doesNotMatch(src, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|localStorage|sessionStorage|eval\(/);
  assert.match(html, /noindex, nofollow/); assert.match(html, /default-src 'none'; script-src 'self'; style-src 'self'; connect-src https:\/\/auth\.cloverkingdom\.net/);
  assert.doesNotMatch(html, /<script>|onclick=|style=/);
  assert.doesNotMatch(src + html + read("owner/penalties/penalties.css"), /\bpublic\b/i);
});
