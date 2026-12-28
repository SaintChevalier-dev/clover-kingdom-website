// GET /api/ess/me (draft 2026-12-22): the signed-in member's own Essence Tracks numbers. Read-only.
// Source: GCKI delta/ESSENCE_TRACKS_PLUMBING_BUILD_ORDER_2026-12-19.md step 3. Table: migration 0025 (ess_accounts).
//
// Returns two separate ledger numbers and never adds them together:
//   held_ess             held ESS (operator-minted house unit, not UBI)
//   seat_essence + tier  seat Essence / power level and its draft tier
// The top-bar chat-turn count is not read or returned here.
//
// The row is always the session's own login row. There is no id in the request, so no member can name another row.
// No row (or migration 0025 not applied yet) answers the defaults 0 / 0 / Seed. Nothing is written.
//
// Itemized ESS history (local draft 2026-12-28, "Add itemized ESS history locally first"):
//   entries  the signed-in member's own ESS rows from ess_events (migration 0027), oldest first, member-facing fields only.
// ess_events keys a row to a person by mk (MK# only) and has no login key. The member's MK# is found only from records
// the operator wrote: ess_accounts.mk on the member's own row or a linked login key's row, and ess_mk_map (0026).
// Rows with no mk (the Stripe pending-sale hooks write none) belong to nobody here and are never returned.
// If the member has no recorded MK#, or the records point at two different MK#s, entries is [] (fail closed).
// Missing ess_events / ess_mk_map tables answer entries: [] too. CKE activity rows are not ESS and are left out.

// Draft tiers from the DRAGON definition (tier names are draft).
export const ESS_TIERS = Object.freeze([
  { name: "Seed", min: 0 },
  { name: "Sprout", min: 10 },
  { name: "Leaf", min: 100 },
  { name: "Clover", min: 500 },
  { name: "Four-Leaf", min: 1500 },
]);

export function tierFor(seatEssence) {
  let name = ESS_TIERS[0].name;
  for (const t of ESS_TIERS) if (seatEssence >= t.min) name = t.name;
  return name;
}

const whole = (v, fallback) => (Number.isInteger(v) ? v : fallback);

function tableMissing(err) {
  return /no such table:\s*ess_accounts/i.test(String((err && err.message) || err));
}
const missingTable = (err) => /no such table/i.test(String((err && err.message) || err));

// MK0007, MK-0007 and MK#0007 all mean the same MK#. Anything else is not an MK#.
export function normMk(v) {
  if (typeof v !== "string") return null;
  const m = /^MK[-#]?(\d{1,6})$/i.exec(v.trim());
  return m ? "MK" + m[1] : null;
}

const KIND_LABELS = Object.freeze({
  sale_observed: "Sale recorded, waiting for the seal",
  refund_observed: "Refund recorded",
  seal_recorded: "Sealed ESS recorded from the Kingdom ledger",
  declined: "Declined",
  token_burn: "Token burn",
});
const DOOR_LABELS = Object.freeze({
  "sme-pack": "SME Pack", book: "Book", spark: "Spark", guided: "Guided", "done-for-you": "Done-for-you",
  roster: "Roster", membership: "Membership",
});
function doorLabel(door) {
  if (typeof door !== "string" || !door) return "";
  if (DOOR_LABELS[door]) return DOOR_LABELS[door];
  if (/^grok-bot-[a-z0-9-]{1,40}$/.test(door)) return "Grok Bot template";
  return "";
}

// A note is shown only when it is short plain text with no ids, emails, links, paths or Stripe references.
export function safeNote(note) {
  if (typeof note !== "string") return null;
  const t = note.trim();
  if (!t || t.length > 160) return null;
  if (/@|https?:|www\.|[\\/]|_|\b(cs|evt|pi|cus|sub|ch|in|price|prod)_[A-Za-z0-9]/i.test(t)) return null;
  if (/\b[A-Za-z0-9]{20,}\b/.test(t)) return null;
  if (/\b(secret|token|password|key)\b/i.test(t)) return null;
  return t;
}

async function rows(env, sql, binds) {
  const r = await env.DB.prepare(sql).bind(...binds).all();
  return (r && r.results) || [];
}

// The member's own login key plus directly linked keys (member_aliases). Missing table: just the own key.
async function ownKeys(env, memberKey) {
  const keys = new Set([memberKey]);
  try {
    for (const x of await rows(env, "SELECT member_key, alias_key FROM member_aliases WHERE member_key = ? OR alias_key = ?", [memberKey, memberKey])) {
      if (x.member_key) keys.add(x.member_key);
      if (x.alias_key) keys.add(x.alias_key);
    }
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
  return [...keys];
}

// Looks up the one recorded MK# for a login key (plus its directly linked keys). Returns:
//   { mk: "MK0007", conflict: false }  exactly one recorded MK#
//   { mk: null, conflict: false }      no recorded MK#
//   { mk: null, conflict: true }       records point at two or more different MK#s
// Missing ess_accounts / ess_mk_map tables count as no record there.
export async function lookupOwnMk(env, memberKey) {
  if (typeof memberKey !== "string" || !memberKey) return { mk: null, conflict: false };
  const keys = await ownKeys(env, memberKey);
  const marks = keys.map(() => "?").join(", ");
  const found = new Set();
  try {
    for (const x of await rows(env, "SELECT mk FROM ess_accounts WHERE member_key IN (" + marks + ") AND mk IS NOT NULL", keys)) {
      const mk = normMk(x.mk); if (mk) found.add(mk);
    }
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
  try {
    for (const x of await rows(env, "SELECT mk FROM ess_mk_map WHERE member_key IN (" + marks + ")", keys)) {
      const mk = normMk(x.mk); if (mk) found.add(mk);
    }
  } catch (err) {
    if (!missingTable(err)) throw err;
  }
  if (found.size === 1) return { mk: [...found][0], conflict: false };
  return { mk: null, conflict: found.size > 1 };
}

// Returns the MK# or null (null also when the records conflict).
async function ownMk(env, memberKey) {
  return (await lookupOwnMk(env, memberKey)).mk;
}

// The member's own ESS event rows, member-facing fields only. Never selects Stripe ids, amounts in money, or mk.
async function ownEntries(env, memberKey) {
  try {
    const mk = await ownMk(env, memberKey);
    if (!mk) return [];
    const list = await rows(env,
      "SELECT recorded_at, event_kind, status, door, ess_delta, note FROM ess_events " +
      "WHERE unit = 'ESS' AND mk IS NOT NULL AND REPLACE(REPLACE(UPPER(TRIM(mk)), '#', ''), '-', '') = ? ORDER BY recorded_at, id",
      [mk]);
    return list.map((e) => {
      const base = KIND_LABELS[e.event_kind] || "ESS event";
      const door = doorLabel(e.door);
      return {
        source: door ? base + ": " + door : base,
        ess_delta: Number.isInteger(e.ess_delta) ? e.ess_delta : 0,
        recorded_at: typeof e.recorded_at === "string" ? e.recorded_at.slice(0, 40) : null,
        status: typeof e.status === "string" ? e.status.slice(0, 30) : null,
        note: safeNote(e.note),
      };
    });
  } catch (err) {
    if (missingTable(err)) return [];
    throw err;
  }
}

// Reads only. Returns the payload for this member's own row, or the defaults.
export async function readOwnEss(env, memberKey) {
  let row = null;
  try {
    row = await env.DB.prepare(
      "SELECT held_ess, seat_essence, tier, ledger_generated FROM ess_accounts WHERE member_key = ?"
    ).bind(memberKey).first();
  } catch (err) {
    if (!tableMissing(err)) throw err;
  }
  const held = row ? whole(row.held_ess, 0) : 0;
  const seat = row ? whole(row.seat_essence, 0) : 0;
  const tier = row && typeof row.tier === "string" && row.tier ? row.tier : tierFor(seat);
  const entries = await ownEntries(env, memberKey);
  return {
    signedIn: true,
    held_ess: held,
    seat_essence: seat,
    power: seat,
    tier,
    hasRow: !!row,
    ledgerGenerated: row && typeof row.ledger_generated === "string" ? row.ledger_generated : null,
    entries,
  };
}
