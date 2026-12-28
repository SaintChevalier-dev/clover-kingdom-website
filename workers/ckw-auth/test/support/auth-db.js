// Shared in-memory fake of the D1 subset the auth worker uses. Mocks only: never talks to Stripe or D1.
export class AuthDB {
  constructor() {
    this.members = new Map();
    this.sessions = new Map();
    this.billing = new Map();
    this.events = new Map();
    this.revocations = [];
    this.aliases = [];
    this.audit = [];
    this.nextRev = 1;
    this.quests = [];
    this.feedItems = [];
    this.failBillingLookup = false;
    this.revocationMode = null; // null | 'no_target_id' (0008 not applied) | 'no_table' | 'error'
    this.aliasMode = null; // null | 'error' | 'no_table'
    this.emailTokens = new Map();
    this.dupSubs = new Map();
    this.dupMode = null; // null | 'no_table'
    this.auditCountMode = null; // null | 'error' (BR13 count query cannot be read)
    this.failMembersLookup = false;
    this.failSessionLookup = false; // F3: the sessions join cannot be read
    this.billingReadMode = null; // null | 'error' | 'no_table' (F3: member_billing cannot be read) // makes "FROM members WHERE discord_id" throw (transient D1 error)
    this.ops = []; // ordered log of writes, for "happens before" assertions
    this.seatColumnsMode = null; // null | 'missing' (migration 0010 not applied) | 'error' (seat key read fails)
    this.essenceTickets = new Map(); // essence_tickets: id -> used_at (single-use Sage tickets)
    this.essence = new Map(); // member_essence: discord_id -> { progress_json, created_at, updated_at } (D1 table, never a file)
  }
  prepare(sql) {
    const self = this;
    const binds = [];
    const stmt = {
      bind(...args) { binds.push(...args); return stmt; },
      async first() {
        if (/FROM stripe_events WHERE event_id/.test(sql)) return self.events.get(binds[0]) || null;
        if (/FROM member_essence WHERE discord_id/.test(sql)) return self.essence.get(binds[0]) || null;
        if (/FROM round_table_scrolls WHERE member_id = \? AND updated_at >= \?/.test(sql)) return self.producedScroll === binds[0] ? { p: 1 } : null;
        if (/FROM member_quests WHERE discord_id = \? AND status = 'done'/.test(sql)) return self.producedQuest === binds[0] ? { p: 1 } : null;
        if (/FROM members WHERE discord_id/.test(sql) && /seat_key_|paid_at/.test(sql)) {
          if (self.seatColumnsMode === "missing") throw new Error("D1_ERROR: no such column: seat_key_revoked_at");
          if (self.seatColumnsMode === "error") throw new Error("D1_ERROR: network connection lost");
        }
        if (/FROM members WHERE discord_id/.test(sql)) {
          if (self.failMembersLookup) throw new Error("D1_ERROR: network connection lost");
          return self.members.get(binds[0]) || null;
        }
        if (/JOIN members m/.test(sql) && /s.id_hash/.test(sql)) {
          if (self.failSessionLookup) throw new Error("D1_ERROR: network connection lost");
          const s = self.sessions.get(binds[0]);
          const exp = binds[1];
          if (!s || s.revoked_at || (exp && s.expires_at <= exp)) return null;
          const m = self.members.get(s.discord_id);
          if (!m || m.blocked) return null;
          if (s.session_epoch !== m.session_epoch) return null;
          return { discord_id: m.discord_id, display_name: m.display_name, is_si: m.is_si || 0, owner_discord_id: m.owner_discord_id || null };
        }
        if (/FROM sessions WHERE discord_id/.test(sql) && /revoked_at IS NULL AND expires_at/.test(sql)) {
          const [id, exp, epoch] = binds;
          for (const s of self.sessions.values()) {
            if (s.discord_id === id && !s.revoked_at && s.expires_at > exp && s.session_epoch === epoch) return s;
          }
          return null;
        }
        if (/FROM member_billing WHERE member_key/.test(sql)) {
          if (self.billingReadMode === "error") throw new Error("D1_ERROR: network connection lost");
          if (self.billingReadMode === "no_table") throw new Error("D1_ERROR: no such table: member_billing");
          return self.billing.get(binds[0]) || null;
        }
        if (/FROM member_billing WHERE stripe_customer_id/.test(sql)) {
          if (self.failBillingLookup) throw new Error("d1_down");
          for (const row of self.billing.values()) if (row.stripe_customer_id === binds[0]) return row;
          return null;
        }
        if (/FROM member_revocations WHERE member_key_hash = \? ORDER BY id DESC LIMIT 1/.test(sql)) {
          return self.revocations.filter((r) => r.member_key_hash === binds[0]).at(-1) || null;
        }
        if (/SELECT COUNT\(\*\) AS n FROM audit_log WHERE actor_discord_id = \? AND action = 'billing_checkout' AND at >= \?/.test(sql)) {
          if (self.auditCountMode === "error") throw new Error("D1_ERROR: network connection lost");
          const [actor, since] = binds;
          return { n: self.audit.filter((a) => a.actor === actor && a.action === "billing_checkout" && a.at >= since).length };
        }
        if (/FROM email_tokens WHERE token_hash = \?/.test(sql)) {
          const r = self.emailTokens.get(binds[0]);
          if (!r || r.used_at || !(r.expires_at > binds[1])) return null;
          return { ...r };
        }
        if (/FROM member_aliases WHERE alias_key = \?/.test(sql)) {
          if (self.aliasMode === "error") throw new Error("D1_ERROR: network connection lost");
          if (self.aliasMode === "no_table") throw new Error("D1_ERROR: no such table: member_aliases");
          return self.aliases.find((r) => r.alias_key === binds[0]) || null;
        }
        return null;
      },
      async all() {
        if (/FROM member_quests q JOIN members m/.test(sql)) {
          const rows = self.quests.filter((q) => !q.archived).map((q) => {
            const m = self.members.get(q.discord_id) || {};
            return { ...q, blocked: m.blocked || 0, display_name: m.display_name };
          }).filter((q) => /m\.blocked = 0/.test(sql) ? !q.blocked : true);
          rows.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
          return { results: rows };
        }
        if (/FROM stripe_duplicate_subs WHERE stripe_cancel_pending = 1/.test(sql)) {
          if (self.dupMode === "no_table") throw new Error("D1_ERROR: no such table: stripe_duplicate_subs");
          return { results: [...self.dupSubs.values()].filter((r) => r.stripe_cancel_pending === 1).map((r) => ({ ...r })) };
        }
        if (/FROM feed_items/.test(sql)) return { results: self.feedItems };
        if (/FROM members LIMIT 5000/.test(sql)) return { results: [...self.members.values()] };
        if (/SELECT [a-z_, ]+ FROM member_aliases WHERE member_key = \? OR alias_key = \?/.test(sql)) {
          if (self.aliasMode === "error") throw new Error("D1_ERROR: network connection lost");
          if (self.aliasMode === "no_table") throw new Error("D1_ERROR: no such table: member_aliases");
          const [mk, ak] = binds;
          return { results: self.aliases.filter((r) => r.member_key === mk || r.alias_key === ak) };
        }
        if (/FROM member_revocations WHERE member_key = \? OR member_key_hash = \? OR email_hash = \?/.test(sql)) {
          const m = self.revocationMode;
          if (m === "no_target_id" && /, target_id FROM/.test(sql)) throw new Error("D1_ERROR: no such column: target_id");
          if (m === "no_table") throw new Error("D1_ERROR: no such table: member_revocations");
          if (m === "error") throw new Error("D1_ERROR: network connection lost");
          const [a, b, c] = binds;
          return { results: self.revocations.filter((r) => r.member_key === a || r.member_key_hash === b || (r.email_hash && r.email_hash === c)).map((r) => ({ ...r })) };
        }
        if (/FROM member_revocations WHERE action = 'revoke' AND stripe_cancel_pending = 1/.test(sql)) {
          return { results: self.revocations.filter((r) => r.action === "revoke" && r.stripe_cancel_pending === 1).map((r) => ({ ...r })) };
        }
        return { results: [] };
      },
      async run() {
        if (/INSERT OR IGNORE INTO stripe_events/.test(sql)) {
          const [id, type, at] = binds;
          if (self.events.has(id)) return { meta: { changes: 0 } };
          self.events.set(id, { event_id: id, type, processed_at: at });
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO member_revocations/.test(sql)) {
          const [member_key, member_key_hash, email_hash, action, reason, at, by_member_key, target_id, stripe_subscription_id, stripe_cancel_pending, stripe_cancel_error] = binds;
          const id = self.nextRev++;
          self.revocations.push({ id, member_key, member_key_hash, email_hash, action, reason, at, by_member_key, target_id, stripe_subscription_id, stripe_cancel_pending, stripe_cancel_error });
          return { meta: { changes: 1, last_row_id: id } };
        }
        if (/UPDATE member_revocations SET stripe_cancel_pending/.test(sql)) {
          const [pending, err, id] = binds;
          const r = self.revocations.find((x) => x.id === id);
          if (r) { r.stripe_cancel_pending = pending; r.stripe_cancel_error = err; }
          return { meta: { changes: r ? 1 : 0 } };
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
        if (/UPDATE members SET session_epoch = session_epoch \+ 1/.test(sql)) {
          const [t, id] = binds;
          const m = self.members.get(id);
          if (m) { m.session_epoch = (m.session_epoch || 0) + 1; m.updated_at = t; }
          return { meta: { changes: m ? 1 : 0 } };
        }
        if (/UPDATE sessions SET revoked_at = \? WHERE discord_id = \? AND revoked_at IS NULL/.test(sql)) {
          const [t, id] = binds;
          let n = 0;
          for (const s of self.sessions.values()) if (s.discord_id === id && !s.revoked_at) { s.revoked_at = t; n++; }
          return { meta: { changes: n } };
        }
        if (/UPDATE sessions SET revoked_at = \? WHERE id_hash/.test(sql)) {
          const [t, hash] = binds;
          const s = self.sessions.get(hash);
          if (s && !s.revoked_at) s.revoked_at = t;
          return { meta: { changes: s ? 1 : 0 } };
        }
        if (/UPDATE email_tokens SET used_at = \? WHERE token_hash = \? AND used_at IS NULL AND expires_at > \?/.test(sql)) {
          const [u, h, exp] = binds;
          const r = self.emailTokens.get(h);
          if (r && !r.used_at && r.expires_at > exp) { r.used_at = u; self.ops.push("email_token_claim"); return { meta: { changes: 1 } }; }
          return { meta: { changes: 0 } };
        }
        if (/UPDATE email_tokens SET used_at = NULL WHERE token_hash = \? AND used_at = \?/.test(sql)) {
          const [h, u] = binds;
          const r = self.emailTokens.get(h);
          if (r && r.used_at === u) { r.used_at = null; self.ops.push("email_token_release"); return { meta: { changes: 1 } }; }
          return { meta: { changes: 0 } };
        }
        if (/INSERT INTO members /.test(sql)) {
          const [id, name, t] = binds;
          const prev = self.members.get(id);
          self.members.set(id, prev ? { ...prev, display_name: name } : { discord_id: id, display_name: name, blocked: 0, session_epoch: 0 });
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO sessions /.test(sql)) {
          const [h, id, epoch, t, exp] = binds;
          self.sessions.set(h, { id_hash: h, discord_id: id, session_epoch: epoch, created_at: t, expires_at: exp, revoked_at: null });
          self.ops.push("session_insert:" + id);
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO member_profile/.test(sql)) return { meta: { changes: 1 } };
        if (/INSERT INTO stripe_duplicate_subs/.test(sql)) {
          if (self.dupMode === "no_table") throw new Error("D1_ERROR: no such table: stripe_duplicate_subs");
          const [id, member_key, kept, customer, at, pending, err, canceled_at] = binds;
          self.dupSubs.set(id, { stripe_subscription_id: id, member_key, kept_subscription_id: kept, stripe_customer_id: customer, at, stripe_cancel_pending: pending, stripe_cancel_error: err, canceled_at });
          return { meta: { changes: 1 } };
        }
        if (/UPDATE stripe_duplicate_subs SET stripe_cancel_pending/.test(sql)) {
          const [pending, err, canceled_at, id] = binds;
          const r = self.dupSubs.get(id);
          if (r) { r.stripe_cancel_pending = pending; r.stripe_cancel_error = err; r.canceled_at = canceled_at; }
          return { meta: { changes: r ? 1 : 0 } };
        }
        if (/INSERT OR IGNORE INTO essence_tickets/.test(sql)) {
          if (self.ticketsMode === "no_table") throw new Error("D1_ERROR: no such table: essence_tickets");
          const [id, at] = binds; if (self.essenceTickets.has(id)) return { meta: { changes: 0 } };
          self.essenceTickets.set(id, at); return { meta: { changes: 1 } };
        }
        if (/DELETE FROM essence_tickets WHERE used_at/.test(sql)) { let n = 0; for (const [k, v] of self.essenceTickets) if (v < binds[0]) { self.essenceTickets.delete(k); n++; } return { meta: { changes: n } }; }
        if (/INSERT INTO member_essence/.test(sql)) {
          const [id, json, created, updated] = binds;
          if (self.essenceRace) { const f = self.essenceRace; self.essenceRace = null; f(); } /* a concurrent request lands just before this write */
          const prev = self.essence.get(id);
          if (/ON CONFLICT\(discord_id\) DO NOTHING/.test(sql)) { if (prev) return { meta: { changes: 0 } }; }
          self.essence.set(id, { discord_id: id, progress_json: json, created_at: prev ? prev.created_at : created, updated_at: updated });
          return { meta: { changes: 1 } };
        }
        /* compare-and-swap write: only when the stored text is exactly what the caller read */
        if (/^UPDATE member_essence SET progress_json = \?, updated_at = \? WHERE discord_id = \? AND progress_json = \?/.test(sql)) {
          const [json, updated, id, was] = binds;
          if (self.essenceRace) { const f = self.essenceRace; self.essenceRace = null; f(); }
          const prev = self.essence.get(id);
          if (!prev || prev.progress_json !== was) return { meta: { changes: 0 } };
          prev.progress_json = json; prev.updated_at = updated;
          return { meta: { changes: 1 } };
        }
        // Webverse Phase 1 seat key writes (migration 0010 columns on the members login row).
        if (/^UPDATE members SET seat_key_hash = \?, seat_key_source = \?/.test(sql)) {
          const [hash, source, issuedAt, , id, oldHash] = binds;
          const m = self.members.get(id);
          if (!m || m.seat_key_hash !== oldHash || m.seat_key_revoked_at || Number(m.blocked) === 1 || Number(m.paid) !== 1) return { meta: { changes: 0 } };
          Object.assign(m, { seat_key_hash: hash, seat_key_source: source, seat_key_issued_at: issuedAt });
          self.ops.push("seat_key_rotate");
          return { meta: { changes: 1 } };
        }
        if (/^UPDATE members SET seat_key_revoked_at = \?/.test(sql)) {
          const [at, reason, by, , id] = binds;
          const m = self.members.get(id);
          if (!m || m.seat_key_revoked_at) return { meta: { changes: 0 } };
          Object.assign(m, { seat_key_revoked_at: at, seat_key_revoked_reason: reason, seat_key_revoked_by: by });
          self.ops.push("seat_key_revoke");
          return { meta: { changes: 1 } };
        }
        if (/^UPDATE members SET paid = \?, paid_at = \?, seat_key_hash = \?/.test(sql)) {
          const [paid, paidAt, hash, source, issuedAt, , id] = binds;
          const m = self.members.get(id);
          if (!m || m.seat_key_hash || m.seat_key_revoked_at) return { meta: { changes: 0 } };
          Object.assign(m, { paid, paid_at: paidAt, seat_key_hash: hash, seat_key_source: source, seat_key_issued_at: issuedAt });
          return { meta: { changes: 1 } };
        }
        if (/^UPDATE members SET paid = \?, (paid_at = \?, )?updated_at = \? WHERE discord_id = \?/.test(sql)) {
          const withPaidAt = /paid_at = \?/.test(sql);
          const paid = binds[0], id = binds[withPaidAt ? 3 : 2];
          const m = self.members.get(id);
          if (!m) return { meta: { changes: 0 } };
          if (/seat_key_revoked_at IS NULL/.test(sql) && m.seat_key_revoked_at) return { meta: { changes: 0 } };
          m.paid = paid; if (withPaidAt) m.paid_at = binds[1];
          return { meta: { changes: 1 } };
        }
        if (/INSERT INTO audit_log/.test(sql)) {
          self.audit.push({ at: binds[0], actor: binds[1], action: binds[2], detail: binds[3] });
          return { meta: { changes: 1 } };
        }
        return { meta: { changes: 0 } };
      },
    };
    return stmt;
  }
}

export function envFor(overrides = {}) {
  return {
    SITE_ORIGIN: "https://cloverkingdom.net",
    AUTH_ORIGIN: "https://auth.cloverkingdom.net",
    SAGE_PASS_KEY: "test-pass-key",
    PAID_LOGIN_GATE: "off",
    STRIPE_SECRET_KEY_TEST: "sk_test_dummy",
    STRIPE_WEBHOOK_SECRET: "whsec_test_secret",
    STRIPE_PRICE_ID_TEST: "price_test_33",
    AUTH_LIMITER: { async limit() { return { success: true }; } },
    DB: new AuthDB(),
    ...overrides,
  };
}

export async function signWebhook(secret, payload, t) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(t + "." + payload));
  return "t=" + t + ",v1=" + [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
