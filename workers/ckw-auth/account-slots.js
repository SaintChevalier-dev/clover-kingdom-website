// Webverse login slots (lock 2026-12-28 10:57 PM CT, clarified 1 linked account per technology).
// Providers: Email, GitHub, Discord, X only. Google and Apple are never offered and their routes are refused.
// Each root Webverse account holds up to 1 linked login per technology. Swapping a slot keeps the root account
// (sessions stay on the root key) and every Scroll stashed on it; the old login for that slot is unlinked and,
// if it signs in again, opens its own separate account.
// member_aliases stays the login-time link table (alias_key -> member_key); slots mirror it with a provider column.

export const LOGIN_PROVIDERS = Object.freeze(["email", "github", "discord", "x"]);
export const REFUSED_PROVIDERS = Object.freeze(["google", "apple"]);

export function providerAllowed(p) { return LOGIN_PROVIDERS.includes(String(p || "").toLowerCase()); }

// The member key rides members.discord_id with a provider prefix: "gh:<id>", "em:<sha256>", "x:<id>", bare Discord id.
// "unlinked:<door>" is the separate account a swapped-out door opens if it signs in again.
export function baseDoor(key) {
  let k = String(key || "");
  while (k.startsWith("unlinked:")) k = k.slice("unlinked:".length);
  return k;
}
export function providerOfKey(key) {
  const k = baseDoor(key);
  if (k.startsWith("em:")) return "email";
  if (k.startsWith("gh:")) return "github";
  if (k.startsWith("x:")) return "x";
  return "discord";
}

const SCHEMA = [
  "CREATE TABLE IF NOT EXISTS webverse_account_slots (root_key TEXT NOT NULL, provider TEXT NOT NULL CHECK (provider IN ('email', 'github', 'discord', 'x')), slot_key TEXT NOT NULL, label TEXT, linked_at TEXT NOT NULL, PRIMARY KEY (root_key, provider))",
  "CREATE UNIQUE INDEX IF NOT EXISTS webverse_account_slots_slot ON webverse_account_slots (slot_key)",
  "CREATE TABLE IF NOT EXISTS webverse_retired_doors (door_key TEXT PRIMARY KEY, replacement_key TEXT NOT NULL, root_key TEXT NOT NULL, retired_at TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS webverse_email_links (token_hash TEXT PRIMARY KEY, root_key TEXT NOT NULL, email TEXT NOT NULL, expires_at TEXT NOT NULL, used_at TEXT)",
];
let ensured = new WeakSet();
export async function ensureSlotTables(env) {
  if (!env || !env.DB) return false;
  if (ensured.has(env.DB)) return true;
  try {
    for (const sql of SCHEMA) await env.DB.prepare(sql).run();
    ensured.add(env.DB);
    return true;
  } catch (_) { return false; }
}

const nowIso = () => new Date().toISOString();
async function all(env, sql, binds = []) { const r = await env.DB.prepare(sql).bind(...binds).all(); return (r && r.results) || []; }
async function first(env, sql, binds = []) { return (await env.DB.prepare(sql).bind(...binds).first()) || null; }

// Login hook: a door that was swapped out of a slot signs in to its own separate account, never the old root.
// Returns the key to continue login with, and whether the door was retired. Any read problem = unchanged door.
export async function retiredDoorTarget(env, doorKey) {
  try {
    const r = await first(env, "SELECT replacement_key FROM webverse_retired_doors WHERE door_key = ?", [doorKey]);
    if (r && r.replacement_key) return { key: String(r.replacement_key), retired: true };
  } catch (_) {
    try {
      if (await ensureSlotTables(env)) {
        const r = await first(env, "SELECT replacement_key FROM webverse_retired_doors WHERE door_key = ?", [doorKey]);
        if (r && r.replacement_key) return { key: String(r.replacement_key), retired: true };
      }
    } catch (_) { /* tables unavailable: behave as before */ }
  }
  return { key: doorKey, retired: false };
}

async function aliasRows(env, root) {
  try { return await all(env, "SELECT member_key, alias_key FROM member_aliases WHERE member_key = ? OR alias_key = ?", [root, root]); }
  catch (err) { if (/no such table/i.test(String((err && err.message) || err))) return []; throw err; }
}

// The root account for a session key: the session already sits on the canonical member (canonicalFor at login).
export async function rootFor(env, sessionKey) {
  try {
    const al = await first(env, "SELECT member_key FROM member_aliases WHERE alias_key = ?", [sessionKey]);
    if (al && al.member_key) return String(al.member_key);
  } catch (_) { /* no alias table: the session key is the root */ }
  return sessionKey;
}

// Slots for a root: explicit slot rows first, then links already in member_aliases, then the root's own door.
export async function readSlots(env, root) {
  await ensureSlotTables(env);
  const slots = {};
  for (const p of LOGIN_PROVIDERS) slots[p] = null;
  let rows = [];
  try { rows = await all(env, "SELECT provider, slot_key, label, linked_at FROM webverse_account_slots WHERE root_key = ?", [root]); } catch (_) { rows = []; }
  for (const r of rows) if (providerAllowed(r.provider)) slots[r.provider] = { linked: true, label: r.label || null, linkedAt: r.linked_at || null, slotKey: r.slot_key };
  const retired = new Set();
  try { for (const r of await all(env, "SELECT door_key FROM webverse_retired_doors WHERE root_key = ?", [root])) retired.add(r.door_key); } catch (_) {}
  const own = providerOfKey(root);
  if (!slots[own] && !retired.has(root)) {
    slots[own] = { linked: true, label: null, linkedAt: null, slotKey: root };
  }
  for (const a of await aliasRows(env, root)) {
    const other = a.member_key === root ? a.alias_key : a.member_key;
    if (!other || other === root || retired.has(other)) continue;
    const p = providerOfKey(other);
    if (!slots[p]) slots[p] = { linked: true, label: null, linkedAt: null, slotKey: other };
  }
  return slots;
}

export function publicSlots(slots) {
  const out = {};
  for (const p of LOGIN_PROVIDERS) out[p] = slots[p] ? { linked: true, label: slots[p].label || null } : { linked: false, label: null };
  return out;
}
export function doorsOf(slots) {
  const out = {};
  for (const p of LOGIN_PROVIDERS) out[p] = !!(slots[p] && slots[p].linked);
  return out;
}

async function keyBelongsElsewhere(env, newKey, root) {
  const s = await first(env, "SELECT root_key FROM webverse_account_slots WHERE slot_key = ?", [newKey]).catch(() => null);
  if (s && s.root_key && s.root_key !== root) return true;
  for (const a of await aliasRows(env, newKey)) {
    if (a.alias_key === newKey && a.member_key !== root) return true;
    if (a.member_key === newKey && a.alias_key !== root) return true; // newKey is itself a root with other doors
  }
  if (newKey !== root) {
    const m = await first(env, "SELECT discord_id FROM members WHERE discord_id = ?", [newKey]).catch(() => null);
    const linkedHere = (await aliasRows(env, root)).some((a) => a.alias_key === newKey && a.member_key === root);
    const slotHere = await first(env, "SELECT root_key FROM webverse_account_slots WHERE slot_key = ? AND root_key = ?", [newKey, root]).catch(() => null);
    const wasOurs = await first(env, "SELECT root_key FROM webverse_retired_doors WHERE door_key = ? AND root_key = ?", [newKey, root]).catch(() => null);
    if (m && !linkedHere && !slotHere && !wasOurs) return true;
  }
  return false;
}

// Swap (or fill) one provider slot on the root account. deps: { checkLinkAllowed, audit }.
// Returns { ok, status, provider, swapped, previousUnlinked } or { ok:false, status, error }.
export async function applySlotSwap(env, root, provider, newKey, label, deps = {}) {
  provider = String(provider || "").toLowerCase();
  if (!providerAllowed(provider)) return { ok: false, status: 400, error: "provider_not_allowed" };
  if (!root || !newKey) return { ok: false, status: 400, error: "missing_key" };
  if (providerOfKey(newKey) !== provider) return { ok: false, status: 400, error: "provider_mismatch" };
  if (!(await ensureSlotTables(env))) return { ok: false, status: 503, error: "slots_unavailable" };
  const slots = await readSlots(env, root);
  const current = slots[provider] ? slots[provider].slotKey : null;
  if (current === newKey) return { ok: true, status: 200, provider, swapped: false, previousUnlinked: false, rootKept: true };
  if (newKey !== root && deps.checkLinkAllowed) {
    const g = deps.checkLinkAllowed(newKey, root);
    if (!g.ok) return { ok: false, status: g.status, error: g.error };
  }
  if (await keyBelongsElsewhere(env, newKey, root)) return { ok: false, status: 409, error: "slot_taken" };
  const t = nowIso();
  let previousUnlinked = false;
  if (current && current !== newKey) {
    try { await env.DB.prepare("DELETE FROM member_aliases WHERE alias_key = ? AND member_key = ?").bind(current, root).run(); } catch (_) {}
    try { await env.DB.prepare("DELETE FROM member_aliases WHERE member_key = ? AND alias_key = ?").bind(current, root).run(); } catch (_) {}
    await env.DB.prepare("DELETE FROM webverse_account_slots WHERE root_key = ? AND provider = ?").bind(root, provider).run();
    // The old login no longer opens this root account; signing in with it opens its own separate account.
    const replacement = current.startsWith("unlinked:") ? current : "unlinked:" + current;
    await env.DB.prepare("INSERT INTO webverse_retired_doors (door_key, replacement_key, root_key, retired_at) VALUES (?, ?, ?, ?) ON CONFLICT(door_key) DO UPDATE SET replacement_key = excluded.replacement_key, root_key = excluded.root_key, retired_at = excluded.retired_at")
      .bind(current, replacement, root, t).run();
    previousUnlinked = true;
  }
  // Re-linking a door that was swapped out earlier brings it back.
  await env.DB.prepare("DELETE FROM webverse_retired_doors WHERE door_key = ?").bind(newKey).run();
  await env.DB.prepare("INSERT INTO webverse_account_slots (root_key, provider, slot_key, label, linked_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(root_key, provider) DO UPDATE SET slot_key = excluded.slot_key, label = excluded.label, linked_at = excluded.linked_at")
    .bind(root, provider, newKey, label ? String(label).slice(0, 64) : null, t).run();
  if (newKey !== root) {
    try {
      await env.DB.prepare("DELETE FROM member_aliases WHERE alias_key = ?").bind(newKey).run();
      await env.DB.prepare("INSERT INTO member_aliases (alias_key, member_key) VALUES (?, ?)").bind(newKey, root).run();
    } catch (_) { /* alias table missing: slot row still routes through slot lookup below */ }
  }
  if (deps.audit) { try { await deps.audit(env, root, "slot_swap", { provider, previousUnlinked }); } catch (_) {} }
  return { ok: true, status: 200, provider, swapped: true, previousUnlinked, rootKept: true };
}

// A door linked through the slot table but not (yet) in member_aliases still lands on its root.
export async function slotRootFor(env, doorKey) {
  try {
    const r = await first(env, "SELECT root_key FROM webverse_account_slots WHERE slot_key = ?", [doorKey]);
    return r && r.root_key ? String(r.root_key) : null;
  } catch (_) { return null; }
}
