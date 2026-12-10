/* Room PBR textures (round 2, 2026-12-09): CC0 photo-scanned sets from Poly Haven, served same-origin from /base/assets/room/
   (see docs/SCENE_ASSETS.md). Desktop: 1k colour + normal + ARM (R = ambient occlusion, G = roughness; these are non-metals so B is
   unused). Phones: a 512 or 256 px colour map only, no normal or ARM maps (fill rate). ?pbr=0 (or ?real=0) keeps the old canvas look. */
import * as THREE from "./vendor/three.module.min.js";

const V = "?v=1";
const loader = new THREE.TextureLoader();
const cache = new Map();
export const PBR_OFF = /(?:^|[?&])(pbr|real)=0(?:&|$)/.test(location.search);

export function roomTex(file, srgb, rep) {
  const key = file + "|" + (rep ? rep.join("x") : "");
  if (cache.has(key)) return cache.get(key);
  const t = loader.load("/base/assets/room/" + file + V);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 4;
  if (rep) t.repeat.set(rep[0], rep[1]);
  cache.set(key, t);
  return t;
}
/* { map, normalMap, aoMap, roughnessMap } on desktop, { map } on phones */
export function roomSet(name, lite, rep, opts = {}) {
  if (lite) return { map: roomTex(name + "_diff_" + (opts.liteRes || "512") + ".jpg", true, rep) };
  const arm = roomTex(name + "_arm_" + (opts.armRes || "1k") + ".jpg", false, rep);
  const out = { normalMap: roomTex(name + "_nor_" + (opts.norRes || "1k") + ".jpg", false, rep), aoMap: arm, roughnessMap: arm };
  if (!opts.noColor) out.map = roomTex(name + "_diff_" + (opts.res || "1k") + ".jpg", true, rep);
  return out;
}
