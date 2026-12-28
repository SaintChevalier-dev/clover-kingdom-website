import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  makeSagePass, verifySagePass, sagePassHolder, membershipRequiredResponse,
  mayIssueSession, paidLoginGateOn, libraryAccess, isOwnerKey,
} from "../index.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

class AuthDB {
  constructor() {
    this.members = new Map();
    this.sessions = new Map();
    this.billing = new Map();
  }
  prepare(sql) {
    const self = this;
    const binds = [];
    const stmt = {
      bind(...args) { binds.push(...args); return stmt; },
      async all() { return { results: [] }; },
      async first() {
        if (/FROM members WHERE discord_id/.test(sql)) return self.members.get(binds[0]) || null;
        if (/FROM sessions WHERE discord_id/.test(sql)) {
          const [id, exp, epoch] = binds;
          for (const s of self.sessions.values()) {
            if (s.discord_id === id && !s.revoked_at && s.expires_at > exp && s.session_epoch === epoch) return s;
          }
          return null;
        }
        if (/FROM member_billing WHERE member_key/.test(sql)) return self.billing.get(binds[0]) || null;
        return null;
      },
      async run() { return { meta: { changes: 0 } }; },
    };
    return stmt;
  }
}

function envFor(overrides = {}) {
  return { SITE_ORIGIN: "https://cloverkingdom.net", DB: new AuthDB(), SAGE_PASS_KEY: "test-pass-key", PAID_LOGIN_GATE: "off", ...overrides };
}

test("PF1: merged worker keeps live auth routes, owner keys, and billing", () => {
  const src = readFileSync(join(root, "index.js"), "utf8");
  const base = readFileSync(join(root, "index.live-base.js"), "utf8");
  const required = [
    "GET /auth/login", "GET /auth/callback", "GET /auth/github", "GET /auth/github/callback",
    "POST /auth/email", "GET /auth/email/verify", "POST /auth/email/verify",
    "POST /auth/logout", "GET /api/me", "GET /api/sage-pass",
    "/api/sage-pass/verify", "GET /api/library-access",
    "GET /api/essence", "POST /api/essence",
    "GET /api/roundtable", "GET /api/feed", "GET /api/quests",
    "POST /api/roundtable/vote", "POST /api/quests", "POST /api/quests/update",
    "OWNER_GITHUB_ID", "OWNER_DISCORD_ID", "OWNER_EMAIL_ID",
    "PAID_LOGIN_GATE", "libraryAccess",
    "POST /auth/billing/checkout", "POST /auth/billing/portal", "POST /auth/billing/sync", "POST /auth/billing/webhook",
    "POST /api/owner/membership/revoke", "POST /api/owner/membership/unrevoke",
  ];
  for (const r of required) assert.ok(src.includes(r), "missing " + r);
  for (const r of required.filter((x) => !x.includes("billing") && !x.includes("owner/membership"))) {
    assert.ok(base.includes(r) || r === "POST /auth/email" && base.includes("POST /auth/email"), "live base missing " + r);
  }
  // Billing was added on top of the live source, not a replacement of it.
  assert.ok(src.includes("from \"./billing.js\""));
  assert.ok(!src.includes("FULL_CONTENT_WILL_BE_REPLACED"));
});

test("SP11/SP12: pass-verify honours banned and logout", async () => {
  const env = envFor();
  const mid = "em:member1";
  env.DB.members.set(mid, { discord_id: mid, display_name: "Ada", blocked: 0, session_epoch: 1 });
  const exp = new Date(Date.now() + 3600e3).toISOString();
  env.DB.sessions.set("s1", { id_hash: "s1", discord_id: mid, revoked_at: null, expires_at: exp, session_epoch: 1 });
  const pass = await makeSagePass(env.SAGE_PASS_KEY, { mid, name: "Ada" });
  assert.ok(await verifySagePass(env.SAGE_PASS_KEY, pass));

  const ok = await sagePassHolder(env, mid);
  assert.equal(ok.ok, true);

  env.DB.members.get(mid).blocked = 1;
  const banned = await sagePassHolder(env, mid);
  assert.equal(banned.ok, false);
  assert.equal(banned.reason, "banned");

  env.DB.members.get(mid).blocked = 0;
  env.DB.sessions.get("s1").revoked_at = new Date().toISOString();
  const loggedOut = await sagePassHolder(env, mid);
  assert.equal(loggedOut.ok, false);
  assert.equal(loggedOut.reason, "logged_out");
});

test("SL8/SL9: gate re-checks tier per request; checkout stays session-only; login still issued", async () => {
  const env = envFor({ PAID_LOGIN_GATE: "on" });
  assert.equal(paidLoginGateOn(env), true);
  const unpaid = { discord_id: "em:unpaid", display_name: "Pat" };
  const issued = await mayIssueSession(env, unpaid.discord_id);
  assert.equal(issued.ok, true);

  const denied = await membershipRequiredResponse(env, unpaid);
  assert.equal(denied.status, 402);
  const body = await denied.json();
  assert.equal(body.error, "membership_required");
  assert.equal(body.membershipPaid, false);

  env.DB.billing.set(unpaid.discord_id, { member_key: unpaid.discord_id, status: "active" });
  const allowed = await membershipRequiredResponse(env, unpaid);
  assert.equal(allowed, null);

  const src = readFileSync(join(root, "index.js"), "utf8");
  const start = src.indexOf("if (k === \"POST /auth/billing/checkout\"");
  assert.ok(start > 0);
  const checkoutBlock = src.slice(start, start + 1200);
  assert.ok(checkoutBlock.includes("writeGuard"), "checkout must use writeGuard (logged-in session)");
  assert.ok(!/anonymous/.test(checkoutBlock));
});

test("SL12/SL16 note: owner lease/rate-limit exemption left as a design choice", () => {
  const src = readFileSync(join(root, "index.js"), "utf8");
  assert.ok(isOwnerKey("gh:223178989"));
  assert.ok(src.includes("design choice for Saint Chevalier"));
  // This Worker does not add a special owner bypass in limited().
  const lim = src.slice(src.indexOf("async function limited"), src.indexOf("async function login"));
  assert.ok(!lim.includes("isOwnerKey"));
});
