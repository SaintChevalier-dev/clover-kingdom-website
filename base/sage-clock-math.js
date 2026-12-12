/* THE HALL CLOCK: pure math and placement constants (no DOM, no three.js), so node can test them.
   Clock-face space: +Y is 12 o'clock, +X is 3 o'clock, -Y is 6, -X is 9. Angles are measured CLOCKWISE from 12 (radians), so a hand
   at angle a points at (sin a, cos a). three.js rotates counter-clockwise for positive rotation.z, so a hand pivot uses rotation.z = -a. */
export const TAU = Math.PI * 2;

/* Placement on the Writing Wall (wall angle 0, centred with the chalkboard). Metres. The chalkboard's brass lamp bar tops out at about 2.69 m. */
export const CLOCK = Object.freeze({
  CY: 3.34,        /* centre height */
  R_OUT: 0.5,      /* brass bezel outer radius: 1.00 m across */
  R_PLINTH: 0.54,  /* slate mounting plinth radius (bottom edge at CY - R_PLINTH = 2.80 m) */
  R_DIAL: 0.42     /* dial face radius */
});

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
