/* Webverse physics, layer 1 (2026-12-09): static colliders and clearance on the floor plane, shared by the walking visitor and Sage.
   Why custom: the room needs solid furniture, routing and "where can she stand", not rigid-body dynamics. A vendored engine
   (Rapier, cannon-es) would add 200 KB to 2 MB of script on phones for features nothing uses yet. This is ~4 KB, allocation-free in the
   per-frame paths, and its colliders carry a height band, so later layers (shelf items, steps, a second floor, thrown things) can reuse it.
   Shapes (all in metres, world XZ plane, y band [y0, y1]):
     circle  { x, z, r }                    round table, pillars, a person
     box     { x, z, hx, hz, yaw }          chair, bookcases (oriented rectangle; yaw like Object3D.rotation.y)
     ring    { x, z, r }                    the round wall: solid OUTSIDE radius r
   A body is a circle (the visitor) or a footprint: several circles in the body's own frame (Sage: torso plus a circle per wing), each
   with its own height band, so her wings (0.70 to 1.55 m up) can pass over a low stool but not through a chair back.
   API (module singleton, also window.__CKW_PHYS for debugging):
     add(id, shape) / set(id, partial) / remove(id) / get(id) / list()
     dist(x, z, r, y0, y1, skip) -> signed clearance of a circle (negative = inside something)
     resolve(x, z, r, y0, y1, skip) -> [x, z] pushed out of everything (slides along surfaces)
     fpClear(fp, x, z, yaw, skip) / fpResolve(fp, x, z, yaw, skip)  same for a footprint
     segFree(ax, az, bx, bz, r, y0, y1, skip) -> true when a circle can sweep the segment
     route(from, to, r, opts) -> [{x, z}, ...] shortest clear path round the colliders (visibility graph + Dijkstra), or null
     findSpot(fp, prefer, yawFn, opts) -> the nearest spot to `prefer` where the footprint clears everything by opts.margin
       (opts.anyYaw: at every facing, so a body that turns on the spot never clips) */
const C = new Map();
let ver = 0;
const TAU = Math.PI * 2;

function norm(s) {
  const o = Object.assign({ y0: -1e9, y1: 1e9, tag: "" }, s);
  if (o.type === "box") { o.c = Math.cos(o.yaw || 0); o.s = Math.sin(o.yaw || 0); }
  return o;
}
export function add(id, shape) { C.set(id, norm(Object.assign({ id }, shape))); ver++; return C.get(id); }
export function set(id, part) { const o = C.get(id); if (!o) return null; Object.assign(o, part); if (o.type === "box") { o.c = Math.cos(o.yaw || 0); o.s = Math.sin(o.yaw || 0); } ver++; return o; }
export function remove(id) { C.delete(id); ver++; }
export function get(id) { return C.get(id) || null; }
export function list() { return [...C.values()].map((o) => Object.assign({}, o)); }
export function version() { return ver; }

/* signed distance from point to one collider in XZ (positive = outside), and the outward normal into _n */
const _n = [0, 0];
function sd(o, x, z) {
  const dx = x - o.x, dz = z - o.z;
  if (o.type === "circle") {
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) { _n[0] = 1; _n[1] = 0; } else { _n[0] = dx / d; _n[1] = dz / d; }
    return d - o.r;
  }
  if (o.type === "ring") {
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) { _n[0] = 1; _n[1] = 0; } else { _n[0] = -dx / d; _n[1] = -dz / d; }
    return o.r - d;
  }
  /* box: into its local frame (Object3D yaw: local x -> world (cos, -sin), local z -> world (sin, cos)) */
  const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
  const qx = Math.abs(lx) - o.hx, qz = Math.abs(lz) - o.hz;
  let nx, nz, d;
  if (qx > 0 || qz > 0) {
    const ox = Math.max(qx, 0), oz = Math.max(qz, 0); d = Math.hypot(ox, oz);
    nx = ox * Math.sign(lx); nz = oz * Math.sign(lz); const l = Math.hypot(nx, nz) || 1; nx /= l; nz /= l;
  } else if (qx > qz) { d = qx; nx = Math.sign(lx) || 1; nz = 0; } else { d = qz; nx = 0; nz = Math.sign(lz) || 1; }
  _n[0] = nx * o.c + nz * o.s; _n[1] = -nx * o.s + nz * o.c;
  return d;
}
const overlapsY = (o, y0, y1) => !(y1 < o.y0 || y0 > o.y1);
const skipped = (o, skip) => skip && (typeof skip === "function" ? skip(o) : skip.includes ? skip.includes(o.id) || skip.includes(o.tag) : false);

export function dist(x, z, r, y0 = 0, y1 = 2, skip = null) {
  let m = 1e9;
  for (const o of C.values()) { if (!overlapsY(o, y0, y1) || skipped(o, skip)) continue; const d = sd(o, x, z) - r; if (d < m) m = d; }
  return m;
}
export function resolve(x, z, r, y0 = 0, y1 = 2, skip = null, iters = 4) {
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (const o of C.values()) {
      if (!overlapsY(o, y0, y1) || skipped(o, skip)) continue;
      const d = sd(o, x, z) - r;
      if (d < 0) { x -= _n[0] * d; z -= _n[1] * d; moved = true; }
    }
    if (!moved) break;
  }
  return [x, z];
}
/* footprint parts in the body frame: { x (her left +), z (forward +), r, y0, y1 }; yaw like Object3D.rotation.y (forward = (sin, cos)) */
function partWorld(p, x, z, yaw, out) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  out[0] = x + p.x * c + p.z * s; out[1] = z - p.x * s + p.z * c; return out;
}
const _pw = [0, 0];
export function fpClear(fp, x, z, yaw, skip = null) {
  let m = 1e9;
  for (const p of fp) { partWorld(p, x, z, yaw, _pw); const d = dist(_pw[0], _pw[1], p.r, p.y0, p.y1, skip); if (d < m) m = d; }
  return m;
}
export function fpResolve(fp, x, z, yaw, skip = null, iters = 4) {
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (const p of fp) {
      partWorld(p, x, z, yaw, _pw);
      const q = resolve(_pw[0], _pw[1], p.r, p.y0, p.y1, skip, 2);
      const ddx = q[0] - _pw[0], ddz = q[1] - _pw[1];
      if (ddx || ddz) { x += ddx; z += ddz; moved = true; }
    }
    if (!moved) break;
  }
  return [x, z];
}
export function segFree(ax, az, bx, bz, r, y0 = 0, y1 = 2, skip = null) {
  const L = Math.hypot(bx - ax, bz - az), n = Math.max(2, Math.ceil(L / 0.05));
  for (let i = 0; i <= n; i++) { const t = i / n; if (dist(ax + (bx - ax) * t, az + (bz - az) * t, r, y0, y1, skip) < -1e-4) return false; }
  return true;
}
/* nodes round every obstacle at the inflated radius (+ a little), then Dijkstra over clear straight hops */
export function route(from, to, r, opts = {}) {
  const y0 = opts.y0 ?? 0, y1 = opts.y1 ?? 2, skip = opts.skip || null, pad = opts.pad ?? 0.12;
  if (segFree(from.x, from.z, to.x, to.z, r, y0, y1, skip)) return [{ x: to.x, z: to.z }];
  const N = [{ x: from.x, z: from.z }, { x: to.x, z: to.z }];
  for (const o of C.values()) {
    if (!overlapsY(o, y0, y1) || skipped(o, skip) || o.type === "ring") continue;
    if (o.type === "circle") {
      const R = o.r + r + pad, k = Math.max(8, Math.ceil(TAU * R / 0.35));
      for (let i = 0; i < k; i++) { const a = (i / k) * TAU; N.push({ x: o.x + Math.cos(a) * R, z: o.z + Math.sin(a) * R }); }
    } else {
      const e = r + pad, ox = o.hx + e, oz = o.hz + e;
      for (const [lx, lz] of [[ox, oz], [-ox, oz], [-ox, -oz], [ox, -oz], [ox, 0], [-ox, 0], [0, oz], [0, -oz]]) N.push({ x: o.x + lx * o.c + lz * o.s, z: o.z - lx * o.s + lz * o.c });
    }
  }
  const ok = N.map((p, i) => i < 2 || dist(p.x, p.z, r, y0, y1, skip) >= 0);
  const D = N.map(() => Infinity), P = N.map(() => -1), done = N.map(() => false); D[0] = 0;
  for (;;) {
    let u = -1, best = Infinity;
    for (let i = 0; i < N.length; i++) if (!done[i] && ok[i] && D[i] < best) { best = D[i]; u = i; }
    if (u < 0 || u === 1) break;
    done[u] = true;
    for (let v = 0; v < N.length; v++) {
      if (done[v] || !ok[v] || v === u) continue;
      const w = Math.hypot(N[v].x - N[u].x, N[v].z - N[u].z);
      if (D[u] + w >= D[v]) continue;
      if (!segFree(N[u].x, N[u].z, N[v].x, N[v].z, r, y0, y1, skip)) continue;
      D[v] = D[u] + w; P[v] = u;
    }
  }
  if (!isFinite(D[1])) return null;
  const path = []; for (let v = 1; v > 0; v = P[v]) path.unshift({ x: N[v].x, z: N[v].z });
  return path;
}
/* nearest clear spot to `prefer` (search rings outward); yawFn(x, z) gives the body's facing at a candidate */
export function findSpot(fp, prefer, yawFn, opts = {}) {
  const margin = opts.margin ?? 0.08, step = opts.step ?? 0.05, maxR = opts.maxR ?? 2.5, skip = opts.skip || null, accept = opts.accept || null;
  for (let rr = 0; rr <= maxR; rr += step) {
    let best = null, bd = -1e9;
    const k = rr === 0 ? 1 : Math.max(8, Math.ceil(TAU * rr / step));
    for (let i = 0; i < k; i++) {
      const a = (i / k) * TAU, x = prefer.x + Math.cos(a) * rr, z = prefer.z + Math.sin(a) * rr;
      let yaw = yawFn ? yawFn(x, z) : 0, c;
      if (opts.anyYaw) { c = 1e9; for (let q = 0; q < 16; q++) c = Math.min(c, fpClear(fp, x, z, (q / 16) * TAU, skip)); } /* she may turn to face anyone */
      else c = fpClear(fp, x, z, yaw, skip);
      if (c >= margin && (!accept || accept(x, z)) && c > bd) { bd = c; best = { x, z, yaw, clear: c }; }
    }
    if (best) return best;
  }
  return null;
}
const api = { add, set, remove, get, list, version, dist, resolve, fpClear, fpResolve, segFree, route, findSpot };
if (typeof window !== "undefined") window.__CKW_PHYS = api;
export default api;
