/* The Kingdom Calendar (Dec 11): a framed wall calendar in Sage's hall, hung on the wall just to the Paragon-bookcase side of the Writing Wall
   (see sage-board.js). Dark oak frame with a gold inner line, a parchment face with a green KINGDOM CALENDAR header, iron hanging chains and a
   brass nail. The face is a CanvasTexture of the REAL current month (visitor's own clock): month and year, day-of-week headers, the full
   six-week grid, and today ringed in Clover gold on green. It redraws only when the date changes, and only while it is on screen.
   Click it (or press C) and a month-view panel opens with previous / next month and a Today button.
   Guest-safe by construction: dates only. No events, no names, no member data and no network calls. The panel says plainly that personal and
   connected member calendars live behind paid-member login.
   API (also on window.sageCalendar):  open() close() toggle()  state() -> { open, year, month, today }  hits -> meshes for the click ray
   Text is drawn on the canvas or set with textContent; nothing here injects markup. No external files, no CDNs. */
import * as THREE from "./vendor/three.module.min.js";
import { MONTHS, DOW, monthGrid, addMonths, dayKey, MIN_YEAR, MAX_YEAR } from "./sage-calendar-grid.js?v=1";

/* Where it hangs: an angle on the wall circle (three.js cylinder convention, x = r sin th, z = r cos th). The Writing Wall is at th = 0 (= 2 pi);
   Paragon's D: and E: cases are at th = 4.50 and 4.18. 5.80 puts the calendar's near edge about 0.9 m from the board's ledge, on that side. */
export const CAL_TH = 5.80;
const LW = 512, LH = 640;           /* logical face size in px */
const FW = 0.98, FH = FW * LH / LW; /* face 0.98 x 1.225 m */
const CY = 1.78;                    /* centre height, level with the Writing Wall's centre */
const T = 0.09, BD = 0.1;           /* frame stile width, frame depth */

function hn(i) { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function glowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.5, "rgba(255,255,255,0.3)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c);
}

/* ---------- the face ---------- */
const SERIF = "Georgia, 'Times New Roman', serif";
function drawFace(g, k, grid) {
  const W = LW * k, H = LH * k, s = (v) => v * k;
  /* parchment with a little grain and a darker edge */
  const pg = g.createLinearGradient(0, 0, W, H); pg.addColorStop(0, "#dccca4"); pg.addColorStop(0.55, "#d3c093"); pg.addColorStop(1, "#c8b385");
  g.fillStyle = pg; g.fillRect(0, 0, W, H);
  for (let i = 0; i < 900; i++) { g.fillStyle = hn(i * 1.9) > 0.5 ? "rgba(255,248,225," + (0.02 + hn(i * 4.3) * 0.04).toFixed(3) + ")" : "rgba(80,55,20," + (0.03 + hn(i * 2.1) * 0.06).toFixed(3) + ")"; g.fillRect(hn(i * 3.7) * W, hn(i * 5.3) * H, s(1 + hn(i * 7.1) * 2), s(1 + hn(i * 9.7) * 1.5)); }
  const vg = g.createRadialGradient(W / 2, H / 2, H * 0.3, W / 2, H / 2, H * 0.75); vg.addColorStop(0, "rgba(60,40,10,0)"); vg.addColorStop(1, "rgba(60,40,10,0.32)");
  g.fillStyle = vg; g.fillRect(0, 0, W, H);
  /* header band: Clover green, gold rule */
  const hg = g.createLinearGradient(0, 0, 0, s(92)); hg.addColorStop(0, "#27503a"); hg.addColorStop(1, "#173325");
  g.fillStyle = hg; g.fillRect(0, 0, W, s(92));
  g.fillStyle = "#c9a44c"; g.fillRect(0, s(92), W, s(4)); g.fillStyle = "#e8cf8c"; g.fillRect(0, s(96), W, s(1.5));
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#f1dd9c"; g.font = "700 " + s(37) + "px " + SERIF; try { g.letterSpacing = s(3) + "px"; } catch (_) {}
  g.fillText("KINGDOM CALENDAR", W / 2, s(48));
  try { g.letterSpacing = "0px"; } catch (_) {}
  /* month and year */
  g.fillStyle = "#3a2714"; g.font = "700 " + s(50) + "px " + SERIF;
  g.fillText(grid.name + " " + grid.year, W / 2, s(150));
  /* day-of-week row */
  const gx = s(26), gw = W - gx * 2, cw = gw / 7;
  g.font = "700 " + s(21) + "px " + SERIF;
  DOW.forEach((d, i) => { g.fillStyle = i === 0 || i === 6 ? "#7a2a22" : "#4a3318"; g.fillText(d.toUpperCase(), gx + cw * (i + 0.5), s(205)); });
  g.fillStyle = "#a98a43"; g.fillRect(gx, s(226), gw, s(2.5));
  /* the grid: six weeks */
  const gy = s(236), rh = s(56);
  g.strokeStyle = "rgba(90,65,30,0.22)"; g.lineWidth = Math.max(1, s(1.2));
  for (let r = 0; r <= 6; r++) { g.beginPath(); g.moveTo(gx, gy + rh * r); g.lineTo(gx + gw, gy + rh * r); g.stroke(); }
  for (let c = 1; c < 7; c++) { g.beginPath(); g.moveTo(gx + cw * c, gy); g.lineTo(gx + cw * c, gy + rh * 6); g.stroke(); }
  grid.cells.forEach((cell, i) => {
    const cx = gx + cw * ((i % 7) + 0.5), cy = gy + rh * (Math.floor(i / 7) + 0.5);
    if (cell.today) {
      g.beginPath(); g.arc(cx, cy, s(23), 0, Math.PI * 2); g.fillStyle = "#2f7a46"; g.fill();
      g.lineWidth = s(3.2); g.strokeStyle = "#e3c27a"; g.stroke();
      g.fillStyle = "#fbf3d6"; g.font = "700 " + s(27) + "px " + SERIF;
    } else {
      g.fillStyle = !cell.inMonth ? "rgba(70,50,22,0.36)" : (cell.dow === 0 || cell.dow === 6) ? "#7a2a22" : "#33220f";
      g.font = (cell.inMonth ? "600 " : "400 ") + s(26) + "px " + SERIF;
    }
    g.fillText(String(cell.day), cx, cy + s(1));
  });
  /* foot line and a gold inner border */
  g.fillStyle = "rgba(58,39,20,0.72)"; g.font = "italic " + s(19) + "px " + SERIF;
  g.fillText("Click to open the calendar", W / 2, s(612));
  g.strokeStyle = "rgba(169,138,67,0.75)"; g.lineWidth = s(3); g.strokeRect(s(7), s(7), W - s(14), H - s(14));
}

/* ---------- the object ---------- */
export function makeCalendar(opts = {}) {
  const LITE = !!opts.lite, R = opts.R || 5.6;
  const K = LITE ? 0.75 : 1;
  const cv = document.createElement("canvas"); cv.width = Math.round(LW * K); cv.height = Math.round(LH * K);
  const g = cv.getContext("2d");
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
  if (LITE) { tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter; }
  let drawnKey = "";
  const repaint = () => { const now = new Date(); drawnKey = dayKey(now); drawFace(g, K, monthGrid(now.getFullYear(), now.getMonth(), now)); tex.needsUpdate = true; };
  repaint();

  const group = new THREE.Group(); group.name = "KingdomCalendar";
  const faceMat = LITE ? new THREE.MeshBasicMaterial({ map: tex, color: 0xe6e6e6 })
    : new THREE.MeshLambertMaterial({ map: tex, emissiveMap: tex, emissive: 0xffffff, emissiveIntensity: 0.5 });
  const face = new THREE.Mesh(new THREE.PlaneGeometry(FW, FH), faceMat); face.position.set(0, CY, BD - 0.004); group.add(face);
  const wood = new THREE.MeshLambertMaterial({ color: LITE ? 0x3a2918 : 0x5e432b, emissive: 0x1a0f06 });
  const gold = new THREE.MeshLambertMaterial({ color: 0xb8923f, emissive: 0x2e2008 });
  const iron = new THREE.MeshLambertMaterial({ color: 0x1d1a17 });
  const hits = [face];
  const box = (w, h, d, x, y, z, m, hit) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); group.add(o); if (hit) hits.push(o); return o; };
  /* frame: backing board, four rails, a gold line just inside */
  box(FW + T * 2, FH + T * 2, 0.04, 0, CY, 0.02, wood, true);
  box(FW + T * 2, T, BD, 0, CY + FH / 2 + T / 2, BD / 2, wood, true);
  box(FW + T * 2, T, BD, 0, CY - FH / 2 - T / 2, BD / 2, wood, true);
  box(T, FH, BD, -(FW / 2 + T / 2), CY, BD / 2, wood, true);
  box(T, FH, BD, FW / 2 + T / 2, CY, BD / 2, wood, true);
  const gl = 0.014, gz = BD - 0.012;
  box(FW + gl * 2, gl, 0.006, 0, CY + FH / 2 + gl / 2, gz, gold); box(FW + gl * 2, gl, 0.006, 0, CY - FH / 2 - gl / 2, gz, gold);
  box(gl, FH, 0.006, -(FW / 2 + gl / 2), CY, gz, gold); box(gl, FH, 0.006, FW / 2 + gl / 2, CY, gz, gold);
  /* iron corner brackets */
  const cx = FW / 2 + T / 2, cy = FH / 2 + T / 2;
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sy]) => { box(0.12, 0.03, 0.012, sx * (cx - 0.015), CY + sy * cy, BD + 0.004, iron); box(0.03, 0.12, 0.012, sx * cx, CY + sy * (cy - 0.015), BD + 0.004, iron); });
  /* hung from a brass nail by two iron chains (thin bars, angled) */
  const nailY = CY + FH / 2 + T + 0.3;
  box(0.04, 0.04, 0.02, 0, nailY, 0.03, gold);
  [-1, 1].forEach((sx) => {
    const dx = sx * (FW / 2 - 0.1), dy = nailY - (CY + FH / 2 + T), len = Math.hypot(dx, dy);
    const ch = box(0.012, len, 0.012, dx / 2, CY + FH / 2 + T + dy / 2, 0.035, iron); ch.rotation.z = Math.atan2(dx, dy);
    box(0.035, 0.035, 0.02, dx, CY + FH / 2 + T, 0.04, gold);
  });
  /* a faint warm pool on the stone around it, like the board's (an additive card, no new light) */
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex(), color: 0xffb865, transparent: true, opacity: LITE ? 0.16 : 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  pool.scale.set(2.6, 2.7, 1); pool.position.set(0, CY + 0.05, 0.005); group.add(pool);
  const th = CAL_TH;
  group.position.set((R - 0.05) * Math.sin(th), 0, (R - 0.05) * Math.cos(th)); group.rotation.y = th + Math.PI;   /* faces the room, like onWall() in sage-hall.js */

  /* the face only redraws when it is on screen (three.js skips onBeforeRender for off-screen meshes) and the date has changed */
  let lastCheck = 0, aniso = false;
  face.onBeforeRender = (renderer) => {
    if (!aniso) { aniso = true; try { tex.anisotropy = Math.min(LITE ? 1 : 4, renderer.capabilities.getMaxAnisotropy()); } catch (_) {} tex.needsUpdate = true; }
    const t = performance.now();
    if (t - lastCheck < 30000) return; lastCheck = t;
    if (dayKey(new Date()) !== drawnKey) repaint();
  };

  /* ---------- the panel ---------- */
  const P = { el: null, open: false, year: 0, month: 0, nodes: {} };
  const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  function build() {
    const root = mk("div", "ckc-panel"); root.id = "ckc-panel"; root.hidden = true; root.setAttribute("role", "dialog"); root.setAttribute("aria-labelledby", "ckc-title"); root.tabIndex = -1;
    const head = mk("div", "ckc-head"); const h = mk("h2", "ckc-title", "Kingdom Calendar"); h.id = "ckc-title";
    const x = mk("button", "ckc-x", "\u00d7"); x.type = "button"; x.setAttribute("aria-label", "Close the calendar (Escape)");
    head.appendChild(h); head.appendChild(x); root.appendChild(head);
    const nav = mk("div", "ckc-nav");
    const prev = mk("button", "ckc-step", "\u2039"); prev.type = "button"; prev.setAttribute("aria-label", "Previous month");
    const label = mk("div", "ckc-month", ""); label.id = "ckc-month"; label.setAttribute("aria-live", "polite");
    const next = mk("button", "ckc-step", "\u203a"); next.type = "button"; next.setAttribute("aria-label", "Next month");
    const today = mk("button", "ckc-today", "Today"); today.type = "button";
    nav.appendChild(prev); nav.appendChild(label); nav.appendChild(next); nav.appendChild(today); root.appendChild(nav);
    const table = mk("table", "ckc-grid"); table.setAttribute("aria-labelledby", "ckc-month");
    const thead = mk("thead"); const hr = mk("tr");
    DOW.forEach((d) => { const c = mk("th", null, d); c.scope = "col"; hr.appendChild(c); }); thead.appendChild(hr); table.appendChild(thead);
    const tbody = mk("tbody"); const cells = [];
    for (let r = 0; r < 6; r++) { const tr = mk("tr"); for (let c = 0; c < 7; c++) { const td = mk("td"); tr.appendChild(td); cells.push(td); } tbody.appendChild(tr); }
    table.appendChild(tbody); root.appendChild(table);
    root.appendChild(mk("p", "ckc-note", "No events are shown on this wall calendar yet."));
    root.appendChild(mk("p", "ckc-note ckc-private", "Your own calendar, and any calendars you connect, live behind paid-member login. They are never shown here, and guests see dates only."));
    document.body.appendChild(root);
    x.addEventListener("click", close);
    prev.addEventListener("click", () => go(-1)); next.addEventListener("click", () => go(1)); today.addEventListener("click", () => { const n = new Date(); P.year = n.getFullYear(); P.month = n.getMonth(); render(); });
    root.addEventListener("keydown", (e) => {
      if (e.key === "PageUp") { go(-1); e.preventDefault(); } else if (e.key === "PageDown") { go(1); e.preventDefault(); }
    });
    P.el = root; P.nodes = { label, cells, prev, next, today, x };
  }
  function go(d) { const m = addMonths(P.year, P.month, d); P.year = m.year; P.month = m.month; render(); }
  function render() {
    const n = new Date(), grid = monthGrid(P.year, P.month, n), N = P.nodes;
    N.label.textContent = grid.name + " " + grid.year;
    grid.cells.forEach((c, i) => {
      const td = N.cells[i]; td.textContent = String(c.day);
      td.className = (c.inMonth ? "" : "ckc-out ") + (c.dow === 0 || c.dow === 6 ? "ckc-wknd " : "") + (c.today ? "ckc-today-cell" : "");
      if (c.today) td.setAttribute("aria-current", "date"); else td.removeAttribute("aria-current");
    });
    N.prev.disabled = P.year * 12 + P.month <= MIN_YEAR * 12; N.next.disabled = P.year * 12 + P.month >= MAX_YEAR * 12 + 11;
  }
  function open() {
    if (!P.el) build();
    const n = new Date(); P.year = n.getFullYear(); P.month = n.getMonth(); render();
    P.el.hidden = false; P.open = true; document.body.classList.add("ckc-open");
    try { P.nodes.x.focus({ preventScroll: true }); } catch (_) {}
    window.dispatchEvent(new CustomEvent("ckw:calendar", { detail: { open: true } }));
  }
  function close() {
    if (!P.el || !P.open) return;
    P.el.hidden = true; P.open = false; document.body.classList.remove("ckc-open");
    if (P.el.contains(document.activeElement)) { try { document.activeElement.blur(); } catch (_) {} }
    window.dispatchEvent(new CustomEvent("ckw:calendar", { detail: { open: false } }));
  }
  const toggle = () => (P.open ? close() : open());
  const state = () => ({ open: P.open, year: P.year, month: P.month, monthName: MONTHS[P.month] || "", today: dayKey(new Date()), faceDay: drawnKey });

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && P.open) { close(); return; }
    if (e.key !== "c" && e.key !== "C") return;
    const t = e.target, tag = t && t.tagName;
    if (e.ctrlKey || e.metaKey || e.altKey || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || (t && t.isContentEditable) || document.body.classList.contains("sage-open")) return;
    toggle();
  });

  /* hover on the wall (mouse only): the face brightens a little and the pointer shows it can be clicked */
  let hover = false;
  const hook = () => {
    const canvas = document.getElementById("ckw-yard-canvas");
    if (!canvas) { setTimeout(hook, 800); return; }
    const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let pend = null, raf = 0;
    const set = (on) => {
      if (on === hover) return; hover = on;
      if (LITE) faceMat.color.setHex(on ? 0xffffff : 0xe6e6e6); else faceMat.emissiveIntensity = on ? 0.75 : 0.5;
      if (on) canvas.style.cursor = "pointer"; else if (canvas.style.cursor === "pointer") canvas.style.cursor = "";
    };
    const test = () => {
      raf = 0; const e = pend; pend = null; const A = window.__CKW_SAGE3D;
      if (!e || !A || !A.camera || window.CKW_WALK_LOOK) { set(false); return; }
      const r = canvas.getBoundingClientRect(); ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, A.camera()); set(ray.intersectObjects(hits, false).length > 0);
    };
    canvas.addEventListener("pointermove", (e) => { if (e.pointerType === "touch") return; pend = e; if (!raf) raf = requestAnimationFrame(test); });
    canvas.addEventListener("pointerleave", () => set(false));
  };
  hook();

  const api = { open, close, toggle, state, hits, mesh: face };
  window.sageCalendar = api;
  group.userData.calendar = api;
  return group;
}
