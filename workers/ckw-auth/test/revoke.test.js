import { test } from "node:test";
import assert from "node:assert/strict";
import worker, {
  mayIssueSession, libraryAccess, sagePassHolder, makeSagePass, isOwnerKey,
} from "../index.js";
import { createCheckout, fulfillCheckoutSession, upsertBilling } from "../billing.js";
import { ownerRevoke, ownerUnrevoke, memberKeyHash } from "../revoke.js";
import { isRevokedForMember, appendRevocation } from "../revoke-state.js";

const OWNER = "284731104999768067";
const MEMBER = "em:member-revoke-1";
const OTHER = "gh:999001";

class AuthDB {
  constructor() {
    this.members = new Map();
    this.sessions = new Map();
    this.billing = new Map();
    this.revocations = [];
    this.aliases = [];
    this.audit = [];
    this.nextRev = 1;
  }
  prepare(sql) {
    const self = this;
    const binds = [];
    const stmt = {
      bind(...args) { binds.push(...args); return stmt; },
      async first() {
        if (/FROM members WHERE discord_id/.test(sql)) return self.members.get(binds[0]) || null;
        if (/FROM members LIMIT 5000/.test(sql)) return [...self.members.values()][0] || null;
        if (/FROM sessions WHERE discord_id/.test(sql) && /revoked_at IS NULL AND expires_at/.test(sql)) {
          const [id, exp, epoch] = binds;
          for (const s of self.sessions.values()) {
            if (s.discord_id === id && !s.revoked_at && s.expires_at > exp && s.session_epoch === epoch) return s;
          }
          return null;
        }
        if (/JOIN members m/.test(sql) && /s.id_hash/.test(sql)) {
          const s = self.sessions.get(binds[0]);
          const exp = binds[1];
          if (!s || s.revoked_at || (exp && s.expires_at <= exp)) return null;
          const m = self.members.get(s.discord_id);
          if (!m || m.blocked) return null;
          if (s.session_epoch !== m.session_epoch) return null;
          return { discord_id: m.discord_id, display_name: m.display_name, is_si: m.is_si || 0, owner_discord_id: m.owner_discord_id || null };
        }
        if (/FROM sessions WHERE id_hash/.test(sql)) {
          const s = self.sessions.get(binds[0]);
          if (!s) return null;
          if (/revoked_at IS NULL/.test(sql) && s.revoked_at) return null;
          return s;
        }
        if (/FROM member_billing WHERE member_key/.test(sql)) return self.billing.get(binds[0]) || null;
        if (/FROM member_billing WHERE stripe_customer_id/.test(sql)) {
          for (const row of self.billing.values()) if (row.stripe_customer_id === binds[0]) return row;
          return null;
        }
        if (/FROM member_revocations WHERE member_key_hash = \? ORDER BY id DESC LIMIT 1/.test(sql)) {
          const rows = self.revocations.filter((r) => r.member_key_hash === binds[0]);
          return rows.at(-1) || null;
        }
        if (/FROM member_revocations WHERE member_key = \? OR member_key_hash = \? OR email_hash = \?/.test(sql)) {
          const [a, b, c] = binds;
          const rows = self.revocations.filter((r) => r.member_key === a || r.member_key_hash === b || (r.email_hash && r.email_hash === c));
          return rows.at(-1) || null;
        }
        if (/FROM member_aliases WHERE alias_key = \?/.test(sql) && !/member_key = \?/.test(sql)) {
          const row = self.aliases.find((r) => r.alias_key === binds[0]);
          return row || null;
        }
        return null;
      },
      async all() {
        if (/FROM members LIMIT 5000/.test(sql)) return { results: [...self.members.values()] };
        if (/FROM member_aliases WHERE member_key = \? OR alias_key = \?/.test(sql)) {
          const [mk, ak] = binds;
          return { results: self.aliases.filter((r) => r.member_key === mk || r.alias_key === ak) };
        }
        return { results: [] };
      },
      async run() {
        if (/INSERT INTO member_revocations/.test(sql)) {
          const [member_key, member_key_hash, email_hash, action, reason, at, by_member_key] = binds;
          self.revocations.push({
            id: self.nextRev++, member_key, member_key_hash, email_hash, action, reason, at, by_member_key,
          });
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO member_billing/.test(sql)) {
          const [member_key, stripe_customer_id, stripe_subscription_id, status, price_id, current_period_end, created_at, updated_at] = binds;
          const prev = self.billing.get(member_key) || {};
          self.billing.set(member_key, {
            member_key,
            stripe_customer_id: stripe_customer_id || prev.stripe_customer_id || null,
            stripe_subscription_id: stripe_subscription_id || prev.stripe_subscription_id || null,
            status,
            price_id: price_id || prev.price_id || null,
            current_period_end: current_period_end || prev.current_period_end || null,
            created_at: prev.created_at || created_at,
            updated_at,
          });
          return { meta: { changes: 1 } };
        }
        if (/UPDATE members SET blocked = 1, session_epoch/.test(sql)) {
          const [t, id] = binds;
          const m = self.members.get(id);
          if (m) { m.blocked = 1; m.session_epoch = (m.session_epoch || 0) + 1; m.updated_at = t; }
          return { meta: { changes: m ? 1 : 0 } };
        }
        if (/UPDATE members SET blocked = 0/.test(sql)) {
          const [t, id] = binds;
          const m = self.members.get(id);
          if (m) { m.blocked = 0; m.updated_at = t; }
          return { meta: { changes: m ? 1 : 0 } };
        }
        if (/UPDATE sessions SET revoked_at = \? WHERE discord_id = \? AND revoked_at IS NULL/.test(sql)) {
          const [t, id] = binds;
          let n = 0;
          for (const s of self.sessions.values()) {
            if (s.discord_id === id && !s.revoked_at) { s.revoked_at = t; n++; }
          }
          return { meta: { changes: n } };
        }
        if (/UPDATE sessions SET revoked_at = \? WHERE id_hash/.test(sql)) {
          const [t, hash] = binds;
          const s = self.sessions.get(hash);
          if (s && !s.revoked_at) s.revoked_at = t;
          return { meta: { changes: s ? 1 : 0 } };
        }
        if (/INSERT INTO audit_log/.test(sql)) {
          self.audit.push({ at: binds[0], actor: binds[1], action: binds[2], detail: binds[3] });
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO members/.test(sql)) {
          const [discord_id, display_name, , , blocked, session_epoch, last_verified_at, created_at, updated_at] = binds;
          const prev = self.members.get(discord_id);
          if (prev) {
            prev.display_name = display_name;
            prev.last_verified_at = last_verified_at;
            prev.updated_at = updated_at;
          } else {
            self.members.set(discord_id, {
              discord_id, display_name, blocked: blocked ?? 0, session_epoch: session_epoch ?? 0,
              last_verified_at, created_at, updated_at,
            });
          }
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO sessions/.test(sql)) {
          const [id_hash, discord_id, session_epoch, created_at, expires_at] = binds;
          self.sessions.set(id_hash, { id_hash, discord_id, session_epoch, created_at, expires_at, revoked_at: null });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
    };
    return stmt;
  }
}

function envFor(overrides = {}) {
  const DB = new AuthDB();
  return {
    SITE_ORIGIN: "https://cloverkingdom.net",
    AUTH_ORIGIN: "https://auth.cloverkingdom.net",
    SAGE_PASS_KEY: "test-pass-key",
    PAID_LOGIN_GATE: "off",
    STRIPE_SECRET_KEY_TEST: "sk_test_dummy",
    STRIPE_PRICE_ID_TEST: "price_test_33",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    DB,
    ...overrides,
  };
}

function seedMember(env, id, extra = {}) {
  env.DB.members.set(id, {
    discord_id: id,
    display_name: extra.display_name || "Member",
    blocked: extra.blocked || 0,
    session_epoch: extra.session_epoch ?? 1,
  });
  return env.DB.members.get(id);
}

function seedSession(env, id, tokenHash = "sess-" + id) {
  const m = env.DB.members.get(id);
  const exp = new Date(Date.now() + 3600e3).toISOString();
  const row = { id_hash: tokenHash, discord_id: id, revoked_at: null, expires_at: exp, session_epoch: m.session_epoch };
  env.DB.sessions.set(tokenHash, row);
  return row;
}

function ownerBody(hash, reason = "broke the conduct rules") {
  return { memberKeyHash: hash, reason };
}

test("revoke drops access on the next check, sage-pass re-verify is denied, and login is refused", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  seedSession(env, MEMBER);
  await upsertBilling(env, {
    member_key: MEMBER, stripe_customer_id: "cus_1", stripe_subscription_id: "sub_1", status: "active",
  });
  const pass = await makeSagePass(env.SAGE_PASS_KEY, { mid: MEMBER, name: "Member" });
  assert.equal((await sagePassHolder(env, MEMBER)).ok, true);
  const acc1 = await libraryAccess(env, MEMBER, false);
  assert.equal(acc1.membershipPaid, true);
  assert.equal(acc1.libraryTier, "members");

  const stripeCalls = [];
  const request = async (_env, method, path) => {
    stripeCalls.push({ method, path });
    return { data: { id: "sub_1", status: "canceled" } };
  };
  const hash = await memberKeyHash(MEMBER);
  const out = await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), request);
  assert.equal(out.ok, true);
  assert.equal(out.revoked, true);
  assert.equal(out.stripe.canceled, true);
  assert.equal(stripeCalls[0].method, "DELETE");
  assert.match(stripeCalls[0].path, /\/v1\/subscriptions\/sub_1/);

  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal(env.DB.members.get(MEMBER).blocked, 1);
  const sess = [...env.DB.sessions.values()][0];
  assert.ok(sess.revoked_at);
  assert.equal(env.DB.billing.get(MEMBER).status, "canceled");

  const holder = await sagePassHolder(env, MEMBER);
  assert.equal(holder.ok, false);
  assert.equal(holder.reason, "revoked");
  const acc2 = await libraryAccess(env, MEMBER, false);
  assert.equal(acc2.membershipPaid, false);
  assert.equal(acc2.libraryTier, "public");
  const gate = await mayIssueSession(env, MEMBER);
  assert.equal(gate.ok, false);
  assert.equal(gate.reason, "revoked");
  void pass;
});

test("revoked member cannot re-subscribe, including by webhook grant", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  const hash = await memberKeyHash(MEMBER);
  await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), async () => ({ data: {} }));
  const checkout = await createCheckout(env, { discord_id: MEMBER });
  assert.equal(checkout.error, "revoked");
  assert.equal(checkout.status, 403);

  const grant = await fulfillCheckoutSession(env, {
    mode: "subscription",
    payment_status: "paid",
    metadata: { member_key: MEMBER },
    customer: "cus_2",
    subscription: { id: "sub_2", status: "active", customer: "cus_2", items: { data: [{ price: { id: "price_test_33" } }] } },
  });
  assert.equal(grant.error, "revoked");
  assert.notEqual(env.DB.billing.get(MEMBER)?.status, "active");
});

test("unrevoke restores login and checkout; a later revoke works again", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  const hash = await memberKeyHash(MEMBER);
  await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), async () => ({ data: {} }));
  const restored = await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "cleared" });
  assert.equal(restored.ok, true);
  assert.equal(restored.revoked, false);
  assert.equal(await isRevokedForMember(env, MEMBER), false);
  assert.equal(env.DB.members.get(MEMBER).blocked, 0);
  const gate = await mayIssueSession(env, MEMBER);
  assert.equal(gate.ok, true);
  const checkout = await createCheckout(env, { discord_id: MEMBER }, {}, async () => ({
    data: { url: "https://checkout.stripe.com/c/pay/cs_test_1" },
  }));
  assert.ok(checkout.url);
});

test("email-hash block covers the same em: member key after revoke", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  const hash = await memberKeyHash(MEMBER);
  await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), async () => ({ data: {} }));
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  // Same email door key is the email hash subject.
  assert.equal(env.DB.revocations.at(-1).email_hash, MEMBER);
});

test("live Stripe cancel is inert until go-live; access still ends", async () => {
  const env = envFor({
    STRIPE_SECRET_KEY_TEST: "",
    STRIPE_SECRET_KEY_LIVE: "sk_live_dummy",
    STRIPE_LIVE_CHARGES: "0",
    STRIPE_PRICE_ID: "price_1UgzW4Fk3QjSH3ekTmwqlaEs",
  });
  seedMember(env, MEMBER);
  await upsertBilling(env, {
    member_key: MEMBER, stripe_customer_id: "cus_live", stripe_subscription_id: "sub_live", status: "active",
  });
  const calls = [];
  const request = async (...a) => { calls.push(a); return { data: { id: "sub_live" } }; };
  const hash = await memberKeyHash(MEMBER);
  const out = await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), request);
  assert.equal(out.ok, true);
  assert.equal(out.stripe.skipped, "live_inert");
  assert.equal(calls.length, 0);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal(env.DB.billing.get(MEMBER).status, "canceled");
});

test("owner cannot revoke themselves", async () => {
  const env = envFor();
  seedMember(env, OWNER, { display_name: "WK" });
  const hash = await memberKeyHash(OWNER);
  const out = await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash), async () => ({ data: {} }));
  assert.equal(out.error, "cannot_revoke_owner");
  assert.equal(await isRevokedForMember(env, OWNER), false);
});

async function sha256(s) {
  const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  return b64url(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
}

async function sessionCookie(env, memberKey) {
  const tok = "tok-" + memberKey;
  const hash = await sha256(tok);
  const m = env.DB.members.get(memberKey);
  env.DB.sessions.set(hash, {
    id_hash: hash, discord_id: memberKey, revoked_at: null,
    expires_at: new Date(Date.now() + 3600e3).toISOString(),
    session_epoch: m.session_epoch,
  });
  return tok;
}

function req(method, path, { cookie, origin, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (origin) headers.Origin = origin;
  if (cookie) headers.Cookie = "__Host-ckw_session=" + encodeURIComponent(cookie);
  return new Request("https://auth.cloverkingdom.net" + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

test("guest gets 401 and a non-owner gets 403 on revoke routes", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  seedMember(env, OTHER, { display_name: "Other" });
  const hash = await memberKeyHash(MEMBER);

  const guest = await worker.fetch(req("POST", "/api/owner/membership/revoke", {
    origin: env.SITE_ORIGIN, body: ownerBody(hash),
  }), env);
  assert.equal(guest.status, 401);

  const otherTok = await sessionCookie(env, OTHER);
  const forbidden = await worker.fetch(req("POST", "/api/owner/membership/revoke", {
    origin: env.SITE_ORIGIN, cookie: otherTok, body: ownerBody(hash),
  }), env);
  assert.equal(forbidden.status, 403);

  const unrevGuest = await worker.fetch(req("POST", "/api/owner/membership/unrevoke", {
    origin: env.SITE_ORIGIN, body: { memberKeyHash: hash },
  }), env);
  assert.equal(unrevGuest.status, 401);
});

test("owner revoke then unrevoke through the HTTP routes", async () => {
  const env = envFor();
  seedMember(env, OWNER, { display_name: "WK" });
  seedMember(env, MEMBER);
  seedSession(env, MEMBER);
  const hash = await memberKeyHash(MEMBER);
  const tok = await sessionCookie(env, OWNER);
  const revoked = await worker.fetch(req("POST", "/api/owner/membership/revoke", {
    origin: env.SITE_ORIGIN, cookie: tok, body: ownerBody(hash, "harassment"),
  }), env);
  assert.equal(revoked.status, 200, await revoked.clone().text());
  const body = await revoked.json();
  assert.equal(body.revoked, true);
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  assert.equal((await sagePassHolder(env, MEMBER)).ok, false);

  const restored = await worker.fetch(req("POST", "/api/owner/membership/unrevoke", {
    origin: env.SITE_ORIGIN, cookie: tok, body: { memberKeyHash: hash, reason: "appeal accepted" },
  }), env);
  assert.equal(restored.status, 200, await restored.clone().text());
  const body2 = await restored.json();
  assert.equal(body2.revoked, false);
  assert.equal(await isRevokedForMember(env, MEMBER), false);
});

test("reason and timestamp are logged server-side and rows are not overwritten away", async () => {
  const env = envFor();
  seedMember(env, MEMBER);
  const hash = await memberKeyHash(MEMBER);
  await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash, "spam"), async () => ({ data: {} }));
  await ownerUnrevoke(env, { discord_id: OWNER }, { memberKeyHash: hash, reason: "cleared" });
  await ownerRevoke(env, { discord_id: OWNER }, ownerBody(hash, "again"), async () => ({ data: {} }));
  assert.equal(env.DB.revocations.length, 3);
  assert.equal(env.DB.revocations[0].reason, "spam");
  assert.ok(env.DB.revocations[0].at);
  assert.equal(env.DB.revocations[1].action, "unrevoke");
  assert.equal(env.DB.revocations[2].action, "revoke");
  assert.equal(await isRevokedForMember(env, MEMBER), true);
  void appendRevocation;
  void isOwnerKey;
});
