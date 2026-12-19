import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const rd = (p) => fs.readFileSync(new URL("../" + p, import.meta.url), "utf8");
const tick = () => new Promise((r) => setTimeout(r, 30));

class Node {
  constructor(tag) { this.tagName = String(tag || "").toUpperCase(); this.children = []; this.attrs = {}; this.listeners = {}; this._text = ""; this.className = ""; this.value = ""; this.disabled = false; this.parentNode = null; }
  setAttribute(k, v) { this.attrs[k] = String(v); if (k === "class") this.className = String(v); }
  getAttribute(k) { return this.attrs[k]; }
  appendChild(c) { if (c) { c.parentNode = this; this.children.push(c); } return c; }
  removeChild(c) { this.children = this.children.filter((x) => x !== c); if (c) c.parentNode = null; return c; }
  replaceChild(n, old) { const i = this.children.indexOf(old); if (i >= 0) { this.children[i] = n; n.parentNode = this; old.parentNode = null; } return old; }
  get firstChild() { return this.children[0] || null; }
  set textContent(v) { this._text = String(v); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => (c && c.textContent !== undefined ? c.textContent : String((c && c.data) || ""))).join(""); }
  addEventListener(t, f) { (this.listeners[t] = this.listeners[t] || []).push(f); }
  querySelector(sel) {
    const m = /^\[name=([^\]]+)\]$/.exec(sel);
    const walk = (n) => { if (m && n.attrs && n.attrs.name === m[1]) return n; for (const c of n.children || []) { const hit = walk(c); if (hit) return hit; } return null; };
    return walk(this);
  }
  all(out = []) { out.push(this); this.children.forEach((c) => c.all && c.all(out)); return out; }
}
function makeDom() {
  const card = Object.assign(new Node("main"), { attrs: { id: "card" } });
  const body = new Node("body"); body.appendChild(card);
  return { body, card, createElement: (t) => new Node(t), createTextNode: (t) => ({ data: t, textContent: String(t) }), getElementById: (id) => body.all().find((n) => n.attrs && n.attrs.id === id) || (card.attrs.id === id ? card : null) };
}
function run(file, fetchImpl) {
  const doc = makeDom();
  const ctx = vm.createContext({ document: doc, window: {}, fetch: fetchImpl, Promise, setTimeout, console, URL });
  vm.runInContext(rd(file), ctx);
  return doc;
}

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

test("public catalogue UI draws approved kits and community items from the API, with seller links only", async () => {
  const fetchImpl = (url) => {
    const kits = { ok: true, kits: [{ id: "aaaaaaaaaaaaaaaaaaaaaaaa", slug: "studio-kit", title: "Studio Kit", room_type: "studio", ability: "Turns a spare room into a recording studio", items: [{ id: "bbbbbbbbbbbbbbbbbbbbbbbb", name: "Desk lamp", url: "https://lamps.example/desk", domain: "lamps.example", why: "Warm light", quantity: 1, note: "desk" }] }] };
    const items = { ok: true, items: [{ id: "bbbbbbbbbbbbbbbbbbbbbbbb", name: "Desk lamp", url: "https://lamps.example/desk", domain: "lamps.example", why: "Warm light" }], note: "You buy directly from the seller. Delivery, shipping and returns are between you and the seller's site; the Kingdom isn't part of that order." };
    const body = String(url).includes("/api/catalog/kits") ? kits : items;
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
  const doc = run("catalogue/catalogue.js", fetchImpl); await tick();
  const text = doc.card.textContent;
  for (const s of ["Kingdom catalogue", "Kits (1)", "Studio Kit", "studio", "Desk lamp", "Buy direct at lamps.example", "Community items (1)", "Delivery, shipping and returns"]) assert.ok(text.includes(s), "missing: " + s);
  assert.ok(doc.card.all().some((n) => n.tagName === "A" && n.attrs.href === "https://lamps.example/desk"));
  assert.doesNotMatch(text, /\$\d|stripe/i);
});

test("owner catalogue UI: a non-owner sees only the quiet line; the owner sees the kit form", async () => {
  const guest = run("owner/catalogue/catalogue.js", () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ signedIn: false }) }));
  await tick();
  assert.match(guest.card.textContent, /Nothing to see here\./);
  assert.doesNotMatch(guest.card.textContent, /Kits and room-conversion packs|Create kit/);
  const fetchOwner = (url) => {
    const u = String(url);
    let body = { signedIn: true, isOwner: true };
    if (u.includes("/api/catalog/queue")) body = { ok: true, items: [{ id: "bbbbbbbbbbbbbbbbbbbbbbbb", name: "Desk lamp", url: "https://lamps.example/desk", status: "approved" }], notes: [] };
    if (u.includes("/api/catalog/kits/queue")) body = { ok: true, kits: [{ id: "aaaaaaaaaaaaaaaaaaaaaaaa", slug: "studio-kit", title: "Studio Kit", room_type: "studio", ability: "A quiet corner", status: "pending", items: [] }] };
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) });
  };
  const owner = run("owner/catalogue/catalogue.js", fetchOwner); await tick(); await tick();
  const text = owner.card.textContent;
  for (const s of ["Kingdom catalogue review", "Kits and room-conversion packs", "Create kit", "Studio Kit", "Attach"]) assert.ok(text.includes(s), "missing: " + s);
});
