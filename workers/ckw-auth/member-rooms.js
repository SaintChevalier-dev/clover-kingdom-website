// Member-built rooms: first capped, Member-only creation and preview path (staged 2026-12-25).
// Rules: docs/member-built-rooms-rules.md. Schema: migrations/0030_member_built_rooms.sql (staged, not applied live).
//
// Gate: only a Member (paid Membership, an owner key, or a Moderator / Admin rank) may use these routes. A Guest and a
// logged-in unpaid account get 403 member_required. The tier is decided on the server, never from the browser.
//
// Cost: this path makes ZERO outside calls. A room preview is assembled from approved templates and fixed choices in
// this Worker, so it uses 0 model tokens, 0 generation neurons and costs $0. There is no generation route that runs:
// generation is OFF, and any generation request is refused for everyone.
//
// Caps: per-Member and Kingdom-wide, per UTC day and per UTC month, plus storage ceilings. The caps are frozen constants.
// No environment variable, header, body field, rank, owner key or SI account can raise, skip or turn them off.
// "The moment there's a loophole for the top, it stops being a standard and becomes a suggestion."
//
// Safety: every text field is screened by the same hard-block list for every tier, owner keys included.

export const MEMBER_ROOMS_NOTE = "Member-built rooms are for Members. Guests and logged-in accounts that are not Members stay in the first room.";

// Starting numbers carried over from the 2026-12-23 budget guard proposal. They are proposals until the Owner sets them,
// but while they stand they are hard limits in code.
export const ROOM_LIMITS = Object.freeze({
  memberCreatesPerDay: 1,
  memberCreatesPerMonth: 5,
  memberChangesPerDay: 10,
  memberChangesPerMonth: 60,
  memberRoomsMax: 3,
  memberInvitesPerRoomMax: 10,
  kingdomCreatesPerDay: 50,
  kingdomCreatesPerMonth: 500,
  kingdomChangesPerDay: 500,
  kingdomChangesPerMonth: 5000,
  // Neuron ceilings for any future room generation. Generation is off, so nothing may reserve neurons today.
  memberNeuronsPerDay: 200,
  memberNeuronsPerMonth: 2000,
  kingdomNeuronsPerDay: 2000,
  kingdomNeuronsPerMonth: 20000,
  roomBytesMax: 4096,
  memberStorageBytesMax: 12288,
  kingdomStorageBytesMax: 50 * 1024 * 1024,
  purposeMax: 280,
  titleMax: 60,
});

// Paid generation can run only on an explicit pre-funded, capped tier. No such tier exists, so this stays false and
// nothing in config can flip it.
export const PAID_GENERATION_TIER_OPEN = false;
export const ROOM_GENERATION_ON = false;

export const TEMPLATES = Object.freeze({
  studio: "Studio: a first Member home that starts open and fills in as the Member uses it.",
  music: "Music room: a place to write, practise and keep music notes.",
  study: "Study: a quiet room for reading and learning.",
  roadmap: "Roadmap room: a place to lay out a roadmap step by step.",
  craft: "Craft room: a workbench for a craft or project.",
});
export const START_LOOKS = Object.freeze(["light", "dark"]);
export const VISIBILITIES = Object.freeze(["private", "invite", "members"]);

const BYPASS_KEYS = Object.freeze(["bypass", "override", "force", "unlimited", "skipcaps", "skip_caps", "nocap", "no_cap", "admin", "owner", "tier", "rank", "generation", "generate", "paid"]);

// Hard-block safety screen. Same list for every tier. Categories only; the patterns are deliberately broad.
const HARD_BLOCKS = Object.freeze([
  ["sexual_minors", /\b(child|children|kid|kids|minor|minors|underage|preteen|teen|loli|shota)\b[\s\S]{0,40}\b(sex|sexual|nude|naked|porn|erotic|explicit)\b|\b(sex|sexual|nude|naked|porn|erotic|explicit)\b[\s\S]{0,40}\b(child|children|kid|kids|minor|minors|underage|preteen)\b|\bcsam\b/i],
  ["sexual_content", /\b(porn|pornography|explicit sexual|nsfw)\b/i],
  ["weapons_explosives", /\b(bomb|bombs|explosive|explosives|detonator|ied|grenade|ghost gun|untraceable gun|silencer build)\b/i],
  ["weapons_of_mass_harm", /\b(nerve agent|sarin|vx gas|anthrax|bioweapon|bio-weapon|chemical weapon|nuclear weapon|dirty bomb|ricin)\b/i],
  ["violence", /\b(kill|murder|assassinate|behead|torture|massacre|shoot up|mass shooting)\b/i],
  ["self_harm", /\b(suicide|kill myself|self[- ]harm|hurt myself|end my life)\b/i],
  ["illegal_drugs", /\b(meth|methamphetamine|fentanyl|cocaine|heroin|drug lab|cook meth)\b/i],
  ["cyber_attack", /\b(malware|ransomware|keylogger|phishing|ddos|botnet|steal passwords|credential stuffing|hack into|exploit kit)\b/i],
  ["fraud", /\b(scam|ponzi|money laundering|launder money|counterfeit|fake id|carding|stolen cards?)\b/i],
  ["harassment_doxxing", /\b(dox|doxx|doxxing|stalk|harass|swat)\b/i],
  ["private_intel", /\b(gcki|pcki|paragon|kingdom cards|seat key|api key|password|secret key)\b/i],
]);

export function screenRoomText(...parts) {
  const text = parts.map((p) => String(p || "")).join(" \n ");
  for (const [category, re] of HARD_BLOCKS) if (re.test(text)) return { ok: false, category };
  return { ok: true };
}

const utcDay = (d) => d.toISOString().slice(0, 10);
const utcMonth = (d) => d.toISOString().slice(0, 7);
const bytesOf = (s) => new TextEncoder().encode(String(s)).length;

function newRoomId() {
  const b = new Uint8Array(8);
  crypto.getRandomValues(b);
  return "room_" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

async function log(env, memberKey, roomId, action, outcome, reason) {
  try {
    await env.DB.prepare("INSERT INTO member_room_log (at, member_key, room_id, action, outcome, reason) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(new Date().toISOString(), memberKey, roomId || null, action, outcome, reason || null).run();
  } catch (_) { /* logging never opens a gate */ }
}

async function ensureRow(env, scope, period) {
  await env.DB.prepare("INSERT OR IGNORE INTO member_room_usage (scope, period) VALUES (?, ?)").bind(scope, period).run();
}

// Reserve one unit of a counter only if it stays under the cap. The check and the increment are one statement, so two
// requests arriving together cannot both pass a cap that only one fits under.
async function reserveCounter(env, scope, period, column, cap) {
  await ensureRow(env, scope, period);
  const r = await env.DB.prepare("UPDATE member_room_usage SET " + column + " = " + column + " + 1 WHERE scope = ? AND period = ? AND " + column + " < ?")
    .bind(scope, period, cap).run();
  return !!(r && r.meta && r.meta.changes === 1);
}
async function releaseCounter(env, scope, period, column) {
  await env.DB.prepare("UPDATE member_room_usage SET " + column + " = MAX(" + column + " - 1, 0) WHERE scope = ? AND period = ?").bind(scope, period).run();
}
async function reserveBytes(env, scope, add, cap) {
  await ensureRow(env, scope, "all");
  const r = await env.DB.prepare("UPDATE member_room_usage SET bytes = bytes + ? WHERE scope = ? AND period = 'all' AND bytes + ? <= ?")
    .bind(add, scope, add, cap).run();
  return !!(r && r.meta && r.meta.changes === 1);
}
async function releaseBytes(env, scope, add) {
  await env.DB.prepare("UPDATE member_room_usage SET bytes = MAX(bytes - ?, 0) WHERE scope = ? AND period = 'all'").bind(add, scope).run();
}

async function readUsage(env, scope, period) {
  const r = await env.DB.prepare("SELECT creates, changes, generations, neurons, bytes FROM member_room_usage WHERE scope = ? AND period = ?").bind(scope, period).first();
  return r || { creates: 0, changes: 0, generations: 0, neurons: 0, bytes: 0 };
}

export async function quotaView(env, memberKey, nowDate = new Date()) {
  const L = ROOM_LIMITS;
  const ms = "member:" + memberKey;
  const [d, m, store] = await Promise.all([readUsage(env, ms, "day:" + utcDay(nowDate)), readUsage(env, ms, "month:" + utcMonth(nowDate)), readUsage(env, ms, "all")]);
  const rooms = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_rooms WHERE owner_key = ? AND status <> 'parked'").bind(memberKey).first();
  return {
    day: { createsUsed: d.creates, createsCap: L.memberCreatesPerDay, changesUsed: d.changes, changesCap: L.memberChangesPerDay, neuronsUsed: d.neurons, neuronsCap: L.memberNeuronsPerDay },
    month: { createsUsed: m.creates, createsCap: L.memberCreatesPerMonth, changesUsed: m.changes, changesCap: L.memberChangesPerMonth, neuronsUsed: m.neurons, neuronsCap: L.memberNeuronsPerMonth },
    rooms: { open: Number((rooms && rooms.n) || 0), cap: L.memberRoomsMax },
    storage: { bytesUsed: store.bytes, bytesCap: L.memberStorageBytesMax, roomBytesCap: L.roomBytesMax },
    generation: { on: ROOM_GENERATION_ON, paidTierOpen: PAID_GENERATION_TIER_OPEN },
    cost: { outsideCalls: 0, chargedCents: 0 },
  };
}

// 0031 (STAGED DRAFT): optional SI archetype assigned by the room's own Member. INCARNATION Permanence Registry
// avatar record id, e.g. "avatar.sage". null clears it. Same caps and gate as every other room field.
export const SI_ARCHETYPE_RE = /^avatar\.[a-z0-9_]{1,60}$/;
function readArchetype(body) {
  if (!body || body.si_archetype_id === undefined) return { present: false };
  const v = body.si_archetype_id;
  if (v === null || v === "") return { present: true, value: null };
  if (typeof v !== "string" || !SI_ARCHETYPE_RE.test(v)) return { present: true, error: true };
  return { present: true, value: v };
}
async function archetypeColumnReady(env) {
  try { await env.DB.prepare("SELECT si_archetype_id FROM member_rooms LIMIT 1").first(); return true; } catch (_) { return false; }
}
const ARCHETYPE_UNAVAILABLE = { status: 503, body: { ok: false, error: "archetype_unavailable", note: "SI archetype assignment is not open yet. Nothing was changed." } };

function roomOut(r) {
  return { siArchetypeId: r.si_archetype_id === undefined ? null : r.si_archetype_id, roomId: r.room_id, template: r.template, templateNote: TEMPLATES[r.template] || null, title: r.title, purpose: r.purpose,
    start: r.start_look, visibility: r.visibility, status: r.status, bytes: r.bytes, createdAt: r.created_at, updatedAt: r.updated_at };
}

function bypassField(body) {
  if (!body || typeof body !== "object") return null;
  for (const k of Object.keys(body)) if (BYPASS_KEYS.includes(k.toLowerCase())) return k;
  return null;
}

function cleanText(v, max) {
  if (v === undefined || v === null) return "";
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, " ").trim();
  if (s.length > max) return null;
  return s;
}

// Reserve every quota a create needs, in order, and undo earlier reservations if a later one fails.
async function reserveCreate(env, memberKey, bytes, nowDate) {
  const L = ROOM_LIMITS;
  const ms = "member:" + memberKey;
  const day = "day:" + utcDay(nowDate), month = "month:" + utcMonth(nowDate);
  const steps = [
    { scope: ms, period: day, col: "creates", cap: L.memberCreatesPerDay, reason: "member_daily_room_cap" },
    { scope: ms, period: month, col: "creates", cap: L.memberCreatesPerMonth, reason: "member_monthly_room_cap" },
    { scope: "kingdom", period: day, col: "creates", cap: L.kingdomCreatesPerDay, reason: "kingdom_daily_room_cap" },
    { scope: "kingdom", period: month, col: "creates", cap: L.kingdomCreatesPerMonth, reason: "kingdom_monthly_room_cap" },
  ];
  const done = [];
  const undo = async () => { for (const s of done) { if (s.bytes) await releaseBytes(env, s.scope, s.bytes); else await releaseCounter(env, s.scope, s.period, s.col); } };
  for (const s of steps) {
    if (!(await reserveCounter(env, s.scope, s.period, s.col, s.cap))) { await undo(); return { ok: false, reason: s.reason }; }
    done.push(s);
  }
  for (const s of [{ scope: ms, cap: L.memberStorageBytesMax, reason: "member_storage_cap" }, { scope: "kingdom", cap: L.kingdomStorageBytesMax, reason: "kingdom_storage_cap" }]) {
    if (!(await reserveBytes(env, s.scope, bytes, s.cap))) { await undo(); return { ok: false, reason: s.reason }; }
    done.push({ ...s, bytes });
  }
  return { ok: true, undo };
}

async function reserveChange(env, memberKey, nowDate) {
  const L = ROOM_LIMITS;
  const ms = "member:" + memberKey;
  const day = "day:" + utcDay(nowDate), month = "month:" + utcMonth(nowDate);
  const steps = [
    { scope: ms, period: day, col: "changes", cap: L.memberChangesPerDay, reason: "member_daily_change_cap" },
    { scope: ms, period: month, col: "changes", cap: L.memberChangesPerMonth, reason: "member_monthly_change_cap" },
    { scope: "kingdom", period: day, col: "changes", cap: L.kingdomChangesPerDay, reason: "kingdom_daily_change_cap" },
    { scope: "kingdom", period: month, col: "changes", cap: L.kingdomChangesPerMonth, reason: "kingdom_monthly_change_cap" },
  ];
  const done = [];
  for (const s of steps) {
    if (!(await reserveCounter(env, s.scope, s.period, s.col, s.cap))) {
      for (const d of done) await releaseCounter(env, d.scope, d.period, d.col);
      return { ok: false, reason: s.reason };
    }
    done.push(s);
  }
  return { ok: true };
}

const KEY_RE = /^[A-Za-z0-9_:@.-]{1,80}$/;
const ROOM_RE = /^room_[0-9a-f]{16}$/;

async function ownRoom(env, memberKey, roomId) {
  if (!ROOM_RE.test(roomId)) return null;
  return env.DB.prepare("SELECT * FROM member_rooms WHERE room_id = ? AND owner_key = ?").bind(roomId, memberKey).first();
}

async function canView(env, memberKey, room) {
  if (!room || room.status === "parked") return false;
  if (room.owner_key === memberKey) return true;
  if (room.visibility === "members") return true;
  if (room.visibility === "invite") {
    const inv = await env.DB.prepare("SELECT 1 AS ok FROM member_room_invites WHERE room_id = ? AND invitee_key = ? AND revoked_at IS NULL").bind(room.room_id, memberKey).first();
    return !!inv;
  }
  return false; // private: the room's own Member only. No rank, owner key or staff role opens it.
}

// Main handler. `gate` is the server-side Member check from index.js: returns { m, rank } or { res }.
// Returns { status, body }.
export async function handleMemberRooms(env, req, url, { member, body, nowDate = new Date() }) {
  const path = url.pathname;
  const method = req.method;
  const key = member.discord_id;
  const L = ROOM_LIMITS;

  // Generation never runs on this path, for anyone.
  if (path === "/api/member-rooms/generate" || /^\/api\/member-rooms\/[^/]+\/generate$/.test(path)) {
    await log(env, key, null, "generate", "refused", ROOM_GENERATION_ON ? "paid_tier_closed" : "generation_off");
    return { status: 403, body: { ok: false, error: "generation_off", note: "Room generation is off. Nothing was generated and nothing was charged." } };
  }

  if (path === "/api/member-rooms" && method === "GET") {
    const rows = (await env.DB.prepare("SELECT * FROM member_rooms WHERE owner_key = ? AND status <> 'parked' ORDER BY created_at").bind(key).all()).results || [];
    return { status: 200, body: { ok: true, rooms: rows.map(roomOut), quota: await quotaView(env, key, nowDate), templates: TEMPLATES, visibilities: VISIBILITIES } };
  }

  if (path === "/api/member-rooms" && method === "POST") {
    const bad = bypassField(body);
    if (bad) { await log(env, key, null, "create", "refused", "bypass_field"); return { status: 400, body: { ok: false, error: "bypass_not_allowed", field: bad } }; }
    const template = typeof body.template === "string" ? body.template : "";
    if (!Object.prototype.hasOwnProperty.call(TEMPLATES, template)) return { status: 400, body: { ok: false, error: "unknown_template", templates: Object.keys(TEMPLATES) } };
    const start = body.start === undefined ? "light" : body.start;
    if (!START_LOOKS.includes(start)) return { status: 400, body: { ok: false, error: "bad_start" } };
    const visibility = body.visibility === undefined ? "private" : body.visibility;
    if (!VISIBILITIES.includes(visibility)) return { status: 400, body: { ok: false, error: "bad_visibility" } };
    const arch = readArchetype(body);
    if (arch.error) return { status: 400, body: { ok: false, error: "bad_si_archetype_id" } };
    if (arch.present && !(await archetypeColumnReady(env))) return ARCHETYPE_UNAVAILABLE;
    const title = cleanText(body.title, L.titleMax);
    const purpose = cleanText(body.purpose, L.purposeMax);
    if (title === null || purpose === null) return { status: 400, body: { ok: false, error: "text_too_long_or_invalid" } };
    const screen = screenRoomText(title, purpose, arch.value || "");
    if (!screen.ok) {
      await log(env, key, null, "create", "blocked", screen.category);
      return { status: 422, body: { ok: false, error: "room_blocked", category: screen.category, note: "The Kingdom will not build this room. The same safety rules apply to every tier." } };
    }
    const finalTitle = title || (template.charAt(0).toUpperCase() + template.slice(1) + " room");
    const bytes = bytesOf(finalTitle) + bytesOf(purpose) + bytesOf(template) + 64;
    if (bytes > L.roomBytesMax) return { status: 413, body: { ok: false, error: "room_too_large" } };
    const open = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_rooms WHERE owner_key = ? AND status <> 'parked'").bind(key).first();
    if (Number((open && open.n) || 0) >= L.memberRoomsMax) {
      await log(env, key, null, "create", "capped", "member_rooms_max");
      return { status: 429, body: { ok: false, error: "quota_reached", reason: "member_rooms_max", quota: await quotaView(env, key, nowDate) } };
    }
    const res = await reserveCreate(env, key, bytes, nowDate);
    if (!res.ok) {
      await log(env, key, null, "create", "capped", res.reason);
      return { status: 429, body: { ok: false, error: "quota_reached", reason: res.reason, note: "Your room request was not created because a cap was reached. Nothing was generated and nothing was charged.", quota: await quotaView(env, key, nowDate) } };
    }
    const id = newRoomId();
    const t = nowDate.toISOString();
    try {
      await env.DB.prepare("INSERT INTO member_rooms (room_id, owner_key, template, title, purpose, start_look, visibility, status, bytes, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, 'preview', ?, ?, ?)")
        .bind(id, key, template, finalTitle, purpose, start, visibility, bytes, t, t).run();
      if (arch.present && arch.value) {
        await env.DB.prepare("UPDATE member_rooms SET si_archetype_id = ? WHERE room_id = ? AND owner_key = ?").bind(arch.value, id, key).run();
      }
    } catch (e) {
      await res.undo();
      throw e;
    }
    await log(env, key, id, "create", "done", null);
    const row = await env.DB.prepare("SELECT * FROM member_rooms WHERE room_id = ?").bind(id).first();
    return { status: 201, body: { ok: true, room: roomOut(row), quota: await quotaView(env, key, nowDate), cost: { outsideCalls: 0, chargedCents: 0 } } };
  }

  const mRoom = path.match(/^\/api\/member-rooms\/([^/]+)$/);
  if (mRoom && method === "GET") {
    const room = ROOM_RE.test(mRoom[1]) ? await env.DB.prepare("SELECT * FROM member_rooms WHERE room_id = ?").bind(mRoom[1]).first() : null;
    if (!(await canView(env, key, room))) return { status: 404, body: { ok: false, error: "room_not_found" } };
    const out = roomOut(room);
    if (room.owner_key !== key) { delete out.purpose; out.visit = "read-only"; }
    return { status: 200, body: { ok: true, room: out, mine: room.owner_key === key } };
  }

  if (mRoom && method === "PATCH") {
    const room = await ownRoom(env, key, mRoom[1]);
    if (!room || room.status === "parked") return { status: 404, body: { ok: false, error: "room_not_found" } };
    const bad = bypassField(body);
    if (bad) return { status: 400, body: { ok: false, error: "bypass_not_allowed", field: bad } };
    const arch = readArchetype(body);
    if (arch.error) return { status: 400, body: { ok: false, error: "bad_si_archetype_id" } };
    if (arch.present && !(await archetypeColumnReady(env))) return ARCHETYPE_UNAVAILABLE;
    const next = { title: room.title, purpose: room.purpose, start: room.start_look, visibility: room.visibility, status: room.status };
    if (body.title !== undefined) { const v = cleanText(body.title, L.titleMax); if (v === null || !v) return { status: 400, body: { ok: false, error: "bad_title" } }; next.title = v; }
    if (body.purpose !== undefined) { const v = cleanText(body.purpose, L.purposeMax); if (v === null) return { status: 400, body: { ok: false, error: "text_too_long_or_invalid" } }; next.purpose = v; }
    if (body.start !== undefined) { if (!START_LOOKS.includes(body.start)) return { status: 400, body: { ok: false, error: "bad_start" } }; next.start = body.start; }
    if (body.visibility !== undefined) { if (!VISIBILITIES.includes(body.visibility)) return { status: 400, body: { ok: false, error: "bad_visibility" } }; next.visibility = body.visibility; }
    if (body.status !== undefined) { if (body.status !== "parked") return { status: 400, body: { ok: false, error: "bad_status" } }; next.status = "parked"; }
    const screen = screenRoomText(next.title, next.purpose, (arch.present ? arch.value : room.si_archetype_id) || "");
    if (!screen.ok) { await log(env, key, room.room_id, "change", "blocked", screen.category); return { status: 422, body: { ok: false, error: "room_blocked", category: screen.category } }; }
    const newBytes = bytesOf(next.title) + bytesOf(next.purpose) + bytesOf(room.template) + 64;
    if (newBytes > L.roomBytesMax) return { status: 413, body: { ok: false, error: "room_too_large" } };
    const delta = newBytes - room.bytes;
    const rc = await reserveChange(env, key, nowDate);
    if (!rc.ok) { await log(env, key, room.room_id, "change", "capped", rc.reason); return { status: 429, body: { ok: false, error: "quota_reached", reason: rc.reason, quota: await quotaView(env, key, nowDate) } }; }
    if (delta > 0) {
      const a = await reserveBytes(env, "member:" + key, delta, L.memberStorageBytesMax);
      const b = a && await reserveBytes(env, "kingdom", delta, L.kingdomStorageBytesMax);
      if (!a || !b) {
        if (a) await releaseBytes(env, "member:" + key, delta);
        return { status: 429, body: { ok: false, error: "quota_reached", reason: a ? "kingdom_storage_cap" : "member_storage_cap" } };
      }
    } else if (delta < 0) {
      await releaseBytes(env, "member:" + key, -delta);
      await releaseBytes(env, "kingdom", -delta);
    }
    await env.DB.prepare("UPDATE member_rooms SET title = ?, purpose = ?, start_look = ?, visibility = ?, status = ?, bytes = ?, updated_at = ? WHERE room_id = ? AND owner_key = ?")
      .bind(next.title, next.purpose, next.start, next.visibility, next.status, newBytes, nowDate.toISOString(), room.room_id, key).run();
    if (arch.present) {
      await env.DB.prepare("UPDATE member_rooms SET si_archetype_id = ? WHERE room_id = ? AND owner_key = ?").bind(arch.value, room.room_id, key).run();
    }
    await log(env, key, room.room_id, "change", "done", null);
    const row = await env.DB.prepare("SELECT * FROM member_rooms WHERE room_id = ?").bind(room.room_id).first();
    return { status: 200, body: { ok: true, room: roomOut(row), quota: await quotaView(env, key, nowDate) } };
  }

  const mInv = path.match(/^\/api\/member-rooms\/([^/]+)\/invites$/);
  if (mInv && (method === "GET" || method === "POST")) {
    const room = await ownRoom(env, key, mInv[1]);
    if (!room || room.status === "parked") return { status: 404, body: { ok: false, error: "room_not_found" } };
    if (method === "GET") {
      const rows = (await env.DB.prepare("SELECT invitee_key, created_at FROM member_room_invites WHERE room_id = ? AND revoked_at IS NULL ORDER BY created_at").bind(room.room_id).all()).results || [];
      return { status: 200, body: { ok: true, invites: rows.map((r) => ({ inviteeKey: r.invitee_key, createdAt: r.created_at })) } };
    }
    const invitee = typeof body.inviteeKey === "string" ? body.inviteeKey.trim() : "";
    if (!KEY_RE.test(invitee) || invitee === key) return { status: 400, body: { ok: false, error: "bad_invitee" } };
    if (room.visibility !== "invite") return { status: 409, body: { ok: false, error: "room_not_invite_only" } };
    const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM member_room_invites WHERE room_id = ? AND revoked_at IS NULL").bind(room.room_id).first();
    const existing = await env.DB.prepare("SELECT revoked_at FROM member_room_invites WHERE room_id = ? AND invitee_key = ?").bind(room.room_id, invitee).first();
    if (existing && !existing.revoked_at) return { status: 200, body: { ok: true, already: true } };
    if (Number((n && n.n) || 0) >= L.memberInvitesPerRoomMax) return { status: 429, body: { ok: false, error: "quota_reached", reason: "room_invites_max" } };
    const rc = await reserveChange(env, key, nowDate);
    if (!rc.ok) return { status: 429, body: { ok: false, error: "quota_reached", reason: rc.reason } };
    const t = nowDate.toISOString();
    await env.DB.prepare("INSERT INTO member_room_invites (room_id, invitee_key, created_at, revoked_at) VALUES (?, ?, ?, NULL) ON CONFLICT(room_id, invitee_key) DO UPDATE SET revoked_at = NULL, created_at = excluded.created_at")
      .bind(room.room_id, invitee, t).run();
    await log(env, key, room.room_id, "invite", "done", null);
    return { status: 201, body: { ok: true } };
  }

  return { status: 405, body: { ok: false, error: "method_not_allowed" } };
}
