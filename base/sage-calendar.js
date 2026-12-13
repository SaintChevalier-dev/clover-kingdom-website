/* THE AGENTIC CALENDAR: a wall display on the curved stone wall, on the other side of the Writing Wall from THE UNIVERSE portal
   (the board is at wall angle 0; the UNIVERSE is at +0.96; this was its mirror at -0.96, and on Dec 13 it moved to -0.694 so board, calendar, Outside Realm door and Paragon are evenly spaced).
   Dark slate-and-obsidian frame, brushed brass trim and emerald inlay, a brass AGENTIC CALENDAR plaque, and a curved 16:10 screen (2.88 x 1.80 m).
   The screen is one canvas (2048 x 1280 on desktop, 1280 x 800 on phones) drawn locally: the real month from the visitor's own clock with today in gold,
   a live clock, and an "Agentic Schedule" side panel. It invents nothing: until a feed is connected the panel says "none scheduled yet" and shows open slots.
   Feed hook (no network inside this file): window.sageCalendar.setEvents([{date:"YYYY-MM-DD", time:"HH:MM"?, title, lane?}]) or a window "ckw:calendar"
   event with detail {events:[...]} (or the array). Everything is cleaned in sage-calendar-data.js first (plain text, clamped, real dates only).
   ?calendarPreview=1 shows three clearly labelled SAMPLE rows for local review only.
   Dec 12 live feed: base/sage-calendar-feed.js fetches the public posts and calls setEvents(postsToEvents(posts)); days with posts glow emerald;
   the side panel lists upcoming posts (or the latest ones when nothing is ahead). A tap on the wall opens the Calendar Feed panel (sage-3d.js). */
import * as THREE from "./vendor/three.module.min.js";
import { MONTHS, DAYS, DAYS_LONG, LANES, monthGrid, keyOf, cleanEvents, upcoming, recent, eventDays, previewEvents, pad2 } from "./sage-calendar-data.js?v=5";

export const CALENDAR_TH = -0.694;                /* wall angle (three.js cylinder convention). Dec 13 (owner: "separated so its even"): moved from -0.96 toward the board so the gaps board|calendar, calendar|Outside Realm door and door|Paragon D are equal (~0.87 m) */
const OW = 3.6, OH = 2.52, B = 0.36;              /* outer frame 3.60 x 2.52 m, 0.36 m border (same footprint as the UNIVERSE portal) */
const SW = OW - 2 * B, SH = OH - 2 * B;           /* screen 2.88 x 1.80 m (16:10) */
const CY = 1.95;                                  /* screen centre height: frame spans 0.69 to 3.21 m, plaque above */
const DEPTH = 0.16, D0 = 0.035;                   /* slate slab: back face 4.5 cm inside the wall circle, front face 11.5 cm out */
const LW = 1280, LH = 800;                        /* logical drawing size of the screen */

/* bend a flat plane / box (x lateral, y up, z = thickness) onto the curved wall: d = standoff of its centre, Rw = wall radius at the group */
function bend(geo, Rw, d) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), dd = d + p.getZ(i), ph = x / Rw; p.setXYZ(i, (Rw - dd) * Math.sin(ph), y, Rw - (Rw - dd) * Math.cos(ph)); }
  geo.computeVertexNormals(); geo.computeBoundingSphere(); return geo;
}
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
const hn = (i) => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

/* slate border: near-black blue-green basalt, fine specks, an engraved brass hairline with notches and diamonds (geometric glyph marks, no text) */
function slateTex(w, h, vertical) {
  return canvasTex(w, h, (g) => {
    const gr = g.createLinearGradient(0, 0, vertical ? w : 0, vertical ? 0 : h);
    gr.addColorStop(0, "#101916"); gr.addColorStop(0.5, "#16211d"); gr.addColorStop(1, "#0c1311"); g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { g.fillStyle = hn(i * 1.7) > 0.5 ? "rgba(190,230,215," + (0.02 + hn(i * 4.1) * 0.05).toFixed(3) + ")" : "rgba(0,0,0," + (0.2 + hn(i * 2.3) * 0.2).toFixed(2) + ")"; g.fillRect(hn(i * 3.3) * w, hn(i * 5.9) * h, 1 + hn(i * 7.7) * 2, 1 + hn(i * 9.1) * 2); }
    g.strokeStyle = "rgba(0,0,0,0.75)"; g.lineWidth = 3; g.strokeRect(1.5, 1.5, w - 3, h - 3);
    g.strokeStyle = "rgba(120,170,150,0.25)"; g.lineWidth = 1.5; g.strokeRect(5, 5, w - 10, h - 10);
    const L = vertical ? h : w, T = vertical ? w : h, mid = T / 2;
    const at = (s, o) => (vertical ? [mid + o, s] : [s, mid + o]);
    g.strokeStyle = "rgba(214,176,92,0.9)"; g.lineWidth = Math.max(2, T * 0.025); g.beginPath(); const a = at(L * 0.04, 0), b = at(L * 0.96, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); g.stroke();
    const n = Math.floor(L / (T * 0.9));
    for (let k = 1; k < n; k++) {
      const s = (k / n) * L, big = k % 4 === 0, r = T * (big ? 0.11 : 0.05);
      const p = at(s, 0); g.save(); g.translate(p[0], p[1]); g.rotate(Math.PI / 4);
      g.fillStyle = big ? "rgba(46,200,150,0.95)" : "rgba(214,176,92,0.8)"; g.fillRect(-r, -r, r * 2, r * 2); g.restore();
      if (!big && k % 2 === 0) { const q1 = at(s, -T * 0.2), q2 = at(s, T * 0.2); g.strokeStyle = "rgba(214,176,92,0.45)"; g.lineWidth = 2; g.beginPath(); g.moveTo(q1[0], q1[1]); g.lineTo(q2[0], q2[1]); g.stroke(); }
    }
  });
}
function plaqueTex(text) {
  return canvasTex(1024, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, "#dcbc6b"); gr.addColorStop(0.5, "#b8923f"); gr.addColorStop(1, "#8c6a2a");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 700; i++) { g.fillStyle = "rgba(255,240,200," + (0.02 + hn(i * 1.3) * 0.05).toFixed(3) + ")"; g.fillRect(0, hn(i * 3.1) * h, w, 1); }   /* brushed grain */
    g.strokeStyle = "#f0d78f"; g.lineWidth = 4; g.strokeRect(6, 6, w - 12, h - 12);
    g.strokeStyle = "rgba(60,40,10,0.7)"; g.lineWidth = 2; g.strokeRect(13, 13, w - 26, h - 26);
    g.font = "700 64px Georgia, 'Times New Roman', serif"; g.textBaseline = "middle"; g.textAlign = "left";
    const sp = 9, ws = [...text].map((ch) => g.measureText(ch).width), total = ws.reduce((s, x) => s + x, 0) + sp * (text.length - 1);
    let x = (w - total) / 2, i = 0;
    for (const ch of text) { g.fillStyle = "rgba(255,240,190,0.55)"; g.fillText(ch, x + 2, h / 2 + 4); g.fillStyle = "#2c1d08"; g.fillText(ch, x, h / 2 + 2); x += ws[i++] + sp; }
  });
}

/* ---------- the screen ---------- */
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function spaced(g, str, x, y, sp, align) {
  const ws = [...str].map((ch) => g.measureText(ch).width), total = ws.reduce((s, v) => s + v, 0) + sp * (str.length - 1);
  let cx = align === "right" ? x - total : align === "center" ? x - total / 2 : x; const al = g.textAlign; g.textAlign = "left";
  [...str].forEach((ch, i) => { g.fillText(ch, cx, y); cx += ws[i] + sp; }); g.textAlign = al; return total;
}
const GOLD = "#e3c27a", GOLD_D = "#b8923f", CREAM = "#f3ead2", DIM = "#7f9288", EMER = "#34d3a0";
const SERIF = "Georgia, 'Times New Roman', serif", SANS = "system-ui, 'Segoe UI', Roboto, sans-serif";

function clockParts(now) {
  let tz = "", time = pad2(now.getHours()) + ":" + pad2(now.getMinutes());
  try {
    const f = new Intl.DateTimeFormat([], { hour: "numeric", minute: "2-digit", timeZoneName: "short" });
    const parts = f.formatToParts(now), z = parts.find((p) => p.type === "timeZoneName");
    tz = z ? z.value : ""; time = parts.filter((p) => p.type !== "timeZoneName").map((p) => p.value).join("").replace(/\s+/g, " ").trim();
  } catch (_) {}
  return { time, tz };
}

/* st = { now: Date, events: [clean], preview: bool, feed: bool } */
export function drawCalendar(g, w, h, st) {
  g.save(); g.scale(w / LW, h / LH); g.textBaseline = "alphabetic"; g.textAlign = "left";
  const now = st.now, todayKey = keyOf(now), y = now.getFullYear(), m = now.getMonth();
  const cells = monthGrid(y, m), evDays = eventDays(st.events);
  /* background: deep slate-emerald with a faint hex-dot lattice and a soft warm bloom behind the grid */
  const bg = g.createLinearGradient(0, 0, LW, LH); bg.addColorStop(0, "#07110e"); bg.addColorStop(0.55, "#0b1a16"); bg.addColorStop(1, "#060d0b"); g.fillStyle = bg; g.fillRect(0, 0, LW, LH);
  const bl = g.createRadialGradient(420, 330, 20, 420, 330, 560); bl.addColorStop(0, "rgba(227,194,122,0.10)"); bl.addColorStop(1, "rgba(227,194,122,0)"); g.fillStyle = bl; g.fillRect(0, 0, LW, LH);
  g.fillStyle = "rgba(52,211,160,0.07)";
  for (let r = 0; r < 26; r++) for (let c = 0; c < 44; c++) g.fillRect(c * 30 + (r % 2 ? 15 : 0), r * 31, 2, 2);
  /* header */
  const hd = g.createLinearGradient(0, 0, LW, 0); hd.addColorStop(0, "rgba(184,146,63,0.30)"); hd.addColorStop(1, "rgba(52,211,160,0.14)"); g.fillStyle = hd; g.fillRect(0, 0, LW, 64);
  g.fillStyle = GOLD_D; g.fillRect(0, 62, LW, 2);
  g.save(); g.translate(40, 32); g.rotate(Math.PI / 4); g.fillStyle = EMER; g.fillRect(-9, -9, 18, 18); g.strokeStyle = GOLD; g.lineWidth = 2; g.strokeRect(-14, -14, 28, 28); g.restore();
  g.font = "600 25px " + SANS; g.fillStyle = CREAM; spaced(g, "CLOVER KINGDOM CALENDAR", 72, 41, 4.5, "left");
  const ck = clockParts(now);
  g.textAlign = "right"; g.font = "600 20px " + SANS; const tzw = ck.tz ? g.measureText(ck.tz).width : 0; g.fillStyle = DIM; if (ck.tz) g.fillText(ck.tz, LW - 36, 43);
  g.font = "700 34px " + SANS; const tw = g.measureText(ck.time).width, tx = LW - 36 - (tzw ? tzw + 12 : 0); g.fillStyle = GOLD; g.fillText(ck.time, tx, 43);
  g.font = "600 22px " + SANS; g.fillStyle = EMER; g.fillText(DAYS[now.getDay()] + " " + now.getDate() + " " + MONTHS[m].slice(0, 3) + "  ·", tx - tw - 16, 41);
  g.textAlign = "left";
  /* month title */
  const GX = 24, GW = 796;
  g.font = "700 54px " + SERIF; const tg = g.createLinearGradient(0, 80, 0, 132); tg.addColorStop(0, "#f2d78e"); tg.addColorStop(1, "#b8923f"); g.fillStyle = tg;
  spaced(g, MONTHS[m] + "  " + y, GX + 2, 128, 6, "left");
  /* weekday row */
  const cw = GW / 7, ch = 92, GY = 192;
  g.font = "700 20px " + SANS; g.fillStyle = GOLD_D; g.textAlign = "center";
  DAYS.forEach((d, i) => { g.fillStyle = (i === 0 || i === 6) ? "#9ad9c1" : GOLD_D; spaced(g, d, GX + cw * i + cw / 2, 178, 3, "center"); });
  g.textAlign = "left"; g.fillStyle = "rgba(184,146,63,0.55)"; g.fillRect(GX, 184, GW, 1.5);
  /* the grid */
  cells.forEach((c, i) => {
    const col = i % 7, row = Math.floor(i / 7), x = GX + col * cw + 3, yy = GY + row * (ch + 0) + 3, w2 = cw - 6, h2 = ch - 6, isToday = c.key === todayKey;
    if (isToday) {
      g.save(); g.shadowColor = "rgba(255,206,100,0.85)"; g.shadowBlur = 22; const tg2 = g.createLinearGradient(0, yy, 0, yy + h2); tg2.addColorStop(0, "#f6dc92"); tg2.addColorStop(1, "#c79a40"); g.fillStyle = tg2; rr(g, x, yy, w2, h2, 10); g.fill(); g.restore();
      g.strokeStyle = "#fff0b8"; g.lineWidth = 2.5; rr(g, x, yy, w2, h2, 10); g.stroke();
    } else {
      g.fillStyle = c.inMonth ? "rgba(214,235,225,0.055)" : "rgba(214,235,225,0.02)"; rr(g, x, yy, w2, h2, 10); g.fill();
      g.strokeStyle = c.inMonth ? "rgba(184,146,63,0.38)" : "rgba(184,146,63,0.12)"; g.lineWidth = 1.5; rr(g, x, yy, w2, h2, 10); g.stroke();
    }
    g.font = (isToday ? "800 38px " : "600 32px ") + SANS; g.fillStyle = isToday ? "#1c1304" : c.inMonth ? CREAM : "rgba(150,170,160,0.38)";
    g.fillText(String(c.d), x + 13, yy + 42);
    if (isToday) { g.font = "800 15px " + SANS; g.fillStyle = "#3a2a08"; spaced(g, "TODAY", x + 13, yy + h2 - 12, 2.5, "left"); }
    if (evDays.has(c.key) && !isToday) { g.save(); g.shadowColor = "rgba(52,211,160,0.75)"; g.shadowBlur = 14; g.strokeStyle = "rgba(52,211,160,0.85)"; g.lineWidth = 2.5; rr(g, x, yy, w2, h2, 10); g.stroke(); g.restore(); }
    /* Dec 13: a gold dot per public activity, an emerald dot per Members activity (up to 3 in all; guests only ever get public rows) */
    if (evDays.has(c.key)) {
      const day = st.events.filter((e) => e.date === c.key), dots = day.filter((e) => e.vis !== "member").map(() => "p").concat(day.filter((e) => e.vis === "member").map(() => "m")).slice(0, 3);
      dots.forEach((t, k) => { g.beginPath(); g.arc(x + w2 - 18 - k * 16, yy + h2 - 18, 5.5, 0, 6.2832); g.fillStyle = t === "m" ? (isToday ? "#0d5a42" : EMER) : (isToday ? "#5a3f0d" : GOLD); g.fill(); if (!isToday) { g.lineWidth = 1.2; g.strokeStyle = "rgba(10,14,12,0.85)"; g.stroke(); } });
    }
  });
  /* right panel */
  const PX = 848, PW = LW - PX - 24;
  const pg = g.createLinearGradient(PX, 76, PX, LH - 44); pg.addColorStop(0, "rgba(52,211,160,0.07)"); pg.addColorStop(1, "rgba(184,146,63,0.05)"); g.fillStyle = pg; rr(g, PX, 78, PW, LH - 78 - 46, 14); g.fill();
  g.strokeStyle = "rgba(184,146,63,0.6)"; g.lineWidth = 2; rr(g, PX, 78, PW, LH - 78 - 46, 14); g.stroke();
  g.font = "700 25px " + SANS; g.fillStyle = GOLD; spaced(g, "AGENTIC SCHEDULE", PX + 22, 118, 4, "left");
  g.fillStyle = "rgba(184,146,63,0.5)"; g.fillRect(PX + 22, 130, PW - 44, 1.5);
  /* today card */
  const tY = 146; g.fillStyle = "rgba(0,0,0,0.28)"; rr(g, PX + 18, tY, PW - 36, 118, 10); g.fill(); g.strokeStyle = "rgba(52,211,160,0.35)"; g.lineWidth = 1.5; rr(g, PX + 18, tY, PW - 36, 118, 10); g.stroke();
  g.font = "800 84px " + SERIF; g.fillStyle = GOLD; g.fillText(String(now.getDate()), PX + 34, tY + 88);
  const dnW = g.measureText(String(now.getDate())).width;
  g.font = "700 26px " + SANS; g.fillStyle = CREAM; g.fillText(DAYS_LONG[now.getDay()], PX + 34 + dnW + 18, tY + 50);
  g.font = "600 19px " + SANS; g.fillStyle = DIM; g.fillText(MONTHS[m].slice(0, 3) + " " + y + " · today", PX + 34 + dnW + 18, tY + 76);
  const todays = st.events.filter((e) => e.date === todayKey);
  g.font = "600 20px " + SANS; g.fillStyle = todays.length ? EMER : "#a9b8af";
  g.fillText(todays.length ? todays.length + " scheduled today" : "Nothing scheduled today", PX + 34 + dnW + 18, tY + 104);
  /* upcoming runs */
  const ahead = upcoming(st.events, todayKey, 4), past = st.feed && !ahead.length ? recent(st.events, todayKey, 4) : [];
  const up = ahead.length ? ahead : past, rowH = 56; let ry = 316;
  g.font = "700 20px " + SANS; g.fillStyle = GOLD_D; spaced(g, st.feed ? (ahead.length ? "UPCOMING POSTS" : "LATEST POSTS") : "UPCOMING RUNS", PX + 22, 302, 3.5, "left");
  if (!up.length) {
    g.font = "600 21px " + SANS; g.fillStyle = CREAM; g.fillText(st.feed ? "No posts on the calendar yet." : "No agentic runs scheduled yet.", PX + 22, ry + 22);
    g.font = "500 18px " + SANS; g.fillStyle = DIM; g.fillText("The Kingdom has published none.", PX + 22, ry + 48); g.fillText("Slots open when a live feed is connected.", PX + 22, ry + 70);
    ry += 88; g.setLineDash([7, 6]);
    for (let k = 0; k < 2; k++) { g.strokeStyle = "rgba(184,146,63,0.4)"; g.lineWidth = 1.5; rr(g, PX + 22, ry + k * 46, PW - 44, 38, 8); g.stroke(); g.beginPath(); g.arc(PX + 42, ry + k * 46 + 19, 6, 0, 6.2832); g.strokeStyle = "rgba(52,211,160,0.55)"; g.stroke(); g.font = "500 17px " + SANS; g.fillStyle = "rgba(150,170,160,0.6)"; g.fillText("open slot", PX + 60, ry + k * 46 + 25); }
    g.setLineDash([]);
  } else {
    up.forEach((e, k) => {
      const yy = ry + k * rowH, d = new Date(+e.date.slice(0, 4), +e.date.slice(5, 7) - 1, +e.date.slice(8, 10));
      g.fillStyle = "rgba(0,0,0,0.3)"; rr(g, PX + 22, yy, PW - 44, rowH - 8, 8); g.fill(); g.strokeStyle = "rgba(52,211,160,0.4)"; g.lineWidth = 1.5; rr(g, PX + 22, yy, PW - 44, rowH - 8, 8); g.stroke();
      g.font = "700 18px " + SANS; g.fillStyle = GOLD; g.fillText(MONTHS[d.getMonth()].slice(0, 3) + " " + d.getDate() + (e.time ? "  " + e.time : ""), PX + 34, yy + 21);
      g.font = "600 19px " + SANS; g.fillStyle = CREAM; g.fillText(e.title, PX + 34, yy + 42);
      if (e.lane) { g.textAlign = "right"; g.font = "700 14px " + SANS; g.fillStyle = EMER; g.fillText(e.lane.toUpperCase(), PX + PW - 34, yy + 21); g.textAlign = "left"; }
    });
    ry += up.length * rowH;
  }
  /* lanes */
  g.font = "700 20px " + SANS; g.fillStyle = GOLD_D; spaced(g, "KINGDOM LANES", PX + 22, 580, 3.5, "left");
  /* subtitles wrap inside the column (measured, never clipped): row pitch 56 leaves room for a two-line subtitle */
  const LANE_W = 148, LANE_P = 56;
  LANES.forEach((l, i) => {
    const cx = PX + 22 + (i % 2) * ((PW - 44) / 2), cy = 590 + Math.floor(i / 2) * LANE_P;
    g.save(); g.translate(cx + 7, cy + 10); g.rotate(Math.PI / 4); g.fillStyle = "rgba(52,211,160,0.9)"; g.fillRect(-4.5, -4.5, 9, 9); g.restore();
    g.font = "700 18px " + SANS; g.fillStyle = CREAM; g.fillText(l[0], cx + 22, cy + 14);
    g.font = "500 15px " + SANS; g.fillStyle = DIM;
    const words = l[1].split(" "), rows = []; let cur = "";
    words.forEach((w) => { const t = cur ? cur + " " + w : w; if (cur && g.measureText(t).width > LANE_W) { rows.push(cur); cur = w; } else cur = t; });
    if (cur) rows.push(cur);
    rows.forEach((s, k) => g.fillText(s, cx + 22, cy + 32 + k * 16));
  });
  /* footer */
  g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(0, LH - 40, LW, 40); g.fillStyle = "rgba(184,146,63,0.5)"; g.fillRect(0, LH - 40, LW, 1.5);
  g.font = "500 18px " + SANS; g.fillStyle = DIM; g.fillText("Times in your own time zone · Guest view", 28, LH - 14);
  g.textAlign = "right"; const live = st.feed || st.preview;
  g.fillStyle = st.preview ? "#e8a24a" : live ? EMER : DIM; g.font = "700 17px " + SANS;
  const lab = st.preview ? "LOCAL PREVIEW · SAMPLE ROWS" : live ? "FEED · LIVE · " + st.events.length + (st.events.length === 1 ? " POST" : " POSTS") + " · TAP TO OPEN" : "FEED · NOT CONNECTED · LIVE-READY";
  g.fillText(lab, LW - 54, LH - 14); g.beginPath(); g.arc(LW - 36, LH - 20, 6, 0, 6.2832); if (live) g.fill(); else { g.strokeStyle = DIM; g.lineWidth = 2; g.stroke(); }
  g.textAlign = "left"; g.restore();
}

export function makeAgenticCalendar(opts = {}) {
  const R = opts.R || 5.6, LITE = !!opts.lite, th = opts.th != null ? opts.th : CALENDAR_TH;
  const Rw = R - 0.06;
  const group = new THREE.Group(); group.name = "AgenticCalendar";
  /* --- slate-and-obsidian frame: four curved slabs (top, bottom, left, right), the engraved face on the front only --- */
  const plainSlate = new THREE.MeshStandardMaterial({ color: 0x0f1714, roughness: 0.55, metalness: 0.3, emissive: 0x040a08 });
  const faceH = new THREE.MeshStandardMaterial({ map: slateTex(1024, 104, false), roughness: 0.42, metalness: 0.35, emissive: 0x0a1612, envMapIntensity: 1 });
  const faceV = new THREE.MeshStandardMaterial({ map: slateTex(104, 520, true), roughness: 0.42, metalness: 0.35, emissive: 0x0a1612, envMapIntensity: 1 });
  const slab = (w, h, cx, cy, segs, face, name) => {
    const geo = new THREE.BoxGeometry(w, h, DEPTH, segs, 1, 1); geo.translate(cx, CY + cy, 0); bend(geo, Rw, D0);
    const m = new THREE.Mesh(geo, [plainSlate, plainSlate, plainSlate, plainSlate, face, plainSlate]); m.name = name; m.castShadow = !LITE; m.receiveShadow = !LITE; group.add(m); return m;
  };
  slab(OW, B, 0, SH / 2 + B / 2, 60, faceH, "CalSlabTop"); slab(OW, B, 0, -(SH / 2 + B / 2), 60, faceH, "CalSlabBottom");
  slab(B, SH, -(SW / 2 + B / 2), 0, 2, faceV, "CalSlabLeft"); slab(B, SH, SW / 2 + B / 2, 0, 2, faceV, "CalSlabRight");
  /* --- brushed brass: inner lip around the screen, outer edge ring, corner and mid-side medallions with emerald gems --- */
  const brass = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.34, metalness: 0.7, emissive: 0x2e2008, emissiveIntensity: 1, envMapIntensity: 1.2 });
  const strip = (w, h, cx, cy, depth, dC, segs, name) => { const geo = new THREE.BoxGeometry(w, h, depth, segs, 1, 1); geo.translate(cx, CY + cy, 0); bend(geo, Rw, dC); const m = new THREE.Mesh(geo, brass); m.name = name; group.add(m); return m; };
  const LIP = 0.05, EDGE = 0.04, TUCK = 0.005;     /* the lip tucks 5 mm into the opening so its inner face never shares a plane with the slate's */
  const LH2 = LIP + TUCK, LC = SH / 2 + LIP / 2 - TUCK / 2, LCX = SW / 2 + LIP / 2 - TUCK / 2;
  strip(SW + 2 * LIP, LH2, 0, LC, 0.1, 0.09, 48, "CalLipTop"); strip(SW + 2 * LIP, LH2, 0, -LC, 0.1, 0.09, 48, "CalLipBottom");
  strip(LH2, SH, -LCX, 0, 0.1, 0.09, 2, "CalLipLeft"); strip(LH2, SH, LCX, 0, 0.1, 0.09, 2, "CalLipRight");
  strip(OW, EDGE, 0, OH / 2 - EDGE / 2, 0.05, 0.105, 60, "CalEdgeTop"); strip(OW, EDGE, 0, -(OH / 2 - EDGE / 2), 0.05, 0.105, 60, "CalEdgeBottom");
  strip(EDGE, OH - 2 * EDGE, -(OW / 2 - EDGE / 2), 0, 0.05, 0.105, 2, "CalEdgeLeft"); strip(EDGE, OH - 2 * EDGE, OW / 2 - EDGE / 2, 0, 0.05, 0.105, 2, "CalEdgeRight");
  /* emerald inlay: a thin glowing line just inside the brass lip */
  const emerald = new THREE.MeshBasicMaterial({ color: 0x2fe0a8, toneMapped: false });
  const IN = 0.012, IC = SH / 2 - TUCK - IN / 2, ICX = SW / 2 - TUCK - IN / 2;
  strip(SW - 2 * TUCK, IN, 0, IC, 0.012, 0.04, 48, "CalInlayTop"); strip(SW - 2 * TUCK, IN, 0, -IC, 0.012, 0.04, 48, "CalInlayBottom");
  strip(IN, SH - 2 * (TUCK + IN), -ICX, 0, 0.012, 0.04, 2, "CalInlayLeft"); strip(IN, SH - 2 * (TUCK + IN), ICX, 0, 0.012, 0.04, 2, "CalInlayRight");
  group.traverse((o) => { if (o.isMesh && /^CalInlay/.test(o.name)) o.material = emerald; });
  const place = (obj, x, y, dd) => { const ph = x / Rw; obj.position.set((Rw - dd) * Math.sin(ph), y, Rw - (Rw - dd) * Math.cos(ph)); obj.rotation.y = -ph; group.add(obj); return obj; };
  const gemMat = new THREE.MeshStandardMaterial({ color: 0x1fcf93, emissive: 0x16c58a, emissiveIntensity: 1.6, roughness: 0.15, metalness: 0.2 });
  const medal = (x, y, r) => {
    const g = new THREE.Group(); g.name = "CalMedallion";
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 1.08, 0.035, 28), brass); disc.rotation.x = Math.PI / 2; disc.position.z = 0.0; g.add(disc);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(r * 0.72, r * 0.07, 8, 28), brass); ring.position.z = 0.022; g.add(ring);
    const gem = new THREE.Mesh(new THREE.OctahedronGeometry(r * 0.5, 0), gemMat); gem.scale.set(0.9, 1.25, 0.7); gem.position.z = 0.05; g.add(gem);
    return place(g, x, y, 0.145);
  };
  const cx = OW / 2 - B / 2 - 0.01, cyy = OH / 2 - B / 2 - 0.01;
  [[-1, 1], [1, 1], [-1, -1], [1, -1]].forEach(([sx, sy]) => medal(sx * cx, CY + sy * cyy, 0.13));
  medal(-(SW / 2 + B / 2), CY, 0.1); medal(SW / 2 + B / 2, CY, 0.1);
  /* --- the screen: curved with the wall, recessed inside the brass lip --- */
  const cvs = document.createElement("canvas"); cvs.width = LITE ? 1280 : 2048; cvs.height = LITE ? 800 : 1280;
  const tex = new THREE.CanvasTexture(cvs); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8;
  const screenMat = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  const screen = new THREE.Mesh(bend(new THREE.PlaneGeometry(SW, SH, 64, 1), Rw, 0.03), screenMat); screen.position.set(0, CY, 0); screen.name = "CalendarScreen"; group.add(screen);
  /* --- plaque: brass, curved, resting on the top edge of the frame --- */
  const PW = 2.8, PH = PW * 128 / 1024;
  const plaque = new THREE.Mesh(bend(new THREE.PlaneGeometry(PW, PH, 24, 1), Rw, 0.1), new THREE.MeshStandardMaterial({ map: plaqueTex("AGENTIC CALENDAR"), color: 0xffffff, roughness: 0.42, metalness: 0.6, emissive: 0x2a1c08 }));
  plaque.position.set(0, CY + OH / 2 + 0.03 + PH / 2, 0); plaque.name = "CalendarPlaque"; group.add(plaque);
  /* --- light: a soft warm key and a faint emerald fill in front (kept low so the floor and the table are not washed), plus a wide gentle halo --- */
  const KEY = LITE ? 2.6 : 3.2;
  const key = new THREE.PointLight(0xffd9a0, KEY, 5.2, 2); key.position.set(0, CY + 0.3, 1.3); group.add(key);
  const fill = new THREE.PointLight(0x35d9a0, LITE ? 0 : 0.5, 3.2, 2); fill.position.set(0, CY - 0.4, 0.9); if (!LITE) group.add(fill);
  const haloTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(w / 2, h / 2, 6, w / 2, h / 2, w / 2); gr.addColorStop(0, "rgba(255,214,140,0.8)"); gr.addColorStop(0.55, "rgba(60,220,170,0.35)"); gr.addColorStop(1, "rgba(60,220,170,0)"); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const halo = new THREE.Mesh(bend(new THREE.PlaneGeometry(OW * 1.9, OH * 1.9, 32, 1), Rw, 0.02), new THREE.MeshBasicMaterial({ map: haloTex, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  halo.position.set(0, CY, 0); halo.name = "CalendarHalo"; group.add(halo);
  group.position.set(Rw * Math.sin(th), 0, Rw * Math.cos(th)); group.rotation.y = th + Math.PI;

  /* --- state, feed hook, redraw only when the minute, the day or the feed changes --- */
  const S = { events: [], feed: false, preview: false, ver: 0, drawn: "" };
  const redraw = () => { drawCalendar(cvs.getContext("2d"), cvs.width, cvs.height, { now: new Date(), events: S.events, preview: S.preview, feed: S.feed }); tex.needsUpdate = true; };
  const keyNow = () => { const d = new Date(); return keyOf(d) + " " + d.getHours() + ":" + d.getMinutes() + "|" + S.ver; };
  const refresh = () => { S.drawn = keyNow(); redraw(); };
  const api = {
    group, screenW: SW, screenH: SH, outerW: OW, outerH: OH,
    setEvents(list) { S.events = cleanEvents(list); S.feed = true; S.preview = false; S.ver++; refresh(); return S.events.length; },
    events: () => S.events.slice(), refresh,
    state: () => ({ events: S.events.length, feed: S.feed, preview: S.preview, drawn: S.drawn })
  };
  group.userData.api = api;
  refresh();
  let lastCheck = 0;
  screen.onBeforeRender = () => { const t = performance.now(); if (t - lastCheck < 1000) return; lastCheck = t; if (keyNow() !== S.drawn) refresh(); };
  try { window.sageCalendar = api; window.addEventListener("ckw:calendar", (ev) => { const d = ev && ev.detail; api.setEvents(Array.isArray(d) ? d : d && d.events); }); } catch (_) {}
  let navUrl = ""; try { const nv = performance.getEntriesByType("navigation")[0]; navUrl = (nv && nv.name) || ""; } catch (_) {}  /* base.js may tidy the query before the hall is built */
  try { if (/[?&#]calendarPreview=1(?!\d)/.test(location.search + location.hash + " " + navUrl)) { S.events = previewEvents(new Date()); S.preview = true; S.ver++; refresh(); } } catch (_) {}
  try { window.__CKW_CALENDAR = { state: api.state, refresh }; } catch (_) {}
  return api;
}
