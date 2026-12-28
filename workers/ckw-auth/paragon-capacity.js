// Paragon bookshelf disk readings (draft 2026-12-22, local only).
// POST /internal/paragon-capacity  <- a script on Paragon, guarded by the PARAGON_CAPACITY_KEY secret (header X-Paragon-Key).
//                                     Body: { readAt: ISO time, volumes: [{ disk: "C"|"D"|"E", totalBytes, usedBytes }] }.
//                                     Stored as one row (id 1) in paragon_disk_capacity. Only C, D, E sizes and times are kept:
//                                     no paths, no file names, no machine names.
// GET  /api/paragon-capacity       -> the page reads this. Returns { readAt, receivedAt, volumes: [{ disk, source: "paragon-volume",
//                                     totalBytes, usedBytes }] } in the shape base/disk-capacity.js accepts, or { volumes: [] }.
// Visibility switch: Worker var PARAGON_CAPACITY_VISIBILITY = "owner" (default since Knight 2026-12-28) | "members" | "everyone".
// An unknown value falls back to "owner" (fail closed).
// A viewer who may not see it gets { volumes: [] }, so the tags stay plain letters. No timer runs anywhere in the Worker.

export const MAX_BODY = 4096;
export const MAX_FUTURE_MS = 5 * 60 * 1000;
export const DISKS = ["C", "D", "E"];

const TABLE_SQL = "CREATE TABLE IF NOT EXISTS paragon_disk_capacity (id INTEGER PRIMARY KEY CHECK (id = 1), read_at TEXT NOT NULL, received_at TEXT NOT NULL, volumes_json TEXT NOT NULL)";

export function visibility(env) {
  const v = String((env && env.PARAGON_CAPACITY_VISIBILITY) || "owner").toLowerCase();
  return v === "members" || v === "everyone" ? v : "owner";
}

function safeEqual(a, b) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

/* -> { readAt, volumes } or { error } */
export function validateReport(body, nowMs = Date.now()) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { error: "bad_body" };
  const t = Date.parse(String(body.readAt || ""));
  if (!Number.isFinite(t)) return { error: "bad_read_at" };
  if (t > nowMs + MAX_FUTURE_MS) return { error: "read_at_in_future" };
  if (!Array.isArray(body.volumes) || body.volumes.length < 1 || body.volumes.length > 3) return { error: "bad_volumes" };
  const seen = new Set(), out = [];
  for (const v of body.volumes) {
    if (!v || typeof v !== "object") return { error: "bad_volume" };
    const disk = String(v.disk || "").replace(/:$/, "").toUpperCase();
    if (!DISKS.includes(disk) || seen.has(disk)) return { error: "bad_disk" };
    const total = Number(v.totalBytes), used = Number(v.usedBytes);
    if (!Number.isSafeInteger(total) || !Number.isSafeInteger(used) || total <= 0 || used < 0 || used > total) return { error: "bad_sizes" };
    seen.add(disk);
    out.push({ disk, totalBytes: total, usedBytes: used });
  }
  return { readAt: new Date(t).toISOString(), volumes: out };
}

async function ensureTable(env) { await env.DB.prepare(TABLE_SQL).run(); }

export async function storeReport(env, report, nowMs = Date.now()) {
  await ensureTable(env);
  const prev = await env.DB.prepare("SELECT read_at FROM paragon_disk_capacity WHERE id = 1").first();
  if (prev && Date.parse(prev.read_at) > Date.parse(report.readAt)) return { stored: false, reason: "older_than_stored" };
  await env.DB.prepare(
    "INSERT INTO paragon_disk_capacity (id, read_at, received_at, volumes_json) VALUES (1, ?, ?, ?) " +
    "ON CONFLICT(id) DO UPDATE SET read_at = excluded.read_at, received_at = excluded.received_at, volumes_json = excluded.volumes_json"
  ).bind(report.readAt, new Date(nowMs).toISOString(), JSON.stringify(report.volumes)).run();
  return { stored: true };
}

export async function readStored(env) {
  try {
    const row = await env.DB.prepare("SELECT read_at, received_at, volumes_json FROM paragon_disk_capacity WHERE id = 1").first();
    if (!row) return null;
    const volumes = JSON.parse(row.volumes_json);
    return { readAt: row.read_at, receivedAt: row.received_at, volumes: Array.isArray(volumes) ? volumes : [] };
  } catch (_) { return null; } /* table not created yet = no reading */
}

/* deps: { json(env, body, status), sessionMember(env, req), libraryAccess(env, key, isOwner), isOwnerKey(key) } */
export async function handlePost(req, env, deps) {
  const key = req.headers.get("X-Paragon-Key") || "";
  if (!env.PARAGON_CAPACITY_KEY || !key || !safeEqual(key, env.PARAGON_CAPACITY_KEY)) return deps.json(env, { ok: false, error: "forbidden" }, 403);
  const raw = await req.text();
  if (raw.length > MAX_BODY) return deps.json(env, { ok: false, error: "too_large" }, 413);
  let body; try { body = JSON.parse(raw); } catch (_) { return deps.json(env, { ok: false, error: "bad_json" }, 400); }
  const report = validateReport(body);
  if (report.error) return deps.json(env, { ok: false, error: report.error }, 400);
  const r = await storeReport(env, report);
  return deps.json(env, { ok: true, ...r, readAt: report.readAt, disks: report.volumes.map((v) => v.disk) }, r.stored ? 200 : 409);
}

export async function viewerAllowed(req, env, deps) {
  const vis = visibility(env);
  if (vis === "everyone") return true;
  const m = await deps.sessionMember(env, req);
  if (!m) return false;
  if (vis === "owner") return !!deps.isOwnerKey(m.discord_id);
  const acc = await deps.libraryAccess(env, m.discord_id, deps.isOwnerKey(m.discord_id));
  return !!acc && acc.libraryTier === "members";
}

export async function handleGet(req, env, deps) {
  const res = (body) => { const r = deps.json(env, body); r.headers.set("Cache-Control", "no-store"); return r; };
  if (!(await viewerAllowed(req, env, deps))) return res({ readAt: null, volumes: [], visible: false });
  const s = await readStored(env);
  if (!s) return res({ readAt: null, volumes: [] });
  return res({ readAt: s.readAt, receivedAt: s.receivedAt, volumes: s.volumes.map((v) => ({ disk: v.disk, source: "paragon-volume", totalBytes: v.totalBytes, usedBytes: v.usedBytes })) });
}

// POST /api/owner/paragon-capacity/refresh (Dec 23 2026 3:06 AM CT): owner-only. Returns the latest reading Paragon posted,
// ignoring visibility, plus its age and whether it is stale (older than 30 minutes). It never reads a disk itself and never
// stores anything: typed-in percentages in the body are ignored. A newer reading only exists once Paragon posts one.
export const STALE_MS = 30 * 60 * 1000;
export async function handleOwnerRefresh(req, env, deps) {
  const g = await deps.writeGuard(env, req);
  if (g.res) return g.res;
  if (!deps.isOwnerKey(g.m.discord_id)) return deps.json(env, { ok: false, error: "forbidden" }, 403);
  const s = await readStored(env);
  const now = Date.now();
  const res = (body) => { const r = deps.json(env, body); r.headers.set("Cache-Control", "no-store"); return r; };
  if (!s) return res({ ok: true, readAt: null, receivedAt: null, volumes: [], ageMs: null, stale: true, source: "latest_posted_reading", diskReadTriggered: false });
  const age = now - Date.parse(s.readAt);
  return res({
    ok: true, readAt: s.readAt, receivedAt: s.receivedAt,
    volumes: s.volumes.map((v) => ({ disk: v.disk, source: "paragon-volume", totalBytes: v.totalBytes, usedBytes: v.usedBytes })),
    ageMs: age, stale: !(age <= STALE_MS && age >= -5 * 60 * 1000),
    source: "latest_posted_reading", diskReadTriggered: false
  });
}
