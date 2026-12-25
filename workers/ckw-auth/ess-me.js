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
  return {
    signedIn: true,
    held_ess: held,
    seat_essence: seat,
    power: seat,
    tier,
    hasRow: !!row,
    ledgerGenerated: row && typeof row.ledger_generated === "string" ? row.ledger_generated : null,
  };
}
