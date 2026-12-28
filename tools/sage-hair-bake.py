#!/usr/bin/env python3
"""Sage flowing hair, weight bake (2026-12-10, realism pass).

Why: her golden hair is painted onto the Meshy body shell and skinned rigidly to Head / Neck / Spine / shoulders (the rig has no hair
bones), so it never moved ("the hair's not flowing", Saint Chevalier 2026-12-10). Re-rigging is off the table, so the hair gets secondary
motion in the vertex shader instead (base/sage-hair.js): every body vertex carries a hair-flow weight and the shader sways it.
What this writes: one float attribute _HAIRW (0..1) on the body primitive of each GLB, no other change.
  hair membership = texture colour (golden-brown hue 24-44 deg, saturation 0.16-0.62, low metal, high roughness: the armour trim is
  metallic, the feathers unsaturated) x region (owned by Head / Neck / Spine* / shoulders, not the face, not the wings or arms),
  smoothed over the mesh so there are no hard seams; times a flow ramp that is 0 at the scalp (above ear level) and 1 at the ends,
  so roots stay put and the lengths swing.
Usage: python3 tools/sage-hair-bake.py base/assets/sage/sage_rigged.glb [more.glb ...]   (idempotent: replaces _HAIRW). numpy, scipy, PIL.
"""
import sys, os, importlib.util
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, diags

here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("hr", os.path.join(here, "sage-hand-reskin.py")); hr = importlib.util.module_from_spec(spec); spec.loader.exec_module(hr)

def rgb2hsv(c):
    r, g, b = c[:, 0], c[:, 1], c[:, 2]; mx = c.max(1); mn = c.min(1); d = mx - mn + 1e-9
    h = np.where(mx == r, ((g - b) / d) % 6, np.where(mx == g, (b - r) / d + 2, (r - g) / d + 4)) * 60
    return np.stack([h, (mx - mn) / (mx + 1e-9), mx], 1)

def ss(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)

def process(path):
    j, b = hr.load(path)
    bodyNode = next(i for i, n in enumerate(j["nodes"]) if "skin" in n and "mesh" in n and n.get("name") not in ("SageHands",))
    prim = j["meshes"][j["nodes"][bodyNode]["mesh"]]["primitives"][0]; at = prim["attributes"]
    P = hr.read(j, b, at["POSITION"]); UV = hr.read(j, b, at["TEXCOORD_0"]); JN = hr.read(j, b, at["JOINTS_0"]).astype(int); WT = hr.read(j, b, at["WEIGHTS_0"])
    I = hr.read(j, b, prim["indices"]).ravel().reshape(-1, 3)
    mat = j["materials"][prim["material"]]; d = os.path.dirname(path)
    img = lambda ti: np.asarray(Image.open(os.path.join(d, j["images"][j["textures"][ti]["source"]]["uri"])).convert("RGB")).astype(np.float32) / 255
    base = img(mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]); mr = img(mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"])
    def samp(T):
        H, W = T.shape[:2]; u = np.clip((UV[:, 0] % 1) * W, 0, W - 1).astype(int); v = np.clip((UV[:, 1] % 1) * H, 0, H - 1).astype(int); return T[v, u]
    C = samp(base); M = samp(mr); hsv = rgb2hsv(C)
    names = [j["nodes"][i]["name"].replace("mixamorig:", "") for i in j["skins"][0]["joints"]]
    dom = np.array([names[k] for k in JN[np.arange(len(P)), WT.argmax(1)]])
    head = np.array([names.index("Head")]); hp = np.linalg.inv(hr.read(j, b, j["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)[names.index("Head")])[:3, 3]
    region = np.isin(dom, ["Head", "Neck", "Spine2", "Spine1", "Spine", "LeftShoulder", "RightShoulder", "HeadTop_End", "headfront"])
    face = (P[:, 2] > hp[2] + 0.035) & (P[:, 1] > hp[1] - 0.04) & (np.abs(P[:, 0] - hp[0]) < 0.085)
    col = ss(22, 26, hsv[:, 0]) * (1 - ss(42, 48, hsv[:, 0])) * ss(0.14, 0.2, hsv[:, 1]) * (1 - ss(0.6, 0.7, hsv[:, 1])) * ss(0.16, 0.24, hsv[:, 2]) * (1 - ss(0.82, 0.9, hsv[:, 2]))
    col *= (1 - ss(0.12, 0.25, M[:, 2])) * ss(0.45, 0.58, M[:, 1])
    s = col * region * (~face)
    # smooth over the mesh (vertex adjacency)
    n = len(P); r = np.concatenate([I[:, 0], I[:, 1], I[:, 2], I[:, 1], I[:, 2], I[:, 0]]); c = np.concatenate([I[:, 1], I[:, 2], I[:, 0], I[:, 0], I[:, 1], I[:, 2]])
    A = coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)).tocsr(); A.data[:] = 1
    deg = np.asarray(A.sum(1)).ravel() + 1e-9; Dn = diags(1 / deg) @ A
    for _ in range(6): s = 0.4 * s + 0.6 * (Dn @ s)
    s = ss(0.28, 0.6, s) * region * (~face)
    for _ in range(2): s = 0.5 * s + 0.5 * (Dn @ s)
    # flow ramp: 0 above ear level, 1 at the ends (back fall reaches ~1.05 m, the front locks ~1.2 m)
    root = hp[1] + 0.11
    flow = ss(root, root - 0.38, P[:, 1])
    # keep the hair right against the neck and the top of the shoulders calmer (it rests on them)
    w = np.clip(s * flow, 0, 1).astype(np.float32)
    if "_HAIRW" in at:
        hr.write(j, b, at["_HAIRW"], w.reshape(-1, 1))
    else:
        at["_HAIRW"] = hr.append_accessor(j, b, w, 5126, "SCALAR")
    j.setdefault("asset", {}).setdefault("extras", {})["hairBake"] = "2026-12-10 tools/sage-hair-bake.py"
    hr.save(path, j, b)
    print(path, "hair verts (w>0.05):", int((w > 0.05).sum()), "strong (>0.5):", int((w > 0.5).sum()), "of", n)
    return P, w

if __name__ == "__main__":
    for p in sys.argv[1:]: process(p)
