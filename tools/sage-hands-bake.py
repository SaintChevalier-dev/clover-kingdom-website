#!/usr/bin/env python3
"""Sage real hands bake (2026-12-10, realism pass).

Why: the Meshy mesh fused Sage's fingers into one low-poly paddle (~260 vertices a hand). Bone posing can't separate fused geometry,
so the hands always read clumped and doll-like (Saint Chevalier, 2026-12-10: "the hands are still a little messed up").
What this does (deterministic, re-runnable, no new bones, no re-rig):
  1. Takes the left and right hands of the MakeHuman base mesh (CC0, released Sept 2020; makehuman/data/3dobjs/base.obj, kept beside
     this script's output notes) cut 1.3 cm above the wrist (the stub tucks into her dark cuff; the part behind the wrist is slimmed 12% so no skin peeks past the cuff), with the MakeHuman joint helpers as landmarks.
  2. Retargets each hand onto Sage's EXISTING bind skeleton: one transform per bone (wrist->knuckles for the palm, one per finger and
     thumb segment) maps each MakeHuman segment onto Sage's segment (length along the bone, one hand-wide scale across it, twist
     from the palm plane), blended with the same skin weights, so the hand lands exactly on her joints with straight bind fingers.
  3. Skins it to her existing Hand / finger / thumb bones (soft blends across every joint; the wrist ring blends into the forearm),
     adds COLOR_0 (paler nails, pinker tips and knuckles, lighter palm) and appends it as mesh node "SageHands" on skin 0 with its
     own material "SageSkin". The body mesh is untouched; base/sage-3d.js hides the old paddle triangles at load (?hands=old compares).
Usage: python3 tools/sage-hands-bake.py <makehuman base.obj> base/assets/sage/sage_rigged.glb [more.glb ...]  (idempotent: replaces an
existing SageHands node). Needs numpy.
"""
import json, struct, sys, importlib.util, os
import numpy as np

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("hr", os.path.join(here, "sage-hand-reskin.py")); hr = importlib.util.module_from_spec(spec); spec.loader.exec_module(hr)

def load_obj(path):
    V = []; groups = {}; cur = None
    for line in open(path):
        if line.startswith("v "): V.append([float(x) for x in line.split()[1:4]])
        elif line.startswith("g "): cur = line.split()[1]; groups.setdefault(cur, [])
        elif line.startswith("f "): groups[cur].append([int(p.split("/")[0]) - 1 for p in line.split()[1:]])
    V = np.array(V)
    J = {g[6:]: V[sorted(set(i for f in fs for i in f))].mean(0) for g, fs in groups.items() if g.startswith("joint-")}
    return V, groups["body"], J

def nrm(v): return v / (np.linalg.norm(v) + 1e-12)
def frame(axis, ref):
    a = nrm(axis); r = ref - a * np.dot(ref, a); r = nrm(r); c = np.cross(a, r)
    return np.stack([a, r, c], 1)  # columns

def seg_dist(P, A, B):
    AB = B - A; t = np.clip(((P - A) @ AB) / (AB @ AB), 0, 1); return np.linalg.norm(P - (A + t[:, None] * AB), axis=1), t

FING = {"Thumb": 1, "Index": 2, "Middle": 3, "Ring": 4, "Pinky": 5}

def build_side(V, F, J, side, sb):
    s = "l" if side == "Left" else "r"
    j = lambda n: J["%s-%s" % (s, n)]
    wr, el = j("hand"), j("elbow")
    fj = {f: [j("finger-%d-%d" % (k, i)) for i in range(1, 5)] for f, k in FING.items()}
    # Sage landmarks
    sj = {f: [sb["%sHand%s%d" % (side, f, i)] for i in range(1, 5)] for f in FING}
    sw = sb[side + "Hand"]
    # ---- region: body faces whose vertices are past a cut 2.2 cm (MakeHuman dm units: 0.22) up the forearm from the wrist
    fa = nrm(wr - el)
    keepV = np.where(((V - wr) @ fa > -0.13) & (np.linalg.norm(V - wr, axis=1) < 2.2))[0]
    ks = set(keepV.tolist())
    faces = [f for f in F if all(i in ks for i in f)]
    used = sorted(set(i for f in faces for i in f)); remap = {o: n for n, o in enumerate(used)}
    P = V[used]
    tris = []
    for f in faces:
        g = [remap[i] for i in f]
        for k in range(1, len(g) - 1): tris.append([g[0], g[k], g[k + 1]])
    tris = np.array(tris)
    # ---- palm frames (axis wrist->middle MCP, ref = across the knuckles toward the thumb side)
    mh_across = fj["Index"][0] - fj["Pinky"][0]; sg_across = sj["Index"][0] - sj["Pinky"][0]
    mh_hand_len = np.linalg.norm(fj["Middle"][0] - wr); sg_hand_len = np.linalg.norm(sj["Middle"][0] - sw)
    s_perp = np.linalg.norm(sg_across) / np.linalg.norm(mh_across)
    s_perp = 0.5 * s_perp + 0.5 * (sg_hand_len / mh_hand_len)
    bones = []  # (name, mhA, mhB, sgA, sgB)
    bones.append((side + "Hand", wr, fj["Middle"][0], sw, sj["Middle"][0]))
    for f in FING:
        for i in range(3):
            bones.append(("%sHand%s%d" % (side, f, i + 1), fj[f][i], fj[f][i + 1], sj[f][i], sj[f][i + 1]))
    T = {}
    for name, a, b, A, B in bones:
        Fm = frame(b - a, mh_across); Fs = frame(B - A, sg_across)
        L = np.linalg.norm(B - A) / np.linalg.norm(b - a)
        if name == side + "Hand": L = sg_hand_len / mh_hand_len
        S = np.diag([L, s_perp, s_perp])
        M = Fs @ S @ Fm.T
        T[name] = (M, a, A)
    # ---- weights in MakeHuman space: capsules; palm = wrist->each MCP (incl. the thumb's base) all owned by Hand
    caps = []
    for f in ["Index", "Middle", "Ring", "Pinky", "Thumb"]: caps.append((side + "Hand", wr, fj[f][0], 1.0))
    for f in FING:
        for i in range(3): caps.append(("%sHand%s%d" % (side, f, i + 1), fj[f][i], fj[f][i + 1], 1.0))
    D = np.stack([seg_dist(P, a, b)[0] for _, a, b, _ in caps], 1)
    names = [c[0] for c in caps]
    W = 1.0 / (D ** 6 + 1e-9)
    # merge duplicate names
    un = sorted(set(names), key=names.index); Wm = np.zeros((len(P), len(un)))
    for k, n in enumerate(names): Wm[:, un.index(n)] = np.maximum(Wm[:, un.index(n)], W[:, k])
    top = np.argsort(-Wm, 1)[:, :3]
    WT = np.take_along_axis(Wm, top, 1); WT /= WT.sum(1, keepdims=True)
    WT[WT < 0.04] = 0; WT /= WT.sum(1, keepdims=True)
    # ---- wrist: vertices behind the wrist follow the forearm a bit, and are slimmed toward the forearm axis so they stay inside the cuff
    back = (P - wr) @ fa
    fw = np.clip(-back / 0.13, 0, 1) * 0.5
    sl = np.clip(-back / 0.13, 0, 1) * 0.12
    axp = wr + np.outer(back, fa)
    P = P - (P - axp) * sl[:, None]
    # ---- retarget positions: blended per-bone transforms
    out = np.zeros_like(P)
    for k in range(3):
        for bi, n in enumerate(un):
            m = top[:, k] == bi
            if not m.any(): continue
            M, a, A = T[n]
            out[m] += WT[m, k:k + 1] * ((P[m] - a) @ M.T + A)
    # ---- colours (linear factors on the skin colour): nails, tips, knuckles, palm
    col = np.ones((len(P), 3))
    palmN_mh = nrm(np.cross(fj["Middle"][0] - wr, mh_across))
    # palm side = side the thumb tip sits on
    if np.dot(palmN_mh, fj["Thumb"][3] - fj["Index"][0]) < 0: palmN_mh = -palmN_mh
    for f in FING:
        a, b = fj[f][2], fj[f][3]
        d, t = seg_dist(P, a, b)
        ax = nrm(b - a); r = P - (a + t[:, None] * (b - a)); r_len = np.linalg.norm(r, axis=1) + 1e-9
        dorsal = -(r @ (palmN_mh if f != "Thumb" else nrm(palmN_mh * 0.6 - mh_across * 0.8 * (1 if side == "Left" else 1)))) / r_len
        if f == "Thumb":
            # the thumb nail faces away from the palm and the index finger
            tn = nrm(np.cross(ax, palmN_mh)); tn = tn if np.dot(tn, fj["Index"][0] - fj["Thumb"][2]) < 0 else -tn
            dorsal = (r @ nrm(tn * 0.7 - palmN_mh * 0.7)) / r_len
        near = d < 0.14
        nail = near & (t > 0.32) & (dorsal > 0.55)
        col[nail] = [1.2, 1.08, 1.06]
        tip = near & (t > 0.75) & ~nail
        col[tip] *= [1.06, 0.93, 0.92]
    # palm lighter
    pd = (P - wr) @ palmN_mh
    palm = (pd > 0.12) & (np.min(D[:, :5], 1) < 0.5)
    col[palm] *= [1.07, 1.0, 0.98]
    # pass 2: the wrist darkens into the cuff (the cuff's own shadow), so any sliver at the seam reads as shade under the armour, not a gap
    cuff = np.clip((0.02 - back) / 0.12, 0, 1); cuff = cuff * cuff * (3 - 2 * cuff)
    col *= (1 - 0.62 * cuff)[:, None]
    return out, tris, un, top, WT, fw, col

def process(obj, path):
    V, F, J = load_obj(obj)
    j, b = hr.load(path)
    sk = j["skins"][0]; jn = [j["nodes"][i]["name"].replace("mixamorig:", "") for i in sk["joints"]]
    IBM = hr.read(j, b, sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    BW = np.linalg.inv(IBM); sb = {n: BW[i, :3, 3] for i, n in enumerate(jn)}
    bodyNode = next(i for i, n in enumerate(j["nodes"]) if "skin" in n and "mesh" in n and n.get("name") != "SageHands")
    allP = []; allT = []; allJ = []; allW = []; allC = []; off = 0
    for side in ["Left", "Right"]:
        P, T, un, top, WT, fw, col = build_side(V, F, J, side, sb)
        JJ = np.zeros((len(P), 4), np.uint16); WW = np.zeros((len(P), 4), np.float32)
        for k in range(3):
            JJ[:, k] = [jn.index(un[t]) for t in top[:, k]]; WW[:, k] = WT[:, k]
        # forearm share on the wrist ring
        WW[:, :3] *= (1 - fw)[:, None]; JJ[:, 3] = jn.index(side + "ForeArm"); WW[:, 3] = fw
        allP.append(P); allT.append(T + off); allJ.append(JJ); allW.append(WW); allC.append(col); off += len(P)
    P = np.concatenate(allP).astype(np.float32); T = np.concatenate(allT).astype(np.uint32)
    JJ = np.concatenate(allJ); WW = np.concatenate(allW).astype(np.float32); C = np.clip(np.concatenate(allC), 0, 2).astype(np.float32)
    # normals
    N = np.zeros_like(P); tri = P[T]; fn = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
    for k in range(3): np.add.at(N, T[:, k], fn)
    N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-12
    # outward check: normals should point away from the nearest bone; flip winding if most point inward
    hand_c = np.array([sb["LeftHandMiddle1"], sb["RightHandMiddle1"]])
    side_c = np.where(P[:, 0:1] > 0, hand_c[0], hand_c[1])
    if np.mean(np.sum(N * (P - side_c), 1) > 0) < 0.5:
        T = T[:, [0, 2, 1]]; N = -N
    # remove an old bake
    if any(n.get("name") == "SageHands" for n in j["nodes"]):
        hi = next(i for i, n in enumerate(j["nodes"]) if n.get("name") == "SageHands")
        for n in j["nodes"]:
            if "children" in n and hi in n["children"]: n["children"].remove(hi)
        for sc in j["scenes"]:
            if hi in sc["nodes"]: sc["nodes"].remove(hi)
        j["nodes"][hi] = {"name": "SageHands_removed"}
    acc = lambda arr, ct, typ, mm=False: hr.append_accessor(j, b, arr, ct, typ)
    ia = acc(T.ravel(), 5125, "SCALAR"); pa = acc(P, 5126, "VEC3"); na = acc(N, 5126, "VEC3"); ja = acc(JJ, 5123, "VEC4"); wa = acc(WW, 5126, "VEC4"); ca = acc(C, 5126, "VEC3")
    j["accessors"][pa]["min"] = P.min(0).tolist(); j["accessors"][pa]["max"] = P.max(0).tolist()
    mats = j["materials"]; mi = next((i for i, m in enumerate(mats) if m.get("name") == "SageSkin"), None)
    if mi is None: mats.append({"name": "SageSkin", "pbrMetallicRoughness": {"baseColorFactor": [0.29, 0.18, 0.13, 1], "metallicFactor": 0, "roughnessFactor": 0.55}}); mi = len(mats) - 1
    j["meshes"].append({"name": "SageHands", "primitives": [{"attributes": {"POSITION": pa, "NORMAL": na, "JOINTS_0": ja, "WEIGHTS_0": wa, "COLOR_0": ca}, "indices": ia, "material": mi}]})
    node = {"name": "SageHands", "mesh": len(j["meshes"]) - 1, "skin": 0}
    j["nodes"].append(node); ni = len(j["nodes"]) - 1
    parent = next((i for i, n in enumerate(j["nodes"]) if bodyNode in n.get("children", [])), None)
    if parent is not None: j["nodes"][parent]["children"].append(ni)
    else: j["scenes"][0]["nodes"].append(ni)
    j.setdefault("asset", {}).setdefault("extras", {})["handsBake"] = "2026-12-10 tools/sage-hands-bake.py (MakeHuman CC0 hands)"
    hr.save(path, j, b)
    print(path, "hands verts", len(P), "tris", len(T))

if __name__ == "__main__":
    for p in sys.argv[2:]: process(sys.argv[1], p)
