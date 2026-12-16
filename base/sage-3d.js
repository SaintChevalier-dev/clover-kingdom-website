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
import { makeHall } from "./sage-hall.js?v=33";
import { shelfCaseId, barLabel } from "./disk-capacity.js?v=1";
import { startIntel } from "./sage-intel.js?v=1";
import PHYS from "./physics.js?v=1";
import { roomSet, PBR_OFF } from "./room-tex.js?v=1";
import { installHands } from "./sage-hands.js?v=5";
import { installArmorGloves } from "./sage-armor-gloves.js?v=6";
import { installHair } from "./sage-hair.js?v=3";
import { installWings } from "./sage-wings.js?v=1";
import { installSkin } from "./sage-skin.js?v=2";
import { installHairCards } from "./sage-hair-cards.js?v=1";
import { makePost } from "./sage-post.js?v=1";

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
/* Floating pose (Jacob 2026-12-13: "no more walking. an actual floating pose when wishing to move"). Whenever Sage travels across the room she
   lifts off the floor into a calm Holy Knight levitation (no stride, no knee pumping): body up 0.20 m (+/- 0.025 slow bob, so 0.175-0.225 off the tile), a small lean along
   her travel, ARMS CROSSED over the waist, LEGS TOGETHER (thighs adducted, shins trailing a little, toes pointed), wings swept back. FLOAT.w eases
   0..1 in and out (smoothstep) so she never pops between standing / seated and gliding. ?walk=1 restores the old procedural walk for comparison;
   ?float=hold freezes her mid-glide in place for review captures. */
const FLOAT_ON = flags.walk !== "1";
const FLOAT = { w: 0, p: 0, want: 0, speed: 0, lift: 0, lastX: 0, lastZ: 0, init: false, hold: flags.float === "hold" };
const FLOAT_POSE = { thighIn: 0.16, thighBack: 0.06, shinIn: 0.10, shinBackL: 0.30, shinBackR: 0.42, upperOut: 0.0, upperFwd: 0.42, foreAcross: 1.0, foreUp: -0.14, foreFwd: 0.12 };
const FLOAT_LIFT = 0.20, FLOAT_BOB = 0.025; /* 2026-12-13: a low, regal glide: 0.175-0.225 m off the stone (was 0.45 +/- 0.05) */
/* Arms lowered (Jacob 2026-12-13 1:49 PM): idle floating keeps her ARMS CROSSED exactly as before. While she answers a prompt or speaks in chat,
   and while she moves to or uses an item in the room (a shelf visit), she lets her arms down, relaxed at her sides, with a natural ease, and folds
   them again when she is done. ?arms=crossed keeps the old always-crossed arms for comparison. */
const ARMS_DOWN_ON = flags.arms !== "crossed";
const ARMS = { p: 0, w: 0, want: 0, speak: 0, item: 0 };
const ARMS_DOWN = { upperOut: 0.13, upperFwd: 0.05, foreOut: 0.05, foreFwd: 0.24 };
/* Essence gestures (Jacob 2026-12-13 1:53 PM, next steps 1-2). Everything Sage works in the room she works by essence, like magic:
   (1) when the UNIVERSE screen updates (a search lands or a portal opens), she turns toward it, raises an open hand, and a gold essence
       trail flows from her hand to the screen; (2) when she consults a shelf, she reaches deliberately toward it and the book's glow and
       lift play in time with the reach. ?gesture=0 turns both off for comparison. */
const GESTURE_ON = flags.gesture !== "0";
const UNI = { t: -1, w: 0, count: 0, why: "" };          /* t: seconds into the gesture (-1 = idle) */
const UNI_T = { raise: 0.9, hold: 2.6, end: 3.8 };       /* raise the hand, hold while the essence flows, lower it */
const REACH = { w: 0, raw: 0 }; /* 2026-12-13: a low, regal glide: 0.175-0.225 m off the stone (was 0.45 +/- 0.05) */
const LITE = window.innerWidth <= 900 || (navigator.hardwareConcurrency || 8) <= 4;
/* Realism pass (Dec 9): Sage and the room share one light. ?real=0 brings back the old flat look for comparison. */
const REAL = flags.real !== "0";
/* realism pass 2 (skin, camera fill, hair highlight + strand shading + moving hair shadow, phone env light, tone curve). ?p2=0 = pass 1 */
const P2 = flags.p2 !== "0";
/* realism pass 3 (hair cards over the fused hair, desktop bloom + ambient occlusion). ?p3=0 = pass 2 */
const P3 = flags.p3 !== "0" && P2;
/* realism pass 4 (2026-12-10): arms in close with a soft elbow, curled fingers with a tucked thumb, and arm/hand life. ?p4=0 compares (pass 3). ?armlife=0 keeps the new pose but holds it still. */
const P4 = flags.p4 !== "0" && P3;
const TM_DEFAULT = "aces";
const TM_EXP = { agx: 1.5, neutral: 1.0 };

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
    const bl = mesh(clothLathe([[0.122 - i * 0.004, 0.0, 1.03], [0.126 - i * 0.004, -0.05]], { phiStart: Math.PI - 1.25, phiLength: 2.5, fold: () => 0, zScale: 0.8, seg: 28, sub: 2 }), plateMat, spine, 0, 0.14 - i * 0.055, -0.004);
    bl.scale.set(1.05, 1, 1.08);
  }
  /* back plate */
  mesh(clothLathe([[0.12, -0.02, 1.05], [0.146, 0.1, 1.2], [0.12, 0.2, 1.22]], { phiStart: Math.PI - 1.2, phiLength: 2.4, fold: () => 0, zScale: 0.8, seg: 32, sub: 3 }), plateMat, chest, 0, -0.02, -0.004);
  /* high collar with a light seam */
  const collar = mesh(new THREE.CylinderGeometry(0.056, 0.07, 0.07, 28, 1, true), suitMat, neck, 0, -0.005, 0);
  collar.material = suitMat;
  seam(neck, 0.057, 0, 0.028, 0.0);
  /* hip plate and belt line */
  mesh(clothLathe([[0.15, 0.03, 1.02], [0.158, -0.04, 1.02]], { fold: () => 0, zScale: 0.76, seg: 48, sub: 2 }), plateMat, hips, 0, 0.02, 0);
  seam(hips, 0.151, 0, 0.055, 0, Math.PI * 2, Math.PI / 2, 1.0, 0.76);

  /* ---------- Crest on the chest (always on; layer 5 makes it glow) ---------- */
  const crestMat = new THREE.MeshStandardMaterial({ color: 0xffe2a0, emissive: 0xe8a840, emissiveIntensity: 0.6, metalness: 0.6, roughness: 0.3, side: THREE.DoubleSide });
  const crestDisc = mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.008, 32), trimMat, crestSock, 0, 0, -0.002);
  crestDisc.rotation.x = Math.PI / 2;
  const crest = crestGroup(crestMat, 0.022);
  crest.name = "Crest";
  crest.position.z = 0.0045;
  crest.userData.mat = crestMat;
  crestSock.add(crest);
  seam(crestSock, 0.031, 0, 0, 0.003, Math.PI * 2, 0);

  /* ---------- Shoulders: layered pauldrons on the arm bone (they lift with the arm) ---------- */
  [[upperArmL, 1], [upperArmR, -1]].forEach(([b, s]) => {
    for (let i = 0; i < 3; i++) {
      const cap = mesh(new THREE.SphereGeometry(0.088 - i * 0.008, 28, 14, 0, Math.PI * 2, 0, Math.PI * (0.42 - i * 0.04)),
        i === 1 ? trimMat : plateMat, b, s * (0.008 + i * 0.012), 0.04 - i * 0.045, 0);
      cap.scale.set(1.0, 0.78, 0.94);
      cap.rotation.z = s * (-0.25 - i * 0.12);
    }
    seam(b, 0.07, s * 0.02, -0.035, 0, Math.PI * 2, Math.PI / 2 + s * 0.3, 1, 0.9).rotation.y = 0;
  });

  /* ---------- Arms: bracers on the forearm, couter on the elbow, bare hands ---------- */
  [[upperArmL, lowerArmL, handL, 1], [upperArmR, lowerArmR, handR, -1]].forEach(([ua, la, hand, side]) => {
    plate(la, plateMat, 0.041, 0.037, 0.15, 0, Math.PI * 2, 0, -0.14, 0, 28);
    seam(la, 0.043, 0, -0.07, 0);
    seam(la, 0.039, 0, -0.205, 0);
    const insert = plate(la, trimMat, 0.0425, 0.0385, 0.08, -0.6, 1.2, 0, -0.14, 0, 16);
    insert.scale.set(1.02, 1, 1.02);
    const elbow = mesh(new THREE.SphereGeometry(0.04, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), plateMat, la, 0, 0.0, -0.012);
    elbow.rotation.x = -Math.PI / 2 - 0.3; elbow.scale.set(1, 1, 0.6);
    mesh(new THREE.CylinderGeometry(0.022, 0.026, 0.06, 12), skinMat, la, 0, -0.23, 0);
    const palm = mesh(new THREE.SphereGeometry(0.038, 18, 12), skinMat, hand, 0, -0.028, 0);
    palm.scale.set(0.98, 1.2, 0.46);
    const seg = LITE ? 6 : 10;
    for (let f = 0; f < 4; f++) {
      const len = [0.054, 0.062, 0.058, 0.046][f];
      const rad = [0.0078, 0.008, 0.0076, 0.0068][f];
      const base = new THREE.Object3D();
      base.position.set(side * (-0.021 + f * 0.0142), -0.068, 0.003);
      base.rotation.set(0.18 + f * 0.04, 0, side * (f - 1.5) * 0.05);
      hand.add(base);
      const p1 = len * 0.55, p2 = len * 0.45;
      mesh(new THREE.CapsuleGeometry(rad, p1, 4, seg), skinMat, base, 0, -p1 / 2, 0);
      mesh(new THREE.SphereGeometry(rad * 1.12, 10, 8), skinMat, base, 0, 0, 0);
      const mid = new THREE.Object3D(); mid.position.y = -p1; mid.rotation.x = 0.28; base.add(mid);
      mesh(new THREE.SphereGeometry(rad * 1.04, 10, 8), skinMat, mid, 0, 0, 0);
      mesh(new THREE.CapsuleGeometry(rad * 0.88, p2, 4, seg), skinMat, mid, 0, -p2 / 2, 0);
    }
    const tb = new THREE.Object3D(); tb.position.set(side * -0.031, -0.028, 0.013); tb.rotation.set(0.3, 0, side * -0.55); hand.add(tb);
    mesh(new THREE.CapsuleGeometry(0.0095, 0.026, 4, seg), skinMat, tb, 0, -0.013, 0);
    const tbm = new THREE.Object3D(); tbm.position.y = -0.028; tbm.rotation.x = 0.2; tb.add(tbm);
    mesh(new THREE.CapsuleGeometry(0.0085, 0.022, 4, seg), skinMat, tbm, 0, -0.011, 0);
  });

  /* ---------- Legs: every plate rides its own bone (t1625u) ---------- */
  const legParts = [];
  [[upperLegL, lowerLegL, footL, 1], [upperLegR, lowerLegR, footR, -1]].forEach(([ul, ll, ft, s]) => {
    /* tassets: two lames hinged at the hip line, parented to the THIGH, front and outside */
    const t1 = plate(ul, plateMat, 0.098, 0.104, 0.12, s > 0 ? -0.35 : -1.05, 1.4, 0, -0.05, 0.005, 24);
    const t2 = plate(ul, trimMat, 0.1, 0.104, 0.07, s > 0 ? -0.3 : -1.0, 1.3, 0, -0.135, 0.005, 20);
    seam(ul, 0.099, 0, -0.105, 0.005, 1.3, Math.PI / 2).rotation.z = s > 0 ? -0.3 : Math.PI + 0.3 - 1.3 + 1.3;
    t1.name = s > 0 ? "TassetL" : "TassetR"; t2.name = t1.name + "2";
    /* cuisse on the thigh */
    plate(ul, plateMat, 0.08, 0.07, 0.17, -1.0, 2.0, 0, -0.29, 0.0, 24);
    /* poleyn (knee) on the SHIN bone top, so it bends with the knee */
    const knee = mesh(new THREE.SphereGeometry(0.05, 24, 14, 0, Math.PI * 2, 0, Math.PI * 0.55), plateMat, ll, 0, 0.0, 0.03);
    knee.rotation.x = Math.PI / 2 - 0.15; knee.scale.set(1, 1, 0.55);
    seam(ll, 0.034, 0, 0.0, 0.054, Math.PI * 2, 0);
    /* greave wraps the SHIN */
    const gr = plate(ll, plateMat, 0.06, 0.05, 0.3, -1.25, 2.5, 0, -0.21, 0.004, 28);
    gr.name = s > 0 ? "GreaveL" : "GreaveR";
    plate(ll, trimMat, 0.0615, 0.0515, 0.18, -0.35, 0.7, 0, -0.2, 0.004, 12);
    seam(ll, 0.057, 0, -0.07, 0.004, 2.5, Math.PI / 2).rotation.z = 0;
    /* sabaton on the FOOT */
    const sb = mesh(new THREE.SphereGeometry(0.05, 20, 12), plateMat, ft, 0, -0.035, 0.045);
    sb.scale.set(0.82, 0.6, 1.75);
    const heel = mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.05, 16), plateMat, ft, 0, -0.035, -0.01);
    heel.castShadow = true;
    seam(ft, 0.05, 0, -0.012, 0.02, Math.PI * 2, Math.PI / 2, 0.84, 1.6);
    /* v06: plate over the glutes (rides the THIGH) and a knee-back lame (rides the SHIN) */
    const glute = plate(ul, plateMat, 0.088, 0.098, 0.15, Math.PI - 1.0, 2.0, 0, -0.06, -0.012, 24);
    glute.name = s > 0 ? "GluteL" : "GluteR";
    seam(ul, 0.093, 0, -0.135, -0.012, 1.6, Math.PI / 2).rotation.z = Math.PI / 2 + 0.8;
    const kb = plate(ll, plateMat, 0.054, 0.056, 0.07, Math.PI - 0.9, 1.8, 0, -0.06, -0.004, 16);
    kb.name = s > 0 ? "KneeBackL" : "KneeBackR";
    /* v06 back of the leg: thigh and calf plates (each on its own bone) */
    plate(ul, plateMat, 0.076, 0.066, 0.17, Math.PI - 1.1, 2.2, 0, -0.29, -0.002, 20).name = s > 0 ? "CuisseBackL" : "CuisseBackR";
    plate(ll, plateMat, 0.058, 0.047, 0.24, Math.PI - 1.2, 2.4, 0, -0.24, -0.004, 20).name = s > 0 ? "CalfL" : "CalfR";
    seam(ll, 0.055, 0, -0.12, -0.004, 2.4, Math.PI / 2).rotation.z = Math.PI / 2 + 1.2;
    legParts.push(t1, t2, gr, glute, kb);
  });

  /* ---------- Head: original face, blonde hair, gold horns ---------- */
  mesh(new THREE.CylinderGeometry(0.038, 0.045, 0.09, 16), skinMat, neck, 0, 0.05, 0.004);
  const headGeo = new THREE.SphereGeometry(0.092, 44, 34);
  {
    const p = headGeo.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const low = Math.max(0, -v.y / 0.092), front = Math.max(0, v.z / 0.092);
      v.x *= 1 - low * 0.36;
      if (v.y < 0) v.y *= 1 + front * 0.18;
      v.z += front * low * 0.016;
      if (v.y > -0.03 && v.y < 0.01) v.x *= 1.02;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    headGeo.computeVertexNormals();
  }
  const headMesh = mesh(headGeo, skinMat, head, 0, 0.05, 0);
  headMesh.scale.set(0.88, 1.04, 0.98);
  headMesh.name = "HeadSkin";
  /* soft features only: brow, nose bridge, lips, deep blue eyes, subtle rainbow cheek glints */
  const nose = mesh(new THREE.CapsuleGeometry(0.008, 0.026, 4, 8), skinMat, head, 0, 0.036, 0.087);
  nose.rotation.x = -0.25;
  const lipMat = new THREE.MeshPhysicalMaterial({ color: 0xb8706a, roughness: 0.4, clearcoat: 0.3 });
  const lip = mesh(new THREE.CapsuleGeometry(0.006, 0.022, 4, 8), lipMat, head, 0, 0.008, 0.08);
  lip.rotation.z = Math.PI / 2; lip.scale.set(1, 1, 0.6);
  const eyeWhite = new THREE.MeshPhysicalMaterial({ color: 0xf2eee8, roughness: 0.15, clearcoat: 1 });
  const iris = new THREE.MeshStandardMaterial({ color: 0x1b3a8f, emissive: 0x0b1f5c, emissiveIntensity: 0.35, roughness: 0.18 /* deep blue (Saint Chevalier, 2026-11-22) */ });
  const browMat = new THREE.MeshStandardMaterial({ color: 0x8a6438, roughness: 0.7 });
  const glintMat = new THREE.MeshStandardMaterial({ color: 0xf4f0ff, emissive: 0xc8d8ff, emissiveIntensity: 0.3, transparent: true, opacity: 0.45 }); /* subtle rainbow glints */
  [1, -1].forEach((s) => {
    const e = mesh(new THREE.SphereGeometry(0.0135, 16, 12), eyeWhite, head, s * 0.03, 0.058, 0.07);
    e.scale.set(1.25, 0.7, 0.6);
    const ir = mesh(new THREE.CircleGeometry(0.0072, 16), iris, head, s * 0.03, 0.058, 0.0772);
    ir.castShadow = false;
    const pu = mesh(new THREE.CircleGeometry(0.003, 12), new THREE.MeshBasicMaterial({ color: 0x0a0a10 }), head, s * 0.03, 0.058, 0.0775);
    pu.castShadow = false;
    const br = mesh(new THREE.CapsuleGeometry(0.0028, 0.024, 3, 6), browMat, head, s * 0.031, 0.077, 0.073);
    br.rotation.z = Math.PI / 2 + s * 0.12;
    const cg = mesh(new THREE.CircleGeometry(0.0028, 6), glintMat, head, s * 0.047, 0.03, 0.071);
    cg.rotation.y = s * 0.55; cg.castShadow = false;
  });
  /* hair: crown cap, long wavy back fall, and side locks over the shoulders */
  const cap = mesh(new THREE.SphereGeometry(0.1, 36, 24, 0, Math.PI * 2, 0, Math.PI * 0.5), hairMat, head, 0, 0.058, -0.014);
  cap.scale.set(0.9, 1.08, 1.02);
  cap.rotation.x = -0.42; /* hairline sits back so the forehead and eyes show */
  const fall = mesh(clothLathe([[0.085, 0.08, 1.0], [0.1, 0.0, 1.05], [0.12, -0.12, 1.25], [0.15, -0.3, 1.4], [0.16, -0.42, 1.45]],
    { phiStart: Math.PI / 2 + 0.75, phiLength: Math.PI * 2 - 1.5, freq: 14, fold: (y) => 0.03 + y * 0.12, zScale: 0.75, seg: 56 }), hairMat, head, 0, 0.05, -0.015);
  fall.name = "Hair";
  [1, -1].forEach((s) => {
    const lock = mesh(clothLathe([[0.026, 0.0], [0.03, -0.12], [0.034, -0.24], [0.018, -0.3]], { freq: 5, fold: (y) => 0.1 * y, zScale: 0.5, seg: 18 }), hairMat, head, s * 0.072, 0.06, 0.03);
    lock.rotation.z = s * 0.12;
  });
  /* horns: tapered and curving up-and-in, warm gold */
  [1, -1].forEach((s) => {
    const hg = new THREE.ConeGeometry(0.014, 0.12, 14, 10);
    const p = hg.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const t = (v.y + 0.06) / 0.12;
      v.x += s * (0.035 * Math.sin(t * Math.PI * 0.55) - 0.03 * t * t * t);
      v.z -= 0.012 * t;
      p.setXYZ(i, v.x, v.y, v.z);
    }
    hg.computeVertexNormals();
    const h = mesh(hg, trimMat, head, s * 0.046, 0.16, -0.006);
    h.rotation.z = s * -0.18;
    h.scale.setScalar(0.72); /* v06: small gold horns */
  });

  /* ---------- Halo ---------- */
  const halo = mesh(new THREE.TorusGeometry(0.15, 0.0055, 8, 72), haloMat, haloSock, 0, 0, 0);
  halo.rotation.x = Math.PI / 2 - 0.12;
  halo.castShadow = false;
  halo.name = "Halo";

  /* ---------- Wings (v06): full white wings growing from between the shoulder blades ----------
     Built on the WingL/WingR bones behind the back plate. Smooth layered rows: scapulars and
     coverts near the root, secondaries, and long primaries whose tips reach below the knees.
     Feathers are rounded, cupped and slightly varied so the wing reads as one soft shape. */
  const featherMat2 = cloth(0xe9e5dd, 0xffffff, { side: THREE.DoubleSide, roughness: 0.75 });
  function softFeather(len, wid) {
    const sh = new THREE.Shape();
    sh.moveTo(-wid * 0.25, 0);
    sh.quadraticCurveTo(-wid, len * 0.5, -wid * 0.6, len * 0.9);
    sh.quadraticCurveTo(-wid * 0.1, len * 1.04, wid * 0.45, len * 0.92);
    sh.quadraticCurveTo(wid * 0.85, len * 0.5, wid * 0.25, 0);
    sh.lineTo(-wid * 0.25, 0);
    const g = new THREE.ShapeGeometry(sh, 8);
    const p = g.attributes.position;
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k);
      p.setZ(k, -0.35 * x * x / Math.max(wid, 0.001) + 0.04 * len * Math.pow(y / len, 2));
    }
    g.computeVertexNormals();
    return g;
  }
  function makeWing(sock, side) {
    const g = new THREE.Group();
    g.name = side > 0 ? "WingMeshL" : "WingMeshR";
    g.rotation.y = side * 0.42; /* swept back from the shoulder blades */
    const n = LITE ? 18 : 30;
    /* leading edge: up and out from the root, then over and down toward the tip */
    const edge = (t) => new THREE.Vector3(side * (0.05 + 0.64 * t), 0.02 + 0.44 * Math.sin(Math.min(1, t * 1.35) * Math.PI * 0.5) - 0.2 * Math.max(0, t - 0.6), -0.01 - 0.05 * t);
    const rows = [
      /* [length scale, width, z offset, material, length curve] */
      [1.0, 0.07, 0.0, featherMat2, (t) => 0.14 + 1.12 * Math.pow(t, 0.85)],
      [0.62, 0.075, -0.012, featherMat, (t) => 0.22 + 0.85 * t],
      [0.36, 0.07, -0.024, featherMat, (t) => 0.4 + 0.55 * t],
      [0.18, 0.06, -0.034, featherMat, () => 0.8]
    ];
    rows.forEach(([scale, wid, dz, fm, curve], row) => {
      const cnt = row === 3 ? Math.round(n * 0.8) : n;
      for (let i = 0; i < cnt; i++) {
        const t = i / (cnt - 1);
        const e = edge(t);
        const len = scale * curve(t) * (0.94 + 0.12 * hn(i * 3.7 + row * 11));
        const f = new THREE.Mesh(softFeather(len, wid * (1.1 + t * 0.4)), fm);
        f.position.set(e.x, e.y - row * 0.012, e.z + dz);
        f.rotation.set(0.04, side * 0.12, Math.PI + side * (0.5 * (1 - t) + t * 0.3 + row * 0.02)); /* inner feathers angle outward so the back shows */
        f.castShadow = row < 2;
        f.receiveShadow = true;
        g.add(f);
      }
    });
    /* the wing's arm: a smooth covert band along the leading edge that hides the feather roots */
    const pts = [];
    for (let k = 0; k <= 24; k++) { const e = edge(k / 24); pts.push(new THREE.Vector3(e.x, e.y, e.z - 0.04)); }
    const arm = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.03, 10, false), featherMat);
    arm.scale.set(1, 1, 0.55);
    arm.castShadow = true;
    g.add(arm);
    sock.add(g);
    return g;
  }
  const wingMeshL = makeWing(wingL, 1);
  const wingMeshR = makeWing(wingR, -1);

  /* ---------- Floating grimoire (v06: white leather and gold, five-leaf crest, no chain) ---------- */
  const book = new THREE.Group();
  book.name = "Book";
  const coverMat = new THREE.MeshPhysicalMaterial({ color: 0xf2ede3, roughness: 0.42, sheen: 0.4, sheenColor: new THREE.Color(0xfff2d8), clearcoat: 0.25 });
  const pagesMat = mat(0xefe2c0, { roughness: 0.95 });
  mesh(new THREE.BoxGeometry(0.2, 0.27, 0.012), coverMat, book, 0, 0, 0.026);
  mesh(new THREE.BoxGeometry(0.2, 0.27, 0.012), coverMat, book, 0, 0, -0.026);
  mesh(new THREE.BoxGeometry(0.19, 0.258, 0.042), pagesMat, book, 0.004, 0, 0);
  mesh(new THREE.BoxGeometry(0.016, 0.27, 0.064), coverMat, book, -0.1, 0, 0);
  [-0.09, -0.03, 0.03, 0.09].forEach((y) => mesh(new THREE.BoxGeometry(0.019, 0.008, 0.066), trimMat, book, -0.1, y, 0));
  [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([sx, sy]) => {
    const c = mesh(new THREE.BoxGeometry(0.04, 0.04, 0.068), trimMat, book, sx * 0.082, sy * 0.117, 0);
    c.scale.set(1, 1, 1);
  });
  const medal = mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.006, 40), trimMat, book, 0.005, 0, 0.033);
  medal.rotation.x = Math.PI / 2;
  [[0, 0.118, 0.17, 0.005], [0, -0.118, 0.17, 0.005], [0.083, 0, 0.005, 0.23], [-0.072, 0, 0.005, 0.23]].forEach(([x, y, w, h]) => {
    mesh(new THREE.BoxGeometry(w, h, 0.002), trimMat, book, x, y, 0.033);
    mesh(new THREE.BoxGeometry(w, h, 0.002), trimMat, book, x, y, -0.033);
  });
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xffe7a8, emissive: 0xffb84a, emissiveIntensity: 1.4, roughness: 0.4, side: THREE.DoubleSide });
  const bookCrest = crestGroup(glowMat, 0.038);
  bookCrest.position.set(0.005, 0, 0.037);
  book.add(bookCrest);
  const page = new THREE.Object3D(); page.name = "Page"; book.add(page);
  /* flip page: hinged at the spine, only shown while she thinks */
  page.position.set(-0.098, 0, 0.034);
  const flipMat = new THREE.MeshStandardMaterial({ color: 0xf4ead0, roughness: 0.9, side: THREE.DoubleSide });
  const flip = new THREE.Mesh(new THREE.PlaneGeometry(0.18, 0.25), flipMat);
  flip.position.set(0.092, 0, 0);
  page.add(flip);
  page.visible = false;
  const bookLight = new THREE.PointLight(0xffd690, 0.3, 1.0, 2);
  bookLight.position.set(0, 0, 0.15);
  book.add(bookLight);
  /* gold aura: a soft additive glow and a ring of drifting sparks */
  const auraTex = glowTexture();
  const bookAura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: 0xffcf7a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
  bookAura.scale.set(0.55, 0.55, 1);
  book.add(bookAura);
  bookAura.visible = false; /* v06: no aura on the avatar */
  const sparks = makeSparks(LITE ? 24 : 48, 0.22);
  book.add(sparks);
  sparks.visible = false;
  const bookHolder = new THREE.Group();
  bookHolder.name = "BookFloat";
  bookHolder.position.set(0.52, 1.12, 0.12);
  bookHolder.add(book);
  book.rotation.set(0.05, -0.35, 0.08);
  root.add(bookHolder);

  /* body aura: faint warm rim around her */
  const bodyAura = new THREE.Sprite(new THREE.SpriteMaterial({ map: auraTex, color: 0xffd890, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending }));
  bodyAura.scale.set(1.5, 2.3, 1);
  bodyAura.position.set(0, 1.0, -0.2);
  root.add(bodyAura);
  bodyAura.visible = false;

  /* Crystal prism staff (glyph upgrade, off by default): StaffSocket under HandR per the shared skeleton standard */
  const staffSock = bone("StaffSocket", handR, 0, -0.06, 0.02);
  const staff = new THREE.Group(); staff.name = "Staff"; staff.visible = false;
  mesh(new THREE.CylinderGeometry(0.011, 0.013, 1.5, 12), trimMat, staff, 0, 0.2, 0);
  const prismMat = new THREE.MeshPhysicalMaterial({ color: 0xf4f8ff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.72, iridescence: 1, iridescenceIOR: 1.6, clearcoat: 1, emissive: 0x9ab8ff, emissiveIntensity: 0.25 });
  const prism = mesh(new THREE.OctahedronGeometry(0.06, 0), prismMat, staff, 0, 1.0, 0);
  prism.scale.set(0.8, 1.6, 0.8);
  mesh(new THREE.TorusGeometry(0.035, 0.005, 6, 24), trimMat, staff, 0, 0.93, 0).rotation.x = Math.PI / 2;
  staffSock.add(staff);
  root.userData.parts = { halo, armor, crest, crestMat, book, bookHolder, page, wingL, wingR, wingMeshL, wingMeshR, bookLight, glowMat, bookAura, bodyAura, sparks, seamMat, legParts, featherMat, coverMat, staff, prism, seamBase: 1.8 };
  /* Glyph hook: every piece carries a meaning drawn from Sage's written intel (Saint Chevalier, 2026-11-22).
     Meanings are mapped by a separate sheet run and are NOT invented here; a later "glyph meanings"
     panel fills GLYPH_MEANINGS[key] and reads these part keys. */
  glyphParts = { armor, pauldrons: [upperArmL, upperArmR], bracers: [lowerArmL, lowerArmR], legArmor: legParts,
    halo, horns: head, crest, grimoire: book, wings: [wingL, wingR], staff, colors: { plateMat, trimMat, suitMat, seamMat } };
  return root;
}

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.25, "rgba(255,240,200,0.55)");
  r.addColorStop(0.6, "rgba(255,210,140,0.15)");
  r.addColorStop(1, "rgba(255,200,120,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function makeSparks(count, radius) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = hn(i * 4.1) * Math.PI * 2, r = radius * (0.5 + hn(i * 2.7) * 0.7);
    pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = (hn(i * 6.3) - 0.5) * radius * 1.6; pos[i * 3 + 2] = Math.sin(a) * r * 0.6;
    seed[i] = hn(i * 8.8);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const p = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffd98a, size: 0.012, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
  p.userData.seed = seed;
  p.userData.base = pos.slice();
  return p;
}

/* Webverse glyph upgrades (playtest picks). Procedural Sage only; a GLB ignores what it lacks. */
const SEAM_TIERS = { proven: 3.0, claimed: 1.8, reported: 1.0, unknown: 0.45 };
function applyUpgrade(root, key, val) {
  const parts = (root && root.userData.parts) || {};
  if (key === "seams" && SEAM_TIERS[val] != null) {
    parts.seamBase = SEAM_TIERS[val];
    if (parts.seamMat) parts.seamMat.emissive.setHex(val === "reported" ? 0xfff4e0 : 0xffc870);
  } else if (key === "staff" && parts.staff) {
    parts.staff.visible = val === "prism";
  } else if (key === "grimoire" && parts.coverMat) {
    parts.coverMat.color.setHex(val === "emerald" ? 0x0e5a42 : 0xf2ede3);
    parts.coverMat.sheenColor.setHex(val === "emerald" ? 0x6ac8a0 : 0xfff2d8);
  } else if (key === "halo" && parts.halo) {
    parts.halo.scale.setScalar(val === "wide" ? 1.25 : 1);
    parts.halo.material.emissiveIntensity = val === "wide" ? 3.0 : 2.2;
  } else if (key === "wings" && parts.wingMeshL) {
    const fold = val === "folded";
    [[parts.wingMeshL, 1], [parts.wingMeshR, -1]].forEach(([w, sd]) => { w.rotation.y = sd * (fold ? 1.2 : 0.42); w.scale.x = fold ? 0.7 : 1; });
  } else return false;
  return true;
}

/* Talking to Sage still unlocks five looks; on v04 they brighten what she already wears. */
function applyAttachments(root, unlocked) {
  const parts = root.userData.parts || {};
  if (parts.halo) {
    parts.halo.visible = true;
    if (parts.halo.material) parts.halo.material.emissiveIntensity = unlocked >= 1 ? 3.2 : 2.0;
  }
  if (parts.wingL) parts.wingL.visible = true;
  if (parts.wingR) parts.wingR.visible = true;
  if (parts.featherMat) parts.featherMat.emissive.setHex(unlocked >= 2 ? 0x3a3020 : 0x000000);
  if (parts.armor && parts.armor.userData.mat) parts.armor.userData.mat.sheen = unlocked >= 3 ? 0.6 : 0.25;
  if (parts.bookLight) parts.bookLight.userData.boost = unlocked >= 4 ? 0.25 : 0;
  if (parts.crestMat) parts.crestMat.emissiveIntensity = unlocked >= 5 ? 2.2 : 0.6;
  const status = document.getElementById("layer-status");
  if (status) {
    status.textContent = unlocked <= 0 ? "Look: default" : "Look: " + LAYERS.slice(0, unlocked).map((L) => L.name).join(", ");
  }
}

function findBones(root) {
  const map = {};
  root.traverse((o) => { if (o.name && !map[o.name]) map[o.name] = o; });
  /* GLB rigs name bones differently (mixamorig:Head, head, Head_01...). Map the ones we drive. */
  if (!map.Head) root.traverse((o) => { if (!map.Head && o.isBone && /(^|[:_])head($|[_0-9])/i.test(o.name)) map.Head = o; });
  if (!map.Head) root.traverse((o) => { if (!map.Head && o.isBone && /^mixamorig:?head$/i.test(o.name)) map.Head = o; });
  return map;
}

/* Soft studio-like light probe built in code (no HDR file to download). */
function makeEnvironment(renderer) {
  const envScene = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const cols = [];
  const p = geo.attributes.position;
  const top = new THREE.Color(0x26304a), mid = new THREE.Color(0x15151c), bot = new THREE.Color(0x2a1d10), warm = new THREE.Color(0xffc26a);
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / 10, x = p.getX(i) / 10, z = p.getZ(i) / 10;
    if (y > 0) c.copy(mid).lerp(top, y); else c.copy(mid).lerp(bot, -y);
    const w = Math.max(0, (z * 0.7 + x * -0.3 - 0.4)) * 1.6;
    c.lerp(warm, Math.min(0.6, w * Math.max(0, 0.6 - Math.abs(y))));
    cols.push(c.r, c.g, c.b);
  }
  geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  envScene.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  if (REAL) {
    /* Room-matched probe: dim stone walls all round, the warm key where the chandelier sits (up and left of the camera), two candle glows on the
       back wall, and a cool moonlit window patch at the back-left. That is what the gold trim and satin armour actually have to reflect here. */
    const blob = (hex, k, r, x, y, z) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k) })); m.position.set(x, y, z); envScene.add(m); };
    blob(0xffc27a, 5, 1.6, -3.6, 6.3, 4.6);   /* chandelier key */
    blob(0xffa84a, 3, 0.7, -1.2, 3.4, -8.6);  /* candles on the back wall */
    blob(0xffa84a, 3, 0.7, 1.2, 3.4, -8.6);
    blob(0x7f9cd8, 2.2, 2.2, -7.5, 4.5, -5);  /* moonlit window */
  }
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(envScene, 0.04);
  pm.dispose();
  return rt.texture;
}

function makeMotes(count) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3), seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const a = hn(i * 3.1) * Math.PI * 2, r = 0.4 + hn(i * 7.7) * 2.6;
    pos[i * 3] = Math.cos(a) * r; pos[i * 3 + 1] = hn(i * 5.3) * 2.6; pos[i * 3 + 2] = Math.sin(a) * r;
    seed[i] = hn(i * 9.9);
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const m = new THREE.PointsMaterial({ color: 0xffd98a, size: 0.022, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const pts = new THREE.Points(geo, m);
  pts.userData.seed = seed;
  return pts;
}

/* Night courtyard floor: dark flagstones drawn on a canvas (no image files), lit near
   the table and fading to black at the edge so the floor melts into the fog. */
function makeFlagstones(size) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  g.fillStyle = "#14121a";
  g.fillRect(0, 0, size, size);
  const rows = 44, h = size / rows;
  let n = 0;
  for (let r = 0; r < rows; r++) {
    let x = -hn(r * 13.7) * h * 1.6;
    while (x < size) {
      const w = h * (1.1 + hn(++n * 3.3) * 1.3);
      const shade = 52 + Math.floor(hn(n * 7.1) * 30);
      const warm = Math.floor(hn(n * 5.9) * 6);
      g.fillStyle = `rgb(${shade + warm},${shade + Math.floor(warm / 2)},${shade + 2})`;
      const gap = Math.max(1, size / 512);
      g.fillRect(x + gap, r * h + gap, w - gap * 2, h - gap * 2);
      /* faint veins and wear */
      g.globalAlpha = 0.18;
      g.strokeStyle = hn(n * 2.2) > 0.5 ? "#4a4650" : "#0e0d10";
      g.lineWidth = gap;
      g.beginPath();
      g.moveTo(x + w * hn(n * 1.1), r * h + gap);
      g.quadraticCurveTo(x + w * hn(n * 4.4), r * h + h * 0.5, x + w * hn(n * 8.8), r * h + h - gap);
      g.stroke();
      g.globalAlpha = 1;
      x += w;
    }
  }
  /* grain */
  const img = g.getImageData(0, 0, size, size), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const k = (hn(i * 0.37) - 0.5) * 14;
    d[i] += k; d[i + 1] += k; d[i + 2] += k;
  }
  g.putImageData(img, 0, 0);
  /* radial falloff: candlelit near the middle, black at the rim */
  const grad = g.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(0.3, "rgba(0,0,0,0.12)");
  grad.addColorStop(0.62, "rgba(0,0,0,0.6)");
  grad.addColorStop(0.85, "rgba(0,0,0,0.92)");
  grad.addColorStop(1, "rgba(0,0,0,1)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function layoutYard(yard, camera, renderer) {
  const sageBox = document.querySelector(".sage");
  const main = document.querySelector("main.base");
  /* v12: the page has no panels, so the courtyard is always full-screen behind it (phones too). */
  const narrow = window.innerWidth <= 900;
  const inline = false;
  yard.classList.remove("ckw-yard-inline");
  if (yard.parentNode !== document.body || document.body.firstChild !== yard) document.body.insertBefore(yard, document.body.firstChild);
  if (camera) {
    if (narrow) {
      /* Phone framing (portrait): pan a little right so the passage door beyond the round table is in frame (it sat on the right edge).
         ?pcam=old / ?pcam=prev compare; ?pcam=x,lx,z tries values (review only). */
      const portrait = window.innerHeight > window.innerWidth; /* landscape phones already see the door, and panning there shows the wall's end */
      /* Nov 29: portrait steps in from z 6.8 to 4.8 so Sage reads ~40% taller on a phone (she was a small figure over empty floor); the door stays in frame. */
      let px = portrait ? 0.5 : 0.2, lx = portrait ? 0.7 : 0.2, pz = portrait ? 4.8 : 6.8;
      const pc = new URLSearchParams(location.search).get("pcam");
      if (pc === "old") { px = 0.2; lx = 0.2; pz = 6.8; } else if (pc === "prev") { px = 0.6; lx = 0.8; pz = 6.8; } else if (pc && /^[-\d.]+,[-\d.]+,[-\d.]+$/.test(pc)) [px, lx, pz] = pc.split(",").map(Number);
      camera.fov = 50; camera.position.set(px, 1.5, pz); camera.lookAt(lx, 1.0, 0);
    }
    else { camera.fov = 50; camera.position.set(0.4, 1.7, 4.8); camera.lookAt(0.4, 0.95, 0); } /* Dec 13 (Jacob 3:02 PM): wider desktop field of view, 38 -> 50 (+12 deg); phones/narrow (<= 900 px) keep 50 */
    camera.updateProjectionMatrix();
  }
  if (renderer) {
    const w = inline ? yard.clientWidth : window.innerWidth;
    const h = inline ? yard.clientHeight : window.innerHeight;
    renderer.setSize(Math.max(1, w), Math.max(1, h), false);
    if (camera) {
      camera.aspect = w / Math.max(1, h);
      /* Chat view-offset (Sage + table centred in the left half) is applied in
         updateChatViewOffset; do not clear it here or a resize would snap her back. */
      camera.updateProjectionMatrix();
    }
  }
  return inline;
}

/* Fit a dropped-in GLB to Sage's height, standing on the floor, facing +Z. */
function prepareGLB(root) {
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  if (size.y > 0.01) {
    const s = SAGE_HEIGHT / size.y;
    root.scale.multiplyScalar(s);
    root.updateMatrixWorld(true);
    const b2 = new THREE.Box3().setFromObject(root);
    const ctr = b2.getCenter(new THREE.Vector3());
    root.position.x -= ctr.x; root.position.z -= ctr.z; root.position.y -= b2.min.y;
  }
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true;
    if (o.isSkinnedMesh) o.frustumCulled = false;
    const ms = Array.isArray(o.material) ? o.material : [o.material];
    ms.forEach((m) => {
      if (m && m.map) m.map.colorSpace = THREE.SRGBColorSpace;
      if (!m) return;
      m.envMapIntensity = 1;
      /* Her baked albedo is near-white (the armour reads 0.85+ in linear), so under ACES and a warm candle key it clips to flat cream.
         A real white satin armour reflects ~70%: pull the albedo down a notch and warm it so the light model can show form. */
      if (REAL && m.color) { m.color.setHex(0xeae2d6); m.envMapIntensity = 0.55; }
    });
  });
  const wrap = new THREE.Group();
  wrap.name = "Sage";
  wrap.add(root);
  wrap.userData.parts = {};
  wrap.userData.modelScale = root.scale.x || 1;
  return wrap;
}

async function boot() {
  if (!hasWebGL()) { failTo2D("no WebGL"); return; }

  const yard = document.getElementById("ckw-yard");
  const canvas = document.getElementById("ckw-yard-canvas");
  const label = document.getElementById("ckw-yard-label");
  /* Safety: if the veil is still up after 25s the model hung or the script died. Hide it and fall back. */
  setTimeout(() => { if (label && !label.hidden) { label.hidden = true; console.warn("ckw: veil timeout, hiding"); } }, 25000);
  if (!yard || !canvas) { failTo2D("missing courtyard markup"); return; }
  yard.hidden = false;

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: !LITE, alpha: false, powerPreference: "low-power" });
  } catch (e) { failTo2D(e && e.message); return; }

  renderer.setPixelRatio(Math.min(LITE ? 1 : 1.5, window.devicePixelRatio || 1));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.shadowMap.enabled = REAL || !LITE; /* phones get the one key-light shadow too (512 px map) */
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = REAL ? 1.18 : 1.3;
  /* realism pass 2 (2026-12-10): ?tm=aces|agx|neutral and ?exp= compare tone curves (review only; the default is chosen below) */
  { const TM = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };
    const tm = flags.tm || (P2 && REAL ? TM_DEFAULT : "aces");
    if (TM[tm]) renderer.toneMapping = TM[tm];
    if (tm !== "aces" && TM_EXP[tm] && REAL) renderer.toneMappingExposure = TM_EXP[tm];
    if (flags.exp && isFinite(+flags.exp)) renderer.toneMappingExposure = +flags.exp; }

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0c0d14);
  scene.fog = new THREE.FogExp2(0x0c0d14, 0.05);
  if (!LITE) { try { scene.environment = makeEnvironment(renderer); scene.environmentIntensity = REAL ? 0.5 : 0.8; } catch (e) {} }

  const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
  /* A second camera only: the same scene and model, re-framed into the snow-globe. The room camera never moves for this. */
  const globeCam = new THREE.PerspectiveCamera(32, 1, 0.1, 40);
  /* The member's study beyond the passage (desire 7, first layer): a separate camera flies from the room view through the
     door into the study and back. The room camera, the chat view offset and the snow globe are untouched. Only a signed-in
     member whose passage is open can enter (window.CKW_MEMBER and window.CKW_PASSAGE_OPEN, both set by base.js). */
  const studyCam = new THREE.PerspectiveCamera(50, 1, 0.05, 40);
  const SD = { want: false, t: 0, from: 0, to: 0, t0: 0, ms: 2600 };
  const _sv = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const passageGrp = () => scene.getObjectByName("Passage");
  const studyChatOpen = () => { const el = document.getElementById("sage-book"); return !!el && el.getAttribute("aria-expanded") === "true"; };
  function setStudy(on) {
    on = !!on && !!window.CKW_PASSAGE_OPEN && !!window.CKW_MEMBER;
    if (SD.want === on) return;
    SD.want = on; SD.from = SD.t; SD.to = on ? 1 : 0; SD.t0 = performance.now();
    if (reduce.matches) SD.t = SD.to;
    document.body.classList.toggle("ckw-in-study", on);
    if (on && studyChatOpen()) { const c = document.getElementById("sage-scroll-close"); if (c) c.click(); }
    window.dispatchEvent(new CustomEvent("ckw:study-state", { detail: { in: on } }));
  }
  window.addEventListener("ckw:study", (ev) => setStudy(!!(ev && ev.detail && ev.detail.enter)));
  window.addEventListener("ckw:passage", (ev) => { if (!(ev && ev.detail && ev.detail.open)) setStudy(false); });
  function studyStep() {
    if (SD.want && (studyChatOpen() || !window.CKW_PASSAGE_OPEN || !window.CKW_MEMBER)) setStudy(false);
    if (SD.t !== SD.to) {
      const k = Math.min(1, (performance.now() - SD.t0) / (SD.ms * Math.max(0.35, Math.abs(SD.to - SD.from))));
      SD.t = k >= 1 ? SD.to : SD.from + (SD.to - SD.from) * k;
    }
    return SD.t;
  }
  function poseStudyCam() {
    const g = passageGrp(); if (!g || !g.userData.study) return false;
    const P = g.userData.study.poses(window.innerHeight > window.innerWidth);
    const e = SD.t * SD.t * (3 - 2 * SD.t), S = 0.45;
    const l0 = camera.getWorldDirection(_sv[0]).multiplyScalar(4).add(camera.position);
    if (e < S) { const k = e / S; studyCam.position.lerpVectors(camera.position, P.door.eye, k); _sv[1].lerpVectors(l0, P.door.look, k); }
    else { const k = (e - S) / (1 - S); studyCam.position.lerpVectors(P.door.eye, P.in.eye, k); _sv[1].lerpVectors(P.door.look, P.in.look, k); }
    studyCam.up.set(0, 1, 0); studyCam.lookAt(_sv[1]);
    studyCam.fov = camera.fov + (P.fov - camera.fov) * e; studyCam.aspect = camera.aspect;
    if (camera.view && camera.view.enabled) { const v = camera.view; studyCam.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX * (1 - e), 0, v.width, v.height); }
    else if (studyCam.view) studyCam.clearViewOffset();
    studyCam.updateProjectionMatrix(); studyCam.updateMatrixWorld();
    return true;
  }
  /* Webverse template v1 (Nov 29): Sage takes the visitor to a place in the Round Table. ck-sage-live decides the place from
     its server-side whitelist (tier-gated); base.js re-checks it and fires "ckw:sage-goto". A third camera glides from the
     room view to the place, holds there, then glides back. The room camera, chat offset, globe and study are untouched.
     Reduced motion: it cuts instead of gliding. Tall shelves that aren't built on this device (phones) only glow. */
  const tourCam = new THREE.PerspectiveCamera(38, 1, 0.1, 40);
  const TOUR = { want: false, t: 0, from: 0, to: 0, t0: 0, ms: 1600, eye: new THREE.Vector3(), look: new THREE.Vector3(), place: null, until: 0 };
  const TOUR_HOLD_MS = 16000;
  function tourTarget(place) {
    if (place === "door") {
      const g = passageGrp(); if (!g || !g.userData.study) return null;
      const d = g.userData.study.doorAnchor(), P = g.userData.study.poses(window.innerHeight > window.innerWidth).door.eye;
      const eye = new THREE.Vector3().lerpVectors(P, camera.position, 0.55); eye.y = 1.55;
      return { eye, look: d.clone().setY(1.3) };
    }
    if (place === "calendar") {   /* Dec 12: Sage's calendar directive glides the view to THE AGENTIC CALENDAR */
      const cw = hallGrp && hallGrp.userData.calendar; if (!cw || !cw.group) return null;
      const p = new THREE.Vector3(); cw.group.getWorldPosition(p); p.y = 0;
      const toC = new THREE.Vector3(-p.x, 0, 2.2 - p.z).normalize();
      const eye = p.clone().addScaledVector(toC, window.innerHeight > window.innerWidth ? 4.6 : 3.6); eye.y = 1.75;
      return { eye, look: new THREE.Vector3(p.x, 1.95, p.z) };
    }
    if (place === "universe") {   /* Dec 13: glide the view to THE UNIVERSE screen (the last web search on the wall) */
      const uw = hallGrp && hallGrp.userData.universe; if (!uw || !uw.group) return null;
      const p = new THREE.Vector3(); uw.group.getWorldPosition(p); p.y = 0;
      const toC = new THREE.Vector3(-p.x, 0, 2.2 - p.z).normalize();
      const eye = p.clone().addScaledVector(toC, window.innerHeight > window.innerWidth ? 4.8 : 4.2); eye.y = 1.75;
      return { eye, look: new THREE.Vector3(p.x, 1.95, p.z) };
    }
    if (place === "content") {   /* Dec 13: glide the view to the CLOVER KINGDOM CONTENT bookshelf (review captures; the plaque and the shelf) */
      const cs = hallGrp && hallGrp.userData.library && hallGrp.userData.library.cases && hallGrp.userData.library.cases.github; if (!cs || !cs.root) return null;
      const p = new THREE.Vector3(); cs.root.getWorldPosition(p); p.y = 0;
      const toC = new THREE.Vector3(-p.x, 0, 2.2 - p.z).normalize();
      const eye = p.clone().addScaledVector(toC, window.innerHeight > window.innerWidth ? 6.2 : 5.0); eye.y = 1.9;
      return { eye, look: new THREE.Vector3(p.x, 2.2, p.z) };
    }
    const m = /^(research|web|intel)$/.exec(place || ""); if (!m) return null;
    const sh = hallGrp && hallGrp.userData.shelves; if (!sh) return null;
    const a = sh.anchors().find((x) => x.key === m[1]); if (!a || a.ghost) return null;
    const p = a.p.clone(), toC = new THREE.Vector3(-p.x, 0, 2.2 - p.z).normalize();
    const portrait = window.innerHeight > window.innerWidth;
    const eye = p.clone().addScaledVector(toC, m[1] === "web" ? (portrait ? 2.8 : 2.3) : 2.9); eye.y = 1.5;
    return { eye, look: new THREE.Vector3(p.x, m[1] === "web" ? 0.75 : 1.25, p.z) };
  }
  function setTour(place) {
    const tgt = place && place !== "table" ? tourTarget(place) : null;
    const on = !!tgt;
    if (on) { TOUR.eye.copy(tgt.eye); TOUR.look.copy(tgt.look); TOUR.until = performance.now() + TOUR_HOLD_MS; }
    TOUR.place = on ? place : null;
    if (TOUR.want !== on || on) { TOUR.want = on; TOUR.from = TOUR.t; TOUR.to = on ? 1 : 0; TOUR.t0 = performance.now(); }
    if (reduce.matches) TOUR.t = TOUR.to;
    document.body.classList.toggle("ckw-touring", on);
    window.dispatchEvent(new CustomEvent("ckw:tour-state", { detail: { place: TOUR.place, moved: on } }));
    return on;
  }
  window.addEventListener("ckw:sage-goto", (ev) => {
    const place = ev && ev.detail && ev.detail.place;
    if (place === "study") { setTour(null); return; } /* base.js opens the study itself (ckw:study) */
    setTour(place);
  });
  window.addEventListener("keydown", (e) => { if (e.key === "Escape" && TOUR.want) setTour(null); });
  function tourStep() {
    if (TOUR.want && (SD.want || performance.now() > TOUR.until)) setTour(null);
    if (TOUR.t !== TOUR.to) {
      const k = Math.min(1, (performance.now() - TOUR.t0) / (TOUR.ms * Math.max(0.35, Math.abs(TOUR.to - TOUR.from))));
      TOUR.t = k >= 1 ? TOUR.to : TOUR.from + (TOUR.to - TOUR.from) * k;
    }
    return TOUR.t;
  }
  function poseTourCam() {
    const e = TOUR.t * TOUR.t * (3 - 2 * TOUR.t);
    const l0 = camera.getWorldDirection(_sv[0]).multiplyScalar(4).add(camera.position);
    tourCam.position.lerpVectors(camera.position, TOUR.eye, e);
    _sv[1].lerpVectors(l0, TOUR.look, e);
    tourCam.up.set(0, 1, 0); tourCam.lookAt(_sv[1]);
    tourCam.fov = camera.fov + ((window.innerHeight > window.innerWidth ? 58 : 44) - camera.fov) * e; tourCam.aspect = camera.aspect;
    if (camera.view && camera.view.enabled) { const v = camera.view; tourCam.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX, 0, v.width, v.height); }
    else if (tourCam.view) tourCam.clearViewOffset();
    tourCam.updateProjectionMatrix(); tourCam.updateMatrixWorld();
    return true;
  }
  /* Universe gesture framing (2026-12-13, desktop / wide): while Sage sends the essence ribbon, the view eases back and turns so both she
     and THE UNIVERSE screen are in frame, then eases home. Uses the tour camera; the room camera never moves. Never during a tour,
     the study, the snow globe or outside. Phones keep the room view (the screen is in frame there already). */
  const GF = { w: 0, eye: new THREE.Vector3(), look: new THREE.Vector3(), on: false };
  const _gf = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function gestureFrameStep(dt) {
    let want = 0;
    if (GESTURE_ON && UNI.t >= 0 && UNI.t < UNI_T.end - 0.4 && !TOUR.want && TOUR.t < 0.001 && !SD.want && globeBlend < 0.02 && window.CKW_REALM !== "outside" && window.innerWidth > 900 && window.innerWidth >= window.innerHeight && sage) {
      const u = typeof uniTarget === "function" ? uniTarget(_gf[0]) : null;
      if (u) {
        const sp = _gf[1].set(sage.position.x, 1.2, sage.position.z);
        const mid = _gf[2].copy(sp).lerp(u, 0.5); mid.y = 1.45;
        const span = Math.hypot(u.x - sp.x, u.z - sp.z);
        const dx = camera.position.x - mid.x, dz = camera.position.z - mid.z, d0 = Math.hypot(dx, dz) || 1;
        const hfov = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) * camera.aspect);
        const dist = Math.max(d0, (span / 2 + 1.1) / Math.tan(hfov / 2));
        GF.eye.set(mid.x + dx / d0 * dist, 1.85, mid.z + dz / d0 * dist); GF.look.copy(mid);
        want = 1;
      }
    }
    if (reduce.matches) GF.w = want; else GF.w += (want - GF.w) * Math.min(1, (dt || 0) * 2.2);
    if (GF.w < 0.002 && !want) GF.w = 0;
    GF.on = want === 1;
    return GF.w;
  }
  function poseGestureCam() {
    const e = GF.w * GF.w * (3 - 2 * GF.w);
    const l0 = camera.getWorldDirection(_sv[0]).multiplyScalar(4).add(camera.position);
    tourCam.position.lerpVectors(camera.position, GF.eye, e);
    _sv[1].lerpVectors(l0, GF.look, e);
    tourCam.up.set(0, 1, 0); tourCam.lookAt(_sv[1]);
    tourCam.fov = camera.fov; tourCam.aspect = camera.aspect;
    if (camera.view && camera.view.enabled) { const v = camera.view; tourCam.setViewOffset(v.fullWidth, v.fullHeight, v.offsetX, 0, v.width, v.height); }
    else if (tourCam.view) tourCam.clearViewOffset();
    tourCam.updateProjectionMatrix(); tourCam.updateMatrixWorld();
    return true;
  }
  const viewCam = () => (TOUR.t > 0.001 || GF.w > 0.001 ? tourCam : camera);
  function screenOf(v, cam) {
    const r = renderer.domElement.getBoundingClientRect(); const p = _sv[2].copy(v).project(cam);
    return { x: Math.round(r.left + (p.x + 1) / 2 * r.width), y: Math.round(r.top + (1 - p.y) / 2 * r.height), vis: p.z < 1 && p.z > -1 && Math.abs(p.x) < 1.05 && Math.abs(p.y) < 1.05, front: p.z < 1 && p.z > -1 };
  }
  let globeBlend = 0;
  let chatViewT = 0; /* 0 = room centred, 1 = centred in the left half (wide chat) */
  const CHAT_VIEW_S = 0.4;
  const CHAT_WIDE = window.matchMedia ? window.matchMedia("(min-width: 900px)") : { matches: true };
  let globeFov = 32;
  const GLOBE_FOV = 32; /* Dec 13: 28 -> 32 so her whole upper body and her station fit the ring */
  const _gLook = new THREE.Vector3(), _gDir = new THREE.Vector3(), _gBook = new THREE.Vector3();
  let narrow = layoutYard(yard, camera, renderer);

  /* round 2: the ground colour is the warm bounce off the rug and the candle-lit stone (it was nearly black), so her underside and the
     chair's shadow side read warm instead of dead */
  scene.add(new THREE.HemisphereLight(0x3a3f55, REAL && !PBR_OFF ? 0x3a2412 : 0x1f160b, REAL ? (LITE ? 0.85 : 0.6) : (LITE ? 1.35 : 1.1)));
  /* Key: warm, one candle-chandelier source up and to the left of the camera, so her form is shaded (lit side, shadow side) and her shadow lands
     on the rug where the camera can see it. It is the only light that casts shadows (phones: a 512 px map). */
  const key = new THREE.SpotLight(REAL ? 0xffd6a4 : 0xffd6a0, REAL ? 26 : 20, 12, REAL ? 0.62 : 0.5, 0.8, 1.4);
  if (REAL) key.position.set(-1.9, 3.7, 2.4); else key.position.set(1.4, 3.4, 3.2);
  key.castShadow = REAL || !LITE;
  key.shadow.mapSize.set(LITE ? 512 : 2048, LITE ? 512 : 2048);
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = LITE ? 4 : 7; /* round 2: 2048 px and a wider filter on desktop: a soft penumbra that still reads as her contact shadow on the rug */
  key.shadow.camera.near = 1.2; key.shadow.camera.far = 9; /* tight depth range: no acne, crisper contact */
  scene.add(key);
  scene.add(key.target);
  /* Rim: cool moonlight from behind, separates the robe and wings from the wall. */
  const rimL = new THREE.DirectionalLight(0xa9b8e8, REAL ? 1.9 : 1.5);
  rimL.position.set(-3.5, 3.2, -3.5);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight(0xffe3b0, REAL ? 1.1 : 0.9);
  rimR.position.set(3.5, 2.0, -2.5);
  scene.add(rimR);
  const lantern = new THREE.PointLight(0xe8b25a, REAL ? 2.2 : 3.4, 7, 1.6);
  lantern.position.set(0.2, 1.9, 0.9);
  scene.add(lantern);
  lantern.userData.base = lantern.intensity;
  /* round 2, desktop: a faint warm bounce up off the rug and floor in front of her (the light the candles and key throw back up) */
  const bounce = (REAL && !LITE && !PBR_OFF) ? new THREE.PointLight(0xffb070, 0.9, 3.2, 2) : null;
  if (bounce) { bounce.position.set(0.9, 0.2, 0.9); scene.add(bounce); }
  const GOV = { on: !/(?:^|[?&])govern=0(?:&|$)/.test(location.search), t: 0, n: 0, sum: 0, done: false, stepped: false, avg: 0 };
  /* Table key: a warm spot on the round table and chair. It no longer casts a second shadow map (the key light's shadow covers the table). */
  const tableKey = new THREE.SpotLight(0xffd9a8, REAL ? 11 : 15, 10, 0.62, 0.7, 1.3);
  tableKey.position.set(0.3, 3.3, 2.7);
  tableKey.target.position.set(-0.25, 0.5, -0.1);
  tableKey.castShadow = !REAL && !LITE;
  tableKey.shadow.mapSize.set(1024, 1024); tableKey.shadow.bias = -0.0004; tableKey.shadow.normalBias = 0.02; tableKey.shadow.radius = 4;
  scene.add(tableKey); scene.add(tableKey.target);

  /* round 2: CC0 photo-scanned flagstones (Poly Haven "Large Grey Tiles"), PBR on desktop, colour-only on phones. The old canvas floor
     painted the light falloff into the texture; now the falloff is a radial vertex colour (bright round the table, dark at the wall)
     and the real lights do the rest. ?pbr=0 keeps the canvas floor. */
  const FLOOR_PBR = REAL && !PBR_OFF;
  let floorMat, floorGeo;
  if (FLOOR_PBR) {
    floorGeo = new THREE.RingGeometry(0.0001, 8, LITE ? 48 : 72, 12);
    const fp = floorGeo.attributes.position, fc = new Float32Array(fp.count * 3);
    for (let i = 0; i < fp.count; i++) { const r = Math.hypot(fp.getX(i), fp.getY(i)), t = Math.min(1, Math.max(0, (r - 1.4) / 5.0)), f = 0.22 + 0.78 * (1 - t * t * (3 - 2 * t)); fc[i * 3] = f; fc[i * 3 + 1] = f * 0.98; fc[i * 3 + 2] = f * 0.95; }
    floorGeo.setAttribute("color", new THREE.BufferAttribute(fc, 3));
    const set = roomSet("floor", LITE, [7, 7]);
    floorMat = LITE ? new THREE.MeshLambertMaterial(Object.assign(set, { color: 0x8a847c, vertexColors: true }))
      : new THREE.MeshStandardMaterial(Object.assign(set, { color: 0x9c958b, roughness: 1, metalness: 0, envMapIntensity: 0.3, vertexColors: true }));
  } else {
    const floorTex = makeFlagstones(LITE ? 256 : 1024);
    floorTex.anisotropy = Math.min(LITE ? 1 : 4, renderer.capabilities.getMaxAnisotropy());
    floorMat = new THREE.MeshLambertMaterial({ map: floorTex, color: 0xffffff }); /* matte stone, no grazing sheen */
    floorGeo = new THREE.CircleGeometry(8, LITE ? 48 : 72);
  }
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = REAL || !LITE;
  scene.add(floor);
  /* The hall around the table (stone wall, moonlit windows, the crest banner, wall candles): see sage-hall.js. ?hall=0 compares. */
  let hallGrp = null;
  try { hallGrp = makeHall({ lite: LITE, hidden: flags.hall === "0", props: flags.props !== "0" }); scene.add(hallGrp); } catch (e) { console.warn("hall failed", e && e.message); }
  /* the Library's source shelves: base.js says which shelf Sage drew from (from the live reply), the shelf glows */
  window.addEventListener("ckw:shelf", (ev) => { const d = ev && ev.detail; const ids = d ? (Array.isArray(d.shelves) && d.shelves.length ? d.shelves : d.shelf ? [d.shelf] : []) : []; if (hallGrp && hallGrp.userData.shelves && ids.length) hallGrp.userData.shelves.light(ids); });
  /* Scene is only: floor, sky, a realistic round table, one chair, Sage. Table and chair are CC0 Poly Haven
     models (see docs/SCENE_ASSETS.md), plain GLB + external same-origin JPEGs (CSP script-src 'self'). */
  const table = new THREE.Group();
  table.name = "RoundTable";
  scene.add(table);
  const TABLE_URL = LITE ? "/base/assets/scene/table_lite.glb?v=1" : "/base/assets/scene/table.glb?v=1";
  const CHAIR_URL = LITE ? "/base/assets/scene/chair_lite.glb?v=1" : "/base/assets/scene/chair.glb?v=1";
  const sceneProps = { table: false, chair: false };
  const propObj = {};
  const interactables = new Map();
  let ix = null; /* active interaction: { id, kind, point, phase, t, yaw, ... } */
  let registeredProps = false;
  function loadProp(url, place, key) {
    new GLTFLoader().load(url, (g) => {
      g.scene.traverse((o) => {
        if (!o.isMesh) return;
        o.castShadow = REAL || !LITE; o.receiveShadow = REAL || !LITE;
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => { if (m && m.map) m.map.colorSpace = THREE.SRGBColorSpace; if (m) m.envMapIntensity = 0.9; });
      });
      place(g.scene); table.add(g.scene); sceneProps[key] = true; propObj[key] = g.scene;
      if (propObj.table && propObj.chair && !registeredProps) { registeredProps = true; registerSceneProps(); }
    }, undefined, (e) => { console.warn("prop load failed", key, e && e.message); });
  }
  /* True scale for a 1.72 m Sage: the Poly Haven table top is 0.804 m and the chair seat 0.48 m as modelled, so the table is
     scaled to a 0.75 m top and the chair to a 0.45 m seat (see docs/SCENE_ASSETS.md). The table is turned so a gap between
     its four legs faces the chair, so a seated Sage's feet land between legs. */
  const TABLE_SCALE = 0.75 / 0.804, CHAIR_SCALE = 0.45 / 0.48;
  const CHAIR_DIR = { x: Math.SQRT1_2, z: -Math.SQRT1_2 }, CHAIR_R = 1.36; /* chair centre, back-right of the table (stays in the phone frame), facing the table.
     Round 2: pulled out 0.14 m further (1.22 -> 1.36) so the spot in front of the seat clears the table top by a body width (it was 0.18 m from the
     rim, so standing there put her hip and right hand into the table). SCOOT_D grew by the same 0.14, so she still sits at the same place. */
  /* physics footprint and state (declared before the props load: their callbacks register the colliders) */
  const FP = [{ x: 0, z: 0.02, r: 0.3, y0: 0, y1: 1.8 }, { x: 0.47, z: -0.13, r: 0.21, y0: 0.62, y1: 1.62 }, { x: -0.47, z: -0.13, r: 0.21, y0: 0.62, y1: 1.62 }];
  const SELF = ["sage"], SELF_V = ["sage", "visitor"]; /* her paths avoid the visitor; her per-frame push ignores them (a visitor never shoves her) */
  let chairLocal = null;
  loadProp(TABLE_URL, (t) => { t.scale.setScalar(TABLE_SCALE); t.rotation.y = -0.663; }, "table");
  /* chair: pulled up to the table on the far-left side, turned to face the centre */
  loadProp(CHAIR_URL, (c) => { c.scale.setScalar(CHAIR_SCALE); c.position.set(CHAIR_DIR.x * CHAIR_R, 0, CHAIR_DIR.z * CHAIR_R); c.rotation.y = Math.atan2(-CHAIR_DIR.x, -CHAIR_DIR.z); }, "chair");

  /* Contact shadows: a soft dark pool under her feet, the chair and the table pedestal. The key light's real shadow can fall off the lit
     part of the floor (and the floor is dark), so the pool is what plants them. Cheap: one transparent quad each, no extra light. */
  const contact = [];
  const blobTex = (() => {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, "rgba(0,0,0,0.9)"); gr.addColorStop(0.35, "rgba(0,0,0,0.55)"); gr.addColorStop(0.7, "rgba(0,0,0,0.16)"); gr.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    const t = new THREE.CanvasTexture(c); return t;
  })();
  const addContact = (x, z, rx, rz, op, rot) => {
    if (!REAL) return null;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, opacity: op, depthWrite: false, fog: true, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    m.rotation.x = -Math.PI / 2; m.rotation.z = rot || 0; m.position.set(x, 0.022, z); m.scale.set(rx * 2, rz * 2, 1); m.renderOrder = 3; m.userData.op = op;
    scene.add(m); contact.push(m); return m;
  };
  addContact(0, 0, 0.62, 0.62, 0.55);                                           /* round table pedestal and feet */
  const chairContact = addContact(CHAIR_DIR.x * CHAIR_R, CHAIR_DIR.z * CHAIR_R, 0.5, 0.5, 0.5, 0);    /* chair legs (follows the chair when it scoots) */
  const sageContact = addContact(0, 0, 0.5, 0.42, 0.95);                         /* her feet (tracks her root every frame) */
  const sageAO = addContact(0, 0, 0.95, 0.8, 0.4);                              /* wide, faint: the pool her body and wings shade */
  function updateContact() {
    if (!sageContact || !sage) return;
    const lift = Math.max(0, sage.position.y), fade = Math.max(0, 1 - lift * 7);
    for (const [m, k] of [[sageContact, 1], [sageAO, 1]]) { m.position.x = sage.position.x; m.position.z = sage.position.z; m.material.opacity = m.userData.op * fade * (sage.visible ? k : 0); const sc = 1 + lift * 2.5; m.scale.x = (m === sageContact ? 1.0 : 1.9) * sc; m.scale.y = (m === sageContact ? 0.84 : 1.6) * sc; }
  }

  const motes = LITE ? makeMotes(24) : makeMotes(160); /* kept for the API, not added: the scene has no extra props */
  motes.visible = false;

  let HAIR = null, WINGS = null, POST = null, CONTACT = null;
  let sage = null, usingGLB = false, mixer = null, clips = {}, staticModel = false; /* staticModel: unrigged Meshy model, so she holds her place (no wandering) until it is rigged */
  try {
    // Only request the model when index.html opts in (data-glb on the canvas, or ?glb=1),
    // so a missing file never logs a 404 console error (smoke test stays green).
    if (!canvas.hasAttribute("data-glb") && flags.glb !== "1") throw new Error("no sage.glb yet");
    const url = (LITE && canvas.getAttribute("data-glb-lite")) || canvas.getAttribute("data-glb") || GLB_URL;
    /* First-load veil: the label is a centred "Sage is coming to the round table" line with a thin shimmer bar; it hides the moment
       she is in the room. No byte percentage: live serves her GLB gzipped, so the browser's total is the packed size while loaded
       counts unpacked bytes (live phone read 246%, desktop 47% at a quarter of the wait). A shimmer is the honest signal. */
    const gltf = await new Promise((ok, err) => new GLTFLoader().load(url && url !== "" ? url : GLB_URL, ok, undefined, err));
    sage = prepareGLB(gltf.scene);
    usingGLB = true;
    /* realism pass 2026-12-10: real five-finger hands on the existing skeleton (base/sage-hands.js); ?hands=old compares */
    try { const hr = installHands(THREE, sage, { old: flags.hands === "old", cut: flags.handcut != null ? +flags.handcut : (flags.gauntlets !== "0" ? -0.006 : undefined), keepShards: flags.shards === "1" }); if (hr) sage.userData.hands = hr; } catch (e) { console.warn("ckw: hands", e); }
    /* armored gloves 2026-12-11 (base/sage-armor-gloves.js): Blender-modelled black glove + back-of-hand white-and-gold plates baked in her GLB; ?gauntlets=0 compares */
    try { const ag = installArmorGloves(THREE, sage, { off: flags.gauntlets === "0", cuff: flags.cuff !== "0" }); if (ag) sage.userData.armorGloves = ag; } catch (e) { console.warn("ckw: armor gloves", e); }
    /* flowing hair (base/sage-hair.js): shader secondary motion on the baked hair weights; ?hair=0 off */
    if (flags.hair !== "0") { try { HAIR = installHair(THREE, sage, P2 ? { shadow: flags.hairshadow !== "0" } : { spec: 0, strand: 0, shadow: false }); if (HAIR) HAIR.uniforms.uHairKey.value.copy(key.position); } catch (e) { console.warn("ckw: hair", e); } }
    /* pass 2 skin (base/sage-skin.js): skin model on her face + the real hands, hands tinted to her exact face colour, camera-side fill
       so her face never goes black with the candle behind her. (?skinenv=1 gives phones the room probe on Sage only: tried, it greyed her skin and hair, so it is off.) */
    if (P2 && flags.skin !== "0") {
      try {
        let env = null;
        if (!scene.environment && flags.skinenv === "1") { try { env = makeEnvironment(renderer); } catch (e) {} }
        const ex = (gltf.asset && gltf.asset.extras) || (gltf.parser && gltf.parser.json && gltf.parser.json.asset && gltf.parser.json.asset.extras) || {};
        const sk = installSkin(THREE, sage, { skinRGB: ex.skinRGB, env, envI: 0.45, fill: flags.fill != null ? +flags.fill : (LITE ? 0.08 : 0.07), rough: flags.skinrough != null ? +flags.skinrough : undefined, scatter: flags.scatter != null ? +flags.scatter : undefined });
        if (sk) sage.userData.skin = sk;
      } catch (e) { console.warn("ckw: skin", e); }
    }
    /* pass 3 hair cards (base/sage-hair-cards.js): loose strand cards grown over her hair shell at load, same sway; ?cards=0 off */
    if (P3 && HAIR && flags.cards !== "0") {
      try { const hc = installHairCards(THREE, sage, HAIR, { lite: LITE, msaa: !LITE, fill: sage.userData.skin ? sage.userData.skin.uniforms.uSkFill : null, count: flags.cardn ? +flags.cardn : undefined }); if (hc) sage.userData.hairCards = hc; }
      catch (e) { console.warn("ckw: hair cards", e); }
    }
    /* pass 3 soft contact shadow: a feathered dark pool right under her (the key light's shadow map is soft and offset, so her feet
       floated a little); costs one quad, phones too. ?contact=0 off */
    if (P3 && flags.contact !== "0") {
      try {
        const c = document.createElement("canvas"); c.width = c.height = 128; const g2 = c.getContext("2d");
        const gr = g2.createRadialGradient(64, 64, 4, 64, 64, 64); gr.addColorStop(0, "rgba(0,0,0,0.62)"); gr.addColorStop(0.35, "rgba(0,0,0,0.34)"); gr.addColorStop(0.7, "rgba(0,0,0,0.1)"); gr.addColorStop(1, "rgba(0,0,0,0)");
        g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
        const tx = new THREE.CanvasTexture(c);
        CONTACT = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.75), new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, color: 0x000000, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false }));
        CONTACT.rotation.x = -Math.PI / 2; CONTACT.position.y = 0.004; CONTACT.renderOrder = 0; CONTACT.name = "SageContact";
        scene.add(CONTACT);
      } catch (e) { console.warn("ckw: contact", e); }
    }
    if (P3 && !LITE && flags.post !== "0") {
      const bq = flags.bloom && /^[\d.]+,[\d.]+,[\d.]+$/.test(flags.bloom) ? flags.bloom.split(",").map(Number) : undefined;
      makePost(THREE, renderer, scene, camera, { bloom: bq }).then((p) => { POST = p; if (GOV.stepped) POST.on = false; }).catch((e) => console.warn("ckw: post", e));
    }
    /* living wings (base/sage-wings.js): breath, slow partial spreads, feather-tip sway on the existing wing bones; ?wings=0 off */
    if (flags.wings !== "0") { try { WINGS = installWings(THREE, sage); } catch (e) { console.warn("ckw: wings", e); } }
    mixer = new THREE.AnimationMixer(gltf.scene);
    staticModel = !(gltf.animations && gltf.animations.length);
    /* Finger tracks are dropped from every clip: the Meshy clips' finger keys were authored against the old broken hand skin (and the
       right hand had no finger bones at all). Both hands are now re-skinned (tools/sage-hand-reskin.py) and posed by one relaxed-hand
       pass in ALIVE, so both hands always match. ?fingers=clip keeps the clip keys for comparison. */
    const FINGER_TRACK = /Hand(Thumb|Index|Middle|Ring|Pinky)\d/;
    (gltf.animations || []).forEach((c) => { if (flags.fingers !== "clip") c.tracks = c.tracks.filter((t) => !FINGER_TRACK.test(t.name)); clips[c.name] = c; });
    if (label) label.hidden = true;
  } catch (e) {
    if (usingGLB === false && sage) sage = null;
    sage = buildStandIn();
    usingGLB = false;
    if (label) label.hidden = true;
  }
  scene.add(sage);
  const parts = sage.userData.parts || {};

  const bones = findBones(sage);
  let unlocked = loadUnlocked();
  if (flags.layers != null && flags.layers !== "") {
    unlocked = Math.max(0, Math.min(LAYERS.length, parseInt(flags.layers, 10) || 0));
  }
  applyAttachments(sage, unlocked);

  const reset = document.getElementById("layer-reset");
  if (reset) {
    reset.addEventListener("click", () => {
      unlocked = 0;
      saveUnlocked(0);
      applyAttachments(sage, unlocked);
    });
  }

  const PHONE = window.innerWidth <= 900; /* layoutYard returns false always, so test the width here */
  let yaw = 0, tx = PHONE ? 0.55 : 1.3, tz = PHONE ? 0.9 : 0.7;
  sage.position.set(tx, 0, tz);
  sage.rotation.y = yaw;
  key.target.position.set(tx, 1.0, tz);
  /* ?cam=close: a portrait framing for review screenshots. */
  const closeCam = () => {
    if (flags.cam !== "close") return;
    camera.clearViewOffset(); camera.fov = 30;
    camera.position.set(tx + 0.3, 1.4, tz + 2.6); camera.lookAt(tx, 1.08, tz);
    camera.updateProjectionMatrix();
  };
  closeCam();
  let state = "idle_pages", stateT = 0, busy = false, hidden = false, posed = false;
  let action = null, lookTarget = null, tAll = 0, currentClip = "";
  let wingSpread = 0, haloPulse = 0, haloBoost = 0, haloApplied = 0;
  let lastT = performance.now();

  /* Meshy rig clips: Idle, Walking_Woman, Talk_with_Hands_Open (plus Walking, Running, unused). */
  const CLIP_FOR = {
    idle_pages: "Idle_4", pause: "Idle_4", look: "Idle_4", listen: "Idle_4", think: "Idle_4", wave: "Idle_4", rise: "Idle_4", greet: "Idle_4",
    walk: "Walking_Woman", talk: "Talk_with_Hands_Open", teach: "Talk_with_Hands_Open", emphasis: "Talk_with_Hands_Open", nod: "Talk_with_Hands_Open"
  };
  function findClip(name) {
    if (CLIP_FOR[name] && clips[CLIP_FOR[name]]) return clips[CLIP_FOR[name]];
    if (clips[name]) return clips[name];
    const re = { idle_pages: /idle|breath|stand/i, walk: /walk/i, talk: /talk|speak/i, wave: /wave|greet/i, look: /look|idle/i, pause: /idle|stand/i }[name];
    const all = Object.values(clips);
    return (re && all.find((c) => re.test(c.name))) || all.find((c) => /idle/i.test(c.name)) || all[0] || null;
  }
  function playClip(name, loop) {
    if (!mixer) return false;
    const clip = findClip(name);
    if (!clip) return false;
    const next = mixer.clipAction(clip);
    if (action === next) return true;
    const fade = 0.4;
    const prev = action;
    action = next;
    action.reset().setLoop(loop === false ? THREE.LoopOnce : THREE.LoopRepeat, loop === false ? 1 : Infinity);
    action.clampWhenFinished = loop === false;
    action.play();
    if (prev) action.crossFadeFrom(prev, fade, false); else action.fadeIn(fade);
    currentClip = clip.name;
    return true;
  }
  /* Meshy 0-credit Idle_4 copied onto this rig. ?idle=old keeps Stand_Wait + the clasped hold. ?idlefix=0 plays the raw clip (left arm out). */
  function standingIdleClip() {
    const want = flags.idle;
    if (want === "old" || want === "stand_wait") return "Stand_Wait";
    if (want && clips[want]) return want;
    if (clips.Idle_4) return "Idle_4";
    return "Stand_Wait";
  }
  function usingMocapIdle() {
    const n = currentClip || standingIdleClip();
    return n !== "Stand_Wait" && /^Idle/.test(n);
  }

  const lerp = THREE.MathUtils.lerp;
  function ease(o, axis, v, k) { o.rotation[axis] = lerp(o.rotation[axis] || 0, v, k); }

  /* Free-hands pose (v04): the grimoire floats on its own, so her arms rest, swing and gesture.
     ?pose=stride freezes a mid-stride frame for review (?t= picks the phase). */
  function poseProcedural(name, t, dt) {
    const b = bones;
    const hip = b.Hips;
    if (!hip) return;
    const k = Math.min(1, dt * 6);
    const breath = Math.sin(tAll * 1.5);
    let aL = { x: 0.04, z: 0.13 }, aR = { x: 0.04, z: -0.13 }, laL = -0.16, laR = -0.16;
    let headX = 0.04 + breath * 0.01, headZ = 0;
    hip.position.y = 0.95 + breath * 0.003;
    if (b.Chest) b.Chest.scale.set(1 + breath * 0.006, 1, 1 + breath * 0.01);
    if (name === "walk" || name === "stride") {
      const s = Math.sin(t * 7);
      if (b.UpperLegL) b.UpperLegL.rotation.x = s * 0.5;
      if (b.UpperLegR) b.UpperLegR.rotation.x = -s * 0.5;
      if (b.LowerLegL) b.LowerLegL.rotation.x = Math.max(0, -s) * 0.75 + 0.05;
      if (b.LowerLegR) b.LowerLegR.rotation.x = Math.max(0, s) * 0.75 + 0.05;
      if (b.FootL) b.FootL.rotation.x = -s * 0.18;
      if (b.FootR) b.FootR.rotation.x = s * 0.18;
      hip.position.y = 0.95 - (1 - Math.abs(s)) * 0.02;
      hip.rotation.y = s * 0.06;
      aL.x = -s * 0.32; aR.x = s * 0.32; laL = -0.25 - Math.max(0, s) * 0.2; laR = -0.25 - Math.max(0, -s) * 0.2;
      headX = 0.02;
    } else {
      ["UpperLegL", "UpperLegR", "LowerLegL", "LowerLegR", "FootL", "FootR"].forEach((n) => { if (b[n]) ease(b[n], "x", 0, k); });
      hip.rotation.y = lerp(hip.rotation.y, 0, k);
    }
    if (name === "talk") {
      aL = { x: -0.5 + Math.sin(t * 3) * 0.08, z: 0.35 }; laL = -0.9 + Math.sin(t * 4) * 0.12;
      headX = Math.sin(t * 6) * 0.03; headZ = -0.04;
    } else if (name === "wave") {
      aR = { x: -0.2, z: -2.5 + Math.sin(t * 2) * 0.05 }; laR = -0.2;
      if (b.LowerArmR) ease(b.LowerArmR, "z", Math.sin(t * 8) * 0.35, k);
    } else if (name === "look") {
      headZ = Math.sin(t * 0.6) * 0.05;
    } else if (name === "idle_pages") {
      aL = { x: -0.18 + breath * 0.02, z: 0.3 }; laL = -0.55; /* left hand open toward the floating book */
    } else if (name === "greet") {
      /* hand raise: right palm up and out, held, small settle */
      const up = Math.min(1, t * 2.2);
      aR = { x: -0.25 * up, z: -0.13 - 1.95 * up }; laR = -0.35 - 0.25 * up;
      headX = 0.02; headZ = 0.05;
    } else if (name === "listen") {
      /* listening tilt: head tilts toward the speaker, hands quiet */
      headX = 0.09; headZ = 0.13 + Math.sin(t * 1.2) * 0.015;
      aL = { x: -0.08, z: 0.2 }; laL = -0.4;
    } else if (name === "think") {
      /* thinking: eyes to the grimoire, left hand open toward it, pages flip, halo brightens */
      headX = 0.12; headZ = -0.08;
      aL = { x: -0.3, z: 0.34 }; laL = -0.7;
    } else if (name === "teach") {
      /* teaching: open palm toward the book, steady head, light talk motion */
      aL = { x: -0.62 + Math.sin(t * 2.4) * 0.05, z: 0.5 }; laL = -0.32;
      headX = Math.sin(t * 5) * 0.025; headZ = -0.05;
    } else if (name === "nod") {
      const n = t < 1.3 ? Math.sin(t * 9) * 0.11 * (1 - t / 1.3) : 0;
      headX = 0.06 + n;
      aL = { x: -0.18, z: 0.3 }; laL = -0.55;
    } else if (name === "emphasis") {
      aL = { x: -0.45, z: 0.42 }; laL = -0.5; aR = { x: -0.1, z: -0.3 }; laR = -0.3;
      headX = -0.02;
    } else if (name === "rise") {
      aL = { x: -0.1, z: 0.32 }; aR = { x: -0.1, z: -0.32 }; laL = -0.3; laR = -0.3;
      headX = -0.03;
    }
    /* rise-and-settle: a short lift (about 6 cm) and a soft landing */
    if (name === "rise") { const r = Math.min(1, t / 1.8); hip.position.y += Math.sin(r * Math.PI) * 0.06; }
    /* spine leans in a touch while listening/teaching */
    if (b.Spine) ease(b.Spine, "x", name === "listen" ? 0.05 : name === "teach" ? 0.03 : name === "think" ? 0.04 : 0, k);
    if (b.UpperArmL) { ease(b.UpperArmL, "x", aL.x, k); ease(b.UpperArmL, "z", aL.z, k); }
    if (b.UpperArmR) { ease(b.UpperArmR, "x", aR.x, k); ease(b.UpperArmR, "z", aR.z, k); }
    if (b.LowerArmL) { ease(b.LowerArmL, "x", laL, k); ease(b.LowerArmL, "z", 0, k); }
    if (b.LowerArmR) { ease(b.LowerArmR, "x", laR, k); if (name !== "wave") ease(b.LowerArmR, "z", 0, k); }
    if (b.HandL) ease(b.HandL, "x", name === "teach" ? -0.42 : (name === "talk" || name === "idle_pages" || name === "think") ? -0.2 : 0.08, k);
    if (b.HandR) ease(b.HandR, "z", name === "greet" ? -0.25 : 0, k);
    if (b.HandR) ease(b.HandR, "x", 0.08, k);
    if (b.Head && !(lookTarget && name !== "walk")) { ease(b.Head, "x", headX, k); ease(b.Head, "z", headZ, k); }
    if (b.Head && lookTarget && name !== "walk") ease(b.Head, "z", headZ, k);
    /* wings breathe; grimoire bobs, turns slowly and pulses */
    /* wings breathe; on emphasis (and rise) they half-spread, then fold back */
    wingSpread = lerp(wingSpread, (name === "emphasis" || name === "rise") ? 1 : 0, Math.min(1, dt * 3));
    if (b.WingL) { b.WingL.rotation.y = Math.sin(tAll * 0.9) * 0.04 + (-1) * 0.45 * wingSpread; b.WingL.rotation.z = 0.12 * wingSpread; }
    if (b.WingR) { b.WingR.rotation.y = -Math.sin(tAll * 0.9) * 0.04 - (-1) * 0.45 * wingSpread; b.WingR.rotation.z = -0.12 * wingSpread; }
    /* halo: brighter while thinking, a soft pulse when she keeps a note (no text) */
    haloPulse = Math.max(0, haloPulse - dt * 0.9);
    const haloWant = (name === "think" ? 1.1 : 0) + Math.sin(Math.min(1, haloPulse) * Math.PI) * 1.6;
    haloBoost = lerp(haloBoost, haloWant, Math.min(1, dt * 5));
    if (parts.halo && parts.halo.material) { parts.halo.material.emissiveIntensity += haloBoost - haloApplied; haloApplied = haloBoost; }
    /* grimoire pages flip while she thinks */
    if (parts.page) {
      parts.page.visible = name === "think";
      if (parts.page.visible) parts.page.rotation.y = -((t * 1.6) % 1) * Math.PI * 0.92;
    }
    const pulse = 0.5 + 0.5 * Math.sin(tAll * 1.8);
    if (parts.bookHolder) {
      parts.bookHolder.position.y = 1.12 + Math.sin(tAll * 1.2) * 0.03 + (name === "talk" || name === "teach" || name === "think" ? 0.06 : 0);
      parts.book.rotation.y = -0.35 + Math.sin(tAll * 0.5) * 0.15;
      parts.book.rotation.z = 0.08 + Math.sin(tAll * 0.8) * 0.04;
    }
    if (parts.sparks) {
      const sp = parts.sparks.geometry.attributes.position, base = parts.sparks.userData.base, sd = parts.sparks.userData.seed;
      for (let i = 0; i < sd.length; i++) {
        const a = tAll * (0.4 + sd[i] * 0.6) + sd[i] * 6.28;
        sp.setX(i, base[i * 3] * Math.cos(a * 0.3) - base[i * 3 + 2] * Math.sin(a * 0.3));
        sp.setY(i, base[i * 3 + 1] + Math.sin(a) * 0.03);
      }
      sp.needsUpdate = true;
    }
    if (parts.bookLight) parts.bookLight.intensity = 0.2 + pulse * 0.15 + (parts.bookLight.userData.boost || 0) + (name === "talk" || name === "teach" ? 0.3 : 0);
    if (parts.glowMat) parts.glowMat.emissiveIntensity = 0.9 + pulse * 0.5 + (name === "talk" || name === "teach" ? 0.8 : 0);
    if (parts.bookAura) parts.bookAura.material.opacity = 0.4 + pulse * 0.25;
    if (parts.seamMat) parts.seamMat.emissiveIntensity = (parts.seamBase || 1.8) * (unlocked >= 3 ? 1.25 : 1) + pulse * 0.25 * (parts.seamBase || 1.8);
  }

  function setState(name) {
    if (ixLocked()) { /* seated / leaning: chat or free-will state changes must not snap her out of the pose */
      if (ix.phase === "seated") ix.talk = (name === "teach" || name === "talk" || name === "emphasis" || name === "nod");
      return;
    }
    state = name;
    stateT = 0;
    if (usingGLB) playClip(name, true);
  }

  /* Wander area and keep-outs: the round table and the chair (her wings are about 0.9 m each side,
     so the discs include that clearance). Route around them with a waypoint instead of cutting through. */
  const KEEP = [{ x: 0, z: 0, r: 1.34 }, { x: CHAIR_DIR.x * CHAIR_R, z: CHAIR_DIR.z * CHAIR_R, r: 1.0 }];
  const AREA = PHONE ? { x0: -0.6, x1: 1.3, z0: -0.4, z1: 2.0 } : { x0: -1.2, x1: 2.2, z0: -0.9, z1: 1.8 };
  const inKeep = (x, z, pad) => KEEP.some((k) => Math.hypot(x - k.x, z - k.z) < k.r + (pad || 0));
  /* Jacob 2026-11-28: no pacing, no wandering, no aimless motion. Every walk entry point is a no-op. */
  const NO_PACING = true;
  function wanderTarget() {
    if (NO_PACING) return { x: sage.position.x, z: sage.position.z };
    for (let i = 0; i < 40; i++) {
      const x = AREA.x0 + Math.random() * (AREA.x1 - AREA.x0), z = AREA.z0 + Math.random() * (AREA.z1 - AREA.z0);
      if (inKeep(x, z, 0.1)) continue;
      if (Math.hypot(x - sage.position.x, z - sage.position.z) < 0.9) continue;
      return { x, z };
    }
    return { x: home.x, z: home.z };
  }
  /* waypoints that keep the straight legs outside every keep-out disc */
  function routeTo(from, to) {
    const pts = [];
    let cur = { x: from.x, z: from.z };
    for (let guard = 0; guard < 4; guard++) {
      let hit = null, hitD = 1e9;
      for (const k of KEEP) {
        const dx = to.x - cur.x, dz = to.z - cur.z, L2 = dx * dx + dz * dz || 1e-9;
        const t = THREE.MathUtils.clamp(((k.x - cur.x) * dx + (k.z - cur.z) * dz) / L2, 0, 1);
        const px = cur.x + dx * t, pz = cur.z + dz * t, d = Math.hypot(px - k.x, pz - k.z);
        if (d < k.r - 0.02 && d < hitD) { hit = { k, px, pz, d }; hitD = d; }
      }
      if (!hit) break;
      let ox = hit.px - hit.k.x, oz = hit.pz - hit.k.z, ol = Math.hypot(ox, oz);
      if (ol < 0.05) { ox = -(to.z - cur.z); oz = to.x - cur.x; ol = Math.hypot(ox, oz) || 1; }
      /* tangent-ish waypoint on the side the path already leans to; pushed out a little past the disc */
      const wp = { x: hit.k.x + ox / ol * (hit.k.r + 0.22), z: hit.k.z + oz / ol * (hit.k.r + 0.22) };
      wp.x = THREE.MathUtils.clamp(wp.x, AREA.x0 - 0.6, AREA.x1 + 0.4); wp.z = THREE.MathUtils.clamp(wp.z, AREA.z0 - 0.5, AREA.z1 + 0.3);
      pts.push(wp); cur = wp;
    }
    pts.push({ x: to.x, z: to.z });
    return pts;
  }
  let route = [], onArrive = null;
  function startWalk(to) {
    onArrive = null;
    if (NO_PACING) { dest = null; route = []; walkLoop = 0; return; }
    const target = to || wanderTarget();
    route = routeTo({ x: sage.position.x, z: sage.position.z }, target);
    dest = route.shift();
    setState("walk");
  }

  function faceToward(x, z, dt, speed) {
    const want = Math.atan2(x - sage.position.x, z - sage.position.z);
    let d = want - yaw;
    while (d > Math.PI) d -= Math.PI * 2;
    while (d < -Math.PI) d += Math.PI * 2;
    yaw += THREE.MathUtils.clamp(d, -speed * dt, speed * dt);
    sage.rotation.y = yaw;
  }


  /* ---------- Interactable objects: marked use points, registered so later webverse objects plug in the same way ----------
     register({ id, kind: "seat" | "surface", object: Object3D, points: [{ name, local: [x, y, z], yaw, ... }] })
       seat:    point.local = seat-surface point (hips go here), point.yaw = facing (local), point.standOffset = how far in front of
                the seat point her feet end up (0.41 for the procedural Sit_Down / Stand_Up clips)
       surface: point.local = where she stands (floor), point.yaw = facing the table edge (local), point.use = "lean"
     A point's world position and facing come from the object's transform each time, so moving the object moves its use points. */
  const IX_CLIPS = { sitDown: "Sit_Down", sitIdle: "Sit_Idle", sitTalk: "Sit_Talk", standUp: "Stand_Up", lean: "Table_Lean" };
  /* Meshy clips (Stand_to_Sit_Transition_M, Chair_Sit_Idle_F, Sitting_Answering_Questions, Sit_to_Stand_Transition_F), re-rooted in Blender so the seated hips sit
     0.41 m behind the root and the seat contact is at 0.45 m. Hips offset after Stand_Up vs Idle (blender metres): STAND_END_SHIFT moves the root so there is no pop. */
  const STAND_END_SHIFT = { x: 0, z: 0 }; /* the Stand_Up clip now ends exactly in the Idle stance (it steps into it), so no root shift is needed */
  const ixLocked = () => !!ix && (ix.phase === "sitting" || ix.phase === "seated" || ix.phase === "standing" || ix.phase === "leaning");
  function worldPoint(ent, pt) {
    const v = new THREE.Vector3(pt.local[0], pt.local[1] || 0, pt.local[2]);
    ent.object.updateWorldMatrix(true, false);
    const pos = ent.object.localToWorld(v.clone());
    const dl = new THREE.Vector3(Math.sin(pt.yaw || 0), 0, Math.cos(pt.yaw || 0));
    const dir = dl.transformDirection(ent.object.matrixWorld); /* object scale is uniform, so the direction is unit */
    return { pos, dir: { x: dir.x, z: dir.z }, yaw: Math.atan2(dir.x, dir.z) };
  }
  function register(def) {
    if (!def || !def.id || !def.object || !Array.isArray(def.points)) return false;
    interactables.set(def.id, { busy: false, ...def });
    if (flags.points === "1") showMarkers(interactables.get(def.id));
    return true;
  }
  function canInteract(what) {
    if (!clipsReady) return false;
    if (what === "sit") return !!(clips[IX_CLIPS.sitDown] && clips[IX_CLIPS.sitIdle] && clips[IX_CLIPS.standUp]) && [...interactables.values()].some((e) => e.kind === "seat" && !e.busy);
    if (what === "lean") return !!clips[IX_CLIPS.lean] && [...interactables.values()].some((e) => e.kind === "surface");
    return false;
  }
  function pickEnt(kind) {
    const list = [...interactables.values()].filter((e) => e.kind === kind && !e.busy);
    return list.length ? list[Math.floor(Math.random() * list.length)] : null;
  }
  function seatApproach(ent, pt) {
    const w = worldPoint(ent, pt), off = pt.standOffset != null ? pt.standOffset : 0.41;
    return { x: w.pos.x + w.dir.x * off, z: w.pos.z + w.dir.z * off, yaw: w.yaw, seat: w.pos };
  }
  /* approach a use point: walk round the keep-out discs to an outside point beside it, then in along a straight final leg */
  function approachRoute(A, pt, kind) {
    const c = KEEP[0];
    const cur = { x: sage.position.x, z: sage.position.z };
    let pre;
    if (kind === "seat") {
      /* come in from the side of the chair (never through it): 0.9 m sideways of the stand point, on the side nearer to her */
      const lx = Math.cos(A.yaw), lz = -Math.sin(A.yaw); /* right-hand side of facing */
      const sgn = ((cur.x - A.x) * lx + (cur.z - A.z) * lz) >= 0 ? 1 : -1;
      pre = { x: A.x + lx * sgn * 0.9, z: A.z + lz * sgn * 0.9 };
    } else {
      pre = { x: A.x - Math.sin(A.yaw) * 0.9, z: A.z - Math.cos(A.yaw) * 0.9 }; /* straight back from the table edge */
    }
    const rx = pre.x - c.x, rz = pre.z - c.z, rl = Math.hypot(rx, rz) || 1;
    const outer = { x: c.x + rx / rl * (c.r + 0.2), z: c.z + rz / rl * (c.r + 0.2) };
    return routeTo(cur, outer).concat([pre, { x: A.x, z: A.z }]);
  }
  function startInteraction(kind, ent, pt) {
    if (!ent || !pt || ix) return false;
    actToken++; /* cancel any pending chat-move timers (greet / nod) so they cannot cut the walk short */
    const A = kind === "seat" ? seatApproach(ent, pt) : (() => { const w = worldPoint(ent, pt); return { x: w.pos.x, z: w.pos.z, yaw: w.yaw }; })();
    ix = { id: ent.id, kind, ent, point: pt, phase: "goto", t: 0, yaw: A.yaw, A };
    ent.busy = true;
    const pts = approachRoute(A, pt, kind);
    route = pts; dest = route.shift(); setState("walk"); nextAt = 99;
    onArrive = () => { if (!ix) return; ix.phase = "turn"; ix.t = 0; dest = null; route = []; state = "interact"; playClip("idle_pages", true); };
    return true;
  }
  /* scoot-in: once seated she slides the chair (and herself) SCOOT_D metres toward the table so she sits closer to it, and slides back out before standing */
  const SCOOT_D = 0.34, SCOOT_T = 0.95;
  function setScoot(v) {
    if (!ix || ix.kind !== "seat" || !ix.sc) return;
    const o = v * SCOOT_D, ent = ix.ent.object, sc = ix.sc;
    ent.position.x = sc.cx + sc.dx * o; ent.position.z = sc.cz + sc.dz * o;
    sage.position.x = sc.sx + sc.dx * o; sage.position.z = sc.sz + sc.dz * o;
    ix.scoot = v;
  }
  function endInteraction() {
    if (ix && ix.scoot) setScoot(0);
    if (ix && ix.ent) ix.ent.busy = false;
    ix = null; onArrive = null; dest = null; route = [];
    state = "idle_pages"; playClip("idle_pages", true); nextAt = 3 + Math.random() * 4;
  }
  const clipLen = (n) => (clips[n] ? clips[n].duration : 1.5);
  function updateInteraction(dt) {
    ix.t += dt;
    if (ix.phase === "turn") {
      let d = ix.yaw - yaw;
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      yaw += THREE.MathUtils.clamp(d, -2.6 * dt, 2.6 * dt); sage.rotation.y = yaw;
      /* settle exactly on the stand point (the walk stops within 5 cm) */
      sage.position.x = lerp(sage.position.x, ix.A.x, Math.min(1, dt * 6)); sage.position.z = lerp(sage.position.z, ix.A.z, Math.min(1, dt * 6));
      if (Math.abs(d) < 0.04 && ix.t > 0.25) {
        ix.phase = ix.kind === "seat" ? "sitting" : "leaning"; ix.t = 0;
        if (ix.kind === "seat") { /* the chair's centre towards the table centre, for the scoot-in */
          const co = ix.ent.object, tb = propObj.table, dx = tb.position.x - co.position.x, dz = tb.position.z - co.position.z, dl = Math.hypot(dx, dz) || 1;
          ix.sc = { cx: co.position.x, cz: co.position.z, sx: sage.position.x, sz: sage.position.z, dx: dx / dl, dz: dz / dl }; ix.scoot = 0;
        }
        playClip(ix.kind === "seat" ? IX_CLIPS.sitDown : IX_CLIPS.lean, false);
        ix.dur = clipLen(ix.kind === "seat" ? IX_CLIPS.sitDown : IX_CLIPS.lean);
      }
    } else if (ix.phase === "sitting") {
      if (ix.t >= ix.dur - 0.05) { ix.phase = "seated"; ix.t = 0; ix.hold = 8 + Math.random() * 8; playClip(IX_CLIPS.sitIdle, true); }
    } else if (ix.phase === "seated") {
      if (busy || ix.talk) ix.t = Math.min(ix.t, ix.hold - SCOOT_T - 0.2); /* stay seated (and scooted in) while a chat reply is in progress */
      const want = ix.talk && clips[IX_CLIPS.sitTalk] ? IX_CLIPS.sitTalk : IX_CLIPS.sitIdle;
      if (currentClip !== want) playClip(want, true);
      const goOut = ix.t >= ix.hold - SCOOT_T, tgt = (!goOut && ix.t >= 0.5) ? 1 : 0, cur = ix.scoot || 0;
      if (cur !== tgt) { const st = dt / SCOOT_T; setScoot(Math.abs(tgt - cur) <= st ? tgt : cur + Math.sign(tgt - cur) * st); }
      if (ix.t >= ix.hold && (ix.scoot || 0) === 0) { ix.phase = "standing"; ix.t = 0; playClip(IX_CLIPS.standUp, false); ix.dur = clipLen(IX_CLIPS.standUp); }
    } else if (ix.phase === "standing" || ix.phase === "leaning") {
      if (ix.t >= ix.dur - 0.05) {
        if (ix.phase === "standing") { /* keep her hips where the clip ended: the Idle stance sits a few cm differently */
          const c = Math.cos(yaw), sn = Math.sin(yaw);
          sage.position.x += STAND_END_SHIFT.x * c + STAND_END_SHIFT.z * sn; sage.position.z += -STAND_END_SHIFT.x * sn + STAND_END_SHIFT.z * c;
        }
        endInteraction();
      }
    }
  }
  function useById(id, pointName) {
    const ent = interactables.get(id); if (!ent || ent.busy || ix) return false;
    const pts = ent.points.filter((q) => !q.blocked);
    const pt = (pointName && ent.points.find((q) => q.name === pointName)) || pts[Math.floor(Math.random() * pts.length)];
    return startInteraction(ent.kind, ent, pt);
  }
  /* the scene's own props: the chair is a seat, the round table a surface with stand-and-lean points around its edge */
  /* ================= Physics layer 1 (base/physics.js): solid table, chair, bookcases and wall, shared with walk.js =================
     The table is a disc of its real top radius (measured from its vertices), the chair an oriented box from its real bounds (it moves
     when she scoots), each bookcase a box, the wall a ring. Sage is a footprint: torso plus a circle per wing at wing height. */
  function localBounds(root) {
    root.updateMatrixWorld(true);
    const p = root.getWorldPosition(new THREE.Vector3()), q = root.getWorldQuaternion(new THREE.Quaternion());
    const inv = new THREE.Matrix4().compose(p, q, new THREE.Vector3(1, 1, 1)).invert(), box = new THREE.Box3(), b = new THREE.Box3(), m = new THREE.Matrix4();
    root.traverse((o) => { if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld)); box.union(b); } });
    return box;
  }
  function physChair() {
    const ch = propObj.chair; if (!ch || !chairLocal) return;
    const b = chairLocal, cx = (b.min.x + b.max.x) / 2, cz = (b.min.z + b.max.z) / 2, y = ch.rotation.y, c = Math.cos(y), sn = Math.sin(y);
    PHYS.set("chair", { x: ch.position.x + cx * c + cz * sn, z: ch.position.z - cx * sn + cz * c, yaw: y });
  }
  function physSetup() {
    const tbl = propObj.table, ch = propObj.chair;
    if (tbl) {
      tbl.updateMatrixWorld(true); const c = tbl.getWorldPosition(new THREE.Vector3()), v = new THREE.Vector3(); let r = 0, top = 0;
      tbl.traverse((o) => { if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return; const pa = o.geometry.attributes.position;
        for (let i = 0; i < pa.count; i++) { v.fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); r = Math.max(r, Math.hypot(v.x - c.x, v.z - c.z)); top = Math.max(top, v.y); } });
      PHYS.add("table", { type: "circle", x: c.x, z: c.z, r: r + 0.01, y0: 0, y1: top, tag: "furniture" });
    }
    if (ch) {
      chairLocal = localBounds(ch); const b = chairLocal;
      PHYS.add("chair", { type: "box", x: 0, z: 0, hx: (b.max.x - b.min.x) / 2, hz: (b.max.z - b.min.z) / 2, yaw: 0, y0: 0, y1: b.max.y, tag: "furniture" }); physChair();
    }
    const lib = (hallGrp && hallGrp.userData.library) || null;
    if (lib) for (const id in lib.cases) { const k = lib.cases[id], o = k.local(0, 0, 0.24, new THREE.Vector3());
      PHYS.add("case_" + id, { type: "box", x: o.x, z: o.z, hx: k.W / 2 + 0.12, hz: 0.25, yaw: k.root.rotation.y, y0: 0, y1: 3.4, tag: "case" }); }
    PHYS.add("wall", { type: "ring", x: 0, z: 0, r: 5.6 - 0.06, y0: -1, y1: 9, tag: "wall" });
  }
  function registerSceneProps() {
    const chair = propObj.chair, tbl = propObj.table;
    try { physSetup(); } catch (e) { console.warn("physics setup", e && e.message); }
    register({ id: "chair-1", kind: "seat", object: chair, points: [{ name: "seat", local: [0, 0.48, 0.12 / CHAIR_SCALE], yaw: 0, standOffset: 0.41 }] }); /* local = model units: seat top 0.48 m, hips 0.12 m (world) forward of the chair centre */
    const tpts = [];
    const cdir = Math.atan2(chair.position.z - tbl.position.z, chair.position.x - tbl.position.x);
    for (let k = 0; k < 8; k++) {
      const a = (k * 45) * Math.PI / 180, R = 0.66; /* stand 0.66 m from the table centre (0.14 m off the rim), the Table_Lean hands land on the top */
      const px = Math.cos(a) * R, pz = Math.sin(a) * R;
      let d = Math.abs(a - cdir); d = Math.min(d, Math.PI * 2 - d);
      tpts.push({ name: "edge_" + k, local: [px, 0, pz], yaw: Math.atan2(-px, -pz), use: "lean", blocked: d < 0.9 });
    }
    /* table points are given in world-aligned (unrotated) angles about the table centre, so keep the table's own yaw out of it */
    register({ id: "table-1", kind: "surface", object: tableAnchor(tbl), points: tpts });
  }
  /* an un-rotated, un-scaled anchor at the table centre so its use points are plain world offsets */
  function tableAnchor(tbl) {
    const a = new THREE.Object3D(); a.position.copy(tbl.position); scene.add(a); a.updateMatrixWorld(true); return a;
  }
  /* debug markers (?points=1): seat point cyan, stand point yellow with a facing arrow, table points green */
  function showMarkers(ent) {
    ent.points.forEach((pt) => {
      const w = worldPoint(ent, pt);
      const stand = ent.kind === "seat" ? seatApproach(ent, pt) : { x: w.pos.x, z: w.pos.z };
      const dot = (col, x, y, z, r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), new THREE.MeshBasicMaterial({ color: col })); m.position.set(x, y, z); scene.add(m); };
      if (ent.kind === "seat") dot(0x00ffff, w.pos.x, w.pos.y, w.pos.z, 0.04);
      dot(pt.blocked ? 0xff3030 : (ent.kind === "seat" ? 0xffee00 : 0x30ff60), stand.x, 0.02, stand.z, 0.04);
      scene.add(new THREE.ArrowHelper(new THREE.Vector3(w.dir.x, 0, w.dir.z), new THREE.Vector3(stand.x, 0.05, stand.z), 0.3, ent.kind === "seat" ? 0xffee00 : 0x30ff60));
    });
  }

  /* Calmer free will: a realistic figure mostly stands, reads, and looks around. */
  function pickFreeWill() {
    if (NO_PACING) return "idle_pages";
    const roll = Math.random();
    if (!staticModel && Object.keys(clips).length) {
      /* rigged Sage: stand, stroll, sit in the chair, or lean on the table (the last two only when those props and clips exist) */
      if (roll < 0.28) return "walk";
      if (roll < 0.5 && canInteract("sit")) return "use_seat";
      if (roll < 0.66 && canInteract("lean")) return "use_table";
      return "idle_pages";
    }
    if (roll < 0.18) return "walk";
    if (roll < 0.4) return "look";
    if (roll < 0.46) return "wave";
    if (roll < 0.52) return "rise";
    if (roll < 0.56) return "emphasis";
    return "idle_pages";
  }

  /* Wing tuck: while she walks to, sits on or leans at a prop, each wing root is rolled in 14 degrees, pitched back 4 and shrunk to 70%, so the wings stay
     compact (about +-0.65 m instead of +-1.0 m) and clear of the chair posts and the table edge. Rigid roots Bone_038 / Bone_042 sit under Spine2. */
  const WING = { theta: 14 * Math.PI / 180, phi: 4 * Math.PI / 180, scale: 0.7, k: 0.85, thetaLean: 0.5 };
  let wingRoots = null, tuck = 0, tuckPhi = WING.phi, leanS = 0, leanBones = null;
  { let h = null, hd = null; sage.traverse((o) => { if (!o.isBone) return; if (/^mixamorig:?hips$/i.test(o.name)) h = o; else if (/^mixamorig:?head$/i.test(o.name)) hd = o; }); if (h && hd) leanBones = { h, hd }; }
  const _lv = new THREE.Vector3(), _lh = new THREE.Vector3();
  { const L = sage.getObjectByName("Bone_038"), R = sage.getObjectByName("Bone_042");
    if (L && R && L.parent && R.parent) wingRoots = { L, R, qL: L.quaternion.clone(), qR: R.quaternion.clone() }; }
  const _tq = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
  const _ax = new THREE.Vector3(1, 0, 0), _az = new THREE.Vector3(0, 0, -1);
  function applyWingTuck(dt) {
    if (!wingRoots) return;
    const target = RIG ? Math.max(D.tuckT, COLL ? COLL.st.wingT : 0) : (ix ? 1 : 0); /* COLL: tuck further when a wing would cut into the chair or table */
    tuck += (target - tuck) * Math.min(1, dt * 2.6); if (Math.abs(target - tuck) < 0.002) tuck = target;
    const w = tuck * tuck * (3 - 2 * tuck);
    sage.getWorldQuaternion(_tq[3]).invert();
    /* the torso pitches forward in Sit_Down / Stand_Up and the table lean, which flicks the wings up and shows their pale underside: measure the
       hips-to-head lean in her own frame and pitch the wing roots back against it, so the wings stay tucked through every transition */
    let lean = 0;
    if (w > 0 && leanBones) {
      leanBones.h.updateWorldMatrix(true, false); leanBones.hd.updateWorldMatrix(true, false);
      _lv.setFromMatrixPosition(leanBones.hd.matrixWorld).sub(_lh.setFromMatrixPosition(leanBones.h.matrixWorld)).applyQuaternion(_tq[3]);
      lean = Math.max(0, Math.atan2(_lv.z, _lv.y));
    }
    leanS += (lean - leanS) * Math.min(1, dt * 14);
    const phiT = WING.phi - WING.k * leanS;
    tuckPhi += (phiT - tuckPhi) * Math.min(1, dt * 14);
    const theta = WING.theta + WING.thetaLean * Math.max(0, leanS - 0.17); /* a deep lean rolls the wings in further, so they stay narrow in the phone frame */
    for (const [bone, rest, sg] of [[wingRoots.L, wingRoots.qL, 1], [wingRoots.R, wingRoots.qR, -1]]) {
      bone.quaternion.copy(rest); bone.scale.setScalar((1 - (1 - WING.scale) * w) * (1 - 0.12 * (COLL ? COLL.st.extra || 0 : 0)));
      if (w <= 0) continue;
      bone.parent.updateWorldMatrix(true, false);
      bone.parent.getWorldQuaternion(_tq[0]).premultiply(_tq[3]);                       /* parent, relative to the wrapper */
      _tq[1].setFromAxisAngle(_ax, tuckPhi * w).multiply(_tq[2].setFromAxisAngle(_az, sg * theta * w)); /* pitch back after rolling in */
      _tq[2].copy(_tq[0]).invert().multiply(_tq[1]).multiply(_tq[0]);                  /* same rotation, in the parent's frame */
      bone.quaternion.premultiply(_tq[2]);
      bone.updateMatrixWorld(true);
    }
  }
  let nextAt = 3, dest = null, home = { x: tx, z: tz };

  /* Chat-driven moves (base.js fires ckw:sage-act): typing -> listen, waiting -> think,
     reply -> teach then nod (sometimes a half wing-spread for emphasis), kept note -> halo pulse. */
  let actToken = 0, replies = 0;
  function moveFor(name, secs, then) {
    const my = ++actToken;
    dest = null; route = []; if (ix && !ixLocked()) { if (ix.ent) ix.ent.busy = false; ix = null; onArrive = null; }
    setState(name);
    if (secs) setTimeout(() => { if (my === actToken && then) then(); }, secs * 1000);
  }
  function backToIdle() { busy = false; if (ix) { ix.talk = false; return; } /* mid-interaction: a late chat timer must not drop her out of it */ setState(reduce.matches ? "pause" : "idle_pages"); nextAt = 3; }
  window.addEventListener("ckw:sage-act", (e) => {
    const name = e && e.detail && e.detail.name;
    if (RIG) { if (!reduce.matches || name === "pulse") directorAct(name, e); return; }
    if (reduce.matches) return; /* reduced motion: no moves and no halo flash */
    if (name === "pulse") { haloPulse = 1; return; }
    if (name === "listen") { if (busy) return; moveFor("listen", 2.6, () => { if (!busy) backToIdle(); }); }
    else if (name === "think") { busy = true; moveFor("think", 0); }
    else if (name === "teach" || name === "nod") {
      replies += 1;
      const emph = replies % 3 === 0;
      const finish = () => {
        if (unlocked < LAYERS.length) { unlocked += 1; saveUnlocked(unlocked); applyAttachments(sage, unlocked); }
        backToIdle();
      };
      const rigged = usingGLB && Object.keys(clips).length > 0; /* rigged: hold the Talk clip for the whole reply, then relax */
      if (name === "nod") moveFor("nod", rigged ? 3.2 : 1.4, finish);
      else if (rigged) moveFor("teach", 4.2, finish);
      else moveFor("teach", 1.8, () => (emph ? moveFor("emphasis", 1.3, () => moveFor("nod", 1.2, finish)) : moveFor("nod", 1.2, finish)));
    }
    else if (["greet", "emphasis", "rise"].includes(name)) moveFor(name, name === "rise" ? 1.9 : 1.6, () => { if (!busy) backToIdle(); });
  });

  window.addEventListener("mousemove", (e) => {
    lookTarget = { x: (e.clientX / window.innerWidth) * 2 - 1, y: -(e.clientY / window.innerHeight) * 2 + 1 };
  }, { passive: true });

  function onResize() {
    narrow = layoutYard(yard, camera, renderer);
    closeCam();
    renderer.setPixelRatio(GOV.stepped ? 1 : Math.min(LITE ? 1 : 1.5, window.devicePixelRatio || 1));
    updateChatViewOffset(0);
  }
  window.addEventListener("resize", onResize);

  document.addEventListener("visibilitychange", () => {
    hidden = document.hidden;
    if (!hidden) { lastT = performance.now(); GOV.prev = 0; }
  });

  let tWalkFixed = 0;
  let manualYaw = null;
  let quietRoom = false, walkLoop = 0;
  const PART_OF = { Book: "grimoire", BookFloat: "grimoire", Page: "grimoire", Halo: "halo", WingMeshL: "wings", WingMeshR: "wings", Staff: "staff", HeadSkin: "face", Crest: "crest", Hair: "face" };
  function partOf(obj) {
    for (let o = obj; o; o = o.parent) { if (PART_OF[o.name]) return PART_OF[o.name]; if (o === sage) break; }
    return "armor";
  }
  function reactTo(part) {
    if (NO_PACING) { window.dispatchEvent(new CustomEvent("ckw:sage-touch", { detail: { part } })); return; } /* no look / wave / stride reactions */
    if (part === "grimoire" || part === "staff") { dest = null; setState("talk"); }
    else if (part === "wings") { dest = null; setState("look"); }
    else if (part === "halo" || part === "face" || part === "crest") { dest = null; setState("wave"); }
    else { dest = null; setState("stride"); tWalkFixed = 0.22; }
    nextAt = 5;
    window.dispatchEvent(new CustomEvent("ckw:sage-touch", { detail: { part } }));
  }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  canvas.addEventListener("click", (e) => {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, viewCam()); /* the view she is drawn through (a tour glide uses its own camera) */
    if (window.CKW_REALM === "outside") { dragged = false; return; } /* Dec 13: out on the grounds the hall's things are not tappable (outside-realm.js owns taps there) */
    if (SD.want) { dragged = false; return; } /* in the study the room behind is not tappable */
    const hit = ray.intersectObject(sage, true).find((h) => h.object.visible && !(h.object.isSprite) && !(h.object.isPoints));
    if (dragged) { dragged = false; return; } /* a drag turns her; it isn't a tap */
    /* Dec 13: a tap on the ROUND TABLE itself opens the Round Table Scroll ("Table a Topic", round-table-scroll.js) from anywhere in the room: no walking up and no range check.
       The table is solid, so it is checked first (the shelves and the door sit behind it), and Sage in front of it still wins. */
    const rtObj = propObj.table;
    if (rtObj && rtObj.visible !== false) {
      const th = ray.intersectObject(rtObj, true).filter((h) => h.object.isMesh && h.object.visible);
      if (th.length && (!hit || th[0].distance < hit.distance)) { window.dispatchEvent(new CustomEvent("ckw:round-table-click", { detail: { via: "table" } })); return; }
    }
    /* a tap on the open door (or the study seen through it) walks a member in */
    if (window.CKW_PASSAGE_OPEN && window.CKW_MEMBER) {
      const g = passageGrp(), st = g && g.getObjectByName("Study");
      const ph = g && g.userData.hitMeshes ? ray.intersectObjects(g.userData.hitMeshes.concat(st ? [st] : []), true).filter((h) => !h.object.isSprite) : [];
      if (ph.length && (!hit || ph[0].distance < hit.distance)) { setStudy(true); return; }
    } else {
      /* Nov 29: a tap on the closed door tells the visitor how it opens (base.js shows a short real-text note by the door) */
      const g = passageGrp();
      const ph = g && g.userData.hitMeshes ? ray.intersectObjects(g.userData.hitMeshes, true).filter((h) => !h.object.isSprite) : [];
      if (ph.length && (!hit || ph[0].distance < hit.distance)) { window.dispatchEvent(new CustomEvent("ckw:door-closed")); return; }
    }
    /* Dec 12: a tap on THE UNIVERSE portal (frame, screen or plaque) opens the Portal Viewer with the quick-launch bar (sage-portal.js) */
    const uni = hallGrp && hallGrp.userData.universe;
    if (uni && uni.group && uni.group.visible !== false && !(uni.group.parent && uni.group.parent.visible === false)) {
      const uh = ray.intersectObject(uni.group, true).filter((h) => h.object.isMesh && h.object.name !== "UniverseHalo");
      if (uh.length && (!hit || uh[0].distance < hit.distance)) { window.dispatchEvent(new CustomEvent("ckw:universe-click", { detail: { state: uni.state() } })); return; }
    }
    /* Dec 12: a tap on THE AGENTIC CALENDAR (frame, screen or plaque) opens the Calendar Feed panel (sage-calendar-feed.js) */
    const calW = hallGrp && hallGrp.userData.calendar;
    if (calW && calW.group && calW.group.visible !== false && !(calW.group.parent && calW.group.parent.visible === false)) {
      const ch = ray.intersectObject(calW.group, true).filter((h) => h.object.isMesh && h.object.name !== "CalendarHalo");
      if (ch.length && (!hit || ch[0].distance < hit.distance)) { window.dispatchEvent(new CustomEvent("ckw:calendar-click", { detail: { state: calW.state() } })); return; }
    }
    /* Dec 13: a tap on the CLOVER KINGDOM CONTENT bookshelf (carcass, books, plaque) opens its shelf (content-shelf.js) from anywhere in the room: no walking up */
    const csRoot = hallGrp && hallGrp.userData.library && hallGrp.userData.library.cases && hallGrp.userData.library.cases.github && hallGrp.userData.library.cases.github.root;
    if (csRoot && csRoot.userData.contentShelf && csRoot.visible !== false && !(csRoot.parent && csRoot.parent.visible === false)) {
      const sh2 = ray.intersectObject(csRoot, true).filter((h) => h.object.isMesh && h.object.visible);
      if (sh2.length && (!hit || sh2[0].distance < hit.distance)) { window.dispatchEvent(new CustomEvent("ckw:content-click", { detail: { shelf: "content" } })); return; }
    }
    if (RIG) { if (hit) { noteActive(); let o = hit.object; while (o && o !== sage) { if (o === bookNode) { window.dispatchEvent(new CustomEvent("ckw:sage-book-tap")); break; } o = o.parent; } } return; }
    if (hit) reactTo(partOf(hit.object));
  });
  /* drag (mouse, pen or touch, sideways) on the 3D view turns Sage; a short tap still touches her */
  let dragFrom = null, dragged = false;
  canvas.style.touchAction = "pan-y";
  canvas.addEventListener("pointerdown", (e) => { if (window.CKW_WALK_LOOK || (e.button !== undefined && e.button > 0)) return; dragFrom = { x: e.clientX, yaw: manualYaw != null ? manualYaw : yaw }; dragged = false; });
  canvas.addEventListener("pointermove", (e) => {
    if (!dragFrom || window.CKW_WALK_LOOK) return;
    const dx = e.clientX - dragFrom.x;
    if (!dragged && Math.abs(dx) < 6) return;
    dragged = true; manualYaw = dragFrom.yaw + dx * 0.01;
  });
  const endDrag = () => { dragFrom = null; };
  window.addEventListener("pointerup", endDrag); window.addEventListener("pointercancel", endDrag);
  if (flags.pose) {
    posed = true;
    if (flags.pose === "walk" && !NO_PACING) {
      sage.position.set(tx - 0.5, 0, tz + 0.3);
      yaw = 0.6; sage.rotation.y = yaw;
      dest = { x: tx, z: tz };
      setState("walk");
    }
    else if (flags.pose === "talk") { setState("talk"); busy = true; }
    else if (flags.pose === "wave") setState("wave");
    else if (flags.pose === "stride") { setState("stride"); tWalkFixed = parseFloat(flags.t || "0.22") || 0.22; }
    else if (["greet", "listen", "think", "teach", "nod", "emphasis", "rise"].includes(flags.pose)) { setState(flags.pose); stateT = parseFloat(flags.t || "0") || 0; }
    else setState("idle_pages");
  } else {
    setState(reduce.matches ? "pause" : "idle_pages");
    /* greet each fresh visit with a hand raise */
    /* (the 1.4 s boot greet is gone: no motion without a reason) */
  }

  yard.hidden = false;
  if (window.__sageSprite && typeof window.__sageSprite.stop === "function") window.__sageSprite.stop();
  /* Walking (base/walk.js): a visitor can walk the room. walk.js sets WALK_PRE; it runs once per frame just before the room is drawn. */
  let WALK_PRE = null;
  const walkBlocked = () => !!(SD.want || TOUR.want || globeBlend > 0.02 || document.body.classList.contains("sage-globe") || document.body.classList.contains("ckw-calfeed-open"));
  const walkInfo = () => {
    const box = (o) => { if (!o) return null; const b = new THREE.Box3().setFromObject(o); return b.isEmpty() ? null : { minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, h: b.max.y }; };
    return { table: box(propObj.table), chair: box(propObj.chair), hallR: 5.6 };
  };
  /* true if a screen point lands on something that already answers a tap (Sage, the passage door): walking then leaves the tap alone */
  const walkPick = (cx, cy) => {
    if (window.CKW_REALM === "outside") return false;
    const r = canvas.getBoundingClientRect();
    ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    if (ray.intersectObject(sage, true).some((h) => h.object.visible && !h.object.isSprite && !h.object.isPoints)) return true;
    const g = passageGrp();
    return !!(g && g.userData.hitMeshes && ray.intersectObjects(g.userData.hitMeshes, true).some((h) => !h.object.isSprite));
  };
  window.__CKW_SAGE3D = {
    floatPose: FLOAT_POSE,
    gesture: () => ({ frame: +GF.w.toFixed(3), on: GESTURE_ON, uni: { t: +UNI.t.toFixed(2), w: +UNI.w.toFixed(3), count: UNI.count, why: UNI.why, trail: !!(ESS.line && ESS.line.visible) }, reach: +REACH.w.toFixed(3), ph: SH && SH.job ? SH.job.ph : null, clock: +D.clock.toFixed(1), talk: !!(D.talk && D.clock < D.talkUntil), busy: !!busy, noteUntil: +(D.noteUntil||0).toFixed(1), teach: { active: D.clock < TEACH.until, count: TEACH.count }, quill: quill ? +quill.alpha.toFixed(2) : null, book: D.bookMode, mode: D.mode }),
    arms: () => ({ on: ARMS_DOWN_ON, w: +ARMS.w.toFixed(3), want: ARMS.want, speak: +ARMS.speak.toFixed(3), item: ARMS.item, busy, talk: D.talk, mode: D.mode }),
    float: () => ({ on: FLOAT_ON, w: +FLOAT.w.toFixed(3), lift: +FLOAT.lift.toFixed(3), speed: +FLOAT.speed.toFixed(2), want: FLOAT.want, y: +sage.position.y.toFixed(3) }),
    gait: (log) => { const G = ALIVE && ALIVE.GT; if (!G) return null; if (log === "start") G.log = []; const out = { w: +G.w.toFixed(2), m: +G.m.toFixed(2), ph: +G.ph.toFixed(3), speed: +G.speed.toFixed(2), S: +G.S.toFixed(2), steps: G.steps, settle: G.settle, hipDrop: +G.hipDrop.toFixed(3), ankH: +G.ankH.toFixed(3), feet: { L: G.feet.L.p.toArray().map((v) => +v.toFixed(3)), R: G.feet.R.p.toArray().map((v) => +v.toFixed(3)) } }; if (log === "take") { out.log = G.log; G.log = null; } return out; },
    quality: () => ({ lite: LITE, pbr: !PBR_OFF, governor: { on: GOV.on, done: GOV.done, avgMs: GOV.avg, steppedDown: GOV.stepped } }),
    walkHook: (fn) => { WALK_PRE = typeof fn === "function" ? fn : null; },
    walkBlocked, walkInfo, walkPick,
    shelves: () => (hallGrp && hallGrp.userData.shelves ? hallGrp.userData.shelves.state() : null),
    tour: () => ({ want: TOUR.want, t: +TOUR.t.toFixed(3), place: TOUR.place }),
    study: () => { const g = passageGrp(); return { want: SD.want, t: +SD.t.toFixed(3), room: g && g.userData.study ? g.userData.study.state() : null }; },
    /* overlay anchors (screen px): "door" with the room camera while outside, "study" with the study camera once inside */
    anchors: (which) => {
      if (which === "shelves") { const sh = hallGrp && hallGrp.userData.shelves; if (!sh || SD.t > 0.001 || globeBlend > 0.02) return null; return sh.anchors().map((a) => Object.assign({ key: a.key, lit: a.lit }, screenOf(a.p, viewCam()))); }
      const g = passageGrp(); if (!g || !g.userData.study) return null;
      if (which === "door") { if (SD.t > 0.001) return null; return screenOf(g.userData.study.doorAnchor(), viewCam()); }
      if (SD.t < 0.97) return null;
      return g.userData.study.anchors().map((a) => Object.assign({ key: a.key }, screenOf(a.p, studyCam)));
    },
    state: () => state,
    usingGLB: () => usingGLB,
    layers: () => unlocked,
    lite: () => LITE,
    clip: () => currentClip,
    wingTuck: () => tuck,
    wings: (o) => (WINGS ? (o === "spread" ? (WINGS.spreadNow(), WINGS.state()) : WINGS.state()) : null),
    skin: (o) => { const k = sage && sage.userData.skin; if (!k) return null; const U = k.uniforms;
      if (o && o.fill != null) U.uSkFill.value.setRGB(1.0, 0.86, 0.72).multiplyScalar(+o.fill);
      if (o && o.tm) { const TM = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping }; if (TM[o.tm]) renderer.toneMapping = TM[o.tm]; }
      if (o && o.exp != null) renderer.toneMappingExposure = +o.exp;
      if (o && o.pore != null) U.uSkPore.value = +o.pore; if (o && o.rough != null) U.uSkRough.value = +o.rough;
      return { fill: +U.uSkFill.value.r.toFixed(3), pore: U.uSkPore.value, rough: U.uSkRough.value, tm: renderer.toneMapping, exp: renderer.toneMappingExposure }; },
    hair: () => (HAIR ? { off: HAIR.uniforms.uHairOff.value.toArray().map((v) => +v.toFixed(4)), t: +HAIR.state.t.toFixed(2) } : null),
    lean: () => leanS,
    feet: () => { const r = []; sage.updateMatrixWorld(true); sage.traverse((o) => { if (o.isBone && /^mixamorig:?(left|right)foot$/i.test(o.name)) { const v = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld); r.push([+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]); } }); return r; },
    wingSpan: () => { /* debug: wing bone extents in her own frame (x sideways, y up, z forward), metres */
      const out = { L: [9, -9, 9, -9, 9, -9], R: [9, -9, 9, -9, 9, -9] }, v = new THREE.Vector3(), inv = new THREE.Matrix4();
      sage.updateMatrixWorld(true); inv.copy(sage.matrixWorld).invert();
      sage.traverse((o) => { if (!o.isBone) return; const m = /^Bone_0*(\d+)$/.exec(o.name); if (!m) return; const n = +m[1];
        if (!((n >= 35 && n <= 42) || (n >= 83 && n <= 94))) return; v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
        const side = v.x > 0 ? "L" : "R", a = out[side]; a[0] = Math.min(a[0], v.x); a[1] = Math.max(a[1], v.x); a[2] = Math.min(a[2], v.y); a[3] = Math.max(a[3], v.y); a[4] = Math.min(a[4], v.z); a[5] = Math.max(a[5], v.z); });
      return out; },
    scoot: () => (RIG ? D.scootV : (ix && ix.scoot) || 0),
    rig: () => (RIG ? { mode: D.mode, t: +D.t.toFixed(2), talk: D.talk, busy, gaze: G.target, gy: +G.yaw.toFixed(2), gp: +G.pitch.toFixed(2), book: D.bookMode, scoot: +D.scootV.toFixed(2), clip: currentClip, tuck: +tuck.toFixed(2), x: +sage.position.x.toFixed(2), z: +sage.position.z.toFixed(2), yaw: +yaw.toFixed(2) } : null),
    gazeBias: (y, p) => { G.biasY = y; G.biasP = p; },
    coll: (o) => { if (!COLL) return null; if (o && o.off != null) COLL.st.on = !o.off; return COLL.report(); },
    face: (n, d) => (FACE ? (n ? (n === "blink" ? null : FACE.cue(n, d || 3, true)) : FACE.state()) : null),
    faceForce: (o) => (FACE ? (FACE.force(o), FACE.state()) : null),
    fw: (o) => { if (o) { if (o.act) { FW.next = 0; FW.force = o.act; } if (o.page) FW.nextPage = 0; } return { act: FW.act, self: FW.self, stretch: +FW.stretch.toFixed(2), flip: +FW.flip.toFixed(2), log: FW.log.slice(-8) }; },
    hold: (o) => { if (!ALIVE) return null; const H = ALIVE.HOLDIK; if (o) for (const k in o) { if (k === "hang" && ALIVE.HANG) { for (const sd of ["L", "R"]) if (o.hang[sd]) Object.assign(ALIVE.HANG[sd], o.hang[sd]); } else if ((k === "L" || k === "R") && typeof o[k] === "object") Object.assign(H[k], o[k]); else H[k] = o[k]; }
      const v = new THREE.Vector3(), qi = new THREE.Quaternion(); sage.updateMatrixWorld(true); sage.getWorldQuaternion(qi).invert(); const hp = ALIVE.by.Hips ? ALIVE.by.Hips.getWorldPosition(new THREE.Vector3()) : v.clone();
      const pos = (n) => { const b = ALIVE.by[n]; if (!b) return null; b.getWorldPosition(v).sub(hp).applyQuaternion(qi); return [+v.x.toFixed(3), +v.y.toFixed(3), +v.z.toFixed(3)]; };
      return { w: +H.w.toFixed(2), off: H.off, err: { L: +H.err.L.toFixed(3), R: +H.err.R.toFixed(3) }, reach: H.reach, L: H.L, R: H.R, hand: { L: pos("LeftHand"), R: pos("RightHand") }, elbow: { L: pos("LeftForeArm"), R: pos("RightForeArm") }, shoulder: { L: pos("LeftArm"), R: pos("RightArm") }, hips: [+hp.x.toFixed(3), +hp.y.toFixed(3), +hp.z.toFixed(3)] }; },
    guard: (o) => (ALIVE && ALIVE.GUARD ? (o === "tables" ? ALIVE.GUARD.tables() : Object.assign(ALIVE.GUARD.report(), { hang: +ALIVE.MH.w.toFixed(2), seat: +ALIVE.SR.w.toFixed(2) })) : null),
    wrist: () => (ALIVE && ALIVE.boneAngles ? { LH: ALIVE.boneAngles(ALIVE.by.LeftHand), RH: ALIVE.boneAngles(ALIVE.by.RightHand), LF: ALIVE.boneAngles(ALIVE.by.LeftForeArm), RF: ALIVE.boneAngles(ALIVE.by.RightForeArm) } : null),
    alive: (o) => { if (!ALIVE) return null; if (o) Object.assign(ALIVE.T, o); return { off: ALIVE.T.off, nolimit: ALIVE.T.nolimit, tweak: ALIVE.T.tweak }; },
    stance: (o) => { if (!ALIVE) return null; const S = ALIVE.ST; if (o) { if (o.side != null) S.side = o.side; if (o.next != null) S.next = o.next; if (o.ready === false) S.ready = false; } return { old: ALIVE.STANCE_OLD, side: S.side, v: +S.v.toFixed(3), next: +S.next.toFixed(2), ready: S.ready, plant: S.plant, footY: S.footY, err: { L: +S.err.L.toFixed(3), R: +S.err.R.toFixed(3) } }; },
    scrub: (name, t) => { if (!RIG) return; D.mode = "debug"; mixer.stopAllAction(); action = null; playClip(name, false); if (action) { action.stop(); action.play(); action.setEffectiveWeight(1); action.time = t; action.paused = true; } },
    openBook: () => +openT.toFixed(2),
    camera: () => camera,
    scene: () => scene, /* Dec 13: the Outside Realm (outside-realm.js) adds its grounds to this same scene: one renderer, one loop */
    model: () => sage, /* debug: her model group (review tools) */
    post: () => (POST ? { on: POST.on, bloom: [POST.bloom.strength, POST.bloom.radius, POST.bloom.threshold] } : null),
    cards: () => (sage && sage.userData.hairCards ? { cards: sage.userData.hairCards.cards, hairline: sage.userData.hairCards.hairline, verts: sage.userData.hairCards.verts, hairPts: sage.userData.hairCards.hairPts } : null),
    phys: () => (D && D.P ? { P: D.P, A: { x: D.A.x, z: D.A.z }, gate: D.gate, clear: +PHYS.fpClear(FP, sage.position.x, sage.position.z, yaw, SELF_V).toFixed(3), visitorGap: +PHYS.fpClear(FP, sage.position.x, sage.position.z, yaw, (o) => o.id !== "visitor").toFixed(3), mv: D.mv ? D.mv.path.length : 0, colliders: PHYS.list().map((o) => o.id) } : null),
    life: (o) => { if (!ALIVE || !ALIVE.LIFE) return null; const L = ALIVE.LIFE; if (o) { if ("on" in o) L.on = !!o.on; if (o.g) L.g = Object.assign({ side: "L", age: 0, a: 1, h: 1, b: 1 }, o.g); if (o.next != null) L.next = o.next; } return { on: L.on, g: L.g && { kind: L.g.kind, side: L.g.side, age: +L.g.age.toFixed(2) }, last: L.last, next: +L.next.toFixed(1), L: L.L.o.map((v) => +v.toFixed(3)), R: L.R.o.map((v) => +v.toFixed(3)) }; }, /* debug: arm life (pass 4) */
    relax: (o) => { if (!ALIVE || !ALIVE.RELAX) return null; const R = ALIVE.RELAX; if (o) for (const k in o) { if (R[k] && typeof R[k] === "object" && !Array.isArray(R[k])) Object.assign(R[k], o[k]); else R[k] = o[k]; } return JSON.parse(JSON.stringify(R)); }, /* debug: tune the relaxed hands */
    bone: (n) => { if (!sage) return null; let b = null; sage.traverse((o) => { if (!b && o.isBone && o.name.replace(/^mixamorig:?/, "") === n) b = o; }); if (!b) return null; sage.updateMatrixWorld(true); const v = b.getWorldPosition(new THREE.Vector3()); return [+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]; }, /* debug: a bone's world position */
    quill: () => (quill ? { a: +quill.alpha.toFixed(2), on: quill.on, vis: quill.root.visible, trail: quillTrail.length } : null),
    rigDo: (n) => { if (n === "sit") D.forceSit = true; else if (n === "stand") { D.wantStand = true; D.forceStand = true; } else if (n === "write") D.forceWrite = true; },
    bookNode: () => bookNode,
    faceGuard: (o) => { if (!FACEG) return null; if (o && o.off != null) FACEG.st.on = !o.off; const g = FACEG.st; return { on: g.on, ok: g.ok, fu: +g.fu.toFixed(3), fv: +g.fv.toFixed(3), chin: +(g.chin || 0).toFixed(3), d3: +g.d3.toFixed(3), dp: +g.dp.toFixed(3), w: +g.w.toFixed(2), push: +g.push.toFixed(3), n: g.n, R: { ...FG } }; },
    faceProbe: (() => { /* debug: how much of her face the floating book covers from the current camera (screen bounds + true ray occlusion) */
      let HS = null; const V = () => new THREE.Vector3(), rc = new THREE.Raycaster(), tmp = V(), cpos = V();
      const setup = () => { HS = []; let hb = null; sage.traverse((o) => { if (o.isBone && /^mixamorig:?head$/i.test(o.name)) hb = o; });
        sage.traverse((o) => { if (!o.isSkinnedMesh || !hb) return; const bi = o.skeleton.bones.indexOf(hb); if (bi < 0) return;
          const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, ids = [];
          for (let i = 0; i < si.count; i++) for (let j = 0; j < 4; j++) if (si.getComponent(i, j) === bi && sw.getComponent(i, j) > 0.5) { ids.push(i); break; }
          const step = Math.max(1, Math.floor(ids.length / 300)); HS.push({ m: o, ids: ids.filter((_, k) => k % step === 0) }); });
        HS.hb = hb; };
      const proj = (p, r, W, H) => { tmp.copy(p).project(camera); const x = (tmp.x + 1) / 2 * W, y = (1 - tmp.y) / 2 * H; r[0] = Math.min(r[0], x); r[1] = Math.min(r[1], y); r[2] = Math.max(r[2], x); r[3] = Math.max(r[3], y); };
      const area = (r) => Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]);
      const inter = (a, b) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);
      return () => {
        if (!RIG || !bookNode) return null; if (!HS) setup(); if (!HS.hb) return null;
        sage.updateMatrixWorld(true); camera.updateMatrixWorld(); cpos.setFromMatrixPosition(camera.matrixWorld);
        const cv = renderer.domElement, W = cv.clientWidth, H = cv.clientHeight;
        const pts = []; for (const h of HS) for (const i of h.ids) { const p = V().fromBufferAttribute(h.m.geometry.attributes.position, i); h.m.applyBoneTransform(i, p); p.applyMatrix4(h.m.matrixWorld); pts.push(p); }
        const hc = V(); for (const p of pts) hc.add(p); hc.multiplyScalar(1 / pts.length);
        const q = new THREE.Quaternion(); HS.hb.getWorldQuaternion(q); const fwd = (headFwdLocal ? headFwdLocal.clone() : V().set(0, 0, 1)).applyQuaternion(q);
        const face = pts.filter((p) => tmp.copy(p).sub(hc).dot(fwd) > 0.02);
        const rH = [1e9, 1e9, -1e9, -1e9], rF = [1e9, 1e9, -1e9, -1e9], rB = [1e9, 1e9, -1e9, -1e9];
        for (const p of pts) proj(p, rH, W, H); for (const p of face) proj(p, rF, W, H);
        const meshes = []; let bmin = 1e9, clear = 1e9; const bc = V(); let nb = 0;
        bookNode.traverseVisible((o) => { if (!o.isMesh || !o.geometry || !o.geometry.attributes.position || o.geometry.attributes.position.count <= 3) return; meshes.push(o);
          const pa = o.geometry.attributes.position, st = Math.max(1, Math.floor(pa.count / 400));
          for (let i = 0; i < pa.count; i += st) { const p = V().fromBufferAttribute(pa, i).applyMatrix4(o.matrixWorld); proj(p, rB, W, H); bmin = Math.min(bmin, p.distanceTo(cpos)); bc.add(p); nb++;
            if (i % (st * 4) === 0) for (const f of face) { const d = p.distanceTo(f); if (d < clear) clear = d; } } });
        bc.multiplyScalar(1 / Math.max(1, nb));
        let occ = 0; for (const f of face) { const dir = V().subVectors(f, cpos); const L = dir.length(); rc.set(cpos, dir.normalize()); rc.far = L - 0.005; if (rc.intersectObjects(meshes, false).length) occ++; }
        const af = area(rF), ah = area(rH), fd = hc.distanceTo(cpos);
        return { mode: D.mode, clip: currentClip, t: +D.t.toFixed(3), book: D.bookMode, open: +openT.toFixed(2),
          ovFace: af ? +(inter(rB, rF) / af).toFixed(3) : 0, ovHead: ah ? +(inter(rB, rH) / ah).toFixed(3) : 0, front: bmin < fd,
          occFace: face.length ? +(occ / face.length).toFixed(3) : 0, clear: +clear.toFixed(3), bookC: [+bc.x.toFixed(3), +bc.y.toFixed(3), +bc.z.toFixed(3)], headC: [+hc.x.toFixed(3), +hc.y.toFixed(3), +hc.z.toFixed(3)],
          rF: rF.map((v) => Math.round(v)), rB: rB.map((v) => Math.round(v)), nFace: face.length, W, H };
      };
    })(),
    cam: (x, y, z, lx, ly, lz) => { camera.clearViewOffset(); camera.position.set(x, y, z); camera.lookAt(lx, ly, lz); camera.fov = 32; camera.updateProjectionMatrix(); }, /* review shots only */
    chatView: () => ({ t: +chatViewT.toFixed(3), shift: camera.view && camera.view.enabled ? camera.view.offsetX : 0, wide: !!(CHAT_WIDE && CHAT_WIDE.matches), open: chatOpen(), w: window.innerWidth, h: window.innerHeight }),
    interactables: () => [...interactables.values()].map((e) => ({ id: e.id, kind: e.kind, busy: e.busy, points: e.points.map((q) => ({ name: q.name, blocked: !!q.blocked })) })),
    register,
    use: (id, pointName) => useById(id, pointName),
    interaction: () => (ix ? { id: ix.id, phase: ix.phase, t: +ix.t.toFixed(2) } : null),
    usePoint: (id, name) => { const e = interactables.get(id); const q = e && e.points.find((p) => p.name === name); if (!e || !q) return null; const w = worldPoint(e, q); const st = e.kind === "seat" ? seatApproach(e, q) : { x: w.pos.x, z: w.pos.z, yaw: w.yaw }; return { world: { x: w.pos.x, y: w.pos.y, z: w.pos.z }, facingYaw: w.yaw, stand: st }; },
    walkSpeed: () => WALK_MPS * modelScale,
    modelScale: () => modelScale,
    clips: () => Object.keys(clips),
    where: () => ({ x: sage.position.x, z: sage.position.z, yaw }),
    keepOut: () => KEEP.map((k) => ({ ...k })),
    area: () => ({ ...AREA }),
    props: () => ({ ...sceneProps }),
    stop: () => { hidden = true; renderer.dispose(); yard.hidden = true; },
    /* Webverse playtest controls (client-side only) */
    pose: (name) => {
      if (name === "walk" || NO_PACING) return;
      if (name === "stride") { tWalkFixed = 0.22; }
      dest = null; setState(name); nextAt = name === "idle_pages" ? 3 : 7;
    },
    setYaw: (r) => { manualYaw = (r == null || isNaN(r)) ? null : r; },
    lockYaw: (r) => { reviewYaw = (r == null || isNaN(r)) ? null : r; }, /* review shots only */
    yaw: () => yaw,
    upgrade: (key, val) => applyUpgrade(sage, key, val),
    /* touch a part (also fired by clicking her in the 3D view): she reacts, the page says why */
    touch: (part) => reactTo(part),
    /* quiet room anchor: no drifting motes, no wandering */
    quiet: (on) => { quietRoom = !!on; motes.visible = false; if (quietRoom) { dest = null; if (state === "walk") setState("idle_pages"); nextAt = 1e9; } else nextAt = 3; },
    /* the walk anchor: a slow loop around the round table */
    walk: () => {}, /* no pacing */
    glyphKeys: () => Object.keys(GLYPH_MEANINGS),
    /* chat moves, also for playtesters: greet, listen, think, teach, nod, emphasis, rise, pulse */
    act: (name) => window.dispatchEvent(new CustomEvent("ckw:sage-act", { detail: { name } }))
  };
  window.dispatchEvent(new Event("ckw:sage3d-ready"));

  let tWalk = 0;
  const WALK_MPS = 1.17;
  const clipsReady = usingGLB && Object.keys(clips).length > 0;
  const modelScale = (sage.userData && sage.userData.modelScale) || 1;
  const mp = motes.geometry.attributes.position, seeds = motes.userData.seed;
  /* ================= Rig director: no walking, no wandering =================
     Three states, all in place at the chair's stand point beside the round table, with the grimoire floating (never held):
       seated    Sit_Idle at the table, absorbed in the floating book (Sit_Talk while a reply is spoken from the chair)
       standing  Stand_Wait: calm, attentive, facing the visitor (Talk_with_Hands_Open while replying)
       writing   a long reply: the open book floats in front of her and a mind-quill writes in it by itself (arms at rest, no hand-writing pose)
     Visitor activity (mouse, touch, key) -> stands up and attends; 25 s of quiet with the chat closed -> back to the book. */
  const RIG_NEED = ["Stand_Wait"]; /* the rest are optional: a missing clip drops that state, it never brings pacing back */
  const RIG = clipsReady && RIG_NEED.every((n) => clips[n]);
  const CAN_SIT = ["Sit_Idle", "Sit_Down", "Stand_Up"].every((n) => clips[n]), CAN_LEAN = !!clips.Table_Lean;
  const TRANS_SPEED = 1.45; /* Sit_Down / Stand_Up play faster so a reply never waits on a 4.7 s transition */
  const D = { mode: "boot", t: 0, clock: 0, tuckT: 0.5, talk: false, talkUntil: 0, wantStand: false, A: null, ch: null, tb: null, scootV: 0, scootDir: null, chairBase: null,
    busyClock: 0, lastActive: 0, leaving: false, writeP: null, bookMode: "float", auto: flags.nofree !== "1" && !reduce.matches, forceSit: false, forceWrite: false, bootT: 0, noteUntil: 0 };
  const IDLE_SIT_S = 12, WRITE_AFTER_S = 0.4, LEAN_HOLD = [1.25, 2.75], BOOK_SCALE = 0.8, NOTE_S = 3.2;
  const chatOpen = () => { const el = document.getElementById("sage-book"); return !!el && el.getAttribute("aria-expanded") === "true"; };
  const bookNode = RIG ? sage.getObjectByName("SageBook") : null;
  if (bookNode) { bookNode.removeFromParent(); sage.add(bookNode); bookNode.scale.setScalar(BOOK_SCALE); bookNode.frustumCulled = false; bookNode.name = "SageBook"; bookNode.position.set(0.46, 1.22, 0.28); }
  if (RIG && sage.userData) sage.userData.book = bookNode;
  /* ---- free will: her own routine at the table (weighted choices, natural timing). Every motion has a reason: reading, turning pages,
     tending the book (a quill note, closing and reopening it, settling it in the air), or standing to stretch and shift, then sitting back down. ---- */
  const FW = { act: "read", until: 0, next: 14 + Math.random() * 10, nextPage: 7 + Math.random() * 6, flip: -1, closeUntil: 0, adj: 0, standUntil: 0, self: false, stretch: 0, log: [] };
  const FW_CHOICES = [["note", 0.5], ["closeopen", 0.24], ["adjust", 0.26]]; /* 2026-12-13: no self-started "stretch": she stays in her chair until asked (FW.force = "stretch" still works for review) */
  function fwPick() { if (FW.force) { const f = FW.force; FW.force = null; return f; } let r = Math.random(), acc = 0; for (const [n, w] of FW_CHOICES) { acc += w; if (r < acc) return n; } return "note"; }
  function fwLog(a) { FW.act = a; FW.log.push([+D.clock.toFixed(1), a]); if (FW.log.length > 30) FW.log.shift(); }
  const BOOK_POSE = { /* in her own frame (x her left, y up, z forward) */
    float: { p: [0.62, 1.26, 0.22], r: [Math.PI / 2 - 0.12, -0.5, 0.0] }, /* the book's cover normal is its local +Y (glTF), long edge along +Z */
    read:  { p: [0.06, 1.06, 0.20], r: [-0.5, 0.15, 0.0] }, /* seated: chest height, ~0.37 m in front of the chest (a forearm), tilted toward her like a stand; her head stays up and her face stays clear */
    write: { p: [0.05, 1.10, 0.50], r: [-0.5, 0.15, 0.0] },  /* standing, mind-quill writing: the open book floats at chest height in front of her */
    seatwrite: { p: [0.06, 1.06, 0.20], r: [-0.5, 0.15, 0.0] }, /* seated, mind-quill writing: same floating open book as reading */
    standread: { p: [0.05, 1.10, 0.50], r: [-0.5, 0.15, 0.0] } /* standing with nothing asked of her: she opens the book and reads */
  };
  /* while she gets up or down (Sit_Down / Stand_Up bow her head forward to ~0.96 m) the book waits out beside her on the side away from the camera,
     clear of the bow, then eases to its pose: weight 0..1 blends the pose's position toward ASIDE (rotation stays the pose's own) */
  const ASIDE = [0.48, 1.12, 0.10];
  const asideW = () => { const m = D.mode, ss = THREE.MathUtils.smoothstep, dur = D.dur || 3;
    if (m === "sit_turn") return ss(D.t, 0, 0.5);
    if (m === "sitting") return 1 - ss(D.t, 0.72 * dur, dur);
    if (m === "rising") return 1 - ss(D.t, 0.7 * dur, dur);
    return 0; };
  let bookSide = 1; /* +1 her left, -1 her right */
  /* ---- open book: while she reads (or writes) the grimoire opens so plain pages show; closed while it floats beside her standing ----
     Ornate procedural build in the book's own frame (spine along local Z at x = 0, page faces +Y), all small canvas textures, no text, no glyphs:
     ivory leather covers (to match the closed grimoire) with gold edge rims, raised gold corner guards, a tooled gold frame and a stemless five-leaf
     medallion (as on the closed grimoire) on the outer cover, a rounded spine with gold bands, page blocks whose tops arch up out of the gutter and ease down to the fore-edge
     (stacked page-edge lines on the sides), and a ribbon bookmark lying in the gutter. ~1.6k tris, built once. */
  /* SageBook is a single mesh: while open, swap its geometry for an empty one so only the open pages show */
  const closedGeo = bookNode && bookNode.geometry ? bookNode.geometry : null;
  const emptyGeo = new THREE.BufferGeometry(); emptyGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(9), 3));
  let openBook = null, openT = 0;
  const OPEN_SCALE = 0.8, OPEN_FLIP = 0; /* OPEN_FLIP: spin about the spine if the pages face away (set from review shots) */
  const OB = { BW: 0.277, BL: 0.386, HINGE: 0.021, PX0: 0.002, PX1: 0.269, PZ: 0.185, PB: -0.043, CY: -0.052, CT: 0.012 };
  /* page top height (page-half frame) at x: curls up out of the gutter, crests, eases down to the fore-edge */
  const pageTop = (x) => { const u = Math.min(1, Math.max(0, (x - OB.PX0) / (OB.PX1 - OB.PX0))); return 0.003 + 0.0195 * (1 - Math.exp(-u * 13)) - 0.0055 * Math.pow(u, 1.5); };
  /* stemless five-leaf crest (heart leaves, points to the centre, notches out), as Shapes; r = leaf length */
  function crestShapes(r) {
    const out = [];
    for (let i = 0; i < 5; i++) {
      const a = Math.PI / 2 + i * (Math.PI * 2 / 5), ca = Math.cos(a - Math.PI / 2), sa = Math.sin(a - Math.PI / 2);
      const P = (x, y) => [x * ca - y * sa, x * sa + y * ca], s = new THREE.Shape(), off = 0.12 * r;
      const m = (f, ...p) => { const q = []; for (let k = 0; k < p.length; k += 2) q.push(...P(p[k] * r, p[k + 1] * r + off)); s[f](...q); };
      m("moveTo", 0, 0); m("bezierCurveTo", -0.5, 0.18, -0.66, 0.9, -0.28, 1.0); m("quadraticCurveTo", -0.07, 1.04, 0, 0.84);
      m("quadraticCurveTo", 0.07, 1.04, 0.28, 1.0); m("bezierCurveTo", 0.66, 0.9, 0.5, 0.18, 0, 0);
      out.push(s);
    }
    return out;
  }
  /* the medallion, matching the one on the closed grimoire: a raised gold disc with a rim, the clover inset dark in its face */
  function crestMesh(r, depth, gold, inset) {
    const g = new THREE.Group();
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.45, r * 1.5, depth, 24), gold); disc.rotation.x = Math.PI / 2; disc.position.z = depth / 2; g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 1.47, r * 0.08, 3, 24), gold); ring.position.z = depth; g.add(ring);
    const leaves = new THREE.Mesh(new THREE.ShapeGeometry(crestShapes(r), 3), inset); leaves.position.z = depth + 0.0003; g.add(leaves);
    return g; /* lies in its XY plane, relief toward +Z */
  }
  function buildOpenBook() {
    const { BW, BL, HINGE, PX0, PX1, PZ, PB, CY, CT } = OB, g = new THREE.Group(); g.name = "OpenBook";
    const mk = (w, h, draw, rep) => { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; if (rep) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); } return t; };
    let sd = 7; const rnd = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    /* parchment: warm base, soft mottling, fibre flecks, gutter shade (u = 0 is the gutter), a faint deckle shade at the fore-edge. Blank: no text, no rules. */
    const pageTex = mk(256, 360, (x, w, h) => {
      x.fillStyle = "#f1e6c9"; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 70; i++) { const cx = rnd() * w, cy = rnd() * h, r = 12 + rnd() * 40, gr = x.createRadialGradient(cx, cy, 0, cx, cy, r); gr.addColorStop(0, `rgba(${170 + rnd() * 40 | 0},${135 + rnd() * 30 | 0},${80 + rnd() * 30 | 0},${0.035 + rnd() * 0.04})`); gr.addColorStop(1, "rgba(170,135,80,0)"); x.fillStyle = gr; x.fillRect(cx - r, cy - r, r * 2, r * 2); }
      for (let i = 0; i < 2200; i++) { x.fillStyle = `rgba(${140 + rnd() * 50 | 0},${110 + rnd() * 40 | 0},${70 + rnd() * 40 | 0},${0.02 + rnd() * 0.045})`; x.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1); }
      const gr = x.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, "rgba(95,65,30,0.42)"); gr.addColorStop(0.07, "rgba(110,80,40,0.16)"); gr.addColorStop(0.2, "rgba(110,80,40,0)"); gr.addColorStop(0.93, "rgba(110,80,40,0)"); gr.addColorStop(1, "rgba(120,85,40,0.16)");
      x.fillStyle = gr; x.fillRect(0, 0, w, h);
      const gv = x.createLinearGradient(0, 0, 0, h); gv.addColorStop(0, "rgba(120,85,40,0.10)"); gv.addColorStop(0.05, "rgba(120,85,40,0)"); gv.addColorStop(0.95, "rgba(120,85,40,0)"); gv.addColorStop(1, "rgba(120,85,40,0.10)");
      x.fillStyle = gv; x.fillRect(0, 0, w, h);
    });
    /* stacked page edges: many fine sheet lines along u (v = 0 bottom of the block, 1 the top sheet), slightly uneven */
    const edgeTex = mk(32, 128, (x, w, h) => { x.fillStyle = "#e9dcb8"; x.fillRect(0, 0, w, h); for (let i = 0; i < h; i += 2) { x.fillStyle = `rgba(${115 + rnd() * 30 | 0},${88 + rnd() * 20 | 0},${50 + rnd() * 20 | 0},${0.14 + rnd() * 0.22})`; x.fillRect(0, i, w, 1); } const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "rgba(255,240,200,0.18)"); gr.addColorStop(1, "rgba(90,60,25,0.18)"); x.fillStyle = gr; x.fillRect(0, 0, w, h); });
    /* leather grain as a small tiling bump map */
    const grainTex = mk(128, 128, (x, w, h) => { x.fillStyle = "#808080"; x.fillRect(0, 0, w, h); for (let i = 0; i < 1400; i++) { const v = 90 + rnd() * 80 | 0; x.fillStyle = `rgb(${v},${v},${v})`; x.beginPath(); x.arc(rnd() * w, rnd() * h, 0.6 + rnd() * 1.6, 0, 6.283); x.fill(); } }, [3, 4]);
    grainTex.colorSpace = THREE.NoColorSpace;
    const page = new THREE.MeshStandardMaterial({ map: pageTex, roughness: 0.93, metalness: 0 });
    const edge = new THREE.MeshStandardMaterial({ map: edgeTex, roughness: 0.9, metalness: 0 });
    const leather = new THREE.MeshStandardMaterial({ color: 0xf1e7d2, emissive: REAL ? 0x2a251b : 0x6e614a, roughness: 0.6, metalness: 0, bumpMap: grainTex, bumpScale: 0.6 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xe0b85e, emissive: 0x6a4a16, emissiveIntensity: REAL ? 0.3 : 0.75, roughness: 0.32, metalness: 0.7 });
    const inset = new THREE.MeshStandardMaterial({ color: 0x4a2a14, emissive: 0x1a0d05, roughness: 0.7, metalness: 0 });
    const ribbonM = new THREE.MeshStandardMaterial({ color: 0x2b3f8f, emissive: 0x0a1030, roughness: 0.38, metalness: 0.1, side: THREE.DoubleSide });
    /* page block: arched top, flat bottom on the cover, fore-edge + head/tail faces carry the stacked-edge lines */
    function pageBlock() {
      const N = 18, xs = []; for (let i = 0; i <= N; i++) xs.push(PX0 + (PX1 - PX0) * i / N);
      const pos = [], uv = [], idx = [], grp = []; let base = 0;
      const quad = (a, b, c, d, ua, ub, uc, ud) => { pos.push(...a, ...b, ...c, ...d); uv.push(...ua, ...ub, ...uc, ...ud); idx.push(base, base + 1, base + 2, base, base + 2, base + 3); base += 4; };
      const start = () => idx.length;
      let s0 = start(); /* top (page material) */
      for (let i = 0; i < N; i++) { const x0 = xs[i], x1 = xs[i + 1], u0 = i / N, u1 = (i + 1) / N; quad([x0, pageTop(x0), PZ], [x1, pageTop(x1), PZ], [x1, pageTop(x1), -PZ], [x0, pageTop(x0), -PZ], [u0, 0], [u1, 0], [u1, 1], [u0, 1]); }
      grp.push([s0, idx.length - s0, 0]); s0 = start(); /* sides (edge material) */
      for (const zs of [1, -1]) for (let i = 0; i < N; i++) { const x0 = xs[i], x1 = xs[i + 1], u0 = i / N, u1 = (i + 1) / N; const a = [x0, PB, zs * PZ], b = [x1, PB, zs * PZ], c = [x1, pageTop(x1), zs * PZ], d = [x0, pageTop(x0), zs * PZ];
        if (zs > 0) quad(a, b, c, d, [u0, 0], [u1, 0], [u1, 1], [u0, 1]); else quad(b, a, d, c, [u1, 0], [u0, 0], [u0, 1], [u1, 1]); }
      quad([PX1, PB, PZ], [PX1, PB, -PZ], [PX1, pageTop(PX1), -PZ], [PX1, pageTop(PX1), PZ], [0, 0], [1, 0], [1, 1], [0, 1]); /* fore-edge */
      quad([PX0, PB, -PZ], [PX0, PB, PZ], [PX0, pageTop(PX0), PZ], [PX0, pageTop(PX0), -PZ], [0, 0], [1, 0], [1, 1], [0, 1]); /* gutter side (seen past the dip) */
      grp.push([s0, idx.length - s0, 1]);
      const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx);
      for (const [s, c, m] of grp) geo.addGroup(s, c, m); geo.computeVertexNormals();
      return new THREE.Mesh(geo, [page, edge]);
    }
    /* raised corner guard: a gold triangle with a scalloped inner edge, wrapping the cover corner (corner at the origin, legs along -x and +z) */
    const guardGeo = (() => { const a = 0.046, s = new THREE.Shape(); s.moveTo(0.002, 0.002); s.lineTo(-a, 0.002); s.quadraticCurveTo(-a * 0.42, a * 0.12, -a * 0.36, a * 0.36); s.quadraticCurveTo(-a * 0.12, a * 0.42, 0.002, a); s.lineTo(0.002, 0.002);
      const geo = new THREE.ExtrudeGeometry(s, { depth: CT + 0.004, bevelEnabled: true, bevelThickness: 0.0012, bevelSize: 0.0012, bevelSegments: 1, curveSegments: 4 }); geo.rotateX(Math.PI / 2); geo.translate(0, (CT + 0.004) / 2, 0); return geo; })();
    function half(sg) {
      /* hinge group pivots at the page-top line over the gutter, so the right half and the page-turn sheet share one pivot; inner keeps the page-half frame */
      const hinge = new THREE.Group(); hinge.position.set(0, HINGE, 0); hinge.rotation.z = sg * 0.13; /* outer edge up, gutter low */
      const inner = new THREE.Group(); inner.position.set(0, -HINGE, 0); if (sg < 0) inner.scale.x = -1; hinge.add(inner);
      const CW = BW + 0.008, CL = BL + 0.016, cx = CW / 2;
      const cover = new THREE.Mesh(new THREE.BoxGeometry(CW, CT, CL), leather); cover.position.set(cx, CY, 0); inner.add(cover);
      inner.add(pageBlock());
      /* edge gilding: thin gold rims on the head, tail and fore-edge of the cover */
      for (const z of [-1, 1]) { const r = new THREE.Mesh(new THREE.BoxGeometry(CW - 0.03, CT + 0.002, 0.004), gold); r.position.set(cx, CY, z * (CL / 2 + 0.001)); inner.add(r); }
      const rf = new THREE.Mesh(new THREE.BoxGeometry(0.004, CT + 0.002, CL - 0.03), gold); rf.position.set(CW + 0.001, CY, 0); inner.add(rf);
      for (const z of [-1, 1]) { const gd = new THREE.Mesh(guardGeo, gold); gd.position.set(CW + 0.001, CY, z * (CL / 2 + 0.001)); gd.scale.z = -z; inner.add(gd); } /* legs run into the cover from each outer corner */
      /* outer face: a tooled gold frame (inset) and, centred, the stemless five-leaf crest in gold relief */
      const oy = CY - CT / 2 - 0.0006, fi = 0.022;
      for (const z of [-1, 1]) { const f = new THREE.Mesh(new THREE.BoxGeometry(CW - fi * 2, 0.0012, 0.003), gold); f.position.set(cx, oy, z * (CL / 2 - fi)); inner.add(f); }
      for (const x of [fi, CW - fi]) { const f = new THREE.Mesh(new THREE.BoxGeometry(0.003, 0.0012, CL - fi * 2), gold); f.position.set(x, oy, 0); inner.add(f); }
      const cr = crestMesh(0.03, 0.002, gold, inset); cr.rotation.x = Math.PI / 2; cr.position.set(cx, oy + 0.0002, 0); inner.add(cr); /* relief toward -Y, away from the pages */
      return { hinge, inner };
    }
    const R = half(1), L = half(-1);
    g.add(R.hinge); g.add(L.hinge);
    /* rounded spine under the gutter with raised gold bands */
    const SR = 0.026, SL = BL + 0.016;
    const spGeo = new THREE.CylinderGeometry(SR, SR, SL, 12, 1, true, -Math.PI / 2, Math.PI); spGeo.rotateX(Math.PI / 2);
    const spine = new THREE.Mesh(spGeo, leather); spine.position.set(0, CY + 0.006, 0); g.add(spine);
    for (const z of [-0.15, -0.06, 0.06, 0.15]) { const bg = new THREE.CylinderGeometry(SR + 0.0025, SR + 0.0025, 0.007, 12, 1, true, -Math.PI / 2, Math.PI); bg.rotateX(Math.PI / 2); const b = new THREE.Mesh(bg, gold); b.position.set(0, CY + 0.006, z); g.add(b); }
    /* ribbon bookmark: lies down the gutter of the right page and hangs out past the tail */
    const rib = (() => { const pts = [], W = 0.0065; for (let i = 0; i <= 8; i++) { const z = -0.16 + (PZ + 0.002 + 0.16) * i / 8; const x = 0.016 + i * 0.0012; pts.push([x, pageTop(x) + 0.0012, z]); }
      const hang = [[0.027, 0.008, PZ + 0.01], [0.029, -0.015, PZ + 0.02], [0.031, -0.04, PZ + 0.026], [0.034, -0.07, PZ + 0.027], [0.038, -0.1, PZ + 0.024], [0.043, -0.125, PZ + 0.018]]; pts.push(...hang); /* clears the tail rim, then drapes */
      const pos = [], idx = []; for (let i = 0; i < pts.length; i++) { const [x, y, z] = pts[i]; pos.push(x - W, y, z, x + W, y, z); if (i) { const a = (i - 1) * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); } }
      const n = pts.length - 1, [ex, ey, ez] = pts[n]; pos.push(ex, ey - 0.008, ez); idx.push(n * 2, n * 2 + 1, n * 2 + 2); /* swallow-tail notch: the tip point sits up between the two corners */
      pos[(n * 2 + 2) * 3 + 1] = ey + 0.007; const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx); geo.computeVertexNormals(); return new THREE.Mesh(geo, ribbonM); })();
    R.inner.add(rib);
    g.traverse((o) => { if (o.isMesh) { o.frustumCulled = false; o.castShadow = false; } });
    g.rotation.z = OPEN_FLIP; const wrap = new THREE.Group(); wrap.name = "OpenBookWrap"; wrap.add(g); wrap.scale.setScalar(OPEN_SCALE);
    rib.userData.base = Float32Array.from(rib.geometry.attributes.position.array); rib.userData.hang0 = 9; /* points 0-8 lie in the gutter, 9-14 hang, then the notch tip */
    wrap.userData = { g, right: R.inner, pageMat: page, gold, rib };
    return wrap;
  }
  if (bookNode) { openBook = buildOpenBook(); openBook.visible = false; bookNode.add(openBook); }
  const openBox = new THREE.Box3(); /* the open book's extent in its own frame (fan scale applied later through openBook.matrix); used by the face guard */
  if (openBook) { openBook.updateMatrixWorld(true); const inv = openBook.matrixWorld.clone().invert(), b = new THREE.Box3(), m = new THREE.Matrix4();
    openBook.traverse((o) => { if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); openBox.union(b.copy(o.geometry.boundingBox).applyMatrix4(m.multiplyMatrices(inv, o.matrixWorld))); } }); }

  /* ================= Summoned tools: the archetype pattern =================
     A tool an archetype uses appears when needed, works by her will (no hands, her arms stay free for natural body movement), then vanishes,
     so it is never an item to maintain. createSummonedTool is the reusable part (spawn burst, glow, pop-in/fade-out, sparkle, visibility);
     each tool only supplies build() (its meshes) and animate() (what it does while summoned). The mind-quill below is the first one.
       const tool = createSummonedTool({ parent, build: (T) => ({ meshes: Group, materials: [...], tip: Object3D }), animate: (tool, dt, clock) => {} });
       tool.update(dt, wantIt)  // call every frame; wantIt true -> summoned, false -> dismissed (fades, then hides itself)
     tool.alpha 0..1, tool.on, tool.root (position it in animate), tool.tip (gaze / effect anchor). */
  function createSummonedTool(o) {
    const T = THREE, tool = { alpha: 0, on: false, clock: 0, burst: 0, root: new T.Group(), tip: null, mats: [], glow: null, sparks: null, sv: null, busyTrail: false };
    tool.root.visible = false; tool.root.frustumCulled = false;
    const dot = (() => { const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, "rgba(255,240,190,1)"); g.addColorStop(0.35, "rgba(255,200,90,0.55)"); g.addColorStop(1, "rgba(255,170,40,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; return t; })();
    const built = o.build(T, dot); tool.root.add(built.meshes); tool.mats = built.materials || []; tool.tip = built.tip || tool.root;
    tool.glow = new T.Sprite(new T.SpriteMaterial({ map: dot, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); tool.glow.scale.setScalar(o.glowSize || 0.07); tool.root.add(tool.glow);
    const N = o.sparkCount || 22, pos = new Float32Array(N * 3); tool.sv = new Float32Array(N * 3);
    const pg = new T.BufferGeometry(); pg.setAttribute("position", new T.BufferAttribute(pos, 3));
    tool.sparks = new T.Points(pg, new T.PointsMaterial({ map: dot, size: 0.03, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false, opacity: 0 })); tool.root.add(tool.sparks);
    o.parent.add(tool.root); tool.root.traverse((n) => { n.frustumCulled = false; });
    tool.sparkle = () => {
      const p = tool.sparks.geometry.attributes.position.array;
      for (let i = 0; i < p.length / 3; i++) { p[i * 3] = (Math.random() - 0.5) * 0.04; p[i * 3 + 1] = 0.06 + Math.random() * 0.12; p[i * 3 + 2] = (Math.random() - 0.5) * 0.04; const a = Math.random() * 6.283, v = 0.03 + Math.random() * 0.06; tool.sv[i * 3] = Math.cos(a) * v; tool.sv[i * 3 + 1] = 0.02 + Math.random() * 0.06; tool.sv[i * 3 + 2] = Math.sin(a) * v; }
      tool.sparks.geometry.attributes.position.needsUpdate = true; tool.burst = 1;
    };
    tool.update = (dt, want) => {
      if (want && !tool.on) { tool.on = true; tool.clock = 0; tool.sparkle(); if (o.onSummon) o.onSummon(tool); }
      if (!want && tool.on) { tool.on = false; tool.sparkle(); if (o.onDismiss) o.onDismiss(tool); }
      const goal = tool.on ? 1 : 0; tool.alpha += (goal - tool.alpha) * Math.min(1, dt * (tool.on ? 5 : 3.5)); if (Math.abs(goal - tool.alpha) < (tool.on ? 0.01 : 0.04)) tool.alpha = goal;
      const lingering = o.lingering ? o.lingering(tool) : false;
      tool.root.visible = (tool.alpha > 0.01 || tool.burst > 0 || lingering) && (o.visibleWhen ? o.visibleWhen() : true);
      if (!tool.root.visible) return;
      tool.clock += dt;
      const e = T.MathUtils.smoothstep(tool.alpha, 0, 1);
      tool.root.scale.setScalar(0.4 + 0.6 * e); for (const m of tool.mats) m.opacity = e;
      tool.glow.material.opacity = (0.55 + 0.25 * Math.sin(tool.clock * 7)) * e; tool.glow.position.set(0, 0.004, 0);
      if (o.animate) o.animate(tool, dt, tool.clock);
      if (tool.burst > 0) {
        tool.burst = Math.max(0, tool.burst - dt * 1.6); const pa = tool.sparks.geometry.attributes.position.array;
        for (let i = 0; i < pa.length / 3; i++) { pa[i * 3] += tool.sv[i * 3] * dt; pa[i * 3 + 1] += tool.sv[i * 3 + 1] * dt; pa[i * 3 + 2] += tool.sv[i * 3 + 2] * dt; }
        tool.sparks.geometry.attributes.position.needsUpdate = true; tool.sparks.material.opacity = tool.burst;
      } else tool.sparks.material.opacity = 0;
    };
    return tool;
  }
  /* ---- the mind-quill (first summoned tool): while she writes (seated or standing) a golden quill pops into being above the open pages,
     writes by itself (glowing ink trails that fade, no letters), then fades out. Her hands do nothing. ---- */
  const PG = { cx: 0.2765 / 2 - 0.002, hw: 0.092, hl: 0.15 }; /* writable area on the page, in the page-half frame */
  const ROW_S = 1.35, ROWS = 9, LIFT_S = 0.22, TRAIL_S = 2.4;
  let quill = null, quillTrail = [], quillInk = null;
  function buildQuillTool() {
    const half = openBook && openBook.userData.right; if (!half) return;
    const ic = document.createElement("canvas"); ic.width = 256; ic.height = 360; const ctx = ic.getContext("2d"), tex = new THREE.CanvasTexture(ic); tex.colorSpace = THREE.SRGBColorSpace;
    quillInk = { ctx, tex };
    /* the ink overlay follows the arched page top (a few mm over it), so trails sit on the paper */
    const ig = new THREE.PlaneGeometry(PG.hw * 2 + 0.03, PG.hl * 2 + 0.03, 12, 1); ig.rotateX(-Math.PI / 2); ig.translate(PG.cx, 0, 0);
    { const ip = ig.attributes.position; for (let i = 0; i < ip.count; i++) ip.setY(i, pageTop(ip.getX(i)) + 0.0009); ip.needsUpdate = true; }
    const ink = new THREE.Mesh(ig, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
    ink.renderOrder = 4; ink.frustumCulled = false; half.add(ink);
    quill = createSummonedTool({
      parent: half, glowSize: 0.1,
      build: (T) => {
        const gold = new T.MeshStandardMaterial({ color: 0xf0c14b, emissive: 0xb07a14, emissiveIntensity: 0.85, roughness: 0.35, metalness: 0.75, transparent: true, side: T.DoubleSide });
        const vaneM = new T.MeshStandardMaterial({ color: 0xffe08a, emissive: 0xd9a030, emissiveIntensity: 0.7, roughness: 0.5, metalness: 0.3, transparent: true, side: T.DoubleSide, depthWrite: false });
        const g = new T.Group(), tilt = new T.Group(); tilt.rotation.set(0.3, 0, 0.5); tilt.scale.setScalar(1.25); g.add(tilt); /* nib at the origin, feather rises up and back */
        const shaft = new T.Mesh(new T.CylinderGeometry(0.0022, 0.0046, 0.2, 8), gold); shaft.position.y = 0.1; tilt.add(shaft);
        const nib = new T.Mesh(new T.ConeGeometry(0.0034, 0.02, 8), gold); nib.rotation.x = Math.PI; tilt.add(nib);
        const sh = new T.Shape(); sh.moveTo(0, 0.05); sh.bezierCurveTo(0.03, 0.08, 0.036, 0.16, 0.004, 0.27); sh.bezierCurveTo(-0.004, 0.2, -0.004, 0.12, 0, 0.05);
        const v1 = new T.Mesh(new T.ShapeGeometry(sh, 12), vaneM); v1.position.set(0.0035, 0.02, 0); tilt.add(v1);
        const v2 = new T.Mesh(new T.ShapeGeometry(sh, 12), vaneM); v2.scale.set(-0.55, 0.85, 1); v2.position.set(-0.0035, 0.04, 0); tilt.add(v2);
        const tip = new T.Object3D(); g.add(tip);
        return { meshes: g, materials: [gold, vaneM], tip };
      },
      onSummon: () => { quillTrail.length = 0; },
      lingering: () => quillTrail.length > 0,
      visibleWhen: () => openBook.visible,
      animate: (tool, dt, clock) => {
        /* row after row of a handwriting-like path, with a quick lift between rows */
        const tr = clock % (ROW_S * ROWS), row = Math.floor(tr / ROW_S), u = (tr % ROW_S) / ROW_S, lf = LIFT_S / ROW_S, writing = u < 1 - lf;
        const w = writing ? u / (1 - lf) : 1 - (u - (1 - lf)) / lf;
        const rz = -PG.hl + 0.03 + row * ((PG.hl * 2 - 0.06) / (ROWS - 1));
        const px = PG.cx - PG.hw + w * PG.hw * 2, pz = rz + Math.sin(w * 38 + row) * 0.006 + Math.sin(w * 13 + row * 2) * 0.004;
        tool.root.position.set(px, pageTop(px) + 0.001 + (writing ? 0.012 + Math.sin(clock * 9) * 0.0015 : 0.045), pz); /* barely over the paper while writing, a hop between rows */
        if (tool.on && writing && tool.alpha > 0.5) quillTrail.push({ x: px, z: pz, t: clock });
      }
    });
  }
  function updateQuill(dt) {
    if (!openBook) return; if (!quill) buildQuillTool(); if (!quill) return;
    quill.update(dt, openT > 0.9 && (D.bookMode === "seatwrite" || D.bookMode === "write"));
    /* ink trails: a thin glowing gold line that fades over ~2 s, so no text ever accumulates */
    const clock = quill.clock; while (quillTrail.length && clock - quillTrail[0].t > TRAIL_S) quillTrail.shift();
    if (!quill.root.visible) return;
    const ctx = quillInk.ctx, W = 256, H = 360, X = (x) => ((x - (PG.cx - PG.hw - 0.015)) / (PG.hw * 2 + 0.03)) * W, Z = (z) => ((z + PG.hl + 0.015) / (PG.hl * 2 + 0.03)) * H;
    ctx.clearRect(0, 0, W, H); ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (let i = 1; i < quillTrail.length; i++) {
      const a = quillTrail[i - 1], b = quillTrail[i]; if (b.t - a.t > 0.06) continue;
      const k = Math.max(0, 1 - (clock - b.t) / TRAIL_S); ctx.strokeStyle = `rgba(255,205,100,${(0.65 * k * k).toFixed(3)})`; ctx.lineWidth = 1.2 + 1.8 * k;
      ctx.beginPath(); ctx.moveTo(X(a.x), Z(a.z)); ctx.lineTo(X(b.x), Z(b.z)); ctx.stroke();
    }
    quillInk.tex.needsUpdate = true;
  }
  const BOOK_GAZE_PITCH = -0.2;
  const BOOK_OPEN_MODES = { read: 1, seatwrite: 1, write: 1, standread: 1 };
  let pageFlip = null;
  function buildPageFlip() {
    const g = openBook && openBook.userData.g; if (!g) return;
    const mat = openBook.userData.pageMat.clone(); mat.side = THREE.DoubleSide;
    const SW = OB.PX1 - 0.002, geo = new THREE.PlaneGeometry(SW, OB.PZ * 2 - 0.004, 12, 1); geo.rotateX(-Math.PI / 2); geo.translate(SW / 2, 0, 0);
    const pos = geo.attributes.position; pageFlip = { pivot: new THREE.Group(), mesh: new THREE.Mesh(geo, mat), base: Float32Array.from(pos.array), by: new Float32Array(pos.count) };
    for (let i = 0; i < pos.count; i++) pageFlip.by[i] = pageTop(pos.getX(i)) + 0.0006 - OB.HINGE; /* the sheet starts on the arched right page */
    pageFlip.pivot.position.set(0, OB.HINGE, 0); pageFlip.pivot.add(pageFlip.mesh); pageFlip.mesh.frustumCulled = false; pageFlip.pivot.visible = false; g.add(pageFlip.pivot);
  }
  function updatePageFlip(dt) {
    if (!pageFlip) { buildPageFlip(); if (!pageFlip) return; }
    if (FW.flip < 0 || openT < 0.95) { pageFlip.pivot.visible = false; return; }
    FW.flip += dt / 1.1; const u = Math.min(1, FW.flip), e = u * u * (3 - 2 * u);
    pageFlip.pivot.visible = true; pageFlip.pivot.rotation.z = 0.13 + e * (Math.PI - 0.26);
    /* the sheet bows as it turns: its free edge lags behind */
    const pos = pageFlip.mesh.geometry.attributes.position, b = pageFlip.base, bend = Math.sin(u * Math.PI) * 0.35;
    const cy = 1 - 2 * e; /* the arch flattens as the sheet lifts and lands mirrored on the left page */
    for (let i = 0; i < pos.count; i++) { const x = b[i * 3], k = x / OB.PX1; pos.array[i * 3] = x * Math.cos(bend * k * k); pos.array[i * 3 + 1] = -x * Math.sin(bend * k * k) + pageFlip.by[i] * cy; }
    pos.needsUpdate = true;
    if (u >= 1) FW.flip = -1;
  }
  /* ribbon sway: the hanging tail is a damped pendulum driven by the book's own acceleration (in the book's frame), plus a faint idle drift */
  const RIB = { s: [0, 0], v: [0, 0], prev: new THREE.Vector3(), pv: new THREE.Vector3(), has: false };
  const _rv = new THREE.Vector3(), _ra = new THREE.Vector3(), _rq = new THREE.Quaternion();
  function updateRibbon(dt) {
    const rib = openBook && openBook.userData.rib; if (!rib || dt <= 0) return;
    _rv.copy(bookNode.position); if (!RIB.has) { RIB.prev.copy(_rv); RIB.has = true; }
    _ra.subVectors(_rv, RIB.prev).divideScalar(dt); RIB.prev.copy(_rv); /* velocity, then acceleration */
    const ax = _ra.x, ay = _ra.y, az = _ra.z; _ra.x = (ax - RIB.pv.x) / dt; _ra.y = (ay - RIB.pv.y) / dt; _ra.z = (az - RIB.pv.z) / dt; RIB.pv.set(ax, ay, az);
    if (_ra.length() > 15) _ra.setLength(15);
    _ra.applyQuaternion(_rq.copy(bookNode.quaternion).invert());
    if (!openBook.visible || reduce.matches) return;
    const W2 = 56, Z2 = 2 * 0.35 * 7.5, G = 0.25; /* ~1.2 Hz, damping 0.35 */
    const nSub = Math.min(15, Math.ceil(dt / 0.016)), h = dt / nSub; /* substeps keep the spring stable on slow frames */
    for (let i = 0; i < 2; i++) { const a = i ? _ra.z : _ra.x; for (let n = 0; n < nSub; n++) { RIB.v[i] += (-W2 * RIB.s[i] - Z2 * RIB.v[i] - a * G) * h; RIB.s[i] += RIB.v[i] * h; }
      if (Math.abs(RIB.s[i]) > 0.02) { RIB.s[i] = Math.sign(RIB.s[i]) * 0.02; RIB.v[i] = 0; } }
    const sx = RIB.s[0] + Math.sin(tAll * 1.6) * 0.003, sz = RIB.s[1] + Math.sin(tAll * 1.1 + 1) * 0.002;
    const pa = rib.geometry.attributes.position, b = rib.userData.base, h0 = rib.userData.hang0, np = (pa.count - 1) / 2;
    for (let v = h0 * 2; v < pa.count; v++) { const j = v < np * 2 ? Math.floor(v / 2) : np - 1, k = (j - h0 + 1) / (np - h0); pa.array[v * 3] = b[v * 3] + sx * k * k; pa.array[v * 3 + 2] = b[v * 3 + 2] + sz * k * k; }
    pa.needsUpdate = true;
  }
  function updateOpenBook(dt) {
    if (!openBook) return;
    updateRibbon(dt);
    const want = BOOK_OPEN_MODES[D.bookMode] && D.clock >= FW.closeUntil ? 1 : 0; /* tending: she closes it a moment, then opens it again */
    openT += (want - openT) * Math.min(1, dt * 5); if (Math.abs(want - openT) < 0.004) openT = want;
    const showOpen = openT > 0.12;
    openBook.visible = showOpen; if (closedGeo) bookNode.geometry = showOpen ? emptyGeo : closedGeo;
    const e = openT * openT * (3 - 2 * openT); openBook.scale.set(OPEN_SCALE * (0.35 + 0.65 * e), OPEN_SCALE, OPEN_SCALE); /* the pages fan out from the spine */
  }
  const _bq = new THREE.Quaternion(), _be = new THREE.Euler(), _bv = new THREE.Vector3();
  function updateBook(dt) {
    if (!bookNode) return;
    const bp = BOOK_POSE[D.bookMode] || BOOK_POSE.float, still = reduce.matches || D.bookMode === "write" || D.bookMode === "seatwrite";
    const bob = still ? 0 : Math.sin(tAll * 1.3), sway = still ? 0 : Math.sin(tAll * 0.7);
    const sx = D.bookMode === "float" ? 1 : bookSide;
    _bv.set(bp.p[0] * sx, bp.p[1] + bob * 0.02, bp.p[2]);
    const aw = asideW(); if (aw > 0) { _bv.x += (ASIDE[0] * bookSide - _bv.x) * aw; _bv.y += (ASIDE[1] + bob * 0.02 - _bv.y) * aw; _bv.z += (ASIDE[2] - _bv.z) * aw; }
    if (COLL) COLL.book(_bv);
    if (FW.adj > 0) { FW.adj = Math.max(0, FW.adj - dt / 2.2); const a = Math.sin((1 - FW.adj) * Math.PI); _bv.y += 0.035 * a; _bv.z += 0.03 * a; } /* tending: she lifts and settles it with a thought */
    _be.set(bp.r[0] + (still ? 0 : Math.sin(tAll * 0.9) * 0.04) + (FW.adj > 0 ? Math.sin((1 - FW.adj) * Math.PI * 2) * 0.12 : 0), bp.r[1] * sx + sway * 0.14, bp.r[2] + (still ? 0 : Math.sin(tAll * 1.1) * 0.03), "YXZ");
    _bq.setFromEuler(_be);
    const k = 1 - Math.exp(-dt * (D.bookMode === "write" || D.bookMode === "seatwrite" ? 4 : 3));
    bookNode.position.lerp(_bv, k); bookNode.quaternion.slerp(_bq, k);
    if (FACEG) { FACEG.guard(dt); if (COLL && COLL.st.on) { COLL.book(bookNode.position); FACEG.guard(0); } } /* never across her face: ease around her head, then keep clear of the furniture */
    updateOpenBook(dt); updatePageFlip(dt); updateQuill(dt);
  }
  const turnTo = (target, dt, rate) => {
    let d = target - yaw; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2;
    yaw += THREE.MathUtils.clamp(d, -rate * dt, rate * dt); sage.rotation.y = yaw; return Math.abs(d);
  };
  let reviewYaw = null; /* review shots only (__CKW_SAGE3D.lockYaw): she keeps this facing instead of turning to the moved camera */
  const camYaw = () => (reviewYaw != null ? reviewYaw : Math.atan2(camera.position.x - sage.position.x, camera.position.z - sage.position.z));
  const tblYaw = () => Math.atan2(D.tb.position.x - sage.position.x, D.tb.position.z - sage.position.z);
  const rigGo = (m) => { D.mode = m; D.t = 0; };
  function noteActive() {
    D.lastActive = D.clock;
    if (D.clock < (D.cmdSitUntil || 0)) return; /* asked to sit: typing to her does not pull her back up */
    if (RIG && D.auto && (D.mode === "seated" || D.mode === "sitting" || D.mode === "sit_turn")) D.wantStand = true;
  }
  /* ---- gaze: her head only ever aims at something real: the visitor (camera + pointer), the chat while they type, or the book ---- */
  const G = { glanceUntil: 0, glanceCool: 0, biasY: 0, biasP: 0, yaw: 0, pitch: 0, w: 0, lastPointer: -99, lastType: -99, ndc: { x: 0, y: 0 }, target: "book" };
  const gazeBones = (() => { let n = null, h = null; sage.traverse((o) => { if (!o.isBone) return; if (/^mixamorig:?neck$/i.test(o.name)) n = o; else if (/^mixamorig:?head$/i.test(o.name)) h = o; }); return n && h ? { n, h } : null; })();
  const _gqt = new THREE.Vector3();
  const _gq = new THREE.Quaternion(), _gq2 = new THREE.Quaternion(), _gp = new THREE.Quaternion(), _gv = new THREE.Vector3(), _gt = new THREE.Vector3(), _gu = new THREE.Vector3(0, 1, 0), _gr = new THREE.Vector3(), _gs = new THREE.Quaternion();
  let headFwdLocal = null; /* her face direction in the Head bone's own frame, read once from the bind pose */
  if (gazeBones && RIG) { sage.updateMatrixWorld(true); gazeBones.h.getWorldQuaternion(_gq); sage.getWorldQuaternion(_gs); headFwdLocal = new THREE.Vector3(0, 0, 1).applyQuaternion(_gs).applyQuaternion(_gq.invert()).normalize(); }
  /* ---- face-clearance guard: the floating book eases AROUND her head and never crosses her face, from whatever camera is looking (desktop or phone).
     Two exclusion volumes, both measured from her own skin (Head-weighted vertices) once, then carried by the Head bone:
       3D:     the book's box keeps >= FG.R3 from her head centre (no prop through the skull while she bends to sit or rise)
       screen: in the camera's view plane at face depth, the book's projected box stays outside her face box (grown by the book's own half-size + FG.M),
               only while the book is nearer the camera than her face (weight eases 0 -> 1 over FG.ZB metres of depth)
     Both use a soft wall: inside the band S the distance d is remapped to S*exp((d-S)/S) (C1-continuous, never reaches 0), so the book slows and
     slides around her head instead of snapping. The book's next ease starts from the guarded spot, so its path bends round the face. ---- */
  const FG = { R3: 0.14, S3: 0.06, SP: 0.045, M: 0.025, ZB: 0.3, BOW: -0.15 }; /* BOW: head sinking faster than this (m/s) = a bow */
  const FACEG = (() => {
    if (!RIG || !bookNode || !gazeBones || !headFwdLocal || flags.noface === "1") return null;
    const V3 = THREE.Vector3, hb = gazeBones.h, fcL = new V3(), hcL = new V3(), chL = new V3(), Ch = new V3(), sg = new V3(), Ax = new V3(), st = { on: true, ok: false, fu: 0, fv: 0, d3: 9, dp: 9, w: 0, push: 0, n: 0 };
    const M = new THREE.Matrix4(), Mi = new THREE.Matrix4(), cl = [], op = [], cw = [], F = new V3(), Hc = new V3(), Cp = new V3(), w = new V3(), u = new V3(), v = new V3(), up = new V3(0, 1, 0);
    const t1 = new V3(), t2 = new V3(), bw = new V3(), one = new V3(1, 1, 1), lo = new V3(), hi = new V3();
    for (let i = 0; i < 8; i++) { cl.push(new V3()); op.push(new V3()); cw.push(new V3()); }
    const corners = (box, out) => { for (let i = 0; i < 8; i++) out[i].set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z); };
    let closedBox = null, tried = false;
    function setup() {
      tried = true; sage.updateMatrixWorld(true);
      const inv = hb.matrixWorld.clone().invert(), pts = [], p = new V3();
      sage.traverse((o) => { if (!o.isSkinnedMesh) return; const bi = o.skeleton.bones.indexOf(hb); if (bi < 0) return;
        const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, pa = o.geometry.attributes.position;
        for (let i = 0; i < si.count; i += 2) for (let j = 0; j < 4; j++) if (si.getComponent(i, j) === bi && sw.getComponent(i, j) > 0.5) { p.fromBufferAttribute(pa, i); o.applyBoneTransform(i, p); pts.push(p.clone().applyMatrix4(o.matrixWorld)); break; } });
      if (pts.length < 30) return false;
      const hc = new V3(); for (const q of pts) hc.add(q); hc.multiplyScalar(1 / pts.length);
      const q0 = new THREE.Quaternion(); hb.getWorldQuaternion(q0); const fw = headFwdLocal.clone().applyQuaternion(q0).normalize();
      const face = pts.filter((q) => t1.copy(q).sub(hc).dot(fw) > 0.02); if (face.length < 10) return false;
      const fc = new V3(); for (const q of face) fc.add(q); fc.multiplyScalar(1 / face.length);
      const side = new V3().crossVectors(up, fw).normalize(), upF = new V3().crossVectors(fw, side).normalize();
      const pct = (arr) => { arr.sort((a, b) => a - b); return arr[Math.floor(arr.length * 0.9)]; }; /* 90th percentile: stray hair strands do not inflate the face box */
      st.fu = pct(face.map((q) => Math.abs(t1.copy(q).sub(fc).dot(side)))); st.fv = pct(face.map((q) => Math.abs(t1.copy(q).sub(fc).dot(upF))));
      const lowF = face.map((q) => t1.copy(q).sub(fc).dot(upF)).sort((a, b) => a - b)[Math.floor(face.length * 0.08)]; /* her chin: the low end of the face */
      fcL.copy(fc).applyMatrix4(inv); hcL.copy(hc).applyMatrix4(inv); chL.copy(fc).addScaledVector(upF, lowF).applyMatrix4(inv); st.chin = -lowF;
      if (closedGeo) { if (!closedGeo.boundingBox) closedGeo.computeBoundingBox(); closedBox = closedGeo.boundingBox.clone(); } else closedBox = new THREE.Box3(new V3(-0.14, -0.08, -0.2), new V3(0.14, 0.08, 0.2));
      st.ok = true; return true;
    }
    const soft = (d, S) => S * Math.exp((d - S) / S);
    /* move the book (sage-local position p) by a world-space delta */
    const moveWorld = (p, dW) => { bw.copy(p).applyMatrix4(sage.matrixWorld).add(dW); sage.worldToLocal(bw); p.copy(bw); };
    function bookCorners(p) { /* the 8 corners of the book's current box (closed -> open blended by the fan), in world space, with the book at p */
      M.compose(p, bookNode.quaternion, bookNode.scale).premultiply(sage.matrixWorld);
      const e = openT * openT * (3 - 2 * openT);
      corners(closedBox, cl);
      if (openBook && e > 0) { openBook.updateMatrix(); corners(openBox, op); for (let i = 0; i < 8; i++) op[i].applyMatrix4(openBook.matrix); }
      lo.set(1e9, 1e9, 1e9); hi.set(-1e9, -1e9, -1e9);
      for (let i = 0; i < 8; i++) { const c = cw[i].copy(cl[i]); if (openBook && e > 0) c.lerp(op[i], e); lo.min(c); hi.max(c); c.applyMatrix4(M); }
    }
    let hy = null, hv = 0;
    function guard(dt) {
      if (!st.on) return;
      if (!st.ok) { if (tried) return; if (!setup()) return; }
      const p = bookNode.position; hb.updateWorldMatrix(true, false);
      F.copy(fcL).applyMatrix4(hb.matrixWorld); Hc.copy(hcL).applyMatrix4(hb.matrixWorld); Ch.copy(chL).applyMatrix4(hb.matrixWorld);
      if (dt > 0) { if (hy != null) hv += ((Hc.y - hy) / dt - hv) * Math.min(1, dt * 8); hy = Hc.y; } /* eased head vertical speed */
      st.push = 0;
      /* 1) 3D: the book's box keeps R3 from a capsule running from her head centre down to her chin (closest points by alternating projection) */
      bookCorners(p); Mi.copy(M).invert();
      const seg = (q, out) => { sg.subVectors(Ch, Hc); const L2 = sg.lengthSq(), a = L2 > 1e-8 ? THREE.MathUtils.clamp(t2.subVectors(q, Hc).dot(sg) / L2, 0, 1) : 0; return out.copy(Hc).addScaledVector(sg, a); };
      t2.set(0, 0, 0).applyMatrix4(M); seg(t2, bw); /* start from the book centre */
      for (let it = 0; it < 3; it++) { t1.copy(bw).applyMatrix4(Mi).clamp(lo, hi).applyMatrix4(M); seg(t1, bw); }
      const axis = Ax.copy(bw); /* closest capsule-axis point; t1 = closest point on the box */
      let d = t1.distanceTo(axis); st.d3 = d;
      if (d < FG.R3 + FG.S3) {
        if (d > 1e-4) t2.subVectors(t1, axis).divideScalar(d); else t2.copy(p).applyMatrix4(sage.matrixWorld).sub(axis);
        if (t2.y < 0 && hv < FG.BOW) t2.y = 0; /* a bowing (sinking) head pushes the book aside, never down into her lap; a still head lets it pass under the chin */
        if (t2.lengthSq() < 1e-6) t2.copy(p).applyMatrix4(sage.matrixWorld).sub(Hc).setY(0);
        if (t2.lengthSq() < 1e-6) t2.set(Math.sin(yaw + Math.PI / 2) * bookSide, 0, Math.cos(yaw + Math.PI / 2) * bookSide);
        t2.normalize();
        const dd = soft(d - FG.R3, FG.S3) - (d - FG.R3); moveWorld(p, t2.multiplyScalar(dd)); st.push += dd; bookCorners(p);
      }
      /* 2) screen: the camera's view plane at her face depth */
      camera.updateMatrixWorld(); Cp.setFromMatrixPosition(camera.matrixWorld);
      w.subVectors(F, Cp); const dF = w.length(); if (dF < 0.05) return; w.divideScalar(dF);
      u.crossVectors(w, up); if (u.lengthSq() < 1e-6) return; u.normalize(); v.crossVectors(u, w);
      let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9, db = 0;
      for (let i = 0; i < 8; i++) { t1.subVectors(cw[i], Cp); const dep = Math.max(0.05, t1.dot(w)), k = dF / dep, pu = t1.dot(u) * k, pv = t1.dot(v) * k; db += dep;
        if (pu < u0) u0 = pu; if (pu > u1) u1 = pu; if (pv < v0) v0 = pv; if (pv > v1) v1 = pv; }
      db /= 8;
      const zw = THREE.MathUtils.smoothstep(dF + FG.ZB - db, 0, FG.ZB); st.w = zw; /* 1 when the book is at or in front of her face, 0 when it is ZB behind */
      const cu = (u0 + u1) / 2, cv = (v0 + v1) / 2, bu = (u1 - u0) / 2, bv = (v1 - v0) / 2;
      const ex = st.fu + FG.M + bu, ey = st.fv + FG.M + bv, r = Math.min(ex, ey) * 0.5; /* the face box grown by the book's half-size, corners rounded so the slide round them is smooth */
      const qx = Math.abs(cu) - (ex - r), qy = Math.abs(cv) - (ey - r);
      let nx, ny;
      if (qx > 0 && qy > 0) { const L = Math.hypot(qx, qy); d = L - r; nx = qx / L; ny = qy / L; }
      else { d = Math.max(qx, qy) - r; if (qx > qy) { nx = 1; ny = 0; } else { nx = 0; ny = 1; } }
      nx *= cu < 0 ? -1 : 1; ny *= cv < 0 ? -1 : 1; st.dp = d;
      if (d < FG.SP && zw > 0) {
        const dd = (soft(d, FG.SP) - d) * zw, k = db / dF; /* plane units at face depth -> metres at the book's depth */
        t2.copy(u).multiplyScalar(nx * dd * k).addScaledVector(v, ny * dd * k); moveWorld(p, t2); st.push += dd;
      }
      if (st.push > 0) st.n++;
    }
    return { guard, st };
  })();
  const gazeOn = (t) => { G.lastPointer = D.clock; return t; };
  function gazeTarget(out) {
    const m = D.mode, talking = D.talk && D.clock < D.talkUntil;
    let t = "book";
    if (talking) t = "visitor";
    else if (m === "writing" || D.bookMode === "seatwrite") t = "book";
    else if (FW.self && m === "standing") t = "ahead";
    else if (m === "rising" || m === "sitting" || m === "sit_turn") t = (FW.self || !D.wantStand && m !== "rising") ? "ahead" : "visitor"; /* getting up or down: eyes where she is going, never twisted toward the book at her shoulder */
    else if (chatOpen() && D.clock - G.lastType < 2.5) t = "chat";
    else if (D.bookMode === "standread") t = "book";
    else if ((D.clock - G.lastPointer < 4 && (m !== "seated" || D.clock < G.glanceUntil)) || (m === "standing" && D.clock - D.lastActive < 8)) t = "visitor";
    G.target = t;
    if (t === "book" && bookNode) { /* the open pages (their top face, a touch toward her), else the closed book */
      if (openT > 0.5) {
        out.set(0, 0.035 * Math.cos(OPEN_FLIP), 0.03 * Math.cos(OPEN_FLIP)); bookNode.localToWorld(out);
        if (quill && quill.alpha > 0.3) { quill.tip.getWorldPosition(_gqt); out.lerp(_gqt, 0.55); } /* writing: her eyes follow the quill (eased, so the head does not jitter) */
      } else bookNode.getWorldPosition(out);
      return out; }
    if (t === "ahead") { out.set(0, 1.5, 2.5); sage.localToWorld(out); return out; } /* stretching: eyes up and ahead, a reason for the head to lift */
    if (t === "chat") { /* a point toward the chat panel, part way out to her depth, so her head turns to the chat side (clamped) */
      const d = camera.position.distanceTo(sage.position) * 0.6;
      out.set(0.72, -0.05, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(d).add(camera.position); return out; }
    /* the visitor: the camera, nudged a little toward the pointer so her eyes follow it */
    out.set(THREE.MathUtils.clamp(G.ndc.x, -1, 1) * 0.35, THREE.MathUtils.clamp(G.ndc.y, -1, 1) * 0.2, 0.2).unproject(camera);
    return out;
  }
  /* the clips may carry no neck/head track (constant tracks are optimised away), so put the clip pose back before the mixer runs:
     the gaze offset never accumulates frame to frame and the clamp always holds */
  const gazeBase = [new THREE.Quaternion(), new THREE.Quaternion()]; let gazeSaved = false;
  function gazeRestore() { if (gazeSaved && gazeBones) { gazeBones.n.quaternion.copy(gazeBase[0]); gazeBones.h.quaternion.copy(gazeBase[1]); } }
  function applyGaze(dt) {
    if (!gazeBones || !headFwdLocal || reduce.matches) return;
    const { n, h } = gazeBones; const m = D.mode;
    sage.updateMatrixWorld(true);
    h.getWorldPosition(_gv); gazeTarget(_gt);
    sage.getWorldQuaternion(_gs); const inv = _gs.clone().invert();
    const want = _gt.sub(_gv).applyQuaternion(inv).normalize();       /* in her own frame */
    h.getWorldQuaternion(_gq); const cur = headFwdLocal.clone().applyQuaternion(_gq).applyQuaternion(inv).normalize();
    const yawW = Math.atan2(want.x, want.z), yawC = Math.atan2(cur.x, cur.z);
    let dy = yawW - yawC; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI;
    const dp = Math.asin(THREE.MathUtils.clamp(want.y, -1, 1)) - Math.asin(THREE.MathUtils.clamp(cur.y, -1, 1));
    const lim = G.target === "book" ? 0.9 : 1.05;
    const bk = G.target === "book" && openT > 0.5 ? BOOK_GAZE_PITCH : 0; /* calibrated from front close-ups: the eye texture sits a little high, so aim the head a bit lower to land the eyes on the pages */
    const ty = THREE.MathUtils.clamp(dy + G.biasY, -lim, lim), tp = THREE.MathUtils.clamp(dp + G.biasP + bk, -0.45, 0.38);
    const busyBody = m === "sitting" || m === "rising" || m === "w_turn" || m === "sit_turn";
    const wT = busyBody ? 0.35 : 1;
    const k = 1 - Math.exp(-dt * 4.5);
    G.yaw += (ty - G.yaw) * k; G.pitch += (tp - G.pitch) * k; G.w += (wT - G.w) * (1 - Math.exp(-dt * 3));
    gazeBase[0].copy(n.quaternion); gazeBase[1].copy(h.quaternion); gazeSaved = true;
    for (const [b, share] of [[n, 0.4], [h, 0.6]]) {
      b.updateWorldMatrix(true, false);
      b.getWorldQuaternion(_gq); b.parent.getWorldQuaternion(_gp);
      const fwd = headFwdLocal.clone().applyQuaternion(_gq).normalize();
      _gr.crossVectors(fwd, _gu).normalize();
      _gq2.setFromAxisAngle(_gu, G.yaw * share * G.w).multiply(_gs.setFromAxisAngle(_gr, G.pitch * share * G.w));
      _gq.premultiply(_gq2);
      b.quaternion.copy(_gp.invert().multiply(_gq));
      b.updateMatrixWorld(true);
    }
  }

  /* ================= Alive layer: arm limits + small living motion on top of the clips =================
     Runs after the mixer and the gaze. Like the gaze it saves the clip pose and puts it back before the next mixer update, so nothing accumulates.
     1) Joint limits: the Meshy transition clips fold her right wrist ~90 degrees (Stand_Up/Sit_Down). Every frame the hands' swing and twist
        and the forearms' twist (relative to the bind pose) are clamped, so no frame can bend the wrist or forearm wrong.
     2) Living motion: breathing, slow weight shifts when standing, a slight head tilt now and then, small hand/finger motion and softer hanging arms. */
  let FACE = null, COLL = null; /* facial expressions (set up below once the morph targets are found) */
  const ALIVE = (() => {
    if (!RIG) return null;
    const by = {}; sage.traverse((o) => { if (o.isBone) { const m = /^mixamorig:?(.+)$/i.exec(o.name); if (m) by[m[1]] = o; } });
    const rest = new Map(); for (const k in by) rest.set(by[k], by[k].quaternion.clone());
    const LIM = [["RightHand", 0.6, 0.6], ["LeftHand", 0.6, 0.6], ["RightForeArm", null, 1.25], ["LeftForeArm", null, 1.25]]; /* [bone, max swing rad, max twist rad] */
    const used = new Set(); for (const k of ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head", "LeftShoulder", "RightShoulder", "LeftArm", "RightArm", "LeftForeArm", "RightForeArm", "LeftHand", "RightHand",
      "LeftHandIndex1", "LeftHandIndex2", "LeftHandIndex3", "LeftHandIndex4",
      "LeftHandMiddle1", "LeftHandMiddle2", "LeftHandMiddle3", "LeftHandMiddle4",
      "LeftHandRing1", "LeftHandRing2", "LeftHandRing3", "LeftHandRing4",
      "LeftHandPinky1", "LeftHandPinky2", "LeftHandPinky3", "LeftHandPinky4",
      "LeftHandThumb1", "LeftHandThumb2", "LeftHandThumb3", "LeftHandThumb4",
      "RightHandIndex1", "RightHandIndex2", "RightHandIndex3", "RightHandMiddle1", "RightHandMiddle2", "RightHandMiddle3",
      "RightHandRing1", "RightHandRing2", "RightHandRing3", "RightHandPinky1", "RightHandPinky2", "RightHandPinky3",
      "RightHandThumb1", "RightHandThumb2", "RightHandThumb3",
      "LeftUpLeg", "RightUpLeg", "LeftLeg", "RightLeg", "LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase"]) if (by[k] && k !== "Neck" && k !== "Head") used.add(by[k]);
    const base = new Map(); const basePos = new Map(); let saved = false;
    /* Live default is the pre-v50 Stand_Wait + clasped-hands hold (the pose that was accepted before the hanging-hands experiment). ?stance=hang (or ?stance=new) compares the experimental hang. ?stance=old is kept as an alias for the default. */
    const STANCE_OLD = flags.stance !== "hang" && flags.stance !== "new";
    const T = { ss: 1, sh: 1, sa: 1, tweak: {}, off: flags.alive === "0", nolimit: flags.armfix === "0", w: 0, stand: 0 };
    const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), Y = new THREE.Vector3(0, 1, 0);
    function clampBone(b, maxSwing, maxTwist) {
      const r = rest.get(b); if (!r) return;
      _q.copy(r).invert().multiply(b.quaternion); /* relative to bind */
      const tw = _q2.set(0, _q.y, 0, _q.w); const n = Math.hypot(tw.y, tw.w) || 1; tw.y /= n; tw.w /= n;
      if (tw.w < 0) { tw.y = -tw.y; tw.w = -tw.w; }
      const sw = _q.clone().multiply(tw.clone().invert()); if (sw.w < 0) { sw.x = -sw.x; sw.y = -sw.y; sw.z = -sw.z; sw.w = -sw.w; }
      let tA = 2 * Math.atan2(tw.y, tw.w), sA = 2 * Math.acos(Math.min(1, sw.w)), ch = false;
      if (maxTwist != null && Math.abs(tA) > maxTwist) { tA = Math.sign(tA) * maxTwist; tw.setFromAxisAngle(Y, tA); ch = true; }
      if (maxSwing != null && sA > maxSwing) { const f = maxSwing / sA; sw.slerp(new THREE.Quaternion(), 1 - f); ch = true; } /* scale the swing angle down to the limit */
      if (ch) b.quaternion.copy(r).multiply(sw).multiply(tw);
    }
    /* wrist/forearm angles relative to bind (degrees): swing = bend of the hand off the forearm line, twist = roll about the bone */
    function boneAngles(b, ref) { const r = ref || rest.get(b); if (!r) return null; const q = r.clone().invert().multiply(b.quaternion);
      const tw = new THREE.Quaternion(0, q.y, 0, q.w); const n = Math.hypot(tw.y, tw.w) || 1; tw.y /= n; tw.w /= n; if (tw.w < 0) { tw.y = -tw.y; tw.w = -tw.w; }
      const sw = q.clone().multiply(tw.clone().invert()); return { sw: +(2 * Math.acos(Math.min(1, Math.abs(sw.w))) * 57.3).toFixed(1), tw: +(2 * Math.atan2(tw.y, tw.w) * 57.3).toFixed(1) }; }
    const rot = (b, x, y, z) => { if (!b || (!x && !y && !z)) return; _e.set(x, y, z); b.quaternion.multiply(_q.setFromEuler(_e)); };
    let shiftPh = Math.random() * 6, tiltV = 0, tiltT = 0, tiltGoal = 0, nextTilt = 4;
    /* Getting up / sitting down: Meshy's Sit_to_Stand / Stand_to_Sit cock the right wrist ~45 deg and twist it the other way mid-rise, with no
       forearm twist bones to spread it, so the forearm armour kinks. Her arms do no work in these clips (she rises from the legs), so the arm
       chain is blended toward the calm standing hold (Stand_Wait frame 0, which reads well): hands early, upper/fore arm as she straightens.
       Sit_Down is the mirror (from the hold, released into the seated pose late). ?armsolve=0 turns it off for comparison. */
    const HOLD = new Map();
    { const sw = clips["Stand_Wait"]; if (sw) for (const k of ["RightArm", "RightForeArm", "RightHand", "LeftArm", "LeftForeArm", "LeftHand"]) {
        const b = by[k]; if (!b) continue; const tr = sw.tracks.find((t) => t.name === b.name + ".quaternion"); if (!tr) continue;
        HOLD.set(k, new THREE.Quaternion().fromArray(tr.values, 0)); } }
    const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
    /* Meshy library idles leave her left upper arm abducted on this rig (confirmed in three.js, not only the Meshy viewer).
       ?idlefix=0 keeps the raw clip. Default mirrors the right arm chain onto the left (bind-relative, YZ plane).
       ?idlefix=mirror2 tries the other quaternion sign convention; ?idlefix=calm slerps both arms toward Stand_Wait. */
    const ARM6 = ["LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"], _armQ = ARM6.map(() => new THREE.Quaternion());
    function holdBlend(k, br) { /* solve the hang fully, then slerp from the clip's arms by k: turning the IK on or off never pops the elbows */
      if (k >= 0.999) { holdHands(1, br); return; }
      ARM6.forEach((n, i) => { if (by[n]) _armQ[i].copy(by[n].quaternion); });
      holdHands(1, br);
      ARM6.forEach((n, i) => { const b = by[n]; if (b) { const solved = _q.copy(b.quaternion); b.quaternion.copy(_armQ[i]).slerp(solved, k); } });
    }
    function fixMocapArms(br, k = 1) {
      if (k < 0.002) return; /* (it used to skip when the clip had just left Idle and k was still >= 0.999: one frame of raw clip arms) */
      const mode = flags.idlefix || "hang";
      if (mode === "0" || mode === "off" || mode === "raw") return;
      if (mode === "calm" || mode === "hold") {
        for (const k of ["LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"]) {
          const b = by[k], q = HOLD.get(k); if (b && q) b.quaternion.slerp(q, 0.85);
        }
        return;
      }
      if (mode === "hang" || mode === "hangL") {
        Object.assign(HOLDIK.L, HANG.L); Object.assign(HOLDIK.R, HANG.R);
        if (LIFE.on) for (const sd of ["L", "R"]) { const a = HANG[sd].t, o = LIFE[sd].o, d = _lifeT[sd]; d[0] = a[0] + o[0]; d[1] = a[1] + o[1]; d[2] = a[2] + o[2]; HOLDIK[sd].t = d; }
        /* Both-arm hang, or left-only: the library clips abduct the left upper arm. No post-IK wrist droop. */
        if (mode === "hangL") {
          const savedR = { t: HOLDIK.R.t, pole: HOLDIK.R.pole, fd: HOLDIK.R.fd, up: HOLDIK.R.up };
          holdHands(1, br || 0);
          /* holdHands solved both; restore the right arm from the just-saved mixer pose in `base` if we only want left.
             Simpler: run a one-side solve by temporarily copying the right hand back. Re-apply right from `base`. */
          for (const k of ["RightArm", "RightForeArm", "RightHand"]) {
            const b = by[k]; if (b && base.has(b)) b.quaternion.copy(base.get(b));
          }
        } else {
          holdBlend(k, br || 0);
        }
        return;
      }
      const flip = (mode === "mirror2")
        ? (d, o) => o.set(d.x, -d.y, -d.z, d.w)
        : (d, o) => o.set(-d.x, d.y, d.z, -d.w);
      for (const [L, R] of [["LeftShoulder", "RightShoulder"], ["LeftArm", "RightArm"], ["LeftForeArm", "RightForeArm"], ["LeftHand", "RightHand"]]) {
        const lb = by[L], rb = by[R]; if (!lb || !rb) continue;
        const bindL = rest.get(lb), bindR = rest.get(rb); if (!bindL || !bindR) continue;
        _q.copy(bindR).invert().multiply(rb.quaternion);
        flip(_q, _q2);
        lb.quaternion.copy(bindL).multiply(_q2);
      }
    }
    const MH = { p: 0, w: 0 };
    const ARMW = { Right: { arm: 1, hand: 1 }, Left: { arm: 0.6, hand: 1 } };
    const SA = { wa: 0, wh: 0, last: 0 };
    function solveArms() {
      if (flags.armsolve === "0" || !action || !HOLD.size) return;
      const c = currentClip, d = action.getClip().duration || 1, u = Math.min(1, action.time / d);
      let wa = 0, wh = 0;
      if (c === "Stand_Up") { wh = sm(0.08, 0.4, u); wa = sm(0.3, 0.72, u); }
      else if (c === "Sit_Down") { wh = 1 - sm(0.62, 0.95, u); wa = 1 - sm(0.45, 0.85, u); }
      /* after the transition clip ends, ease its arm hold out over ~0.4 s (it used to drop from full to nothing in one frame: a 10-15 cm hand pop
         as she finished standing) */
      const now = performance.now() / 1000, dt = Math.min(0.1, Math.max(0, now - (SA.last || now))); SA.last = now;
      /* and ease it in too: Sit_Down starts at full weight, which popped both hands ~15 cm on its first frame */
      const lim = dt / 0.35;
      SA.wa += Math.max(-lim, Math.min(lim, wa - SA.wa)); SA.wh += Math.max(-lim, Math.min(lim, wh - SA.wh)); wa = SA.wa; wh = SA.wh;
      if (c !== "Stand_Up" && c !== "Sit_Down" && wa < 0.002 && wh < 0.002) return;
      for (const side of ["Right", "Left"]) {
        const W = ARMW[side];
        for (const [k, w] of [[side + "Arm", wa * W.arm], [side + "ForeArm", wa * W.arm], [side + "Hand", Math.max(wh, wa) * W.hand]]) {
          const b = by[k], q = HOLD.get(k); if (b && q && w > 0) b.quaternion.slerp(q, w);
        }
      }
    }
    /* ---- Hand-hold IK (reusable for any archetype): world-space two-bone solve per arm, then the hand is turned to a set finger direction.
       Targets are in her own frame (x her left, y up, z forward) relative to the Hips bone, so they follow the clip's weight shift. ---- */
    const HOLDIK = { w: 0, p: 0, rate: 0.8, off: false,
      /* t = wrist (Hand bone) target: each wrist stays on its own side and the fingers cross toward the middle (a wrist target on the far side crosses the forearms);
         fd = finger direction; up = where the hand bone +Z (the palm on this rig, measured) faces: toward her, so the backs of the hands face out. Elbows ~110-120 deg. */
      L: { t: [0.05, 0.06, 0.215], pole: [0.8, -0.3, -0.3], fd: [-0.75, -0.62, 0.05], up: [0, 0.1, -1] },   /* left hand rests over the right */
      R: { t: [-0.05, 0.035, 0.19], pole: [-0.8, -0.3, -0.3], fd: [0.75, -0.62, 0.05], up: [0, 0.1, -1] },
      hw: 1, err: { L: 0, R: 0 }, reach: { L: null, R: null } };
    /* Natural hang: short arms on this rig only reach the upper thigh (shoulder-to-wrist ~0.42 m). Elbows slightly bent, palms inward, fingers down. */
    /* Nov 29 (Jacob: "holding too close to her sides"): the old targets hung the wrists straight under the shoulders (elbows 175 deg,
       hands flat on the thigh plates). Now the wrists sit ~7 cm out and ~12 cm forward of the shoulder line, so the upper arm angles
       out past the hip armour, the elbow softens to ~150 deg (pole back and a little out) and the forearm hangs slightly forward.
       Palm axis measured on this rig: up = [0,0,-1] turns the palms to face the thighs (edge-on from the front); a little +x/-x turns
       them further in. ?hang=old compares the previous targets. */
    const HANG = flags.hang === "old" ? {
      L: { t: [0.21, -0.13, 0.06], pole: [0.85, -0.1, -0.15], fd: [0.12, -0.94, 0.32], up: [-0.55, 0.05, -0.83] },
      R: { t: [-0.20, -0.12, 0.05], pole: [-0.85, -0.1, -0.15], fd: [-0.10, -0.94, 0.30], up: [0.55, 0.05, -0.83] }
    } : P4 ? {
      /* pass 4 (Jacob Dec 10: "the hands just stay str8 out to the side always"): the Nov 29 targets put each wrist ~9 cm outside the
         shoulder line with the elbow at ~155 deg, which reads as an A-pose from the front. Now the wrists hang ~3 cm inside the shoulder
         line, at the side of the thigh and ~13 cm forward, the upper arms come in to the ribs (pole back, barely out) and the elbows soften
         to ~135-140 deg. The body guard still keeps the fingers off the hip armour. */
      L: { t: [0.215, -0.012, 0.125], pole: [0.18, -0.1, -1], fd: [-0.05, -0.93, 0.36], up: [-0.94, 0, -0.34], fdFollow: 0.8 },
      R: { t: [-0.215, -0.012, 0.125], pole: [-0.18, -0.1, -1], fd: [0.05, -0.93, 0.36], up: [0.94, 0, -0.34], fdFollow: 0.8 }
    } : {
      L: { t: [0.285, -0.05, 0.085], pole: [0.45, 0, -0.9], fd: [-0.05, -0.93, 0.36], up: [-0.94, 0, -0.34], fdFollow: 0.8 },
      R: { t: [-0.28, -0.04, 0.08], pole: [-0.45, 0, -0.9], fd: [0.05, -0.93, 0.36], up: [0.94, 0, -0.34], fdFollow: 0.8 }
    };
    /* ---- pass 4 arm life: the hang targets never sit still. A slow pendulum (two incommensurate sines per arm, a centimetre or so),
       and every 6-14 s one small, unforced action: a hand drifts up and in as if about to rest on the thigh, the fingers open and settle,
       both forearms come forward a touch (posture shift), or the thumb brushes along the index. Each has an eased in / hold / out envelope,
       so nothing snaps. Offsets are in her frame (x her left, y up, z forward), added to the hip-relative wrist targets. ---- */
    const LIFE = { on: P4 && flags.armlife !== "0", t: 0, next: 4 + Math.random() * 5, g: null, last: "",
      L: { o: [0, 0, 0], dc: 0, th: 0 }, R: { o: [0, 0, 0], dc: 0, th: 0 } };
    const _lifeT = { L: [0, 0, 0], R: [0, 0, 0] };
    function lifeEnv(g) { const u = g.age; if (u < g.a) { const x = u / g.a; return x * x * (3 - 2 * x); } if (u < g.a + g.h) return 1; const x = Math.min(1, (u - g.a - g.h) / g.b); return 1 - x * x * (3 - 2 * x); }
    function armLife(dt, t) {
      for (const sd of ["L", "R"]) { const S = LIFE[sd]; S.o[0] = S.o[1] = S.o[2] = 0; S.dc = 0; S.th = 0; }
      if (!LIFE.on) return;
      for (const [sd, ph] of [["L", 0], ["R", 2.3]]) { /* pendulum: forward/back most, a little in/out and up/down */
        const o = LIFE[sd].o, m = sd === "L" ? 1 : -1;
        o[2] += 0.011 * Math.sin(t * 0.53 + ph) + 0.006 * Math.sin(t * 0.21 + ph * 1.7);
        o[0] += m * (0.004 * Math.sin(t * 0.37 + ph * 0.6));
        o[1] += 0.004 * Math.sin(t * 0.29 + ph * 1.3);
        LIFE[sd].dc += 0.05 * Math.sin(t * 0.33 + ph * 2.1);
      }
      if (!LIFE.g) { LIFE.next -= dt; if (LIFE.next <= 0) {
          const kinds = ["lift", "flex", "fore", "thumb"].filter((k) => k !== LIFE.last);
          const kind = kinds[Math.floor(Math.random() * kinds.length)], side = Math.random() < 0.5 ? "L" : "R";
          LIFE.g = kind === "lift" ? { kind, side, age: 0, a: 1.3, h: 1.2 + Math.random() * 1.8, b: 1.6 }
            : kind === "flex" ? { kind, side, age: 0, a: 0.55, h: 0.35, b: 1.0 }
            : kind === "fore" ? { kind, side, age: 0, a: 1.6, h: 2 + Math.random() * 2, b: 1.8 }
            : { kind, side, age: 0, a: 0.5, h: 1.2, b: 0.6 };
          LIFE.last = kind; } }
      const g = LIFE.g; if (!g) return;
      g.age += dt; const e = lifeEnv(g), S = LIFE[g.side], m = g.side === "L" ? 1 : -1;
      if (g.kind === "lift") { S.o[1] += 0.035 * e; S.o[2] += 0.03 * e; S.o[0] -= m * 0.01 * e; S.dc += 0.18 * e; }
      else if (g.kind === "flex") { S.dc -= 0.3 * e; S.th += 0.25 * e; }
      else if (g.kind === "fore") { for (const sd of ["L", "R"]) { LIFE[sd].o[2] += 0.03 * e; LIFE[sd].o[1] += 0.01 * e; } }
      else { S.th -= 0.18 * e * (0.5 + 0.5 * Math.sin(g.age * 7)); S.dc -= 0.1 * e * (0.5 + 0.5 * Math.sin(g.age * 7 + 1)); }
      if (g.age > g.a + g.h + g.b) { LIFE.g = null; LIFE.next = 6 + Math.random() * 8; }
    }
    /* Nov 29 b (Jacob 3:05 AM: "left hand curls in at the hip, right hand clips into the armour"): the wrist now continues the
       forearm line (fdFollow 0.8 of the forearm direction, so it never kinks in), palms only just turned to the thighs, hands 1 cm
       further out. Clipping anywhere in the cycle (sitting, seated, talking) is handled by the body clearance guard below. */
    /* Nov 29 c (Jacob 3:53 AM: "the wrists are messed up while sage is looking"): the palm is NOT hand-bone +Z on this rig. Measured two ways
       (finger geometry: middle-finger line x index-minus-pinky; and the bind T-pose, palms down) the palm normal in hand-bone space is
       L (0.81,0.06,0.58) / R (-0.77,-0.05,0.64), ~40 deg off +Z. Rolling +Z "toward her" turned the real palms out and back and twisted
       each wrist ~160 deg against its forearm (the candy-wrap he saw). `up` is now where the true palm faces: the thighs, a little back. */
    const PALM = { L: new THREE.Vector3(0.81, 0.06, 0.58).normalize(), R: new THREE.Vector3(-0.77, -0.05, 0.64).normalize() };
    const CLASSIC = { L: { ...HOLDIK.L }, R: { ...HOLDIK.R } };
    /* Stance plants are in the Sage wrapper's frame (not the hips, so the hips can shift over planted feet). */
    const ST = { ready: false, side: 1, v: 1, next: 8 + Math.random() * 7, plant: { L: null, R: null }, hipY: 0, footY: 0.185, err: { L: 0, R: 0 } };
    const _iv = Array.from({ length: 9 }, () => new THREE.Vector3()), _iq = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
    function turnBoneWorld(b, from, to, k) { /* rotate bone b in world space so direction `from` points along `to` (k = 0..1 of the way) */
      if (from.lengthSq() < 1e-12 || to.lengthSq() < 1e-12) return;
      _iq[0].setFromUnitVectors(from.normalize(), to.normalize()); if (k < 1) _iq[0].slerp(_iq[2].identity(), 1 - k);
      b.getWorldQuaternion(_iq[1]); b.parent.getWorldQuaternion(_iq[2]);
      b.quaternion.copy(_iq[2].invert().multiply(_iq[0]).multiply(_iq[1])); b.updateWorldMatrix(false, true);
    }
    function holdHands(k, br) {
      if (!by.Hips || !by.LeftArm || !by.RightArm) return;
      sage.updateMatrixWorld(true);
      const hip = by.Hips.getWorldPosition(_iv[0]), Q = sage.getWorldQuaternion(_iq[0]).clone();
      const toW = (a, out) => out.set(a[0], a[1], a[2]).applyQuaternion(Q);
      for (const side of ["L", "R"]) {
        const C = HOLDIK[side], P = side === "L" ? "Left" : "Right", A = by[P + "Arm"], F = by[P + "ForeArm"], H = by[P + "Hand"]; if (!A || !F || !H) continue;
        const s = A.getWorldPosition(_iv[1]), e = F.getWorldPosition(_iv[2]), h = H.getWorldPosition(_iv[3]);
        const a = s.distanceTo(e), b = e.distanceTo(h);
        /* target: hips + offset (metres in her frame; the wrapper's scale is 1 on the site), a breath lifts the hands a few mm */
        const t = toW(C.t, _iv[4]).add(_iv[5].set(0.006 * Math.sin(tAll * 0.31 + (side === "L" ? 0 : 1.7)), 0.005 * br, 0.005 * Math.sin(tAll * 0.23 + 0.6)).applyQuaternion(Q)).add(hip); /* a breath and a slow few-mm drift, never frozen */
        t.lerp(h, 1 - k);                                                  /* blend from where the clip has the hand */
        const dv = _iv[5].copy(t).sub(s); let d = dv.length(); const dmin = Math.abs(a - b) + 1e-3, dmax = (a + b) * 0.999;
        d = Math.min(dmax, Math.max(dmin, d)); dv.normalize(); t.copy(s).addScaledVector(dv, d);
        const x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
        const pd = toW(C.pole, _iv[6]); pd.addScaledVector(dv, -pd.dot(dv)).normalize();  /* elbow points out and back */
        const e2 = _iv[7].copy(s).addScaledVector(dv, x).addScaledVector(pd, hh);
        turnBoneWorld(A, _iv[5].copy(e).sub(s), e2.sub(s), 1);
        F.getWorldPosition(e); H.getWorldPosition(h);
        turnBoneWorld(F, _iv[5].copy(h).sub(e), _iv[6].copy(t).sub(e), 1);
        H.getWorldPosition(h); HOLDIK.err[side] = h.distanceTo(t); HOLDIK.reach[side] = [+a.toFixed(3), +b.toFixed(3), +d.toFixed(3), +(Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b)))) * 57.3).toFixed(0)];
        /* hand: fingers (bone +Y) turned toward fd, then the palm normal (bone +Z) rolled toward `up`, both by the blend weight */
        const fy = _iv[5].set(0, 1, 0).applyQuaternion(H.getWorldQuaternion(_iq[1]));
        const fdw = toW(C.fd, _iv[6]);
        if (C.fdFollow) { const fa = _iv[8].copy(H.getWorldPosition(_iv[7])).sub(F.getWorldPosition(_iv[2])).normalize(); fdw.normalize().lerp(fa, C.fdFollow).normalize(); }
        turnBoneWorld(H, fy, fdw, k * HOLDIK.hw);
        const fz = _iv[5].copy(PALM[side]).applyQuaternion(H.getWorldQuaternion(_iq[1])), fdir = _iv[7].set(0, 1, 0).applyQuaternion(_iq[1]);
        const upw = toW(C.up, _iv[6]); upw.addScaledVector(fdir, -upw.dot(fdir)); fz.addScaledVector(fdir, -fz.dot(fdir));
        if (upw.lengthSq() > 1e-8 && fz.lengthSq() > 1e-8) turnBoneWorld(H, fz, upw, k * HOLDIK.hw);
      }
    }
    function ikTwoBone(A, F, H, target, poleW, k) {
      if (!A || !F || !H || k < 0.002) return 0;
      const s = A.getWorldPosition(_iv[1]), e = F.getWorldPosition(_iv[2]), h = H.getWorldPosition(_iv[3]);
      const a = s.distanceTo(e), b = e.distanceTo(h);
      const t = _iv[4].copy(target); t.lerp(h, 1 - k);
      const dv = _iv[5].copy(t).sub(s); let d = dv.length(); const dmin = Math.abs(a - b) + 1e-3, dmax = (a + b) * 0.999;
      d = Math.min(dmax, Math.max(dmin, d)); dv.normalize(); t.copy(s).addScaledVector(dv, d);
      const x = (a * a - b * b + d * d) / (2 * d), hh = Math.sqrt(Math.max(0, a * a - x * x));
      const pd = _iv[6].copy(poleW); pd.addScaledVector(dv, -pd.dot(dv)); if (pd.lengthSq() < 1e-8) pd.set(0, 0, 1); pd.normalize();
      const e2 = _iv[7].copy(s).addScaledVector(dv, x).addScaledVector(pd, hh);
      turnBoneWorld(A, _iv[5].copy(e).sub(s), e2.sub(s), 1);
      F.getWorldPosition(e); H.getWorldPosition(h);
      turnBoneWorld(F, _iv[5].copy(h).sub(e), _iv[6].copy(t).sub(e), 1);
      H.getWorldPosition(h);
      return h.distanceTo(t);
    }
    /* ---- Body clearance guard (reusable for any archetype): her hands and forearms never sink into her own thighs or hip armour, in any
       clip (idle, the sit turn, Sit_Down, seated, talking). At load it measures, from the skinned mesh itself, how far the thigh and hip
       surfaces (armour included) reach from each bone's axis, per height and angle. Each frame it tests ~40 real hand/finger/forearm
       vertices per arm against those tables; if any is closer than MARGIN it moves that wrist outward with a two-bone solve (elbow kept
       on its side, hand orientation kept). The push rises at once and relaxes smoothly, so it never pops. ?guard=0 turns it off. ---- */
    const GUARD = (() => {
      const MARGIN = 0.02, TB = 16, AB = 16, T0 = -0.4, TS = 0.1;
      let ready = false, parts = null, samples = null, tries = 0;
      const push = { L: new THREE.Vector3(), R: new THREE.Vector3() }, last = { L: 0, R: 0, n: { L: 0, R: 0 }, part: { L: "", R: "" } };
      const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _v0 = new THREE.Vector3(), _l = new THREE.Vector3(), _d = new THREE.Vector3(), _need = new THREE.Vector3(), _qh = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _acc = new THREE.Vector3();
      const nm = (b) => b.name.replace(/^mixamorig:?/i, "");
      function basis(axis) { const a = axis.clone().normalize(), ref = Math.abs(a.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0); const u = new THREE.Vector3().crossVectors(a, ref).normalize(); const w = new THREE.Vector3().crossVectors(a, u); return { a, u, w }; }
      function build() {
        const meshes = []; sage.traverse((o) => { if (o.isSkinnedMesh && o.skeleton && o.skeleton.bones.some((b) => /LeftUpLeg$/i.test(b.name))) meshes.push(o); });
        if (!meshes.length || !by.LeftUpLeg || !by.RightUpLeg || !by.Hips || !by.LeftLeg || !by.RightLeg || !by.Spine) return false;
        sage.updateMatrixWorld(true);
        const defs = [["LeftUpLeg", by.LeftLeg], ["RightUpLeg", by.RightLeg], ["Hips", by.Spine], ["LeftLeg", by.LeftFoot], ["RightLeg", by.RightFoot]].filter((d) => by[d[0]] && d[1]);
        parts = defs.map(([n, child]) => { const bone = by[n], axisL = child.position.clone(), sc = bone.matrixWorld.getMaxScaleOnAxis() || 1;
          const len = n === "Hips" ? 0.25 / sc : axisL.length(); /* the pelvis bone is short: give its table a fixed 25 cm reach */
          return { n, bone, len, B: basis(axisL), r: new Float32Array(TB * AB), inv: new THREE.Matrix4() }; });
        const byName = {}; parts.forEach((pt) => { byName[pt.n] = pt; });
        samples = { L: [], R: [] }; const armAll = { L: [], R: [] };
        for (const m of meshes) {
          const si = m.geometry.attributes.skinIndex, sw = m.geometry.attributes.skinWeight; if (!si || !sw) continue;
          parts.forEach((pt) => pt.inv.copy(pt.bone.matrixWorld).invert());
          for (let i = 0; i < si.count; i++) {
            let bi = -1, bw = 0; for (let j = 0; j < 4; j++) { const wv = sw.getComponent(i, j); if (wv > bw) { bw = wv; bi = si.getComponent(i, j); } }
            const b = m.skeleton.bones[bi]; if (!b) continue; const n = nm(b);
            if (/^(Left|Right)(Hand|ForeArm)/.test(n)) { (n[0] === "L" ? armAll.L : armAll.R).push([m, i, n]); continue; }
            let got = false;
            for (let j = 0; j < 4; j++) { const wv = sw.getComponent(i, j); if (wv < 0.3) continue; const bj = m.skeleton.bones[si.getComponent(i, j)]; const pt = bj && byName[nm(bj)]; if (!pt) continue; /* armour plates are often split between two bones */
              if (!got) { m.getVertexPosition(i, _v0); _v0.applyMatrix4(m.matrixWorld); got = true; }
              _p.copy(_v0).applyMatrix4(pt.inv);
              const t = _p.dot(pt.B.a) / pt.len, tb = Math.floor((t - T0) / TS); if (tb < 0 || tb >= TB) continue;
              const x = _p.dot(pt.B.u), y = _p.dot(pt.B.w), rho = Math.hypot(x, y), ab = ((Math.floor((Math.atan2(y, x) + Math.PI) / (2 * Math.PI) * AB) % AB) + AB) % AB;
              const k = tb * AB + ab; if (rho > pt.r[k]) pt.r[k] = rho; }
          }
        }
        /* ~40 arm vertices per side, spread over hand, fingers and forearm, favouring the hand (the part that rests on things) */
        for (const sd of ["L", "R"]) {
          const all = armAll[sd], hand = all.filter((e) => /Hand/.test(e[2])), fore = all.filter((e) => /ForeArm/.test(e[2]));
          const pick = (arr, n) => { const st = Math.max(1, Math.floor(arr.length / n)); return arr.filter((_, k) => k % st === 0).slice(0, n); };
          samples[sd] = pick(hand, 40).concat(pick(fore, 30));
        }
        parts.forEach(fill);
        return samples.L.length > 0 && samples.R.length > 0;
      }
      function radius(pt, t, th) { /* bilinear in height and angle, so the surface (and the push) is continuous: no steps at bin edges */
        const ft = (t - T0) / TS - 0.5, fa = (th + Math.PI) / (2 * Math.PI) * AB - 0.5;
        const t0 = Math.floor(ft), a0 = Math.floor(fa), wt = ft - t0, wa = fa - a0;
        const R = (tt, aa) => (tt < 0 || tt >= TB ? 0 : pt.r[tt * AB + ((aa % AB) + AB) % AB]);
        return (R(t0, a0) * (1 - wa) + R(t0, a0 + 1) * wa) * (1 - wt) + (R(t0 + 1, a0) * (1 - wa) + R(t0 + 1, a0 + 1) * wa) * wt;
      }
      function fill(pt) { /* empty angle bins in a measured height row take their nearest measured neighbour (no false holes in the surface) */
        for (let tb = 0; tb < TB; tb++) { const row = pt.r.subarray(tb * AB, tb * AB + AB), src = Array.from(row); if (!src.some((v) => v > 0)) continue;
          for (let a = 0; a < AB; a++) { if (src[a] > 0) continue; for (let d = 1; d < AB; d++) { const v = Math.max(src[(a + d) % AB], src[(a - d + AB) % AB]); if (v > 0) { row[a] = v; break; } } } }
      }
      /* deepest intrusion of this side's sample vertices into any part: returns the world push vector in `out`, and how many vertices are inside */
      function need(sd, out) {
        out.set(0, 0, 0); let best = 0, n = 0; _acc.set(0, 0, 0);
        parts.forEach((pt) => pt.inv.copy(pt.bone.matrixWorld).invert());
        for (const [m, i] of samples[sd]) {
          m.getVertexPosition(i, _p); _p.applyMatrix4(m.matrixWorld);
          for (const pt of parts) {
            _l.copy(_p).applyMatrix4(pt.inv); const t = _l.dot(pt.B.a) / pt.len; if (t < T0 || t >= T0 + TB * TS) continue;
            const x = _l.dot(pt.B.u), y = _l.dot(pt.B.w), rho = Math.hypot(x, y);
            const r = radius(pt, t, Math.atan2(y, x)); if (!r) continue;
            const sc = pt.bone.matrixWorld.getMaxScaleOnAxis(), deficit = r + MARGIN / sc - rho; if (deficit <= 0) continue;
            n++; const dw = deficit * sc; if (dw > best) { best = dw; last.part[sd] = pt.n; }
            _d.copy(pt.B.u).multiplyScalar(rho > 1e-6 ? x / rho : 1).addScaledVector(pt.B.w, rho > 1e-6 ? y / rho : 0).transformDirection(pt.bone.matrixWorld);
            _acc.addScaledVector(_d, dw); /* every intruding vertex votes for the way out, by how deep it is: the direction turns smoothly */
          }
        }
        if (best > 0 && _acc.lengthSq() > 1e-12) out.copy(_acc).normalize().multiplyScalar(best);
        return n;
      }
      function moveWrist(sd, v) {
        const P = sd === "L" ? "Left" : "Right", A = by[P + "Arm"], F = by[P + "ForeArm"], H = by[P + "Hand"]; if (!A || !F || !H) return;
        H.getWorldQuaternion(_qh);
        const s0 = A.getWorldPosition(new THREE.Vector3()), e0 = F.getWorldPosition(new THREE.Vector3()), h0 = H.getWorldPosition(new THREE.Vector3());
        const mid = s0.clone().lerp(h0, 0.5), pole = e0.clone().sub(mid);
        ikTwoBone(A, F, H, h0.add(v), pole, 1);
        H.parent.getWorldQuaternion(_qp); H.quaternion.copy(_qp.invert().multiply(_qh)); H.updateWorldMatrix(false, true);
      }
      return {
        apply(dt) {
          if (!ready) { if (tries++ > 3) return; ready = build(); if (!ready) return; }
          sage.updateMatrixWorld(true);
          for (const sd of ["L", "R"]) {
            const n = need(sd, _need); last.n[sd] = n;
            /* frame-rate independent easing: quick to lift out of the armour (~40 ms), slow to settle back (~250 ms), so it glides */
            const up = _need.length() >= push[sd].length(), a = 1 - Math.exp(-Math.min(dt, 0.1) * (up ? 25 : 4));
            push[sd].lerp(_need, a);
            if (push[sd].lengthSq() > 1e-8) { moveWrist(sd, push[sd]); sage.updateMatrixWorld(true); }
            /* anything still inside after the eased move (a fast clip): a direct correction this frame, not remembered */
            const n2 = need(sd, _need); if (n2 && _need.lengthSq() > 1e-8) { if (_need.length() > 0.02) _need.setLength(0.02); moveWrist(sd, _need); sage.updateMatrixWorld(true); } /* capped: a safety net, never a jump */
            last[sd] = push[sd].length();
          }
        },
        /* top-of-surface point of a part at height t (fraction of the bone), on the side facing world `dir`: for resting hands on the thighs */
        surface(n, t, dir, out) { if (!ready) { if (tries++ > 3) return null; ready = build(); if (!ready) return null; } const pt = parts.find((q) => q.n === n); if (!pt) return null;
          const M = pt.bone.matrixWorld, sc = M.getMaxScaleOnAxis(); _m.copy(M).invert(); const dl = _l.copy(dir).transformDirection(_m);
          const x = dl.dot(pt.B.u), y = dl.dot(pt.B.w), th = Math.atan2(y, x), r = radius(pt, t, th);
          out.copy(pt.B.a).multiplyScalar(t * pt.len).addScaledVector(pt.B.u, Math.cos(th) * r).addScaledVector(pt.B.w, Math.sin(th) * r).applyMatrix4(M);
          return r * sc; },
        tables: () => parts ? parts.map((pt) => { const sc = pt.bone.matrixWorld.getMaxScaleOnAxis(); const rows = []; for (let tb = 0; tb < TB; tb++) { let mx = 0, mn = 9, c = 0; for (let a = 0; a < AB; a++) { const v = pt.r[tb * AB + a]; if (v) { c++; mx = Math.max(mx, v); mn = Math.min(mn, v); } } rows.push(c ? [+(T0 + tb * TS).toFixed(1), +(mn * sc).toFixed(3), +(mx * sc).toFixed(3), c] : null); } return { n: pt.n, len: +(pt.len * sc).toFixed(3), rows: rows.filter(Boolean) }; }) : null,
        report: () => ({ ready, push: { L: +last.L.toFixed(3), R: +last.R.toFixed(3) }, inside: { ...last.n }, part: { ...last.part }, parts: parts ? parts.map((p) => p.n) : null, samples: samples ? { L: samples.L.length, R: samples.R.length } : null })
      };
    })();
    /* ---- Seated rest: the Meshy Sit_Down / Sit_Idle clips lay her forearms ~6 cm into her armoured thighs. While she sits (and through the
       end of Sit_Down) her hands blend onto the tops of her thighs instead: wrist on the slim part of the thigh toward the knee, on the measured armour surface (+2 cm),
       palm down, fingers toward the knee, elbow out and down so the forearm lies along the thigh. Yields to Sit_Talk gestures; ~0.5 s blends, so nothing pops. ?seatrest=0 compares. ---- */
    const SR = { p: 0, w: 0 }, _sv0 = new THREE.Vector3(), _sv1 = new THREE.Vector3(), _sv2 = new THREE.Vector3(), _sv3 = new THREE.Vector3(), _sq = new THREE.Quaternion();
    function seatedRest(dt) {
      const c = currentClip, u = action && action.getClip ? Math.min(1, action.time / (action.getClip().duration || 1)) : 0;
      const goal = flags.seatrest === "0" ? 0 : c === "Sit_Idle" ? 1 : c === "Sit_Down" ? sm(0.3, 0.65, u) : c === "Stand_Up" ? 1 - sm(0.0, 0.3, u) : 0;
      SR.p += Math.max(-dt * 2, Math.min(dt * 2, goal - SR.p)); SR.w = SR.p * SR.p * (3 - 2 * SR.p);
      if (SR.w < 0.002 || !GUARD.surface) return;
      sage.updateMatrixWorld(true);
      const Q = sage.getWorldQuaternion(_sq), upW = _sv3.set(0, 1, 0);
      for (const sd of ["L", "R"]) {
        const P = sd === "L" ? "Left" : "Right", A = by[P + "Arm"], F = by[P + "ForeArm"], H = by[P + "Hand"], UL = by[P + "UpLeg"], LG = by[P + "Leg"]; if (!A || !F || !H || !UL || !LG) continue;
        const kneeDir = _sv0.copy(LG.getWorldPosition(_sv1)).sub(UL.getWorldPosition(_sv2)).normalize();
        const tgt = new THREE.Vector3(); if (GUARD.surface(P + "UpLeg", 0.72, upW, tgt) == null) return; /* toward the knee: the thigh is slim there (~9 cm), the hip flare is not under the forearm */
        tgt.addScaledVector(upW, 0.04); /* the wrist bone sits ~2.5 cm above the palm: 4 cm keeps the palm just on the armour */
        const q0 = [A.quaternion.clone(), F.quaternion.clone(), H.quaternion.clone()];
        const pole = new THREE.Vector3(sd === "L" ? 0.8 : -0.8, -0.5, -0.1).applyQuaternion(Q); /* elbow out and down: the forearm lies along the thigh */
        ikTwoBone(A, F, H, tgt, pole, 1);
        /* hand: fingers along the thigh toward the knee (tipped a little down), palm facing down onto it */
        const fy = new THREE.Vector3(0, 1, 0).applyQuaternion(H.getWorldQuaternion(new THREE.Quaternion()));
        const fdw = kneeDir.clone().addScaledVector(upW, -kneeDir.dot(upW) - 0.05).normalize(); turnBoneWorld(H, fy, fdw, 1); /* fingers lie along the thigh top */
        const hq = H.getWorldQuaternion(new THREE.Quaternion()), fz = PALM[sd].clone().applyQuaternion(hq), fdir = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
        const palm = new THREE.Vector3(0, -1, 0); palm.addScaledVector(fdir, -palm.dot(fdir)); fz.addScaledVector(fdir, -fz.dot(fdir));
        if (palm.lengthSq() > 1e-8 && fz.lengthSq() > 1e-8) turnBoneWorld(H, fz, palm, 1);
        if (SR.w < 0.999) [A, F, H].forEach((b, i) => { const solved = b.quaternion.clone(); b.quaternion.copy(q0[i]).slerp(solved, SR.w); });
        A.updateWorldMatrix(false, true);
      }
    }
    /* ---- Natural wrists, every state (idle, look, talk, write, sit, seated, rising). No forearm twist bones on this rig, so a hand rolled
       against its forearm candy-wraps the wrist. Each frame, after all the arm work: half of the hand's roll (relative to bind, where the skin
       is undeformed) moves into the forearm (the elbow shares it; the hand keeps its world pose), then the hand is held to a natural range
       (bend <= 40 deg, roll <= 30 deg) and the forearm roll to <= 75 deg. Continuous clamps, so nothing snaps. ?wristnat=0 compares. ---- */
    const WN = { share: 0.5, hs: 0.70, ht: 0.52, ft: 1.31, last: null };
    const _wq0 = new THREE.Quaternion(), _wq1 = new THREE.Quaternion();
    function twistOf(b) { const r = rest.get(b); if (!r) return 0; const q = _wq0.copy(r).invert().multiply(b.quaternion); let y = q.y, w = q.w; if (w < 0) { y = -y; w = -w; } return 2 * Math.atan2(y, w); }
    function wristNatural(clampOnly) {
      if (flags.wristnat === "0") return;
      for (const P of ["Left", "Right"]) {
        const F = by[P + "ForeArm"], H = by[P + "Hand"]; if (!F || !H) continue;
        if (!clampOnly) {
          const tau = twistOf(H);
          if (Math.abs(tau) > 0.02) {
            F.parent.updateWorldMatrix(true, true); H.getWorldQuaternion(_wq1);
            F.quaternion.multiply(_wq0.setFromAxisAngle(Y, tau * WN.share)); F.updateWorldMatrix(false, false);
            H.quaternion.copy(F.getWorldQuaternion(_wq0).invert().multiply(_wq1)); H.updateWorldMatrix(false, true);
          }
        }
        clampBone(F, null, WN.ft); F.updateWorldMatrix(false, true);
        clampBone(H, WN.hs, WN.ht); H.updateWorldMatrix(false, true);
      }
      WN.last = { L: boneAngles(by.LeftHand), R: boneAngles(by.RightHand), LF: boneAngles(by.LeftForeArm), RF: boneAngles(by.RightForeArm) };
    }
    /* realism pass 2026-12-10: the hands are now real five-finger meshes (tools/sage-hands-bake.py), so the fingers can take a true
       resting cascade: knuckles bend a little, the middle joints most, the pinky curls deepest, fingers drift slightly together, and
       the thumb lies in alongside the index. (The old paddle folded like cardboard past ~0.3 rad, hence the tiny round-2 values.)
       ?hands=old restores the old paddle, and these round-2 values with it. */
    const GLOVED = flags.gauntlets !== "0" && flags.hands !== "old";
    const RELAX = flags.hands === "old"
      ? { curl: { Index: 0.12, Middle: 0.15, Ring: 0.18, Pinky: 0.22 }, k2: 0.8, k3: 0.5, spread: { Index: 0, Middle: 0, Ring: 0, Pinky: 0 },
        thumb: [-0.25, 0, -0.15], thumb2: -0.08, thumb3: 0, phase: { Index: 0.2, Middle: 1.1, Ring: 2.0, Pinky: 2.8 } }
      /* Dec 11 (Jacob, armored gloves: "straighten out the fingers for sure they should not be curled"): with the gauntlets on, the fingers
         hang straight and relaxed, only the slightest resting bend, and the thumb lies alongside the index. ?gauntlets=0 brings back pass 4's curl. */
      : GLOVED ? { curl: { Index: 0.05, Middle: 0.06, Ring: 0.07, Pinky: 0.08 }, k2: 0.6, k3: 0.35, spread: { Index: -0.03, Middle: -0.01, Ring: 0.01, Pinky: 0.03 },
        thumb: [-0.12, 0, -0.12], thumb2: -0.05, thumb3: -0.03, dc: 0.25, phase: { Index: 0.2, Middle: 1.1, Ring: 2.0, Pinky: 2.8 } }
      : P4 ? { thumbRz: 1.25, curl: { Index: 0.58, Middle: 0.66, Ring: 0.74, Pinky: 0.82 }, k2: 1.3, k3: 0.85, spread: { Index: -0.09, Middle: -0.03, Ring: 0.05, Pinky: 0.1 },
        /* Dec 10 (Jacob: spider legs): a deeper curl and the fingers drawn closer together than pass 4, so the hand reads relaxed from the front */
        /* pass 4: a deeper resting cascade (a relaxed hand is never flat), the fingers drawn slightly together (the pass-3 fan read as splayed), and
           the thumb folded in toward the index (thumb z: - tucks, + sticks out; measured) */
        thumb: [-0.3, 0, -0.85], thumb2: -0.25, thumb3: -0.2, phase: { Index: 0.2, Middle: 1.1, Ring: 2.0, Pinky: 2.8 } }
      : { curl: { Index: 0.3, Middle: 0.33, Ring: 0.36, Pinky: 0.39 }, k2: 1.1, k3: 0.7, spread: { Index: 0.06, Middle: 0.02, Ring: -0.03, Pinky: -0.08 },
        thumb: [-0.25, 0, -0.5], thumb2: -0.12, thumb3: -0.1, phase: { Index: 0.2, Middle: 1.1, Ring: 2.0, Pinky: 2.8 } };
    function relaxHands(k, t) {
      for (const [P, m] of [["Left", 1], ["Right", -1]]) {
        if (!by[P + "HandIndex1"]) continue;
        const LS = LIFE[m > 0 ? "L" : "R"];
        for (const f of ["Index", "Middle", "Ring", "Pinky"]) {
          const a = Math.max(0, RELAX.curl[f] + 0.04 * Math.sin(t * 0.41 + RELAX.phase[f] + (m < 0 ? 1.7 : 0)) + LS.dc * (f === "Index" ? 0.8 : 1) * (RELAX.dc != null ? RELAX.dc : 1)) * k;
          rot(by[P + "Hand" + f + "1"], 0, RELAX.spread[f] * m * k, -a * m); /* -z curls toward the palm (measured) */
          rot(by[P + "Hand" + f + "2"], 0, 0, -a * RELAX.k2 * m);
          rot(by[P + "Hand" + f + "3"], 0, 0, -a * RELAX.k3 * m);
        }
        /* pass 4: the right thumb's curl axis is not the mirror of the left on this mesh. Mirroring the left thumb's z (-0.85) sent it
           forward like a hitchhiker. thumbRz gives the right thumb its own z (its local z: + folds it back toward the cuff, measured). */
        const th = RELAX.thumb, d = 0.03 * Math.sin(t * 0.37 + (m < 0 ? 2.1 : 0.4));
        const tz = (m < 0 && RELAX.thumbRz != null) ? RELAX.thumbRz : (th[2] + d + LS.th) * m;
        rot(by[P + "HandThumb1"], th[0] * k, th[1] * m * k, (tz + (m < 0 && RELAX.thumbRz != null ? d + LS.th : 0)) * k);
        rot(by[P + "HandThumb2"], 0, 0, RELAX.thumb2 * m * k);
        rot(by[P + "HandThumb3"], 0, 0, RELAX.thumb3 * m * k);
      }
    }
    /* Universe gesture (Dec 13, Jacob: the raised hand read relaxed): the right hand opens, palm toward THE UNIVERSE screen. The fingers
       un-curl from the resting cascade and fan a little, the thumb comes out, and the hand rolls so the true palm normal (PALM.R) faces
       the screen. Weighted by the gesture (eases in and out with it); nothing else in the pose changes. */
    const OPEN_FAN = { Index: 0.12, Middle: 0.04, Ring: -0.05, Pinky: -0.13 };
    function openPalm(w, t) {
      const H = by.RightHand; if (!H || !by.RightHandIndex1) return;
      for (const f of ["Index", "Middle", "Ring", "Pinky"]) {
        const a = Math.max(0, RELAX.curl[f]) ;
        /* undo the resting curl (right side: relaxHands rotated +a about z) and open slightly past straight, then fan */
        rot(by["RightHand" + f + "1"], 0, -OPEN_FAN[f] * w, (-a - 0.06) * w);
        rot(by["RightHand" + f + "2"], 0, 0, (-a * RELAX.k2 - 0.03) * w);
        rot(by["RightHand" + f + "3"], 0, 0, (-a * RELAX.k3) * w);
      }
      rot(by.RightHandThumb1, 0.1 * w, 0, -0.35 * w);
      if (by.RightHandThumb2) rot(by.RightHandThumb2, 0, 0, 0.12 * w);
      const u = typeof uniTarget === "function" ? uniTarget(new THREE.Vector3()) : null; if (!u) return;
      H.updateWorldMatrix(true, false);
      const hq = H.getWorldQuaternion(new THREE.Quaternion()), hp = H.getWorldPosition(new THREE.Vector3());
      const fdir = new THREE.Vector3(0, 1, 0).applyQuaternion(hq);
      const want = u.clone().sub(hp); want.addScaledVector(fdir, -want.dot(fdir));
      const cur = PALM.R.clone().applyQuaternion(hq); cur.addScaledVector(fdir, -cur.dot(fdir));
      if (want.lengthSq() > 1e-8 && cur.lengthSq() > 1e-8) turnBoneWorld(H, cur.normalize(), want.normalize(), w);
    }
    function plantWorld(side, out) {
      const p = ST.plant[side]; if (!p) return null;
      const Q = sage.getWorldQuaternion(_iq[0]);
      return out.set(p[0], p[1], p[2]).applyQuaternion(Q).add(sage.position);
    }
    function capturePlants() {
      /* Hip-width (~0.24 m), one foot a little forward. Y keeps the clip's ankle height so the soles stay on the floor. */
      sage.updateMatrixWorld(true);
      const Q = sage.getWorldQuaternion(_iq[0]).clone(), inv = Q.clone().invert();
      const hip = by.Hips.getWorldPosition(_iv[0]);
      const yL = by.LeftFoot ? by.LeftFoot.getWorldPosition(_iv[1]).y : 0.185;
      const yR = by.RightFoot ? by.RightFoot.getWorldPosition(_iv[2]).y : 0.185;
      ST.footY = 0.188; /* measured Stand_Wait ankle height: keeps the soles on the floor */
      ST.hipY = hip.y;
      /* plants in the wrapper frame, centred on her current hip XZ */
      const mid = _iv[3].copy(hip).sub(sage.position).applyQuaternion(inv);
      ST.plant.L = [mid.x + 0.115, ST.footY, mid.z + 0.07];  /* her left, slightly forward (free leg when weight is on the right) */
      ST.plant.R = [mid.x - 0.115, ST.footY, mid.z - 0.03]; /* her right, slightly back (default support) */
      ST.ready = true;
    }
    /* ================= Walk cycle (round 3, 2026-12-09) =================
       She has no walking clip, so the walk is procedural and driven by her real travel along the physics path (no fixed loop):
       - a gait phase advances with distance walked (stride matched to speed), with turning (small steps when she turns in place), and with a
         settle step after she stops, so her feet always finish side by side;
       - each foot is PLANTED in world space while it carries her (it cannot slide), and swings from where it lifted to where it will land
         (predicted from her velocity), with a lift, a toe-off and a heel-strike;
       - two-bone leg IK (hip, knee, ankle) reaches each foot; the hips drop just enough that the far foot is reachable (no straight-leg pop),
         plus a small bob, a sway over the support foot, a pelvis turn and a drop of the free hip; the spine counters the pelvis;
       - the arms counter-swing (opposite arm to leg), small enough to stay off the armour (the body guard still runs after this).
       It is on while she is on her feet (standing, writing, shelving, the walk to the seat) and fades out under Sit_Down / Stand_Up.
       ?walk=0 restores the old glide. window.__CKW_SAGE3D.gait() reports it. */
    const GT = { w: 0, init: false, ph: 0.95, last: new THREE.Vector3(), vel: new THREE.Vector3(), yawPrev: 0, yawRate: 0, m: 0, hipDrop: 0,
      ankH: 0.188, feet: { L: { p: new THREE.Vector3(), from: new THREE.Vector3(), yaw: 0, fromYaw: 0, sw: false, s: 0 }, R: { p: new THREE.Vector3(), from: new THREE.Vector3(), yaw: 0, fromYaw: 0, sw: false, s: 0 } },
      S: 0.3, speed: 0, settle: false, steps: 0, slide: 0, sink: 0, log: null };
    const GAIT_OFF = flags.walk === "0" || FLOAT_ON; /* floating replaces the walk cycle (?walk=1 brings it back) */
    const SWING = 0.42, LIFT = 0.07, HALF_W = 0.105, FOOT_V = [0.10, -0.12]; /* ankle-to-toe (forward, down), measured from the clip */
    const _gv = Array.from({ length: 10 }, () => new THREE.Vector3()), _gq = [new THREE.Quaternion(), new THREE.Quaternion()];
    const UPV = new THREE.Vector3(0, 1, 0);
    const swingStart = (side) => (side === "L" ? 0 : 0.5);
    function inSwing(side, ph) { const a = swingStart(side); const u = ph - a; return u >= 0 && u < SWING ? u / SWING : -1; }
    function rotWorld(b, axis, ang) { /* rotate bone b about a world axis */
      if (!b || Math.abs(ang) < 1e-5) return;
      _gq[0].setFromAxisAngle(axis, ang); b.getWorldQuaternion(_gq[1]); b.parent.getWorldQuaternion(_iq[2]);
      b.quaternion.copy(_iq[2].invert().multiply(_gq[0]).multiply(_gq[1])); b.updateWorldMatrix(false, true);
    }
    function moveHipsWorld(off) {
      const hip = by.Hips; hip.updateWorldMatrix(true, false);
      const p = hip.getWorldPosition(_gv[9]).add(off);
      if (hip.parent) { hip.parent.worldToLocal(p); hip.position.copy(p); } else hip.position.add(off);
      hip.updateWorldMatrix(false, true);
    }
    /* where a foot rests relative to her body: hip-width, its own side, a little ahead when walking */
    function homeSpot(side, P, fwd, left, lead, out) {
      return out.copy(P).addScaledVector(left, side === "L" ? HALF_W : -HALF_W).addScaledVector(fwd, lead);
    }
    function gait(dt, mode) {
      const want = !GAIT_OFF && !reduce.matches && (mode === "standing" || mode === "writing" || mode === "shelve" || mode === "sit_turn") && by.LeftUpLeg && by.RightUpLeg ? 1 : 0;
      GT.w += Math.max(-dt * 4, Math.min(dt * 2.5, want - GT.w));
      const P = _gv[0].set(sage.position.x, 0, sage.position.z);
      if (GT.w < 0.003) { GT.init = false; GT.w = want ? GT.w : 0; GT.last.copy(P); GT.m = 0; return; }
      const k = GT.w * GT.w * (3 - 2 * GT.w);
      sage.updateMatrixWorld(true);
      const Q = sage.getWorldQuaternion(_iq[0]).clone();
      const fwd = _gv[1].set(0, 0, 1).applyQuaternion(Q); fwd.y = 0; fwd.normalize();
      const left = _gv[2].set(1, 0, 0).applyQuaternion(Q); left.y = 0; left.normalize();
      const by_ = yaw;
      if (!GT.init) {
        /* start from wherever the clip has her feet (after Stand_Up or on load): no pop */
        for (const side of ["L", "R"]) {
          const F = by[(side === "L" ? "Left" : "Right") + "Foot"], f = GT.feet[side];
          F.getWorldPosition(f.p); f.yaw = by_; f.sw = false; f.s = 0;
        }
        GT.ankH = THREE.MathUtils.clamp(((GT.feet.L.p.y + GT.feet.R.p.y) / 2) - sage.position.y, 0.14, 0.23);
        GT.feet.L.p.y = GT.feet.R.p.y = GT.ankH;
        GT.last.copy(P); GT.vel.set(0, 0, 0); GT.yawPrev = by_; GT.ph = 0.95; GT.init = true; GT.hipDrop = 0;
      }
      /* her real travel this frame (director + physics), smoothed */
      const dP = _gv[3].copy(P).sub(GT.last); GT.last.copy(P);
      if (dt > 0) { const inst = dP.clone().divideScalar(Math.max(dt, 1e-3)); if (inst.length() > 4) inst.setLength(4); GT.vel.lerp(inst, Math.min(1, dt * 8)); }
      let dy = by_ - GT.yawPrev; while (dy > Math.PI) dy -= 2 * Math.PI; while (dy < -Math.PI) dy += 2 * Math.PI; GT.yawPrev = by_;
      GT.yawRate += ((dt > 0 ? dy / dt : 0) - GT.yawRate) * Math.min(1, dt * 8);
      const speed = GT.vel.length(); GT.speed = speed;
      /* step length grows with speed (about 1.8 steps/s at 1 m/s); turning in place takes short steps */
      const S = THREE.MathUtils.clamp(0.26 + 0.3 * speed, 0.26, 0.6); GT.S = S;
      const turnDist = Math.abs(dy) * 0.3;
      let adv = (dP.length() + turnDist) / (2 * S);
      /* settle: after she stops, finish the step in flight and bring the trailing foot alongside */
      const err = (side) => { const h = homeSpot(side, P, fwd, left, 0, _gv[4]); const f = GT.feet[side]; return Math.hypot(f.p.x - h.x, f.p.z - h.z); };
      const swingingNow = inSwing("L", GT.ph) >= 0 || inSwing("R", GT.ph) >= 0;
      const unsettled = err("L") > 0.07 || err("R") > 0.07 || Math.abs(angDiff(GT.feet.L.yaw, by_)) > 0.35 || Math.abs(angDiff(GT.feet.R.yaw, by_)) > 0.35;
      GT.settle = speed < 0.08 && Math.abs(GT.yawRate) < 0.25 && (swingingNow || unsettled);
      if (GT.settle) adv = Math.max(adv, dt * 1.5);
      else if (speed < 0.08 && Math.abs(GT.yawRate) < 0.25 && !swingingNow) adv = 0; /* standing: hold the double-support pose */
      const ph0 = GT.ph; GT.ph = (GT.ph + adv) % 1;
      GT.m += ((THREE.MathUtils.clamp(speed / 0.45, 0, 1)) - GT.m) * Math.min(1, dt * 4); /* how much of the walking body motion to show */
      const tSwingLeft = (side) => { const s = inSwing(side, GT.ph); return s < 0 ? 0 : (1 - s) * SWING * 2 * S; }; /* distance left in this swing */
      const vdir = speed > 0.05 ? _gv[5].copy(GT.vel).setY(0).normalize() : _gv[5].set(0, 0, 0);
      /* feet: lift, carry, land */
      let swingY = 0, swingSide = null, swingS = 0;
      for (const side of ["L", "R"]) {
        const f = GT.feet[side], s = inSwing(side, GT.ph);
        if (s >= 0 && !f.sw) { f.sw = true; f.from.copy(f.p); f.fromYaw = f.yaw; f.land = null; GT.steps++; }
        if (f.sw) {
          const sNow = s >= 0 ? s : 1;
          const lead = THREE.MathUtils.clamp(speed / 0.5, 0, 1) * 0.5 * S;
          const raw = homeSpot(side, P, fwd, left, lead, _gv[6]).addScaledVector(vdir, tSwingLeft(side));
          /* the landing spot is predicted from her velocity; it is smoothed so a turn in the path (a waypoint) never makes the foot jump */
          if (!f.land) f.land = raw.clone(); else f.land.lerp(raw, Math.min(1, dt * 10));
          const land = f.land;
          const e = 0.5 - 0.5 * Math.cos(Math.PI * sNow); /* sine ease: no jerk at lift-off or touch-down */
          const nx = f.from.x + (land.x - f.from.x) * e, nz = f.from.z + (land.z - f.from.z) * e;
          { const mx = nx - f.p.x, mz = nz - f.p.z, ml = Math.hypot(mx, mz), cap = 3.6 * dt; /* a foot never moves faster than a real swing */
            if (ml > cap && s >= 0) { f.p.x += mx / ml * cap; f.p.z += mz / ml * cap; } else { f.p.x = nx; f.p.z = nz; } }
          const span = Math.hypot(land.x - f.from.x, land.z - f.from.z);
          f.p.y = GT.ankH + Math.sin(Math.PI * Math.pow(sNow, 0.85)) * Math.min(LIFT, 0.025 + span * 0.25);
          f.yaw = f.fromYaw + angDiff(by_, f.fromYaw) * e;
          swingY = f.p.y - GT.ankH; swingSide = side; swingS = sNow;
          if (s < 0) { f.sw = false; f.p.y = GT.ankH; }
        }
      }
      /* toe-off (heel rises as the foot trails) and heel-strike (toes up as it lands): pitch about the foot's own lateral axis */
      const pitch = { L: 0, R: 0 }, heelUp = { L: 0, R: 0 };
      for (const side of ["L", "R"]) {
        const f = GT.feet[side], s = inSwing(side, GT.ph);
        const rel = (f.p.x - P.x) * fwd.x + (f.p.z - P.z) * fwd.z; /* + ahead of her, - behind */
        if (s < 0) { const behind = THREE.MathUtils.clamp((-rel - 0.12 * S) / (0.45 * S), 0, 1); const a = 0.42 * behind * behind * GT.m; pitch[side] = a; heelUp[side] = 0.13 * Math.sin(a); }
        else if (s < 0.35) { const a = 0.42 * Math.pow(1 - s / 0.35, 1.5) * GT.m; pitch[side] = a; heelUp[side] = 0.13 * Math.sin(a); }
        else if (s > 0.7) pitch[side] = -0.22 * ((s - 0.7) / 0.3) * GT.m;
      }
      /* ---- hips ---- */
      const hipW = by.Hips.getWorldPosition(_gv[7]);
      const legL = (side) => { const P_ = side === "L" ? "Left" : "Right"; const a = by[P_ + "UpLeg"].getWorldPosition(_gv[8]), b = by[P_ + "Leg"].getWorldPosition(_gv[9]); const l1 = a.distanceTo(b); const c = by[P_ + "Foot"].getWorldPosition(_gv[9]); return l1 + by[P_ + "Leg"].getWorldPosition(_gv[8]).distanceTo(c); };
      let drop = 0;
      for (const side of ["L", "R"]) {
        const P_ = side === "L" ? "Left" : "Right", hj = by[P_ + "UpLeg"].getWorldPosition(_gv[8]), f = GT.feet[side];
        const L = legL(side) * 0.975, hx = Math.hypot(f.p.x - hj.x, f.p.z - hj.z), ty = f.p.y + heelUp[side];
        const maxY = ty + Math.sqrt(Math.max(0, L * L - hx * hx));
        drop = Math.max(drop, hj.y - maxY);
      }
      GT.hipDrop += (drop - GT.hipDrop) * Math.min(1, dt * (drop > GT.hipDrop ? 14 : 5));
      const stanceSide = swingSide === "L" ? "R" : swingSide === "R" ? "L" : null;
      const bob = GT.m * (0.018 * Math.sin(Math.PI * swingS) * (swingSide ? 1 : 0) - 0.01);
      const sway = GT.m * (stanceSide ? (stanceSide === "L" ? 1 : -1) * 0.022 * Math.sin(Math.PI * swingS) : 0);
      const off = _gv[8].set(0, (bob - Math.max(0, GT.hipDrop)) * k, 0).addScaledVector(left, sway * k);
      moveHipsWorld(off);
      /* pelvis turns with the forward leg, the free hip drops a little; the spine takes most of it back so the shoulders counter-rotate */
      const relL = (GT.feet.L.p.x - P.x) * fwd.x + (GT.feet.L.p.z - P.z) * fwd.z, relR = (GT.feet.R.p.x - P.x) * fwd.x + (GT.feet.R.p.z - P.z) * fwd.z;
      const lead = THREE.MathUtils.clamp((relL - relR) / (2 * S), -1, 1) * GT.m;
      const pelvisYaw = -0.13 * lead * k, roll = (swingSide ? (swingSide === "L" ? -1 : 1) * 0.045 * Math.sin(Math.PI * swingS) : 0) * GT.m * k;
      rotWorld(by.Hips, UPV, pelvisYaw); rotWorld(by.Hips, fwd, roll);
      if (by.Spine) { rotWorld(by.Spine, UPV, -pelvisYaw * 0.8); rotWorld(by.Spine, fwd, -roll * 0.8); }
      if (by.Spine2) rotWorld(by.Spine2, UPV, -pelvisYaw * 0.6);
      /* forward lean into the walk */
      if (by.Spine) rotWorld(by.Spine, left, 0.05 * GT.m * k);
      sage.updateMatrixWorld(true);
      /* ---- legs: IK to the feet ---- */
      for (const side of ["L", "R"]) {
        const P_ = side === "L" ? "Left" : "Right", f = GT.feet[side];
        const fy = f.yaw, ff = _gv[4].set(Math.sin(fy), 0, Math.cos(fy));
        /* the foot rolls about its toe (toe-off) or heel (heel-strike): the ankle moves so that pivot stays put, so a planted toe never slides */
        const a = pitch[side], ca = Math.cos(a), sa = Math.sin(a), tgt = _gv[3].copy(f.p);
        if (a > 0) { /* toe-off: rotate the ankle about the toe */
          const fx = FOOT_V[0], fyv = FOOT_V[1]; /* toe relative to ankle at rest; after pitching the foot down by a: */
          const rx = fx * ca + fyv * sa, ry = -fx * sa + fyv * ca;
          tgt.addScaledVector(ff, fx - rx); tgt.y += fyv - ry;
        } else if (a < 0) tgt.y += -a * 0.05; /* heel-strike: toes up, the heel leads down */
        const pole = _gv[5].copy(ff).addScaledVector(left, side === "L" ? 0.12 : -0.12);
        ST.err[side] = ikTwoBone(by[P_ + "UpLeg"], by[P_ + "Leg"], by[P_ + "Foot"], tgt, pole, k);
        const Foot = by[P_ + "Foot"], Toe = by[P_ + "ToeBase"];
        if (Foot && Toe) {
          sage.updateMatrixWorld(true);
          const fp = Foot.getWorldPosition(_gv[6]), tp = Toe.getWorldPosition(_gv[7]);
          const cur = _gv[8].copy(tp).sub(fp);
          /* the measured clip toe offset (down and forward), turned to the foot's own heading, then pitched */
          const wantV = _gv[9].copy(ff).multiplyScalar(0.10); wantV.y = -0.12;
          const lat = _gv[5].crossVectors(UPV, ff).normalize(); wantV.applyAxisAngle(lat, pitch[side]);
          if (cur.lengthSq() > 1e-8) turnBoneWorld(Foot, cur, wantV, k);
        }
      }
      /* ---- arms: counter-swing (left arm with the right leg) ---- */
      const asw = 0.2 * lead * k;
      for (const side of ["L", "R"]) {
        const P_ = side === "L" ? "Left" : "Right", sgn = side === "L" ? -1 : 1; /* left arm forward when the right leg is forward */
        const a = asw * sgn; /* + = forward */
        if (by[P_ + "Arm"]) rotWorld(by[P_ + "Arm"], left, -a);
        if (by[P_ + "ForeArm"]) rotWorld(by[P_ + "ForeArm"], left, -Math.max(0, a) * 0.6 - 0.06 * GT.m * k);
      }
      /* QA: planted-foot slide and sink (world, per frame) */
      if (GT.log) GT.log.push([+GT.ph.toFixed(3), +speed.toFixed(2), +GT.feet.L.p.x.toFixed(3), +GT.feet.L.p.z.toFixed(3), +GT.feet.R.p.x.toFixed(3), +GT.feet.R.p.z.toFixed(3), +(ST.err.L || 0).toFixed(3), +(ST.err.R || 0).toFixed(3), +GT.hipDrop.toFixed(3)]);
    }
    /* Floating pose (2026-12-13). Layered on top of the idle clip with world-axis rotations, weighted by FLOAT.w (eased), so it blends
       in and out with no pop. Signs: about her left axis, + tips a bone's tip forward for an upward bone (spine) and backward for a downward
       bone (thigh / shin), and points the toes down for the foot. Nothing here touches the gloves, cuffs or armour meshes: they ride their bones. */
    /* tunables for the purposeful float (exposed on __CKW_SAGE3D.floatPose for review captures) */
    const _fv = Array.from({ length: 6 }, () => new THREE.Vector3()), _fq = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Quaternion()];
    function aimBone(b, child, dirW, w) { /* swing bone b (about its own origin) so the vector to its child points along the world direction dirW, by weight w */
      if (!b || !child || w < 1e-4) return;
      b.updateWorldMatrix(true, false); child.updateWorldMatrix(true, false);
      const cur = _fv[5].copy(child.getWorldPosition(_fv[4])).sub(b.getWorldPosition(_fv[3])); if (cur.lengthSq() < 1e-8) return; cur.normalize();
      _fq[0].setFromUnitVectors(cur, dirW); _fq[1].identity().slerp(_fq[0], Math.min(1, w));
      b.getWorldQuaternion(_fq[2]); b.parent.getWorldQuaternion(_fq[3]);
      b.quaternion.copy(_fq[3].invert().multiply(_fq[1]).multiply(_fq[2])); b.updateWorldMatrix(false, true);
    }
    function floatPose(dt, mode, t) {
      const kw = FLOAT.w; if (kw < 0.003 || !by.Hips) return;
      const k = kw * kw * (3 - 2 * kw);
      sage.updateMatrixWorld(true);
      const Q = sage.getWorldQuaternion(_iq[0]).clone();
      const left = _gv[2].set(1, 0, 0).applyQuaternion(Q); left.y = 0; left.normalize();
      const fwd = _gv[1].set(0, 0, 1).applyQuaternion(Q); fwd.y = 0; fwd.normalize();
      const glide = THREE.MathUtils.clamp(FLOAT.speed / 0.8, 0, 1);
      const sway = Math.sin(t * 1.3), sway2 = Math.sin(t * 0.9 + 1.1);
      /* a small glide lean along her travel (more when she moves faster), the chest stays open */
      if (by.Spine) rotWorld(by.Spine, left, (0.05 + 0.07 * glide) * k);
      if (by.Spine2) rotWorld(by.Spine2, left, -0.03 * k);
      /* 2026-12-13 purposeful float: aim each bone along a target direction (her own frame: left / up / forward), weighted by k, so the pose
         reads the same whatever the idle clip did. Legs together (thighs adducted so the knees nearly touch, shins trailing a little behind with
         the toes pointed, the two feet a hair out of step); arms folded over the waist, the right forearm riding just in front of the left. */
      const up = _fv[0].set(0, 1, 0);
      const dir = (o, x, y, z) => _fv[1 + o].set(0, 0, 0).addScaledVector(left, x).addScaledVector(up, y).addScaledVector(fwd, z).normalize();
      const drift = 0.02 * Math.sin(t * 1.1);
      for (const side of ["L", "R"]) {
        const P_ = side === "L" ? "Left" : "Right", sg = side === "L" ? 1 : -1;
        const thigh = dir(0, -sg * FLOAT_POSE.thighIn, -1, -FLOAT_POSE.thighBack - (side === "R" ? 0.03 : 0));
        aimBone(by[P_ + "UpLeg"], by[P_ + "Leg"], thigh, k);
        const shin = dir(0, -sg * FLOAT_POSE.shinIn, -1, -(side === "L" ? FLOAT_POSE.shinBackL : FLOAT_POSE.shinBackR) - drift);
        aimBone(by[P_ + "Leg"], by[P_ + "Foot"], shin, k);
        const toe = dir(0, -sg * FLOAT_POSE.shinIn * 0.5, -1, -(side === "L" ? FLOAT_POSE.shinBackL : FLOAT_POSE.shinBackR) * 0.35);
        aimBone(by[P_ + "Foot"], by[P_ + "ToeBase"] || by[P_ + "Toe_End"], toe, k);
      }
      /* arms: crossed over the waist at rest; lowered, relaxed at her sides, while she speaks or uses an item (ARMS.w eases 0..1) */
      const aw = ARMS_DOWN_ON ? ARMS.w : 0, sp = aw > 0.01 ? ARMS.speak : 0;
      const mix = (a, b) => a + (b - a) * aw;
      for (const side of ["L", "R"]) { /* arms folded: upper arms hang a touch forward, forearms cross the waist (right one in front) */
        const P_ = side === "L" ? "Left" : "Right", sg = side === "L" ? 1 : -1, front = side === "R" ? 1 : 0;
        /* speaking emotes (priority 1): small, unhurried hand gestures, the right hand a little more, like a calm holy knight explaining */
        const g1 = sp * (0.07 * Math.sin(t * 1.7 + (side === "R" ? 0.9 : 2.6)) + 0.03 * Math.sin(t * 3.1 + (side === "R" ? 2.0 : 0.4)));
        const g2 = sp * 0.05 * Math.sin(t * 2.2 + (side === "R" ? 1.4 : 3.3)) * (side === "R" ? 1 : 0.6);
        const gOut = sp * 0.025 * Math.sin(t * 1.3 + (side === "R" ? 0.3 : 2.2));
        const upper = dir(0, sg * mix(FLOAT_POSE.upperOut, ARMS_DOWN.upperOut + gOut), -1, mix(FLOAT_POSE.upperFwd + 0.12 * front + 0.02 * sway, ARMS_DOWN.upperFwd + g1 * 0.6));
        aimBone(by[P_ + "Arm"], by[P_ + "ForeArm"], upper, k);
        const fore = dir(0, sg * mix(-sg * sg * FLOAT_POSE.foreAcross, ARMS_DOWN.foreOut + g2), mix(FLOAT_POSE.foreUp + 0.03 * sway2, -1), mix(FLOAT_POSE.foreFwd + 0.30 * front, ARMS_DOWN.foreFwd + g1));
        aimBone(by[P_ + "ForeArm"], by[P_ + "Hand"], fore, k);
      }
      /* (2) shelf consult: a deliberate reach toward the case, in time with the book sliding out and glowing */
      if (GESTURE_ON && REACH.w > 0.01 && D.mode === "shelve") {
        const rw = k * REACH.w;
        const upper = dir(0, -0.10, -0.42, 0.90);
        aimBone(by.RightArm, by.RightForeArm, upper, rw);
        const fore = dir(0, 0.16, 0.06, 0.99);
        aimBone(by.RightForeArm, by.RightHand, fore, rw);
        aimBone(by.RightHand, by.RightHandMiddle1, dir(0, 0.10, 0.0, 1.0), rw * 0.8);
      }
      /* (1) universe gesture: the right arm comes up and forward, open hand toward the screen */
      if (GESTURE_ON && UNI.w > 0.01) {
        const uw = k * UNI.w * (1 - REACH.w);
        const upper = dir(0, -0.42, -0.40, 0.81);
        aimBone(by.RightArm, by.RightForeArm, upper, uw);
        const fore = dir(0, -0.30, 0.16, 0.94);
        aimBone(by.RightForeArm, by.RightHand, fore, uw);
        aimBone(by.RightHand, by.RightHandMiddle1, dir(0, 0.06, 0.62, 0.78), uw * 0.9); /* Dec 13: fingers up-forward so the open palm faces the screen */
      }
      sage.updateMatrixWorld(true);
    }
    function angDiff(a, b) { let d = a - b; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; return d; }
    function applyStance(dt, standing, moving, w, br) {
      if (STANCE_OLD || T.off) return 0;
      const on = standing && !moving ? 1 : 0;
      /* ease in only once she is actually standing, never during sit/stand clips */
      const kStance = on * w * T.stand * (1 - FLOAT.w); /* floating: the feet leave the floor, so no floor plants */
      if (FLOAT.w > 0.02) ST.ready = false; /* re-plant where she lands */
      if (kStance < 0.02) { ST.ready = false; return 0; }
      if (!ST.ready || !ST.plant.L) capturePlants();
      ST.next -= dt;
      if (ST.next <= 0) { ST.side = -ST.side; ST.next = 8 + Math.random() * 7; }
      ST.v += (ST.side - ST.v) * Math.min(1, dt * 0.7); /* ~1.5–2 s ease from one leg to the other */
      const v = ST.v, k = kStance;
      if (!by.Hips) return k;
      sage.updateMatrixWorld(true);
      const Q = sage.getWorldQuaternion(_iq[0]).clone();
      /* hips drift over the support foot and rise a little so that leg can almost straighten; a breath still lifts a few mm */
      const hip = by.Hips;
      /* world-space drift, written back into the hips' parent frame so it does not accumulate or skew */
      _iv[8].set(-0.07 * v, -0.004 + 0.003 * br, -0.012 * v).applyQuaternion(Q).multiplyScalar(k);
      hip.updateWorldMatrix(true, false);
      hip.getWorldPosition(_iv[0]).add(_iv[8]);
      if (hip.parent) { hip.parent.worldToLocal(_iv[0]); hip.position.copy(_iv[0]); }
      else { hip.position.add(_iv[8]); }
      /* contrapposto: support hip a little higher, opposite shoulder a little higher, spine counters so the head stays level */
      rot(hip, 0.02 * v * k, 0, 0.09 * v * k);
      rot(by.Spine, -0.012 * v * k, 0, -0.05 * v * k);
      rot(by.Spine1, 0, 0, -0.03 * v * k);
      rot(by.Spine2, 0, 0, -0.02 * v * k);
      rot(by.LeftShoulder, 0, 0, 0.07 * v * k);
      rot(by.RightShoulder, 0, 0, 0.07 * v * k);
      sage.updateMatrixWorld(true);
      /* legs: plant both feet; the free knee is allowed a little more bend because the hip is off that side */
      for (const side of ["L", "R"]) {
        const P = side === "L" ? "Left" : "Right";
        const tgt = plantWorld(side, _iv[0]); if (!tgt) continue;
        const pole = _iv[8].set(side === "L" ? 0.35 : -0.35, 0, 1).applyQuaternion(Q);
        ST.err[side] = ikTwoBone(by[P + "UpLeg"], by[P + "Leg"], by[P + "Foot"], tgt, pole, k);
        /* keep the sole flat: point the foot-to-toe vector down-forward along the plant, not into the floor */
        const Foot = by[P + "Foot"], Toe = by[P + "ToeBase"];
        if (Foot && Toe) {
          sage.updateMatrixWorld(true);
          const fp = Foot.getWorldPosition(_iv[1]), tp = Toe.getWorldPosition(_iv[2]);
          const cur = _iv[3].copy(tp).sub(fp);
          const want = _iv[4].set(0, -0.12, 0.10).applyQuaternion(Q); /* down and forward, matching the measured clip toe offset */
          if (cur.lengthSq() > 1e-8 && want.lengthSq() > 1e-8) turnBoneWorld(Foot, cur, want, k);
        }
      }
      return k;
    }
    return {
      GT, T, by, solveArms, RELAX, HOLDIK, HANG, LIFE, ST, STANCE_OLD, GUARD, MH, SR, boneAngles, HOLD, WN, PALM,
      restore() { if (saved) { for (const [b, q] of base) b.quaternion.copy(q); for (const [b, p] of basePos) b.position.copy(p); } },
      apply(dt, mode) {
        for (const b of used) { if (!base.has(b)) base.set(b, new THREE.Quaternion()); base.get(b).copy(b.quaternion); }
        for (const k of ["Hips"]) if (by[k]) { if (!basePos.has(by[k])) basePos.set(by[k], new THREE.Vector3()); basePos.get(by[k]).copy(by[k].position); }
        saved = true;
        if (T.off) return;
        const standing = mode === "standing" || mode === "writing" || mode === "shelve", seated = mode === "seated", moving = mode === "sitting" || mode === "rising" || mode === "sit_turn";
        const mocapIdle = usingMocapIdle();
        T.stand += ((standing ? 1 : 0) - T.stand) * Math.min(1, dt * 1.5);
        T.w += ((moving ? 0.3 : 1) - T.w) * Math.min(1, dt * 3);
        const t = tAll, w = T.w, st = T.stand;
        /* breathing ~14/min: chest rises, shoulders lift a hair. Skip when a mocap idle already carries breath and weight. */
        const br = Math.sin(t * 1.47) * w;
        if (!mocapIdle) {
          rot(by.Spine1, -0.010 * br, 0, 0); rot(by.Spine2, -0.014 * br, 0, 0);
          rot(by.LeftShoulder, 0, 0, 0.012 * br); rot(by.RightShoulder, 0, 0, -0.012 * br);
        }
        /* weight shift: the old path is a slow continuous hip roll; the natural stance (applyStance) plants the feet and eases weight every 8–15 s */
        shiftPh += dt * (0.55 + 0.15 * Math.sin(t * 0.13));
        const sh = (!mocapIdle && STANCE_OLD) ? Math.sin(shiftPh * 0.5) * st * w : 0;
        if (!mocapIdle && STANCE_OLD) { rot(by.Hips, 0, 0.03 * sh, 0.035 * sh); rot(by.Spine, 0, 0, -0.022 * sh); rot(by.Spine1, 0, 0, -0.013 * sh); }
        /* an occasional slight head tilt (curious / attentive), not constant */
        nextTilt -= dt; if (nextTilt <= 0) { tiltGoal = Math.random() < 0.45 ? (Math.random() < 0.5 ? -1 : 1) * (0.05 + Math.random() * 0.06) : 0; nextTilt = 3 + Math.random() * 6; }
        tiltV += (tiltGoal - tiltV) * Math.min(1, dt * 1.6);
        /* softer hanging arms (old path only): the natural stance places the hands with the hang IK instead */
        const hs = Math.sin(t * 0.9) * 0.5 + Math.sin(t * 0.37 + 1) * 0.5;
        if (!mocapIdle && STANCE_OLD) {
          rot(by.LeftForeArm, (0.14 * st + 0.04 * hs) * w, 0, 0); rot(by.RightForeArm, (0.14 * st - 0.04 * hs) * w, 0, 0);
          rot(by.LeftHand, 0.05 * Math.sin(t * 0.7) * w, 0, 0.04 * hs * w); rot(by.RightHand, 0.05 * Math.sin(t * 0.8 + 2) * w, 0, -0.04 * hs * w);
        }
        /* the idle arm fix eases in and out (~0.5 s) with the clip instead of switching in one frame (it popped the hands ~20 cm when she
           turned to sit or stood up). It follows the clip, not the mode, so it stays on through the sit turn and blends out under Sit_Down. */
        { const goal = mocapIdle && (standing || mode === "sit_turn") ? 1 : 0; MH.p += Math.max(-dt * 2, Math.min(dt * 2, goal - MH.p)); MH.w = MH.p * MH.p * (3 - 2 * MH.p); }
        armLife(dt, t);
        if (MH.w > 0.002) fixMocapArms(br, MH.w);
        /* left fingers: a mild even curl here as a fallback (the natural hang applies a stronger cascade after the arm IK, so it is not wiped). */
        /* a stretch when she stands on her own: chest opens, shoulders roll back, arms ease outward */
        const sx = FW.stretch * w;
        if (sx > 0.001) { rot(by.Spine1, -0.10 * sx * T.ss, 0, 0); rot(by.Spine2, -0.09 * sx * T.ss, 0, 0); /* -x arches the back */
          rot(by.LeftArm, 0, 0, 0.30 * sx * T.sa); rot(by.RightArm, 0, 0.30 * sx * T.sa, 0); /* measured: these lift each arm out to the side */
          rot(by.LeftForeArm, 0.25 * sx, 0, 0); rot(by.RightForeArm, 0.25 * sx, 0, 0); }
        /* standing hold: old path clasps the hands in front of the waist; the natural stance hangs them relaxed at the upper thighs (this rig's arms are short).
           Yields to a stretch and to talking gestures. */
        if (!mocapIdle) applyStance(dt, standing, moving, w, br);
        const talking = !!(D && (D.talk || currentClip === "Talk_with_Hands_Open"));
        const useHang = !mocapIdle && !STANCE_OLD && !talking;
        if (useHang) { Object.assign(HOLDIK.L, HANG.L); Object.assign(HOLDIK.R, HANG.R); }
        else { Object.assign(HOLDIK.L, CLASSIC.L); Object.assign(HOLDIK.R, CLASSIC.R); }
        /* With the library idle available (live default), the old waist clasp stays off on every standing clip: before, any
           non-idle clip (talking) ramped the clasp to full and pulled both hands onto her stomach. Her hands now follow the clip
           (talk gestures, then back at her sides). ?clasp=1 restores the old behaviour for comparison. */
        const claspOff = /^Idle/.test(standingIdleClip()) && flags.clasp !== "1";
        { const goal = ((standing && !mocapIdle && !claspOff && flags.hold !== "0" && !HOLDIK.off && (STANCE_OLD || useHang)) ? 1 : 0) * (1 - Math.min(1, FW.stretch * 2)) * (talking && !STANCE_OLD ? 0 : 1);
          const step = HOLDIK.rate * dt;
          HOLDIK.p += Math.max(-step, Math.min(step, goal - HOLDIK.p)); HOLDIK.w = HOLDIK.p * HOLDIK.p * (3 - 2 * HOLDIK.p); }
        if (HOLDIK.w > 0.002) holdHands(HOLDIK.w, br); /* its own ramp, not the alive weight (that dips as soon as she turns to sit and would snap the hands) */
        /* Hands last, after the arm IK, so a wrist droop and finger curl are not overwritten. The right hand is a mitten (no finger bones). */
        const hk = (!STANCE_OLD && standing ? HOLDIK.w : 0) * w;
        if (hk > 0.01) {
          /* left wrist: a little palmar droop and a slow independent drift */
          rot(by.LeftHand, (0.08 + 0.045 * Math.sin(t * 0.47)) * hk, (0.04 * Math.sin(t * 0.29 + 0.6)) * hk, (0.05 + 0.03 * Math.sin(t * 0.37 + 1.3)) * hk);
          rot(by.RightForeArm, (0.05 * Math.sin(t * 0.39 + 0.4)) * hk, (0.04 * Math.sin(t * 0.25 + 1.2)) * hk, (0.035 * Math.sin(t * 0.31 + 2.0)) * hk);
          rot(by.RightHand, (0.16 + 0.05 * Math.sin(t * 0.43 + 1.1)) * hk, (-0.10 + 0.04 * Math.sin(t * 0.27)) * hk, (-0.07 + 0.035 * Math.sin(t * 0.35 + 0.7)) * hk);
        }
        /* Both hands relaxed: one pass, the right mirrored from the left (its finger bones are the left frames mirrored, so a left
           rotation (x, y, z) is (x, -y, -z) on the right). A resting hand's natural cascade: the knuckles bend a little, the middle
           joints more, the pinky curls most, the thumb lies alongside the index. Small slow per-finger drift so they never freeze.
           Seated, the hands rest on the thighs a bit more open. ?relax=0 compares (fingers straight at the bind pose). */
        if (FLOAT_ON) floatPose(dt, mode, t); else gait(dt, mode); /* floating replaces round 3: the walk (legs, hips, arm swing); before the hands and the body guard so they see it */
        if (flags.relax !== "0") relaxHands(seated ? 0.8 : 1, t);
        const openW = (GESTURE_ON && UNI.w > 0.01) ? UNI.w * FLOAT.w * FLOAT.w * (3 - 2 * FLOAT.w) * (1 - REACH.w) : 0;
        for (const k in T.tweak) { const v = T.tweak[k]; rot(by[k], v[0] || 0, v[1] || 0, v[2] || 0); }
        seatedRest(dt);
        wristNatural(false);
        if (openW > 0.01) openPalm(openW, t);
        if (GUARD && flags.guard !== "0") { GUARD.apply(dt); wristNatural(true); }
      },
      post() {
        if (T.off || !gazeBones) return;
        /* the face morphs are small on this low-poly head, so each expression also carries a matching head accent that reads at room distance:
           thinking = chin lifts a touch with a tilt, attentive = a small lean in, smile = a soft tilt */
        const f = FACE ? FACE.cur : null;
        const ax = f ? (-0.07 * f.think + 0.05 * f.attentive) : 0, az = f ? (0.07 * f.think + 0.035 * f.smile) : 0;
        rot(gazeBones.h, ax * T.w, 0, (tiltV + az) * T.w);
        /* speaking emotes (Jacob 2026-12-13 1:53 PM): while she answers, slow, small nods and head tilts, never mechanical */
        if (FLOAT_ON && ARMS_DOWN_ON && ARMS.speak > 0.01 && !reduce.matches) {
          const e = ARMS.speak * T.w, tt = tAll;
          rot(gazeBones.h, e * (0.035 * Math.sin(tt * 2.3) + 0.015 * Math.sin(tt * 4.1 + 0.7)), e * 0.03 * Math.sin(tt * 0.9), e * 0.045 * Math.sin(tt * 0.75 + 1.3));
        }
      }, /* after the gaze has saved its pose, so the tilt never accumulates */
      limit() { solveArms(); if (T.nolimit) return; for (const [k, s1, t1] of LIM) if (by[k]) clampBone(by[k], s1, t1); }
    };
  })();

  /* ================= Solid furniture: approximate collision volumes for the table and chair =================
     Table = an upright cylinder (round top, pedestal legs); chair = a seat block plus a back slab, both in the chair's own frame.
     The floating book is pushed out of them (or up onto the table top); a wing that would cut through them is tucked further in;
     when she stands on her own, her body is kept clear of them. Sitting down, getting up and the table-lean writing are the deliberate
     contacts, so her body is not pushed during those (the book and the wings still are). Approximate on purpose: bones, not the skin. */
  function makeColl() {
    if (!RIG || !D.tb || !D.ch) return null;
    const _m = new THREE.Matrix4(), _p = new THREE.Vector3(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _v = new THREE.Vector3(), _w = new THREE.Vector3();
    function frame(root) {
      root.updateMatrixWorld(true); root.getWorldPosition(_p); root.getWorldQuaternion(_q);
      const M = new THREE.Matrix4().compose(_p.clone(), _q.clone(), _s), inv = M.clone().invert(), box = new THREE.Box3(), b = new THREE.Box3();
      root.traverse((o) => { if (o.isMesh && o.geometry) { if (!o.geometry.boundingBox) o.geometry.computeBoundingBox(); b.copy(o.geometry.boundingBox).applyMatrix4(_m.multiplyMatrices(inv, o.matrixWorld)); box.union(b); } });
      return { M, inv, box };
    }
    const T = frame(D.tb), C = frame(D.ch);
    const tc = T.box.getCenter(new THREE.Vector3()).applyMatrix4(T.M);
    const table = { x: tc.x, z: tc.z, R: Math.max(T.box.max.x - T.box.min.x, T.box.max.z - T.box.min.z) / 2, top: T.box.max.y + T.M.elements[13] };
    /* chair: which end of its box is the back? the end away from the table */
    const tl = new THREE.Vector3(table.x, 0, table.z).applyMatrix4(C.inv), backZ = tl.z > 0 ? C.box.min.z : C.box.max.z, bs = tl.z > 0 ? 1 : -1;
    const SEAT_Y = 0.47;
    const seat = new THREE.Box3(new THREE.Vector3(C.box.min.x, 0, C.box.min.z), new THREE.Vector3(C.box.max.x, SEAT_Y, C.box.max.z));
    const back = new THREE.Box3(new THREE.Vector3(C.box.min.x, SEAT_Y, Math.min(backZ, backZ + bs * 0.09)), new THREE.Vector3(C.box.max.x, C.box.max.y, Math.max(backZ, backZ + bs * 0.09)));
    let chairInv = C.inv, chairM = C.M;
    const st = { on: flags.nocoll !== "1", wingT: 0, wingD: 0, bookD: 0, rootD: 0, hits: {} };
    /* deepest penetration of point p (world) with margin m; returns depth (<=0 = clear) and writes the way out to out (world, unit-ish * depth) */
    function boxPen(box, p, m, out, allowUp) {
      _v.copy(p).applyMatrix4(chairInv);
      const dx0 = _v.x - (box.min.x - m), dx1 = (box.max.x + m) - _v.x, dz0 = _v.z - (box.min.z - m), dz1 = (box.max.z + m) - _v.z, dy1 = (box.max.y + m) - _v.y, dy0 = _v.y - box.min.y;
      if (dx0 <= 0 || dx1 <= 0 || dz0 <= 0 || dz1 <= 0 || dy1 <= 0 || dy0 < 0) return 0;
      let d = dx0, dir = [-1, 0, 0];
      if (dx1 < d) { d = dx1; dir = [1, 0, 0]; } if (dz0 < d) { d = dz0; dir = [0, 0, -1]; } if (dz1 < d) { d = dz1; dir = [0, 0, 1]; }
      if (allowUp && dy1 < d) { d = dy1; dir = [0, 1, 0]; }
      out.set(dir[0], dir[1], dir[2]).transformDirection(chairM).multiplyScalar(d); return d;
    }
    function cylPen(p, m, out, allowUp) {
      const dx = p.x - table.x, dz = p.z - table.z, r = Math.hypot(dx, dz);
      if (p.y > table.top + m || r >= table.R + m) return 0;
      const dh = table.R + m - r, du = table.top + m - p.y;
      if (allowUp && du < dh) { out.set(0, du, 0); return du; }
      if (r < 1e-4) out.set(dh, 0, 0); else out.set(dx / r * dh, 0, dz / r * dh); return dh;
    }
    function pen(p, m, out, allowUp, which) {
      let best = 0; const o = _w;
      let d = cylPen(p, m, o, allowUp); if (d > best) { best = d; out.copy(o); which && (which.k = "table"); }
      d = boxPen(seat, p, m, o, allowUp); if (d > best) { best = d; out.copy(o); which && (which.k = "seat"); }
      d = boxPen(back, p, m, o, false); if (d > best) { best = d; out.copy(o); which && (which.k = "back"); }
      return best;
    }
    const wingBones = []; for (const n of ["Bone_038", "Bone_042"]) { const r = sage.getObjectByName(n); if (r) r.traverse((o) => { if (o.isBone && o !== r) wingBones.push(o); }); }
    const _o = new THREE.Vector3(), _bw = new THREE.Vector3(), wh = {};
    return {
      st, table, seat, back,
      /* the book's target (sage-local) is moved out of the furniture before the book eases toward it */
      book(local) {
        st.bookD = 0; if (!st.on) return;
        sage.updateMatrixWorld(true); _bw.copy(local); sage.localToWorld(_bw);
        for (let i = 0; i < 3; i++) { const d = pen(_bw, 0.12, _o, true, wh); if (d <= 0) break; st.bookD = Math.max(st.bookD, d); st.hits.book = wh.k; _bw.add(_o); }
        if (st.bookD > 0) { sage.worldToLocal(_bw); local.copy(_bw); }
      },
      /* wings: measured after the tuck; any bone inside a volume asks for more tuck next frame */
      wings(dt) {
        let deep = 0; if (st.on) for (const b of wingBones) { b.getWorldPosition(_bw); const d = pen(_bw, 0.03, _o, false, wh); if (d > deep) { deep = d; st.hits.wing = wh.k; } }
        st.wingD = deep; if (deep > 0) { st.hold = D.clock + 2.5; st.peak = Math.max(st.wingT, Math.min(1, 0.45 + deep * 10)); }
        const goal = D.clock < (st.hold || 0) ? Math.min(1, (st.peak || 0) + (deep > 0 ? 0.1 : 0)) : 0; /* hold the extra tuck a moment so the wings do not flutter in and out */
        st.wingT += (goal - st.wingT) * Math.min(1, dt * (goal > st.wingT ? 8 : 1.2));
        /* still touching at the full tuck: fold the wings a little smaller as well */
        const eg = deep > 0 && st.wingT > 0.97 ? 1 : (D.clock < (st.hold || 0) ? st.extra || 0 : 0);
        st.extra = (st.extra || 0) + (eg - (st.extra || 0)) * Math.min(1, dt * (eg > (st.extra || 0) ? 3 : 1));
      },
      /* her body while she stands on her own: kept clear of the table and chair */
      root(mode) {
        st.rootD = 0; if (!st.on || mode !== "standing") return;
        _bw.set(sage.position.x, 0.9, sage.position.z);
        const d = pen(_bw, 0.18, _o, false, wh); if (d > 0) { st.rootD = d; st.hits.root = wh.k; sage.position.x += _o.x * Math.min(1, 0.25); sage.position.z += _o.z * Math.min(1, 0.25); }
      },
      report: () => ({ on: st.on, wingT: +st.wingT.toFixed(2), extra: +(st.extra || 0).toFixed(2), wingD: +st.wingD.toFixed(3), bookD: +st.bookD.toFixed(3), rootD: +st.rootD.toFixed(3), hits: { ...st.hits }, table: { R: +table.R.toFixed(3), top: +table.top.toFixed(3) } })
    };
  }

  /* ================= Face: blink + a few expressions (morph targets baked in Blender: blink, smile, think, attentive) =================
     Weighted, never constant: natural blinking every few seconds; now and then a thinking look while she reads or while a reply is being
     written; a small smile when she greets or finishes a reply; an attentive lift when the pointer earns a glance (throttled, see pointermove). */
  FACE = (() => {
    if (!RIG) return null;
    let mesh = null; sage.traverse((o) => { if (!mesh && o.isMesh && o.morphTargetDictionary && o.morphTargetDictionary.blink != null) mesh = o; });
    if (!mesh) return null;
    const idx = mesh.morphTargetDictionary, inf = mesh.morphTargetInfluences;
    const MAXW = { blink: LITE ? 0.8 : 1, smile: 1.5, think: 1.4, attentive: 1.4 }; /* >1 on purpose: the baked deltas are only a few mm */
    if (+flags.facegain > 0) { for (const k of ["smile", "think", "attentive"]) MAXW[k] *= +flags.facegain; }
    /* Painted eyelids. The eyes are painted in the texture and the face is low-poly (~20 verts per eye), so the blink morph alone only squeezes
       the painted iris into a slit that still shows blue. The lids are drawn in the skin shader instead: inside each painted eye (an ellipse in
       her bind-pose mesh space, fitted from the texture: preview12/diag/eye_fit*.py) the upper lid comes down to the lower one, coloured from
       the skin just above the eye (a flat colour per eye measured from the texture, shaded toward the lash line), with a soft lash line at its edge.
       Desk mesh only: on the lite mesh the blink morph already pulls the brow skin over the whole eye, and its 1024 texture is too soft for a
       clean lid (?lids=1 forces it on for review). Expressions also use them: thinking = heavy lids, smile = lower lids lift. */
    const LIDS = (() => {
      if (flags.lids === "0" || (LITE && flags.lids !== "1") || !mesh.material || !mesh.material.map || Array.isArray(mesh.material)) return null;
      const u = { uLid: { value: new THREE.Vector4() } }, mat = mesh.material;
      const prevHook = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null; /* chain: the hair hook also patches this material */
      mat.onBeforeCompile = (sh, rr) => {
        if (prevHook) prevHook(sh, rr);
        sh.uniforms.uLid = u.uLid;
        sh.vertexShader = "varying vec3 vEyeP;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvEyeP = position;");
        sh.fragmentShader = "varying vec3 vEyeP;\nuniform vec4 uLid;\n" + sh.fragmentShader.replace("#include <map_fragment>", `#ifdef USE_MAP
  vec4 sampledDiffuseColor = texture2D( map, vMapUv );
  if ( uLid.x + uLid.y + uLid.z + uLid.w > 0.002 && vEyeP.y > 1.512 && vEyeP.y < 1.548 && vEyeP.z > 0.104 && vEyeP.z < 0.142 && abs( vEyeP.x ) < 0.058 ) {
    for ( int i = 0; i < 2; i ++ ) {
      vec2 C = i == 0 ? vec2( -0.0352, 1.5290 ) : vec2( 0.0366, 1.5293 );
      vec3 S = i == 0 ? vec3( 0.0157, 0.0080, -0.117 ) : vec3( 0.0133, 0.0078, 0.115 ); /* half width, half height, tilt (dy/dx) */
      float up = i == 0 ? uLid.x : uLid.y, lo = i == 0 ? uLid.z : uLid.w;
      vec3 skU = i == 0 ? vec3( 0.356, 0.238, 0.178 ) : vec3( 0.509, 0.314, 0.235 ), skL = i == 0 ? vec3( 0.366, 0.21, 0.154 ) : vec3( 0.34, 0.212, 0.159 ); /* linear skin just above / below each painted eye */
      vec2 d = vEyeP.xy - C; d.y -= S.z * d.x;
      float q = d.x / S.x;
      if ( abs( q ) > 1.15 || up + lo < 0.001 ) continue;
      float arc = sqrt( max( 0.0, 1.0 - min( q * q, 1.0 ) ) ), top = S.y * arc + 0.0008, bot = -S.y * arc - 0.0008, span = top - bot;
      float eu = top - up * span, el = bot + lo * span, f = 0.0005, fl = 0.0012, side = 1.0 - smoothstep( 0.9, 1.15, abs( q ) );
      float cu = smoothstep( eu - f, eu + f, d.y ) * ( 1.0 - smoothstep( top, top + 0.0016, d.y ) ) * step( 0.001, up );
      float cl = ( 1.0 - smoothstep( el - fl, el + fl, d.y ) ) * smoothstep( bot - 0.0016, bot, d.y ) * step( 0.001, lo ) * 0.85;
      float cover = max( cu, cl ) * side;
      if ( cover < 0.002 ) continue;
      /* flat skin colour with a soft shade toward the lash line (a per-triangle texture lookup showed every facet of this low-poly lid) */
      vec3 lid = cu >= cl ? skU * ( 0.84 + 0.16 * smoothstep( 0.0, 0.005, d.y - eu ) ) : skL * ( 0.9 + 0.1 * smoothstep( 0.0, 0.004, el - d.y ) );
      float lash = ( 1.0 - smoothstep( 0.00025, 0.0009, abs( d.y - eu ) ) ) * smoothstep( 0.04, 0.2, up ) * side;
      sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, lid, cover );
      sampledDiffuseColor.rgb = mix( sampledDiffuseColor.rgb, vec3( 0.045, 0.028, 0.02 ), lash * 0.7 );
    }
  }
  diffuseColor *= sampledDiffuseColor;
#endif`);
      };
      mat.customProgramCacheKey = () => (prevKey ? prevKey() + "|" : "") + "sage-lids-1";
      mat.needsUpdate = true;
      return u.uLid.value;
    })();
    let force = null; /* debug: hold exact weights (faceForce) */
    const cur = { smile: 0, think: 0, attentive: 0 }, until = { smile: 0, think: 0, attentive: 0 }, cool = { smile: 0, think: 0, attentive: 0 };
    let nextBlink = 1.5 + Math.random() * 3, blinkT = -1, dbl = false, nextThink = 12 + Math.random() * 15, busyThink = false, wasBusy = false;
    const api = {
      cur,
      cue(name, dur, force) { if (!(name in cur)) return false; if (!force && D.clock < cool[name]) return false; until[name] = D.clock + dur; cool[name] = D.clock + dur + (name === "attentive" ? 8 : 6); return true; },
      state: () => ({ blink: +inf[idx.blink].toFixed(2), smile: +cur.smile.toFixed(2), think: +cur.think.toFixed(2), attentive: +cur.attentive.toFixed(2), lids: LIDS ? LIDS.toArray().map((v) => +v.toFixed(2)) : null }),
      force(o) { force = o ? { blink: 0, smile: 0, think: 0, attentive: 0, ...o } : null; },
      update(dt) {
        if (reduce.matches) { for (const k in idx) inf[idx[k]] = 0; if (LIDS) LIDS.set(0, 0, 0, 0); return; }
        /* blink: quick close, slower open; sometimes a double blink */
        nextBlink -= dt;
        if (blinkT < 0 && nextBlink <= 0) { blinkT = 0; dbl = Math.random() < 0.15; nextBlink = 2.2 + Math.random() * 4.5; }
        let b = 0;
        if (blinkT >= 0) { blinkT += dt; const T1 = 0.07, T2 = 0.19; b = blinkT < T1 ? blinkT / T1 : blinkT < T2 ? 1 - (blinkT - T1) / (T2 - T1) : 0; if (blinkT >= T2) { blinkT = -1; if (dbl) { dbl = false; nextBlink = 0.12; } } }
        inf[idx.blink] = b * MAXW.blink;
        /* reading: an occasional thinking look */
        if (D.mode === "seated" && D.bookMode === "read" && !D.talk) { nextThink -= dt; if (nextThink <= 0) { nextThink = 15 + Math.random() * 25; if (Math.random() < 0.45) api.cue("think", 2.5 + Math.random() * 2); } }
        /* a reply being written: she thinks while the quill works (most of the time) */
        if (busy && !wasBusy) busyThink = Math.random() < 0.7; wasBusy = busy;
        for (const k in cur) {
          let goal = D.clock < until[k] ? 1 : 0;
          if (k === "think" && busy && busyThink) goal = 0.85;
          if (k !== "smile" && cur.smile > 0.3) goal *= 0.4; /* a smile wins over the others */
          cur[k] += (goal - cur[k]) * Math.min(1, dt * (goal > cur[k] ? 5 : 2.5));
          inf[idx[k]] = cur[k] * MAXW[k];
        }
        if (force) { for (const k in idx) inf[idx[k]] = (force[k] || 0) * (MAXW[k] || 1); b = force.blink; for (const k in cur) cur[k] = force[k] || 0; }
        /* the lids: a blink closes them fully; thinking lowers them (a touch more on her right lid); a smile lifts the lower lids */
        if (LIDS) LIDS.set(Math.min(1, b + 0.42 * cur.think + 0.08 * cur.smile), Math.min(1, b + 0.34 * cur.think + 0.08 * cur.smile), 0.24 * cur.smile + 0.05 * cur.think, 0.24 * cur.smile + 0.05 * cur.think);
      }
    };
    return api;
  })();
  for (const ev of ["pointermove", "pointerdown", "wheel", "touchstart", "scroll"]) window.addEventListener(ev, (e) => {
    if (e && e.clientX != null) { G.ndc.x = (e.clientX / window.innerWidth) * 2 - 1; G.ndc.y = -(e.clientY / window.innerHeight) * 2 + 1; }
    else if (e && e.touches && e.touches[0]) { G.ndc.x = (e.touches[0].clientX / window.innerWidth) * 2 - 1; G.ndc.y = -(e.touches[0].clientY / window.innerHeight) * 2 + 1; }
    G.lastPointer = D.clock;
  }, { passive: true });
  window.addEventListener("keydown", () => { G.lastType = D.clock; }, { passive: true });
  window.addEventListener("input", () => { G.lastType = D.clock; }, { passive: true });
  function setScootPos(v) {
    D.scootV = v; const o = v * SCOOT_D;
    D.ch.position.x = D.chairBase.x + D.scootDir.x * o; D.ch.position.z = D.chairBase.z + D.scootDir.z * o;
    sage.position.x = D.A.x + D.scootDir.x * o; sage.position.z = D.A.z + D.scootDir.z * o;
    if (chairContact) { chairContact.position.x = D.ch.position.x; chairContact.position.z = D.ch.position.z; }
    physChair();
  }
  /* Her places (round 2). D.A, in front of the seat, is only for sitting down and getting up (the chair scoots out first, so it clears the
     table by a body width). Her standing place D.P is found by the physics layer: the nearest spot to the chair's open side where her whole
     footprint, wings included, clears the table, the chair and everything else by 10 cm at ANY facing (she turns to follow the visitor).
     D.gate is the open side of the chair-table gap: she always leaves and enters the seat spot through it. */
  function placeSpots() {
    if (reviewYaw != null && D.P) return; /* review shots: the moved camera must not send her to the chair's other side */
    const tx = D.tb.position.x - D.chairBase.x, tz = D.tb.position.z - D.chairBase.z, tl = Math.hypot(tx, tz) || 1;
    const lat = { x: -tz / tl, z: tx / tl };
    const side = ((camera.position.x - D.A.x) * lat.x + (camera.position.z - D.A.z) * lat.z) >= 0 ? 1 : -1;
    D.gate = { x: D.A.x + lat.x * side * 0.9, z: D.A.z + lat.z * side * 0.9 };
    const pref = { x: D.gate.x + (camera.position.x - D.gate.x) * 0.06, z: D.gate.z + (camera.position.z - D.gate.z) * 0.06 };
    const spot = PHYS.findSpot(FP, pref, null, { margin: 0.1, anyYaw: true, skip: SELF, accept: (x, z) => Math.hypot(x, z) < 4.0 });
    D.P = spot ? { x: spot.x, z: spot.z, clear: spot.clear } : { x: D.gate.x, z: D.gate.z, clear: null };
  }
  /* a path from `from` to `to` that keeps her clear: out through the gate if she is at the seat spot, then round the solids
     (wide enough for the wings when there is room, torso-wide when there is not) */
  function pathTo(from, to) {
    const pts = []; let cur = from;
    if (Math.hypot(from.x - D.A.x, from.z - D.A.z) < 0.3) { pts.push({ x: D.gate.x, z: D.gate.z, free: true }); cur = D.gate; }
    const r = PHYS.route(cur, to, 0.55, { skip: SELF }) || PHYS.route(cur, to, 0.3, { skip: SELF }) || [{ x: to.x, z: to.z }];
    return pts.concat(r);
  }
  function pathToSeat(from) {
    const r = PHYS.route(from, D.gate, 0.55, { skip: SELF }) || PHYS.route(from, D.gate, 0.3, { skip: SELF }) || [{ x: D.gate.x, z: D.gate.z }];
    return r.concat([{ x: D.A.x, z: D.A.z, free: true }]);
  }
  /* standing: glide (a calm hover, no walk clip exists) back to her place when she is away from it, else hold it */
  function standMove(dt) {
    const dx = D.P.x - sage.position.x, dz = D.P.z - sage.position.z, d = Math.hypot(dx, dz);
    if (!D.mv && d > 0.12) D.mv = { path: pathTo({ x: sage.position.x, z: sage.position.z }, D.P), v: 0, wait: 0, hov: 0 };
    if (D.mv) {
      D.mv.hov += (HOVER - D.mv.hov) * Math.min(1, dt * 3); sage.position.y = D.mv.hov * (0.04 + 0.01 * Math.sin(tAll * 2.4));
      if (shelveGlide(D.mv, dt, 0.8)) D.mv = null;
      return true;
    }
    sage.position.y += (0 - sage.position.y) * Math.min(1, dt * 4);
    sage.position.x += dx * Math.min(1, dt * 4); sage.position.z += dz * Math.min(1, dt * 4);
    return false;
  }
  /* every frame: her own collider (the visitor cannot walk through her), and her footprint held clear of every solid whenever she is
     free on her feet. Sitting, getting up and the seat approach are the deliberate contacts, so they are left alone. */
  function physFrame() {
    if (!PHYS.get("sage")) PHYS.add("sage", { type: "circle", x: 0, z: 0, r: 0.32, y0: 0, y1: 1.8, tag: "sage" });
    PHYS.set("sage", { x: sage.position.x, z: sage.position.z });
    if (!PHYS.get("visitor")) PHYS.add("visitor", { type: "circle", x: 0, z: 0, r: 0.3, y0: 0, y1: 1.9, tag: "visitor" });
    { const cx = camera.position.x, cz = camera.position.z, inRoom = Math.hypot(cx, cz) < 5.3 && reviewYaw == null; /* review close-ups park the camera inside her space */ PHYS.set("visitor", { x: inRoom ? cx : 99, z: inRoom ? cz : 99 }); }
    const m = D.mode, mv = (D.mv && D.mv.path[0]) || (SH.job && SH.job.path && SH.job.path[0]);
    if ((m === "standing" || m === "writing" || m === "shelve") && !(mv && mv.free) && Math.hypot(sage.position.x - D.A.x, sage.position.z - D.A.z) > 0.3) {
      const q = PHYS.fpResolve(FP, sage.position.x, sage.position.z, yaw, SELF_V); sage.position.x = q[0]; sage.position.z = q[1];
    }
  }
  function rigInit() {
    const ent = interactables.get("chair-1"); if (!ent || !propObj.table) return false;
    D.ch = ent.object; D.tb = propObj.table; D.A = seatApproach(ent, ent.points[0]);
    D.chairBase = { x: D.ch.position.x, z: D.ch.position.z };
    const dx = D.tb.position.x - D.ch.position.x, dz = D.tb.position.z - D.ch.position.z, dl = Math.hypot(dx, dz) || 1;
    D.scootDir = { x: dx / dl, z: dz / dl };
    const ax = D.A.x - D.tb.position.x, az = D.A.z - D.tb.position.z, al = Math.hypot(ax, az) || 1;
    D.writeP = { x: D.tb.position.x + ax / al * 0.66, z: D.tb.position.z + az / al * 0.66 };
    placeSpots();
    if (flags.start === "stand" || !D.auto && flags.start !== "sit") { sage.position.set(D.P.x, FLOAT_ON && !reduce.matches ? FLOAT_LIFT : 0, D.P.z); if (FLOAT_ON && !reduce.matches) { FLOAT.p = 1; FLOAT.w = 1; FLOAT.want = 1; FLOAT.lift = FLOAT_LIFT; } yaw = camYaw(); sage.rotation.y = yaw; rigGo("standing"); playClip(standingIdleClip(), true); }
    else if (CAN_SIT) { yaw = D.A.yaw; sage.rotation.y = yaw; sage.position.set(D.A.x, 0, D.A.z); setScootPos(1); rigGo("seated"); D.t = 1.0; playClip("Sit_Idle", true); }
    else { sage.position.set(D.P.x, FLOAT_ON && !reduce.matches ? FLOAT_LIFT : 0, D.P.z); if (FLOAT_ON && !reduce.matches) { FLOAT.p = 1; FLOAT.w = 1; FLOAT.want = 1; FLOAT.lift = FLOAT_LIFT; } yaw = camYaw(); sage.rotation.y = yaw; rigGo("standing"); playClip(standingIdleClip(), true); }
    { /* the reading book floats on her side away from the camera, so it never covers her face */
      const c = camera.position.clone(), s = new THREE.Vector3(Math.sin(D.A.yaw), 0, Math.cos(D.A.yaw)), l = new THREE.Vector3(s.z, 0, -s.x);
      c.sub(new THREE.Vector3(D.A.x, 0, D.A.z)); bookSide = c.dot(l) > 0 ? -1 : 1; }
    COLL = makeColl();
    sage.visible = true; return true;
  }
  /* ================= Shelving: Sage tends the Library =================
     A request (target "d" | "e" | "github", a short sanitised title) makes her stand, glide round the table and chair to that case, face it, draw a book out
     with a thought (the book slides out, glows and floats to her, with its title on a small tooltip), hold it, then slide it into a different slot and
     glide back to her place. No walking clip exists in her animation set, so she glides: eased speed, a gentle hover (which suits the wings) and her
     idle clip. The camera and walking controls are never touched; if the visitor stands in her way she steers round them or waits. Requests are
     queued (3 at most) and only start when she is not answering the visitor. Reduced motion: no movement, the case just glows. */
  const SH = { q: [], job: null, lastEnd: -99, done: 0, log: [], sitAt: 0 };
  /* round 3: she walks (procedural walk cycle in ALIVE.gait). A natural, unhurried indoor pace; no hover unless ?walk=0. */
  const HOVER = flags.walk === "0" ? 1 : 0, WALK_V = FLOAT_ON ? 1.05 : flags.walk === "0" ? 1.2 : 1.0; /* FLOAT_ON: the lift comes from floatLift(), HOVER stays 0 */
  const _ha = new THREE.Vector3(), _hb = new THREE.Vector3(), _hq = new THREE.Quaternion(), _hq2 = new THREE.Quaternion(), _he = new THREE.Euler(), _hv = new THREE.Vector3(), _hc = new THREE.Color();
  const shelfLib = () => (hallGrp && hallGrp.userData.library) || null;
  const E3 = (t) => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  /* 2026-12-13 prompt-driven only: a visit happens when a visitor asks (src "prompt": chat about the shelf, or a click on it) or for review ("debug").
     Feed / research items (src "feed", "research") no longer pull her out of her chair: the case only glows. */
  const DIRECT_SRC = (x) => x === "prompt" || x === "debug";
  function shelveRequest(target, title, src) {
    const lib = shelfLib();
    const caseId = shelfCaseId(target);
    if (!RIG || !lib || !lib.cases[caseId]) return false;
    if (!DIRECT_SRC(src)) { lib.caseGlow(caseId, 1); setTimeout(() => lib.caseGlow(caseId, 0), 6000); return true; }
    if (src === "prompt" && (SH.job || SH.q.some((q) => q.src === "prompt"))) return true; /* one visit at a time */
    if (reduce.matches) { lib.caseGlow(caseId, 1); setTimeout(() => lib.caseGlow(caseId, 0), 6000); return true; }
    if (SH.q.length >= 3) return false;
    SH.q.push({ target, title: String(title || "").slice(0, 60), src: src || "" });
    return true;
  }
  const shelveCalm = (debug) => RIG && (debug || (!busy && !D.talk && !chatOpen())) && D.clock - SH.lastEnd > (debug ? 1 : 8) && (debug || D.clock >= (D.cmdSitUntil || 0)) && !FW.self && D.mode !== "boot" && D.mode !== "fallback" && D.mode !== "debug";
  /* Round 2: shelving paths come from the physics layer (pathTo): out of her place, round the table, chair and cases with room for the wings,
     and home to her standing place D.P (clear of everything), not the seat spot inside the chair-table gap. */
  function shelfPathOut(from, to) { return pathTo(from, to); }
  function shelfPathHome(from) { return pathTo(from, D.P).concat([{ x: D.P.x, z: D.P.z, home: true }]); }
  function shelveStart() {
    const lib = shelfLib(), req = SH.q.shift(); if (!lib || !req) return false;
    const c = lib.cases[shelfCaseId(req.target)], sl = c.pick(); if (!sl) return false;
    const J = { req, c, sl, dest: null, ph: "go", t: 0, v: 0, hov: 0, path: [], holdYaw: 0, wait: 0, from: new THREE.Vector3(), q0: new THREE.Quaternion(), pos: new THREE.Vector3(), gl: 0, tipv: 0, fast: false };
    c.stand(sl.x, _ha); J.stand = { x: _ha.x, z: _ha.z };
    J.path = shelfPathOut({ x: sage.position.x, z: sage.position.z }, J.stand);
    SH.job = J; rigGo("shelve"); D.lastActive = D.clock;
    lib.work(c.id, 1);
    return true;
  }
  /* glide along J.path (a list of {x,z}); returns true on arrival. Steers round the visitor and waits if they block the way. */
  function shelveGlide(J, dt, vmax) {
    const wp = J.path[0]; if (!wp) return true;
    let dx = wp.x - sage.position.x, dz = wp.z - sage.position.z; const dist = Math.hypot(dx, dz);
    const last = J.path.length === 1;
    if (dist < 0.06) { J.path.shift(); return J.path.length === 0; }
    dx /= dist; dz /= dist;
    let v = Math.min(vmax, last ? 0.35 + dist * 1.1 : vmax);
    /* the visitor: steer round them inside 1.7 m, wait if they are right ahead */
    const cx = camera.position.x - sage.position.x, cz = camera.position.z - sage.position.z, cd = Math.hypot(cx, cz);
    if (cd < 1.7 && cd > 0.001) {
      const ahead = (cx * dx + cz * dz) / cd;
      const push = (1.7 - cd) / 1.7;
      const sx = -cx / cd, sz = -cz / cd; /* away from them */
      dx += sx * push * 1.8; dz += sz * push * 1.8; const nl = Math.hypot(dx, dz) || 1; dx /= nl; dz /= nl;
      if (ahead > 0.6 && cd < 1.1) { v *= 0.12; J.wait += dt; } else J.wait = Math.max(0, J.wait - dt);
    } else J.wait = 0;
    J.v += (v - J.v) * Math.min(1, dt * 2.6);
    const want = Math.atan2(dx, dz); let dy = want - yaw; while (dy > Math.PI) dy -= Math.PI * 2; while (dy < -Math.PI) dy += Math.PI * 2;
    turnTo(want, dt, 2.8);
    const go = THREE.MathUtils.clamp(1.5 - Math.abs(dy) * 1.2, 0, 1);
    const step = J.v * go * dt;
    sage.position.x += dx * Math.min(step, dist); sage.position.z += dz * Math.min(step, dist);
    /* never into the table or the chair */
    if (!wp.free) { const q = PHYS.fpResolve(FP, sage.position.x, sage.position.z, yaw, SELF_V); sage.position.x = q[0]; sage.position.z = q[1]; } /* never into the table, the chair, a case or the wall (wings included) */
    /* the visitor has stood in her way for a moment: plan again round them (often the other way round the table) instead of waiting */
    if (J.wait > 1.2 && !wp.free && D.clock - (J.replan || -9) > 2.5) {
      J.replan = D.clock; const goal = J.path[J.path.length - 1], cur = { x: sage.position.x, z: sage.position.z };
      const np = PHYS.route(cur, goal, 0.55, { skip: SELF }) || PHYS.route(cur, goal, 0.3, { skip: SELF });
      if (np && np.length) { np[np.length - 1] = goal; J.path = np; J.wait = 0; }
    }
    return false;
  }
  function shelveFace(yawWant, dt, rate) { return turnTo(yawWant, dt, rate); }
  const bookDims = (sl) => ({ w: sl.w, h: sl.h, d: sl.d });
  function placeActive(lib, pos, quat, J) { lib.active.position.copy(pos); lib.active.quaternion.copy(quat); }
  function shelveStep(dt) {
    const J = SH.job, lib = shelfLib();
    if (!J || !lib) { rigGo("standing"); return; }
    const c = J.c, sl = J.sl, k = dt;
    J.t += dt;
    D.lastActive = D.clock;
    /* the visitor wants her: put everything back and go home */
    if (!J.abort && !DIRECT_SRC(J.req.src) && (busy || D.talk || chatOpen())) { /* a prompted visit is not cut short by the chat that asked for it */
      J.abort = true;
      if (J.ph === "go" || J.ph === "face") { J.ph = "back"; J.t = 0; J.path = shelfPathHome({ x: sage.position.x, z: sage.position.z }); }
      else if (J.ph === "pull" || J.ph === "bring" || J.ph === "hold") { J.dest = sl; J.ph = "return"; J.t = 0; J.from.copy(lib.active.position); J.q0.copy(lib.active.quaternion); J.fast = true; }
    }
    const hovTarget = ((J.ph === "go" || J.ph === "back") ? 1 : 0.4) * HOVER; /* round 3: she walks on the floor now (?walk=0: the old hover) */
    J.hov += (hovTarget - J.hov) * Math.min(1, dt * 2.5);
    sage.position.y = J.hov * (0.05 + 0.014 * Math.sin(tAll * 2.4));
    playClip(standingIdleClip(), true);
    const slotFront = (s, out, off) => { c.slotFront(s, out); c.outDir(_hv); out.addScaledVector(_hv, off || 0); return out; };
    const bookQuatShelf = () => c.quat();
    if (J.ph === "go") {
      if (shelveGlide(J, dt, WALK_V)) { J.ph = "face"; J.t = 0; }
    } else if (J.ph === "face") {
      const err = shelveFace(c.faceYaw(sage.position, sl), dt, 2.4);
      lib.caseGlow(c.id, E3(J.t / 0.8));
      if (err < 0.05 && J.t > 0.7) { J.ph = "pull"; J.t = 0; c.take(sl); lib.activeSet(sl, sl.color); }
    } else if (J.ph === "pull") {
      const T = 0.9, u = E3(J.t / T);
      shelveFace(c.faceYaw(sage.position, sl), dt, 2.4);
      c.local(sl.x, 0, 0, _hb);
      const y = (ROWY(sl) + sl.h / 2);
      c.local(sl.x, y, 0.045 + sl.d / 2 + 0.01, _ha); c.outDir(_hv); _ha.addScaledVector(_hv, 0.26 * u);
      if (J.side == null) J.side = sidePick();
      _ha.x += Math.cos(yaw) * 0.34 * J.side * u; _ha.z += -Math.sin(yaw) * 0.34 * J.side * u; _ha.y += 0.22 * u; /* swings out to the side that faces the visitor and up a little, clear of her wings */
      lib.active.position.copy(_ha); lib.active.quaternion.copy(bookQuatShelf());
      J.gl = u; lib.activeFx(u, 0, tAll);
      if (J.t >= T) { { const f = Math.sin(yaw), g = Math.cos(yaw); J.side = ((camera.position.x - sage.position.x) * g + (camera.position.z - sage.position.z) * -f) >= 0 ? 1 : -1; } J.ph = "bring"; J.t = 0; J.from.copy(lib.active.position); J.q0.copy(lib.active.quaternion); lib.setTip(J.req.title); }
    } else if (J.ph === "bring") {
      const T = 1.15, u = E3(J.t / T);
      shelveFace(c.faceYaw(sage.position, sl), dt, 1.5);
      holdPoint(_ha, 0.0);
      lib.active.position.lerpVectors(J.from, _ha, u).y += Math.sin(u * Math.PI) * 0.12;
      holdQuat(_hq, 0);
      lib.active.quaternion.slerpQuaternions(J.q0, _hq, u);
      lib.activeFx(1, E3(J.t / T), tAll);
      if (J.t >= T) { J.ph = "hold"; J.t = 0; }
    } else if (J.ph === "hold") {
      const T = 2.4;
      shelveFace(c.faceYaw(sage.position, sl), dt, 1.5);
      holdPoint(_ha, J.t); lib.active.position.copy(_ha);
      holdQuat(_hq, J.t); lib.active.quaternion.copy(_hq);
      lib.activeFx(1, 1, tAll);
      if (J.t >= T) {
        J.dest = c.emptySlot(sl, sl) || sl; J.ph = "return"; J.t = 0; J.from.copy(lib.active.position); J.q0.copy(lib.active.quaternion);
      }
    } else if (J.ph === "return") {
      const T = J.fast ? 0.8 : 1.2, u = E3(J.t / T), d = J.dest;
      /* shuffle along the case to stand in front of the new slot, turning to it */
      c.stand(d.x, _ha); sage.position.x += (_ha.x - sage.position.x) * Math.min(1, dt * 2.2); sage.position.z += (_ha.z - sage.position.z) * Math.min(1, dt * 2.2);
      shelveFace(c.faceYaw(sage.position, d), dt, 2.2);
      c.local(d.x, ROWY(d) + sl.h / 2, 0.045 + sl.d / 2 + 0.01, _hb); c.outDir(_hv); _hb.addScaledVector(_hv, 0.26);
      { const sd1 = (J.side == null ? 1 : J.side); _hb.x += Math.cos(yaw) * 0.34 * sd1; _hb.z += -Math.sin(yaw) * 0.34 * sd1; _hb.y += 0.22; }
      lib.active.position.lerpVectors(J.from, _hb, u).y += Math.sin(u * Math.PI) * 0.08;
      lib.active.quaternion.slerpQuaternions(J.q0, bookQuatShelf(), u);
      lib.activeFx(1, 1 - E3(J.t / T), tAll);
      if (J.t >= T) { J.ph = "insert"; J.t = 0; lib.setTip(null); }
    } else if (J.ph === "insert") {
      const T = 0.8, u = E3(J.t / T), d = J.dest;
      shelveFace(c.faceYaw(sage.position, d), dt, 2.2);
      c.local(d.x, ROWY(d) + sl.h / 2, 0.045 + sl.d / 2 + 0.01, _ha); c.outDir(_hv); _ha.addScaledVector(_hv, 0.26 * (1 - u));
      { const sd2 = (J.side == null ? 1 : J.side) * (1 - u); _ha.x += Math.cos(yaw) * 0.34 * sd2; _ha.z += -Math.sin(yaw) * 0.34 * sd2; _ha.y += 0.22 * (1 - u); }
      lib.active.position.copy(_ha); lib.active.quaternion.copy(bookQuatShelf());
      lib.activeFx(1 - u, 0, tAll);
      lib.caseGlow(c.id, 1 - u * 0.6);
      if (J.t >= T) {
        if (d === sl) c.restore(sl); else c.put(d, bookDims(sl), sl.color);
        lib.activeHide(); lib.caseGlow(c.id, 0); lib.work(c.id, 0);
        J.ph = "back"; J.t = 0; J.path = shelfPathHome({ x: sage.position.x, z: sage.position.z });
      }
    } else if (J.ph === "back") {
      lib.work(c.id, 0); lib.caseGlow(c.id, 0);
      if (shelveGlide(J, dt, WALK_V)) { J.ph = "settle"; J.t = 0; }
    } else if (J.ph === "settle") {
      sage.position.x += (D.P.x - sage.position.x) * Math.min(1, dt * 4); sage.position.z += (D.P.z - sage.position.z) * Math.min(1, dt * 4);
      turnTo(camYaw(), dt, 2.2);
      if (J.t > 0.9) {
        sage.position.y = 0; SH.job = null; SH.lastEnd = D.clock; SH.done++; SH.log.push([+D.clock.toFixed(1), J.req.target, J.req.src]); if (SH.log.length > 20) SH.log.shift();
        D.lastActive = D.clock; if (J.req.src === "prompt") SH.sitAt = D.clock + 5; rigGo("standing"); /* a prompted visit ends back in her chair a few seconds later */ /* she stays up a while, then sits back to her book on the usual timer */
      }
    }
    lib.update(dt);
  }
  /* where the pulled book floats while she holds it: in front of her chest, a little to the side away from the case wall so her face stays clear */
  const sidePick = () => { const f = Math.sin(yaw), g = Math.cos(yaw); return ((camera.position.x - sage.position.x) * g + (camera.position.z - sage.position.z) * -f) >= 0 ? 1 : -1; };
  function holdPoint(out, t) {
    const f = Math.sin(yaw), g = Math.cos(yaw), lx = g, lz = -f; /* her left */
    const J = SH.job, sd = J ? J.side : 1, lat = 0.6 * sd;
    out.set(sage.position.x - f * 0.8 + lx * lat, 1.28 + Math.sin(tAll * 1.7) * 0.02, sage.position.z - g * 0.8 + lz * lat);
    return out;
  }
  /* cover toward her (book local +x toward her), tilted back a little, turning slowly */
  function holdQuat(out, t) {
    _he.set(-0.18, yaw + Math.PI + 0.3 * Math.sin(t * 1.1), 0.0, "YXZ"); out.setFromEuler(_he); return out; /* turned so the front cover faces the visitor behind her, not the thin spine */
  }
  window.__CKW_SHELF_STATE = () => ({ q: SH.q.length, ph: SH.job ? SH.job.ph : null, t: SH.job ? +SH.job.t.toFixed(2) : 0, done: SH.done, mode: D.mode, x: +sage.position.x.toFixed(2), y: +sage.position.y.toFixed(3), z: +sage.position.z.toFixed(2), yaw: +yaw.toFixed(2), tgt: SH.job ? SH.job.req.target : null, wait: SH.job ? +SH.job.wait.toFixed(1) : 0, log: SH.log.slice() });
  window.__CKW_DISK_CAPACITY = () => {
    const lib = shelfLib(); if (!lib || typeof lib.capacity !== "function") return null;
    const view = lib.capacity();
    const labels = {}; for (const letter of Object.keys(view.disks || {})) labels[letter] = barLabel(view.disks[letter]);
    const names = []; lib.group.traverse((o) => { if (o.name && /^Capacity_/.test(o.name)) names.push(o.name); });
    return { source: view.source, labels, bars: names.sort() };
  };
  const ROWY = (s) => 0.22 + s.r * 0.56 + 0.0175 - 0.0; /* board top of the slot's row: must match sage-shelves.js */
  /* Prompt-driven visits (2026-12-13): she goes to the CLOVER KINGDOM CONTENT case only when a visitor asks for it, i.e. the content shelf opens
     (chat about repos / socials / posts, or a click on the 3D shelf). Nothing else sends her there on her own. */
  const SHELF_TITLES = { repos: "Open-source repos", socials: "Follow and socials", discord: "Discord recruitment", posts: "Kingdom posts and drops" };
  window.addEventListener("ckw:content-shelf", (ev) => { const d = ev && ev.detail; if (!d || !d.open || !shelfLib()) return; shelveRequest("github", SHELF_TITLES[d.tab] || "Clover Kingdom Content", "prompt"); });
  if (shelfLib()) startIntel({ shelve: (t, title, src) => shelveRequest(t, title, src), ok: () => RIG && D.mode !== "boot" && D.mode !== "fallback" });

  const clipDur = (n) => (clips[n] ? clips[n].duration / ((n === "Sit_Down" || n === "Stand_Up") ? TRANS_SPEED : 1) : 1.5);
  const playT = (n) => { playClip(n, false); if (action && currentClip === n) action.timeScale = TRANS_SPEED; };
  /* Floating lift: Sage never stands flat-footed on the floor (Jacob 2026-12-13). She either sits in her chair (seated/sitting)
     or floats continuously at 0.45 m with a slow angelic hover bob whenever out of the chair (idle, writing, shelving, or gliding). */
  function floatLift(dt) {
    if (!FLOAT_ON) return;
    const x = sage.position.x, z = sage.position.z;
    if (!FLOAT.init) { FLOAT.lastX = x; FLOAT.lastZ = z; FLOAT.init = true; }
    const v = dt > 0 ? Math.hypot(x - FLOAT.lastX, z - FLOAT.lastZ) / dt : 0; FLOAT.lastX = x; FLOAT.lastZ = z;
    FLOAT.speed += (Math.min(v, 3) - FLOAT.speed) * Math.min(1, dt * 6);
    const m = D.mode;
    const sitApproach = m === "sit_turn" && (!!D.mv || Math.hypot(x - D.A.x, z - D.A.z) > 0.04);
    const riseLift = m === "rising" && D.dur > 0 && D.t >= D.dur * 0.45;
    const hovering = m === "standing" || m === "shelve" || m === "writing" || sitApproach || riseLift;
    const want = reduce.matches ? 0 : (FLOAT.hold || hovering) ? 1 : 0;
    FLOAT.want = want;
    FLOAT.p += Math.max(-dt * 1.4, Math.min(dt * 1.6, want - FLOAT.p)); /* ~0.6-0.7 s ease in and out */
    FLOAT.w = FLOAT.p * FLOAT.p * (3 - 2 * FLOAT.p);
    FLOAT.lift = FLOAT.w * (FLOAT_LIFT + FLOAT_BOB * Math.sin(tAll * 1.9));
    if (FLOAT.w > 0.001) sage.position.y = FLOAT.lift;
  }
  /* Arms lowered while she answers or speaks (busy: the reply is on its way; D.talk: she is giving it) or uses an item (a shelf visit),
     eased ~0.8 s each way so the arms never pop. Idle stays arms crossed. */
  function armsDownStep(dt) {
    if (!FLOAT_ON || !RIG) return;
    const speaking = !!(busy || (D.talk && D.clock < D.talkUntil));
    const item = D.mode === "shelve";
    const gest = GESTURE_ON && UNI.t >= 0;
    const want = ARMS_DOWN_ON && !reduce.matches && (speaking || item || gest) ? 1 : 0;
    ARMS.want = want;
    ARMS.p += Math.max(-dt * 1.25, Math.min(dt * 1.4, want - ARMS.p));
    ARMS.w = ARMS.p * ARMS.p * (3 - 2 * ARMS.p);
    ARMS.speak += ((speaking ? 1 : 0) - ARMS.speak) * Math.min(1, dt * 2.5);
    ARMS.item = item ? 1 : 0;
  }
  /* ---- gold essence trail from her right hand to the UNIVERSE screen ---- */
  const ESS = { line: null, head: null, glow: null, N: 28, built: false };
  const _ev = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  function essenceDot() {
    const c = document.createElement("canvas"); c.width = c.height = 64; const x = c.getContext("2d"), g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    g.addColorStop(0, "rgba(255,244,200,1)"); g.addColorStop(0.35, "rgba(255,206,96,0.55)"); g.addColorStop(1, "rgba(255,170,40,0)"); x.fillStyle = g; x.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function essenceBuild() {
    if (ESS.built) return; ESS.built = true;
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(ESS.N * 3), 3));
    ESS.tube = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0xffc85a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false, side: THREE.DoubleSide }));
    ESS.tube.frustumCulled = false; ESS.tube.renderOrder = 5; ESS.tube.visible = false; scene.add(ESS.tube);
    ESS.line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffd27a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ESS.line.frustumCulled = false; ESS.line.renderOrder = 5; ESS.line.visible = false; scene.add(ESS.line);
    const dot = essenceDot();
    ESS.head = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); ESS.head.visible = false; scene.add(ESS.head);
    ESS.glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: dot, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false })); ESS.glow.visible = false; scene.add(ESS.glow);
  }
  function essenceHide() { if (!ESS.built) return; ESS.line.visible = ESS.head.visible = ESS.glow.visible = false; if (ESS.tube) ESS.tube.visible = false; }
  function uniTarget(out) {
    const uni = hallGrp && hallGrp.userData.universe; if (!uni || !uni.group) return null;
    const scr = uni.group.getObjectByName && uni.group.getObjectByName("UniverseScreen"); if (scr) scr.getWorldPosition(out); else { uni.group.getWorldPosition(out); out.y += 1.75; } /* the middle of the screen */
    const c = _ev[4].set(0, 0, 0); const dx = c.x - out.x, dz = c.z - out.z, d = Math.hypot(dx, dz) || 1; out.x += dx / d * 0.25; out.z += dz / d * 0.25; /* just in front of the screen */
    return out;
  }
  function universeGesture(why) {
    if (!GESTURE_ON || !RIG || reduce.matches || D.mode === "boot" || D.mode === "fallback" || D.mode === "debug") return;
    if (window.CKW_REALM === "outside") return;
    UNI.t = 0; UNI.count++; UNI.why = why || "";
  }
  window.addEventListener("ckw:universe-search", (ev) => { const d = ev && ev.detail; if (d && d.search && d.pulse) universeGesture("search"); });
  let portalWas = "idle";
  window.addEventListener("ckw:portal-state", (ev) => { const st = ev && ev.detail && ev.detail.state; if (st && st !== "idle" && portalWas === "idle") universeGesture("portal"); if (st) portalWas = st; });
  function gestureStep(dt) {
    if (!RIG) return;
    /* shelf reach weight: rises through "face", full while the book slides out and is held, eases as it goes back */
    let rr = 0; const J = SH && SH.job;
    if (GESTURE_ON && D.mode === "shelve" && J) {
      if (J.ph === "face") rr = Math.min(1, J.t / 0.7);
      else if (J.ph === "pull" || J.ph === "bring" || J.ph === "hold") rr = 1;
      else if (J.ph === "return") rr = Math.max(0, 1 - J.t / 0.8);
    }
    REACH.raw = rr; REACH.w += (rr - REACH.w) * Math.min(1, dt * 4);
    if (UNI.t < 0) { if (UNI.w > 0) UNI.w = 0; essenceHide(); return; }
    UNI.t += dt;
    const t = UNI.t, e = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
    UNI.w = t < UNI_T.raise ? e(t / UNI_T.raise) : t < UNI_T.hold ? 1 : e(1 - (t - UNI_T.hold) / (UNI_T.end - UNI_T.hold));
    /* turn toward the screen while the hand is up (standing / floating only; seated she keeps her seat and still gestures) */
    const tgt = uniTarget(_ev[0]);
    if (tgt && (D.mode === "standing" || D.mode === "writing") && t < UNI_T.hold && D.mode !== "shelve") turnTo(Math.atan2(tgt.x - sage.position.x, tgt.z - sage.position.z), dt, 2.2);
    /* the trail: a soft gold arc that travels from her hand to the screen, holds with a shimmer, then fades */
    const RH = ALIVE && ALIVE.by && ALIVE.by.RightHand;
    if (tgt && RH && t > UNI_T.raise * 0.6 && t < UNI_T.end) {
      essenceBuild();
      const hand = RH.getWorldPosition(_ev[1]);
      const travel = e((t - UNI_T.raise * 0.6) / 1.1);
      const fade = t < UNI_T.hold + 0.4 ? 1 : e(1 - (t - UNI_T.hold - 0.4) / (UNI_T.end - UNI_T.hold - 0.4));
      const mid = _ev[2].copy(hand).lerp(tgt, 0.5); mid.y += 0.45;
      const pos = ESS.line.geometry.attributes.position, n = Math.max(2, Math.round(ESS.N * travel));
      for (let i = 0; i < ESS.N; i++) {
        const u = Math.min(i, n - 1) / (ESS.N - 1), a = (1 - u) * (1 - u), b2 = 2 * (1 - u) * u, c3 = u * u;
        const wob = 0.025 * Math.sin(u * 14 - tAll * 6) * Math.sin(u * Math.PI);
        pos.setXYZ(i, a * hand.x + b2 * mid.x + c3 * tgt.x + wob, a * hand.y + b2 * mid.y + c3 * tgt.y, a * hand.z + b2 * mid.z + c3 * tgt.z);
      }
      pos.needsUpdate = true;
      { /* a soft gold ribbon (crossed strips) so the essence trail reads at room distance; the 1 px line alone was too thin */
        const pts = []; for (let i = 0; i < n; i++) pts.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)));
        const camP = (typeof viewCam === "function" ? viewCam() : camera).position;
        const vp = [], ix = [], RAD = 0.022;
        for (let i = 0; i < pts.length; i++) {
          const tg2 = pts[Math.min(pts.length - 1, i + 1)].clone().sub(pts[Math.max(0, i - 1)]).normalize();
          const toC = camP.clone().sub(pts[i]).normalize();
          const s1 = tg2.clone().cross(toC).normalize().multiplyScalar(RAD), s2 = tg2.clone().cross(s1).normalize().multiplyScalar(RAD);
          for (const sv of [s1, s2]) { vp.push(pts[i].x + sv.x, pts[i].y + sv.y, pts[i].z + sv.z, pts[i].x - sv.x, pts[i].y - sv.y, pts[i].z - sv.z); }
        }
        for (let i = 0; i < pts.length - 1; i++) for (let k = 0; k < 2; k++) { const b0 = i * 4 + k * 2; ix.push(b0, b0 + 1, b0 + 4, b0 + 1, b0 + 5, b0 + 4); }
        const tg3 = ESS.tube.geometry; tg3.setAttribute("position", new THREE.Float32BufferAttribute(vp, 3)); tg3.setIndex(ix); tg3.attributes.position.needsUpdate = true;
        ESS.tube.material.opacity = 0.7 * fade * (0.85 + 0.15 * Math.sin(tAll * 9)); ESS.tube.visible = n > 1;
      }
      ESS.line.material.opacity = 0.75 * fade * (0.85 + 0.15 * Math.sin(tAll * 9)); ESS.line.visible = true;
      const tip = _ev[3]; { const u = travel, a = (1 - u) * (1 - u), b2 = 2 * (1 - u) * u, c3 = u * u; tip.set(a * hand.x + b2 * mid.x + c3 * tgt.x, a * hand.y + b2 * mid.y + c3 * tgt.y, a * hand.z + b2 * mid.z + c3 * tgt.z); }
      ESS.head.position.copy(tip); ESS.head.scale.setScalar(0.16); ESS.head.material.opacity = 0.9 * fade * (travel < 1 ? 1 : 0.5); ESS.head.visible = true;
      ESS.glow.position.copy(tgt); ESS.glow.scale.setScalar(0.9 + 0.2 * Math.sin(tAll * 5)); ESS.glow.material.opacity = 0.55 * fade * travel; ESS.glow.visible = true;
    } else essenceHide();
    if (t >= UNI_T.end) { UNI.t = -1; UNI.w = 0; essenceHide(); }
  }

  /* (3) Teach Sage: when a visitor teaches her something, she records it in her own floating book with the essence quill.
     base.js fires ckw:sage-taught after her reply to a teaching message. */
  window.addEventListener("ckw:sage-taught", () => { if (RIG) { D.noteUntil = Math.max(D.noteUntil || 0, D.clock + 7); TEACH.until = D.clock + 9; TEACH.count++; } });
  const TEACH = { until: 0, count: 0 };

  function director(dt) {
    directorBody(dt); floatLift(dt); armsDownStep(dt); gestureStep(dt);
    /* teaching: keep her book open in front of her with the quill writing while she records what she was taught */
    if (RIG && D.clock < TEACH.until && (D.mode === "standing" || D.mode === "writing") && !(D.talk && D.clock < D.talkUntil)) D.noteUntil = Math.max(D.noteUntil, D.clock + 0.5);
  }
  function directorBody(dt) {
    D.clock += dt; D.t += dt;
    if (D.mode === "debug") { updateBook(dt); return; }
    if (D.mode === "boot") {
      D.bootT += dt;
      if (registeredProps && rigInit()) return;
      if (D.bootT > 8) { sage.position.set(tx, 0, tz); sage.visible = true; yaw = camYaw(); sage.rotation.y = yaw; playClip(standingIdleClip(), true); rigGo("fallback"); }
      return;
    }
    if (D.mode === "fallback") { turnTo(camYaw(), dt, 1.5); updateBook(dt); return; }
    const idleS = D.clock - D.lastActive; /* game seconds, so a slow device does not rush her back to the book */
    if (busy && D.clock - D.busyClock > 60) busy = false; /* never stay stuck if a reply never lands */
    const m = D.mode;
    D.tuckT = (m === "standing") ? 0.5 : 1;
    if (ALIVE && ALIVE.GT && ALIVE.GT.m > 0.05) D.tuckT = Math.max(D.tuckT, 0.5 + 0.4 * ALIVE.GT.m); /* round 3: the wings settle in while she walks */
    if (FLOAT.w > 0.05) D.tuckT = Math.max(D.tuckT, 0.5 + 0.35 * FLOAT.w); /* floating: wings swept back a little */
    const seatWriting = m === "seated" && (busy || D.clock < D.noteUntil) && !(D.talk && D.clock < D.talkUntil);
    D.bookMode = seatWriting ? "seatwrite" : (m === "seated" || m === "sitting" || m === "sit_turn") ? "read" : (m === "writing") ? "write" : (m === "standing" && D.standRead) ? "standread" : "float";
    if (D.talk && (m === "sitting" || m === "rising" || m === "sit_turn" || m === "w_turn" || m === "writing")) D.talkUntil += dt; /* a reply never runs out while she is still getting up or down */
    if (m === "standing") {
      if (reviewYaw != null) for (let i = SH.q.length - 1; i >= 0; i--) if (SH.q[i].src !== "debug") SH.q.splice(i, 1); /* review shots: drop auto-queued intel walks, keep a requested one */
      if (SH.q.length && (reviewYaw == null || DIRECT_SRC(SH.q[0].src)) && shelveCalm(DIRECT_SRC(SH.q[0].src)) && shelveStart()) return; /* review shots: only a requested walk */
      const moving = standMove(dt);
      if (FW.self) { /* standing on her own to stretch and shift; then she sits back down and goes on reading */
        if (!moving) turnTo(camYaw() + 0.5, dt, 1.2);
        const st = D.t; FW.stretch = st < 0.6 ? 0 : st < 3.6 ? Math.sin(Math.min(1, (st - 0.6) / 3) * Math.PI) : 0;
        if (D.t > FW.standDur || D.talk || busy) { FW.self = false; FW.stretch = 0; if (!D.talk && !busy && CAN_SIT && idleS > 2) { fwLog("sit_back"); rigGo("sit_turn"); return; } }
      } else if (!moving && !(GESTURE_ON && UNI.t >= 0 && UNI.t < UNI_T.hold)) turnTo(camYaw(), dt, 2.2); /* universe gesture: she holds her turn toward the screen */
      D.standRead = (D.clock < (D.cmdReadUntil || 0) && !busy) || (!FW.self && !D.talk && !busy && idleS > 8 && D.clock - G.lastType > 8); /* nothing asked of her: she opens the book rather than stare */
      const wantTalk = D.talk && D.clock < D.talkUntil;
      /* With the library idle available she keeps it while replying (hands relaxed at her sides; the face and head carry the talk).
         The old talk clip held both forearms up in fists, and the waist clasp used to hide that by pulling her hands onto her stomach.
         ?talkclip=1 compares. */
      const talkClip = wantTalk && (!/^Idle/.test(standingIdleClip()) || flags.talkclip === "1");
      playClip(talkClip ? "Talk_with_Hands_Open" : standingIdleClip(), true);
      if (D.talk && !wantTalk) { D.talk = false; if (D.onTalkDone) { const f = D.onTalkDone; D.onTalkDone = null; f(); } }
      if (SH.sitAt && D.clock > SH.sitAt && !busy && !D.talk && !SH.q.length) { SH.sitAt = 0; D.forceSit = true; } /* prompted shelf visit done: back to her chair */
      const wantWrite = D.forceWrite || (busy && !D.talk && D.clock - D.busyClock > WRITE_AFTER_S) || (!D.talk && D.clock < D.noteUntil);
      if (wantWrite && !reduce.matches) { D.forceWrite = false; D.noteUntil = 0; rigGo("writing"); D.leaving = false; }
      else if (!FW.self && CAN_SIT && (D.forceSit || (D.auto && !busy && !D.talk && !chatOpen() && idleS > IDLE_SIT_S && D.clock >= (D.cmdStandUntil || 0)))) { D.forceSit = false; D.standRead = false; rigGo("sit_turn"); }
    } else if (m === "sit_turn") {
      if (D.wantStand && D.auto) { D.wantStand = false; FW.self = false; D.mv = null; rigGo("standing"); return; }
      /* first glide to the seat spot through the gate (she stands clear of the furniture until she means to sit) */
      if (Math.hypot(sage.position.x - D.A.x, sage.position.z - D.A.z) > 0.02) {
        if (!D.mv) D.mv = { path: pathToSeat({ x: sage.position.x, z: sage.position.z }), v: 0, wait: 0, hov: 0 };
        D.mv.hov += (HOVER - D.mv.hov) * Math.min(1, dt * 3); sage.position.y = D.mv.hov * 0.04;
        if (shelveGlide(D.mv, dt, 0.7)) { D.mv = null; sage.position.x = D.A.x; sage.position.z = D.A.z; }
        D.t = 0; return;
      }
      sage.position.y += (0 - sage.position.y) * Math.min(1, dt * 6);
      const d = turnTo(D.A.yaw, dt, 2.6);
      if (d < 0.04 && D.t > 0.25) { D.wantStand = false; rigGo("sitting"); playT("Sit_Down"); D.dur = clipDur("Sit_Down"); }
    } else if (m === "sitting") {
      if (D.t >= D.dur - 0.05) { D.wantStand = false; rigGo("seated"); playClip("Sit_Idle", true); }
    } else if (m === "shelve") {
      shelveStep(dt);
    } else if (m === "seated") {
      if (SH.q.length && shelveCalm(DIRECT_SRC(SH.q[0].src)) && !D.wantStand && !D.forceStand) { D.wantStand = true; D.forceStand = true; D.lastActive = D.clock; }
      const want = D.talk && D.clock < D.talkUntil ? "Sit_Talk" : "Sit_Idle"; /* writing is the mind-quill: her arms just rest */
      if (D.talk && D.clock >= D.talkUntil) { D.talk = false; if (D.onTalkDone) { const f = D.onTalkDone; D.onTalkDone = null; f(); } }
      playClip(want, true);
      if (D.auto && D.t > 2 && !busy && !D.talk && D.clock >= D.noteUntil && !D.wantStand && !D.forceStand) {
        FW.nextPage -= dt; if (FW.nextPage <= 0 && FW.flip < 0 && openT > 0.95) { FW.flip = 0; FW.nextPage = 8 + Math.random() * 12; fwLog("page"); }
        FW.next -= dt;
        if (FW.next <= 0) {
          const a = fwPick(); FW.next = 18 + Math.random() * 22; fwLog(a);
          if (a === "note") D.noteUntil = D.clock + 4 + Math.random() * 3;           /* the mind-quill writes a note */
          else if (a === "closeopen") FW.closeUntil = D.clock + 1.4 + Math.random();  /* closes it, a breath, opens it again */
          else if (a === "adjust") FW.adj = 1;                                         /* lifts and settles the floating book */
          else if (a === "stretch" && D.clock < (D.cmdSitUntil || 0)) D.noteUntil = D.clock + 4; /* asked to stay seated: a note instead of getting up */
          else if (a === "stretch") { FW.self = true; FW.standDur = 6 + Math.random() * 4; D.wantStand = true; }
        }
      }
      /* a long reply in flight keeps her seated and writing; she stands for the visitor only once the writing is done */
      const goOut = (D.wantStand || D.forceStand) && D.t > 1.0 && !D.talk && !busy && D.clock >= D.noteUntil;
      const tgt = (D.t >= 0.5 && !goOut) ? 1 : 0, cur = D.scootV;
      if (cur !== tgt) { const st = dt / SCOOT_T; setScootPos(Math.abs(tgt - cur) <= st ? tgt : cur + Math.sign(tgt - cur) * st); }
      if (goOut && D.scootV === 0) { D.wantStand = false; D.forceStand = false; rigGo("rising"); playT("Stand_Up"); D.dur = clipDur("Stand_Up"); }
    } else if (m === "rising") {
      if (D.t >= D.dur - 0.05) { D.lastActive = Math.max(D.lastActive, D.clock - 10); rigGo("standing"); playClip(standingIdleClip(), true); if (FACE && !FW.self && Math.random() < 0.8) FACE.cue("smile", 2.2); } /* a small smile as she greets you */ /* stay up at least ~15 s after rising */
    } else if (m === "writing") { /* standing, mind-quill: she stays up facing the visitor, arms at rest, the open book floats in front and the quill writes itself */
      turnTo(camYaw(), dt, 2.2);
      standMove(dt);
      playClip(standingIdleClip(), true);
      if ((!busy && D.t > 2.4 && D.clock >= D.noteUntil) || (D.talk && D.clock < D.talkUntil) || D.leaving) { D.leaving = false; rigGo("standing"); }
    }
    if (FW.pageReq && FW.flip < 0 && openT > 0.95 && (D.bookMode === "read" || D.bookMode === "standread")) { FW.pageReq = false; FW.flip = 0; fwLog("page_asked"); }
    updateBook(dt);
  }
  /* chat events -> director (replaces the old wander/walk reactions on the rigged model) */
  /* ---- Allowed actions by talking (sage-actions.js matches the visitor's words or Sage's own reply; this only moves her).
     A fixed whitelist of animation intents; nothing here touches chat, auth, storage or the network. ---- */
  const BODY_ACTIONS = ["sit", "stand", "read", "page", "note", "close", "open", "look", "smile", "stretch"];
  function bodyDo(id) {
    if (!RIG || D.mode === "boot" || D.mode === "fallback" || D.mode === "debug" || !BODY_ACTIONS.includes(id)) return { ok: false };
    const m = D.mode, seatedish = m === "seated" || m === "sitting" || m === "sit_turn", c = D.clock;
    let already = false;
    if (id === "sit") { already = seatedish; D.cmdSitUntil = c + 120; D.cmdStandUntil = 0; D.wantStand = false; D.forceStand = false; FW.self = false; FW.stretch = 0; if (!seatedish) D.forceSit = true; }
    else if (id === "stand") { already = !seatedish && m !== "rising"; D.cmdSitUntil = 0; D.cmdStandUntil = c + 60; D.lastActive = c; if (seatedish) { D.wantStand = true; D.forceStand = true; } }
    else if (id === "read") { FW.closeUntil = 0; D.noteUntil = 0; if (!seatedish) D.cmdReadUntil = c + 25; }
    else if (id === "page") { FW.closeUntil = 0; FW.pageReq = true; if (!seatedish) D.cmdReadUntil = c + 25; }
    else if (id === "note") { FW.closeUntil = 0; D.noteUntil = c + 5; }
    else if (id === "close") { already = c < FW.closeUntil; FW.closeUntil = c + 25; }
    else if (id === "open") { already = c >= FW.closeUntil && seatedish; FW.closeUntil = 0; if (!seatedish) D.cmdReadUntil = c + 25; }
    else if (id === "look") { G.glanceUntil = c + 5; G.glanceCool = c + 8; G.lastPointer = c; D.lastActive = c; if (FACE) FACE.cue("attentive", 2.5, true); }
    else if (id === "smile") { if (FACE) FACE.cue("smile", 3, true); }
    else if (id === "stretch") { FW.self = true; FW.standDur = 6 + Math.random() * 3; D.cmdSitUntil = 0; if (seatedish) D.wantStand = true; else if (m === "standing") rigGo("standing"); }
    fwLog("asked_" + id);
    return { ok: true, already, mode: m };
  }
  window.CKWSageBody = { actions: () => BODY_ACTIONS.slice(), ready: () => !!RIG && D.mode !== "boot" && D.mode !== "fallback", do: bodyDo, mode: () => D.mode };

  function directorAct(name, e0) {
    if (name === "pulse") { haloPulse = 1; return; }
    /* debug/review only (?debug=1): drive a whitelisted body action such as "stand" */
    if (name === "body" && flags.debug === "1") { const id = e0 && e0.detail && e0.detail.id; if (id) bodyDo(id); return; }
    if (name === "listen") { noteActive(); G.lastType = D.clock; if (D.mode === "seated" && !busy && D.clock >= (D.cmdSitUntil || 0)) D.wantStand = true; return; }
    /* a reply is in flight: she writes straight away (seated: the book comes down to the table in front of her; standing: she turns to the table) */
    if (name === "think") { busy = true; D.busyClock = D.clock; D.lastActive = D.clock; D.wantStand = false; if (D.mode === "standing") D.forceWrite = true; return; }
    if (name === "teach" || name === "nod") {
      busy = false; noteActive(); replies += 1;
      if (D.mode === "seated") D.wantStand = false; /* answer from the chair, looking at the visitor */
      if (D.mode === "writing") D.leaving = true;  /* straighten up from the table to answer */
      D.talk = true; D.talkUntil = D.clock + (name === "nod" ? 3.2 : 4.2);
      if (FACE && Math.random() < 0.4) FACE.cue("smile", 1.6);
      D.onTalkDone = () => { if (FACE && Math.random() < 0.75) FACE.cue("smile", 2.4, true); D.noteUntil = D.clock + NOTE_S; /* then she notes it down in the book */ if (unlocked < LAYERS.length) { unlocked += 1; saveUnlocked(unlocked); applyAttachments(sage, unlocked); } };
      return;
    }
    noteActive();
  }
  if (RIG) {
    sage.visible = false;
    for (const ev of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(ev, noteActive, { passive: true }); /* engaging her: she stands to attend */
    for (const ev of ["pointermove", "wheel"]) window.addEventListener(ev, () => { /* a moving pointer is noticed, not obeyed: keeps her up if already up, and now and then earns a glance */
      if (D.mode === "standing" || D.mode === "writing") D.lastActive = D.clock;
      else if (D.mode === "seated" && D.clock > G.glanceCool) { if (Math.random() < 0.35) { G.glanceUntil = D.clock + 2.6; G.glanceCool = D.clock + 12; if (FACE) FACE.cue("attentive", 2.2); } else G.glanceCool = D.clock + 4; }
    }, { passive: true });
  }

  /* Wide chat (min-width 900px, half-right scroll): ease Sage and the round table into
     the centre of the left half with a camera view-offset. The camera does not move.
     Ease ~0.4s in and out. Cleared at once when the width drops below 900px or the
     snow-globe is running, so the globe's own camera is never shifted. */
  function wideChatOpen() {
    return !!(CHAT_WIDE.matches && chatOpen());
  }
  function applyChatViewOffset() {
    const w = window.innerWidth, h = window.innerHeight;
    const e = chatViewT * chatViewT * (3 - 2 * chatViewT);
    const shift = w * 0.25 * e;
    if (shift > 0.5) camera.setViewOffset(w, h, shift, 0, w, h);
    else if (camera.view) camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }
  function updateChatViewOffset(dt) {
    const globeOn = document.body.classList.contains("sage-globe") || globeBlend > 0.02;
    const want = (!globeOn && wideChatOpen()) ? 1 : 0;
    if (globeOn || !CHAT_WIDE.matches) chatViewT = 0;
    else if (reduce.matches) chatViewT = want;
    else if (chatViewT < want) chatViewT = Math.min(want, chatViewT + (dt || 0) / CHAT_VIEW_S);
    else if (chatViewT > want) chatViewT = Math.max(want, chatViewT - (dt || 0) / CHAT_VIEW_S);
    applyChatViewOffset();
  }
  function frameGlobeCamera(el) {
    if (!sage) return false;
    if (globeCam.view) globeCam.clearViewOffset();
    const seated = !!(RIG && D && (D.mode === "seated" || D.mode === "sitting"));
    _gLook.set(sage.position.x, seated ? 1.02 : 1.22, sage.position.z);
    if (bookNode && bookNode.visible) {
      bookNode.getWorldPosition(_gBook);
      _gLook.lerp(_gBook, 0.12);
      _gLook.y = seated ? 1.02 : 1.2;
    }
    /* Dec 13 (Guest audit B5): on a phone the globe keeps Sage AND her current station framed together: the Universe screen while she
       gestures at it, the place a tour went to, else her table and book. It pulls back as far as the pair needs. */
    let span = 0;
    const st = (GESTURE_ON && UNI.t >= 0 && typeof uniTarget === "function") ? uniTarget(_gBook) : (TOUR.want && TOUR.place ? _gBook.copy(TOUR.look) : null);
    if (st) { span = Math.hypot(st.x - _gLook.x, st.z - _gLook.z); _gLook.lerp(st, 0.42); _gLook.y = Math.min(1.6, Math.max(_gLook.y, (st.y + _gLook.y) / 2)); }
    _gDir.set(camera.position.x - _gLook.x, 0, camera.position.z - _gLook.z);
    if (_gDir.lengthSq() < 1e-4) _gDir.set(0, 0, 1);
    _gDir.normalize();
    /* the hall is round: pulling far back puts the globe camera behind a wall, so past ~4.6 m it widens the lens instead */
    const dist = Math.min(4.6, (seated ? 2.3 : 2.5) + span * 0.6);
    globeFov = span > 0.05 ? Math.min(78, Math.max(GLOBE_FOV, THREE.MathUtils.radToDeg(2 * Math.atan((span / 2 + 0.9) / dist)))) : GLOBE_FOV;
    globeCam.position.set(_gLook.x + _gDir.x * dist, _gLook.y + (seated ? 0.28 : 0.38), _gLook.z + _gDir.z * dist);
    globeCam.up.set(0, 1, 0);
    globeCam.lookAt(_gLook);
    const r = el.getBoundingClientRect();
    globeCam.aspect = Math.max(0.5, r.width) / Math.max(0.5, r.height);
    globeCam.fov = globeFov;
    globeCam.near = 0.1;
    globeCam.far = 40;
    globeCam.updateProjectionMatrix();
    return r.width >= 8 && r.height >= 8 ? r : null;
  }
  function renderSageView(dt) {
    updateContact();
    if (typeof shelfLib === "function" && D && D.mode !== "shelve") { const L = shelfLib(); if (L) L.update(dt || 0.016); }
    if (WALK_PRE) { try { WALK_PRE(camera, dt || 0); } catch (e) { WALK_PRE = null; console.warn("walk hook off", e && e.message); } }
    updateChatViewOffset(dt || 0);
    if (document.body.classList.contains("sage-globe") && !SD.want) { SD.t = SD.to = 0; }
    const el = document.getElementById("sage-globe");
    const want = !!(document.body.classList.contains("sage-globe") && !document.body.classList.contains("sage-globe-out") && el && !el.hidden);
    const target = want ? 1 : 0;
    if (reduce.matches) globeBlend = target;
    else {
      const k = 1 - Math.exp(-(dt || 0.016) * 7);
      globeBlend += (target - globeBlend) * k;
      if (Math.abs(globeBlend - target) < 0.01) globeBlend = target;
    }
    const r = (want || globeBlend > 0.02) && el ? frameGlobeCamera(el) : null;
    if (r && window.CKWSageBook && CKWSageBook.syncGlobeClip) CKWSageBook.syncGlobeClip();
    if (globeBlend >= 0.995 && r) {
      const dpr = renderer.getPixelRatio();
      const x = Math.round(r.left * dpr);
      const y = Math.round((renderer.domElement.clientHeight - r.bottom) * dpr);
      const w = Math.max(1, Math.round(r.width * dpr));
      const h = Math.max(1, Math.round(r.height * dpr));
      const cw = renderer.domElement.width, ch = renderer.domElement.height;
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, cw, ch);
      renderer.setClearColor(scene.background, 1);
      renderer.clear();
      renderer.setScissorTest(true);
      renderer.setViewport(x, y, w, h);
      renderer.setScissor(x, y, w, h);
      renderer.render(scene, globeCam);
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, cw, ch);
      return;
    }
    renderer.setScissorTest(false);
    if (globeBlend > 0.02 && r) {
      /* mid-open / mid-close: lerp the view toward the orb framing, without moving the room camera */
      const t = globeBlend * globeBlend * (3 - 2 * globeBlend);
      globeCam.position.lerpVectors(camera.position, globeCam.position, t);
      const lookFrom = new THREE.Vector3();
      camera.getWorldDirection(lookFrom);
      lookFrom.multiplyScalar(3).add(camera.position);
      globeCam.up.copy(camera.up);
      globeCam.lookAt(lookFrom.lerp(_gLook, t));
      globeCam.fov = camera.fov + (globeFov - camera.fov) * t;
      globeCam.aspect = camera.aspect + ((r.width / Math.max(0.5, r.height)) - camera.aspect) * t;
      globeCam.updateProjectionMatrix();
      renderer.render(scene, globeCam);
      return;
    }
    if (studyStep() > 0.001 && poseStudyCam()) { renderer.render(scene, studyCam); return; }
    if (tourStep() > 0.001 && poseTourCam()) { renderer.render(scene, tourCam); return; }
    if (gestureFrameStep(dt) > 0.001 && poseGestureCam()) { renderer.render(scene, tourCam); return; }
    if (POST && POST.on) { try { POST.render(camera); return; } catch (e) { POST.on = false; console.warn("ckw: post", e); } }
    renderer.render(scene, camera);
  }
  function tick() {
    requestAnimationFrame(tick);
    if (hidden) return; /* paused only while the tab is hidden; the 3D world keeps running while Sage's chat is open */
    const now = performance.now();
    /* reduced motion: the scene holds still, so redraw ~8 times a second for pose/turn controls only */
    if (reduce.matches && now - lastT < 120) return;
    const dt = Math.min(DT_MAX, (now - lastT) / 1000); lastT = now;
    stateT += dt;
    if (!reduce.matches) tAll += dt;
    if (RIG) { gazeRestore(); if (ALIVE) ALIVE.restore(); }
    if (WINGS) WINGS.restore();
    if (mixer) mixer.update(dt);
    if (RIG) { director(dt); if (ALIVE) { ALIVE.limit(); ALIVE.apply(dt, D.mode); } applyGaze(dt); if (ALIVE) ALIVE.post(); if (FACE) FACE.update(dt); }
    applyWingTuck(dt);
    if (WINGS && !reduce.matches) WINGS.update(dt, { tuck, mode: RIG ? D.mode : state, speed: ALIVE && ALIVE.GT ? ALIVE.GT.speed : 0, spread: wingSpread });
    if (COLL) { COLL.wings(dt); COLL.root(D.mode); }
    if (HAIR && !reduce.matches) HAIR.update(dt, sage, !(ALIVE && ALIVE.GT && ALIVE.GT.speed > 0.05));
    if (CONTACT && sage) { CONTACT.visible = sage.visible !== false; CONTACT.position.x = sage.position.x; CONTACT.position.z = sage.position.z; CONTACT.rotation.z = sage.rotation.y; }
    if (RIG && D.P) physFrame();
    /* round 2 quality governor (desktop only): if this machine can't hold ~30 fps for 4 s with the full room, step down once:
       render at 1x, drop the moonbeam/dust, the candle and bounce point lights, and halve the shadow map. ?govern=0 disables it. */
    if (!LITE && GOV.on && !GOV.done && !reduce.matches) {
      /* wall-clock (dt is capped, so it can't measure a slow machine): skip the first 3 s of loading, then average ~4 s of real frames */
      if (!GOV.t0) GOV.t0 = now; const el = (now - GOV.t0) / 1000;
      if (el > 3) { if (GOV.prev) { GOV.n++; GOV.sum += (now - GOV.prev) / 1000; } GOV.prev = now; }
      if (el > 7 && GOV.n >= 3) {
        const avg = GOV.sum / GOV.n; GOV.done = true; GOV.avg = Math.round(avg * 1000);
        if (avg > 0.034) {
          GOV.stepped = true;
          if (POST) POST.on = false; /* pass 3: the bloom is the first thing to go on a slow machine */
          renderer.setPixelRatio(1);
          if (hallGrp) { const mb = hallGrp.getObjectByName("MoonBeam"); if (mb) mb.visible = false; hallGrp.traverse((o) => { if (o.name === "CandleLight") o.visible = false; }); }
          if (bounce) bounce.visible = false;
          key.shadow.mapSize.set(1024, 1024); if (key.shadow.map) { key.shadow.map.dispose(); key.shadow.map = null; }
        }
      }
    }
    /* round 2: the lantern breathes very slightly (two slow sines + a faster shimmer), never a strobe */
    if (!reduce.matches) lantern.intensity = lantern.userData.base * (1 + 0.035 * Math.sin(tAll * 2.3) + 0.025 * Math.sin(tAll * 5.1 + 1.7) + 0.012 * Math.sin(tAll * 13.7));

    if (RIG) { key.target.position.set(sage.position.x, 1.0, sage.position.z); renderSageView(dt); return; }
    if (!NO_PACING && !posed && !busy && !quietRoom && !reduce.matches && !staticModel && !ix && flags.nofree !== "1") {
      nextAt -= dt;
      if (nextAt <= 0 && state !== "walk") {
        const n = pickFreeWill();
        if (n === "use_seat") { const e = pickEnt("seat"); if (!e || !startInteraction("seat", e, e.points[0])) startWalk(); }
        else if (n === "use_table") { const e = pickEnt("surface"); const pts = e && e.points.filter((q) => !q.blocked); if (!e || !pts.length || !startInteraction("surface", e, pts[Math.floor(Math.random() * pts.length)])) startWalk(); }
        else if (n === "walk") startWalk(); else setState(n);
        nextAt = (n === "walk" || n === "use_seat" || n === "use_table") ? 99 : (3 + Math.random() * 5);
      }
    }

    if (ix && ix.phase !== "goto") {
      updateInteraction(dt);
    } else if (!NO_PACING && state === "walk" && dest && !reduce.matches) {
      const dx = dest.x - sage.position.x, dz = dest.z - sage.position.z;
      const dist = Math.hypot(dx, dz);
      /* rigged: the Walking_Woman cycle's planted foot moves at about 1.17 m/s on a 1.72 m body, so move at that
         (scaled by the model scale) and her feet do not slide. The old procedural stand-in keeps 0.6. */
      const speed = (clipsReady ? WALK_MPS * modelScale : 0.6) * (action && clipsReady ? action.timeScale : 1);
      if (dist < 0.05 && route.length) {
        dest = route.shift();
      } else if (dist < 0.05 && walkLoop > 0) {
        walkLoop -= 1;
        startWalk();
      } else if (dist < 0.05 && onArrive) {
        const cb = onArrive; onArrive = null; cb();
      } else if (dist < 0.05) {
        dest = null;
        if (!busy) { setState("idle_pages"); nextAt = 3 + Math.random() * 3; }
        else setState("talk");
      } else {
        /* turn first, then go: no gliding sideways while she is still swinging round */
        let dy = Math.atan2(dx, dz) - yaw;
        while (dy > Math.PI) dy -= Math.PI * 2;
        while (dy < -Math.PI) dy += Math.PI * 2;
        const go = clipsReady ? THREE.MathUtils.clamp(1.6 - Math.abs(dy) * 1.3, 0, 1) : 1;
        const step = speed * dt * go;
        sage.position.x += dx / dist * Math.min(step, dist);
        sage.position.z += dz / dist * Math.min(step, dist);
        faceToward(dest.x, dest.z, dt, clipsReady ? 3.2 : 2.4);
        tWalk += dt;
      }
    } else if (manualYaw != null) {
      yaw = lerp(yaw, manualYaw, Math.min(1, dt * 8)); sage.rotation.y = yaw;
    } else if (flags.yaw != null && posed) {
      yaw = parseFloat(flags.yaw) || 0; sage.rotation.y = yaw;
    } else if (state !== "walk" && !dest && !ix) {
      /* settle facing the viewer, slightly toward the table */
      faceToward(sage.position.x + 0.35, sage.position.z + 1, dt, 1.2);
    }
    if (lookTarget && bones.Head && state !== "walk" && !clipsReady) {
      const hd = bones.Head;
      hd.rotation.y = lerp(hd.rotation.y || 0, lookTarget.x * 0.35, 0.05);
      hd.rotation.x = lerp(hd.rotation.x || 0, 0.12 - lookTarget.y * 0.12, 0.05);
    }
    key.target.position.set(sage.position.x, 1.0, sage.position.z);

    if (!usingGLB) poseProcedural(reduce.matches ? "pause" : state, state === "walk" ? tWalk : state === "stride" ? tWalkFixed : stateT, reduce.matches ? 1 : dt);

    if (!reduce.matches) {
      for (let i = 0; i < seeds.length; i++) {
        let y = mp.getY(i) + dt * (0.04 + seeds[i] * 0.06);
        if (y > 2.6) y = 0.05;
        mp.setY(i, y);
        mp.setX(i, mp.getX(i) + Math.sin(tAll * 0.5 + seeds[i] * 20) * dt * 0.02);
      }
      mp.needsUpdate = true;
    }

    renderSageView(dt);
  }
  tick();
}

boot().catch((e) => failTo2D(e && e.message ? e.message : e));
