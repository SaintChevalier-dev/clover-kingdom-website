// GET /api/cards/me (local draft 2026-12-28): the signed-in member's own tracked Kingdom cards, Item and Place only.
// The owner, 2026-12-27: DRAGON's room is where someone can also track their Kingdom cards, "only item and places tho".
// Kingdom smart cards have three tabs: People, Places and Items. People cards, and every other card type
// (archetype, character, spell, reality, ...), are never returned.
// Table: migration 0032 (member_kingdom_cards). Read-only: nothing is written.
//
// The rows are always the session's own login key plus directly linked login keys (member_aliases), the same rule as
// ess-me.js. There is no id in the request, so no member can name another member's rows.
// Missing table (0032 not applied yet) answers cards: [].

export const TRACKED_CARD_TYPES = Object.freeze(["item", "place"]);

const missingTable = (err) => /no such table/i.test(String((err && err.message) || err));

async function rows(env, sql, binds) {
  const r = await env.DB.prepare(sql).bind(...binds).all();
  return (r && r.results) || [];
}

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

const text = (v, max) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);

export function normCardType(v) {
  if (typeof v !== "string") return null;
  const t = v.trim().toLowerCase();
  return TRACKED_CARD_TYPES.includes(t) ? t : null;
}

function readinessOf(v) {
  const n = typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v.trim()) : v;
  return Number.isInteger(n) && n >= 0 && n <= 100 ? n : null;
}

// Member-facing card. Returns null for anything that is not an Item or Place card.
export function publicCard(r) {
  const type = normCardType(r && r.card_type);
  if (!type) return null;
  const pc = type === "place" && typeof r.place_category === "string" ? r.place_category.trim().toLowerCase() : null;
  return {
    card_id: text(r.card_id, 120),
    card_type: type,
    name: text(r.name, 160) || "Unnamed card",
    nickname: text(r.nickname, 80),
    subtype: text(r.card_subtype, 60),
    place_category: pc === "real_life" || pc === "ethereal" ? pc : null,
    status: text(r.status, 40),
    readiness: readinessOf(r.readiness),
    note: text(r.note, 400),
    quantity: Number.isInteger(r.quantity) && r.quantity >= 0 ? r.quantity : null,
    edition: text(r.edition, 60),
    acquired_at: text(r.acquired_at, 40),
    track_status: text(r.track_status, 30),
  };
}

export async function readOwnCards(env, memberKey) {
  const keys = await ownKeys(env, memberKey);
  const marks = keys.map(() => "?").join(", ");
  let list = [];
  let tableReady = true;
  try {
    list = await rows(env,
      "SELECT card_id, card_type, name, nickname, card_subtype, place_category, status, readiness, note, quantity, edition, acquired_at, track_status " +
      "FROM member_kingdom_cards WHERE member_key IN (" + marks + ") AND LOWER(TRIM(card_type)) IN ('item', 'place') " +
      "ORDER BY LOWER(TRIM(card_type)), name, card_id",
      keys);
  } catch (err) {
    if (!missingTable(err)) throw err;
    tableReady = false;
  }
  const seen = new Set();
  const cards = [];
  for (const r of list) {
    const c = publicCard(r);
    if (!c) continue; // second filter: People and every other card type are dropped here too
    const k = c.card_type + "\u0000" + (c.card_id || c.name);
    if (seen.has(k)) continue; // the same card tracked under two linked keys shows once
    seen.add(k);
    cards.push(c);
  }
  return {
    signedIn: true,
    scope: "item_and_place",
    tableReady,
    counts: {
      total: cards.length,
      items: cards.filter((c) => c.card_type === "item").length,
      places: cards.filter((c) => c.card_type === "place").length,
    },
    cards,
  };
}
