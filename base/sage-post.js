/* Sage room post-processing (2026-12-10, realism pass 3). DESKTOP ONLY, loaded on demand (phones never download it).
   A subtle bloom: only what is brighter than white before tone mapping glows (candle flames, the halo, the brightest hair and gold
   glints), with a small radius, so the room keeps its contrast. The render target is half-float and 4x multisampled, so the hair
   cards' alpha-to-coverage edges stay soft. Tone mapping (ACES) and sRGB output happen once at the end (OutputPass), exactly as before.
   Not used: screen-space ambient occlusion (GTAO). It re-renders the scene with an override material, which can't see the hair cards'
   alpha or the hair sway, so it drew dark ribbons around her hair; a soft contact shadow under her (sage-3d.js) does that job instead.
   ?post=0 off; ?bloom=strength,radius,threshold tunes (review only). */
export async function makePost(THREE, renderer, scene, camera, opts = {}) {
  const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
    import("./vendor/post/EffectComposer.js"), import("./vendor/post/RenderPass.js"), import("./vendor/post/UnrealBloomPass.js"), import("./vendor/post/OutputPass.js"),
  ]);
  const css = renderer.getSize(new THREE.Vector2()); let pr = renderer.getPixelRatio();
  const rt = new THREE.WebGLRenderTarget(Math.max(1, css.x * pr), Math.max(1, css.y * pr), { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.setPixelRatio(pr); composer.setSize(css.x, css.y);
  const rp = new RenderPass(scene, camera);
  composer.addPass(rp);
  const b = opts.bloom || [0.3, 0.35, 2.2]; /* threshold 2.2 (linear, pre-tone-map): her white armour and wings stay crisp, only true light sources glow */
  const bloom = new UnrealBloomPass(new THREE.Vector2(css.x, css.y), b[0], b[1], b[2]);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  /* Additive glows drawn with toneMapped:false (moonbeam, its floor pool, dust) skipped ACES when drawn straight to the screen; through
     the composer everything is tone-mapped once at the end (ACES lifts low values ~2x), so they would double. Halve them while on. */
  const comp = [];
  const fix = (on) => { if (on) { scene.traverse((o) => { const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
      for (const m of ms) if (m && m.toneMapped === false && m.blending === THREE.AdditiveBlending && !m.userData.postK) { m.userData.postK = 0.5; m.opacity *= 0.5; comp.push(m); } }); }
    else { for (const m of comp) { m.opacity /= m.userData.postK; delete m.userData.postK; } comp.length = 0; } };
  fix(true);
  const P = { composer, bloom, _on: true,
    get on() { return P._on; }, set on(v) { v = !!v; if (v === P._on) return; P._on = v; fix(v); },
    render(cam) {
      const s = renderer.getSize(new THREE.Vector2()), p = renderer.getPixelRatio();
      if (s.x !== css.x || s.y !== css.y || p !== pr) { css.copy(s); pr = p; composer.setPixelRatio(p); composer.setSize(s.x, s.y); }
      rp.camera = cam;
      composer.render();
    },
    dispose() { P.on = false; composer.dispose && composer.dispose(); rt.dispose(); },
  };
  return P;
}
