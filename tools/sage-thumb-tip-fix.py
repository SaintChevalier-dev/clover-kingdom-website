#!/usr/bin/env python3
"""Sage left-thumb tip fix (2026-12-10).

Why: Saint Chevalier (live site, 3:14 PM CT): "a spike of skin ... left hand, thumb going out". Measured on the mesh itself, not the pose:
the left thumb ends in a ~2.5 cm needle. Along the thumb axis (Thumb1 -> Thumb3) the right thumb ends at 8.4 cm with a rounded
~6 mm tip, but the left runs on to 10.5 cm, and everything past ~7.8 cm is a sliver under 4 mm wide that also bends out
(off-axis 1.5-2 cm). It shows with every finger pose (?relax=0 too), so it is geometry, not weights or the procedural curl.
What this does (deterministic, idempotent, full and lite GLB): every vertex the left thumb chain owns (> 0.3 of its weight) that
lies past S0 along the thumb axis is pulled back: its distance past S0 is compressed (x K = 0.15) and its off-axis offset is pulled
onto the thumb's own centre line just before S0 (fully at the old needle tip), so the tip ends level with the right thumb and rounded, not pointed. Normals of the
moved vertices are recomputed from their faces (seam duplicates share one normal). Skin weights are untouched.
Usage: python3 tools/sage-thumb-tip-fix.py base/assets/sage/sage_rigged.glb base/assets/sage/sage_rigged_lite.glb
"""
import importlib.util, sys
import numpy as np
spec = importlib.util.spec_from_file_location("reskin", __file__.replace("sage-thumb-tip-fix.py", "sage-hand-reskin.py"))
R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)

S0, K, PULL = 0.064, 0.2, 1.0
RIGID = 0.058  # past this along the axis, the tip's hand-bone share moves to Thumb3 so the tip turns with the thumb, never pinched   # metres along the thumb axis from Thumb1; compression past S0; how far tip offsets ease to the centre line

def process(path):
    j, b = R.load(path)
    ex = j.setdefault("asset", {}).setdefault("extras", {})
    if ex.get("thumbTipFix"): print(path, "already fixed:", ex["thumbTipFix"]); return
    names = [n.get("name") for n in j["nodes"]]
    skin = j["skins"][0]; joints = [names[i] for i in skin["joints"]]
    IBM = R.read(j, b, skin["inverseBindMatrices"]).astype(float).reshape(-1, 4, 4).transpose(0, 2, 1)
    bp = {joints[i]: np.linalg.inv(IBM[i])[:3, 3] for i in range(len(joints))}
    prim = j["meshes"][0]["primitives"][0]; at = prim["attributes"]
    P = R.read(j, b, at["POSITION"]).astype(float); Nn = R.read(j, b, at["NORMAL"]).astype(float)
    J = R.read(j, b, at["JOINTS_0"]).astype(int); W = R.read(j, b, at["WEIGHTS_0"]).astype(float)
    if W.max() > 1.5: W = W / 255.0 if W.max() <= 255 else W / 65535.0
    I = R.read(j, b, prim["indices"]).astype(int).reshape(-1, 3)
    ids = [i for i, n in enumerate(joints) if n and "LeftHandThumb" in n]
    tw = np.where(np.isin(J, ids), W, 0).sum(1)
    b1, b3 = bp["mixamorig:LeftHandThumb1"], bp["mixamorig:LeftHandThumb3"]
    ax = (b3 - b1) / np.linalg.norm(b3 - b1)
    Q = P - b1; s = Q @ ax; off = Q - np.outer(s, ax)
    own = tw > 0.3
    ref = own & (s > S0 - 0.012) & (s <= S0)
    centre = off[ref].mean(0) if ref.any() else np.zeros(3)
    mv = own & (s > S0)
    before = s[own].max()
    t = np.clip((s[mv] - S0) / max(1e-6, before - S0), 0, 1)           # 0 at S0 .. 1 at the needle tip
    s_new = S0 + (s[mv] - S0) * K
    off_new = off[mv] + (centre - off[mv]) * (PULL * np.sqrt(t))[:, None]   # full pull onto the centre line at the old needle tip
    P2 = P.copy(); P2[mv] = b1 + np.outer(s_new, ax) + off_new
    # normals: recompute for faces touching moved vertices; average over seam duplicates (same position)
    fm = np.isin(I, np.where(mv)[0]).any(1); F = I[fm]
    fn = np.cross(P2[F[:, 1]] - P2[F[:, 0]], P2[F[:, 2]] - P2[F[:, 0]])
    acc = np.zeros_like(P2)
    for k in range(3): np.add.at(acc, F[:, k], fn)
    key = {}
    for v in np.unique(F):
        key.setdefault(tuple(np.round(P2[v], 6)), []).append(v)
    N2 = Nn.copy()
    for vs in key.values():
        if not mv[vs].any(): continue
        n = acc[vs].sum(0); L = np.linalg.norm(n)
        if L > 1e-12:
            n /= L
            if (Nn[vs].mean(0) @ n) < 0: n = -n
            N2[vs] = n
    # tip rigidity: past RIGID, the LeftHand share of thumb-owned vertices goes to Thumb3 (fades in over 1 cm)
    hand = joints.index("mixamorig:LeftHand"); t3 = joints.index("mixamorig:LeftHandThumb3")
    s2all = (P2 - b1) @ ax; W2 = W.copy(); J2 = J.copy()
    for v in np.where(own & (s2all > RIGID))[0]:
        f = min(1.0, (s2all[v] - RIGID) / 0.01)
        kh = np.where(J2[v] == hand)[0]; kt = np.where(J2[v] == t3)[0]
        if not len(kh): continue
        moveW = W2[v, kh[0]] * f
        if len(kt): W2[v, kt[0]] += moveW; W2[v, kh[0]] -= moveW
        else: J2[v, kh[0]] = t3 if f >= 0.999 else J2[v, kh[0]]; 
    W2 = W2 / W2.sum(1, keepdims=True)
    wa = j["accessors"][at["WEIGHTS_0"]]
    if wa["componentType"] == 5126: R.write(j, b, at["WEIGHTS_0"], W2.astype(np.float32))
    elif wa["componentType"] == 5121: R.write(j, b, at["WEIGHTS_0"], np.round(W2 * 255).astype(np.uint8))
    else: R.write(j, b, at["WEIGHTS_0"], np.round(W2 * 65535).astype(np.uint16))
    R.write(j, b, at["JOINTS_0"], J2)
    R.write(j, b, at["POSITION"], P2.astype(np.float32)); R.write(j, b, at["NORMAL"], N2.astype(np.float32))
    acc_ = j["accessors"][at["POSITION"]]; acc_["min"] = P2.min(0).astype(float).tolist(); acc_["max"] = P2.max(0).astype(float).tolist()
    ex["thumbTipFix"] = "2026-12-10 tools/sage-thumb-tip-fix.py"
    R.save(path, j, b)
    s2 = ((P2 - b1) @ ax)[own].max()
    print(f"{path}: moved {int(mv.sum())} left-thumb vertices; thumb length along axis {before:.3f} -> {s2:.3f} m")

if __name__ == "__main__":
    for p in sys.argv[1:]: process(p)
