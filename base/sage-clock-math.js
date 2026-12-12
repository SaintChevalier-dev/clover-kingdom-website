/* THE HALL CLOCK: pure math and placement constants (no DOM, no three.js), so node can test them.
   Clock-face space: +Y is 12 o'clock, +X is 3 o'clock, -Y is 6, -X is 9. Angles are measured CLOCKWISE from 12 (radians), so a hand
   at angle a points at (sin a, cos a). three.js rotates counter-clockwise for positive rotation.z, so a hand pivot uses rotation.z = -a. */
export const TAU = Math.PI * 2;

/* Placement on the Writing Wall (wall angle 0, centred with the chalkboard). Metres. The chalkboard's brass lamp bar tops out at about 2.69 m.
   Side by side: the analog clock on the viewer's LEFT, the digital clock on the viewer's RIGHT, same centre height, the pair's outer edges centred over the board. */
export const CLOCK = Object.freeze({
  CY: 3.34,        /* centre height, both clocks */
  R_OUT: 0.46,     /* analog brass bezel outer radius: 0.92 m across */
  R_PLINTH: 0.50,  /* analog slate mounting plinth radius */
  R_DIAL: 0.386,   /* analog dial face radius */
  SCALE: 0.92,     /* analog built at 1.00 m bezel, then scaled by this (hands, numerals and plinth together) */
  S_ANALOG: -0.85, /* analog centre, metres along the wall from the board centre; negative = viewer's left */
  S_DIGITAL: 0.60, /* digital centre; positive = viewer's right */
  DIG_W: 1.50,     /* digital slate backing 1.50 x 0.72 m */
  DIG_H: 0.72,
  DIG_FW: 1.40,    /* digital brass frame outer 1.40 x 0.62 m */
  DIG_FH: 0.62
});

/* Side-by-side extents along the wall (metres from the board centre): [left edge, right edge] of each clock's backing. */
export function pairExtents(C = CLOCK) {
  return { analog: [C.S_ANALOG - C.R_PLINTH, C.S_ANALOG + C.R_PLINTH], digital: [C.S_DIGITAL - C.DIG_W / 2, C.S_DIGITAL + C.DIG_W / 2] };
}

/* Where a clock whose centre sits s metres along the wall goes, as a child of the root group (root at the wall, turned to face the room like the board):
   local +X is the viewer's right, so x = s along the tangent is pulled back by the wall's curve, and the child turns by the wall angle so it faces along the radius. */
export function wallPose(s, Rw) {
  const th = -s / Rw;
  return { x: Rw * Math.sin(s / Rw), z: Rw * (1 - Math.cos(s / Rw)), ry: th };
}

const p2 = (n) => String(n).padStart(2, "0");

/* Digital readout in the visitor's own local time, 12-hour with seconds: { hour: "8", minute: "08", second: "42", ampm: "AM", tz: "CST", text: "8:08:42 AM CST" } */
export function digitalParts(date) {
  const h24 = date.getHours(), h = h24 % 12 === 0 ? 12 : h24 % 12;
  let tz = "";
  try { const z = new Intl.DateTimeFormat([], { hour: "numeric", timeZoneName: "short" }).formatToParts(date).find((q) => q.type === "timeZoneName"); tz = z ? z.value : ""; } catch (_) {}
  const out = { hour: String(h), minute: p2(date.getMinutes()), second: p2(date.getSeconds()), ampm: h24 < 12 ? "AM" : "PM", tz };
  out.text = out.hour + ":" + out.minute + ":" + out.second + " " + out.ampm + (tz ? " " + tz : "");
  return out;
}

/* A key that changes exactly when the digital readout would change (once a second, plus the zone label). */
export const digitalKey = (date) => date.getHours() + ":" + date.getMinutes() + ":" + date.getSeconds();


/* Clockwise angles from 12 for a Date in the visitor's own local time. Smooth: the minute and hour hands creep with the seconds. */
export function handAngles(date) {
  const ms = date.getMilliseconds(), s = date.getSeconds() + ms / 1000, m = date.getMinutes() + s / 60, h = (date.getHours() % 12) + m / 60;
  return { hour: (h / 12) * TAU, minute: (m / 60) * TAU, second: (s / 60) * TAU };
}

/* A point r out along a hand at clockwise angle a, in clock-face space. */
export const pointAt = (a, r) => ({ x: r * Math.sin(a), y: r * Math.cos(a) });

/* The three.js pivot rotation (about +z, counter-clockwise positive) that turns a hand drawn pointing up (+Y) to clockwise angle a. */
export const pivotRotationZ = (a) => -a;

/* Where a point drawn pointing up (0, r) ends up after a counter-clockwise rotation of theta (what three.js rotation.z does). */
export const rotateCCW = (x, y, theta) => ({ x: x * Math.cos(theta) - y * Math.sin(theta), y: x * Math.sin(theta) + y * Math.cos(theta) });
