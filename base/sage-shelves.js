/* The Library shelves (Dec 9): real, lit bookcases with individual books Sage can take down and put back.
   LEFT wall  = Paragon (Saint Chevalier's home PC): a "D" case and an "E" case, each with a small letter tag, under one shared "PARAGON" plaque.
   RIGHT wall = GitHub, the cloud shelf every seat can read and write: one wide case with a plaque.
   Each case is one merged carcass (1 draw call) and one InstancedMesh of books (1 draw call), so four cases cost eight draws; phones keep
   the same layout with fewer books per row. Books keep a colour family per case so the room reads as organised: D: oxblood and ember,
   E: deep teal, GitHub: ivory and silver-blue.
   No lights are added here except one small warm shelf light that moves to the case she is working at (see makeShelves().work).
   Procedural only: canvas textures and primitive boxes, no image files. */
import * as THREE from "./vendor/three.module.min.js";
import { roomSet, roomTex, PBR_OFF } from "./room-tex.js?v=1";
import { FEED_URL, unavailableCapacity, capacityFrom, mergeLastReading, barsFor, placardText } from "./disk-capacity.js?v=3";

function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/* Leather spine: a light base (the instance colour tints it) with raised ribs and tooling lines. */
function spineTex() {
  return canvasTex(32, 128, (g, w, h) => {
    g.fillStyle = "#d8d2c8"; g.fillRect(0, 0, w, h);
    [0.12, 0.88].forEach((y) => { g.fillStyle = "#a89c86"; g.fillRect(0, h * y - 3, w, 6); g.fillStyle = "#f2e2b0"; g.fillRect(0, h * y - 5, w, 1); g.fillRect(0, h * y + 4, w, 1); });
    [0.3, 0.5, 0.7].forEach((y) => { g.fillStyle = "rgba(0,0,0,0.18)"; g.fillRect(0, h * y, w, 3); g.fillStyle = "rgba(255,255,255,0.12)"; g.fillRect(0, h * y - 1, w, 1); });
    g.fillStyle = "#e9cf8a"; g.fillRect(w * 0.2, h * 0.38, w * 0.6, 2); g.fillRect(w * 0.2, h * 0.62, w * 0.6, 2); /* gilt title bands (no lettering) */
    const sh = g.createLinearGradient(0, 0, w, 0); sh.addColorStop(0, "rgba(0,0,0,0.35)"); sh.addColorStop(0.5, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.35)");
    g.fillStyle = sh; g.fillRect(0, 0, w, h);
  });
}

function woodTex() {
  const t = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = "#5a4430"; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 90; i++) { const x = hn(i * 3.1) * w, a = 0.05 + hn(i * 7.3) * 0.16; g.fillStyle = hn(i * 1.9) > 0.5 ? `rgba(20,12,6,${a})` : `rgba(150,110,70,${a * 0.7})`; g.fillRect(x, 0, 1 + hn(i * 5.7) * 2, h); }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function glowTex() {
  return canvasTex(128, 128, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(255,255,255,0.45)"); gr.addColorStop(0.6, "rgba(255,255,255,0.1)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  }, false);
}

/* Brass plaque: an engraved line of capitals on a worn brass plate. `text` is fixed by the code (never user text).
   `tint` (optional, draft 2026-12-22): disk-usage colours { top, mid, bottom, edge, text } from disk-capacity.js; null keeps brass. */
function drawPlaque(g, w, h, text, tint) {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, tint ? tint.top : "#d9b867"); gr.addColorStop(0.5, tint ? tint.mid : "#b8923f"); gr.addColorStop(1, tint ? tint.bottom : "#8c6a2a");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.strokeStyle = tint ? tint.edge : "#f0d78f"; g.lineWidth = 3; g.strokeRect(5, 5, w - 10, h - 10);
    g.strokeStyle = "rgba(60,40,10,0.7)"; g.lineWidth = 1.5; g.strokeRect(10, 10, w - 20, h - 20);
    let fs = 46; g.font = "700 " + fs + "px Georgia, 'Times New Roman', serif";
    while (fs > 20 && g.measureText(text).width > w - 40) { fs -= 2; g.font = "700 " + fs + "px Georgia, 'Times New Roman', serif"; } /* long names (CLOVER KINGDOM CONTENT) shrink to fit the plate */
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillStyle = "rgba(255,240,190,0.55)"; g.fillText(text, w / 2 + 1.5, h / 2 + 2.5);
    g.fillStyle = tint ? tint.text : "#2c1d08"; g.fillText(text, w / 2, h / 2 + 1);
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const k = (hn(i * 0.29) - 0.5) * 16; d[i] += k; d[i + 1] += k; d[i + 2] += k; }
    g.putImageData(img, 0, 0);
}
function plaqueTex(text, cw) {
  return canvasTex(cw || 512, 96, (g, w, h) => drawPlaque(g, w, h, text, null));
}
/* merge boxes into one geometry: position, normal, uv (scaled by size so the wood grain keeps its scale) */
function mergeBoxes(list) {
  const P = [], N = [], U = [], I = [];
  let base = 0;
  const m = new THREE.Matrix4(), nm = new THREE.Matrix3();
  list.forEach((b) => {
    const g = new THREE.BoxGeometry(b.w, b.h, b.d);
    m.makeTranslation(b.x, b.y, b.z); nm.getNormalMatrix(m);
    const p = g.attributes.position, n = g.attributes.normal, u = g.attributes.uv;
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
      P.push(v.x, v.y, v.z); N.push(n.getX(i), n.getY(i), n.getZ(i));
      const face = Math.floor(i / 4), su = face < 2 ? b.d : face < 4 ? b.w : b.w, sv = face < 2 ? b.h : face < 4 ? b.d : b.h;
      U.push(u.getX(i) * su * 1.6, u.getY(i) * sv * 1.6);
    }
    for (let i = 0; i < g.index.count; i++) I.push(g.index.getX(i) + base);
    base += p.count; g.dispose();
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(U, 2));
  geo.setIndex(I);
  return geo;
}

/* Paragon (Saint Chevalier 2026-12-13 5:3x PM CT): ONE plaque reading "PARAGON" centred above all the Paragon shelves, and each shelf carries a small
   tag with just its disk letter ("D", "E"). To add a disk later, add its letter to PARAGON_DISKS: the shelves lay out from the door-side
   anchor (D stays put) one PARAGON_STEP apart toward the window, and the PARAGON plaque re-centres over the whole group and widens with it. */
export const PARAGON_DISKS = ["D", "E"];
const PARAGON_A0 = 1.36, PARAGON_STEP = 0.32, PARAGON_W = 1.42;
const PARAGON_FAMS = [
  { h: [0.0, 0.045],  s: [0.5, 0.75],  l: [0.2, 0.36] },   /* D: oxblood and ember */
  { h: [0.47, 0.54],  s: [0.45, 0.65], l: [0.18, 0.32] },  /* E: deep teal */
  { h: [0.58, 0.66],  s: [0.25, 0.45], l: [0.30, 0.48] },  /* later disks: slate blue */
  { h: [0.08, 0.12],  s: [0.45, 0.65], l: [0.26, 0.42] }   /* later disks: amber */
];
/* C drive option (draft 2026-12-22, OFF by default): ?cdisk=1 adds a third Paragon shelf for C after E, toward the window.
   D and E keep their places and their case ids "d" and "e", which Sage's shelving code looks up; the new case id is "c".
   To make it the default later, set PARAGON_SHOW_C = true. */
export const PARAGON_SHOW_C = false;
/* Dec 23 2026: the third C shelf never ships. ?cdisk=1 no longer turns it on; C is shown combined with D on the left shelf. */
const SHOW_C = false;
const PARAGON_LAYOUT = SHOW_C ? [...PARAGON_DISKS, "C"] : PARAGON_DISKS;
/* The source cases. th = angle on the wall circle (three.js cylinder convention); the left wall is +a, the right wall is -a. */
const DEFS = [
  ...PARAGON_LAYOUT.map((disk, i) => ({ id: disk.toLowerCase(), side: "left", a: PARAGON_A0 - i * PARAGON_STEP, W: PARAGON_W, label: disk, tag: true, paragon: true, fam: PARAGON_FAMS[i % PARAGON_FAMS.length] })),
  /* Dec 13: the old GITHUB · CLOUD case is now CLOVER KINGDOM CONTENT, the Kingdom's own clickable shelf (content-shelf.js). The id stays "github" so the Library's source-shelf code keeps working. */
  { id: "github", side: "right", a: -1.2,  W: 2.5,  label: "CLOVER KINGDOM CONTENT", plaqueW: 2.0, content: true, fam: { h: [0.56, 0.64],  s: [0.12, 0.35], l: [0.48, 0.74] } }
];

const SHELF_STANDOFF = 1.85; /* metres from the case front to where Sage floats (+0.90 m over the old 0.95) */
const ROWS = 5, ROW_PITCH = 0.56, ROW0 = 0.22, CASE_H = 3.12, CASE_D = 0.34, SLOT = 0.115;

export function makeShelves(opts = {}) {
  const R = opts.R || 5.6, LITE = !!opts.lite;
  const group = new THREE.Group(); group.name = "LibraryShelves";
  const wood = woodTex();
  /* Round 2: CC0 "Fine Grained Wood" (Poly Haven) on the cases; desktop adds its normal, AO and roughness, and the book spines get a
     leather grain (normal + roughness) under their own colours. Phones: the colour map only. ?pbr=0 compares. */
  const caseMat = PBR_OFF ? new THREE.MeshLambertMaterial({ map: wood, color: LITE ? 0xa88a6a : 0xd8b890, emissive: 0x160d06 })
    : LITE ? new THREE.MeshLambertMaterial({ map: roomTex("wood_diff_256.jpg", true), color: 0xd0b498, emissive: 0x120a05 })
    : new THREE.MeshStandardMaterial(Object.assign(roomSet("wood", false, null, { norRes: "512", armRes: "512" }), { color: 0xe6d2bc, roughness: 1, metalness: 0, envMapIntensity: 0.5, emissive: 0x0c0703 }));
  const spineMat = (LITE || PBR_OFF) ? new THREE.MeshLambertMaterial({ map: spineTex(), color: 0xffffff, emissive: 0x1c130b })
    : new THREE.MeshStandardMaterial({ map: spineTex(), normalMap: roomTex("leather_nor_256.jpg", false, [1, 3]), roughnessMap: roomTex("leather_arm_256.jpg", false, [1, 3]), roughness: 1, metalness: 0, envMapIntensity: 0.6, emissive: 0x140d07 });
  const glow = glowTex();
  const bookGeo = new THREE.BoxGeometry(1, 1, 1);
  const cases = {};
  const tagSlots = {}; /* draft 2026-12-22: Paragon disk tags by letter */
  const TAG_PCT_W = 0.74; /* tag width while it shows a percent (the letter-only tag stays 0.36) */

  /* one soft warm shelf light, moved to whichever case she is working at (0 when nobody is) */
  const work = new THREE.PointLight(0xffc98a, 0, 5.5, 1.5);
  work.position.set(0, 2, 0);
  group.add(work);
  const lightState = { target: 0, cur: 0, at: null };

  const wm = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpS = new THREE.Vector3(), tmpP = new THREE.Vector3();
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

  const barSlots = {}; /* Dec 23 2026: percent bars on the Paragon shelves, by case id */
  const BAR_H = 0.15, BAR_Y = 0.1, BAR_Z = CASE_D + 0.056; /* on the front of the plinth (base) of the shelf; kept there (owner 3:13 AM CT: "on the bottom? that's tight. love it") */
  function barTexture(text, color, fill) {
    const cv = document.createElement("canvas"); cv.width = 512; cv.height = 112;
    const g = cv.getContext("2d"), w = cv.width, h = cv.height;
    g.fillStyle = "#120c06"; g.fillRect(0, 0, w, h);
    g.fillStyle = color; g.fillRect(6, 6, Math.max(0, (w - 12) * fill), h - 12);
    g.strokeStyle = "#c9a24e"; g.lineWidth = 6; g.strokeRect(3, 3, w - 6, h - 6);
    g.font = "700 64px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 10; g.strokeStyle = "rgba(0,0,0,0.85)"; g.strokeText(text, w / 2, h / 2 + 3);
    g.fillStyle = "#fff6dc"; g.fillText(text, w / 2, h / 2 + 3);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  /* left shelf ("d"): two bars side by side, C then D. right shelf ("e"): one bar, E. Hidden only until the first valid reading arrives; after that it stays (Dec 24 2026). */
  function makeBars(root, W, caseId) {
    const n = caseId === "d" ? 2 : 1, gap = 0.06, bw = (W - 0.04 - gap * (n - 1)) / n;
    const meshes = [];
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(bw, BAR_H), new THREE.MeshBasicMaterial({ transparent: false }));
      m.name = "DiskBar_" + caseId + "_" + i;
      m.position.set(-W / 2 + 0.02 + bw / 2 + i * (bw + gap), BAR_Y, BAR_Z);
      m.visible = false; root.add(m); meshes.push(m);
    }
    return { meshes, shown: null, bars: [] };
  }
  DEFS.forEach((def, ci) => {
    const W = def.W, th = Math.PI + def.a;
    const root = new THREE.Group(); root.name = "Case_" + def.id;
    /* carcass: back, sides, boards, plinth, crown, cornice */
    const parts = [
      { w: W, h: CASE_H, d: 0.04, x: 0, y: CASE_H / 2, z: 0.02 },
      { w: 0.07, h: CASE_H, d: CASE_D, x: -W / 2 - 0.035, y: CASE_H / 2, z: CASE_D / 2 },
      { w: 0.07, h: CASE_H, d: CASE_D, x: W / 2 + 0.035, y: CASE_H / 2, z: CASE_D / 2 },
      { w: W + 0.14, h: 0.2, d: CASE_D + 0.05, x: 0, y: 0.1, z: (CASE_D + 0.05) / 2 },              /* plinth */
      { w: W + 0.18, h: 0.12, d: CASE_D + 0.08, x: 0, y: CASE_H + 0.06, z: (CASE_D + 0.08) / 2 },    /* crown */
      { w: W + 0.24, h: 0.05, d: CASE_D + 0.14, x: 0, y: CASE_H + 0.145, z: (CASE_D + 0.14) / 2 }    /* cornice */
    ];
    for (let k = 0; k <= ROWS; k++) parts.push({ w: W, h: 0.035, d: CASE_D - 0.02, x: 0, y: ROW0 + k * ROW_PITCH, z: (CASE_D - 0.02) / 2 + 0.03 });
    const carcass = new THREE.Mesh(mergeBoxes(parts), caseMat);
    carcass.castShadow = !LITE; carcass.receiveShadow = !LITE;
    root.add(carcass);

    /* plaque on the crown */
    const plW = def.tag ? 0.36 : def.plaqueW ? Math.min(def.plaqueW, W * 0.9) : Math.min(1.25, W * 0.8); /* a Paragon disk tag is small */
    const plPx = def.tag ? 192 : plW > 1.25 ? Math.round(plW * 410) : 512; /* canvas width keeps the plate's aspect (96 px tall) */
    /* draft 2026-12-22: a Paragon disk tag keeps its own canvas so it can be repainted as "D 57.9%" in the usage colour */
    const tagCanvas = def.tag ? document.createElement("canvas") : null;
    let tagTex;
    if (tagCanvas) { tagCanvas.width = plPx; tagCanvas.height = 96; drawPlaque(tagCanvas.getContext("2d"), plPx, 96, placardText(def.id, def.label), null); /* letters only: percents live on the bars */ tagTex = new THREE.CanvasTexture(tagCanvas); tagTex.colorSpace = THREE.SRGBColorSpace; }
    /* draft 2026-12-22: a Paragon disk tag uses its own texture as a faint emissive map, so its letter and percent stay readable in shadow
       (the C shelf of the optional third shelf sits in the dark corner by the window). */
    const pm = new THREE.MeshStandardMaterial({ map: tagCanvas ? tagTex : plaqueTex(def.label, plPx), emissiveMap: tagCanvas ? tagTex : null, color: 0xffffff, roughness: 0.5, metalness: 0.55, emissive: tagCanvas ? 0x6a6a6a : 0x2a1c08 });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(plW, plW * 96 / plPx), pm);
    plaque.name = "Plaque_" + def.id;
    plaque.position.set(0, CASE_H + 0.06, CASE_D + 0.083); root.add(plaque);
    if (tagCanvas) tagSlots[def.id] = { caseId: def.id, text: placardText(def.id, def.label) };
    if (def.paragon && (def.id === "d" || def.id === "e")) barSlots[def.id] = makeBars(root, def.W, def.id);

    /* books: one slot per SLOT of width, every row; a few left empty so books can be moved */
    const M = Math.floor((W - 0.1) / SLOT);
    const slots = [];
    const fam = def.fam;
    const inst = new THREE.InstancedMesh(bookGeo, spineMat, ROWS * M);
    inst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    inst.frustumCulled = false; inst.castShadow = !LITE; inst.receiveShadow = false;
    const col = new THREE.Color();
    for (let r = 0; r < ROWS; r++) {
      let emptyLeft = 2 + (hn(ci * 17 + r * 3) > 0.5 ? 1 : 0);
      for (let s = 0; s < M; s++) {
        const i = r * M + s, seed = ci * 1000 + i;
        const x = -W / 2 + 0.05 + (s + 0.5) * ((W - 0.1) / M);
        const empty = emptyLeft > 0 && hn(seed * 1.7) < 0.2 && s > 0 && s < M - 1;
        if (empty) emptyLeft--;
        const w = SLOT * (0.62 + hn(seed * 2.3) * 0.32), h = 0.24 + hn(seed * 3.9) * 0.15, d = 0.18 + hn(seed * 5.1) * 0.08;
        const k = (n) => fam.h[0] + hn(seed * n) * (fam.h[1] - fam.h[0]);
        col.setHSL(k(4.4), fam.s[0] + hn(seed * 6.6) * (fam.s[1] - fam.s[0]), fam.l[0] + hn(seed * 8.8) * (fam.l[1] - fam.l[0]));
        if (hn(seed * 9.3) > 0.9) col.setHSL(0.11, 0.5, 0.42); /* the odd gilt-bound volume */
        const slot = { r, s, i, x, w, h, d, color: col.clone(), full: !empty, lean: (hn(seed * 11.1) - 0.5) * 0.05 };
        slots.push(slot);
        inst.setColorAt(i, col);
      }
    }
    /* guarantee: every row has at least two empty slots, not at the ends */
    const slotAt = (r, s) => slots[r * M + s];
    const bookMatrix = (sl, out) => {
      const bt = ROW0 + sl.r * ROW_PITCH + 0.0175;
      tmpP.set(sl.x, bt + sl.h / 2, 0.045 + sl.d / 2 + 0.01); tmpQ.setFromAxisAngle(new THREE.Vector3(0, 0, 1), sl.lean); tmpS.set(sl.w, sl.h, sl.d);
      return out.compose(tmpP, tmpQ, tmpS);
    };
    const refresh = (sl) => { if (sl.full) { bookMatrix(sl, wm); inst.setMatrixAt(sl.i, wm); } else inst.setMatrixAt(sl.i, ZERO); };
    slots.forEach(refresh);
    inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    root.add(inst);

    /* a faint warm pool on the books so the case reads as lit even when the work light is off */
    const poolMat = new THREE.MeshBasicMaterial({ map: glow, color: 0xffa54a, transparent: true, opacity: 0.12, blending: THREE.AdditiveBlending, depthWrite: false });
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.25, CASE_H * 0.95), poolMat);
    pool.position.set(0, CASE_H * 0.5, CASE_D + 0.06); root.add(pool);

    /* place on the wall */
    root.position.set((R - 0.15) * Math.sin(th), 0, (R - 0.15) * Math.cos(th)); root.rotation.y = th + Math.PI;
    group.add(root);
    root.updateMatrixWorld(true);

    root.userData.contentShelf = !!def.content;
    const c = { def, id: def.id, root, W, M, slots, inst, pool, poolMat, glowT: 0, th, label: def.label };
    /* world helpers (the hall sits at the origin, so local-to-world is just the case matrix) */
    c.local = (x, y, z, out) => out.set(x, y, z).applyMatrix4(root.matrixWorld);
    c.slotFront = (sl, out) => c.local(sl.x, ROW0 + sl.r * ROW_PITCH + 0.0175 + sl.h / 2, 0.045 + sl.d + 0.02, out);
    c.stand = (lx, out) => c.local(THREE.MathUtils.clamp(lx, -W / 2 + 0.3, W / 2 - 0.3), 0, CASE_D + SHELF_STANDOFF, out); /* 2026-12-13: stands SHELF_STANDOFF back from the case front (was 0.95) so wings, body and the pulled book stay clear of the wood */
    /* yaw (Sage faces +z at yaw 0) that looks from `from` toward the slot front */
    c.faceYaw = (from, sl) => { c.slotFront(sl, tmpP); return Math.atan2(tmpP.x - from.x, tmpP.z - from.z); };
    c.outDir = (out) => out.set(-Math.sin(th), 0, -Math.cos(th));   /* the room-ward direction */
    const qw = root.getWorldQuaternion(new THREE.Quaternion());
    c.quat = () => qw;

    /* choose a book to take down (does not move it yet) */
    c.pick = (prefRows) => {
      const rows = prefRows || [1, 2, 3, 2, 1];
      const full = slots.filter((s) => s.full && rows.includes(s.r));
      return full.length ? full[Math.floor(Math.random() * full.length)] : null;
    };
    /* take it out: hides its instance (the animated copy takes over) */
    c.take = (sl) => { sl.full = false; refresh(sl); inst.instanceMatrix.needsUpdate = true; return sl; };
    /* a free slot near `near` (same row preferred, then neighbours), never the one just emptied unless nothing else */
    c.emptySlot = (near, avoid) => {
      const free = slots.filter((s) => !s.full && s !== avoid && s.r >= 0);
      if (!free.length) return avoid || null;
      free.sort((a, b) => (Math.abs(a.x - near.x) + Math.abs(a.r - near.r) * 0.35) - (Math.abs(b.x - near.x) + Math.abs(b.r - near.r) * 0.35));
      const pool = free.slice(0, 3); return pool[Math.floor(Math.random() * pool.length)];
    };
    c.put = (sl, dims, color) => { sl.w = dims.w; sl.h = dims.h; sl.d = Math.min(dims.d, 0.26); sl.color = color.clone(); sl.full = true; refresh(sl); inst.setColorAt(sl.i, sl.color); inst.instanceMatrix.needsUpdate = true; inst.instanceColor.needsUpdate = true; };
    c.restore = (sl) => { sl.full = true; refresh(sl); inst.instanceMatrix.needsUpdate = true; };
    cases[def.id] = c;
  });

  /* the one PARAGON plaque, centred above every Paragon shelf (Saint Chevalier 2026-12-13) */
  const par = DEFS.filter((d) => d.paragon);
  if (par.length) {
    const aMid = (par[0].a + par[par.length - 1].a) / 2, th = Math.PI + aMid;
    const span = (par[0].a - par[par.length - 1].a) * (R - 0.15) + PARAGON_W + 0.24; /* outer width of the whole group, cornices included */
    const plW = Math.min(2.0 + 0.6 * (par.length - 2), span * 0.62), plH = plW * 96 / 820;
    const pm = new THREE.MeshStandardMaterial({ map: plaqueTex("PARAGON", 820), color: 0xffffff, roughness: 0.5, metalness: 0.55, emissive: 0x2a1c08 });
    const plaque = new THREE.Mesh(new THREE.PlaneGeometry(plW, plH), pm);
    plaque.name = "Plaque_paragon";
    const rr = R - 0.15 - (CASE_D + 0.10); /* a little proud of the shelf fronts, clear of the curved wall at its ends */
    plaque.position.set(rr * Math.sin(th), CASE_H + 0.17 + 0.10 + plH / 2, rr * Math.cos(th)); plaque.rotation.y = th + Math.PI;
    group.add(plaque);
  }

  /* the one animated book (spine to the room) plus its glow and a small title tooltip */
  const active = new THREE.Group(); active.name = "ShelfBook"; active.visible = false;
  const abMat = new THREE.MeshLambertMaterial({ map: spineMat.map, color: 0xffffff, emissive: 0x2a1c0c });
  const ab = new THREE.Mesh(bookGeo, abMat); ab.castShadow = !LITE; active.add(ab);
  const aura = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffd48a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
  aura.scale.set(0.7, 0.7, 1); active.add(aura);
  const motes = [];
  const moteMat = new THREE.SpriteMaterial({ map: glow, color: 0xffe2a8, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
  for (let i = 0; i < (LITE ? 4 : 8); i++) { const s = new THREE.Sprite(moteMat.clone()); s.scale.set(0.05, 0.05, 1); active.add(s); motes.push(s); }
  const tipCanvas = document.createElement("canvas"); tipCanvas.width = 512; tipCanvas.height = 64;
  const tipTex = new THREE.CanvasTexture(tipCanvas); tipTex.colorSpace = THREE.SRGBColorSpace;
  const tip = new THREE.Sprite(new THREE.SpriteMaterial({ map: tipTex, transparent: true, opacity: 0, depthWrite: false, depthTest: false, toneMapped: false }));
  tip.scale.set(1.28, 0.16, 1); tip.renderOrder = 10; tip.position.set(0, 0.46, 0); active.add(tip);
  group.add(active);

  /* sanitised, fixed-width tooltip: the caller already stripped paths and names; this only draws */
  function setTip(text) {
    const g = tipCanvas.getContext("2d"); g.clearRect(0, 0, 512, 64);
    if (!text) { tip.userData.on = false; tip.material.opacity = 0; return; }
    g.fillStyle = "rgba(14,10,6,0.82)"; const r = 14; g.beginPath(); g.moveTo(r, 4); g.lineTo(512 - r, 4); g.quadraticCurveTo(508, 4, 508, r); g.lineTo(508, 50); g.quadraticCurveTo(508, 60, 498, 60); g.lineTo(r, 60); g.quadraticCurveTo(4, 60, 4, 50); g.lineTo(4, r); g.quadraticCurveTo(4, 4, r, 4); g.fill();
    g.strokeStyle = "rgba(214,176,92,0.9)"; g.lineWidth = 2; g.stroke();
    g.font = "600 26px Georgia, serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#f4e6bf";
    let t = String(text); while (g.measureText(t).width > 470 && t.length > 4) t = t.slice(0, -2);
    g.fillText(t === text ? t : t + "…", 256, 33);
    tipTex.needsUpdate = true; tip.userData.on = true;
  }

  const base = new THREE.Vector3(0.08, 0.3, 0.2);
  const api = {
    group, cases, active, setTip,
    activeSet(sl, color) { base.set(sl.w, sl.h, sl.d); ab.scale.copy(base); abMat.color.copy(color); active.visible = true; },
    activeHide() { active.visible = false; setTip(null); aura.material.opacity = 0; motes.forEach((m) => { m.material.opacity = 0; }); },
    /* glow 0..1: aura, motes orbiting, tooltip fade */
    activeFx(glowV, tipV, t) {
      const gs = 1 + 0.5 * glowV; ab.scale.set(base.x * gs, base.y * gs, base.z * gs); abMat.emissiveIntensity = 1 + glowV;
      aura.material.opacity = 0.75 * glowV; const s = 0.55 + 0.25 * glowV; aura.scale.set(s, s * 1.15, 1);
      motes.forEach((m, i) => { const a = t * 1.8 + (i / motes.length) * Math.PI * 2, r = 0.2 + 0.05 * Math.sin(t * 2 + i); m.position.set(Math.cos(a) * r, 0.05 * Math.sin(a * 1.7 + i) , Math.sin(a) * r); m.material.opacity = 0.8 * glowV; });
      tip.material.opacity = tipV; 
    },
    caseGlow(id, v) { const c = cases[id]; if (!c) return; c.glowT = v; },
    /* Dec 23 2026 3:06 AM CT: placards keep letters only ("C & D", "E"). The percents are bars on the shelf base:
       left shelf C and D separately, right shelf E.
       Dec 24 2026 3:03-3:04 AM CT: no 30-minute rule. The bars stay at the last valid Paragon reading, however old, and
       change only when a newer valid reading arrives. A failed, empty, refused or partial re-read never clears a bar. */
    setCapacity(payload, now) {
      const view = mergeLastReading(api._capacity, capacityFrom(payload, now));
      for (const caseId of Object.keys(barSlots)) {
        const slot = barSlots[caseId], bars = barsFor(caseId, view);
        const key = JSON.stringify(bars.map((b) => b.text));
        if (slot.shown === key) continue;
        slot.shown = key; slot.bars = bars;
        slot.meshes.forEach((m, i) => {
          const b = bars[i];
          if (!b) { m.visible = false; return; }
          if (m.material.map) m.material.map.dispose();
          m.material.map = barTexture(b.text, b.color, b.fill); m.material.needsUpdate = true;
          m.visible = true;
        });
      }
      api._capacity = view;
      if (payload && payload.readAt && view.source) api._readAt = payload.readAt;
      return view;
    },
    readAt() { return api._readAt || null; },
    /* re-read the latest posted reading now (owner update ability, kept on the server; no panel is drawn) */
    async refresh() {
      try { const r = await fetch(FEED_URL, { cache: "no-store", credentials: "include" }); return api.setCapacity(r.ok ? await r.json() : null); }
      catch (_) { return api.capacity(); } /* a failed re-read leaves the bars as they are */
    },
    capacity() { return api._capacity || unavailableCapacity(); },
    /* what each tag shows now (review/test) */
    tagState() { const o = {}; for (const k in tagSlots) o[k] = { text: tagSlots[k].text }; return o; },
    /* what each shelf's bars show now (review/test) */
    barState() { const o = {}; for (const k in barSlots) o[k] = barSlots[k].bars.map((b) => ({ disk: b.disk, text: b.text, percent: b.percent, color: b.color })); return o; },
    /* the work light follows her: v is 0..1 */
    work(id, v) { lightState.target = v; if (id && cases[id]) { lightState.at = cases[id]; } },
    update(dt) {
      lightState.cur += (lightState.target - lightState.cur) * Math.min(1, dt * 3);
      const c = lightState.at;
      if (c) { c.local(0, 1.7, CASE_D + 0.75, tmpP); work.position.copy(tmpP); }
      work.intensity = 3.2 * lightState.cur;
      for (const k in cases) { const cc = cases[k]; const v = 0.12 + 0.3 * cc.glowT * (lightState.at === cc ? lightState.cur : 1); cc.poolMat.opacity += (v - cc.poolMat.opacity) * Math.min(1, dt * 4); }
    }
  };
  api.group.userData.api = api;
  try { if (typeof window !== "undefined") window.__CKW_SHELVES = api; } catch (_) {}
  /* draft 2026-12-22: read the same-origin feed, if one exists, now and every 60 s while the page is open.
     The bars show the last valid Paragon reading whatever its age, and change only for a newer valid reading. An empty, refused
     or failed re-read leaves the bars as they are; the placards keep their letters. ?capacity=off skips it (review). */
  if (typeof fetch === "function" && !/[?&]capacity=off\b/.test(location.search)) {
    /* credentials: the session cookie goes along, so a Members-only or owner-only visibility setting can recognise the viewer */
    const load = () => fetch(FEED_URL, { cache: "no-store", credentials: "include" }).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j) api.setCapacity(j); }).catch(() => {}); /* failed or refused: keep the bars showing */
    load();
    setInterval(load, 60000);
  }
  return api;
}

export const SHELF_IDS = DEFS.map((d) => d.id);
