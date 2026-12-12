/* Walking in the Webverse (2026-12-09). A visitor can walk the Library room.
   Desktop: W A S D or Up / Down walk, A / D strafe, Left / Right arrows turn, drag on the room to look,
   click the floor to walk there, M for full mouse-look (Esc lets go), R or Home to go back to where you started.
   Phones and tablets: a thumb stick at bottom left walks, one-finger drag on the room looks, tap the floor to walk there.
   Walls, the round table, the chair, the bookcases and Sage herself stop you (you slide along them): the shared physics layer
   (base/physics.js, round 2) holds the solids, the same ones Sage keeps clear of. Slow, steady pace. Natural-feel pass (2026-12-11): eased look and arrow-turn, weighty accel / clean stop, sliding along solids, and a small walking head-bob (off for reduced motion). Nothing here touches the login, Essence Tracks,
   Sage chat or the clover button, and it stands down while the study, a tour or the snow globe is on screen.
   Plain module, same-origin only (CSP script-src 'self'). It drives the camera through one hook that sage-3d.js calls just
   before each frame is drawn, so there is no second render loop. */
import * as THREE from "./vendor/three.module.min.js";
import PHYS from "./physics.js?v=1";

const SPEED = 1.5;          /* metres per second, a calm stroll */
const ACCEL = 10, DECEL = 14; /* how fast speed eases in (a little weight) and out (a clean stop); higher = snappier */
const LOOK_EASE = 16;       /* how fast a mouse / touch look catches up with the hand (1/s): damped, never a snap */
const TURN_RAMP = 9;        /* how fast the arrow-key turn ramps up and down (1/s): no on / off angular snap */
const BOB_Y = 0.032, BOB_X = 0.014, STRIDE = 0.78; /* walking head-bob: vertical and sideways metres, and metres per full left+right stride */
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

  const S = { on: false, x: 0, z: 0, y: 1.7, yaw: 0, pitch: 0, vx: 0, vz: 0, dyaw: 0, dpitch: 0, turnV: 0, bobPh: 0, bobAmp: 0, bobY: 0, bobX: 0, home: null, path: [], keys: Object.create(null), joy: { x: 0, y: 0 }, locked: false, moved: false };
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
  const outerR = () => WALL_R - 0.6;           /* 5.0 m from the middle: a hand clear of the stone and the bookcases */
  let obs = null, obsAt = 0;
  /* the visitor's body: a 0.3 m circle from knee to head height */
  const physReady = () => !!PHYS.get("table");
  function solid(x, z) {
    if (physReady()) {
      const R = Math.max(outerR(), S.limit || 0); let r = Math.hypot(x, z);
      if (r > R) { x *= R / r; z *= R / r; }
      const q = PHYS.resolve(x, z, BODY, 0.3, 1.8, ["visitor"]);
      r = Math.hypot(q[0], q[1]); if (r > R) { q[0] *= R / r; q[1] *= R / r; }
      return q;
    }
    const t = performance.now();
    if (!obs || t - obsAt > 2000) { obs = obstacles(); obsAt = t; }
    const R = Math.max(outerR(), S.limit || 0);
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
    for (let i = 0; i < steps; i++) step(real / steps, blocked);
    place(cam, blocked);
  }

  function step(dt, blocked) {
    let fwd = 0, str = 0, turnIn = 0;
    if (!blocked && !typing()) {
      const k = S.keys;
      if (k.w || k.arrowup) fwd += 1;
      if (k.s || k.arrowdown) fwd -= 1;
      if (k.d) str += 1;
      if (k.a) str -= 1;
      turnIn = (k.arrowleft ? 1 : 0) - (k.arrowright ? 1 : 0);
      fwd += -S.joy.y; str += S.joy.x;
    }
    /* turning eases up to speed and back down (about 0.3 s each way) instead of switching on and off */
    S.turnV += (turnIn * TURN_KEYS - S.turnV) * (1 - Math.exp(-dt * TURN_RAMP));
    if (Math.abs(S.turnV) < 0.002 && !turnIn) S.turnV = 0;
    S.yaw += S.turnV * dt;
    /* mouse / touch look: the hand moves a target, the view follows it with a short, damped ease */
    { const kk = 1 - Math.exp(-dt * LOOK_EASE), ty = S.dyaw * kk, tp = S.dpitch * kk; S.yaw += ty; S.dyaw -= ty; S.pitch += tp; S.dpitch -= tp; }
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
    const accelling = Math.hypot(wx, wz) > Math.hypot(S.vx, S.vz);
    const k = 1 - Math.exp(-dt * (accelling ? ACCEL : DECEL));
    S.vx += (wx - S.vx) * k; S.vz += (wz - S.vz) * k;
    if (Math.abs(S.vx) + Math.abs(S.vz) > 0.002) {
      const bx = S.x, bz = S.z;
      const p = solid(S.x + S.vx * dt, S.z + S.vz * dt);
      S.x = p[0]; S.z = p[1];
      /* slide, don't grind: whatever the wall or table took away is taken out of the velocity too, so you glide along it without pushing into it */
      { const ax = (p[0] - bx) / dt, az = (p[1] - bz) / dt;
        if (Math.hypot(ax, az) < Math.hypot(S.vx, S.vz) * 0.97) { S.vx += (ax - S.vx) * 0.6; S.vz += (az - S.vz) * 0.6; } }
      if (!manual && S.path.length && Math.hypot(S.x - bx, S.z - bz) < Math.hypot(S.vx, S.vz) * dt * 0.15) { S.stuck = (S.stuck || 0) + dt; if (S.stuck > 0.5) { S.path.length = 0; S.stuck = 0; } } else S.stuck = 0;
      S.moved = true;
    }
    /* head-bob: the phase follows real ground covered (so it never skates), the amount follows speed and fades to nothing when you stop */
    { const sp = Math.hypot(S.vx, S.vz), want = reduce.matches ? 0 : Math.min(1, sp / (SPEED * 0.8));
      S.bobAmp += (want - S.bobAmp) * (1 - Math.exp(-dt * (want > S.bobAmp ? 6 : 9)));
      if (S.bobAmp < 0.002 && want === 0) { S.bobAmp = 0; S.bobPh = 0; }
      S.bobPh += sp * dt / STRIDE * Math.PI * 2;
      /* two vertical dips per full stride, one sideways sway; a hair of a rise-and-fall that follows the footfall */
      const sc = Math.min(1.35, 0.7 + 0.3 * speedMul());
      S.bobY = -Math.abs(Math.sin(S.bobPh * 0.5)) * BOB_Y * S.bobAmp * sc + BOB_Y * 0.5 * S.bobAmp * sc;
      S.bobX = Math.sin(S.bobPh * 0.5) * BOB_X * S.bobAmp * sc; }
  }

  function place(cam, blocked) {
    S.pitch = Math.max(-PITCH_MAX, Math.min(PITCH_MAX, S.pitch));
    S.yaw = wrap(S.yaw);
    cam.position.set(S.x + Math.cos(S.yaw) * S.bobX, S.y + S.bobY, S.z - Math.sin(S.yaw) * S.bobX);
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
    } else if (k === "r" || k === "home") {
      if (S.home && !api.walkBlocked()) { S.x = S.home.x; S.z = S.home.z; S.y = S.home.y; S.yaw = S.home.yaw; S.pitch = S.home.pitch; S.vx = S.vz = 0; S.dyaw = S.dpitch = S.turnV = 0; S.path.length = 0; }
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
    S.dyaw -= (e.movementX || 0) * LOOK_MOUSE; S.dpitch -= (e.movementY || 0) * LOOK_MOUSE;
  });

  /* ---------- pointer: drag to look, tap the floor to walk ---------- */
  let down = null, suppressClick = false;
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
    S.dyaw -= (e.clientX - down.lx) * sens; S.dpitch -= (e.clientY - down.ly) * sens * 0.8;
    down.lx = e.clientX; down.ly = e.clientY;
  }, true);
  function endPointer(e, cancelled) {
    if (!down || e.pointerId !== down.id) return;
    const d = down; down = null; window.CKW_WALK_LOOK = false;
    if (d.looking) { suppressClick = true; return; }
    if (cancelled || performance.now() - d.t > 700 || api.walkBlocked()) return;
    walkTo(e.clientX, e.clientY);
  }
  window.addEventListener("pointerup", (e) => endPointer(e, false), true);
  window.addEventListener("pointercancel", (e) => endPointer(e, true), true);
  /* a drag that ends over Sage must not count as a tap on her */
  window.addEventListener("click", (e) => { if (suppressClick) { suppressClick = false; e.stopImmediatePropagation(); e.preventDefault(); } }, true);

  function walkTo(cx, cy) {
    const cam = api.camera();
    const r = canvas.getBoundingClientRect();
    _o.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1, 0.5).unproject(cam);
    _o.sub(cam.position).normalize();
    if (_o.y > -0.02) return;                            /* above the horizon: a wall or the dark, not floor */
    const t = -cam.position.y / _o.y;
    let gx = cam.position.x + _o.x * t, gz = cam.position.z + _o.z * t;
    const dist = Math.hypot(gx - S.x, gz - S.z);
    if (dist > FLOOR_MAX) { gx = S.x + (gx - S.x) / dist * FLOOR_MAX; gz = S.z + (gz - S.z) / dist * FLOOR_MAX; }
    touch();
    obs = obstacles(); obsAt = performance.now();
    const g = solid(gx, gz);
    if (Math.hypot(g[0] - S.x, g[1] - S.z) < 0.15) return;
    S.path = route(S.x, S.z, g[0], g[1]);
    S.stuck = 0;
    ring(cx, cy);
  }

  /* ---------- small on-screen helpers (additive; the existing UI is untouched) ---------- */
  let hint = null, joy = null, knob = null, hintDone = false;
  function touch() { S.touched = true; if (!hintDone) { hintDone = true; if (hint) hint.classList.remove("show"); } }
  function ring(x, y) {
    if (reduce.matches) return;
    const el = document.createElement("div");
    el.className = "ckw-walk-ring"; el.style.left = x + "px"; el.style.top = y + "px";
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 700);
  }
  function build() {
    hint = document.createElement("div");
    hint.className = "ckw-walk-hint"; hint.setAttribute("aria-hidden", "true");
    hint.textContent = coarse ? "Left thumb to walk. Drag to look. Tap the floor to go there." : "W A S D to walk. Drag to look. Click the floor to go there.";
    document.body.appendChild(hint);
    requestAnimationFrame(() => hint.classList.add("show"));
    setTimeout(() => { if (hint) hint.classList.remove("show"); }, 9000);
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
  }
  function ui(blocked) {
    if (joy) joy.classList.toggle("off", blocked || document.body.classList.contains("sage-open"));
  }

  build();
  api.walkHook(pre);
  window.__CKW_WALK = {
    speed: () => speedMul(),
    state: () => ({ on: S.on, x: +S.x.toFixed(3), z: +S.z.toFixed(3), yaw: +S.yaw.toFixed(3), pitch: +S.pitch.toFixed(3), path: S.path.length, moved: S.moved, locked: S.locked, eye: +(S.y + S.bobY).toFixed(4), bob: +S.bobAmp.toFixed(3), turnV: +S.turnV.toFixed(3), v: +Math.hypot(S.vx, S.vz).toFixed(3) }),
    teleport: (x, z) => { if (!S.home) adopt(api.camera()); touch(); const p = solid(x, z); S.x = p[0]; S.z = p[1]; },
    look: (yaw, pitch) => { if (!S.home) adopt(api.camera()); touch(); S.yaw = +yaw || 0; S.pitch = +pitch || 0; S.dyaw = S.dpitch = S.turnV = 0; }, /* review/debug: aim the view */
    walkTo
  };
}

if (window.__CKW_SAGE3D) boot(); else window.addEventListener("ckw:sage3d-ready", boot, { once: true });
