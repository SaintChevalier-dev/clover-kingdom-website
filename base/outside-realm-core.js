/* The Outside Realm, pure logic (2026-12-13). No three.js, no DOM: the levitation step, the realm rules, the plot data checks,
   the plot layout and the plot panel model. base/outside-realm.js (the 3D grounds) and base/walk.js (the visitor) both use it,
   and test/outside-realm.test.js runs it under node.
   Movement rule (Saint Chevalier, 2026-12-13): indoors the visitor is floor-bound. Outside, jumping engages Morrowind-style levitation:
   "walk through air". Keep moving in the air, rise or sink gently on command, hover with a very slow drift, land softly. */

export const REALM_HALL = "hall", REALM_OUTSIDE = "outside";
/* the grounds are built far from the hall so each is beyond the other's far plane (no second scene, no second render loop) */
export const OUTSIDE_ORIGIN = Object.freeze({ x: 0, y: 0, z: -3000 });
export const LEV = Object.freeze({
  EYE: 1.7,        /* eye height above the ground, metres */
  JUMP_V: 3.4,     /* the jump that starts levitation, m/s up */
  RISE: 1.8,       /* hold Space / Rise: climb speed */
  SINK: 1.6,       /* hold C / Q / Sink: descend speed */
  DRIFT: 0.12,     /* no input in the air: a very slow sink, so you always come down on your own */
  EASE: 3.2,       /* how fast vertical speed eases to what you ask for (1/s) */
  SOFT: 1.2,       /* below this height a descent slows down... */
  SOFT_MIN: 0.35,  /* ...to at most this fraction of its speed, so landing is soft */
  MAX_ALT: 36      /* ceiling above the grounds */
});

/* only the Outside Realm lets you leave the floor */
export function canLevitate(realm) { return realm === REALM_OUTSIDE; }

export function newLevState() { return { alt: 0, vy: 0, lev: false, landed: 0 }; }

/* one step. s: { alt (feet above ground), vy, lev (levitating), landed (count of soft landings) }.
   inp: { jump (pressed this frame), up (held), down (held) }. realm decides if any of it applies. */
export function levStep(s, inp, dt, realm) {
  inp = inp || {};
  if (!canLevitate(realm)) { s.alt = 0; s.vy = 0; s.lev = false; return s; }
  if (!s.lev) {
    if (inp.jump || inp.up) { s.lev = true; s.vy = Math.max(s.vy, LEV.JUMP_V); }
    else { s.alt = 0; s.vy = 0; return s; }
  }
  const want = inp.up ? LEV.RISE : inp.down ? -LEV.SINK : -LEV.DRIFT;
  const k = 1 - Math.exp(-dt * LEV.EASE);
  s.vy += (want - s.vy) * k;
  let vy = s.vy;
  if (vy < 0 && s.alt < LEV.SOFT) vy *= Math.max(LEV.SOFT_MIN, s.alt / LEV.SOFT);
  s.alt += vy * dt;
  if (s.alt >= LEV.MAX_ALT) { s.alt = LEV.MAX_ALT; if (s.vy > 0) s.vy = 0; }
  if (s.alt <= 0) { s.alt = 0; s.vy = 0; s.lev = false; s.landed++; }
  return s;
}

/* is a point (x, z) within reach of a door at (dx, dz)? */
export function nearDoor(x, z, door, reach) { return Math.hypot(x - door.x, z - door.z) <= (reach || 1.1); }

/* ---------- Domain Land Plots ---------- */
export const PLOT_STATES = Object.freeze({
  active: { label: "Active build", note: "Something is being built or run on this domain right now." },
  rented: { label: "Rented build-rights", note: "Someone holds the right to build on this domain." },
  idle: { label: "Idle", note: "No build on it yet. Every domain needs a build, use or flip plan and an intelligence assigned." }
});
/* who may be named as a plot's keeper: SI seat names only, so a member's name can never be published here (Knight 2026-12-13) */
export const PLOT_ASSIGNEES = Object.freeze(["Saint Chevalier", "Sage", "Wizard King", "Painter", "HEALER", "Knight", "TEK", "DRAGON", "Val", "CK Calendar", "Tek Tribe", "Roster", "Personal Trainer"]);
export function plotAssignee(v) {
  const t = typeof v === "string" ? v.trim().toLowerCase() : "";
  return PLOT_ASSIGNEES.find((n) => n.toLowerCase() === t) || "unassigned";
}
const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/;

/* the allowlist is static JSON; anything malformed is dropped, never guessed at */
export function validatePlots(data) {
  const out = [], seen = new Set();
  const list = data && Array.isArray(data.plots) ? data.plots : [];
  for (const p of list) {
    if (!p || typeof p.domain !== "string") continue;
    const domain = p.domain.trim().toLowerCase();
    if (!DOMAIN_RE.test(domain) || seen.has(domain)) continue;
    seen.add(domain);
    const state = PLOT_STATES[p.state] ? p.state : "idle";
    const assignee = plotAssignee(p.assignee);
    const url = state === "active" && typeof p.url === "string" && /^https:\/\/[a-z0-9.-]+(\/[^\s"<>]*)?$/i.test(p.url) ? p.url : null;
    const note = typeof p.note === "string" ? p.note.slice(0, 240) : "";
    out.push({ domain, state, assignee, url, note });
  }
  return out;
}

/* plots line both sides of the avenue that runs out from the keep's door (toward -z, local to the grounds):
   two plots each side per row, 9 m plots with 3 m gaps, rows every 12 m starting 22 m from the keep */
export const PLOT_SIZE = 9;
export function plotLayout(n) {
  const cols = [-8.5, 8.5, -19.5, 19.5]   /* the first plots (the Kingdom's home first) sit right on the avenue */, pos = [];
  for (let i = 0; i < n; i++) { const row = Math.floor(i / 4), c = i % 4; pos.push({ x: cols[c], z: -(22 + row * 12) }); }
  return pos;
}

/* what the click panel shows; text only, the page puts it in with textContent */
export function plotPanelModel(p) {
  const st = PLOT_STATES[p.state] || PLOT_STATES.idle;
  const unassigned = p.assignee === "unassigned";
  return {
    title: p.domain,
    state: st.label,
    stateKey: PLOT_STATES[p.state] ? p.state : "idle",
    stateNote: st.note,
    assignee: unassigned ? "Unassigned" : p.assignee,
    assigneeNote: unassigned ? "No SI or builder is assigned to this property yet." : "Assigned to maintain, build and defend this property.",
    note: p.note || "",
    url: p.url || null
  };
}
