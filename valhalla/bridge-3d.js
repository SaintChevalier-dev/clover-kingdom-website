/* Room 2 (/valhalla/): 3D Spaceship Command Bridge, 2026-12-29.
   A full-viewport Three.js bridge inside the Valhalla Spaceship: dark gunmetal / titanium armoured hull ribs, an illuminated
   deck grid with cyan, violet and gold accent strips, a sweeping curved forward viewport onto deep space (drifting starfield and
   a violet-gold nebula), angled side consoles, and the central holographic star-map table that projects the live active map as a
   floating 3D constellation. Valhalla and Saint Chevalier stand on bridge pedestals either side of the table (approved cutouts), and Sage stands on a warm gold companion pedestal at the front-left, because Sage travels with the person into every room (2026-12-29). Clicking an archetype, or its HUD pill, opens that archetype's 1-on-1 chat.
   Uses the same vendored local three.js as Room 1 (/base/vendor/three.module.min.js): no CDN, CSP-safe.
   The map comes from star.js through the "ckw:valhalla-map" event; a click on a 3D star sends "ckw:valhalla-pick", so the
   switcher, inspector, desire generator, guardrails and gate all stay exactly as they are. If WebGL is unavailable the page
   keeps its 2D star map. Plain module, same-origin only. */
import * as THREE from "/base/vendor/three.module.min.js";

const COLORS = { done: 0xf2cf7e, current: 0xb98cff, ahead: 0x9cc4ff, lock: 0xffb347, link: 0x6f8fd0, lit: 0xf2cf7e };

function $(id) { return document.getElementById(id); }
function webglOK() {
  try {
    const c = document.createElement("canvas");
    return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
  } catch (_) { return false; }
}
function canvasTexture(w, h, draw, srgb) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function glowTexture() {
  return canvasTexture(64, 64, (g) => {
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.3, "rgba(255,255,255,0.5)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
  });
}
function deckTexture() {
  const t = canvasTexture(512, 512, (g, w, h) => {
    g.fillStyle = "#0c1018"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(90, 120, 160, 0.35)"; g.lineWidth = 2;
    for (let i = 0; i <= 8; i++) { const p = i * w / 8; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); }
    g.strokeStyle = "rgba(150, 190, 240, 0.16)"; g.lineWidth = 1;
    for (let i = 0; i < 8; i++) { const p = i * w / 8 + w / 16; g.beginPath(); g.moveTo(p, 0); g.lineTo(p, h); g.stroke(); g.beginPath(); g.moveTo(0, p); g.lineTo(w, p); g.stroke(); }
    for (let i = 0; i < 64; i++) { g.fillStyle = "rgba(255,255,255,0.025)"; g.fillRect((i * 97) % w, (i * 53) % h, 30, 30); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 10); t.anisotropy = 4;
  return t;
}
function hullTexture() {
  return canvasTexture(256, 256, (g, w, h) => {
    g.fillStyle = "#1a1f29"; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 64) for (let x = 0; x < w; x += 64) {
      g.fillStyle = ((x + y) / 64) % 2 ? "#1e2430" : "#171c25"; g.fillRect(x + 2, y + 2, 60, 60);
      g.fillStyle = "#3a4354"; for (const [dx, dy] of [[7, 7], [57, 7], [7, 57], [57, 57]]) { g.beginPath(); g.arc(x + dx, y + dy, 1.8, 0, Math.PI * 2); g.fill(); }
    }
  });
}
function spaceTexture() {
  return canvasTexture(2048, 1024, (g, w, h) => {
    const bg = g.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, "#02030a"); bg.addColorStop(0.55, "#05071a"); bg.addColorStop(1, "#02030a");
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    let seed = 11; const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
    const neb = [[0.30, 0.42, 420, "rgba(120,70,220,0.30)"], [0.62, 0.55, 520, "rgba(70,60,190,0.22)"], [0.48, 0.36, 300, "rgba(232,186,96,0.16)"], [0.80, 0.40, 360, "rgba(150,80,230,0.20)"], [0.12, 0.62, 300, "rgba(90,120,230,0.16)"]];
    for (const [x, y, r, col] of neb) {
      const grd = g.createRadialGradient(x * w, y * h, 0, x * w, y * h, r);
      grd.addColorStop(0, col); grd.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grd; g.fillRect(0, 0, w, h);
    }
    for (let i = 0; i < 2600; i++) {
      const x = rnd() * w, y = rnd() * h, s = rnd();
      g.fillStyle = "rgba(" + (200 + rnd() * 55 | 0) + "," + (210 + rnd() * 45 | 0) + ",255," + (0.25 + s * 0.75).toFixed(2) + ")";
      g.beginPath(); g.arc(x, y, s > 0.96 ? 1.9 : s > 0.8 ? 1.2 : 0.7, 0, Math.PI * 2); g.fill();
    }
  });
}
function labelSprite(text, color, scale) {
  /* Fit the whole text with generous horizontal padding: shrink the font only if it would not fit, never clip. */
  const W = 1024, H = 112, PAD = 72;
  let fontPx = 44;
  const t = canvasTexture(W, H, (g) => {
    g.clearRect(0, 0, W, H);
    g.font = "600 " + fontPx + "px system-ui, sans-serif";
    let tw = g.measureText(text).width;
    if (tw + g.lineWidth > W - PAD * 2) {
      fontPx = Math.max(22, Math.floor(fontPx * (W - PAD * 2) / (tw + 10)));
      g.font = "600 " + fontPx + "px system-ui, sans-serif";
      tw = g.measureText(text).width;
    }
    g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 9; g.strokeStyle = "rgba(2,4,10,0.9)"; g.strokeText(text, W / 2, H / 2 + 2);
    g.fillStyle = color; g.fillText(text, W / 2, H / 2 + 2);
    g.__fit = { textWidth: tw, fontPx };
  });
  const sc = scale || 1.5;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
  /* same world height per label as before (scale * 96/512), width follows the wider canvas */
  const hgt = sc * 96 / 512;
  s.scale.set(hgt * W / H, hgt, 1);
  s.userData.label = text;
  return s;
}
function shortLabel(s) { s = String(s || ""); return s.length > 20 ? s.slice(0, 18) + "\u2026" : s; }

/* star positions: a gentle rising arc in 3D above the table, two rows when there are many steps */
function layout(n) {
  const out = [];
  const rows = n > 14 ? 2 : 1;
  const per = Math.ceil(n / rows);
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / per), k = i % per, count = Math.min(per, n - row * per);
    const t = count === 1 ? 0.5 : k / (count - 1);
    const x = (t - 0.5) * 5.6;
    const z = -Math.cos((t - 0.5) * Math.PI) * 0.9 + (row ? 1.1 : -0.3) + (rows === 1 ? 0.6 : 0);
    const y = 1.55 + Math.sin(t * Math.PI) * 0.75 + row * 1.05 + (k % 2 ? 0.1 : -0.1);
    out.push(new THREE.Vector3(x, y, z));
  }
  return out;
}

function start() {
  const room = $("vh-room"), canvas = $("br-canvas");
  const html = document.documentElement;
  if (!room || !canvas) return;
  if (!webglOK()) { html.setAttribute("data-bridge", "fallback"); return; }

  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" }); }
  catch (_) { html.setAttribute("data-bridge", "fallback"); return; }
  const LITE = Math.min(window.innerWidth, window.innerHeight) < 500 || (navigator.hardwareConcurrency || 8) <= 4;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, LITE ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x03040a);
  scene.fog = new THREE.FogExp2(0x04060e, 0.018);
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

  /* ---------- deep space seen through the forward viewport ---------- */
  const spaceTex = spaceTexture(); spaceTex.wrapS = THREE.RepeatWrapping;
  const space = new THREE.Mesh(new THREE.SphereGeometry(180, 40, 24), new THREE.MeshBasicMaterial({ map: spaceTex, side: THREE.BackSide, fog: false, toneMapped: false }));
  space.rotation.y = 2.2; scene.add(space);
  const drift = new THREE.Points(
    (() => { const n = LITE ? 300 : 700, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const r = 60 + Math.random() * 90, th = Math.random() * Math.PI * 2, ph = Math.acos(2 * Math.random() - 1); a[i * 3] = r * Math.sin(ph) * Math.cos(th); a[i * 3 + 1] = r * Math.cos(ph); a[i * 3 + 2] = r * Math.sin(ph) * Math.sin(th); } const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(a, 3)); return g; })(),
    new THREE.PointsMaterial({ color: 0xdfe8ff, size: 0.55, transparent: true, opacity: 0.8, fog: false, depthWrite: false }));
  scene.add(drift);

  /* ---------- bridge shell ---------- */
  const hullT = hullTexture(); hullT.wrapS = hullT.wrapT = THREE.RepeatWrapping; hullT.repeat.set(6, 2);
  const hullM = new THREE.MeshStandardMaterial({ map: hullT, color: 0x9aa3b5, roughness: 0.55, metalness: 0.75 });
  const darkM = new THREE.MeshStandardMaterial({ color: 0x11151d, roughness: 0.5, metalness: 0.8 });
  const trimM = new THREE.MeshStandardMaterial({ color: 0x3a4252, roughness: 0.35, metalness: 0.9 });
  const R = 13;

  const deck = new THREE.Mesh(new THREE.CircleGeometry(R, 64), new THREE.MeshStandardMaterial({ map: deckTexture(), roughness: 0.45, metalness: 0.6 }));
  deck.rotation.x = -Math.PI / 2; scene.add(deck);
  /* deck accent rings and radial strips */
  const accent = (radius, color, w) => { const m = new THREE.Mesh(new THREE.RingGeometry(radius - w, radius + w, 96), new THREE.MeshBasicMaterial({ color, toneMapped: false, side: THREE.DoubleSide })); m.rotation.x = -Math.PI / 2; m.position.y = 0.012; scene.add(m); return m; };
  accent(3.3, 0x8a63d8, 0.05); accent(4.6, 0x46e6ff, 0.035); accent(7.2, 0xc9a24e, 0.03);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; const s = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 5.2), new THREE.MeshBasicMaterial({ color: i % 3 === 0 ? 0xc9a24e : 0x2f7f9a, toneMapped: false })); s.rotation.x = -Math.PI / 2; s.rotation.z = -a; s.position.set(Math.sin(a) * 9.6, 0.011, Math.cos(a) * 9.6); scene.add(s); }

  /* curved outer hull wall behind the camera and to the sides, open toward the viewport */
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 7.5, 64, 1, true, Math.PI * 1.5, Math.PI * 1.0), new THREE.MeshStandardMaterial({ map: hullT, color: 0x8d96a8, roughness: 0.6, metalness: 0.7, side: THREE.BackSide }));
  wall.position.y = 3.75; scene.add(wall);
  /* armoured hull ribs */
  const ribM = new THREE.MeshStandardMaterial({ color: 0x2b3140, roughness: 0.4, metalness: 0.85 });
  for (let i = 0; i <= 14; i++) {
    const a = Math.PI * 0.64 + (i / 14) * Math.PI * 1.72;
    const rib = new THREE.Mesh(new THREE.BoxGeometry(0.42, 7.4, 0.7), ribM);
    rib.position.set(Math.sin(a) * (R - 0.3), 3.7, Math.cos(a) * (R - 0.3)); rib.rotation.y = a; scene.add(rib);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.08, 5.2, 0.04), new THREE.MeshBasicMaterial({ color: i % 2 ? 0x46e6ff : 0x8a63d8, toneMapped: false }));
    strip.position.set(Math.sin(a) * (R - 0.67), 3.6, Math.cos(a) * (R - 0.67)); strip.rotation.y = a; scene.add(strip);
  }
  /* ceiling dome with recessed lights */
  const ceil = new THREE.Mesh(new THREE.SphereGeometry(R + 0.5, 40, 12, 0, Math.PI * 2, 0, Math.PI / 2.6), new THREE.MeshStandardMaterial({ color: 0x141923, roughness: 0.6, metalness: 0.7, side: THREE.BackSide }));
  ceil.position.y = 6.2; scene.add(ceil);
  const ceilRing = new THREE.Mesh(new THREE.TorusGeometry(6.5, 0.08, 8, 80), new THREE.MeshBasicMaterial({ color: 0xbcd8ff, toneMapped: false }));
  ceilRing.rotation.x = Math.PI / 2; ceilRing.position.y = 7.3; scene.add(ceilRing);

  /* ---------- panoramic curved forward viewport (looking toward -z) ---------- */
  const VW0 = Math.PI * 1.02, VWL = Math.PI * 0.96; /* window arc centred on -z (angle pi in three cylinder coords) */
  const frameM = new THREE.MeshStandardMaterial({ color: 0x262c38, roughness: 0.4, metalness: 0.85 });
  const sill = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.1, R - 0.1, 1.25, 48, 1, true, VW0, VWL), new THREE.MeshStandardMaterial({ map: hullT, color: 0x8d96a8, roughness: 0.55, metalness: 0.75, side: THREE.DoubleSide }));
  sill.position.y = 0.62; scene.add(sill);
  const sillTop = new THREE.Mesh(new THREE.TorusGeometry(R - 0.1, 0.12, 8, 80, VWL), frameM); sillTop.rotation.x = Math.PI / 2; sillTop.rotation.z = VW0; sillTop.position.y = 1.25; scene.add(sillTop);
  const header = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.1, R - 0.1, 1.6, 48, 1, true, VW0, VWL), new THREE.MeshStandardMaterial({ map: hullT, color: 0x8d96a8, roughness: 0.55, metalness: 0.75, side: THREE.DoubleSide }));
  header.position.y = 6.7; scene.add(header);
  /* mullions: angled struts dividing the viewport */
  for (let i = 0; i <= 6; i++) {
    const a = VW0 + (i / 6) * VWL;
    const m = new THREE.Mesh(new THREE.BoxGeometry(0.26, 4.8, 0.5), frameM);
    m.position.set(Math.sin(a) * (R - 0.15), 3.6, Math.cos(a) * (R - 0.15)); m.rotation.y = a; scene.add(m);
  }
  const glowStrip = new THREE.Mesh(new THREE.TorusGeometry(R - 0.25, 0.05, 6, 80, VWL), new THREE.MeshBasicMaterial({ color: 0x46e6ff, toneMapped: false }));
  glowStrip.rotation.x = Math.PI / 2; glowStrip.rotation.z = VW0; glowStrip.position.y = 1.32; scene.add(glowStrip);
  /* faint glass sheen */
  const glass = new THREE.Mesh(new THREE.CylinderGeometry(R - 0.2, R - 0.2, 4.7, 48, 1, true, VW0, VWL), new THREE.MeshBasicMaterial({ color: 0x88bbff, transparent: true, opacity: 0.045, side: THREE.DoubleSide, depthWrite: false }));
  glass.position.y = 3.6; scene.add(glass);

  /* ---------- angled side consoles ---------- */
  function consoleBank(side) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.95, 1.1), darkM); base.position.y = 0.48; g.add(base);
    const top = new THREE.Mesh(new THREE.BoxGeometry(3.7, 0.08, 1.2), trimM); top.position.y = 0.98; top.rotation.x = -0.32; g.add(top);
    const scr = canvasTexture(512, 160, (c, w, h) => {
      c.fillStyle = "#04101c"; c.fillRect(0, 0, w, h);
      c.strokeStyle = "rgba(70,230,255,0.55)"; c.lineWidth = 2;
      for (let i = 0; i < 5; i++) { c.beginPath(); for (let x = 0; x < w; x += 8) { const y = 30 + i * 26 + Math.sin(x * 0.04 + i) * 10; x ? c.lineTo(x, y) : c.moveTo(x, y); } c.stroke(); }
      c.fillStyle = "rgba(242,207,126,0.8)"; for (let i = 0; i < 9; i++) c.fillRect(20 + i * 54, 134, 30, 12);
    });
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 0.95), new THREE.MeshBasicMaterial({ map: scr, toneMapped: false }));
    screen.position.set(0, 1.03, 0.02); screen.rotation.x = -Math.PI / 2 + 0.32 + Math.PI / 2 - Math.PI / 2; screen.rotation.x = -1.25; g.add(screen);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.04, 0.05), new THREE.MeshBasicMaterial({ color: side < 0 ? 0x8a63d8 : 0xc9a24e, toneMapped: false })); lip.position.set(0, 0.9, 0.57); g.add(lip);
    g.position.set(side * 6.4, 0, -3.6); g.rotation.y = side * -0.62;
    scene.add(g);
  }
  consoleBank(-1); consoleBank(1);

  /* ---------- exterior vista through the forward viewport (2026-12-29): the Clover Kingdom castle keep, the Domain Street
     avenue with its plots and lamps, and the horizon mountains below the ship, starfield above, so Room 1 and Room 2 read as
     one continuous world. Low-poly, fog off, drawn beyond the viewport glass. ---------- */
  const vista = new THREE.Group(); vista.name = "KingdomVista"; vista.position.y = 20; scene.add(vista);
  const noFog = (o) => Object.assign({ fog: false }, o);
  {
    const GY = -46; /* ground level of the kingdom below the bridge */
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), new THREE.MeshBasicMaterial(noFog({ color: 0x1d2a22 })));
    ground.rotation.x = -Math.PI / 2; ground.position.set(0, GY, -300); vista.add(ground);
    /* Domain Street avenue running away from the castle toward the horizon */
    const avenue = new THREE.Mesh(new THREE.PlaneGeometry(9, 520), new THREE.MeshBasicMaterial(noFog({ color: 0x4a453d })));
    avenue.rotation.x = -Math.PI / 2; avenue.position.set(0, GY + 0.1, -300); vista.add(avenue);
    for (const sx of [-4.7, 4.7]) {
      const ln = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 520), new THREE.MeshBasicMaterial(noFog({ color: 0x46e6ff, toneMapped: false })));
      ln.rotation.x = -Math.PI / 2; ln.position.set(sx, GY + 0.15, -300); vista.add(ln);
    }
    /* domain plots either side of the avenue, with marker posts */
    const plotCols = [[-14, 0x6b5a3a], [14, 0x55627a], [-27, 0x4d5244], [27, 0x4d5244]];
    const plotM = plotCols.map(([, c]) => new THREE.MeshBasicMaterial(noFog({ color: c })));
    const edgeM = new THREE.LineBasicMaterial(noFog({ color: 0x9fd8ff }));
    const postM = new THREE.MeshBasicMaterial(noFog({ color: 0x8a8174 }));
    for (let row = 0; row < 14; row++) {
      const z = -70 - row * 17;
      plotCols.forEach(([x], ci) => {
        const slab = new THREE.Mesh(new THREE.BoxGeometry(10, 0.3, 10), plotM[ci]); slab.position.set(x, GY + 0.2, z); vista.add(slab);
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(10, 0.3, 10)), edgeM); edge.position.copy(slab.position); vista.add(edge);
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.7, 3, 0.7), postM); post.position.set(x + (x < 0 ? 4 : -4), GY + 1.6, z); vista.add(post);
      });
    }
    /* street lamps with glowing cyan rune crystals */
    const lampM = new THREE.MeshBasicMaterial(noFog({ color: 0x23262b }));
    const cryM = new THREE.MeshBasicMaterial(noFog({ color: 0x8cefff, toneMapped: false }));
    for (let i = 0; i < 18; i++) {
      const z = -62 - i * 14;
      for (const sx of [-5.6, 5.6]) {
        const post = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 4.6, 6), lampM); post.position.set(sx, GY + 2.3, z); vista.add(post);
        const cry = new THREE.Mesh(new THREE.OctahedronGeometry(0.55), cryM); cry.position.set(sx, GY + 4.9, z); vista.add(cry);
      }
    }
    /* the Clover Kingdom castle: round stone keep, conical roof, cyan ring, gold halo, banners, warm lit door.
       Placed ahead-left of the avenue so the bridge looks past it down the Domain Street. */
    const castle = new THREE.Group(); castle.position.set(-34, GY, -118); vista.add(castle);
    const stoneM = new THREE.MeshBasicMaterial(noFog({ color: 0x6e675c }));
    const keep = new THREE.Mesh(new THREE.CylinderGeometry(11, 11.5, 15, 28), stoneM); keep.position.y = 7.5; castle.add(keep);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(12.2, 10, 28), new THREE.MeshBasicMaterial(noFog({ color: 0x2c3138 }))); roof.position.y = 20; castle.add(roof);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(11.4, 0.22, 6, 64), new THREE.MeshBasicMaterial(noFog({ color: 0x46e6ff, toneMapped: false }))); ring.rotation.x = Math.PI / 2; ring.position.y = 14.4; castle.add(ring);
    const halo = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.16, 8, 40), new THREE.MeshBasicMaterial(noFog({ color: 0xe3c272, toneMapped: false }))); halo.rotation.x = Math.PI / 2; halo.position.y = 27.2; castle.add(halo);
    for (const a of [-0.34, 0.34]) { const b = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 5.6), new THREE.MeshBasicMaterial(noFog({ color: 0x8a1818, side: THREE.DoubleSide }))); b.position.set(11.2 * Math.sin(a), 8.5, 11.2 * Math.cos(a)); b.rotation.y = a; castle.add(b); }
    const door = new THREE.Mesh(new THREE.PlaneGeometry(3, 5), new THREE.MeshBasicMaterial(noFog({ color: 0xffc27a, toneMapped: false }))); door.position.set(0, 2.5, 11.55); castle.add(door);
    /* side towers */
    for (const sx of [-16, 16]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(3.6, 4, 19, 16), stoneM); t.position.set(sx, 9.5, -2); castle.add(t);
      const tr = new THREE.Mesh(new THREE.ConeGeometry(4.4, 6, 16), new THREE.MeshBasicMaterial(noFog({ color: 0x2c3138 }))); tr.position.set(sx, 22, -2); castle.add(tr);
    }
    /* horizon mountains all round */
    const mtnM = new THREE.MeshBasicMaterial(noFog({ color: 0x56658a }));
    for (let i = 0; i < 40; i++) {
      const a = (i / 40) * Math.PI * 2, d = 520 + ((i * 37) % 90), h = 40 + ((i * 53) % 70), w = 70 + ((i * 29) % 80);
      const m = new THREE.Mesh(new THREE.ConeGeometry(w, h, 7), mtnM);
      m.position.set(Math.sin(a) * d, GY + h / 2 - 2, -120 + Math.cos(a) * d); vista.add(m);
    }
    /* a faint horizon glow line where land meets the starry sky */
    const horizon = new THREE.Mesh(new THREE.CylinderGeometry(560, 560, 10, 64, 1, true), new THREE.MeshBasicMaterial(noFog({ color: 0x6d5f9a, transparent: true, opacity: 0.22, side: THREE.BackSide, depthWrite: false })));
    horizon.position.set(0, GY + 4, -120); vista.add(horizon);
  }

  /* ---------- central holographic star-map table ---------- */
  const table = new THREE.Group(); table.name = "HoloTable"; scene.add(table);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(2.35, 2.7, 0.85, 64), new THREE.MeshStandardMaterial({ color: 0x1b202b, roughness: 0.4, metalness: 0.85 }));
  base.position.y = 0.425; table.add(base);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(2.36, 0.07, 10, 96), new THREE.MeshBasicMaterial({ color: 0xc9a24e, toneMapped: false }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.86; table.add(rim);
  const surface = new THREE.Mesh(new THREE.CircleGeometry(2.25, 64), new THREE.MeshStandardMaterial({ color: 0x070b14, roughness: 0.2, metalness: 0.6, emissive: 0x1a1240, emissiveIntensity: 0.8 }));
  surface.rotation.x = -Math.PI / 2; surface.position.y = 0.855; table.add(surface);
  const projRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.8, 64), new THREE.MeshBasicMaterial({ color: 0xb98cff, toneMapped: false, side: THREE.DoubleSide }));
  projRing.rotation.x = -Math.PI / 2; projRing.position.y = 0.862; table.add(projRing);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.71, 2.71, 0.06, 64, 1, true), new THREE.MeshBasicMaterial({ color: 0x46e6ff, toneMapped: false }));
  band.position.y = 0.3; table.add(band);
  const cone = new THREE.Mesh(new THREE.CylinderGeometry(3.0, 0.6, 2.6, 48, 1, true), new THREE.MeshBasicMaterial({ color: 0x9d7bff, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  cone.position.y = 0.86 + 1.3; table.add(cone);

  const glow = glowTexture();
  const holo = new THREE.Group(); holo.name = "HoloConstellation"; table.add(holo);
  const pickables = [];
  let starInfo = [];

  function clearHolo() {
    while (holo.children.length) {
      const c = holo.children.pop();
      c.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); } });
    }
    pickables.length = 0; starInfo = [];
  }
  function starShape(outer, inner) {
    const sh = new THREE.Shape();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? inner : outer; const a = Math.PI / 2 + i * Math.PI / 5; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? sh.lineTo(x, y) : sh.moveTo(x, y); }
    sh.closePath();
    return new THREE.ShapeGeometry(sh);
  }
  const STAR_GEO = starShape(0.26, 0.11);
  const DIAMOND_GEO = new THREE.OctahedronGeometry(0.11);

  function buildHolo(snap) {
    clearHolo();
    const map = snap && snap.map;
    const title = $("br-map-title");
    if (!map || !map.steps.length) {
      if (title) title.textContent = "No map yet. Open the Map Console and name a desire, or pick a Kingdom map.";
      const idle = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0x9d7bff, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      idle.scale.set(1.6, 1.6, 1); idle.position.set(0, 1.7, 0); holo.add(idle);
      return;
    }
    if (title) title.textContent = map.title;
    const pts = layout(map.steps.length);
    for (let i = 0; i < pts.length - 1; i++) {
      const lit = map.steps[i].state === "done";
      const geo = new THREE.BufferGeometry().setFromPoints([pts[i], pts[i + 1]]);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: lit ? COLORS.lit : COLORS.link, transparent: true, opacity: lit ? 0.95 : 0.6, toneMapped: false }));
      holo.add(line);
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(lit ? 0.025 : 0.014, lit ? 0.025 : 0.014, pts[i].distanceTo(pts[i + 1]), 6, 1, true),
        new THREE.MeshBasicMaterial({ color: lit ? COLORS.lit : 0x7fa4ff, transparent: true, opacity: lit ? 0.55 : 0.3, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      beam.position.copy(pts[i]).add(pts[i + 1]).multiplyScalar(0.5);
      beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(pts[i + 1], pts[i]).normalize());
      holo.add(beam);
    }
    map.steps.forEach((s, i) => {
      const p = pts[i];
      const g = new THREE.Group(); g.position.copy(p); holo.add(g);
      const col = COLORS[s.state] || COLORS.ahead;
      const star = new THREE.Mesh(STAR_GEO, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide, toneMapped: false }));
      star.scale.setScalar(s.state === "current" ? 1.35 : 1);
      g.add(star);
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col, transparent: true, opacity: s.state === "ahead" ? 0.45 : 0.85, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
      halo.scale.setScalar(s.state === "current" ? 1.7 : 1.05); g.add(halo);
      /* invisible larger hit sphere so stars are easy to tap on phones */
      const hit = new THREE.Mesh(new THREE.SphereGeometry(0.42, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
      hit.userData.step = i; g.add(hit); pickables.push(hit);
      const num = labelSprite(s.state === "done" ? "\u2713" : s.code, s.state === "done" ? "#2a1f05" : "#f4f7ff", 0.42);
      num.position.z = 0.02; num.scale.set(0.42, 0.42 * 96 / 512 * 2.2); g.add(num);
      let ring = null;
      if (s.state === "current") {
        ring = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.025, 8, 48), new THREE.MeshBasicMaterial({ color: 0xd9c2ff, toneMapped: false }));
        g.add(ring);
        const here = labelSprite("YOU ARE HERE", "#e2d0ff", 1.3); here.position.y = 0.62; g.add(here);
      }
      if (i === snap.selected) {
        const sel = new THREE.Mesh(new THREE.TorusGeometry(0.6, 0.02, 8, 48), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, toneMapped: false }));
        g.add(sel);
      }
      if (s.lock) { const d = new THREE.Mesh(DIAMOND_GEO, new THREE.MeshBasicMaterial({ color: COLORS.lock, toneMapped: false })); d.position.set(0.36, 0.3, 0); g.add(d); }
      /* titles alternate above / below their star so neighbours never overlap; the current star keeps its title below */
      const above = i % 2 === 1 && s.state !== "current";
      const lab = labelSprite(shortLabel(s.title), s.state === "done" ? "#f6e2ad" : s.state === "current" ? "#e6d8ff" : "#b9cdf0", 1.45);
      lab.position.y = above ? 0.5 : -0.44; g.add(lab);
      /* thin projector ray from the table surface up to the star */
      const ray = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(p.x, 0.87, p.z), p]), new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.18, toneMapped: false }));
      holo.add(ray);
      starInfo.push({ i, group: g, star, ring, state: s.state });
    });
  }

  /* ---------- Valhalla, Saint Chevalier and Sage on bridge pedestals ----------
     Rule (2026-12-29): Sage travels with the person into every room, so all 3 SI archetypes stand on the bridge.
     Each pedestal and figure is a click target that opens that archetype's 1-on-1 chat. */
  const figures = [];
  const archetypeRoots = {};
  const figureHits = [];
  const portrait = window.innerWidth / window.innerHeight < 0.8;
  function figure(id, url, x, z, color, name, role, opts) {
    opts = opts || {};
    const g = new THREE.Group(); g.position.set(x, 0, z); g.name = "archetype-" + id; scene.add(g);
    const pedScale = opts.pedScale || 1;
    const ped = new THREE.Mesh(new THREE.CylinderGeometry(0.95 * pedScale, 1.1 * pedScale, 0.22, 40), new THREE.MeshStandardMaterial({ color: 0x1a1f2a, roughness: 0.35, metalness: 0.9 }));
    ped.position.y = 0.11; g.add(ped);
    const ringM = new THREE.MeshBasicMaterial({ color, toneMapped: false });
    const pr = new THREE.Mesh(new THREE.TorusGeometry(0.98 * pedScale, opts.ringTube || 0.035, 8, 64), ringM);
    pr.rotation.x = Math.PI / 2; pr.position.y = 0.23; g.add(pr);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.85 * pedScale, 0.95 * pedScale, 3.4, 32, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.05, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
    shaft.position.y = 1.9; g.add(shaft);
    const figH = opts.height || 3.1;
    const entry = { id, group: g, ring: pr, ringColor: color, mesh: null, name, role };
    new THREE.TextureLoader().load(url, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      const aspect = tex.image.width / tex.image.height;
      const h = figH, w = h * aspect;
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.08, side: THREE.DoubleSide, toneMapped: false }));
      m.position.y = 0.22 + h / 2; m.userData.archetype = id; g.add(m); entry.mesh = m; figureHits.push(m);
    });
    /* invisible hit volume around the pedestal and figure so a tap anywhere on them opens the 1-on-1 chat */
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(1.15 * pedScale + 0.25, 1.15 * pedScale + 0.25, figH + 0.4, 12), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));
    hit.position.y = (figH + 0.4) / 2; hit.userData.archetype = id; g.add(hit); figureHits.push(hit);
    ped.userData.archetype = id; figureHits.push(ped);
    const tagY = 0.22 + figH + 0.3;
    const tag = labelSprite(name, "#f1e6c0", 1.6); tag.position.set(0, tagY + 0.26, 0); g.add(tag);
    const sub = labelSprite(role, "#9fb0c8", 1.5); sub.position.set(0, tagY, 0); g.add(sub);
    /* phones: nudge side labels inward so the screen edge never clips them */
    if (portrait && Math.abs(x) > 2.5) { const dx = x < 0 ? 0.62 : -1.15; tag.position.x += dx; sub.position.x += dx; }
    if (portrait) { tag.scale.multiplyScalar(0.86); sub.scale.multiplyScalar(0.86); }
    entry.labels = [tag, sub];
    figures.push(g); archetypeRoots[id] = entry;
    return entry;
  }
  figure("valhalla", "/valhalla/art/valhalla-cut.png", portrait ? -3.2 : -4.3, 0.9, 0x9d6bff, "Valhalla", "Generates and updates the map");
  figure("saint-chevalier", "/valhalla/art/saint-chevalier-cut.png", portrait ? 3.2 : 4.3, 0.9, 0xe0a050, "Saint Chevalier", "Sets the standards");
  /* Sage: companion pedestal at the front-right of the bridge deck, warm gold ring, Sage's approved v06 look cut out from the repo reference. */
  figure("sage", "/valhalla/art/sage-cut.png", portrait ? 1.35 : 3.35, portrait ? 4.3 : 2.7, 0xf2cf7e, "Sage", "Travels with you · Teacher", { height: portrait ? 1.65 : 1.55, pedScale: 0.86, ringTube: 0.05 });

  /* ---------- lights ---------- */
  scene.add(new THREE.HemisphereLight(0x9fb8e8, 0x0a0c14, 0.9));
  const key = new THREE.DirectionalLight(0xdfe8ff, 1.1); key.position.set(2, 8, 6); scene.add(key);
  const holoLight = new THREE.PointLight(0xa98cff, 18, 14, 2); holoLight.position.set(0, 3.2, 0); scene.add(holoLight);
  const viewLight = new THREE.PointLight(0x8fb4ff, 10, 30, 2); viewLight.position.set(0, 4, -9); scene.add(viewLight);

  /* ---------- camera orbit ---------- */
  const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const target = new THREE.Vector3(0, 2.0, -0.2);
  const HOME = { theta: 0, phi: 1.2, radius: 9.6 };
  const orbit = { theta: HOME.theta, phi: HOME.phi, radius: HOME.radius };
  function fitRadius() {
    const a = camera.aspect;
    return a < 1.1 ? 10.8 : HOME.radius; /* stay inside the hull (radius 13) on every screen */
  }
  function applyCamera(t) {
    const breathe = reduce ? 0 : Math.sin(t * 0.35) * 0.025;
    const r = orbit.radius;
    const phi = orbit.phi + breathe;
    camera.position.set(
      target.x + r * Math.sin(phi) * Math.sin(orbit.theta),
      target.y + r * Math.cos(phi),
      target.z + r * Math.sin(phi) * Math.cos(orbit.theta)
    );
    camera.lookAt(target);
  }
  function resetView() { orbit.theta = HOME.theta; orbit.phi = HOME.phi; orbit.radius = fitRadius(); }
  resize();
  resetView();

  /* pointer: drag orbits, a short press picks a star */
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  let down = null;
  canvas.addEventListener("pointerdown", (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now(), theta: orbit.theta, phi: orbit.phi, moved: false, id: e.pointerId }; try { canvas.setPointerCapture(e.pointerId); } catch (_) {} });
  canvas.addEventListener("pointermove", (e) => {
    if (!down || e.pointerId !== down.id) {
      /* hover cursor */
      if (e.pointerType === "mouse") {
        const a = archetypeAt(e);
        setHover(a);
        canvas.style.cursor = a || pickAt(e) >= 0 ? "pointer" : "grab";
      }
      return;
    }
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (Math.hypot(dx, dy) > 6) down.moved = true;
    if (down.moved) {
      orbit.theta = THREE.MathUtils.clamp(down.theta - dx * 0.006, -1.25, 1.25);
      orbit.phi = THREE.MathUtils.clamp(down.phi - dy * 0.004, 0.72, 1.42);
    }
  });
  function setRay(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
  }
  function pickAt(e) {
    setRay(e);
    const hits = ray.intersectObjects(pickables, false);
    return hits.length ? hits[0].object.userData.step : -1;
  }
  /* archetype under the pointer (pedestal, figure or its hit volume), nearest first */
  function archetypeAt(e) {
    setRay(e);
    const hits = ray.intersectObjects(figureHits, false);
    for (const h of hits) if (h.object.userData.archetype) return h.object.userData.archetype;
    return null;
  }
  let hoveredArchetype = null;
  function setHover(id) {
    if (hoveredArchetype === id) return;
    if (hoveredArchetype && archetypeRoots[hoveredArchetype]) {
      const prev = archetypeRoots[hoveredArchetype];
      prev.ring.material.color.setHex(prev.ringColor); prev.ring.scale.set(1, 1, 1);
    }
    hoveredArchetype = id;
    if (id && archetypeRoots[id]) {
      const cur = archetypeRoots[id];
      cur.ring.material.color.setHex(0xffffff); cur.ring.scale.set(1.08, 1.08, 1.08);
    }
    canvas.setAttribute("data-hover-archetype", id || "");
  }
  function openTalk(id, via) {
    if (!id) return;
    document.dispatchEvent(new CustomEvent("ckw:bridge-talk", { detail: { archetype: id, via: via || "figure" } }));
  }
  canvas.addEventListener("pointerup", (e) => {
    if (!down || e.pointerId !== down.id) return;
    const wasDrag = down.moved; down = null;
    if (wasDrag) return;
    const who = archetypeAt(e);
    if (who) { openTalk(who, "figure"); return; }
    const i = pickAt(e);
    if (i >= 0) {
      document.dispatchEvent(new CustomEvent("ckw:valhalla-pick", { detail: { index: i } }));
      document.dispatchEvent(new CustomEvent("ckw:bridge-star-picked", { detail: { index: i } }));
    }
  });
  canvas.addEventListener("pointercancel", () => { down = null; });
  canvas.addEventListener("pointerleave", () => setHover(null));
  canvas.addEventListener("wheel", (e) => { e.preventDefault(); orbit.radius = THREE.MathUtils.clamp(orbit.radius + e.deltaY * 0.006, 6.2, 24); }, { passive: false });

  function resize() {
    const w = canvas.clientWidth || window.innerWidth, h = canvas.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = camera.aspect < 0.6 ? 84 : camera.aspect < 0.8 ? 72 : camera.aspect < 1.1 ? 60 : 50;
    camera.updateProjectionMatrix();
  }
  window.addEventListener("resize", () => { const before = orbit.radius; resize(); if (Math.abs(before - fitRadius()) > 0.01 && !down) orbit.radius = fitRadius(); });
  resize();

  /* ---------- map updates from star.js ---------- */
  let lastSnap = window.CKWValhallaBridgeState || null;
  document.addEventListener("ckw:valhalla-map", (e) => { lastSnap = e.detail; buildHolo(lastSnap); });
  buildHolo(lastSnap);

  /* ---------- HUD ---------- */
  html.setAttribute("data-bridge", "3d");
  const resetBtn = $("br-reset"); if (resetBtn) resetBtn.addEventListener("click", resetView);
  const toggle = $("br-console-toggle"), panel = $("br-console"), closeBtn = $("br-console-close");
  function setConsole(open) {
    if (!panel) return;
    panel.hidden = !open;
    if (toggle) { toggle.setAttribute("aria-expanded", open ? "true" : "false"); toggle.textContent = open ? "Hide Map Console" : "Map Console"; }
    html.setAttribute("data-console", open ? "open" : "closed");
  }
  if (toggle) toggle.addEventListener("click", () => setConsole(panel.hidden));
  if (closeBtn) closeBtn.addEventListener("click", () => { setConsole(false); if (toggle) toggle.focus(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && panel && !panel.hidden) setConsole(false); });
  document.addEventListener("ckw:bridge-star-picked", () => setConsole(true));
  setConsole(false);
  function syncRank() {
    const src = $("st-rank-tier"), dst = $("br-rank-tier");
    if (src && dst) dst.textContent = src.textContent;
  }
  syncRank();
  document.addEventListener("ckw:valhalla-open", () => { setTimeout(() => { syncRank(); resize(); }, 0); });
  const rankEl = $("st-rank-tier");
  if (rankEl && window.MutationObserver) new MutationObserver(syncRank).observe(rankEl, { childList: true, characterData: true, subtree: true });

  /* ---------- loop ---------- */
  const t0 = performance.now();
  let frames = 0;
  function loop() {
    requestAnimationFrame(loop);
    if (room.hidden || document.hidden) return;
    const t = (performance.now() - t0) / 1000;
    space.rotation.y += reduce ? 0 : 0.00012;
    drift.rotation.y -= reduce ? 0 : 0.0002;
    holo.rotation.y = reduce ? 0 : Math.sin(t * 0.18) * 0.12;
    starInfo.forEach((s) => {
      s.star.quaternion.copy(camera.quaternion);
      if (s.ring && !reduce) { const k = 1 + Math.sin(t * 3) * 0.12; s.ring.scale.set(k, k, k); s.ring.quaternion.copy(camera.quaternion); }
    });
    Object.values(archetypeRoots).forEach((e) => { if (e.mesh) e.mesh.rotation.y = Math.atan2(camera.position.x - e.group.position.x, camera.position.z - e.group.position.z); });
    projRing.rotation.z = t * 0.4;
    applyCamera(t);
    renderer.render(scene, camera);
    frames++;
  }
  loop();

  /* review hooks used by the browser checks */
  window.__CKW_BRIDGE = {
    mode: () => html.getAttribute("data-bridge"),
    frames: () => frames,
    stars: () => starInfo.length,
    map: () => (lastSnap && lastSnap.map ? { title: lastSnap.map.title, steps: lastSnap.map.steps.length, selected: lastSnap.selected } : null),
    starScreen: (i) => {
      const s = starInfo[i]; if (!s) return null;
      const v = s.group.getWorldPosition(new THREE.Vector3()).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height, z: v.z };
    },
    vistaScreen: () => {
      const v = vista.getObjectByName("KingdomVista");
      const c = new THREE.Vector3(-34, -46 + 20, -118).project(camera);
      const r = canvas.getBoundingClientRect();
      return { castle: { x: r.left + (c.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height, z: c.z }, children: vista.children.length, cam: camera.position.toArray().map((n) => +n.toFixed(2)) };
    },
    figureScreen: (k) => {
      const e = typeof k === "string" ? archetypeRoots[k] : figures[k] && archetypeRoots[Object.keys(archetypeRoots)[k]];
      const m = e && e.mesh; if (!m) return null;
      const v = m.getWorldPosition(new THREE.Vector3()).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    },
    resetView,
    archetypes: () => Object.keys(archetypeRoots),
    figureLoaded: (id) => !!(archetypeRoots[id] && archetypeRoots[id].mesh),
    labelScreen: (id) => {
      const e = archetypeRoots[id]; if (!e) return null;
      const r = canvas.getBoundingClientRect();
      return e.labels.map((l) => {
        const c = l.getWorldPosition(new THREE.Vector3()).project(camera);
        const half = l.scale.x / 2;
        const wp = l.getWorldPosition(new THREE.Vector3());
        const right = camera.getWorldDirection(new THREE.Vector3()).cross(camera.up).normalize();
        const a = wp.clone().addScaledVector(right, -half).project(camera), b = wp.clone().addScaledVector(right, half).project(camera);
        return { text: l.userData.label, left: r.left + (a.x + 1) / 2 * r.width, right: r.left + (b.x + 1) / 2 * r.width, y: r.top + (1 - c.y) / 2 * r.height };
      });
    },
    figureBox: (id) => {
      const e = archetypeRoots[id]; if (!e || !e.mesh) return null;
      const r = canvas.getBoundingClientRect();
      e.mesh.updateWorldMatrix(true, false);
      const pos = e.mesh.geometry.getAttribute("position");
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (let i = 0; i < pos.count; i++) {
        const v = new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(e.mesh.matrixWorld).project(camera);
        const x = r.left + (v.x + 1) / 2 * r.width, y = r.top + (1 - v.y) / 2 * r.height;
        minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y);
      }
      return { minX, maxX, minY, maxY };
    },
    pedestalScreen: (id) => {
      const e = archetypeRoots[id]; if (!e) return null;
      const v = e.group.getWorldPosition(new THREE.Vector3()).project(camera);
      const r = canvas.getBoundingClientRect();
      return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height };
    },
    hover: () => hoveredArchetype
  };
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
