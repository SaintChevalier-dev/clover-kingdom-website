/* Sage wing life (2026-12-10, realism pass).
   Her wings were held rigid by every clip (the Meshy clips key the wing bones to a fixed pose; only the tuck and a tiny 0.04 rad
   chat sway moved them). This layers living motion onto her EXISTING wing bones, after the clip and the tuck, every frame:
     - breathing: both wings lift and open a touch with each breath (about 4.5 s), roots first, tips after;
     - slow partial spreads: every 10-18 s (idle, standing) the wings ease open about 15 degrees and back over ~5 s, the outer wing
       following the root a beat later so the joint reads as a joint, not a hinge;
     - feather-tip sway: each feather chain (inner 036/035, middle 085/084/083, primaries 088/087/086 and the right-side mirrors)
       swings with a phase lag down the chain, larger at the tips; walking drags the tips back, turning swings them out;
     - all of it fades with the tuck (walking to/sitting in the chair, table lean), so the collision-safe tuck is untouched.
   Rotations are built in her body frame and moved into each bone's parent frame (same method as the tuck), so they don't depend on
   the bones' own axes. restore() puts the clip pose back before the mixer runs, so nothing accumulates. ?wings=0 turns it off. */
export function installWings(THREE, wrap, opts = {}) {
  const by = {}; wrap.traverse((o) => { if (o.isBone && /^Bone_0\d\d$/.test(o.name)) by[o.name] = o; });
  const SIDES = [
    { sg: 1, root: "Bone_038", outer: "Bone_037", chains: [["Bone_036", "Bone_035"], ["Bone_085", "Bone_084", "Bone_083"], ["Bone_088", "Bone_087", "Bone_086"]] },
    { sg: -1, root: "Bone_042", outer: "Bone_041", chains: [["Bone_040", "Bone_039"], ["Bone_091", "Bone_090", "Bone_089"], ["Bone_094", "Bone_093", "Bone_092"]] },
  ].filter((s) => by[s.root] && by[s.outer]);
  if (!SIDES.length) return null;
  const touched = new Set(); SIDES.forEach((s) => { touched.add(by[s.root]); touched.add(by[s.outer]); s.chains.flat().forEach((n) => by[n] && touched.add(by[n])); });
  const saved = new Map();
  const T = { t: 0, next: 6 + Math.random() * 4, sp: 0, spT: -1, amp: opts.amp || 1, last: null, yawV: 0, lastYaw: null, drag: 0 };
  const qW = new THREE.Quaternion(), qP = new THREE.Quaternion(), qD = new THREE.Quaternion(), qT = new THREE.Quaternion(), e = new THREE.Euler();
  const AX = new THREE.Vector3(1, 0, 0), AY = new THREE.Vector3(0, 1, 0), AZ = new THREE.Vector3(0, 0, 1);
  const ease = (x) => x * x * (3 - 2 * x);
  /* rotate a bone by (pitch about her x, yaw about her y, roll about her z), expressed in her frame */
  function turn(b, px, yy, rz) {
    if (!b || (!px && !yy && !rz)) return;
    b.parent.updateWorldMatrix(true, false);
    b.parent.getWorldQuaternion(qP).premultiply(qW);                       /* parent relative to her frame */
    qD.setFromAxisAngle(AY, yy).multiply(qT.setFromAxisAngle(AX, px)).multiply(qT.setFromAxisAngle(AZ, rz));
    qT.copy(qP).invert().multiply(qD).multiply(qP);
    b.quaternion.premultiply(qT);
    b.updateMatrixWorld(true);
  }
  return {
    restore() { saved.forEach((q, b) => b.quaternion.copy(q)); saved.clear(); },
    state: () => ({ t: +T.t.toFixed(2), spread: +T.sp.toFixed(3), next: +T.next.toFixed(1), drag: +T.drag.toFixed(3), tuck: +(T.tuck || 0).toFixed(2), speed: +(T.speed || 0).toFixed(2) }),
    spreadNow() { T.next = 0; },
    update(dt, s) {
      if (dt <= 0) return;
      T.t += dt; const t = T.t;
      touched.forEach((b) => saved.set(b, b.quaternion.clone()));
      wrap.getWorldQuaternion(qW); e.setFromQuaternion(qW, "YXZ");
      if (T.lastYaw != null) { let d = e.y - T.lastYaw; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI; T.yawV += (d / dt - T.yawV) * Math.min(1, dt * 6); }
      T.lastYaw = e.y; qW.invert();
      const tk = (s && s.tuck) || 0, free = 1 - Math.min(1, Math.max(0, (tk - 0.52) / 0.4)); /* standing carries a 0.5 compact tuck by design; past it (walking, chair, table) only a faint breath */
      const speed = (s && s.speed) || 0; T.tuck = (s && s.tuck) || 0; T.speed = speed;
      T.drag += (Math.min(1, speed / 1.2) - T.drag) * Math.min(1, dt * 2.5);
      /* the slow partial spread: idle and standing only */
      const idle = free > 0.95 && speed < 0.05;
      if (T.spT < 0) { T.next -= dt; if (T.next <= 0 && idle) { T.spT = 0; T.next = 10 + Math.random() * 8; } }
      else { T.spT += dt / 5.2; if (T.spT >= 1) T.spT = -1; }
      const spTarget = T.spT >= 0 ? Math.sin(Math.PI * ease(Math.min(1, T.spT))) : 0;
      T.sp += (spTarget - T.sp) * Math.min(1, dt * 3);
      const chat = (s && s.spread) || 0;                                   /* the chat emphasis half-spread still works */
      const sp = Math.max(T.sp, chat * 0.8) * free;
      const br = Math.sin(t * 2 * Math.PI / 4.6);                          /* breath */
      const brLag = Math.sin(t * 2 * Math.PI / 4.6 - 0.7);
      const A = T.amp;
      for (const S of SIDES) {
        const g = S.sg;
        /* root: breath lift/open + the partial spread (out and slightly back) */
        turn(by[S.root], (-0.012 * br - 0.05 * sp) * A, g * (0.022 * br * (0.4 + 0.6 * free) + 0.2 * sp) * A, g * (0.03 * br * (0.4 + 0.6 * free) + 0.13 * sp) * A);
        /* outer wing: follows a beat later, opens further at the wrist */
        turn(by[S.outer], (-0.01 * brLag) * A * free, g * (0.012 * brLag + 0.1 * sp) * A * free, g * (0.025 * brLag + 0.1 * sp) * A * free);
        /* feather chains: lagged sway, larger at the tips; walking drags back; turning swings out */
        S.chains.forEach((ch, ci) => ch.forEach((n, k) => {
          const b = by[n]; if (!b) return;
          const lag = 0.55 * (k + 1) + ci * 0.9 + (g < 0 ? 1.7 : 0);
          const amp = (0.018 + 0.016 * k + 0.006 * ci) * A;
          const sw = Math.sin(t * 1.15 - lag) + 0.45 * Math.sin(t * 2.7 - lag * 1.3 + ci);
          const drag = 0.07 * T.drag * (k + 1) * (0.6 + 0.2 * ci);
          const yaw = -g * T.yawV * 0.03 * (k + 1);
          turn(b, (amp * sw * 0.8 + drag) * (0.35 + 0.65 * free), g * (amp * 0.6 * Math.sin(t * 0.9 - lag)) * free + yaw * free, g * (amp * sw * 0.6 + 0.04 * sp * (k + 1)) * (0.35 + 0.65 * free));
        }));
      }
    },
  };
}
