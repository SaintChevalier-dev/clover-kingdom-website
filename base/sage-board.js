/* The Writing Wall (Dec 10): a framed slate on the wall BEHIND the visitor at spawn (the hall's back wall, angle 0), so when you turn
   around from the round table you find Sage's chalkboard. She writes on it: a title and a few short lines, in hand-lettered chalk.
   Immersion: dark slate in an oak frame with a gold inner line, a chalk ledge with a stick and an eraser, a brass lamp bar. No office whiteboard.
   Text is drawn on a CanvasTexture (never HTML), redrawn only when something changes: while a write-on is running (new letters are
   drawn onto the existing canvas, never the whole board again) and once when it ends. The mesh is only ticked when it is actually on
   screen (three.js skips onBeforeRender for off-screen meshes), so a board you are not looking at costs nothing.
   Font: Caveat (SIL OFL, base/assets/fonts/Caveat-OFL.txt), self-hosted, loaded with the FontFace API (CSP: font-src falls back to 'self').
   API (also on window.sageBoard):
     write(lines | {title, lines}, opts)  a title + up to 6 lines of chalk text (opts.instant skips the write-on)
     draw({title, items:[...]}, opts)     a drawing; items are {type:'box'|'circle'|'line'|'arrow'|'path'|'text'|'label'|'image', ...}
                                          positions are percents of the area below the title (x 0-100, y 0-100); items may have id,
                                          color ('white','yellow','blue','pink','green'); arrows/lines can join shapes by {from:id, to:id};
                                          label = text with a leader to {to:[x,y]} or {toId}; image = same-origin png/jpg/webp only
     parts({title, center, parts:[{label, note}]})   an illustrated parts breakdown: the thing in the middle, numbered callouts to up to 6 parts
     clear(), skip(), state()             wipe, finish the write-on now, { title, lines, mode, total, shown, done, atBoard }
     say(reply, question)                 the chat hook: a ```board JSON block draws it; else key lines of the answer are written
     show() / back() / toggle()           glide to a reading spot facing the board / back to where you stood (key B toggles)
   Events: window "ckw:board" with detail {title, lines} or {items} or {kind:'parts',...} (or a string reply) writes too.
   The chat hook watches #sage-log (a MutationObserver), so base.js needs no change: it hides the ```board block from the chat text, writes
   the board, and adds a small note "Sage has written on the board behind you" with a "Turn to the board" / "Turn back" button.
   Specs are validated in sage-board-text.js (types, clamps, same-origin images only); the page never trusts a reply's JSON. */
import * as THREE from "./vendor/three.module.min.js";
import { cleanInput, keyLines, cleanSpec, parseBoardBlock } from "./sage-board-text.js?v=2";

const FONT_URL = "/base/assets/fonts/caveat-600-latin.woff2?v=1";
const LW = 1024, LH = 576;                 /* logical board size; the canvas is this on desktop and 5/8 of it on phones */
const CPS = 30;                            /* letters per second */
const DEFAULT = { title: "Welcome to the Clover Kingdom", lines: ["Talk with Sage. Ask her anything.", "Earn essence as you talk and explore.", "Wander the hall: shelves and a door await."] };

function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
/* ---------- the slate ---------- */
function slateBg(g, w, h, k) {
  const gr = g.createLinearGradient(0, 0, w, h);
  gr.addColorStop(0, "#1b2420"); gr.addColorStop(0.55, "#222c27"); gr.addColorStop(1, "#18201c");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 1400; i++) { g.fillStyle = hn(i * 1.7) > 0.5 ? "rgba(255,255,255," + (0.012 + hn(i * 4.1) * 0.03).toFixed(3) + ")" : "rgba(0,0,0," + (0.05 + hn(i * 2.3) * 0.09).toFixed(3) + ")"; g.fillRect(hn(i * 3.3) * w, hn(i * 5.9) * h, (1 + hn(i * 7.7) * 2) * k, (1 + hn(i * 9.1) * 1.5) * k); }
  g.lineCap = "round";
  for (let i = 0; i < 9; i++) { /* old eraser swipes: pale arcs, barely there */
    g.strokeStyle = "rgba(225,228,215," + (0.014 + hn(i * 6.1) * 0.02).toFixed(3) + ")"; g.lineWidth = (12 + hn(i * 2.2) * 22) * k;
    const x = hn(i * 8.3) * w * 0.8 + w * 0.1, y = hn(i * 1.9) * h * 0.8 + h * 0.1;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + (hn(i * 3.1) - 0.3) * 200 * k, y - 40 * k, x + (60 + hn(i * 4.4) * 240) * k, y + (hn(i * 5.5) - 0.5) * 60 * k); g.stroke();
  }
  const v = g.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.68); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,0.42)");
  g.fillStyle = v; g.fillRect(0, 0, w, h);
  g.strokeStyle = "rgba(235,232,215,0.16)"; g.lineWidth = 2 * k; g.strokeRect(18 * k, 18 * k, w - 36 * k, h - 36 * k);
}
function glowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.5, "rgba(255,255,255,0.3)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

export function makeBoard(opts = {}) {
  const LITE = !!opts.lite, R = opts.R || 5.6;
  const reduce = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const K = LITE ? 0.625 : 1;                       /* canvas scale */
  const cv = document.createElement("canvas"); cv.width = Math.round(LW * K); cv.height = Math.round(LH * K);
  const g = cv.getContext("2d");
  const bg = document.createElement("canvas"); bg.width = cv.width; bg.height = cv.height;
  slateBg(bg.getContext("2d"), cv.width, cv.height, K);
  g.drawImage(bg, 0, 0);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  if (LITE) { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; }

  /* --- the object: slate, oak frame, gold line, ledge with chalk and eraser, brass lamp bar, a faint warm pool on the stone --- */
  const FW = 2.3, FH = FW * LH / LW, BD = 0.11;       /* slate 2.30 x 1.29 m */
  const CY = 1.78;                                    /* centre height: the slate spans 1.13 to 2.42 m */
  const group = new THREE.Group(); group.name = "WritingWall";
  const slateMat = LITE ? new THREE.MeshBasicMaterial({ map: tex, color: 0xe0e0e0 })
    : new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.55 });
  const slate = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), slateMat); slate.position.set(0, CY, 0.098); group.add(slate);
  const wood = new THREE.MeshLambertMaterial({ color: LITE ? 0x3a2918 : 0x5e432b, emissive: 0x1a0f06 });
  const gold = new THREE.MeshLambertMaterial({ color: 0xb8923f, emissive: 0x2e2008 });
  const box = (w, h, d, x, y, z, m) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); group.add(o); return o; };
  const T = 0.11; /* frame stile width */
  box(FW + T * 2, FH + T * 2, 0.04, 0, CY, 0.02, wood);                       /* backing board */
  box(FW + T * 2, T, BD, 0, CY + FH / 2 + T / 2, BD / 2, wood);               /* top rail */
  box(FW + T * 2, T, BD, 0, CY - FH / 2 - T / 2, BD / 2, wood);               /* bottom rail */
  box(T, FH, BD, -(FW / 2 + T / 2), CY, BD / 2, wood);                        /* stiles */
  box(T, FH, BD, FW / 2 + T / 2, CY, BD / 2, wood);
  const gl = 0.016, gz = BD + 0.045;                                          /* gold inner line, just inside the frame */
  box(FW + gl * 2, gl, 0.006, 0, CY + FH / 2 + gl / 2, gz - 0.04, gold); box(FW + gl * 2, gl, 0.006, 0, CY - FH / 2 - gl / 2, gz - 0.04, gold);
  box(gl, FH, 0.006, -(FW / 2 + gl / 2), CY, gz - 0.04, gold); box(gl, FH, 0.006, FW / 2 + gl / 2, CY, gz - 0.04, gold);
  box(FW + T * 2 + 0.1, 0.07, 0.16, 0, CY - FH / 2 - T - 0.035, 0.08, wood);   /* the ledge */
  box(FW + T * 2 + 0.1, 0.012, 0.165, 0, CY - FH / 2 - T - 0.002, 0.083, gold);
  const chalk = box(0.09, 0.016, 0.016, -0.55, CY - FH / 2 - T + 0.008, 0.1, new THREE.MeshLambertMaterial({ color: 0xece8da, emissive: 0x2a2a24 })); chalk.rotation.y = 0.35;
  box(0.2, 0.05, 0.07, 0.62, CY - FH / 2 - T + 0.025, 0.1, new THREE.MeshLambertMaterial({ color: 0x6b2a22, emissive: 0x1a0806 }));          /* eraser block */
  box(0.2, 0.012, 0.072, 0.62, CY - FH / 2 - T + 0.056, 0.1, new THREE.MeshLambertMaterial({ color: 0xcfc6b0 }));                                /* its felt */
  const lamp = box(0.9, 0.03, 0.03, 0, CY + FH / 2 + T + 0.14, 0.15, gold);     /* brass lamp bar */
  box(0.02, 0.2, 0.02, -0.3, CY + FH / 2 + T + 0.05, 0.1, gold); box(0.02, 0.2, 0.02, 0.3, CY + FH / 2 + T + 0.05, 0.1, gold);
  const glow = glowTex();
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glow, color: 0xffb865, transparent: true, opacity: LITE ? 0.2 : 0.26, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  pool.scale.set(4.4, 2.8, 1); pool.position.set(0, CY + 0.1, 0.005); group.add(pool);                 /* warm light on the stone around the frame */
  group.position.set(0, 0, R - 0.05); group.rotation.y = Math.PI;                                         /* wall angle 0, facing the room */

  /* --- the writing --- */
  const S = { title: "", lines: [], items: [], total: 0, t: 0, drawn: 0, dirty: false, animating: false, fontOK: false, want: null, last: 0, mode: "text", ep: 0, back: null };
  const FAM = (px) => "600 " + px + "px CKChalk, 'Segoe Print', 'Bradley Hand', 'Chalkboard SE', cursive";
  const COL = { white: "244,241,228", yellow: "248,224,120", blue: "140,200,245", pink: "245,150,170", green: "150,225,160" };
  function wrap(text, maxW, px) {
    g.font = FAM(px * K);
    const words = text.split(" "), out = []; let cur = "";
    words.forEach((w) => { const t = cur ? cur + " " + w : w; if (g.measureText(t).width / K <= maxW || !cur) cur = t; else { out.push(cur); cur = w; } });
    if (cur) out.push(cur);
    return out;
  }
  const textW = (str, px) => { g.font = FAM(px * K); return g.measureText(str).width / K; };
  /* Everything on the board is a list of timed items (letters, chalk segments, clover marks, pictures). layout() builds the list for
     the current note or drawing; the draw loop paints the ones whose time has come, so a write-on never repaints what is already there. */
  function layout(model) {
    const items = []; let tt = 0, n = 0, y = 0;
    const MX = 112, TOP = 40, BOT = LH - 46, GAP = 12;
    const drawMode = model.kind === "draw" || model.kind === "parts";
    const TPX = drawMode ? 56 : 66, BPX = 44, LHB = 1.1;
    const letters = (str, x0, baseY, px, align, c) => {
      const total = textW(str, px); const sx = align === "center" ? x0 - total / 2 : align === "right" ? x0 - total : x0;
      g.font = FAM(px * K);
      for (let i = 0; i < str.length; i++) {
        const ch = str[i], pre = g.measureText(str.slice(0, i)).width / K;
        if (ch !== " ") items.push({ k: "c", ch, x: sx + pre, y: baseY + (hn(++n * 3.9) - 0.5) * 3.2, a: (hn(n * 6.1) - 0.5) * 0.06, px, c: c || "white", t: tt });
        tt += ch === " " ? 0.5 / CPS : 1 / CPS;
      }
      tt += 0.1;
    };
    const seg = (x1, y1, x2, y2, c, dur) => { items.push({ k: "l", x1, y1, x2, y2, c: c || "white", t: tt }); tt += dur; };
    /* a wobbly chalk stroke through points (pixels): split into short pieces with a little hand shake */
    const stroke = (pts, c, closed) => {
      const P = closed ? pts.concat([pts[0]]) : pts;
      for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], b = P[i + 1], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, m = Math.max(1, Math.ceil(len / 46));
        const nx = -(b[1] - a[1]) / len, ny = (b[0] - a[0]) / len; let px0 = a[0], py0 = a[1];
        for (let j = 1; j <= m; j++) {
          const f = j / m, w = j === m ? 0 : (hn(++n * 2.7) - 0.5) * 3.4;
          const qx = a[0] + (b[0] - a[0]) * f + nx * w, qy = a[1] + (b[1] - a[1]) * f + ny * w;
          seg(px0, py0, qx, qy, c, Math.max(0.018, (len / m) / 900)); px0 = qx; py0 = qy;
        }
      }
      tt += 0.06;
    };
    const arrowHead = (x1, y1, x2, y2, c) => { const a = Math.atan2(y2 - y1, x2 - x1), L = 24; stroke([[x2 - Math.cos(a - 0.45) * L, y2 - Math.sin(a - 0.45) * L], [x2, y2], [x2 - Math.cos(a + 0.45) * L, y2 - Math.sin(a + 0.45) * L]], c, false); };
    const ellipse = (cx, cy, rx, ry, c) => { const pts = [], N = 34, ph = hn(++n) * 6.28; for (let i = 0; i < N; i++) { const a = ph + i / N * 6.2832, w = 1 + Math.sin(i * 1.7) * 0.012; pts.push([cx + Math.cos(a) * rx * w, cy + Math.sin(a) * ry * w]); } pts.push(pts[0].slice()); stroke(pts, c, false); };
    const rect = (x, yy, w, h, c) => stroke([[x, yy], [x + w, yy], [x + w, yy + h], [x, yy + h]], c, true);
    /* wrapped text centred (or aligned) in a block: returns its height */
    const block = (str, x0, cy0, maxW, px, align, c, maxLines) => {
      let size = px, lines = wrap(str, maxW, size);
      while ((lines.length > (maxLines || 3) || lines.some((l) => textW(l, size) > maxW + 2)) && size > 24) { size -= 3; lines = wrap(str, maxW, size); }
      lines = lines.slice(0, maxLines || 3);
      const lh = size * 1.05, top = cy0 - (lines.length * lh) / 2 + size * 0.8;
      lines.forEach((l, i) => letters(l, x0, top + i * lh, size, align, c));
      return lines.length * lh;
    };
    const title = () => {
      y = TOP + TPX * 0.85;
      if (model.title) {
        const tl = wrap(model.title, LW - 160, TPX).slice(0, 2);
        tl.forEach((ln) => { letters(ln, LW / 2, y, TPX, "center"); y += TPX * 1.05; });
        const hw = Math.min(LW - 160, textW(tl[tl.length - 1], TPX)) / 2 + 8; y -= TPX * 1.05 - 18;
        const pts = []; for (let i = 0; i <= 14; i++) pts.push([LW / 2 - hw + (hw * 2) * i / 14, y + Math.sin(i * 0.9) * 2.4]);
        for (let i = 0; i < 14; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], "white", 0.035);
        tt += 0.2; y += 40;
      } else y += 8;
    };
    if (!drawMode) {
      y = TOP + TPX * 0.85;
      if (model.title) {
        const tl = wrap(model.title, LW - MX * 2, TPX).slice(0, 2);
        tl.forEach((ln) => { letters(ln, LW / 2, y, TPX, "center"); y += TPX * 1.05; });
        y -= TPX * 1.05 - 18;
        const hw = Math.min(LW - MX * 2, textW(tl[tl.length - 1], TPX)) / 2 + 6;
        for (let i = 0; i < 14; i++) seg(LW / 2 - hw + (hw * 2) * i / 14, y + Math.sin(i * 0.9) * 2.4, LW / 2 - hw + (hw * 2) * (i + 1) / 14, y + Math.sin((i + 1) * 0.9) * 2.4, "white", 0.035);
        tt += 0.2; y += 52;
      } else y += 8;
      let cut = false;
      model.lines.forEach((line) => {
        if (cut) return;
        const wl = wrap(line, LW - MX * 2 - 54, BPX);
        if (y + BPX * 0.3 + (wl.length - 1) * BPX * LHB > BOT) { cut = true; return; }
        items.push({ k: "k", x: MX + 14, y: y - BPX * 0.28, t: tt }); tt += 0.12;                                   /* a small chalk clover as the bullet */
        wl.forEach((ln) => { letters(ln, MX + 54, y, BPX, "left"); y += BPX * LHB; });
        y += GAP;
      });
      const used = y - GAP - TOP, shift = Math.max(0, Math.min(70, (BOT - TOP - used) * 0.45)); /* a short note sits a little below the top, not jammed against it */
      items.forEach((it) => { if (it.k === "l") { it.y1 += shift; it.y2 += shift; } else it.y += shift; });
    } else {
      title();
      const RX0 = 56, RX1 = LW - 56, RY0 = model.title ? Math.max(y + 8, 130) : 40, RY1 = LH - 44, RW = RX1 - RX0, RH = RY1 - RY0;
      const X = (v) => RX0 + v / 100 * RW, Y = (v) => RY0 + v / 100 * RH;
      const anchors = {};
      const edge = (a, tx, ty) => {                     /* where a line from this shape's middle toward (tx, ty) leaves its outline, plus a small gap */
        const dx = tx - a.cx, dy = ty - a.cy, d = Math.hypot(dx, dy) || 1;
        if (a.shape === "circle") return [a.cx + dx / d * (a.rx + 5), a.cy + dy / d * (a.ry + 5)];
        const k = Math.min(a.w / 2 / (Math.abs(dx) || 1e-6), a.h / 2 / (Math.abs(dy) || 1e-6));
        return [a.cx + dx * k + dx / d * 5, a.cy + dy * k + dy / d * 5];
      };
      const colorOf = (it) => it.color || "white";
      if (model.kind === "parts") {
        const c = model.center, np = model.parts.length, rows = Math.ceil(np / 2);
        const bw = 250, bh = Math.min(RH * 0.74, 300), cx = LW / 2, cy = RY0 + RH / 2, bx = cx - bw / 2, by = cy - bh / 2;
        const circle = c.shape === "circle", rr = Math.min(bh / 2, 135);
        if (circle) ellipse(cx, cy, rr, rr, "white"); else rect(bx, by, bw, bh, "white");
        block(c.label, cx, cy - (c.note ? 18 : 0), (circle ? rr * 1.5 : bw - 40), 46, "center", "white", 3);
        if (c.note) block(c.note, cx, cy + 40, (circle ? rr * 1.5 : bw - 40), 30, "center", "blue", 2);
        const LXR = (circle ? cx - rr : bx) - 84, RXL = (circle ? cx + rr : bx + bw) + 84;
        const rowY = (r) => RY0 + RH * (r + 0.5) / rows;
        model.parts.forEach((pt, i) => {
          const right = i % 2 === 1, r = Math.floor(i / 2), ry = rowY(r);
          let mx, my;
          if (circle) { my = Math.min(cy + rr * 0.8, Math.max(cy - rr * 0.8, ry)); mx = cx + (right ? 1 : -1) * Math.sqrt(Math.max(0, rr * rr - (my - cy) ** 2)); }
          else { my = Math.min(by + bh - 26, Math.max(by + 26, ry)); mx = right ? bx + bw : bx; }
          const colMaxW = right ? RX1 - RXL : LXR - RX0, tx = right ? RXL : LXR, align = right ? "left" : "right";
          const hasNote = !!pt.note, lh = 38, noteH = hasNote ? 32 : 0;
          const label = (i + 1) + ".  " + pt.label, lines = wrap(label, colMaxW, 36).slice(0, 2), total = lines.length * lh + noteH;
          let ly = ry - total / 2 + 30;
          lines.forEach((l, j) => { letters(l, tx, ly + j * lh, 36, align, "white"); });
          if (hasNote) letters(pt.note, tx, ly + lines.length * lh - 2, 28, align, "blue");
          const lx = right ? RXL - 12 : LXR + 12;                                  /* leader: from the label to the numbered marker on the shape */
          stroke([[lx, ry - 4], [mx + (right ? 17 : -17), my]], "yellow", false);
          ellipse(mx, my, 17, 17, "yellow");
          letters(String(i + 1), mx, my + 9, 26, "center", "yellow");
        });
      } else {
        model.items.forEach((it) => {              /* pass 1: where the named shapes are, so arrows can join them */
          if (!it.id) return;
          if (it.type === "box") anchors[it.id] = { shape: "box", cx: X(it.x + it.w / 2), cy: Y(it.y + it.h / 2), w: it.w / 100 * RW, h: it.h / 100 * RH };
          else if (it.type === "circle") anchors[it.id] = { shape: "circle", cx: X(it.x), cy: Y(it.y), rx: it.r / 100 * RW, ry: it.r / 100 * RW };
        });
        const sizePx = { s: 30, m: 38, l: 50 };
        model.items.forEach((it) => {
          const c = colorOf(it);
          if (it.type === "box") {
            const x = X(it.x), yy = Y(it.y), w = it.w / 100 * RW, h = it.h / 100 * RH; rect(x, yy, w, h, c);
            if (it.text) block(it.text, x + w / 2, yy + h / 2, w - 24, 36, "center", c, 3);
          } else if (it.type === "circle") {
            const cx = X(it.x), cy = Y(it.y), r = it.r / 100 * RW; ellipse(cx, cy, r, r, c);
            if (it.text) block(it.text, cx, cy, r * 1.5, 36, "center", c, 3);
          } else if (it.type === "line" || it.type === "arrow") {
            let x1 = X(it.x1), y1 = Y(it.y1), x2 = X(it.x2), y2 = Y(it.y2);
            if (it.from) { const a = anchors[it.from], b = anchors[it.to]; if (!a || !b) return; const p = edge(a, b.cx, b.cy), q = edge(b, a.cx, a.cy); x1 = p[0]; y1 = p[1]; x2 = q[0]; y2 = q[1]; }
            stroke([[x1, y1], [x2, y2]], c, false); if (it.type === "arrow") arrowHead(x1, y1, x2, y2, c);
          } else if (it.type === "path") {
            stroke(it.points.map((q) => [X(q[0]), Y(q[1])]), c, it.closed);
          } else if (it.type === "text" || it.type === "label") {
            const px = sizePx[it.size] || 38, x = X(it.x), yy = Y(it.y), w = it.w / 100 * RW;
            const hgt = block(it.text, x, yy, w, px, it.align, c, 3);
            if (it.type === "label") {
              let tx, ty; if (it.toId) { const a = anchors[it.toId]; if (!a) return; const p = edge(a, x, yy); tx = p[0]; ty = p[1]; } else { tx = X(it.to[0]); ty = Y(it.to[1]); }
              const half = Math.min(w, Math.max(...wrap(it.text, w, px).map((l) => textW(l, px)))) / 2 + 8;
              const sx = Math.abs(tx - x) > half ? x + Math.sign(tx - x) * half : x, sy = Math.abs(tx - x) > half ? yy : yy + Math.sign(ty - yy) * (hgt / 2 + 6);
              stroke([[sx, sy], [tx, ty]], c, false); ellipse(tx, ty, 6, 6, c);
            }
          } else if (it.type === "image") {
            const x = X(it.x), yy = Y(it.y), w = it.w / 100 * RW, h = it.h / 100 * RH, img = new Image(); img.src = it.src;
            items.push({ k: "i", img, x, y: yy, w, h, ep: 0, t: tt }); tt += 0.5; rect(x - 6, yy - 6, w + 12, h + 12, c);
          }
        });
      }
    }
    if (tt > 11) { const f = 11 / tt; items.forEach((it) => { it.t *= f; }); tt = 11; }  /* long drawings still finish in about eleven seconds */
    S.items = items; S.total = tt;
  }
  function drawItem(it) {
    const col = COL[it.c] || COL.white;
    if (it.k === "c") { g.save(); g.translate(it.x * K, it.y * K); g.rotate(it.a); g.font = FAM(it.px * K); g.fillStyle = "rgba(" + col + ",0.93)"; g.fillText(it.ch, 0, 0); g.fillStyle = "rgba(" + col + ",0.28)"; g.fillText(it.ch, 0.7 * K, 0.5 * K); g.restore(); }
    else if (it.k === "l") { g.strokeStyle = "rgba(" + col + ",0.82)"; g.lineWidth = 3.4 * K; g.lineCap = "round"; g.beginPath(); g.moveTo(it.x1 * K, it.y1 * K); g.lineTo(it.x2 * K, it.y2 * K); g.stroke(); }
    else if (it.k === "k") { g.fillStyle = "rgba(244,241,228,0.9)"; [[0, -6], [6, 0], [0, 6], [-6, 0]].forEach((o) => { g.beginPath(); g.arc((it.x + o[0]) * K, (it.y + o[1]) * K, 5.2 * K, 0, 6.2832); g.fill(); }); g.fillStyle = "#222c27"; g.beginPath(); g.arc(it.x * K, it.y * K, 1.6 * K, 0, 6.2832); g.fill(); }
    else if (it.k === "i") {
      const paint = () => { if (it.ep !== S.ep || !it.img.naturalWidth) return; const r = Math.min(it.w / it.img.naturalWidth, it.h / it.img.naturalHeight), w = it.img.naturalWidth * r, h = it.img.naturalHeight * r; g.globalAlpha = 0.92; g.drawImage(it.img, (it.x + (it.w - w) / 2) * K, (it.y + (it.h - h) / 2) * K, w * K, h * K); g.globalAlpha = 1; S.dirty = true; };
      it.ep = S.ep; if (it.img.complete) paint(); else it.img.onload = paint;
    }
  }
  function wipe() { g.drawImage(bg, 0, 0); S.drawn = 0; S.t = 0; S.ep++; }
  function start(model, instant) {
    S.title = model.title; S.lines = (model.lines || []).slice(); S.mode = model.kind === "draw" || model.kind === "parts" ? model.kind : "text"; S.want = null;
    layout(model); wipe();
    if (instant || reduce) { S.t = S.total + 1; S.animating = false; } else { S.animating = true; }
    S.last = 0; S.dirty = true;
  }
  function step(dt) {
    if (S.animating) S.t += dt;
    let n = S.drawn;
    while (n < S.items.length && S.items[n].t <= S.t) { drawItem(S.items[n]); n++; }
    if (n !== S.drawn) { S.drawn = n; S.dirty = true; }
    if (S.animating && S.t > S.total + 0.05 && S.drawn >= S.items.length) S.animating = false;
  }
  slate.onBeforeRender = (renderer) => {
    if (!S.fontOK) return;
    if (!S.maxAniso) { S.maxAniso = 1; try { tex.anisotropy = Math.min(LITE ? 1 : 4, renderer.capabilities.getMaxAnisotropy()); } catch (_) {} tex.needsUpdate = true; }
    if (S.want) start(S.want.model, S.want.instant);
    const now = performance.now(); let dt = S.last ? Math.min(0.25, (now - S.last) / 1000) : 0.016; if (now - S.last > 400) dt = 0.016; S.last = now;
    if (S.animating || S.drawn < S.items.length) step(dt);
    if (S.dirty) { tex.needsUpdate = true; S.dirty = false; }
  };

  /* --- the API --- */
  function queue(model, o) { S.want = { model, instant: !!(o && o.instant) }; S.title = model.title; S.lines = (model.lines || []).slice(); return state(); }
  function write(input, o) {
    if (input && typeof input === "object" && !Array.isArray(input) && (input.items || input.parts || input.kind === "parts" || input.kind === "draw")) return draw(input, o);
    const model = cleanInput(input); model.kind = "text";
    if (!model.title && !model.lines.length) return clear();
    return queue(model, o);
  }
  function draw(spec, o) { const m = cleanSpec(spec); if (!m) return write({ title: spec && spec.title, lines: ["(Sage could not draw that one.)"] }, o); return queue(m, o); }
  function parts(spec, o) { return draw(Object.assign({}, spec, { kind: "parts" }), o); }
  function clear() { S.want = null; S.title = ""; S.lines = []; S.items = []; S.total = 0; S.animating = false; S.mode = "text"; wipe(); S.dirty = true; tex.needsUpdate = true; return state(); }
  function skip() { if (S.want) { S.want.instant = true; } else { S.t = S.total + 1; S.animating = false; } }
  function fovState() { const A = window.__CKW_SAGE3D; const cam = A && A.camera && A.camera(); return { fov: cam ? +cam.fov.toFixed(1) : null, base: baseFov == null ? null : +baseFov.toFixed(1), wide: fovOn }; }
  function state() { return { title: S.title, lines: S.lines.slice(), mode: S.mode, total: S.items.length, shown: S.drawn, done: !S.want && !S.animating && S.drawn >= S.items.length, ready: S.fontOK, pending: !!S.want, atBoard: facing(), view: fovState() }; }
  /* Sage's reply: a fenced ```board block draws; anything else falls back to the key-line note. Returns what it wrote, or null. */
  function say(reply, question) {
    const b = parseBoardBlock(reply);
    if (b.had) { const m = cleanSpec(b.spec); if (m) { queue(m); return { kind: m.kind, title: m.title }; } }
    const k = keyLines(b.had ? b.text : reply, question); if (k) { write(k); return { kind: "text", title: k.title }; }
    return null;
  }

  /* --- turning to the board and back: a 0.9 s glide through the walk layer (its collision still applies) --- */
  let tween = 0;
  function camPose() {
    const A = window.__CKW_SAGE3D; if (!A || !A.camera) return null;
    const cam = A.camera(), dir = new THREE.Vector3(); cam.getWorldDirection(dir);
    return { x: cam.position.x, z: cam.position.z, yaw: Math.atan2(-dir.x, -dir.z), pitch: Math.asin(Math.max(-1, Math.min(1, dir.y))), dz: dir.z };
  }
  function facing() { const a = camPose(); return !!a && a.dz > 0.5; }
  function glide(to) {
    const W = window.__CKW_WALK, a = camPose(); if (!W || !a) return false;
    const dyaw = ((to.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    const t0 = performance.now(), D = reduce ? 1 : 900, id = ++tween;
    const tick = () => {
      if (id !== tween) return;
      const u = Math.min(1, (performance.now() - t0) / D), e = u * u * (3 - 2 * u);
      W.teleport(a.x + (to.x - a.x) * e, a.z + (to.z - a.z) * e); W.look(a.yaw + dyaw * e, a.pitch + (to.pitch - a.pitch) * e);
      if (u < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick); return true;
  }
  /* show(): walk to a reading spot square on to the board (spawn is only 0.8 m from this wall, too close to read it). Remembers where you were. */
  function show() {
    const a = camPose(); if (!a) return false;
    if (a.dz <= 0.5 || !S.back) S.back = { x: a.x, z: a.z, yaw: a.yaw, pitch: a.pitch };
    /* stand far enough back that the whole frame (about 2.7 x 1.7 m) fills about 80% of the view; the table keeps portrait phones at z 1.3 */
    const A = window.__CKW_SAGE3D.camera(), th = Math.tan((A.fov || 38) * Math.PI / 360), asp = A.aspect || 1.6;
    const d = Math.max((1.7 / 0.8) / (2 * th), (2.7 / 0.8) / (2 * th * asp)), tz = Math.max(1.3, Math.min(3.4, 5.49 - d));
    return glide({ x: 0, z: tz, yaw: Math.PI, pitch: 0.02 });
  }
  /* Phone portrait board view: the table keeps the reading spot at z 1.3, so a portrait phone (narrow aspect) sees only the middle of the
     board. While the visitor faces the board from the reading side on a portrait phone, the field of view eases wider until the whole
     frame and ledge fit across; it eases back to the normal view (50 on phones) as soon as they turn away or press Turn back. */
  const BOARD_Z = R - 0.05 - 0.1;                     /* the slate's face */
  const FIT_W = FW + T * 2 + 0.1 + 0.16;              /* frame + ledge, plus a little stone on each side */
  let baseFov = null, fovOn = false;
  function wantBoardFov(cam) {
    if (!(window.innerHeight > window.innerWidth) || window.innerWidth > 900) return false;
    const a = camPose(); if (!a || a.dz <= 0.6) return false;
    return BOARD_Z - cam.position.z > 2.2;            /* reading side only: turned around at spawn (0.8 m from the wall) stays as it is */
  }
  function fitFov(cam) {
    const d = BOARD_Z - cam.position.z, asp = cam.aspect || 0.5;
    const tanV = (FIT_W / 2) / (d * asp);
    return Math.min(80, Math.max(baseFov || 50, 2 * Math.atan(tanV) * 180 / Math.PI));
  }
  let fovLast = 0;
  function fovTick() {
    const A = window.__CKW_SAGE3D; if (!A || !A.camera) return;
    const cam = A.camera(), now = performance.now(), dt = fovLast ? Math.min(0.1, (now - fovLast) / 1000) : 0.016; fovLast = now;
    const want = wantBoardFov(cam);
    if (want && baseFov == null) baseFov = cam.fov;
    const target = want ? fitFov(cam) : (baseFov != null ? baseFov : cam.fov);
    if (!want && baseFov == null) return;
    const k = reduce ? 1 : 1 - Math.exp(-dt * 5);
    const next = cam.fov + (target - cam.fov) * k;
    if (Math.abs(next - target) < 0.05) {
      if (cam.fov !== target) { cam.fov = target; cam.updateProjectionMatrix(); }
      if (!want) { baseFov = null; fovOn = false; }
    } else { cam.fov = next; cam.updateProjectionMatrix(); }
    if (want) fovOn = true;
  }
  setInterval(fovTick, 40);                           /* cheap: a few numbers; keeps easing even when the board is off-screen */
  window.addEventListener("resize", () => { if (baseFov != null) setTimeout(fovTick, 0); });

  /* back(): the way back, to exactly where you stood and looked before show() (or the spawn view if you never used it) */
  function back() { const b = S.back || { x: 0.4, z: 4.8, yaw: 0, pitch: -0.25 }; const ok = glide(b); S.back = null; return ok; }
  function toggle() { return facing() ? back() : show(); }
  const api = { write, draw, parts, clear, skip, state, say, show, back, toggle, keyLines, parseBoardBlock, mesh: slate };

  /* font, then the welcome */
  const finish = () => { S.fontOK = true; write(DEFAULT); };
  try {
    if (window.FontFace && document.fonts) {
      const ff = new FontFace("CKChalk", "url(" + FONT_URL + ")", { weight: "600" });
      Promise.race([ff.load().then((f) => { document.fonts.add(f); }), new Promise((r) => setTimeout(r, 3000))]).catch(() => {}).then(finish);
    } else finish();
  } catch (_) { finish(); }

  window.sageBoard = api;
  try { boardHint(api); } catch (e) { console.warn("board hint", e && e.message); }
  window.addEventListener("ckw:board", (ev) => { if (ev && ev.detail) { const d = ev.detail; if (typeof d === "string") say(d, ""); else write(d); } });
  hookChat(api);
  window.addEventListener("keydown", (e) => {
    if (e.key !== "b" && e.key !== "B") return;
    const t = e.target, tag = t && t.tagName;
    if (e.ctrlKey || e.metaKey || e.altKey || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable) || document.body.classList.contains("sage-open")) return;
    toggle();
  });
  group.userData.board = api;
  return group;
}

/* Watch Sage's log. When a real answer to a question the visitor asked lands: a ```board block in it is hidden from the chat text and drawn
   on the board, otherwise its key lines are written; then a small in-world note offers "Turn to the board" (and back). */
function hookChat(api) {
  let seenYou = false, lastQ = "";
  const addNote = (p, log) => {
    const wrap = document.createElement("p"); wrap.className = "msg msg-board-note"; wrap.style.paddingLeft = "10px";
    const note = document.createElement("span"); note.textContent = "Sage has written on the board behind you. "; note.style.fontStyle = "italic";
    const btn = document.createElement("button"); btn.type = "button"; btn.className = "offer-chip place-chip"; btn.textContent = "Turn to the board";
    const sync = () => { btn.textContent = api.state().atBoard ? "Turn back" : "Turn to the board"; };
    btn.addEventListener("click", () => {
      const close = document.getElementById("sage-scroll-close"), compact = !(window.matchMedia && window.matchMedia("(min-width: 900px)").matches);
      const go = () => { api.toggle(); setTimeout(sync, 1200); setTimeout(sync, 2800); };
      if (compact && close && document.body.classList.contains("sage-open")) { close.click(); setTimeout(go, 560); } else go();
    });
    wrap.appendChild(note); wrap.appendChild(btn);
    log.querySelectorAll(".msg-board-note").forEach((n) => n.remove());      /* only the newest note stays */
    const near = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    p.insertAdjacentElement("afterend", wrap);
    if (near) log.scrollTop = log.scrollHeight;
  };
  const attach = () => {
    const log = document.getElementById("sage-log");
    if (!log) return false;
    new MutationObserver((muts) => {
      muts.forEach((m) => m.addedNodes.forEach((p) => {
        if (!p.classList || !p.classList.contains("msg") || p.classList.contains("msg-board-note")) return;
        if (p.classList.contains("msg-you")) { seenYou = true; lastQ = p.textContent || ""; return; }
        if (!seenYou || !p.classList.contains("msg-sage") || p.classList.contains("msg-thinking") || p.classList.contains("msg-offer")) return;
        try {
          let txt = ""; const tns = []; p.childNodes.forEach((c) => { if (c.nodeType === 3) { txt += c.nodeValue; tns.push(c); } });
          const had = /```\s*board/i.test(txt);
          if (had) {                                                          /* the JSON never shows up in the chat text */
            tns.forEach((c) => { c.nodeValue = parseBoardBlock(c.nodeValue).text; });
            if (!p.textContent.trim()) { if (tns[0]) tns[0].nodeValue = "I have drawn it on the board behind you."; }
          }
          const wrote = api.say(txt, lastQ);
          if (wrote) addNote(p, log);
        } catch (e) { console.warn("board hook", e && e.message); }
      }));
    }).observe(log, { childList: true });
    return true;
  };
  if (!attach()) document.addEventListener("DOMContentLoaded", attach, { once: true });
}

/* First visit, once per browser session: a small tappable line under the top bar, "Turn around: Sage's board is behind you". Tapping it
   walks to the reading spot in front of the board. It goes away by itself after 12 s, or as soon as the visitor turns to the board. */
function boardHint(api) {
  const KEY = "ckw-board-hint";
  try { if (sessionStorage.getItem(KEY) === "1") return; } catch (_) {}
  const coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  const el = document.createElement("button");
  el.type = "button"; el.id = "ckw-board-hint"; el.className = "ckw-board-hint";
  el.textContent = coarse ? "Turn around: Sage's board is behind you" : "Turn around: Sage's board is behind you (B)";
  let gone = false, poll = 0;
  const hide = () => { if (gone) return; gone = true; clearInterval(poll); el.classList.remove("show"); setTimeout(() => el.remove(), 700); };
  el.addEventListener("click", () => { hide(); api.show(); });
  const place = () => {
    const start = () => {
      try { sessionStorage.setItem(KEY, "1"); } catch (_) {}   /* counted as shown only once it is on screen */
      document.body.appendChild(el);
      requestAnimationFrame(() => el.classList.add("show"));
      setTimeout(hide, 12000);
      poll = setInterval(() => { if (api.state().atBoard) hide(); }, 500);
    };
    setTimeout(start, 2500);                          /* let the room and the walk hint settle first */
  };
  if (document.body) place(); else document.addEventListener("DOMContentLoaded", place, { once: true });
}
