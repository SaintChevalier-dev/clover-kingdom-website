
"""Holy knight armored gauntlet builder (Painter template, 2026-12-11).
Run: blender --background --python build_gauntlets_blender.py -- <hands.npz> <out_dir> [lite]
Input npz: P,T,JJ,WW,C (a five-finger skinned hand pair: positions glTF Y-up, joints index into jn), BW (bind world mats), jn (bone names, mixamo style).
Design lock (Saint Chevalier 2026-12-11): fitted BLACK glove over the whole hand; sculpted white-and-gold plates ONLY on the back of the hand and the
backs of the fingers and thumb (palm and finger undersides stay clean black glove). Plates are rigid to their bone; the glove keeps soft skin weights.
Output: gauntlets.blend, gauntlets_template.glb (rigged standalone), gauntlets_export.npz (per-material skinned buffers in glTF space).
"""
import bpy, bmesh, sys, math, numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
argv = sys.argv[sys.argv.index("--") + 1:]
NPZ, OUT = argv[0], argv[1]; LITE = len(argv) > 2 and argv[2] == "lite"
d = np.load(NPZ); P, T, JJ, WW, C, BW = d["P"], d["T"], d["JJ"], d["WW"], d["C"], d["BW"]; jn = [str(x) for x in d["jn"]]
g2b = lambda p: Vector((float(p[0]), float(-p[2]), float(p[1])))
B = {n: g2b(BW[i, :3, 3]) for i, n in enumerate(jn)}
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgb, metal, rough, cc=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; p = m.node_tree.nodes["Principled BSDF"]
    p.inputs["Base Color"].default_value = (*[(c / 255) ** 2.2 for c in rgb], 1); p.inputs["Metallic"].default_value = metal; p.inputs["Roughness"].default_value = rough
    try: p.inputs["Coat Weight"].default_value = cc
    except Exception: pass
    return m
M_GLOVE = mat("GauntletGlove", (22, 20, 19), 0.0, 0.62)
M_ARMOR = mat("GauntletArmor", (201, 186, 168), 0.18, 0.34, 0.25)
M_GOLD = mat("GauntletGold", (176, 140, 88), 0.85, 0.3)

def smooth(x): x = min(max(x, 0.0), 1.0); return x * x * (3 - 2 * x)
def ortho(v, ax): v = v - ax * v.dot(ax); return v.normalized()

objs = []
for side, sg in (("Left", 1), ("Right", -1)):
    # ---------------- glove: the anatomical hand surface, inflated 0.9 mm, black, soft weights ----------------
    vm = np.where(np.sign(P[:, 0]) == sg)[0]; vset = set(vm.tolist()); remap = {o: n for n, o in enumerate(vm)}
    tris = [[remap[i] for i in t] for t in T if t[0] in vset]
    me = bpy.data.meshes.new(side + "Glove"); me.from_pydata([g2b(P[i]) for i in vm], [], tris); me.update()
    gl = bpy.data.objects.new(side + "Glove", me); bpy.context.collection.objects.link(gl)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6); bm.normal_update()
    for v in bm.verts: v.co += v.normal * 0.0009
    bm.to_mesh(me); bm.free()
    # remove_doubles may have changed indices: weights by nearest original vertex
    orig = np.array([[g2b(P[i])[k] for k in range(3)] for i in vm])
    from mathutils.kdtree import KDTree
    kd = KDTree(len(orig))
    for i, p in enumerate(orig): kd.insert(p, i)
    kd.balance()
    vg = {}
    for v in me.vertices:
        _, oi, _ = kd.find(v.co); o = vm[oi]
        for k in range(4):
            w = float(WW[o, k])
            if w <= 0: continue
            n = jn[int(JJ[o, k])]
            if n not in vg: vg[n] = gl.vertex_groups.new(name=n)
            vg[n].add([v.index], w, "ADD")
    for poly in me.polygons: poly.use_smooth = True
    me.materials.append(M_GLOVE)
    bvh = BVHTree.FromObject(gl, bpy.context.evaluated_depsgraph_get())
    gl["part"] = "glove"; objs.append(gl)
    # dorsal direction per finger from the nail vertices (palm side never gets armor)
    nailP = [g2b(P[i]) for i in vm if C[i, 0] > 1.15]
    def nail_dir(f):
        a, b = B["%sHand%s3" % (side, f)], B["%sHand%s4" % (side, f)]; ax = (b - a).normalized()
        pts = [p for p in nailP if (p - a).dot(ax) > -0.002 and (p - a).dot(ax) < (b - a).length + 0.004 and ((p - a) - ax * (p - a).dot(ax)).length < 0.012]
        acc = Vector((0, 0, 0))
        for p in pts: r = (p - a) - ax * (p - a).dot(ax); acc += r
        return acc.normalized()

    def shell(name, bone, sample, nu, nv, thick, ridge, gold_rows, gold_center=0.0, flare=0.0, arch=0.0, glue=False):
        """sample(u, v) -> (ray origin, ray dir); hits the glove; builds a closed sculpted plate with bevelled rim."""
        G = [[None] * nv for _ in range(nu)]
        for i in range(nu):
            for j in range(nv):
                o, dr = sample(i / (nu - 1), j / (nv - 1) * 2 - 1)
                hit = bvh.ray_cast(o, dr, 0.08)
                G[i][j] = hit[0] if (hit[0] is not None and hit[3] < 0.075) else None
        # fill misses from neighbours, then relax the grid (kills glove faceting, keeps the contour)
        for i in range(nu):
            for j in range(nv):
                if G[i][j] is None:
                    nb = [G[a][b] for a, b in ((i - 1, j), (i + 1, j), (i, j - 1), (i, j + 1)) if 0 <= a < nu and 0 <= b < nv and G[a][b] is not None]
                    if nb: G[i][j] = sum(nb, Vector()) / len(nb)
                    else:
                        o2, dr2 = sample(i / (nu - 1), j / (nv - 1) * 2 - 1); G[i][j] = bvh.find_nearest(o2 + dr2 * 0.03)[0]
        for _ in range(3):
            H = [[G[i][j].copy() for j in range(nv)] for i in range(nu)]
            for i in range(1, nu - 1):
                for j in range(1, nv - 1): H[i][j] = G[i][j] * 0.5 + (G[i - 1][j] + G[i + 1][j] + G[i][j - 1] + G[i][j + 1]) * 0.125
            G = H
        N = [[None] * nv for _ in range(nu)]
        for i in range(nu):
            for j in range(nv):
                du = G[min(i + 1, nu - 1)][j] - G[max(i - 1, 0)][j]; dv = G[i][min(j + 1, nv - 1)] - G[i][max(j - 1, 0)]
                n = du.cross(dv).normalized(); o, dr = sample(i / (nu - 1), j / (nv - 1) * 2 - 1)
                if n.dot(-dr) < 0: n = -n
                N[i][j] = n
        bm = bmesh.new(); top = {}; bot = {}
        for i in range(nu):
            u = i / (nu - 1)
            for j in range(nv):
                v = j / (nv - 1) * 2 - 1
                edge = 1 - abs(v) ** 6
                lift = 0.0007 + flare * (1 - smooth(u / 0.35)) + arch * max(0.0, 1 - v * v) ** 1.5 * (0.45 + 0.55 * math.sin(math.pi * min(max(u, 0.0), 1.0)))
                rd = ridge * math.exp(-(v / 0.2) ** 2) * (0.35 + 0.65 * math.sin(math.pi * min(max(u, 0.02), 0.98)))
                b0 = G[i][j] + N[i][j] * lift
                bot[i, j] = bm.verts.new(b0)
                top[i, j] = bm.verts.new(b0 + N[i][j] * (thick * (0.55 + 0.45 * edge) + rd))
        F = []
        for i in range(nu - 1):
            for j in range(nv - 1):
                f = bm.faces.new((top[i, j], top[i + 1, j], top[i + 1, j + 1], top[i, j + 1]))
                gold = i < gold_rows or i >= nu - 1 - gold_rows or j < gold_rows or j >= nv - 1 - gold_rows
                if gold_center and abs(((j + 0.5) / (nv - 1)) * 2 - 1) < gold_center: gold = True
                f.material_index = 1 if gold else 0
                g = bm.faces.new((bot[i, j], bot[i, j + 1], bot[i + 1, j + 1], bot[i + 1, j])); g.material_index = 0
        ring = [(i, 0) for i in range(nu)] + [(nu - 1, j) for j in range(1, nv)] + [(i, nv - 1) for i in range(nu - 2, -1, -1)] + [(0, j) for j in range(nv - 2, 0, -1)]
        for k in range(len(ring)):
            a, b = ring[k], ring[(k + 1) % len(ring)]
            f = bm.faces.new((top[a], bot[a], bot[b], top[b])); f.material_index = 1
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        me.materials.append(M_ARMOR); me.materials.append(M_GOLD)
        for poly in me.polygons: poly.use_smooth = True
        bv = ob.modifiers.new("bevel", "BEVEL"); bv.width = thick * 0.42; bv.segments = 3; bv.limit_method = "ANGLE"; bv.angle_limit = math.radians(50); bv.harden_normals = False
        if not glue:
            ob.vertex_groups.new(name=bone).add(list(range(len(me.vertices))), 1.0, "REPLACE")
        else:
            # the backplate follows the glove under it (same soft hand/wrist weights), so a wrist droop never lifts it off the hand
            gg = {}
            for vtx in me.vertices:
                _, oi, _ = kd.find(vtx.co); o = vm[oi]
                for kk in range(4):
                    w = float(WW[o, kk])
                    if w <= 0: continue
                    n = jn[int(JJ[o, kk])]
                    if n not in gg: gg[n] = ob.vertex_groups.new(name=n)
                    gg[n].add([vtx.index], w, "ADD")
        ob["part"] = "plate"; objs.append(ob)
        return ob

    W = B[side + "Hand"]; K = (B[side + "HandIndex1"] + B[side + "HandMiddle1"] + B[side + "HandRing1"] + B[side + "HandPinky1"]) / 4
    hax = (K - W).normalized(); across = ortho(B[side + "HandIndex1"] - B[side + "HandPinky1"], hax)
    dors = ortho(Vector((0, 0, 1)), hax)
    if dors.dot(nail_dir("Middle")) < 0: dors = -dors
    span = (B[side + "HandIndex1"] - B[side + "HandPinky1"]).length; HL = (K - W).length
    # ---- metacarpal backplate: arched, raised spine, gold border + gold spine, flares over the wrist cuff
    def back_sample(u, v):
        uu = -0.05 + u * (0.86 + 0.05)
        half = (0.5 * span) * (0.80 + 0.30 * smooth((uu + 0.1) / 0.9)) * (0.80 + 0.20 * math.sqrt(max(0.0, 1 - (2 * u - 1) ** 6)))
        base = W + hax * (HL * uu) + across * (v * half)
        return base + dors * 0.06, -dors
    shell(side + "Backplate", side + "Hand", back_sample, 18 if not LITE else 11, 19 if not LITE else 13, 0.0016, 0.0010, 1, gold_center=0.11, flare=0.0008, arch=0.0045, glue=True)
    # ---- fingers + thumb: knuckle crest cap, proximal / middle lames, distal tip cap (dorsal arc only)
    for f in ("Index", "Middle", "Ring", "Pinky", "Thumb"):
        nd = nail_dir(f)
        for seg in (1, 2, 3):
            a, b = B["%sHand%s%d" % (side, f, seg)], B["%sHand%s%d" % (side, f, seg + 1)]
            ax = (b - a).normalized(); L = (b - a).length; dd = ortho(nd, ax); ss_ = ax.cross(dd)
            def mk(t0, t1, arc, cap=False, ax=ax, L=L, dd=dd, ss_=ss_, a=a):
                def smp(u, v):
                    t = t0 + u * (t1 - t0); phi = 0.0
                    if cap and t > 0.62: phi = smooth((t - 0.62) / (t1 - 0.62)) * math.radians(78)
                    th = v * arc * (1 - 0.55 * phi / math.radians(78)) * (1 - 0.22 * u)
                    rdir = dd * math.cos(th) + ss_ * math.sin(th)
                    dirv = (rdir * math.cos(phi) + ax * math.sin(phi)).normalized()
                    base = a + ax * (L * min(t, 0.62 if cap else t))
                    return base + dirv * 0.035, -dirv
                return smp
            bone = "%sHand%s%d" % (side, f, seg)
            th = 0.0008 if f != "Thumb" else 0.0010
            if seg == 1:
                if f != "Thumb":
                    shell("%s%sKnuckle" % (side, f), bone, mk(-0.30, 0.22, math.radians(46)), 9 if not LITE else 7, 11 if not LITE else 8, 0.0013, 0.0008, 1, arch=0.0006)
                    shell("%s%sLame1" % (side, f), bone, mk(0.27, 0.93, math.radians(40)), 10 if not LITE else 7, 11 if not LITE else 8, th, 0.00035, 0, flare=0.0003, arch=0.0004)
                else:
                    shell("%s%sLame1" % (side, f), bone, mk(0.12, 0.92, math.radians(40)), 10 if not LITE else 7, 11 if not LITE else 8, th, 0.0005, 1, arch=0.0004)
            elif seg == 2:
                shell("%s%sLame2" % (side, f), bone, mk(0.06, 0.92, math.radians(38)), 10 if not LITE else 7, 11 if not LITE else 8, th, 0.00035, 0, flare=0.0003, arch=0.0004)
            else:
                shell("%s%sTip" % (side, f), bone, mk(0.05, 1.0, math.radians(38), cap=True), 12 if not LITE else 8, 11 if not LITE else 8, th, 0.0003, 0, flare=0.0003, arch=0.0003)

# ---------------- apply modifiers, UV, export ----------------
for ob in objs:
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.selected_objects: o.select_set(False)
    ob.select_set(True)
    for m in list(ob.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.01)
    bpy.ops.object.mode_set(mode="OBJECT")

MATS = ["GauntletArmor", "GauntletGold", "GauntletGlove"]
buf = {m: {"P": [], "N": [], "UV": [], "J": [], "W": [], "I": [], "n": 0} for m in MATS}
for ob in objs:
    me = ob.data; uvl = me.uv_layers.active.data
    cn = [tuple(c.vector) for c in me.corner_normals] if hasattr(me, "corner_normals") else None
    if cn is None: me.calc_normals_split(); cn = [tuple(l.normal) for l in me.loops]
    gname = {g.index: g.name for g in ob.vertex_groups}
    vw = []
    for v in me.vertices:
        ws = sorted([(g.weight, gname[g.group]) for g in v.groups if g.weight > 0], reverse=True)[:4]
        s = sum(w for w, _ in ws) or 1; vw.append([(jn.index(n), w / s) for w, n in ws])
    keymap = {}
    for poly in me.polygons:
        mname = me.materials[poly.material_index].name; bb = buf[mname]
        ids = []
        for li in poly.loop_indices:
            vi = me.loops[li].vertex_index; uv = uvl[li].uv; nn = cn[li]
            key = (mname, vi, round(uv[0], 5), round(uv[1], 5), round(nn[0], 3), round(nn[1], 3), round(nn[2], 3))
            if key not in keymap:
                co = me.vertices[vi].co
                bb["P"].append((co.x, co.z, -co.y)); bb["N"].append((nn[0], nn[2], -nn[1])); bb["UV"].append((uv[0], 1 - uv[1]))
                jw = vw[vi] + [(0, 0.0)] * (4 - len(vw[vi]))
                bb["J"].append([j for j, _ in jw]); bb["W"].append([w for _, w in jw]); keymap[key] = bb["n"]; bb["n"] += 1
            ids.append(keymap[key])
        for k in range(1, len(ids) - 1): bb["I"].append((ids[0], ids[k], ids[k + 1]))
out = {}
for m in MATS:
    for k in ("P", "N", "UV", "J", "W", "I"): out[m + "_" + k] = np.array(buf[m][k])
    print(m, "verts", buf[m]["n"], "tris", len(buf[m]["I"]))
np.savez(OUT + "/gauntlets_export%s.npz" % ("_lite" if LITE else ""), **out)

if not LITE:
    # standalone rigged template: an armature with the hand chains, every part parented with its weights
    arm = bpy.data.armatures.new("HolyKnightHandRig"); ao = bpy.data.objects.new("HolyKnightHandRig", arm); bpy.context.collection.objects.link(ao)
    bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode="EDIT")
    eb = {}
    for side in ("Left", "Right"):
        fa = arm.edit_bones.new(side + "ForeArm"); fa.head = B[side + "ForeArm"]; fa.tail = B[side + "Hand"]; eb[fa.name] = fa
        h = arm.edit_bones.new(side + "Hand"); h.head = B[side + "Hand"]; h.tail = B[side + "HandMiddle1"]; h.parent = fa; eb[h.name] = h
        for f in ("Thumb", "Index", "Middle", "Ring", "Pinky"):
            par = h
            for s in (1, 2, 3):
                n = "%sHand%s%d" % (side, f, s); e = arm.edit_bones.new(n); e.head = B[n]; e.tail = B["%sHand%s%d" % (side, f, s + 1)]; e.parent = par; e.use_connect = s > 1; par = e
    bpy.ops.object.mode_set(mode="OBJECT")
    for ob in objs:
        ob.parent = ao; md = ob.modifiers.new("arm", "ARMATURE"); md.object = ao
    bpy.ops.wm.save_as_mainfile(filepath=OUT + "/holy_knight_gauntlets.blend")
    bpy.ops.export_scene.gltf(filepath=OUT + "/holy_knight_gauntlets_template.glb", export_format="GLB", use_selection=False, export_skins=True, export_animations=False)
print("DONE", len(objs), "objects")
