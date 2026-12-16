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
import { makeShelves } from "./sage-shelves.js?v=6";
import { makeBoard } from "./sage-board.js?v=5";
import { makeUniversePortal } from "./sage-universe.js?v=4";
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

function makePassage(R, LITE, Mat, glow, sTex, PASS_A, PASS_W, PASS_H, reduce) {
  const th = Math.PI + PASS_A;
  const g = new THREE.Group();
  /* door: dark wood, iron hinges, ring pull. Closed by default. */
  const doorGeo = new THREE.PlaneGeometry(PASS_W * 0.92, PASS_H * 0.95);
  const doorMat = new Mat({ color: LITE ? 0x1a1410 : 0x2a2018, map: sTex });
  const door = new THREE.Mesh(doorGeo, doorMat);
  door.position.set(0, PASS_H * 0.48, 0.02);
  g.add(door);
  /* frame */
  const frameMat = new Mat({ color: LITE ? 0x3a352e : 0x6e665b });
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.08, PASS_H, 0.1), frameMat); left.position.set(-PASS_W / 2, PASS_H / 2, 0); g.add(left);
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.08, PASS_H, 0.1), frameMat); right.position.set(PASS_W / 2, PASS_H / 2, 0); g.add(right);
  const top = new THREE.Mesh(new THREE.BoxGeometry(PASS_W + 0.16, 0.12, 0.1), frameMat); top.position.set(0, PASS_H, 0); g.add(top);
  onWall(g, R - 0.05, th, 0);
  g.userData.door = door;
  return g;
}

function makeFurniture(R, LITE, Mat, glow) {
  const g = new THREE.Group();
  /* The Library: Paragon's C+D shelf and E shelf on the left wall, the CLOVER KINGDOM CONTENT case (was GITHUB · CLOUD) on the right (see sage-shelves.js) */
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
