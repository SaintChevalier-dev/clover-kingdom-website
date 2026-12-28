# Front-page scene assets (local test copy, not pushed)

The front page scene is only: floor, sky, one realistic round table, one chair, Sage. No seat stones, doors, rail or plaque.

| Asset | File (served from /base/assets/) | Source | License |
|---|---|---|---|
| Round table | scene/table.glb (+ table_tex0-2.jpg), scene/table_lite.glb for phones | Poly Haven "Round Wooden Table 01" by Ulan Cabanilla, https://polyhaven.com/a/round_wooden_table_01 | CC0 (public domain) |
| Chair | scene/chair.glb (+ chair_tex0-2.jpg), scene/chair_lite.glb for phones | Poly Haven "Wooden Chair 01" by Jake Mobley, https://polyhaven.com/a/WoodenChair_01 | CC0 (public domain) |
| Sage | sage/sage.glb (+ sage_tex0-2.jpg), sage/sage_lite.glb for phones | Meshy 7.5 image-to-3D from the official v06 art, Meshy Pro, private license | Kingdom-owned |

CC0 means no attribution is required; credit is given here anyway.

Processing (Blender 4.2.5, scripts in sage_3d/pipeline and painter_out/2026-11-28/meshy_web/pipeline): table scaled x0.80 (1.12 m wide, top at 0.80 m), chair scaled x0.72 (seat about 0.47 m, back 1.64 m), feet on y=0, welded, textures kept at 2K (1K for phones), exported as plain GLB with JPEG textures moved to external same-origin files (CSP script-src 'self', no blob:). Phone versions: table 8,640 -> 4,499 tris, chair 19,992 -> 8,999 tris.

## Interaction update (local, not pushed)
Props are now true-scale to Sage (1.72 m): table top 0.75 m (TABLE_SCALE = 0.75/0.804) and chair seat 0.45 m (CHAIR_SCALE = 0.45/0.48), applied at runtime in
base/sage-3d.js on top of the baked x0.80 / x0.72 GLBs. The table is yawed -0.663 rad. Both register as interactables (chair-1 seat, table-1 surface) with marked use
points (`?points=1`). Sage uses sage/sage_rigged.glb and sage_rigged_lite.glb (Mixamo rig, 9 clips). See SAGE_3D_SME.md.

## Meshy sit clips update (local, not pushed)
sage_rigged(.glb / _lite.glb) now carry Meshy's own Sit_Down / Sit_Idle / Stand_Up / Sit_Talk (re-rooted so she sits on the 0.45 m seat) plus a procedural Table_Lean with the hands on the table top.
Chair moved to the back-right of the table at 1.22 m from its centre. Wing tuck is applied in sage-3d.js (bones Bone_038 / Bone_042). See SAGE_3D_SME.md.

## Round 2 room realism (2026-12-09)
Photo-scanned PBR sets from Poly Haven, all CC0 (public domain), served same-origin from base/assets/room/ (loader: base/room-tex.js; `?pbr=0` keeps the old canvas look).

| Use | Files | Source | License |
|---|---|---|---|
| Stone wall | wall_{diff,nor,arm}_1k.jpg, wall_diff_512.jpg (phones) | Poly Haven "Medieval Blocks 03", https://polyhaven.com/a/medieval_blocks_03 | CC0 |
| Floor | floor_{diff,nor,arm}_1k.jpg, floor_diff_512.jpg (phones) | Poly Haven "Large Grey Tiles", https://polyhaven.com/a/large_grey_tiles | CC0 |
| Shelf / case wood | wood_diff_1k.jpg, wood_{nor,arm}_512.jpg, wood_diff_256.jpg (phones) | Poly Haven "Fine Grained Wood", https://polyhaven.com/a/fine_grained_wood | CC0 |
| Rug weave | rug_{nor,arm}_512.jpg (colour stays the painted Kingdom rug) | Poly Haven "Quatrefoil Jacquard Fabric", https://polyhaven.com/a/quatrefoil_jacquard_fabric | CC0 |
| Book spines | leather_{nor,arm}_256.jpg | Poly Haven "Brown Leather", https://polyhaven.com/a/brown_leather | CC0 |

ARM = R ambient occlusion, G roughness, B metal (unused). Desktop gets colour + normal + ARM; phones get one 512/256 px colour map only. Total ~1.5 MB, JPEG.
Lighting: two real candle point lights (desktop) with flicker, warm bounce (hemisphere ground + a faint point light by the rug), 2048 px soft key shadow on desktop,
a cheap moonbeam (3 crossed additive quads + floor pool + ~90 dust motes) from the lancet window on desktop only. A one-shot quality governor drops the beam,
candle/bounce lights, 1.5x pixel ratio and shadow size if a desktop can't hold ~30 fps (`?govern=0` disables it; `window.__CKW_SAGE3D.quality()` reports it).

## Sage realism pass: hands, hair, wings (2026-12-10, preview branch)
| Change | Files | Source | License |
|---|---|---|---|
| Real five-finger hands (palm, knuckles, thenar, web, nails) baked into both Sage GLBs as node `SageHands`, skinned to her existing Hand / finger / thumb bones (no new bones, no re-rig) | tools/sage-hands-bake.py, base/sage-hands.js | MakeHuman base mesh hands, `makehuman/data/3dobjs/base.obj`, https://github.com/makehumancommunity/makehuman | CC0 (explicitly released Sept 2020, noted in the file header) |
| Hair-flow weights `_HAIRW` per body vertex (texture colour x region, smoothed, 0 at the scalp to 1 at the ends) | tools/sage-hair-bake.py, base/sage-hair.js | Sage's own texture | ours |
| Living wings: breath, slow partial spreads, feather-tip sway on the existing wing bones | base/sage-wings.js | procedural | ours |

Compare flags: `?hands=old` (old paddle + round-2 finger values), `?hair=0`, `?wings=0`, `?handcut=` (paddle cut line, default 0.003 m past the wrist).
Debug: `__CKW_SAGE3D.wings()` / `.wings("spread")`, `__CKW_SAGE3D.hair()`, `__CKW_SAGE3D.relax({...})`.

### Pass 2 (2026-12-10): skin, fill light, hair shading, cuff shade (preview branch)
| Change | Files | Source | License |
|---|---|---|---|
| Skin mask `_SKINW` (face + front of neck) and her median skin colour (`asset.extras.skinRGB`) baked into both GLBs | tools/sage-skin-bake.py | Sage's own texture | ours |
| Skin model on her face and the real hands: satin roughness with fine variation, close-up-only pores (procedural, no image download), warm edge scatter, softer terminator; hands tinted to her exact face colour | base/sage-skin.js | procedural | ours |
| Camera-side soft fill on Sage only, so her face stays readable with the candle key behind her | base/sage-skin.js | procedural | ours |
| Hair: strand and clump shading (brightness only, golden hue untouched), anisotropic highlight from the key, shadow pass follows the hair motion | base/sage-hair.js | procedural | ours |
| Wrist darkens into the armour cuff (shade under the cuff hides the seam) | tools/sage-hands-bake.py | MakeHuman CC0 hands (above) | CC0 |

Flags: `?p2=0` (pass 1 look), `?skin=0`, `?fill=`, `?skinrough=`, `?scatter=`, `?hairshadow=0`, `?skinenv=1` (room probe on Sage for phones; tried, greys her skin, off), `?tm=aces|agx|neutral`, `?exp=` (tried: AgX washes the gold out, Neutral yellows the white wings and armour; ACES stays).
No skin pore image was downloaded. CC0 skin sets do exist (for example LivePBR's human skin PBR set and BlendKit's "Simple Skin 01"), but her face sits on a Meshy texture atlas whose UV islands have no common scale or direction, so a tiling pore map would need triplanar sampling (more phone cost) and at room distance a pore is smaller than a pixel anyway. Procedural pores do the same job at no download and only switch on in close-ups.

### Pass 3 (2026-12-10): hair cards, desktop bloom, contact shadow (preview branch)
| Change | Files | Source | License |
|---|---|---|---|
| Hair cards: about 260 strand cards on desktop and 120 on phones, grown over her hair shell at load and skinned with the shell's own weights. They carry the same sway as the shell, and the strand texture is drawn on a canvas at load. Colour comes from her own hair texture. No new download. | base/sage-hair-cards.js | procedural | ours |
| Desktop-only bloom (threshold 2.2 linear, strength 0.3; only real light sources glow), loaded on demand, so phones never fetch it. The governor drops it first on a slow PC. | base/sage-post.js | three.js 0.187.0 postprocessing addons (EffectComposer, RenderPass, UnrealBloomPass, OutputPass + deps), vendored unchanged except import paths in base/vendor/post/ | MIT |
| Soft contact shadow under her (one quad, phones too) | base/sage-3d.js | procedural | ours |

Flags: `?p3=0` (pass 2 look), `?cards=0`, `?cardn=` (card count), `?post=0`, `?bloom=strength,radius,threshold`, `?contact=0`.
Tried and left off:
- Screen-space ambient occlusion (GTAO). It re-renders the scene with an override material that can't see the hair-card alpha or the hair sway.
- Hairline cards. The skin mask stops below her real hairline, so they landed on the temples.

### Pass 4 (2026-12-10): natural arms, relaxed hands, arm life (preview branch)
Code only. No new assets, no GLB change, no Meshy use.
- Arms: the standing hang targets moved in and forward. Wrists now sit about 3 cm inside the shoulder line, beside the thigh and about 13 cm forward. Upper arms come in toward the ribs and elbows soften to about 135-140 deg (it was about 155 deg with the wrists 9 cm outside the shoulder line, which read as an A-pose). Wrists stay neutral: the hand follows 0.8 of the forearm line, as before, and the wrist clamps are kept.
- Hands: a deeper resting finger cascade on both hands (pinky most), fingers drawn slightly together, thumb folded in toward the index.
- Life: each arm has a slow pendulum of about 1 cm. Every 6-14 s she does one small action: a hand drifts up onto the thigh, the fingers open and settle, both forearms come forward a touch, or the thumb brushes the index. Each eases in and out. Breathing and weight shift still come from the Idle_4 clip.
- Flags: `?p4=0` shows pass 3 and `?armlife=0` holds the new pose still. Debug: `__CKW_SAGE3D.life()`.
