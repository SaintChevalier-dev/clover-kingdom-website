"use strict";
/* THE UNIVERSE portal goes live (Jacob 2026-12-12): URL safety, the window.sagePortal API, typed portal commands, refusal suppression in
   base.js, the 3D portal sync and click-to-open, and the CSP frame-src matching the embed allowlist. */
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const root = join(__dirname, "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const core = () => import(join(root, "base/sage-portal-core.js"));

/* ---- a tiny DOM, just enough for sage-portal.js ---- */
function fakeDom() {
  const listeners = {}, events = [];
  class El {
    constructor(tag) { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.hidden = false; this._text = ""; this.className = ""; this.id = ""; this.parentNode = null; this.ls = {}; this.offsetParent = {}; }
    set textContent(v) { this._text = String(v); this.children = []; } get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); } getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(t, f) { (this.ls[t] = this.ls[t] || []).push(f); }
    fire(t, e) { (this.ls[t] || []).forEach((f) => f(Object.assign({ target: this, preventDefault() {}, stopPropagation() {} }, e || {}))); }
    click() { this.fire("click"); }
    focus() { doc.activeElement = this; }
    all() { return this.children.flatMap((c) => [c, ...c.all()]); }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel) { const tags = sel.split(",").map((s) => s.trim().replace(/\[.*\]$/, "").toUpperCase()); return this.all().filter((e) => tags.includes(e.tagName)); }
  }
  const doc = { body: new El("body"), activeElement: null, createElement: (t) => new El(t) };
  doc.documentElement = doc.body;
  const win = { addEventListener: (t, f) => { (listeners[t] = listeners[t] || []).push(f); }, dispatchEvent: (ev) => { events.push(ev); (listeners[ev.type] || []).forEach((f) => f(ev)); return true; } };
  const byId = (id) => doc.body.all().find((e) => e.id === id) || null;
  return { doc, win, events, byId };
}
let portalMod = null, dom = null;
async function portal() {
  if (portalMod) return portalMod;
  dom = fakeDom();
  global.window = dom.win; global.document = dom.doc; global.location = { hostname: "cloverkingdom.net" };
  global.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init && init.detail; } };
  portalMod = await import(join(root, "base/sage-portal.js"));
  return portalMod;
}

test("safeUrl: https to a public host only", async () => {
  const { safeUrl } = await core();
  ["https://www.google.com", "https://en.wikipedia.org/wiki/Clover", "https://cloverkingdom.net/classic/", "HTTPS://GitHub.com/x?y=1#z", "https://8.8.8.8/"]
    .forEach((u) => assert.equal(safeUrl(u).ok, true, u));
  const bad = {
    "http://www.google.com": "scheme", "javascript:alert(1)": "scheme", "JaVaScRiPt:alert(1)": "scheme", "data:text/html,<b>x</b>": "scheme", "file:///etc/passwd": "scheme",
    "ftp://example.org": "scheme", "//www.google.com": "scheme", "https://localhost/": "private_host", "https://api.localhost/": "private_host", "https://printer.local/": "private_host",
    "https://127.0.0.1/": "private_ip", "https://127.8.9.1:443/": "private_ip", "https://10.0.0.5/": "private_ip", "https://192.168.1.1/": "private_ip", "https://172.16.0.1/": "private_ip",
    "https://172.31.255.255/": "private_ip", "https://169.254.169.254/latest/meta-data": "private_ip", "https://0.0.0.0/": "private_ip", "https://2130706433/": "private_ip", "https://0x7f.1/": "private_ip",
    "https://[::1]/": "ipv6", "https://[fd00::1]/": "ipv6", "https://user:pass@example.com/": "credentials", "https://user@example.com/": "credentials",
    "https://example.com:8443/": "port", "https://intranet/": "hostname", "https://exa mple.com/": "bad_chars", "https://example.com/\nx": "bad_chars"
  };
  for (const [u, why] of Object.entries(bad)) { const r = safeUrl(u); assert.equal(r.ok, false, u); assert.equal(r.reason, why, u); }
  assert.equal(safeUrl("https://172.32.0.1/").ok, true);   /* outside 172.16/12 */
  assert.equal(safeUrl(null).ok, false); assert.equal(safeUrl("https://x.com/" + "a".repeat(3000)).ok, false);
});

test("titles are clamped to 40 chars and stripped; embed vs jump", async () => {
  const { clampTitle, viewMode, cleanPortalAction, EMBED_HOSTS } = await core();
  assert.equal(clampTitle("x".repeat(80)).length, 40);
  assert.equal(clampTitle("  <b>Hi</b>\n there "), "bHi/b there");
  assert.equal(clampTitle("", "www.google.com"), "google.com");
  assert.equal(viewMode("en.wikipedia.org"), "embed"); assert.equal(viewMode("archive.org"), "embed"); assert.equal(viewMode("cloverkingdom.net"), "embed");
  ["www.google.com", "github.com", "x.com", "www.youtube.com", "evilwikipedia.org", "unknown-site.dev"].forEach((h) => assert.equal(viewMode(h), "jump", h));
  assert.deepEqual(cleanPortalAction({ action: "close" }), { action: "close" });
  assert.equal(cleanPortalAction({ action: "open", url: "javascript:alert(1)", title: "x" }), null);
  assert.equal(cleanPortalAction({ action: "nuke" }), null); assert.equal(cleanPortalAction("open"), null); assert.equal(cleanPortalAction([]), null);
  const g = cleanPortalAction({ action: "OPEN", url: "https://www.google.com", title: "Google" });
  assert.deepEqual(g, { action: "open", url: "https://www.google.com/", host: "www.google.com", title: "Google", mode: "jump" });
  /* the page's CSP frame-src lists exactly the embed allowlist (an unlisted host could never frame anyway) */
  const csp = /frame-src ([^;]+);/.exec(read("index.html"))[1].trim().split(/\s+/);
  const want = EMBED_HOSTS.flatMap((h) => ["https://" + h, "https://*." + h]);
  assert.deepEqual(csp.slice().sort(), want.slice().sort());
});

test("typed portal commands: close / open / quick names only, never the door or a typed URL", async () => {
  const { portalCommand } = await core();
  ["close portal", "Close the portal.", "close the universe portal", "please close the portal", "can you close the universe portal now", "shut the portal", "Sage, close the portal!"]
    .forEach((q) => assert.deepEqual(portalCommand(q), { kind: "close" }, q));
  ["open the portal", "open portal", "open the universe portal", "show the portal"].forEach((q) => assert.deepEqual(portalCommand(q), { kind: "launcher" }, q));
  assert.equal(portalCommand("open google in the portal").portal.id, "google");
  assert.equal(portalCommand("Show Wikipedia on the universe portal").portal.id, "wikipedia");
  assert.equal(portalCommand("open the clover kingdom in the portal"), null, "Clover Kingdom is inside the Kingdom: not a portal quick-launch (2026-12-13)");
  ["open the door", "close the door", "what is the universe portal for?", "open https://evil.example in the portal", "open javascript:alert(1) in the portal",
    "tell me about portals", "", "close portal and then also explain everything about " + "x".repeat(200)].forEach((q) => assert.equal(portalCommand(q), null, q));
});

test("window.sagePortal: open / get / close / applyAction, the viewer and the state event", async () => {
  const P = await portal();
  assert.equal(window.sagePortal, P.default);
  assert.equal(P.get().state, "idle");
  assert.equal(P.open({ url: "http://www.google.com", title: "Google" }), null);
  assert.equal(P.open({ url: "https://127.0.0.1/", title: "x" }), null);
  assert.equal(P.get().state, "idle");

  const g = P.open({ url: "https://www.google.com", title: "Google" });
  assert.equal(g.state, "active"); assert.equal(g.host, "www.google.com"); assert.equal(g.mode, "jump"); assert.equal(g.viewer, true);
  const ov = dom.byId("sage-portal"); assert.equal(ov.hidden, false);
  assert.equal(dom.byId("sp-title").textContent, "Google");
  assert.equal(dom.byId("sp-url").textContent, "https://www.google.com/");
  const nt = dom.byId("sp-newtab"); assert.equal(nt.hidden, false); assert.equal(nt.href, "https://www.google.com/"); assert.equal(nt.target, "_blank"); assert.equal(nt.rel, "noopener noreferrer");
  assert.ok(dom.byId("sp-jump"), "frame-blocking site shows the Portal Jump card"); assert.equal(dom.byId("sp-frame"), null);
  assert.equal(dom.byId("sp-launch").rel, "noopener noreferrer");
  assert.equal(dom.byId("sp-quick").hidden, true, "no quick bar when Sage opened it");
  const st = dom.events.filter((e) => e.type === "ckw:portal-state").pop(); assert.equal(st.detail.state, "active"); assert.equal(st.detail.title, "Google");

  P.open({ url: "https://en.wikipedia.org/wiki/Clover", title: "Clover" });
  const f = dom.byId("sp-frame"); assert.ok(f); assert.equal(f.getAttribute("sandbox"), "allow-scripts allow-same-origin allow-forms allow-popups"); assert.equal(f.src, "https://en.wikipedia.org/wiki/Clover");
  P.open({ url: "https://cloverkingdom.net/classic/", title: "Clover Kingdom" });
  assert.equal(dom.byId("sp-frame").getAttribute("sandbox"), "allow-scripts allow-forms allow-popups", "same-site page never gets allow-same-origin");

  const c = P.close(); assert.equal(c.state, "idle"); assert.equal(c.url, ""); assert.equal(ov.hidden, true);
  assert.equal(dom.events.filter((e) => e.type === "ckw:portal-state").pop().detail.state, "idle");

  assert.equal(P.applyAction({ action: "open", url: "https://www.google.com", title: "Google".repeat(20) }).title.length, 40);
  assert.equal(P.applyAction({ action: "open", url: "javascript:alert(1)" }), null); assert.equal(P.get().state, "active", "a bad action changes nothing");
  assert.equal(P.applyAction({ action: "close" }).state, "idle");
  assert.equal(P.applyAction(null), null);

  /* events: ckw:portal-action and ckw:universe-click */
  window.dispatchEvent(new CustomEvent("ckw:portal-action", { detail: { action: "open", url: "https://github.com/", title: "GitHub" } }));
  assert.equal(P.get().host, "github.com");
  window.dispatchEvent(new CustomEvent("ckw:portal-action", { detail: { action: "close" } }));
  assert.equal(P.get().state, "idle");
  window.dispatchEvent(new CustomEvent("ckw:universe-click", { detail: {} }));
  assert.equal(ov.hidden, false); assert.equal(dom.byId("sp-quick").hidden, false, "clicking the portal shows the quick-launch bar"); assert.ok(dom.byId("sp-idle"));
  const chip = dom.byId("sp-quick").children.find((b) => b.getAttribute("data-portal") === "wikipedia"); chip.click();
  assert.equal(P.get().host, "en.wikipedia.org"); assert.ok(dom.byId("sp-frame"));
  dom.byId("sp-hide").click(); assert.equal(ov.hidden, true); assert.equal(P.get().state, "active", "hiding the viewer keeps the portal open");
  dom.byId("sp-close").click(); assert.equal(P.get().state, "idle");
  window.dispatchEvent(new CustomEvent("ckw:universe-click", { detail: { source: "homeroom" } }));
  assert.equal(ov.hidden, true, "the homeroom UNIVERSE button does not cover the page with the portal viewer");
  window.dispatchEvent(new CustomEvent("ckw:universe-click", { detail: {} }));
  assert.equal(ov.hidden, false, "a click on the room portal still opens the viewer");
  assert.deepEqual(P.command("close the universe portal"), { kind: "close" });
});

test("base.js hands reply.portal to window.sagePortal only on a real turn, and answers typed portal commands", () => {
  const base = read("base/base.js");
  assert.match(base, /if \(realTurn && data_last && data_last\.portal\) portalDone = applyPortalAction\(data_last\.portal\);/);
  assert.match(base, /const realTurn = res\.live && !refused;/);
  assert.ok(base.indexOf("portalDone = applyPortalAction") > base.indexOf("const realTurn = res.live && !refused;"));
  assert.match(base, /const pc = !locked && !CRISIS_RE\.test\(q\) \? portalCommand\(q\) : null;/);
  assert.ok(base.indexOf("const pc = !CRISIS_RE") < base.indexOf("const res = await answer(q);"), "typed portal commands never reach the server");
  /* the helpers themselves, run against a fake window.sagePortal */
  const src = /function applyPortalAction\(p\) \{[\s\S]*?\n\}\nfunction portalCommand\(q\) \{[\s\S]*?\n\}\n/.exec(base)[0];
  const calls = [];
  const win = { sagePortal: { applyAction: (p) => { calls.push(p); return { state: p.action === "open" ? "active" : "idle" }; }, command: (q) => (q === "close portal" ? { kind: "close" } : null) } };
  const fns = new Function("window", src + "return { applyPortalAction, portalCommand };")(win);
  assert.equal(fns.applyPortalAction(null), null); assert.equal(fns.applyPortalAction("open"), null);
  assert.equal(fns.applyPortalAction({ action: "close" }).state, "idle"); assert.equal(calls.length, 1);
  assert.deepEqual(fns.portalCommand("close portal"), { kind: "close" });
  const none = new Function("window", src + "return { applyPortalAction, portalCommand };")({});
  assert.equal(none.applyPortalAction({ action: "close" }), null); assert.equal(none.portalCommand("close portal"), null);
});

test("the 3D portal follows the page state and a click on it opens the viewer", () => {
  const u = read("base/sage-universe.js"), s3d = read("base/sage-3d.js"), hall = read("base/sage-hall.js"), idx = read("index.html");
  assert.match(u, /addEventListener\("ckw:portal-state"/);
  assert.match(u, /activate\(s\) \{/); assert.match(u, /setPlaque\("UNIVERSE \\u00b7 " \+ host\)/); assert.match(u, /setPlaque\("UNIVERSE"\)/);
  assert.match(hall, /hall\.userData\.universe = furniture\.userData\.universe/);
  assert.match(s3d, /new CustomEvent\("ckw:universe-click"/);
  assert.ok(s3d.indexOf('"ckw:universe-click"') < s3d.indexOf("if (RIG) { if (hit) { noteActive();"), "the portal is checked before the Sage tap");
  assert.match(idx, /<script type="module" src="\/base\/sage-portal\.js\?v=5"><\/script>\s*<script type="module" src="\/base\/base\.js\?v=(6[2-9]|7[0-9])"><\/script>/);
  assert.match(idx, /sage-portal\.css\?v=3/);
  const p = read("base/sage-portal.js");
  assert.doesNotMatch(p, /innerHTML|eval\(|new Function|fetch\(/);
  assert.match(p, /rel = "noopener noreferrer"/);
});
