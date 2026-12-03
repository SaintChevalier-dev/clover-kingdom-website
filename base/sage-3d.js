/* Sage 3D courtyard. Vendored three.js 0.187.0 (MIT, see vendor/VERSION.txt).

   Two bodies, one courtyard:
   1. Drop-in avatar: /base/assets/sage/sage.glb (rigged GLB, PBR skin). Loaded only when
      the canvas has data-glb (or ?glb=1 for testing), so a missing file never 404s.
      See docs/sage-3d-phase6.md "Drop-in avatar slot". Rights first, always.
   2. Procedural Sage (default), the locked v06 look (Saint Chevalier, 2026-11-22): v04 face with deep
      blue eyes, no hood, pearl-white plate with brushed-gold trim and warm light seams over a
      black under-suit (stomach, glutes and knee backs plated), bare hands, halo, small gold
      horns, full white wings from between the shoulder blades, and a floating white-and-gold
      grimoire. No aura on the avatar.
      Built here in code from primitives. No downloaded or generated model. Not based on any
      copyrighted character. Armor rules: docs/archetype-armor-standard.md. */
import * as THREE from "./vendor/three.module.min.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";
import { makeHall } from "./sage-hall.js?v=11";

const GLB_URL = "/base/assets/sage/sage.glb";
/* Glyph meanings panel hook: keys match glyphParts below. Empty until the mapping from Sage's
   written intel is approved; nothing renders from it yet. Weapon slot is reserved. */
export const GLYPH_MEANINGS = { staff: null, armor: null, pauldrons: null, bracers: null, legArmor: null, halo: null, horns: null, crest: null, grimoire: null, wings: null, colors: null, weapon: null };
let glyphParts = null;
const SAGE_HEIGHT = 1.72;
const LAYER_KEY = "ckw-sage-layers-v1";
const LAYERS = [
  { id: "halo",  name: "halo glow",    socket: "HaloSocket" },
  { id: "wings", name: "wing light",   sockets: ["WingL", "WingR"] },
  { id: "armor", name: "armor seams",  socket: "ArmorSocket" },
  { id: "cape",  name: "aura",         socket: "CapeSocket" },
  { id: "crest", name: "crest glow",   socket: "CrestSocket" }
];

const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
const flags = {};
let DT_MAX = 0.05; /* ?dtmax= (review captures on slow software GL only) */
try { new URLSearchParams(location.search).forEach((v, k) => { flags[k] = v; }); } catch (e) {}
if (+flags.dtmax > 0) DT_MAX = Math.min(0.25, +flags.dtmax);
const LITE = window.innerWidth <= 900 || (navigator.hardwareConcurrency || 8) <= 4;

function hasWebGL() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch (e) { return false; }
}

function loadUnlocked() {
  try {
    const raw = localStorage.getItem(LAYER_KEY);
    const n = raw ? JSON.parse(raw).unlocked : 0;
    return Math.max(0, Math.min(LAYERS.length, Number(n) || 0));
  } catch (e) { return 0; }
}
function saveUnlocked(n) {
  try { localStorage.setItem(LAYER_KEY, JSON.stringify({ unlocked: n })); } catch (e) {}
}

function failTo2D(why) {
  console.warn("CKW Sage 3D fallback:", why);
  const yard = document.getElementById("ckw-yard");
  if (yard) yard.hidden = true;
  const still = document.getElementById("ckw-still");
  if (still) still.hidden = false; /* v06 still; the old 2D sprite is archived */
}

function bone(name, parent, x, y, z) {
  const o = new THREE.Object3D();
  o.name = name;
  o.position.set(x || 0, y || 0, z || 0);
  parent.add(o);
  return o;
}

function mat(color, extra) {
  return new THREE.MeshStandardMaterial(Object.assign({ color, roughness: 0.72, metalness: 0.05 }, extra || {}));
}
function cloth(color, sheenColor, extra) {
  return new THREE.MeshPhysicalMaterial(Object.assign({
    color, roughness: 0.82, metalness: 0, sheen: 1, sheenRoughness: 0.55,
    sheenColor: new THREE.Color(sheenColor)
  }, extra || {}));
}

/* Deterministic hash noise, so folds look the same on every load. */
function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

/* Lathe with cloth folds. pts: [radius, y, xScale?] bottom to top or top to bottom.
   fold(y01) gives fold depth (0 at the waist, more at the hem). */
function clothLathe(pts, opts) {
  const o = Object.assign({ seg: LITE ? 40 : 72, phiStart: 0, phiLength: Math.PI * 2, freq: 9, fold: () => 0, zScale: 0.8, sub: 3 }, opts || {});
  const path = [];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let k = 0; k < o.sub; k++) {
      const t = k / o.sub, a = pts[i], b = pts[i + 1];
      const s = t * t * (3 - 2 * t);
      path.push([a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * t, (a[2] || 1) + ((b[2] || 1) - (a[2] || 1)) * s]);
    }
  }
  const last = pts[pts.length - 1];
  path.push([last[0], last[1], last[2] || 1]);
  const ys = path.map((p) => p[1]);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const geo = new THREE.LatheGeometry(path.map((p) => new THREE.Vector2(Math.max(0.001, p[0]), p[1])), o.seg, o.phiStart, o.phiLength);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const ph = [hn(1) * 6, hn(2) * 6, hn(3) * 6];
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const y01 = 1 - (v.y - yMin) / Math.max(1e-6, yMax - yMin); /* 0 top, 1 bottom */
    const th = Math.atan2(v.x, v.z);
    const d = o.fold(y01);
    const wave = Math.sin(th * o.freq + ph[0] + y01 * 1.3) * 0.6 +
                 Math.sin(th * o.freq * 1.83 + ph[1] - y01 * 2.1) * 0.28 +
                 Math.sin(th * o.freq * 3.1 + ph[2]) * 0.12;
    const k = 1 + d * wave;
    /* row x-scale (shoulders wider than deep) */
    let xs = 1;
    for (let j = 0; j < path.length - 1; j++) {
      const a = path[j], b = path[j + 1];
      if ((v.y - a[1]) * (v.y - b[1]) <= 0) { const t = (v.y - a[1]) / ((b[1] - a[1]) || 1); xs = a[2] + (b[2] - a[2]) * t; break; }
    }
    pos.setXYZ(i, v.x * k * xs, v.y, v.z * k * o.zScale);
  }
  geo.computeVertexNormals();
  return geo;
}

/* Five-leaf stemless crest: five rounded leaves around a center. */
function crestGroup(material, size) {
  const g = new THREE.Group();
  const leaf = new THREE.Shape();
  leaf.moveTo(0, 0.18);
  leaf.bezierCurveTo(-0.42, 0.45, -0.46, 1.0, 0, 0.84);
  leaf.bezierCurveTo(0.46, 1.0, 0.42, 0.45, 0, 0.18);
  const geo = new THREE.ShapeGeometry(leaf, 10);
  for (let i = 0; i < 5; i++) {
    const m = new THREE.Mesh(geo, material);
    m.rotation.z = i * (Math.PI * 2 / 5);
    m.scale.setScalar(size);
    g.add(m);
  }
  const core = new THREE.Mesh(new THREE.CircleGeometry(size * 0.16, 16), material);
  core.position.z = 0.0005;
  g.add(core);
  return g;
}

function featherGeo(len, wid) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(-wid, len * 0.45, -wid * 0.25, len);
  s.quadraticCurveTo(wid * 0.9, len * 0.55, 0, 0);
  return new THREE.ShapeGeometry(s, 6);
}

/* Sage v04 look, cyberpunk-saint knight (Saint Chevalier 2026-11-22: v04 approved; t1625u leg plates
   ride the leg bones; t1626u full-range armor for fights, jumps and runs; t1629u "cyberpunk
   knight with our saint twist, highest timeline, not the technocratic one").
   Sleek articulated plates in warm gold and pearl, thin warm light seams, black flexible
   under-suit, bare hands, original face, blonde hair, gold horns, halo, white wings, and a
   floating emerald grimoire with a gold aura. Every armor plate is parented to the bone
   it rides on, so nothing floats or slides when she moves. */
function buildStandIn() {
  const root = new THREE.Group();
  root.name = "Sage";

  const hips = bone("Hips", root, 0, 0.95, 0);
  const spine = bone("Spine", hips, 0, 0.12, 0);
  const chest = bone("Chest", spine, 0, 0.18, 0);
  const neck = bone("Neck", chest, 0, 0.17, 0.0);
  const head = bone("Head", neck, 0, 0.09, 0.01);
  const shoulderL = bone("ShoulderL", chest, 0.165, 0.1, -0.01);
  const upperArmL = bone("UpperArmL", shoulderL, 0.015, 0, 0);
  const lowerArmL = bone("LowerArmL", upperArmL, 0, -0.27, 0);
  const handL = bone("HandL", lowerArmL, 0, -0.24, 0);
  const shoulderR = bone("ShoulderR", chest, -0.165, 0.1, -0.01);
  const upperArmR = bone("UpperArmR", shoulderR, -0.015, 0, 0);
  const lowerArmR = bone("LowerArmR", upperArmR, 0, -0.27, 0);
  const handR = bone("HandR", lowerArmR, 0, -0.24, 0);
  const upperLegL = bone("UpperLegL", hips, 0.085, -0.03, 0);
  const lowerLegL = bone("LowerLegL", upperLegL, 0, -0.43, 0);
  const footL = bone("FootL", lowerLegL, 0, -0.43, 0.0);
  const upperLegR = bone("UpperLegR", hips, -0.085, -0.03, 0);
  const lowerLegR = bone("LowerLegR", upperLegR, 0, -0.43, 0);
  const footR = bone("FootR", lowerLegR, 0, -0.43, 0.0);
  const haloSock = bone("HaloSocket", head, 0, 0.215, -0.03);
  const wingL = bone("WingL", chest, 0.06, 0.08, -0.13);
  const wingR = bone("WingR", chest, -0.06, 0.08, -0.13);
  const armorSock = bone("ArmorSocket", chest, 0, 0.0, 0);
  const capeSock = bone("CapeSocket", chest, 0, 0.12, -0.02);
  const crestSock = bone("CrestSocket", chest, 0, 0.07, 0.118);

  /* Materials (v06): pearl-white plate, brushed-gold trim, soft black suit, warm light seams. */
  /* v06: pearl-white ceramic-composite plate */
  const plateMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f0e8, metalness: 0.04, roughness: 0.26, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.25, sheenColor: new THREE.Color(0xfff6e4), envMapIntensity: 1.2 });
  /* v06: brushed-gold trim */
  const trimMat = new THREE.MeshPhysicalMaterial({ color: 0xdcb46a, metalness: 0.95, roughness: 0.28, envMapIntensity: 1.6, clearcoat: 0.5, clearcoatRoughness: 0.2 });
  const suitMat = new THREE.MeshPhysicalMaterial({ color: 0x15151a, roughness: 0.55, metalness: 0.1, sheen: 0.6, sheenRoughness: 0.35, sheenColor: new THREE.Color(0x5a5560) });
  const seamMat = new THREE.MeshStandardMaterial({ color: 0xfff0c8, emissive: 0xffc870, emissiveIntensity: 1.8, roughness: 0.4 });
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9a88c, roughness: 0.52, metalness: 0, sheen: 0.35, sheenRoughness: 0.5,
    sheenColor: new THREE.Color(0xff9e88), clearcoat: 0.06, clearcoatRoughness: 0.6
  });
  const hairMat = new THREE.MeshPhysicalMaterial({ color: 0xe8c47e, roughness: 0.45, metalness: 0, sheen: 1, sheenRoughness: 0.3, sheenColor: new THREE.Color(0xffe2a8), side: THREE.DoubleSide });
  const featherMat = cloth(0xf4f1ea, 0xffffff, { side: THREE.DoubleSide, roughness: 0.7, emissive: 0x000000 });
  const haloMat = new THREE.MeshStandardMaterial({ color: 0xfff0c0, emissive: 0xffd27a, emissiveIntensity: 2.2, roughness: 0.3 });

  function mesh(geo, material, parent, px, py, pz) {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = true;
    m.receiveShadow = true;
    m.position.set(px || 0, py || 0, pz || 0);
    parent.add(m);
    return m;
  }
  /* A curved armor plate: a slice of a tapered tube, wrapped around a limb axis (local Y). */
  function plate(parent, mat, rTop, rBot, h, arcStart, arcLen, px, py, pz, segs) {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, segs || 24, 3, true, arcStart, arcLen);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) { /* gentle belly so plates read as formed metal */
      v.fromBufferAttribute(p, i);
      const t = 1 - Math.pow((v.y / (h / 2)), 2);
      const k = 1 + t * 0.06;
      p.setXYZ(i, v.x * k, v.y, v.z * k);
    }
    g.computeVertexNormals();
    const m = mesh(g, mat, parent, px, py, pz);
    m.material = mat;
    if (mat === plateMat || mat === trimMat) m.material.side = THREE.DoubleSide;
    return m;
  }
  /* A thin glowing seam ring around a limb or plate edge. */
  function seam(parent, r, px, py, pz, arc, rx, sx, sz) {
    const m = mesh(new THREE.TorusGeometry(r, 0.0022, 4, 40, arc || Math.PI * 2), seamMat, parent, px, py, pz);
    m.rotation.x = rx == null ? Math.PI / 2 : rx;
    m.scale.set(sx || 1, sz || 1, 1);
    m.castShadow = false;
    return m;
  }
  plateMat.side = THREE.DoubleSide; trimMat.side = THREE.DoubleSide;

  /* ---------- Body under-suit ---------- */
  mesh(clothLathe([
    [0.118, -0.14, 1.0], [0.11, -0.02, 1.02], [0.125, 0.08, 1.1], [0.14, 0.16, 1.14],
    [0.145, 0.23, 1.22], [0.135, 0.28, 1.3], [0.095, 0.32, 1.22], [0.05, 0.36, 1.0], [0.045, 0.42, 1.0]
  ], { freq: 5, fold: () => 0.0, zScale: 0.74, sub: 2 }), suitMat, spine);
  const pelvis = mesh(new THREE.SphereGeometry(0.15, 28, 18), suitMat, hips, 0, -0.02, 0);
  pelvis.scale.set(1.0, 0.72, 0.74);
  [[upperLegL, 1], [upperLegR, -1]].forEach(([b]) => {
    mesh(new THREE.CapsuleGeometry(0.072, 0.3, 6, 18), suitMat, b, 0, -0.2, 0).scale.set(1, 1, 0.95);
  });
  [lowerLegL, lowerLegR].forEach((b) => mesh(new THREE.CapsuleGeometry(0.052, 0.32, 6, 16), suitMat, b, 0, -0.2, -0.005));
  [upperArmL, upperArmR].forEach((b) => mesh(new THREE.CapsuleGeometry(0.043, 0.2, 6, 16), suitMat, b, 0, -0.13, 0));
  [lowerArmL, lowerArmR].forEach((b) => mesh(new THREE.CapsuleGeometry(0.035, 0.18, 6, 14), suitMat, b, 0, -0.11, 0));

  /* ---------- Torso armor (rides Chest/Spine) ---------- */
  const armor = new THREE.Group();
  armor.name = "ArmorPlate";
  armor.userData.mat = plateMat;
  armorSock.add(armor);
  /* breastplate: two sculpted halves with a center ridge, open at the sides for the arms */
  const bp = clothLathe([[0.122, -0.06, 1.05], [0.142, 0.02, 1.12], [0.152, 0.1, 1.18], [0.148, 0.16, 1.24], [0.118, 0.2, 1.24], [0.08, 0.225, 1.1]],
    { phiStart: -1.35, phiLength: 2.7, freq: 2, fold: () => 0, zScale: 0.84, seg: 48, sub: 3 });
  const breast = mesh(bp, plateMat, chest, 0, -0.02, 0.004);
  breast.scale.set(0.95, 1, 1.04);
  const ridge = mesh(new THREE.BoxGeometry(0.008, 0.2, 0.01), trimMat, chest, 0, 0.06, 0.142);
  ridge.rotation.x = -0.12;
  seam(chest, 0.15, 0, -0.07, 0.0, Math.PI * 0.86, Math.PI / 2, 1.06, 0.86).rotation.z = Math.PI * 0.07;
  /* abdomen: three overlapping lames that can flex when she bends or jumps */
  for (let i = 0; i < 3; i++) {
    const lame = mesh(clothLathe([[0.12 - i * 0.004, 0.0, 1.03], [0.124 - i * 0.004, -0.04]], { phiStart: -1.35, phiLength: 2.7, fold: () => 0, zScale: 0.8, seg: 32, sub: 2 }),
      plateMat, spine, 0, 0.1 - i * 0.045, 0.006);
    lame.scale.set(1.05, 1, 1.08);
  }
  seam(spine, 0.12, 0, 0.012, 0.006, Math.PI * 0.66, Math.PI / 2, 1.05, 0.86).rotation.z = Math.PI * 0.17;
  /* v06: back lames over the lower back (ride the Spine), so the middle is covered all round */
  for (let i = 0; i < 2; i++) {
    const bl = mesh(clothLathe([[0.122 - i * 0.004, 0.0, 1.03], [0.126 - i * 0.004, -0.05]], { phiStart: Math.PI - 1.35, phiLength: 2.7, fold: () => 0, zScale: 0.8, seg: 32, sub: 2 }),
      plateMat, spine, 0, 0.1 - i * 0.045, -0.006);
    bl.scale.set(1.05, 1, 1.08);
  }
  /* v06: glute plates (ride the Hips), so the rear is plated */
  [[upperLegL, 1], [upperLegR, -1]].forEach(([b, s]) => {
    const g = mesh(new THREE.SphereGeometry(0.07, 16, 12), plateMat, b, 0, 0.02, -0.03);
    g.scale.set(0.9, 0.7, 0.6);
  });
  /* v06: knee-back plates (ride the LowerLeg), so the rear of the knees is covered */
  [lowerLegL, lowerLegR].forEach((b) => {
    const k = mesh(new THREE.SphereGeometry(0.04, 12, 8), plateMat, b, 0, 0.02, -0.02);
    k.scale.set(0.8, 0.6, 0.5);
  });

  /* ---------- Arms ---------- */
  [[upperArmL, 1], [upperArmR, -1]].forEach(([b, s]) => {
    plate(b, plateMat, 0.055, 0.048, 0.22, 0, Math.PI * 1.6, 0, -0.11, 0);
    seam(b, 0.052, 0, -0.01, 0);
  });
  [[lowerArmL, 1], [lowerArmR, -1]].forEach(([b, s]) => {
    plate(b, plateMat, 0.045, 0.038, 0.2, 0, Math.PI * 1.5, 0, -0.1, 0);
    seam(b, 0.042, 0, -0.01, 0);
  });
  /* bracers */
  [handL, handR].forEach((b) => {
    plate(b, trimMat, 0.038, 0.032, 0.06, 0, Math.PI * 1.4, 0, -0.02, 0);
  });

  /* ---------- Legs ---------- */
  [[upperLegL, 1], [upperLegR, -1]].forEach(([b, s]) => {
    plate(b, plateMat, 0.08, 0.065, 0.32, 0, Math.PI * 1.5, 0, -0.16, 0);
    seam(b, 0.075, 0, -0.02, 0);
  });
  [[lowerLegL, 1], [lowerLegR, -1]].forEach(([b, s]) => {
    plate(b, plateMat, 0.06, 0.05, 0.3, 0, Math.PI * 1.4, 0, -0.15, 0);
    seam(b, 0.055, 0, -0.02, 0);
  });

  /* ---------- Head ---------- */
  const headGeo = new THREE.SphereGeometry(0.09, 24, 16);
  const headMesh = mesh(headGeo, skinMat, head, 0, 0.02, 0);
  /* hair */
  const hair = mesh(new THREE.SphereGeometry(0.095, 20, 12), hairMat, head, 0, 0.04, -0.01);
  hair.scale.set(1, 1.1, 1);
  /* horns */
  [[-1, -0.04], [1, -0.04]].forEach(([s, z]) => {
    const h = mesh(new THREE.ConeGeometry(0.015, 0.06, 8), trimMat, head, s * 0.04, 0.08, z);
    h.rotation.z = s * 0.3;
  });
  /* halo */
  const halo = mesh(new THREE.TorusGeometry(0.12, 0.004, 8, 32), haloMat, haloSock, 0, 0, 0);
  halo.rotation.x = Math.PI / 2;
  /* eyes */
  [[-0.03, 0.01], [0.03, 0.01]].forEach(([x, y]) => {
    mesh(new THREE.SphereGeometry(0.012, 12, 8), new THREE.MeshStandardMaterial({ color: 0x1a3a6e }), head, x, y, 0.08);
  });

  /* ---------- Wings ---------- */
  function wing(parent, side) {
    const g = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const f = mesh(featherGeo(0.4 + i * 0.08, 0.06), featherMat, g, 0, 0, 0);
      f.rotation.z = side * (0.2 + i * 0.15);
      f.position.y = -i * 0.02;
    }
    parent.add(g);
    return g;
  }
  wing(wingL, 1); wing(wingR, -1);

  /* ---------- Grimoire ---------- */
  const book = new THREE.Group();
  book.name = "Grimoire";
  const bookMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f0e8, roughness: 0.4, metalness: 0.1 });
  mesh(new THREE.BoxGeometry(0.18, 0.24, 0.04), bookMat, book, 0, 0, 0);
  const bookCrest = crestGroup(trimMat, 0.04);
  bookCrest.position.set(0, 0, 0.022);
  book.add(bookCrest);
  book.position.set(0.4, 1.2, 0.2);
  root.add(book);

  return root;
}

/* Placeholder for the rest of the original file. This is a recovery slice. */
console.warn("sage-3d.js recovery slice loaded; full restore pending.");
