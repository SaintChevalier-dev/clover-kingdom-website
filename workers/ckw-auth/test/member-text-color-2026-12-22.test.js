// Member text color codes (2026-12-22): hex validation, contrast guard, guest write block,
// member save / reset, and persistence so a second member sees the first member's color.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "../index.js";
import { envFor } from "./support/auth-db.js";
import {
  normalizeHex, validateColorInput, contrastRatio, passesContrast, PRESETS,
  MESSAGE_SURFACE, CONTRAST_MIN, relativeLuminance,
} from "../member-text-color.js";

const SITE = "https://cloverkingdom.net";
const MIG_PROFILE = readFileSync(new URL("../migrations/0024_member_text_color.sql", import.meta.url), "utf8");
const MIG_CAL = readFileSync(new URL("../migrations/0011_calendar_posts.sql", import.meta.url), "utf8")
  + "\n" + readFileSync(new URL("../migrations/0012_calendar_activities.sql", import.meta.url), "utf8");
const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const sha256 = async (s) => b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

function hybrid(fake) {
  const db = new DatabaseSync(":memory:");
  db.exec(MIG_PROFILE);
  db.exec(MIG_CAL);
  return new Proxy(fake, {
    get(target, prop) {
      if (prop === "sql") return db;
      if (prop !== "prepare") return Reflect.get(target, prop);
      return (sql) => {
        if (!/member_profile|calendar_/.test(sql)) return target.prepare(sql);
        let binds = [];
        const st = {
          bind(...a) { binds = a; return st; },
          async first() { return db.prepare(sql).get(...binds) || null; },
          async all() { return { results: db.prepare(sql).all(...binds) }; },
          async run() { const r = db.prepare(sql).run(...binds); return { meta: { changes: r.changes } }; },
        };
        return st;
      };
    },
  });
}
function newEnv() {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  env.DB = hybrid(env.DB);
  return env;
}
function addMember(env, id, { paid = false, name } = {}) {
  env.DB.members.set(id, { discord_id: id, display_name: name || "Member " + id, blocked: 0, session_epoch: 0, is_si: 0, paid: paid ? 1 : 0, seat_key_hash: null, seat_key_source: null, seat_key_revoked_at: null });
  if (paid) env.DB.billing.set(id, { member_key: id, stripe_customer_id: "cus_" + id, stripe_subscription_id: "sub_" + id, status: "active", price_id: "price_test_33" });
}
async function session(env, id, tok) {
  const h = await sha256(tok);
  env.DB.sessions.set(h, { id_hash: h, discord_id: id, revoked_at: null, expires_at: new Date(Date.now() + 3600e3).toISOString(), session_epoch: env.DB.members.get(id).session_epoch });
  return tok;
}
const req = (env, method, path, { tok, body, origin = SITE } = {}) => {
  const headers = { Origin: origin };
  if (tok) headers.Cookie = "__Host-ckw_session=" + tok;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  return worker.fetch(new Request("https://auth.cloverkingdom.net" + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }), env);
};

test("hex normalize accepts only #RRGGBB and rejects injection strings", () => {
  assert.equal(normalizeHex("#ffe3a0"), "#FFE3A0");
  assert.equal(normalizeHex("  #AbCDef  "), "#ABCDEF");
  for (const bad of ["#fff", "#FFFF", "ffe3a0", "#GGHHII", "#FFE3A0; background:url(x)", "red", "rgb(1,2,3)", "#FFE3A0FF", "expression(alert(1))", "", null, 12]) {
    assert.equal(normalizeHex(bad), null, String(bad));
  }
});

test("WCAG contrast uses relative luminance against the dark message plate #2b2516", () => {
  const Lbg = relativeLuminance(MESSAGE_SURFACE);
  assert.ok(Lbg > 0 && Lbg < 0.05);
  const gold = contrastRatio("#FFE3A0", MESSAGE_SURFACE);
  assert.ok(gold >= CONTRAST_MIN, "gold preset must pass, got " + gold);
  const dark = contrastRatio("#2B2516", MESSAGE_SURFACE);
  assert.equal(Number(dark.toFixed(2)), 1);
  assert.equal(passesContrast("#1A1208"), false);
  assert.equal(validateColorInput("#1A1208").error, "contrast_too_low");
  assert.equal(validateColorInput("#FFE3A0").ok, true);
});

test("every preset passes the contrast guard", () => {
  for (const p of PRESETS) {
    const v = validateColorInput(p.hex);
    assert.equal(v.ok, true, p.id + " " + p.hex + " ratio " + v.ratio);
  }
});

test("guest stays default and cannot write or persist a color", async () => {
  const env = newEnv();
  const me = await req(env, "GET", "/api/me?quiet=1");
  assert.equal(me.status, 200);
  const guest = await me.json();
  assert.equal(guest.signedIn, false);
  assert.equal(guest.textColor, undefined);
  const write = await req(env, "POST", "/api/member/text-color", { body: { color: "#FFE3A0" } });
  assert.equal(write.status, 401);
  const read = await req(env, "GET", "/api/member/text-color");
  assert.equal(read.status, 401);
});

test("unpaid signed-in login cannot save a member color", async () => {
  const env = newEnv();
  addMember(env, "gh:8100", { paid: false, name: "Pat" });
  const tok = await session(env, "gh:8100", "t-free");
  const r = await req(env, "POST", "/api/member/text-color", { tok, body: { color: "#FFE3A0" } });
  assert.equal(r.status, 402);
});

test("member saves a preset and a valid custom hex; /api/me returns the normalized color", async () => {
  const env = newEnv();
  addMember(env, "gh:8101", { paid: true, name: "Ada" });
  const tok = await session(env, "gh:8101", "t-ada");
  const preset = await req(env, "POST", "/api/member/text-color", { tok, body: { color: "#ffe3a0" } });
  assert.equal(preset.status, 200);
  assert.equal((await preset.json()).textColor, "#FFE3A0");
  const custom = await req(env, "POST", "/api/member/text-color", { tok, body: { color: "#9ec8ff" } });
  assert.equal(custom.status, 200);
  assert.equal((await custom.json()).textColor, "#9EC8FF");
  const me = await (await req(env, "GET", "/api/me", { tok })).json();
  assert.equal(me.textColor, "#9EC8FF");
});

test("invalid hex and injection are rejected; low-contrast hex is caught by the guard", async () => {
  const env = newEnv();
  addMember(env, "gh:8102", { paid: true, name: "Bea" });
  const tok = await session(env, "gh:8102", "t-bea");
  for (const color of ["#fff", "red", "#FFE3A0;}", "url(javascript:alert(1))", "#GG0000"]) {
    const r = await req(env, "POST", "/api/member/text-color", { tok, body: { color } });
    assert.equal(r.status, 400, color);
    assert.equal((await r.json()).error, "bad_hex");
  }
  const low = await req(env, "POST", "/api/member/text-color", { tok, body: { color: "#1A1208" } });
  assert.equal(low.status, 400);
  const j = await low.json();
  assert.equal(j.error, "contrast_too_low");
  assert.ok(j.ratio < CONTRAST_MIN);
});

test("reset restores the default color", async () => {
  const env = newEnv();
  addMember(env, "gh:8103", { paid: true, name: "Cy" });
  const tok = await session(env, "gh:8103", "t-cy");
  assert.equal((await req(env, "POST", "/api/member/text-color", { tok, body: { color: "#F6EFDC" } })).status, 200);
  const reset = await req(env, "POST", "/api/member/text-color", { tok, body: { reset: true } });
  assert.equal(reset.status, 200);
  assert.equal((await reset.json()).textColor, null);
  const me = await (await req(env, "GET", "/api/me", { tok })).json();
  assert.equal(me.textColor, null);
});

test("persistence proof: member B sees member A's saved color on A's calendar reply after reload", async () => {
  const env = newEnv();
  addMember(env, "gh:8201", { paid: true, name: "Ada" });
  addMember(env, "gh:8202", { paid: true, name: "Bea" });
  const tokA = await session(env, "gh:8201", "t-a");
  const tokB = await session(env, "gh:8202", "t-b");
  const owner = "284731104999768067";
  addMember(env, owner, { paid: true, name: "Jacob" });
  const tokO = await session(env, owner, "t-o");
  const POST = { id: "post-2026-12-22-color-proof", kind: "announcement", post_date: "2026-12-22", title: "Color proof", body: "Shared room.", author_name: "Clover Kingdom" };
  assert.equal((await req(env, "POST", "/api/calendar/posts", { tok: tokO, body: POST })).status, 201);
  assert.equal((await req(env, "POST", "/api/member/text-color", { tok: tokA, body: { color: "#9EE0C0" } })).status, 200);
  const reply = await req(env, "POST", "/api/calendar/posts/" + POST.id + "/replies", { tok: tokA, body: { body: "Hello from Ada." } });
  assert.equal(reply.status, 201);
  assert.equal((await reply.json()).reply.text_color, "#9EE0C0");
  const first = await (await req(env, "GET", "/api/calendar/posts", { tok: tokB })).json();
  const seen = first.posts[0].replies.find((r) => r.author_name === "Ada");
  assert.equal(seen.text_color, "#9EE0C0");
  assert.equal(seen.member_key, undefined);
  const reload = await (await req(env, "GET", "/api/calendar/posts", { tok: tokB })).json();
  assert.equal(reload.posts[0].replies.find((r) => r.author_name === "Ada").text_color, "#9EE0C0");
  const meB = await (await req(env, "GET", "/api/me", { tok: tokB })).json();
  assert.equal(meB.textColor, null);
});

test("Sage system styling stays separate: worker never attaches a member color to Sage fields", () => {
  const src = readFileSync(new URL("../index.js", import.meta.url), "utf8");
  assert.match(src, /\/api\/member\/text-color/);
  assert.doesNotMatch(src, /sage.*text_color|textColor.*sage/i);
});
