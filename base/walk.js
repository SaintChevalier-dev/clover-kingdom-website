/* Walking in the Webverse (2026-12-09). A visitor can walk the Library room.
   Desktop: W A S D or Up / Down walk, A / D strafe, Left / Right arrows turn, drag on the room to look,
   click the floor to walk there, M for full mouse-look (Esc lets go), R or Home to go back to where you started.
   Phones and tablets: a thumb stick at bottom left walks, one-finger drag on the room looks, tap the floor to walk there.
   Walls, the round table, the chair, the bookcases and Sage herself stop you (you slide along them): the shared physics layer
   (base/physics.js, round 2) holds the solids, the same ones Sage keeps clear of. Slow, steady pace. Nothing here touches the login, Essence Tracks,
   Sage chat or the clover button, and it stands down while the study, a tour or the snow globe is on screen.
   Plain module, same-origin only (CSP script-src 'self'). It drives the camera through one hook that sage-3d.js calls just
   before each frame is drawn, so there is no second render loop.
   The Outside Realm (2026-12-13): base/outside-realm.js calls __CKW_WALK.setRealm("outside", ...) when the visitor steps out of the hall.
   The cave command room uses the same hook with its own floor solid and stays on the floor (no levitation).
   Indoors the visitor stays on the floor (Space does nothing). Outside, Space jumps and engages levitation ("walk through air",
   Morrowind style): keep walking in the air, hold Space to rise, hold C or Q to sink, let go to hover with a slow drift, land softly.
   Phones get Rise / Sink buttons at bottom right, shown only outside. */
import * as THREE from "./vendor/three.module.min.js";
import PHYS from "./physics.js?v=1";
import { levStep, newLevState, LEV, REALM_HALL, REALM_OUTSIDE, canLevitate } from "./outside-realm-core.js?v=2";

const SPEED = 1.5;          /* metres per second, a calm stroll */
const ACCEL = 9;            /* how fast speed eases in and out (higher = snappier) */
const TURN_KEYS = 1.7;      /* radians per second with the Left / Right arrows */
const LOOK_MOUSE = 0.0045, LOOK_TOUCH = 0.006, PITCH_MAX = 0.85;
const BODY = 0.3;           /* how close the eye may come to a wall or the table */
const WALL_R = 5.6;         /* the hall's stone wall radius (sage-hall.js) */
const FLOOR_MAX = 12;       /* longest click-to-walk hop */

function boot() {
  const api = window.__CKW_SAGE3D;
  const canvas = document.getElementById("ckw-yard-canvas");
  if (!api || !api.walkHook || !canvas || window.__CKW_WALK) return;
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = window.matchMedia("(pointer: coarse)").matches || "ontouchstart" in window;

  const S = { realm: REALM_HALL, realmOpt: null, lev: newLevState(), jumpQ: false, rise: false, sink: false, hallY: null, on: false, x: 0, z: 0, y: 1.7, yaw: 0, pitch: 0, vx: 0, vz: 0, home: null, path: [], keys: Object.create(null), joy: { x: 0, y: 0 }, locked: false, moved: false };
  const _d = new THREE.Vector3(), _o = new THREE.Vector3(), _e = new THREE.Euler(0, 0, 0, "YXZ");

  /* ---------- the room: an outer wall circle and the round-table cluster ---------- */
  function obstacles() {
    let info = null;
    try { info = api.walkInfo(); } catch (e) { info = null; }
    const out = [];
    const circ = (b, pad, dflt) => {
      if (!b) return dflt;
      return { x: (b.minX + b.maxX) / 2, z: (b.minZ + b.maxZ) / 2, r: Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + pad };
    };
    out.push(circ(info && info.table, 0.1, { x: 0, z: 0, r: 0.95 }));
    out.push(circ(info && info.chair, 0.12, { x: 0.86, z: -0.86, r: 0.5 }));
    return out;
  }
  const outerR = () => WALL_R - 0.9;           /* 4.7 m from the middle (XTT M3, 2026-12-13: at 5.0 m the eye sat inside the bookcase fronts and the near plane cut them, a blank dark wall) */
  /* the walkable radius: 4.7 m, or (only until the visitor first steps inside it) the smaller of their start radius and where they stand now */
  function hallR() { const here = Math.hypot(S.x, S.z); if (here <= outerR()) S.limit = 0; return Math.max(outerR(), Math.min(S.limit || 0, here)); }
  let obs = null, obsAt = 0;
  /* the visitor's body: a 0.3 m circle from knee to head height */
  const physReady = () => !!PHYS.get("table");
  function solid(x, z) {
    if (S.realm !== REALM_HALL && S.realmOpt && typeof S.realmOpt.solid === "function") return S.realmOpt.solid(x, z, S.lev.alt);
    if (physReady()) {
      const R = hallR() /* a visitor who starts outside the circle may step in, never further out */; let r = Math.hypot(x, z);
      if (r > R) { x *= R / r; z *= R / r; }
      const q = PHYS.resolve(x, z, BODY, 0.3, 1.8, ["visitor"]);
      r = Math.hypot(q[0], q[1]); if (r > R) { q[0] *= R / r; q[1] *= R / r; }
      return q;
    }
    const t = performance.now();
    if (!obs || t - obsAt > 2000) { obs = obstacles(); obsAt = t; }
    const R = hallR() /* a visitor who starts outside the circle may step in, never further out */;
    let r = Math.hypot(x, z);
    if (r > R) { x *= R / r; z *= R / r; }
    for (let i = 0; i < obs.length; i++) {
      const o = obs[i], min = o.r + BODY, dx = x - o.x, dz = z - o.z, d = Math.hypot(dx, dz);
      if (d < min) { if (d < 1e-4) { x = o.x + min; z = o.z; } else { x = o.x + (dx / d) * min; z = o.z + (dz / d) * min; } }
    }
    return [x, z];
  }
  /* if the straight line to the goal would cut through a solid circle, step round its nearer side first */
  function route(fx, fz, gx, gz) {
    if (S.realm !== REALM_HALL) return [{ x: gx, z: gz }];   /* outside and the cave: straight there (solid() still holds the edge) */
    if (physReady()) { const p = PHYS.route({ x: fx, z: fz }, { x: gx, z: gz }, BODY, { y0: 0.3, y1: 1.8, pad: 0.1, skip: ["visitor"] }); if (p) return p.map((q) => ({ x: q.x, z: q.z })); }
    const pts = [];
    for (const o of (obs || (obs = obstacles()))) {
      const R = o.r + BODY + 0.15, sx = gx - fx, sz = gz - fz, len2 = sx * sx + sz * sz;
      if (len2 < 1e-6) continue;
      let t = ((o.x - fx) * sx + (o.z - fz) * sz) / len2; t = Math.max(0, Math.min(1, t));
      const px = fx + sx * t, pz = fz + sz * t, d = Math.hypot(px - o.x, pz - o.z);
      if (d < R) {
        const len = Math.sqrt(len2), nx = -sz / len, nz = sx / len;
        const side = ((px - o.x) * nx + (pz - o.z) * nz) >= 0 ? 1 : -1;
        const w = solid(o.x + nx * side * (R + 0.1), o.z + nz * side * (R + 0.1));
        pts.push({ t, x: w[0], z: w[1] });
      }
    }
    pts.sort((a, b) => a.t - b.t);
    return pts.map((p) => ({ x: p.x, z: p.z })).concat([{ x: gx, z: gz }]);
  }

  /* ---------- camera pose ---------- */
  function adopt(cam) {
    cam.getWorldDirection(_d);
    S.x = cam.position.x; S.z = cam.position.z; S.y = cam.position.y;
    S.yaw = Math.atan2(-_d.x, -_d.z); S.pitch = Math.asin(Math.max(-1, Math.min(1, _d.y)));
    S.limit = Math.hypot(S.x, S.z) + 0.02;     /* never snap a visitor who starts a little outside the circle */
    S.home = { x: S.x, z: S.z, y: S.y, yaw: S.yaw, pitch: S.pitch };
  }
  function wrap(a) { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; }

  function pre(cam, dt) {
    if (!S.home) { if (!S.touched) return; adopt(cam); }
    if (!S.on) { if (!S.touched) return; S.on = true; }
    const blocked = api.walkBlocked();
    /* real elapsed time (sage-3d caps its own dt, which would make a slow machine walk in slow motion); big gaps are stepped in slices */
    const nowT = performance.now(); let real = S.t ? (nowT - S.t) / 1000 : (dt || 0.016); S.t = nowT;
    real = Math.max(0, Math.min(0.25, real));
    const steps = Math.max(1, Math.ceil(real / 0.04));
    for (let i = 0; i < steps; i++) { step(real / steps, blocked); vertical(real / steps, blocked); }
    place(cam, blocked);
  }

  function step(dt, blocked) {
    let fwd = 0, str = 0;
    if (!blocked && !typing()) {
      const k = S.keys;
      if (k.w || k.arrowup) fwd += 1;
      if (k.s || k.arrowdown) fwd -= 1;
      if (k.d) str += 1;
      if (k.a) str -= 1;
      if (k.arrowright) S.yaw -= TURN_KEYS * dt;
      if (k.arrowleft) S.yaw += TURN_KEYS * dt;
      fwd += -S.joy.y; str += S.joy.x;
    }
    const manual = fwd !== 0 || str !== 0;
    let wx = 0, wz = 0;
    const sy = Math.sin(S.yaw), cy = Math.cos(S.yaw);
    if (manual) {
      S.path.length = 0;
      const len = Math.max(1, Math.hypot(fwd, str));
      fwd = Math.max(-1, Math.min(1, fwd)); str = Math.max(-1, Math.min(1, str));
      const f = fwd / len, s = str / len, mag = Math.min(1, Math.hypot(f, s)) || 0;
      const SP = SPEED * speedMul();
      /* forward is (-sin yaw, -cos yaw); right is (cos yaw, -sin yaw) */
      wx = (-sy * f + cy * s); wz = (-cy * f - sy * s);
      const n = Math.hypot(wx, wz) || 1; wx = wx / n * mag * SP; wz = wz / n * mag * SP;
    } else if (S.path.length && !blocked) {
      const g = S.path[0], dx = g.x - S.x, dz = g.z - S.z, d = Math.hypot(dx, dz);
      if (d < 0.1) { S.path.shift(); }
      else {
        const sp = SPEED * speedMul() * Math.min(1, 0.35 + d * 0.9);     /* ease in the last half metre */
        wx = dx / d * sp; wz = dz / d * sp;
      }
    }
    const k = 1 - Math.exp(-dt * ACCEL);
    S.vx += (wx - S.vx) * k; S.vz += (wz - S.vz) * k;
    if (Math.abs(S.vx) + Math.abs(S.vz) > 0.002) {
      const bx = S.x, bz = S.z;
      const p = solid(S.x + S.vx * dt, S.z + S.vz * dt);
      S.x = p[0]; S.z = p[1];
      if (!manual && S.path.length && Math.hypot(S.x - bx, S.z - bz) < Math.hypot(S.vx, S.vz) * dt * 0.15) { S.stuck = (S.stuck || 0) + dt; if (S.stuck > 0.5) { S.path.length = 0; S.stuck = 0; } } else S.stuck = 0;
      S.moved = true;
    }
  }

  /* up and down: only the Outside Realm leaves the floor (canLevitate); indoors this holds the visitor's eye height */
  function vertical(dt, blocked) {
    const quiet = blocked || typing();
    const k = S.keys;
    levStep(S.lev, { jump: !quiet && S.jumpQ, up: !quiet && (!!k[" "] || S.rise), down: !quiet && (!!k.c || !!k.q || S.sink) }, dt, S.realm);
    S.jumpQ = false;
    if (canLevitate(S.realm)) S.y = (S.realmOpt && S.realmOpt.groundY || 0) + LEV.EYE + S.lev.alt;
  }

  function place(cam, blocked) {
    S.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, S.pitch));
    S.yaw = wrap(S.yaw);
    cam.position.set(S.x, S.y, S.z);
    _e.set(S.pitch, S.yaw, 0, "YXZ");
    cam.quaternion.setFromEuler(_e);
    cam.updateMatrixWorld(true);
    ui(blocked);
  }

  /* Movement speed (2026-12-11): the Essence Tracks slider sets 1x..4x (window.CKW_MOVE_SPEED, saved as "ckw-move-speed").
     Scales walking, strafing, click-to-walk and the thumb stick. Turning with Left / Right stays the same. */
  function speedMul() {
    let v = Number(window.CKW_MOVE_SPEED);
    if (!isFinite(v) || v < 1) { try { v = Number(localStorage.getItem("ckw-move-speed")); } catch (e) { v = 1; } }
    if (!isFinite(v)) return 1;
    return Math.max(1, Math.min(4, Math.round(v)));
  }

  function typing() {
    const el = document.activeElement;
    if (!el) return false;
    if (el.id === "move-speed-range") return false;   /* the speed slider never blocks walking keys */
    const tag = el.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable === true;
  }

  /* ---------- keyboard ---------- */
  const MOVE_KEYS = ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"];
  window.addEventListener("keydown", (e) => {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || typing()) return;
    const k = String(e.key || "").toLowerCase();
    /* arrows on the focused speed slider change the speed; they don't walk or turn */
    if (document.activeElement && document.activeElement.id === "move-speed-range" && k.indexOf("arrow") === 0) return;
    if (MOVE_KEYS.indexOf(k) >= 0) {
      if (api.walkBlocked()) return;
      S.keys[k] = true; touch(); S.path.length = 0;
      e.preventDefault();
    } else if (k === " " || k === "c" || k === "q") {
      /* jump / rise / sink: the Outside Realm only. Indoors the floor holds you, and Space keeps its normal page job. */
      if (!canLevitate(S.realm) || api.walkBlocked()) return;
      if (k === " " && !e.repeat) S.jumpQ = true;
      S.keys[k] = true; touch(); e.preventDefault();
    } else if (k === "r" || k === "home") {
      if (S.realm === REALM_OUTSIDE && S.realmOpt && S.realmOpt.home && !api.walkBlocked()) { const h = S.realmOpt.home; S.x = h.x; S.z = h.z; S.yaw = h.yaw; S.pitch = h.pitch || 0; S.vx = S.vz = 0; S.path.length = 0; S.lev = newLevState(); return; }
      if (S.home && !api.walkBlocked()) { S.x = S.home.x; S.z = S.home.z; S.y = S.home.y; S.yaw = S.home.yaw; S.pitch = S.home.pitch; S.vx = S.vz = 0; S.path.length = 0; }
    } else if (k === "m") {
      if (api.walkBlocked()) return;
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      else if (canvas.requestPointerLock) { touch(); try { const r = canvas.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not available */ } }
    } else if (k === "escape") { S.path.length = 0; }
  });
  window.addEventListener("keyup", (e) => { S.keys[String(e.key || "").toLowerCase()] = false; });
  window.addEventListener("blur", () => { S.keys = Object.create(null); S.joy.x = S.joy.y = 0; });
  document.addEventListener("pointerlockchange", () => { S.locked = document.pointerLockElement === canvas; });
  document.addEventListener("mousemove", (e) => {
    if (!S.locked) return;
    S.yaw -= (e.movementX || 0) * LOOK_MOUSE; S.pitch -= (e.movementY || 0) * LOOK_MOUSE;
  });

  /* ---------- pointer: drag to look, tap the floor to walk ---------- */
  let down = null, suppressClick = 0;
  window.addEventListener("pointerdown", (e) => {
    if (e.target !== canvas || (e.button !== undefined && e.button > 0) || S.locked || api.walkBlocked()) return;
    if (api.walkPick(e.clientX, e.clientY)) return;     /* Sage and the door keep their own taps and drags */
    down = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), looking: false, lx: e.clientX, ly: e.clientY, touch: e.pointerType === "touch" };
    window.CKW_WALK_LOOK = true;
  }, true);
  window.addEventListener("pointermove", (e) => {
    if (!down || e.pointerId !== down.id) return;
    if (!down.looking) {
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 6) return;
      down.looking = true; touch(); S.path.length = 0;
    }
    const sens = down.touch ? LOOK_TOUCH : LOOK_MOUSE;
    S.yaw -= (e.clientX - down.lx) * sens; S.pitch -= (e.clientY - down.ly) * sens * 0.8;
    down.lx = e.clientX; down.ly = e.clientY;
  }, true);
  function endPointer(e, cancelled) {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; window.CKW_WALK_LOOK = false;
    if (d.looking) { suppressClick = performance.now(); return; }
    if (cancelled || performance.now() - d.t > 700 || api.walkBlocked()) return;
    walkTo(e.clientX, e.clientY);
  }
  window.addEventListener("pointerup", (e) => endPointer(e, false), true);
  window.addEventListener("pointercancel", (e) => endPointer(e, true), true);
  /* a drag that ends over Sage must not count as a tap on her */
  /* Send-button fix (2026-12-13): this used to swallow the NEXT click anywhere on the page after any look-drag (the flag stayed set when the
     drag's own click never fired), which is why clicking Sage's Send did nothing while Enter worked. Now only the click that ends the drag,
     on the room canvas itself and within 400 ms, is swallowed; the flag always clears. */
  window.addEventListener("click", (e) => { const t = suppressClick; suppressClick = 0; if (t && e.target === canvas && performance.now() - t < 400) { e.stopImmediatePropagation(); e.preventDefault(); } }, true);

  function walkTo(cx, cy) {
    const cam = api.camera();
    const r = canvas.getBoundingClientRect();
    _o.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0.5).unproject(cam);
    _o.sub(cam.position).normalize();
    if (_o.y > -0.02) return;                            /* above the horizon: a wall or the dark, not floor */
    const gy = S.realm === REALM_OUTSIDE && S.realmOpt ? (S.realmOpt.groundY || 0) : 0;
    const t = -(cam.position.y - gy) / _o.y;
    let gx = cam.position.x + _o.x * t, gz = cam.position.z + _o.z * t;
    const dist = Math.hypot(gx - S.x, gz - S.z);
    const HOP = S.realm === REALM_OUTSIDE ? 30 : FLOOR_MAX;
    if (dist > HOP) { gx = S.x + (gx - S.x) / dist * HOP; gz = S.z + (gz - S.z) / dist * HOP; }
    touch();
    obs = obstacles(); obsAt = performance.now();
    const g = solid(gx, gz);
    if (Math.hypot(g[0] - S.x, g[1] - S.z) < 0.15) return;
    S.path = route(S.x, S.z, g[0], g[1]);
    S.stuck = 0;
    ring(cx, cy);
  }

  /* ---------- small on-screen helpers (additive; the existing UI is untouched) ---------- */
  let joy = null, knob = null, lev = null;
  function touch() { S.touched = true; }
  function ring(x, y) {
    if (reduce.matches) return;
    const el = document.createElement("div");
    el.className = "ckw-walk-ring"; el.style.left = x + "px"; el.style.top = y + "px";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }
  function build() {
    /* No movement instructions pop-up (Jacob, 2026-12-11): the controls live in Essence Tracks > Controls. */
    if (!coarse) return;
    joy = document.createElement("div");
    joy.className = "ckw-walk-joy"; joy.setAttribute("aria-hidden", "true");
    knob = document.createElement("div"); knob.className = "ckw-walk-knob"; joy.appendChild(knob);
    document.body.appendChild(joy);
    canvas.style.touchAction = "none";
    let jid = null;
    const set = (e) => {
      const r = joy.getBoundingClientRect(), R = r.width / 2;
      let dx = e.clientX - (r.left + R), dy = e.clientY - (r.top + R);
      const d = Math.hypot(dx, dy), max = R * 0.8;
      if (d > max) { dx = dx / d * max; dy = dy / d * max; }
      knob.style.transform = "translate(" + dx.toFixed(1) + "px," + dy.toFixed(1) + "px)";
      const nx = dx / max, ny = dy / max, m = Math.hypot(nx, ny);
      if (m < 0.15) { S.joy.x = 0; S.joy.y = 0; } else { S.joy.x = nx; S.joy.y = ny; }
    };
    joy.addEventListener("pointerdown", (e) => { jid = e.pointerId; try { joy.setPointerCapture(jid); } catch (err) { /* ignore */ } touch(); S.path.length = 0; set(e); e.preventDefault(); });
    joy.addEventListener("pointermove", (e) => { if (e.pointerId === jid) set(e); });
    const end = (e) => { if (e.pointerId !== jid) return; jid = null; S.joy.x = S.joy.y = 0; knob.style.transform = "translate(0,0)"; };
    joy.addEventListener("pointerup", end); joy.addEventListener("pointercancel", end);
    /* Rise / Sink (Outside Realm only; CSS shows them when body has ckw-outside) */
    lev = document.createElement("div"); lev.className = "ckw-lev";
    const mk = (cls, label, txt, on, off) => {
      const b = document.createElement("button"); b.type = "button"; b.className = "ckw-lev-btn " + cls; b.setAttribute("aria-label", label); b.textContent = txt;
      let id = null;
      b.addEventListener("pointerdown", (e) => { id = e.pointerId; try { b.setPointerCapture(id); } catch (err) { /* ignore */ } touch(); on(); e.preventDefault(); });
      const up = (e) => { if (e.pointerId !== id) return; id = null; off(); };
      b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up);
      b.addEventListener("contextmenu", (e) => e.preventDefault());
      lev.appendChild(b);
    };
    mk("ckw-lev-up", "Rise (jump, then hold to climb)", "▲ Rise", () => { S.jumpQ = true; S.rise = true; }, () => { S.rise = false; });
    mk("ckw-lev-down", "Sink (hold to come down)", "▼ Sink", () => { S.sink = true; }, () => { S.sink = false; });
    document.body.appendChild(lev);
  }
  function ui(blocked) {
    if (joy) joy.classList.toggle("off", blocked || document.body.classList.contains("sage-open"));
    if (lev) lev.classList.toggle("off", blocked || S.realm !== REALM_OUTSIDE || document.body.classList.contains("sage-open"));
  }

  build();
  api.walkHook(pre);
  window.__CKW_WALK = {
    speed: () => speedMul(),
    /* the Outside Realm (outside-realm.js): switch the visitor between the hall floor and the open grounds.
       opt (outside): { solid(x, z, alt) -> [x, z], groundY, home: { x, z, yaw, pitch } }; at: where to stand, { x, z, yaw, pitch } */
    setRealm: (name, opt, at) => {
      if (!S.home) adopt(api.camera());
      touch();
      if (S.realm === REALM_HALL && S.hallY == null) S.hallY = S.y;
      const outside = name === REALM_OUTSIDE;
      const custom = !outside && name !== REALM_HALL && !!(opt && typeof opt.solid === "function");
      S.realm = outside ? REALM_OUTSIDE : (custom ? name : REALM_HALL);
      S.realmOpt = (outside || custom) ? (opt || {}) : null;
      S.lev = newLevState(); S.jumpQ = false; S.rise = S.sink = false; S.vx = S.vz = 0; S.path.length = 0;
      if (S.realm === REALM_HALL && S.hallY != null) S.y = S.hallY;
      if (at) { S.x = at.x; S.z = at.z; if (at.yaw != null) S.yaw = at.yaw; if (at.pitch != null) S.pitch = at.pitch; }
      if (outside || custom) S.y = ((S.realmOpt && S.realmOpt.groundY) || 0) + LEV.EYE;
      document.body.classList.toggle("ckw-outside", outside);
    },
    realm: () => ({ realm: S.realm, alt: +S.lev.alt.toFixed(3), vy: +S.lev.vy.toFixed(3), lev: S.lev.lev, landed: S.lev.landed, y: +S.y.toFixed(3) }),
    /* review/test only: drive the vertical controls without a keyboard */
    levInput: (o) => { o = o || {}; if (o.jump) S.jumpQ = true; if ("up" in o) S.rise = !!o.up; if ("down" in o) S.sink = !!o.down; touch(); },
    state: () => ({ on: S.on, realm: S.realm, alt: +S.lev.alt.toFixed(3), x: +S.x.toFixed(3), z: +S.z.toFixed(3), yaw: +S.yaw.toFixed(3), pitch: +S.pitch.toFixed(3), path: S.path.length, moved: S.moved, locked: S.locked }),
    teleport: (x, z) => { if (!S.home) adopt(api.camera()); touch(); const p = solid(x, z); S.x = p[0]; S.z = p[1]; },
    look: (yaw, pitch) => { if (!S.home) adopt(api.camera()); touch(); S.yaw = +yaw || 0; S.pitch = +pitch || 0; }, /* review/debug: aim the view */
    walkTo
  };
}

if (window.__CKW_SAGE3D) boot(); else window.addEventListener("ckw:sage3d-ready", boot, { once: true });
