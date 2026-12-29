/* CKC (Clover Kingdom Content) page, 2026-12-29: /ckc/ exists, is linked from the Hall's CLOVER KINGDOM CONTENT shelf,
   passes the public seal, uses no inline scripts / eval / innerHTML, and every image it references exists on disk. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const data = () => import(join(root, "ckc/ckc-data.js"));

test("CKC files exist and the page links its own stylesheet, script and data", () => {
  for (const f of ["ckc/index.html", "ckc/ckc.css", "ckc/ckc.js", "ckc/ckc-data.js"]) assert.ok(existsSync(join(root, f)), f);
  const html = read("ckc/index.html");
  assert.match(html, /<link rel="stylesheet" href="\/ckc\/ckc\.css\?v=1">/);
  assert.match(html, /<script type="module" src="\/ckc\/ckc\.js\?v=1"><\/script>/);
  assert.match(read("ckc/ckc.js"), /from "\.\/ckc-data\.js\?v=1"/);
  assert.match(html, /Content-Security-Policy/);
  assert.match(html, /id="ckc-back-hall"/);
  assert.match(html, /<dialog class="ckc-lightbox" id="ckc-lightbox"/);
  assert.match(html, /<dialog class="ckc-sheetview" id="ckc-sheetview"/);
});

test("the Hall's CLOVER KINGDOM CONTENT shelf links to /ckc/ with the Open Full CKC Library button", () => {
  const js = read("base/content-shelf.js");
  assert.match(js, /lib\.href = "\/ckc\/"/);
  assert.match(js, /"Open Full CKC Library →"/);
  assert.match(js, /lib\.id = "cs-open-library"/);
  assert.match(read("base/content-shelf.css"), /\.cs-library \{/);
  const idx = read("index.html");
  assert.match(idx, /\/base\/content-shelf\.js\?v=6/);
  assert.match(idx, /\/base\/content-shelf\.css\?v=2/);
});

test("CKC has the seven sections, Trading Cards first", async () => {
  const d = await data();
  assert.deepEqual(d.TABS.map((t) => t.label), ["Trading Cards", "Character Sheets", "Pictures", "Videos", "Songs", "Open-Source Repos", "Posts & Drops"]);
  const html = read("ckc/index.html");
  for (const t of d.TABS) assert.match(html, new RegExp('id="ckc-panel-' + t.id + '"'), t.id);
});

test("trading cards: 001-015 all present, real files, honest status, queued tile for the archetype with no card", async () => {
  const d = await data();
  const nums = new Set(d.CARDS.map((c) => c.number));
  for (let n = 1; n <= 15; n++) assert.ok(nums.has(String(n).padStart(3, "0")), "card " + n);
  for (const c of d.CARDS) {
    assert.ok(["approved", "review"].includes(c.status), c.id);
    assert.ok(c.statusText && c.alt && c.name, c.id);
    assert.ok(existsSync(join(root, c.img)), c.img);
    assert.ok(existsSync(join(root, c.thumb)), c.thumb);
  }
  const approved = d.CARDS.filter((c) => c.status === "approved").map((c) => c.number).sort();
  assert.deepEqual(approved, ["001", "002", "011", "012"]);
  assert.ok(d.QUEUED_CARDS.some((q) => q.name === "Game Master" && /queued/.test(q.note)));
});

test("character sheets: the SI archetype sheets are present and every portrait exists", async () => {
  const d = await data();
  const ids = d.SHEETS.map((s) => s.id);
  for (const id of ["saint-chevalier", "valhalla", "sage", "sage-discord", "knight", "tek-phoenix-knight", "painter", "dragon", "healer", "wizard-king", "roster", "tek-tribe", "deity-personal-trainer", "ck-calendar", "incarnation", "game-master"]) assert.ok(ids.includes(id), id);
  const cardIds = new Set(d.CARDS.map((c) => c.id));
  for (const s of d.SHEETS) {
    if (s.portrait) assert.ok(existsSync(join(root, s.portrait)), s.portrait);
    assert.ok(s.role && s.lookText, s.id);
    for (const c of s.cards) assert.ok(cardIds.has(c), s.id + " -> " + c);
  }
  for (const p of d.PICTURES) assert.ok(existsSync(join(root, p.src)), p.src);
  for (const v of d.VIDEOS) { assert.ok(existsSync(join(root, v.src)), v.src); if (v.poster) assert.ok(existsSync(join(root, v.poster)), v.poster); }
});

test("repos on CKC are the shelf's public repos only", async () => {
  const d = await data();
  const shelf = JSON.parse(read("base/content-shelf.json"));
  assert.deepEqual(d.REPOS.map((r) => r.url), shelf.tabs.repos.items.map((i) => i.url));
  for (const r of d.REPOS) assert.match(r.url, /^https:\/\/github\.com\/SaintChevalier-dev\//);
});

function ckcFiles() {
  const out = [];
  const walk = (dir) => { for (const f of readdirSync(join(root, dir))) { const p = dir + "/" + f; if (statSync(join(root, p)).isDirectory()) walk(p); else out.push(p); } };
  walk("ckc");
  return out;
}

test("public seal: no personal names, private paths, archived domain variants or secrets in /ckc/ or the shelf link", () => {
  const banned = new RegExp(["Jac" + "ob", "Cheval" + "ierlabs", "jacob" + "chevalier", "scroll" + "asi", "school" + "isi", "scroll" + "light", "scroll[ -]?" + "lite", "Brook" + "shire", "\\b[A-Z]:\\\\[A-Za-z]", "/work" + "space", "/ho" + "me/", "/cur" + "sor/", "discord\\.gg", "pass" + "word\\s*[:=]", "api[_-]?" + "key\\s*[:=]", "sk_" + "live", "sk_" + "test", "gh" + "[pous]_", "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[a-z]{2,}", "\\bcan" + "on\\b"].join("|"), "i");
  for (const f of ckcFiles()) {
    if (/\.(webp|png|jpg|jpeg|mp4)$/i.test(f)) { assert.doesNotMatch(f, banned, "filename " + f); continue; }
    assert.doesNotMatch(read(f), banned, f);
  }
  const shelfAdded = read("base/content-shelf.js").split("\n").filter((l) => /ckc|CKC/.test(l)).join("\n");
  assert.doesNotMatch(shelfAdded, banned);
});

test("CKC is CSP-safe: no inline scripts, no eval, no innerHTML, no document.write", () => {
  const html = read("ckc/index.html");
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) { assert.match(m[1], /\ssrc=/, "script without src"); assert.equal(m[2].trim(), "", "inline script body"); }
  assert.doesNotMatch(html, /\son[a-z]+\s*=/i, "inline event handler");
  assert.doesNotMatch(html, /style\s*=\s*"/i, "inline style attribute");
  for (const f of ["ckc/ckc.js", "ckc/ckc-data.js"]) {
    const s = read(f);
    assert.doesNotMatch(s, /\binnerHTML\b|\bouterHTML\b|insertAdjacentHTML|document\.write|\beval\s*\(|new Function\b/, f);
  }
});

test("every image, video, stylesheet and script referenced by /ckc/ exists on disk", () => {
  const html = read("ckc/index.html");
  const refs = [...html.matchAll(/(?:src|href|poster)="(\/[^"#?]+)(?:\?[^"]*)?"/g)].map((m) => m[1]).filter((u) => /\.(webp|png|jpg|svg|css|js|mp4)$/.test(u));
  assert.ok(refs.length >= 4);
  for (const u of refs) assert.ok(existsSync(join(root, u)), u);
  const jsRefs = [...(read("ckc/ckc.js") + read("ckc/ckc-data.js")).matchAll(/"(\/(?:ckc|images)\/[^"]+\.(?:webp|png|jpg|mp4))"/g)].map((m) => m[1]);
  for (const u of jsRefs) assert.ok(existsSync(join(root, u)), u);
});
