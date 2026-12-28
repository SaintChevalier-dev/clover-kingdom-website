/* Sage's hall: the room around the round table, so she stands in a place, not a void.
   Everything is procedural (canvas textures, primitive geometry): no image files, no text, no faces.
   - A curved ashlar stone wall behind the table, fading into the dark vault above.
   - Tall pointed-arch windows letting in cool moonlight (the same direction as the moon rim light).
   - A crimson banner with the black five-leaf stemless clover embroidered on it; gold only on the trim.
   - Two wall candles flanking the banner, with flickering flames and warm light pools on the stone.
   No new lights are added (the pools are additive glow cards), so phones keep their frame rate.
   - Lived in: bookcases in the recesses (spines only), a rug under the round table, a moonlight shaft across the floor.
   - The passage: a door in the right recess, beyond the round table, into a dim next room. It opens (event "ckw:passage")
     for a signed-in visitor who has asked Sage what comes next; everyone else sees the same closed door.
   ?hall=0 hides the hall; ?props=0 keeps the bare hall (no furniture) for comparison. */
import * as THREE from "./vendor/three.module.min.js";
import { makeShelves } from "./sage-shelves.js?v=8";
import { makeBoard } from "./sage-board.js?v=6";
import { makeUniversePortal } from "./sage-universe.js?v=5";
import { makeAgenticCalendar } from "./sage-calendar.js?v=7";
import { makeClock } from "./sage-clock.js?v=2";
import { roomSet, PBR_OFF } from "./room-tex.js?v=1";

function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Ashlar blocks: 8 courses per tile, about 4 blocks per course, warm grey limestone with dark mortar. */
function stoneTex(size) {
  return canvasTex(size, size, (g, w, h) => {
    g.fillStyle = "#1a1714"; g.fillRect(0, 0, w, h);
    const rows = 8, rh = h / rows, gap = Math.max(1, w / 256);
    let n = 0;
    for (let r = 0; r < rows; r++) {
      let x = -(r % 2 ? 0.5 : 0) * (w / 4) - hn(r * 9.1) * (w / 16);
      while (x < w) {
        const bw = (w / 4) * (0.8 + hn(++n * 3.7) * 0.45);
        const s = 92 + Math.floor(hn(n * 7.3) * 38), warm = 6 + Math.floor(hn(n * 2.9) * 8);
        g.fillStyle = `rgb(${s + warm},${s + Math.floor(warm * 0.6)},${s - 4})`;
        g.fillRect(x + gap, r * rh + gap, bw - gap * 2, rh - gap * 2);
        /* worn top edge light, shadowed bottom edge */
        g.fillStyle = "rgba(255,240,215,0.07)"; g.fillRect(x + gap, r * rh + gap, bw - gap * 2, gap * 2);
        g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(x + gap, r * rh + rh - gap * 3, bw - gap * 2, gap * 2);
        x += bw;
      }
    }
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const k = (hn(i * 0.13) - 0.5) * 22; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
    g.putImageData(img, 0, 0);
  });
}

function glowTex() {
  return canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)");
    gr.addColorStop(0.25, "rgba(255,255,255,0.45)");
    gr.addColorStop(0.6, "rgba(255,255,255,0.1)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, false);
}

/* Moonlit leaded glass: cool gradient, diamond lattice, one mullion and a transom. Drawn in the arch's own 0..1 box. */
function glassTex(w, h) {
  return canvasTex(w, h, (g) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "#b9cbe8"); gr.addColorStop(0.45, "#6f86b4"); gr.addColorStop(1, "#24304c");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(16,18,26,0.85)"; g.lineWidth = Math.max(1, w / 128);
    const step = w / 5;
    for (let k = -h; k < w + h; k += step) {
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h * 0.5, h); g.stroke();
      g.beginPath(); g.moveTo(k, 0); g.lineTo(k - h * 0.5, h); g.stroke();
    }
    g.fillStyle = "#14161c";
    g.fillRect(w / 2 - w * 0.03, 0, w * 0.06, h);
    g.fillRect(0, h * 0.42, w, h * 0.025);
  });
}

/* One heart leaf of the official crest: notch outward, point toward the centre (canvas coordinates, centre at 0,0, up = -y). */
function heartPath(g, cx, cy, ang, size) {
  g.save(); g.translate(cx, cy); g.rotate(ang);
  g.beginPath();
  for (let i = 0; i <= 64; i++) {
    const t = (i / 64) * Math.PI * 2;
    const x = 16 * Math.pow(Math.sin(t), 3);
    const y = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
    /* heart notch at y=+5 (top), point at y=-17 (bottom): put the point near the centre, notch outward (-y on canvas) */
    const px = x * size / 17, py = -(y + 17) * size / 17 - size * 0.32; /* pushed out from the centre so each leaf keeps its own heart shape */
    i ? g.lineTo(px, py) : g.moveTo(px, py);
  }
  g.closePath(); g.restore();
}

function bannerTex(w, h) {
  return canvasTex(w, h, (g) => {
    const tail = h * 0.86, notch = h * 0.76, inset = w * 0.06;
    const shape = (pad) => {
      g.beginPath();
      g.moveTo(pad, pad); g.lineTo(w - pad, pad); g.lineTo(w - pad, h - pad * 1.2);
      g.lineTo(w / 2, notch + pad * 0.6); g.lineTo(pad, h - pad * 1.2); g.closePath();
    };
    /* crimson cloth with soft vertical folds */
    shape(0);
    const gr = g.createLinearGradient(0, 0, w, 0);
    for (let k = 0; k <= 6; k++) gr.addColorStop(k / 6, k % 2 ? "#8e1218" : "#6a0c11");
    g.fillStyle = gr; g.fill();
    const vg = g.createLinearGradient(0, 0, 0, h);
    vg.addColorStop(0, "rgba(0,0,0,0.25)"); vg.addColorStop(0.3, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.3)");
    g.fillStyle = vg; g.fill();
    /* gold trim: border cord and top hem */
    g.strokeStyle = "#c9a44c"; g.lineWidth = w * 0.022; shape(inset); g.stroke();
    g.lineWidth = w * 0.008; g.strokeStyle = "#e3c27a"; shape(inset * 1.6); g.stroke();
    g.fillStyle = "#b8923f"; g.fillRect(0, 0, w, h * 0.035);
    /* the five-leaf stemless clover, black embroidery (satin sheen + stitch edge) */
    const cx = w / 2, cy = h * 0.4, leaf = w * 0.135;
    for (let k = 0; k < 5; k++) {
      heartPath(g, cx, cy, (k * 2 * Math.PI) / 5, leaf);
      g.fillStyle = "#0c0b0c"; g.fill();
      g.lineWidth = w * 0.006; g.strokeStyle = "rgba(70,62,60,0.9)"; g.setLineDash([w * 0.012, w * 0.008]); g.stroke(); g.setLineDash([]);
    }
    g.beginPath(); g.arc(cx, cy, leaf * 0.34, 0, Math.PI * 2); g.fillStyle = "#0c0b0c"; g.fill();
    /* weave grain */
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const k = (((i >> 2) % w) % 2 ? 6 : -6) + (hn(i * 0.71) - 0.5) * 10; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
    g.putImageData(img, 0, 0);
  });
}

/* Pointed (lancet) arch outline, width aw, total height ah, base at y=0. */
function lancet(aw, ah) {
  const s = new THREE.Shape(), r = aw * 0.95, spring = ah - Math.sqrt(r * r - (r - aw / 2) ** 2);
  s.moveTo(-aw / 2, 0); s.lineTo(aw / 2, 0); s.lineTo(aw / 2, spring);
  s.absarc(aw / 2 - r, spring, r, 0, Math.acos((r - aw / 2) / r), false);
  s.absarc(-aw / 2 + r, spring, r, Math.PI - Math.acos((r - aw / 2) / r), Math.PI, false);
  s.lineTo(-aw / 2, 0);
  return s;
}

function boxUV(geo) {
  geo.computeBoundingBox();
  const b = geo.boundingBox, p = geo.attributes.position, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { uv[i * 2] = (p.getX(i) - b.min.x) / (b.max.x - b.min.x); uv[i * 2 + 1] = (p.getY(i) - b.min.y) / (b.max.y - b.min.y); }
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geo;
}

/* Place a +Z-facing object on the wall circle at angle th (three.js cylinder convention: x = r sin th, z = r cos th). */
function onWall(o, R, th, y) { o.position.set(R * Math.sin(th), y, R * Math.cos(th)); o.rotation.y = th + Math.PI; return o; }

export function makeHall(opts = {}) {
  const LITE = !!opts.lite;
  const hall = new THREE.Group();
  hall.name = "SageHall";
  const R = 5.6, H = 6.5, SPAN = Math.PI; /* full circular enclosure */
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* --- stone wall, lit by vertex colour: dark at the foot, brightest at eye level, lost in the vault above, dimmer at the sides --- */
  const wallGeo = new THREE.CylinderGeometry(R, R, H, LITE ? 28 : 56, 10, true, Math.PI - SPAN, SPAN * 2);
  const wp = wallGeo.attributes.position, col = new Float32Array(wp.count * 3);
  const ss = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  for (let i = 0; i < wp.count; i++) {
    const y = wp.getY(i) + H / 2, side = Math.abs(Math.atan2(wp.getX(i), wp.getZ(i)));
    const ang = Math.PI - side;
    let f = 0.42 + 0.58 * ss(0, 1.2, y);
    f *= 1 - 0.92 * ss(2.6, 6.2, y);
    f *= 1 - 0.55 * ss(0.8, SPAN, ang);
    f *= LITE ? 0.17 : 1; /* phones draw the wall unlit (MeshBasic), so the vertex colour is the whole light: keep it dim */
    col[i * 3] = f; col[i * 3 + 1] = f * 0.97; col[i * 3 + 2] = f * 0.95;
  }
  wallGeo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const sTex = stoneTex(LITE ? 128 : 512); /* phones: 128 px tile (a quarter of the texels of 256) */
  sTex.wrapS = sTex.wrapT = THREE.RepeatWrapping;
  sTex.repeat.set((R * SPAN * 2) / 3, H / 3); /* 3 m tile: 0.375 m courses */
  /* phones: unlit stone with the light baked into the vertex colour (cheaper per pixel on a wall that fills the screen) */
  const Mat = LITE ? THREE.MeshBasicMaterial : THREE.MeshLambertMaterial;
  /* the passage: a lancet hole cut in the wall by an alpha map (its own UVs, not the stone repeat) */
  const PASS_A = -0.53, PASS_W = 1.25, PASS_H = 2.7;
  const holeTex = canvasTex(2048, 512, (g, w, h) => {
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    const u = (Math.PI + PASS_A - (Math.PI - SPAN)) / (2 * SPAN), pw = (PASS_W / (R * 2 * SPAN)) * w, ph = (PASS_H / H) * h;
    const cx = u * w, r = pw * 0.95, spring = ph - Math.sqrt(r * r - (r - pw / 2) ** 2);
    g.fillStyle = "#000"; g.beginPath();
    g.moveTo(cx - pw / 2, h); g.lineTo(cx - pw / 2, h - spring);
    g.quadraticCurveTo(cx - pw / 2, h - ph * 0.97, cx, h - ph); g.quadraticCurveTo(cx + pw / 2, h - ph * 0.97, cx + pw / 2, h - spring);
    g.lineTo(cx + pw / 2, h); g.closePath(); g.fill();
  }, false);
  /* Round 2: photo-scanned CC0 ashlar (Poly Haven "Medieval Blocks 03", ~2 m tile). Desktop: lit PBR (colour, normal, AO, roughness), so
     the candles and the key light rake across real block relief. Phones: its 512 px colour map, unlit, light baked in the vertex colour. */
  const PBR = !PBR_OFF, WREP = [(R * SPAN * 2) / 2.2, H / 2.2];
  const wallMat = !PBR ? new Mat({ map: sTex, alphaMap: holeTex, alphaTest: 0.5, vertexColors: true, side: THREE.BackSide })
    : LITE ? new THREE.MeshBasicMaterial(Object.assign(roomSet("wall", true, WREP), { color: 0xd8d0c4, alphaMap: holeTex, alphaTest: 0.5, vertexColors: true, side: THREE.BackSide }))
    : new THREE.MeshStandardMaterial(Object.assign(roomSet("wall", false, WREP), { color: 0xcfc6b8, roughness: 1, metalness: 0, envMapIntensity: 0.35, alphaMap: holeTex, alphaTest: 0.5, vertexColors: true, side: THREE.BackSide }));
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.y = H / 2;
  wall.receiveShadow = !LITE;
  hall.add(wall);

  /* --- pilasters between the windows (one instanced draw) --- */
  const PIL = [-1.42, -0.8, -0.27, 0.27, 0.8, 1.42];
  const pilMat = new Mat({ color: LITE ? 0x2a2622 : 0x6e665b });
  const pilGeo = new THREE.BoxGeometry(0.36, 5.2, 0.22);
  const pil = new THREE.InstancedMesh(pilGeo, pilMat, PIL.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), one = new THREE.Vector3(1, 1, 1);
  PIL.forEach((a, i) => {
    const th = Math.PI + a;
    e.set(0, th + Math.PI, 0); q.setFromEuler(e);
    m4.compose(new THREE.Vector3((R - 0.1) * Math.sin(th), 2.6, (R - 0.1) * Math.cos(th)), q, one);
    pil.setMatrixAt(i, m4);
  });
  hall.add(pil);

  /* --- lancet windows: stone surround + moonlit leaded glass + a faint cool spill on the stone --- */
  const WIN = [0.53]; /* the right recess (-0.53) is the passage to the next room; the outer recesses hold tall bookcases */
  const glow = glowTex();
  const frameGeo = boxUV(new THREE.ShapeGeometry(lancet(1.24, 2.9), LITE ? 3 : 8));
  const glassGeo = boxUV(new THREE.ShapeGeometry(lancet(0.94, 2.62), LITE ? 3 : 8));
  const frameMat = new Mat({ color: LITE ? 0x3a352e : 0x8a8174 });
  const glassMat = new THREE.MeshBasicMaterial({ map: glassTex(LITE ? 128 : 256, LITE ? 256 : 512), color: 0x7884a0 });
  const spillMat = new THREE.MeshBasicMaterial({ map: glow, color: 0x5d78b0, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false });
  const cardGeo = new THREE.PlaneGeometry(1, 1);
  WIN.forEach((a) => {
    const th = Math.PI + a;
    hall.add(onWall(new THREE.Mesh(frameGeo, frameMat), R - 0.02, th, 0.75));
    hall.add(onWall(new THREE.Mesh(glassGeo, glassMat), R - 0.04, th, 0.89));
    if (!LITE) { const sp = onWall(new THREE.Mesh(cardGeo, spillMat), R - 0.06, th, 2.4); sp.scale.set(2.6, 4.4, 1); hall.add(sp); } /* no cool spill cards on phones (overdraw) */
  });

  /* --- the banner: crimson, gold trim, black five-leaf clover; hangs from a brass rod, with a gentle cloth fold --- */
  const BW = 0.95, BH = 1.9; /* top at ~3.15 m so the crest sits inside the desktop frame */
  const bGeo = new THREE.PlaneGeometry(BW, BH, 12, 1);
  const bp = bGeo.attributes.position;
  for (let i = 0; i < bp.count; i++) bp.setZ(i, Math.sin((bp.getX(i) / BW) * Math.PI * 3) * 0.025);
  bGeo.computeVertexNormals();
  const bTex = bannerTex(LITE ? 256 : 512, LITE ? 512 : 1024);
  /* the candles light the cloth: a little of its own colour as emissive so the crest reads in the dim hall */
  const bMat = new THREE.MeshLambertMaterial({ map: bTex, emissiveMap: bTex, emissive: 0xffffff, emissiveIntensity: LITE ? 0.42 : 0.26, alphaTest: 0.5, side: THREE.DoubleSide });
  const banner = onWall(new THREE.Mesh(bGeo, bMat), R - 0.2, Math.PI, 2.2);
  hall.add(banner);
  const rod = onWall(new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, BW + 0.3, 10), new THREE.MeshLambertMaterial({ color: 0xb08a3c, emissive: 0x2a1c06 })), R - 0.2, Math.PI, 2.2 + BH / 2 + 0.02);
  rod.rotateZ(Math.PI / 2);
  hall.add(rod);

  /* --- two wall candles flanking the banner: iron bracket, ivory candle, flickering flame, warm pool on the stone --- */
  const ironMat = new THREE.MeshLambertMaterial({ color: 0x1d1a17 });
  const waxMat = new THREE.MeshLambertMaterial({ color: 0xe9dcc0, emissive: 0x3a2a12 });
  const flameMat = new THREE.SpriteMaterial({ map: glow, color: 0xffc46e, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const coreMat = new THREE.SpriteMaterial({ map: glow, color: 0xfff1cf, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
  const poolMat = new THREE.MeshBasicMaterial({ map: glow, color: 0xff9f45, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false });
  const flickers = [];
  [-0.27, 0.27].forEach((a, k) => {
    const th = Math.PI + a, y = 1.75;
    const g = new THREE.Group();
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.32), ironMat); arm.position.set(0, 0, 0.16); g.add(arm);
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.03), ironMat); plate.position.set(0, 0.02, 0.0); g.add(plate);
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.035, 0.05, 12), ironMat); cup.position.set(0, 0.03, 0.32); g.add(cup);
    const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.2, 10), waxMat); candle.position.set(0, 0.15, 0.32); g.add(candle);
    const flame = new THREE.Sprite(flameMat); flame.scale.set(0.09, 0.17, 1); flame.position.set(0, 0.31, 0.32); g.add(flame);
    const core = new THREE.Sprite(coreMat); core.scale.set(0.035, 0.07, 1); core.position.set(0, 0.29, 0.32); g.add(core);
    onWall(g, R - 0.12, th, y);
    hall.add(g);
    const pool = onWall(new THREE.Mesh(cardGeo, poolMat.clone()), R - 0.07, th, y + 0.35); pool.scale.set(2.1, 2.4, 1); hall.add(pool);
    /* desktop (PBR): a real warm point light at the flame, so the stone relief, the banner and the room pick up moving candlelight */
    let light = null;
    if (!LITE && PBR) { light = new THREE.PointLight(0xff9a48, 1.5, 5.0, 2); light.name = "CandleLight"; light.position.set(0, 0.33, 0.36); g.add(light); }
    flickers.push({ flame, core, pool, light, seed: k * 3.7 });
  });
  if (!reduce) {
    const t0 = performance.now();
    const f0 = flickers[0];
    f0.flame.onBeforeRender = () => {
      const t = (performance.now() - t0) / 1000;
      flickers.forEach((f) => {
        const s = 1 + 0.09 * Math.sin(t * 11.3 + f.seed) + 0.05 * Math.sin(t * 23.1 + f.seed * 2) + 0.04 * Math.sin(t * 3.1 + f.seed);
        f.flame.scale.set(0.09 * (1.5 - 0.5 * s), 0.17 * s, 1);
        f.core.scale.set(0.035, 0.07 * s, 1);
        f.pool.material.opacity = 0.44 + 0.08 * (s - 1) * 4;
        if (f.light) f.light.intensity = 1.5 * (0.8 + 0.2 * s + 0.06 * Math.sin(t * 7.7 + f.seed * 3));
      });
    };
  }

  /* Draw the hall after Sage, the table and the floor: the depth test then skips every wall pixel they already cover
     (the wall is the biggest surface on screen; drawn first, it would be shaded and then painted over). */
  hall.add(makePassage(R, LITE, Mat, glow, sTex, PASS_A, PASS_W, PASS_H, reduce));
  const furniture = makeFurniture(R, LITE, Mat, glow);
  if (!LITE && PBR) hall.add(makeMoonBeam(R, reduce));
  if (opts.props === false) furniture.visible = false;
  hall.add(furniture);
  hall.userData.calendar = furniture.userData.calendar || null; /* THE AGENTIC CALENDAR API (sage-calendar.js): sage-3d.js raycasts it for tap-to-open and tours to it */
  hall.userData.universe = furniture.userData.universe || null; /* THE UNIVERSE portal API (sage-universe.js): sage-3d.js raycasts it for click-to-open */
  hall.userData.library = furniture.userData.library; /* (the old Library-source-shelf API, userData.shelves, was lost with the hall rewrite: its callers now see null instead of throwing) */
  hall.traverse((o) => { if ((o.isMesh || o.isSprite) && o.renderOrder !== 2) o.renderOrder = 1; });
  if (opts.hidden) hall.visible = false;
  return hall;
}

/* Leather spine: a light base (the instance colour tints it) with two raised ribs and thin tooling lines. No lettering. */
function spineTex() {
  return canvasTex(32, 128, (g, w, h) => {
    g.fillStyle = "#d8d2c8"; g.fillRect(0, 0, w, h);
    [0.14, 0.86].forEach((y) => { g.fillStyle = "#a89c86"; g.fillRect(0, h * y - 3, w, 6); g.fillStyle = "#f2e2b0"; g.fillRect(0, h * y - 5, w, 1); g.fillRect(0, h * y + 4, w, 1); });
    [0.32, 0.5, 0.68].forEach((y) => { g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0, h * y, w, 3); g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(0, h * y - 1, w, 1); });
    const sh = g.createLinearGradient(0, 0, w, 0); sh.addColorStop(0, "rgba(0,0,0,0.35)"); sh.addColorStop(0.5, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.35)");
    g.fillStyle = sh; g.fillRect(0, 0, w, h);
  });
}

/* Round rug: worn crimson border with a diamond band, indigo field, a geometric eight-point medallion. No text, no faces. */
function rugTex(size) {
  return canvasTex(size, size, (g, w) => {
    const c = w / 2, R = w / 2;
    const ring = (r, col) => { g.beginPath(); g.arc(c, c, r, 0, Math.PI * 2); g.fillStyle = col; g.fill(); };
    ring(R, "#2e100c"); ring(R * 0.97, "#6e5a30"); ring(R * 0.95, "#43140f"); ring(R * 0.8, "#6e5a30"); ring(R * 0.785, "#141826");
    /* diamond band in the border */
    const n = 36;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2, rm = R * 0.875, d = R * 0.06;
      g.save(); g.translate(c + Math.cos(a) * rm, c + Math.sin(a) * rm); g.rotate(a);
      g.beginPath(); g.moveTo(-d, 0); g.lineTo(0, -d * 0.8); g.lineTo(d, 0); g.lineTo(0, d * 0.8); g.closePath();
      g.fillStyle = k % 2 ? "#75603a" : "#1e130d"; g.fill(); g.restore();
    }
    /* field lattice */
    g.save(); g.beginPath(); g.arc(c, c, R * 0.78, 0, Math.PI * 2); g.clip();
    g.strokeStyle = "rgba(110,100,130,0.16)"; g.lineWidth = Math.max(1, w / 256);
    for (let k = -w; k < w * 2; k += w / 14) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + w, w); g.stroke(); g.beginPath(); g.moveTo(k, 0); g.lineTo(k - w, w); g.stroke(); }
    g.restore();
    /* medallion */
    g.save(); g.translate(c, c);
    for (let k = 0; k < 8; k++) {
      g.rotate(Math.PI / 4);
      g.beginPath(); g.moveTo(0, 0); g.lineTo(R * 0.18, -R * 0.04); g.lineTo(0, -R * 0.32); g.lineTo(-R * 0.18, -R * 0.04); g.closePath();
      g.fillStyle = k % 2 ? "#6e5a30" : "#2a2438"; g.fill();
    }
    g.beginPath(); g.arc(0, 0, R * 0.12, 0, Math.PI * 2); g.fillStyle = "#6e5a30"; g.fill();
    g.restore();
  });
}

/* Moonlight on the floor: the window's lancet shape with its mullion, transom and lattice as soft shadow lines. */
function moonShaftTex() {
  return canvasTex(256, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, "rgba(185,203,232,0.35)"); gr.addColorStop(1, "rgba(36,48,76,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(16,18,26,0.4)"; g.lineWidth = 2;
    g.beginPath(); g.moveTo(w / 2, 0); g.lineTo(w / 2, h); g.stroke();
    g.beginPath(); g.moveTo(0, h * 0.42); g.lineTo(w, h * 0.42); g.stroke();
  }, false);
}

/* Round 2, desktop only: a cheap volumetric moonbeam. Three crossed additive quads along the line the moon rim light travels (from the
   back-left lancet down to the floor behind the table), soft across and fading toward the floor, a lancet-shaped pool where it lands,
   and ~90 dust motes drifting slowly inside it. Ambient motion only; 3 quads + 1 card + 1 point cloud, no post-processing. */
function makeMoonBeam(R, reduce) {
  const g = new THREE.Group(); g.name = "MoonBeam";
  const th = Math.PI + 0.53, top = new THREE.Vector3((R - 0.1) * Math.sin(th), 2.25, (R - 0.1) * Math.cos(th));
  const dir = new THREE.Vector3(3.5, -3.2, 3.5).normalize();
  const len = top.y / -dir.y, end = top.clone().addScaledVector(dir, len), mid = top.clone().lerp(end, 0.5);
  const beamTex = canvasTex(64, 256, (c, w, h) => {
    const img = c.createImageData(w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w - 0.5, v = y / h;                                   /* v: 0 at the window, 1 at the floor */
      const across = Math.exp(-(u * u) / 0.045), along = Math.pow(1 - v, 1.3) * Math.min(1, v * 8 + 0.2);
      const streak = 0.75 + 0.25 * Math.sin(u * 38 + Math.sin(u * 11) * 2);      /* faint lattice streaks */
      const a = across * along * streak, i = (y * w + x) * 4;
      d[i] = 190; d[i + 1] = 206; d[i + 2] = 240; d[i + 3] = Math.round(255 * a);
    }
    c.putImageData(img, 0, 0);
  }, false);
  const bm = new THREE.MeshBasicMaterial({ map: beamTex, color: 0x9fb4e6, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const quad = new THREE.PlaneGeometry(1.05, len);
  const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
  for (let k = 0; k < 3; k++) {
    const m = new THREE.Mesh(quad, bm); m.position.copy(mid);
    m.quaternion.copy(q0).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), (k * Math.PI) / 3));
    m.renderOrder = 4; g.add(m);
  }
  /* where it lands: the lancet's light on the flagstones, stretched along the beam */
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.9), new THREE.MeshBasicMaterial({ map: moonShaftTex(), color: 0xb8c8ee, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
  pool.rotation.set(-Math.PI / 2, 0, Math.atan2(dir.x, dir.z) + Math.PI); pool.position.set(end.x - dir.x * 0.4, 0.025, end.z - dir.z * 0.4); pool.renderOrder = 3; g.add(pool);
  /* dust in the beam */
  const N = 90, pos = new Float32Array(N * 3), base = new Float32Array(N * 4), side = new THREE.Vector3(), up = new THREE.Vector3();
  side.crossVectors(dir, new THREE.Vector3(0, 1, 0)).normalize(); up.crossVectors(side, dir).normalize();
  for (let i = 0; i < N; i++) { base[i * 4] = 0.08 + hn(i * 3.3) * 0.84; base[i * 4 + 1] = (hn(i * 7.1) - 0.5) * 0.5; base[i * 4 + 2] = (hn(i * 5.7) - 0.5) * 0.5; base[i * 4 + 3] = hn(i * 9.2) * 6.28; }
  const dg = new THREE.BufferGeometry(); dg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const dust = new THREE.Points(dg, new THREE.PointsMaterial({ color: 0xdfe8ff, size: 0.014, transparent: true, opacity: 0.7, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
  dust.frustumCulled = false; dust.renderOrder = 5; g.add(dust);
  const place = (t) => {
    for (let i = 0; i < N; i++) {
      const ph = base[i * 4 + 3], a = (base[i * 4] + (reduce ? 0 : t * 0.006 * (0.5 + hn(i)))) % 1;
      const sx = base[i * 4 + 1] + 0.05 * Math.sin(t * 0.21 + ph), sy = base[i * 4 + 2] + 0.05 * Math.cos(t * 0.17 + ph * 1.3);
      const p = top.clone().addScaledVector(dir, a * len).addScaledVector(side, sx * (0.4 + a * 0.6)).addScaledVector(up, sy * (0.4 + a * 0.6));
      pos[i * 3] = p.x; pos[i * 3 + 1] = p.y; pos[i * 3 + 2] = p.z;
    }
    dg.attributes.position.needsUpdate = true;
  };
  place(0);
  if (!reduce) { const t0 = performance.now(); let last = 0; dust.onBeforeRender = () => { const t = (performance.now() - t0) / 1000; if (t - last > 0.05) { last = t; place(t); } }; }
  return g;
}

/* Restored 2026-12-22 (local only): the study helpers, makeStudy and the full passage + study from before 03d0584 (Dec 9, 2026), which dropped them. */
function doorTex(w, h) {
  return canvasTex(w, h, (g) => {
    const n = 6, pw = w / n;
    for (let k = 0; k < n; k++) {
      const s = 58 + Math.floor(hn(k * 4.1) * 18);
      g.fillStyle = `rgb(${s + 14},${s},${s - 16})`; g.fillRect(k * pw, 0, pw, h);
      g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(k * pw, 0, Math.max(1, w / 256), h);
      for (let j = 0; j < 14; j++) { g.fillStyle = `rgba(0,0,0,${0.05 + hn(k * 9 + j) * 0.08})`; g.fillRect(k * pw + hn(j * 3 + k) * pw, 0, 1, h); }
    }
    [0.18, 0.5, 0.8].forEach((y) => {
      g.fillStyle = "#1c1916"; g.fillRect(0, h * (1 - y) - h * 0.018, w, h * 0.036);
      for (let k = 0; k < n; k++) { g.beginPath(); g.arc((k + 0.5) * pw, h * (1 - y), w * 0.018, 0, Math.PI * 2); g.fillStyle = "#3a352e"; g.fill(); }
    });
  });
}

/* Parchment note: blank paper (no writing; the real words are HTML over it), soft edges and a fold shadow. */
function noteTex() {
  return canvasTex(64, 48, (g, w, h) => {
    g.fillStyle = "#e4d3ab"; g.fillRect(0, 0, w, h);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const k = (hn(i * 0.37) - 0.5) * 14; d[i] += k; d[i + 1] += k; d[i + 2] += k * 0.8; }
    g.putImageData(img, 0, 0);
    const vg = g.createRadialGradient(w / 2, h / 2, h * 0.2, w / 2, h / 2, w * 0.62);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(90,60,20,0.45)");
    g.fillStyle = vg; g.fillRect(0, 0, w, h);
    g.fillStyle = "rgba(80,55,25,0.12)"; g.fillRect(w * 0.5, 0, 1, h);
  });
}
function corkTex() {
  return canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = "#6a4a2c"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) { g.fillStyle = hn(i) > 0.5 ? "rgba(40,24,12,0.35)" : "rgba(150,110,70,0.3)"; g.fillRect(hn(i * 3.1) * w, hn(i * 7.7) * h, 1 + hn(i * 1.3) * 1.5, 1); }
  });
}

/* Fold a group's small unlit parts into one mesh per material (positions only; these use flat MeshBasic colours), so a
   handful of desk props costs a few draw calls instead of dozens on phones. Direct children only. */
function mergeFlat(g) {
  const by = new Map();
  g.children.slice().forEach((m) => {
    if (!m.isMesh || m.material.map) return;
    m.updateMatrix();
    const geo = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
    const mt = m.material, key = mt.color.getHex() + "|" + mt.transparent + "|" + mt.opacity + "|" + mt.side;
    if (!by.has(key)) by.set(key, { mt, parts: [] });
    by.get(key).parts.push(geo.getAttribute("position").array);
    g.remove(m);
  });
  by.forEach(({ mt, parts }) => {
    const n = parts.reduce((a, b) => a + b.length, 0), arr = new Float32Array(n); let o = 0;
    parts.forEach((a) => { arr.set(a, o); o += a.length; });
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(arr, 3));
    g.add(new THREE.Mesh(geo, mt));
  });
  return g;
}

/* The member's study (desire 7, first layer): warm, unlit (baked colours plus additive glow cards, no new lights).
   A desk under a pinboard of parchment notes (one per saved step), and an essence vessel whose gold fill and glow grow
   with the member's essence. The words for both are real HTML laid over these objects by base.js; nothing is written
   into a texture. A small crest banner and a lantern keep the Clover Kingdom look; a further dark arch says the webverse goes on. */

/* The member's study (desire 7, first layer): warm, unlit (baked colours plus additive glow cards, no new lights).
   A desk under a pinboard of parchment notes (one per saved step), and an essence vessel whose gold fill and glow grow
   with the member's essence. The words for both are real HTML laid over these objects by base.js; nothing is written
   into a texture. A small crest banner and a lantern keep the Clover Kingdom look; a further dark arch says the webverse goes on. */
function makeStudy(room, o) {
  const { RW, RD, RH, z0, ZB, LITE, stone, glow, reduce } = o;
  const B = (c) => new THREE.MeshBasicMaterial({ color: c });
  const plane = (w, h, col, rep) => { const t = stone.clone(); t.needsUpdate = true; t.repeat.set(rep[0], rep[1]); return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: t, color: col })); };
  const floor = plane(RW, RD, 0x3c2e22, [RW / 1.2, RD / 1.2]); floor.rotation.x = -Math.PI / 2; floor.position.set(0, 0.003, z0 - RD / 2); room.add(floor);
  const ceil = new THREE.Mesh(new THREE.PlaneGeometry(RW, RD), B(0x120d09)); ceil.rotation.x = Math.PI / 2; ceil.position.set(0, RH, z0 - RD / 2); room.add(ceil);
  const left = plane(RD, RH, 0x5a4634, [RD / 3, RH / 3]); left.rotation.y = Math.PI / 2; left.position.set(-RW / 2, RH / 2, z0 - RD / 2); room.add(left);
  const right = plane(RD, RH, 0x52402f, [RD / 3, RH / 3]); right.rotation.y = -Math.PI / 2; right.position.set(RW / 2, RH / 2, z0 - RD / 2); room.add(right);
  const back = plane(RW, RH, 0x6a5440, [1, 1]); back.position.set(0, RH / 2, ZB); room.add(back);
  /* rug */
  const rug = new THREE.Mesh(new THREE.CircleGeometry(0.95, LITE ? 20 : 40), new THREE.MeshBasicMaterial({ map: rugTex(LITE ? 128 : 256), color: 0xb09a88 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.006, ZB + 1.7); room.add(rug);
  /* a further dark arch in the right wall: the webverse goes on */
  const far = new THREE.Mesh(boxUV(new THREE.ShapeGeometry(lancet(0.85, 2.0), LITE ? 3 : 8)), B(0x070605));
  far.rotation.y = -Math.PI / 2; far.position.set(RW / 2 - 0.01, 0, ZB + 1.3); room.add(far);
  /* ...but it stays closed for now: a bronze gate of bars and two rails across it (base.js labels it "future rooms") */
  const gateM = B(0x221a12), gate = new THREE.Group(); gate.position.set(RW / 2 - 0.05, 0, ZB + 1.3); room.add(gate);
  for (let k = -3; k <= 3; k++) { const hgt = 1.55 + 0.42 * Math.cos((k / 3.6) * Math.PI / 2); const bar = new THREE.Mesh(new THREE.BoxGeometry(0.016, hgt, 0.016), gateM); bar.position.set(0, hgt / 2, k * 0.115); gate.add(bar); }
  [0.35, 1.25].forEach((y) => { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.03, 0.78), gateM); rail.position.y = y; gate.add(rail); });
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.08, 0.06), B(0x4a3a20)); lock.position.set(-0.02, 1.0, 0); gate.add(lock);
  mergeFlat(gate);
  /* desk */
  const wood = B(0x4a2c18), woodDark = B(0x2e1a0e);
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.05, 0.6), wood); top.position.set(-0.15, 0.76, ZB + 0.36); room.add(top);
  [[-0.82, 0.1], [0.52, 0.1], [-0.82, 0.62], [0.52, 0.62]].forEach(([x, dz]) => { const l = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.74, 0.06), woodDark); l.position.set(x, 0.37, ZB + dz); room.add(l); });
  const apron = new THREE.Mesh(new THREE.BoxGeometry(1.38, 0.12, 0.02), woodDark); apron.position.set(-0.15, 0.68, ZB + 0.66); room.add(apron);
  /* a closed book and a candle on the desk */
  const bk = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.05, 0.2), B(0x5a1418)); bk.position.set(-0.55, 0.81, ZB + 0.4); bk.rotation.y = 0.25; room.add(bk);
  const bk2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.04, 0.18), B(0x1e2430)); bk2.position.set(-0.53, 0.855, ZB + 0.4); bk2.rotation.y = 0.1; room.add(bk2);
  const candle = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8), B(0xe8dcc0)); candle.position.set(-0.78, 0.845, ZB + 0.25); room.add(candle);
  const flame = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc070, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
  flame.scale.set(0.08, 0.14, 1); flame.position.set(-0.78, 0.94, ZB + 0.25); room.add(flame);
  /* pinboard of parchment notes on the back wall, one note per saved step (up to 6) */
  const BX = -0.25, BY = 1.62, BW = 1.4, BH = 0.86;
  const frame = new THREE.Mesh(new THREE.BoxGeometry(BW + 0.08, BH + 0.08, 0.03), woodDark); frame.position.set(BX, BY, ZB + 0.016); room.add(frame);
  const cork = new THREE.Mesh(new THREE.PlaneGeometry(BW, BH), new THREE.MeshBasicMaterial({ map: corkTex(), color: 0xd8c0a0 })); cork.position.set(BX, BY, ZB + 0.033); room.add(cork);
  const nMat = new THREE.MeshBasicMaterial({ map: noteTex(), color: 0xfff4e0 }), pinMat = B(0x9a1a1e), nGeo = new THREE.PlaneGeometry(0.4, 0.3), pGeo = new THREE.SphereGeometry(0.016, 6, 4);
  const notes = [];
  for (let k = 0; k < 6; k++) {
    const c = k % 3, r = Math.floor(k / 3);
    const g = new THREE.Group(); g.position.set(BX - 0.45 + c * 0.45, BY + 0.19 - r * 0.38, ZB + 0.04); g.rotation.z = (hn(k * 5.3) - 0.5) * 0.09;
    const n = new THREE.Mesh(nGeo, nMat); g.add(n);
    const pin = new THREE.Mesh(pGeo, pinMat); pin.position.set(0, 0.12, 0.012); g.add(pin);
    g.visible = false; room.add(g); notes.push(g);
  }
  /* a small crest banner (the official emblem) and a lantern */
  const ban = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 1.0), new THREE.MeshBasicMaterial({ map: bannerTex(LITE ? 128 : 256, LITE ? 256 : 512), transparent: true, alphaTest: 0.5, color: 0xd8c8c0 }));
  ban.position.set(0.95, 1.75, ZB + 0.02); room.add(ban);
  const iron = B(0x141210);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.04, 1.3, 8), iron); stand.position.set(1.05, 0.65, ZB + 1.0); room.add(stand);
  /* lantern: a dark iron cage (four posts, cap and base) around a warm core, so it reads as a lantern, not a lit box */
  const cage = new THREE.Group(); cage.position.set(1.05, 1.41, ZB + 1.0); room.add(cage);
  const core = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.14, 8), B(0xffb24a)); cage.add(core);
  [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([a, c]) => { const post = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.2, 0.012), iron); post.position.set(a * 0.065, 0, c * 0.065); cage.add(post); });
  [0.11, -0.11].forEach((y) => { const cap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.16), iron); cap.position.y = y; cage.add(cap); });
  const lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffb35a, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.0 }));
  lampGlow.scale.set(1.6, 1.6, 1); lampGlow.position.set(1.05, 1.42, ZB + 1.05); room.add(lampGlow);
  const wash = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 2.6), new THREE.MeshBasicMaterial({ map: glow, color: 0xff9a40, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false }));
  wash.position.set(0.1, 1.35, ZB + 0.05); room.add(wash);
  /* essence vessel: a glass flask on a gold foot, gold essence inside, a glow that grows with the member's essence */
  const VX = 0.32, VY = 0.785, VZ = ZB + 0.38;
  const prof = [[0, 0], [0.06, 0], [0.07, 0.02], [0.105, 0.09], [0.11, 0.15], [0.09, 0.22], [0.04, 0.27], [0.035, 0.32], [0.045, 0.34]].map(([x, y]) => new THREE.Vector2(x, y));
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.085, 0.03, 16), B(0x9a7a34)); foot.position.set(VX, VY + 0.015, VZ); room.add(foot);
  /* the essence: a tapered gold column from the flask's floor; its height scales with the fill */
  const liquid = new THREE.Mesh(new THREE.CylinderGeometry(0.098, 0.066, 0.17, LITE ? 12 : 20), new THREE.MeshBasicMaterial({ color: 0xf0b048 }));
  const lq = new THREE.Group(); lq.position.set(VX, VY + 0.035, VZ); liquid.position.y = 0.085; lq.add(liquid); room.add(lq);
  const glass = new THREE.Mesh(new THREE.LatheGeometry(prof, LITE ? 14 : 28), new THREE.MeshBasicMaterial({ color: 0xcfe4dc, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide }));
  glass.position.set(VX, VY + 0.03, VZ); room.add(glass);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc860, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.2 }));
  halo.scale.set(0.7, 0.7, 1); halo.position.set(VX, VY + 0.16, VZ + 0.02); room.add(halo);
  /* objects for Sage's offered next steps the member took (shown only once taken): a brass key, a winged figurine,
     a sealed letter and an hourglass. Their names, dates and what they mean are HTML from base.js. */
  const brass = B(0xb08a3a), objs = {};
  const obj = (id, x, z, build) => { const g = new THREE.Group(); g.position.set(x, 0.785, ZB + z); build(g); mergeFlat(g); g.visible = false; room.add(g); objs[id] = g; };
  obj("study", -0.17, 0.55, (g) => {
    const bow = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.009, 6, 14), brass); bow.rotation.x = -Math.PI / 2; bow.position.set(-0.075, 0.009, 0); g.add(bow);
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.012, 0.014), brass); shaft.position.set(0.01, 0.009, 0); g.add(shaft);
    [0.045, 0.065].forEach((x) => { const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.012, 0.03), brass); tooth.position.set(x, 0.009, 0.018); g.add(tooth); });
    g.rotation.y = 0.5;
  });
  obj("archetypes", 0.1, 0.3, (g) => {
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.02, 10), B(0x2e1a0e)); base.position.y = 0.01; g.add(base);
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.028, 0.12, 10), B(0xe8e0d0)); body.position.y = 0.08; g.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), B(0xe8e0d0)); head.position.y = 0.152; g.add(head);
    const wingG = new THREE.ConeGeometry(0.022, 0.11, 4); wingG.scale(1, 1, 0.3);
    [-1, 1].forEach((sg) => { const wg = new THREE.Mesh(wingG, B(0xf4efe4)); wg.position.set(sg * 0.035, 0.12, -0.01); wg.rotation.z = -sg * 0.5; g.add(wg); });
    const hal = new THREE.Mesh(new THREE.TorusGeometry(0.013, 0.0025, 4, 14), brass); hal.rotation.x = Math.PI / 2; hal.position.y = 0.175; g.add(hal);
  });
  obj("join", -0.5, 0.57, (g) => {
    const env = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.006, 0.11), B(0xe2d2a8)); env.position.y = 0.003; g.add(env);
    const seal = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 12), B(0x9a1a1e)); seal.position.y = 0.008; g.add(seal);
    g.rotation.y = -0.2;
  });
  obj("return", 0.5, 0.22, (g) => {
    [0.006, 0.154].forEach((y) => { const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.012, 10), B(0x4a2c18)); plate.position.y = y; g.add(plate); });
    const cg = new THREE.MeshBasicMaterial({ color: 0xd8e8e0, transparent: true, opacity: 0.35, depthWrite: false });
    const up = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 10, 1, true), cg); up.position.y = 0.115; up.rotation.x = Math.PI; g.add(up);
    const dn = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.07, 10, 1, true), cg); dn.position.y = 0.045; g.add(dn);
    const sand = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.03, 10), B(0xd8b060)); sand.position.y = 0.027; g.add(sand);
    [[-1, -1], [1, 1], [-1, 1], [1, -1]].forEach(([a, c]) => { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.15, 4), B(0x4a2c18)); post.position.set(a * 0.028, 0.08, c * 0.028); g.add(post); });
  });
  let fill = 0.05, nSteps = 0, taken = [];
  const setFill = () => {
    const f = Math.max(0.05, Math.min(1, fill));
    lq.scale.set(1, f, 1); /* the column keeps its base on the flask floor; scaling y fills it upward */
    liquid.visible = f > 0.051;
    halo.material.opacity = 0.18 + 0.55 * f;
  };
  setFill();
  const applyEssence = (d) => {
    d = d || {};
    const turns = Math.max(0, +d.turns || 0);
    fill = turns > 0 ? 0.15 + 0.85 * (1 - Math.exp(-turns / 25)) : 0.05;
    nSteps = Math.max(0, Math.min(notes.length, +d.steps || 0));
    notes.forEach((n, k) => { n.visible = k < nSteps; });
    taken = Array.isArray(d.objects) ? d.objects.filter((id) => objs[id]) : [];
    Object.keys(objs).forEach((id) => { objs[id].visible = taken.includes(id); });
    setFill();
  };
  window.addEventListener("ckw:essence", (ev) => applyEssence(ev && ev.detail));
  applyEssence(window.CKW_ESSENCE); /* the page may have published before this room was built */
  if (!reduce) {
    const t0 = performance.now();
    halo.onBeforeRender = () => {
      const t = (performance.now() - t0) / 1000;
      const f = Math.max(0.05, Math.min(1, fill));
      halo.material.opacity = (0.18 + 0.55 * f) * (0.88 + 0.12 * Math.sin(t * 1.3));
      flame.scale.set(0.08, 0.14 * (1 + 0.08 * Math.sin(t * 11) + 0.05 * Math.sin(t * 23)), 1);
    };
  }
  return {
    lampGlow, wash,
    anchors: () => [{ key: "vessel", p: new THREE.Vector3(VX, VY + 0.42, VZ) }, { key: "arch", p: new THREE.Vector3(RW / 2 - 0.08, 1.15, ZB + 1.3) }]
      .concat(notes.filter((n) => n.visible).map((n, k) => ({ key: "note" + k, p: n.position.clone() })))
      .concat(taken.map((id) => ({ key: "obj:" + id, p: objs[id].position.clone().add(new THREE.Vector3(0, -0.05, 0.06)) }))),
    state: () => ({ fill: +fill.toFixed(3), steps: nSteps, objects: taken.slice() })
  };
}

/* The passage beyond the round table: a lancet doorway in the right recess with a stone reveal, an oak door that swings
   into the next room, and the next room itself, sketched dim (stone walls, a lantern on a stand, an empty plinth, a further
   dark arch). Everything is unlit (baked) so it costs little; light spills onto the hall floor only while the door is open. */
function makePassage(R, LITE, Mat, glow, sTex, A, W, Hh, reduce) {
  const grp = new THREE.Group();
  grp.name = "Passage";
  const th = Math.PI + A;
  onWall(grp, R, th, 0);
  /* local frame: +z points into the hall, -z into the next room, x across, y up */
  const stone = sTex.clone(); stone.needsUpdate = true; stone.wrapS = stone.wrapT = THREE.RepeatWrapping; stone.repeat.set(1, 1);
  const room = new THREE.Group(); room.name = "Study"; grp.add(room);
  const RW = 3.0, RD = 4.2, RH = 3.0, z0 = -0.3, ZB = z0 - RD;
  const study = makeStudy(room, { RW, RD, RH, z0, ZB, LITE, stone, glow, reduce });
  const lampGlow = study.lampGlow, wash = study.wash;
  /* stone reveal (the wall's thickness) and a carved surround */
  const jambMat = new Mat({ color: LITE ? 0x2e2924 : 0x6a6156 });
  [-1, 1].forEach((sgn) => { const j = new THREE.Mesh(new THREE.BoxGeometry(0.16, Hh * 0.82, 0.6), jambMat); j.position.set(sgn * (W / 2 + 0.08), Hh * 0.41, 0); grp.add(j); });
  const ringShape = lancet(W + 0.34, Hh + 0.17);
  const inner = lancet(W, Hh); ringShape.holes.push(new THREE.Path(inner.getPoints(LITE ? 6 : 16)));
  const surround = new THREE.Mesh(new THREE.ShapeGeometry(ringShape, LITE ? 3 : 8), new Mat({ color: LITE ? 0x3a352e : 0x8a8174 }));
  surround.position.set(0, 0, 0.03); /* a carved stone surround proud of the wall around the opening */
  grp.add(surround);
  /* the door: hinged on the left jamb, swings into the next room */
  const pivot = new THREE.Group(); pivot.position.set(-W / 2 + 0.01, 0, -0.05); grp.add(pivot);
  const door = new THREE.Mesh(boxUV(new THREE.ShapeGeometry(lancet(W - 0.03, Hh - 0.02), LITE ? 3 : 8)), new Mat({ map: doorTex(LITE ? 128 : 256, LITE ? 256 : 512), side: THREE.DoubleSide, color: LITE ? 0x5a5550 : 0xffffff }));
  door.position.set(W / 2 - 0.02, 0, 0); pivot.add(door);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.012, 6, 16), new THREE.MeshBasicMaterial({ color: 0x2a2520 })); ring.position.set(W - 0.2, 1.05, 0.03); pivot.add(ring);
  /* warm spill on the hall floor while open */
  const spill = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.6), new THREE.MeshBasicMaterial({ map: glow, color: 0xff9a45, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  spill.rotation.x = -Math.PI / 2; spill.position.set(0, 0.01, 0.9); grp.add(spill);

  /* time-based (not per-frame) so a slow or throttled render loop still finishes the swing in ~1.6 s */
  let target = window.CKW_PASSAGE_OPEN ? 1 : 0, cur = target, from = cur, t0 = 0;
  const apply = () => {
    const e = cur * cur * (3 - 2 * cur);
    pivot.rotation.y = 1.75 * e;
    lampGlow.material.opacity = 0.75 * e; wash.material.opacity = 0.32 * e; spill.material.opacity = 0.28 * e;
    room.visible = cur > 0.001;
  };
  apply();
  const setTarget = (open) => { const t = open ? 1 : 0; if (t === target) return; target = t; from = cur; t0 = performance.now(); if (reduce) { cur = target; apply(); } };
  door.onBeforeRender = () => {
    if (cur === target) return;
    const k = Math.min(1, (performance.now() - t0) / 1600);
    cur = k >= 1 ? target : from + (target - from) * k;
    apply();
  };
  window.addEventListener("ckw:passage", (ev) => setTarget(!!(ev && ev.detail && ev.detail.open)));
  grp.userData.passage = () => ({ target, cur });
  grp.userData.hitMeshes = [door, surround];
  /* study camera poses and overlay anchors, in world space (sage-3d.js drives the camera, base.js draws the text) */
  const _v = (x, y, z) => grp.localToWorld(new THREE.Vector3(x, y, z));
  grp.userData.study = {
    poses: (portrait) => ({
      door: { eye: _v(0, 1.5, 1.5), look: _v(0, 1.35, -3) },
      in: portrait ? { eye: _v(-0.08, 1.46, -1.55), look: _v(-0.14, 1.36, ZB) } : { eye: _v(0.05, 1.48, -1.2), look: _v(-0.02, 1.3, ZB) },
      fov: portrait ? 72 : 50
    }),
    doorAnchor: () => _v(0, Hh * 0.62, 0.1),
    anchors: () => study.anchors().map((a) => ({ key: a.key, p: room.localToWorld(a.p.clone()) })),
    state: () => study.state()
  };
  return grp;
}

function makeFurniture(R, LITE, Mat, glow) {
  const g = new THREE.Group();
  /* The Library: Paragon's D: and E: cases on the left wall, the CLOVER KINGDOM CONTENT case (was GITHUB · CLOUD) on the right (see sage-shelves.js) */
  const library = makeShelves({ R, lite: LITE });
  g.add(library.group);
  g.userData.library = library;
  /* the Writing Wall: Sage's chalkboard on the wall behind the visitor at spawn (see sage-board.js) */
  try { g.add(makeBoard({ lite: LITE, R })); } catch (e) { console.warn("board failed", e && e.message); }
  /* THE HALL CLOCKS: brass analog wall clock (viewer's left) and digital wall clock (viewer's right), side by side above the chalkboard, live in the visitor's own time zone (see sage-clock.js) */
  try { const clk = makeClock({ lite: LITE, R }); g.add(clk.group); g.userData.clock = clk; } catch (e) { console.warn("hall clock failed", e && e.message); }
  /* THE UNIVERSE: obsidian portal between the board and CLOVER KINGDOM CONTENT (see sage-universe.js); idle purple glow while the server shelf is off */
  try { const uni = makeUniversePortal({ lite: LITE, R }); g.add(uni.group); g.userData.universe = uni; } catch (e) { console.warn("universe portal failed", e && e.message); }
  /* THE AGENTIC CALENDAR: slate-and-brass wall display on the other side of the board from THE UNIVERSE portal (see sage-calendar.js); no invented events */
  try { const cal = makeAgenticCalendar({ lite: LITE, R }); g.add(cal.group); g.userData.calendar = cal; } catch (e) { console.warn("agentic calendar failed", e && e.message); }
  /* rug under the table */
  /* desktop: the woven crest rug gets a real jacquard weave (CC0 normal + roughness, 6 repeats across it) so light grazes the pile */
  const rugMat = (LITE || PBR_OFF) ? new THREE.MeshLambertMaterial({ map: rugTex(512), side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial(Object.assign(roomSet("rug", false, [6, 6], { noColor: true, norRes: "512", armRes: "512" }), { map: rugTex(1024), roughness: 1, metalness: 0, envMapIntensity: 0.2, normalScale: new THREE.Vector2(0.8, 0.8), side: THREE.DoubleSide }));
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.8, LITE ? 32 : 64), rugMat);
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0, 0.01, 0.8);
  rug.receiveShadow = true; /* her shadow and the table's land on the rug */
  g.add(rug);
  /* moonlight: desktop (PBR) gets a true beam from the window (makeMoonBeam); the old flat card stays for ?pbr=0 */
  if (!LITE && PBR_OFF) {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 3.5), new THREE.MeshBasicMaterial({ map: moonShaftTex(), transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
    shaft.rotation.x = -Math.PI / 2.2;
    shaft.position.set(2.2, 0.02, 1.5);
    g.add(shaft);
  }
  return g;
}
