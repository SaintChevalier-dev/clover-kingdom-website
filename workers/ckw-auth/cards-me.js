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

// ---- Member writes (local draft 2026-12-28): add, edit and remove the signed-in member's own Item and Place cards. ----
// The owner, 2026-12-28 2:13 AM CT, typed "do both": member add/edit card controls locally first, then push live.
// POST /api/cards/me, PATCH /api/cards/me/:cardId, DELETE /api/cards/me/:cardId.
// Every write is scoped to the session's own login key plus directly linked login keys (ownKeys), the same rule as the read.
// card_type must be 'item' or 'place'. People, person, archetype, character, spell and every other type are refused (400).
// The ESS ledger is never touched here.

export const CARD_LIMITS = Object.freeze({ name: 160, nickname: 80, subtype: 60, status: 40, edition: 60, acquired_at: 40, track_status: 30, note: 400, card_id: 120 });
const CARD_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const OPTIONAL_TEXT = [["nickname", "nickname"], ["subtype", "card_subtype"], ["status", "status"], ["edition", "edition"],
  ["acquired_at", "acquired_at"], ["track_status", "track_status"], ["note", "note"]];

export function validCardId(v) {
  if (typeof v !== "string") return null;
  let s = v;
  try { s = decodeURIComponent(v); } catch (_) { return null; }
  return CARD_ID_RE.test(s) ? s : null;
}

const fail = (error, field) => ({ ok: false, status: 400, error, ...(field ? { field } : {}) });

function intOf(v) {
  if (typeof v === "number") return Number.isInteger(v) ? v : NaN;
  if (typeof v === "string" && /^-?\d+$/.test(v.trim())) return Number(v.trim());
  return NaN;
}
const blank = (v) => v === undefined || v === null || (typeof v === "string" && !v.trim());

// Validates a create (partial = false) or an edit (partial = true). Returns { ok, values } with DB column names,
// or { ok: false, status, error, field }.
export function validateCardWrite(body, { partial = false, current = null } = {}) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return fail("bad_json");
  const values = {};
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k);

  let type = current ? normCardType(current.card_type) : null;
  if (has("card_type") || !partial) {
    if (typeof body.card_type !== "string") return fail("bad_card_type", "card_type");
    type = normCardType(body.card_type);
    if (!type) return fail("card_type_not_tracked", "card_type"); // only item and place
    values.card_type = type;
  }
  if (!type) return fail("card_type_not_tracked", "card_type");

  if (has("name") || !partial) {
    if (typeof body.name !== "string" || !body.name.trim()) return fail("name_required", "name");
    const nm = body.name.trim();
    if (nm.length > CARD_LIMITS.name) return fail("name_too_long", "name");
    values.name = nm;
  }

  if (has("place_category")) {
    if (type === "item") {
      if (!blank(body.place_category)) return fail("place_category_only_for_place", "place_category");
      values.place_category = null;
    } else {
      const pc = typeof body.place_category === "string" ? body.place_category.trim().toLowerCase() : "";
      if (pc !== "real_life" && pc !== "ethereal") return fail("bad_place_category", "place_category");
      values.place_category = pc;
    }
  } else if (type === "place") {
    const kept = current && normCardType(current.card_type) === "place" && typeof current.place_category === "string" ? current.place_category : null;
    if (!partial || !kept) return fail("place_category_required", "place_category");
  } else if (type === "item" && (has("card_type") || !partial)) {
    values.place_category = null;
  }

  if (has("readiness")) {
    if (blank(body.readiness)) values.readiness = null;
    else {
      const n = intOf(body.readiness);
      if (!Number.isInteger(n) || n < 0 || n > 100) return fail("bad_readiness", "readiness");
      values.readiness = n;
    }
  }
  if (has("quantity")) {
    if (blank(body.quantity)) values.quantity = null;
    else {
      const n = intOf(body.quantity);
      if (!Number.isInteger(n) || n < 1 || n > 1000000) return fail("bad_quantity", "quantity");
      values.quantity = n;
    }
  }
  for (const [key, col] of OPTIONAL_TEXT) {
    if (!has(key)) continue;
    if (blank(body[key])) { values[col] = key === "track_status" ? "tracked" : null; continue; }
    if (typeof body[key] !== "string") return fail("bad_" + key, key);
    const t = body[key].trim();
    if (t.length > CARD_LIMITS[key]) return fail(key + "_too_long", key);
    values[col] = t;
  }
  if (has("card_id") && !partial) {
    const id = validCardId(body.card_id);
    if (!id || id !== String(body.card_id).trim()) return fail("bad_card_id", "card_id");
    values.card_id = id;
  }
  if (partial && !Object.keys(values).length) return fail("nothing_to_change");
  return { ok: true, values };
}

async function findOwnRow(env, keys, cardId) {
  const marks = keys.map(() => "?").join(", ");
  return env.DB.prepare(
    "SELECT id, member_key, card_id, card_type, name, nickname, card_subtype, place_category, status, readiness, note, quantity, edition, acquired_at, track_status " +
    "FROM member_kingdom_cards WHERE card_id = ? AND member_key IN (" + marks + ") AND LOWER(TRIM(card_type)) IN ('item', 'place') LIMIT 1"
  ).bind(cardId, ...keys).first();
}

const tableMissing = (err) => ({ ok: false, status: 503, error: missingTable(err) ? "cards_table_not_ready" : "cards_unavailable" });

export async function addOwnCard(env, memberKey, body, { newId = () => crypto.randomUUID(), nowIso = () => new Date().toISOString() } = {}) {
  const v = validateCardWrite(body, { partial: false });
  if (!v.ok) return v;
  const f = v.values;
  const cardId = f.card_id || ("card-" + newId());
  try {
    const keys = await ownKeys(env, memberKey);
    if (await findOwnRow(env, keys, cardId)) return { ok: false, status: 409, error: "card_already_tracked" };
    await env.DB.prepare(
      "INSERT INTO member_kingdom_cards (id, member_key, card_id, card_type, name, nickname, card_subtype, place_category, status, readiness, note, quantity, edition, acquired_at, track_status, created_at) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    ).bind("mkc-" + newId(), memberKey, cardId, f.card_type, f.name, f.nickname ?? null, f.card_subtype ?? null,
      f.card_type === "place" ? f.place_category : null, f.status ?? null, f.readiness ?? null, f.note ?? null, f.quantity ?? null,
      f.edition ?? null, f.acquired_at ?? null, f.track_status ?? "tracked", nowIso()).run();
    const row = await findOwnRow(env, [memberKey], cardId);
    return { ok: true, status: 201, card: publicCard(row) };
  } catch (err) {
    if (/UNIQUE constraint/i.test(String((err && err.message) || err))) return { ok: false, status: 409, error: "card_already_tracked" };
    return tableMissing(err);
  }
}

export async function editOwnCard(env, memberKey, cardId, body) {
  try {
    const keys = await ownKeys(env, memberKey);
    const row = await findOwnRow(env, keys, cardId);
    if (!row) return { ok: false, status: 404, error: "card_not_found" }; // another member's card looks the same as none
    const v = validateCardWrite(body, { partial: true, current: row });
    if (!v.ok) return v;
    const cols = Object.keys(v.values);
    const sets = cols.map((c) => c + " = ?").join(", ");
    const marks = keys.map(() => "?").join(", ");
    await env.DB.prepare("UPDATE member_kingdom_cards SET " + sets + " WHERE id = ? AND member_key IN (" + marks + ")")
      .bind(...cols.map((c) => v.values[c]), row.id, ...keys).run();
    const after = await findOwnRow(env, keys, cardId);
    return { ok: true, status: 200, card: publicCard(after) };
  } catch (err) {
    return tableMissing(err);
  }
}

export async function removeOwnCard(env, memberKey, cardId) {
  try {
    const keys = await ownKeys(env, memberKey);
    const row = await findOwnRow(env, keys, cardId);
    if (!row) return { ok: false, status: 404, error: "card_not_found" };
    const marks = keys.map(() => "?").join(", ");
    await env.DB.prepare("DELETE FROM member_kingdom_cards WHERE card_id = ? AND member_key IN (" + marks + ") AND LOWER(TRIM(card_type)) IN ('item', 'place')")
      .bind(cardId, ...keys).run();
    return { ok: true, status: 200, removed: cardId };
  } catch (err) {
    return tableMissing(err);
  }
}
