/* Sage's hall: the room around the round table, so she stands in a place, not a void.
   Everything is procedural (canvas textures, primitive geometry): no image files, no text, no faces.
   - A curved ashlar stone wall behind the table, fading into the dark vault above.
   - Tall pointed-arch windows letting in cool moonlight (the same direction as the moon rim light).
   - A crimson banner with the black five-leaf stemless clover embroidered on it; gold only on the trim.
   - Two wall candles flanking the banner, with flickering flames and warm light pools on the stone.
   No new lights are added (the pools are additive glow cards), so phones keep their frame rate.
   - Lived in: bookcases in the recesses (spines only), a rug under the round table, a moonlight shaft across the floor.
   ?hall=0 hides the hall; ?props=0 keeps the bare hall (no furniture) for comparison. */
import * as THREE from "./vendor/three.module.min.js";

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
  const R = 5.6, H = 6.5, SPAN = 1.85; /* 6.5 m: above that the vault is already black, so no pixels are spent on it; arc +-106 degrees around the back */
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
  const wall = new THREE.Mesh(wallGeo, new Mat({ map: sTex, vertexColors: true, side: THREE.BackSide }));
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
  const WIN = [-0.53, 0.53]; /* the outer recesses (+-1.12) hold tall bookcases instead */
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
    flickers.push({ flame, core, pool, seed: k * 3.7 });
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
      });
    };
  }

  /* Draw the hall after Sage, the table and the floor: the depth test then skips every wall pixel they already cover
     (the wall is the biggest surface on screen; drawn first, it would be shaded and then painted over). */
  const furniture = makeFurniture(R, LITE, Mat, glow);
  if (opts.props === false) furniture.visible = false;
  hall.add(furniture);
  hall.traverse((o) => { if (o.isMesh || o.isSprite) o.renderOrder = 1; });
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
    /* eight-point medallion */
    const star = (r1, r2, col) => { g.beginPath(); for (let k = 0; k < 16; k++) { const a = (k / 16) * Math.PI * 2, r = k % 2 ? r2 : r1; g.lineTo(c + Math.cos(a) * r, c + Math.sin(a) * r); } g.closePath(); g.fillStyle = col; g.fill(); };
    star(R * 0.4, R * 0.29, "#3e1410"); star(R * 0.35, R * 0.25, "#5e4c2c"); star(R * 0.32, R * 0.225, "#1e1620"); ring(R * 0.1, "#5e4c2c"); ring(R * 0.075, "#3e1410");
    /* wear and pile */
    const img = g.getImageData(0, 0, w, w), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const k = (hn(i * 0.19) - 0.5) * 26; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
    g.putImageData(img, 0, 0);
    const vg = g.createRadialGradient(c, c, R * 0.2, c, c, R);
    vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,0.5)");
    g.fillStyle = vg; g.fillRect(0, 0, w, w);
  });
}

/* Moonlight on the floor: the window's lancet shape with its mullion, transom and lattice as soft shadow lines.
   Drawn small so linear filtering blurs the edges for free. */
function moonPatchTex() {
  return canvasTex(64, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.save(); g.translate(0, h); g.scale(1, -1); /* v=0 is the near (window) end */
    g.beginPath(); g.moveTo(4, 2); g.lineTo(w - 4, 2); g.lineTo(w - 4, h * 0.72);
    g.quadraticCurveTo(w - 6, h * 0.9, w / 2, h - 3); g.quadraticCurveTo(6, h * 0.9, 4, h * 0.72); g.closePath();
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(255,255,255,0.95)"); gr.addColorStop(1, "rgba(255,255,255,0.55)");
    g.fillStyle = gr; g.fill(); g.clip();
    g.strokeStyle = "rgba(0,0,0,0.75)"; g.lineWidth = 1.5;
    for (let k = -h; k < w + h; k += w / 4) { g.beginPath(); g.moveTo(k, 0); g.lineTo(k + h * 0.35, h); g.stroke(); g.beginPath(); g.moveTo(k, 0); g.lineTo(k - h * 0.35, h); g.stroke(); }
    g.fillStyle = "rgba(0,0,0,0.9)"; g.fillRect(w / 2 - 2, 0, 4, h); g.fillRect(0, h * 0.42, w, 3);
    g.restore();
  }, false);
}

function makeFurniture(R, LITE, Mat, glow) {
  const fur = new THREE.Group();
  fur.name = "HallFurniture";
  const unit = new THREE.BoxGeometry(1, 1, 1);
  const boards = [], books = [], bookCols = [];
  const M = new THREE.Matrix4(), L = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
  const LEATHER = [0x6a2018, 0x2f4a2c, 0x4a3220, 0x24324e, 0x7a5524, 0x55223a, 0x2e2a26, 0x5e4a36, 0x3c1e14];
  let seed = 1;
  const rnd = () => hn(seed++ * 1.37);
  function box(list, x, y, z, sx, sy, sz, rz = 0) {
    e.set(0, 0, rz); q.setFromEuler(e); L.compose(v.set(x, y, z), q, sc.set(sx, sy, sz));
    list.push(new THREE.Matrix4().multiplyMatrices(M, L));
  }
  /* A bookcase standing in a recess, its back against the wall at angle th. Local: x across, y up, z out from the wall. */
  function bookcase(th, w, h, d, rows) {
    const rb = R - 0.035;
    e.set(0, th + Math.PI, 0); q.setFromEuler(e); M.compose(v.set(rb * Math.sin(th), 0, rb * Math.cos(th)), q, sc.set(1, 1, 1));
    const t = 0.035, gap = (h - t * (rows + 1) - 0.06) / rows;
    box(boards, -w / 2 + t / 2, h / 2, d / 2, t, h, d); box(boards, w / 2 - t / 2, h / 2, d / 2, t, h, d); /* sides */
    box(boards, 0, h / 2, 0.01, w, h, 0.02); /* back */
    box(boards, 0, 0.03, d / 2, w - t, 0.06, d); /* plinth */
    for (let r = 0; r <= rows; r++) box(boards, 0, 0.06 + r * (gap + t) + t / 2, d / 2, w - t * 2, t, d - 0.01);
    box(boards, 0, h + 0.03, d / 2 + 0.01, w + 0.04, 0.06, d + 0.03); /* cornice */
    for (let r = 0; r < rows; r++) {
      const y0 = 0.06 + t + r * (gap + t);
      let x = -w / 2 + t + 0.01;
      const xEnd = w / 2 - t - 0.01;
      while (x < xEnd - 0.03) {
        if (rnd() < 0.05) { x += 0.04 + rnd() * 0.08; continue; } /* a gap where a book is out */
        const bw = 0.022 + rnd() * 0.04, bh = gap * (0.62 + rnd() * 0.32), bd = Math.min(d - 0.04, 0.16 + rnd() * 0.08);
        if (x + bw > xEnd) break;
        const lean = x + bw + 0.06 > xEnd && rnd() < 0.6 ? -0.18 : 0;
        box(books, x + bw / 2 + (lean ? bh * 0.08 : 0), y0 + bh / 2 - (lean ? bh * 0.01 : 0), d - bd / 2 - 0.015, bw, bh, bd, lean);
        const c = new THREE.Color(LEATHER[Math.floor(rnd() * LEATHER.length)]).multiplyScalar(1.3 + rnd() * 0.8); /* the wall is dim: spines need a lift to read */
        bookCols.push(LITE ? c.multiplyScalar(0.42) : c);
        x += bw + 0.002;
      }
    }
  }
  /* low cases under the two windows (the window sill is at ~0.75 m), tall cases filling the outer recesses */
  [-0.53, 0.53].forEach((a) => bookcase(Math.PI + a, 1.2, 0.7, 0.3, 2));
  if (!LITE) [-1.11, 1.11].forEach((a) => bookcase(Math.PI + a, 2.2, 2.75, 0.34, 6));
  const boardMesh = new THREE.InstancedMesh(unit, new Mat({ color: LITE ? 0x2a1a10 : 0x6a4630 }), boards.length);
  boards.forEach((m, i) => boardMesh.setMatrixAt(i, m));
  fur.add(boardMesh);
  const bookMesh = new THREE.InstancedMesh(unit, new Mat({ map: spineTex(), color: 0xffffff }), books.length);
  books.forEach((m, i) => { bookMesh.setMatrixAt(i, m); bookMesh.setColorAt(i, bookCols[i]); });
  fur.add(bookMesh);

  /* rug under the round table and chair (the table stands at the origin, the chair back-right) */
  const rug = new THREE.Mesh(new THREE.CircleGeometry(1.35, LITE ? 32 : 64), new THREE.MeshLambertMaterial({ map: rugTex(LITE ? 256 : 512), polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }));
  rug.rotation.x = -Math.PI / 2; rug.position.set(0.35, 0.004, -0.35);
  rug.receiveShadow = !LITE;
  fur.add(rug);

  /* moonlight: the left window's shape thrown across the floor toward the table, along the moon rim light's direction */
  const th = Math.PI + 0.53, wx = R * Math.sin(th), wz = R * Math.cos(th);
  const dir = new THREE.Vector2(0.7071, 0.7071); /* (x, z) */
  const near = 0.98, far = 3.85; /* window sill and arch top (0.89 m and 3.5 m) projected by the light's slope */
  const len = far - near, cx = wx + dir.x * (near + len / 2), cz = wz + dir.y * (near + len / 2);
  const patch = new THREE.Mesh(new THREE.PlaneGeometry(0.95, len), new THREE.MeshBasicMaterial({ map: moonPatchTex(), color: 0x6f8fd0, transparent: true, opacity: LITE ? 0.42 : 0.34, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  patch.rotation.set(-Math.PI / 2, 0, 0); patch.rotateZ(Math.atan2(dir.x, dir.y) + Math.PI);
  patch.position.set(cx, 0.008, cz);
  fur.add(patch);
  if (!LITE) {
    /* the shaft in the air: a faint sheet from the window down to the patch (desktop only; it covers a lot of screen) */
    const g = new THREE.BufferGeometry();
    const sx = wx + dir.x * 0.05, sz = wz + dir.y * 0.05;
    const P = [sx, 3.5, sz, sx, 0.89, sz, wx + dir.x * near, 0.01, wz + dir.y * near, wx + dir.x * far, 0.01, wz + dir.y * far];
    g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 1, 1], 2));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const beamTex = canvasTex(4, 64, (c, w, h) => { const gr = c.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(255,255,255,0.9)"); gr.addColorStop(1, "rgba(255,255,255,0.15)"); c.fillStyle = gr; c.fillRect(0, 0, w, h); }, false);
    const beam = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ map: beamTex, color: 0x5873b0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    fur.add(beam);
  }
  return fur;
}
