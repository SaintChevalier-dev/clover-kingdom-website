#!/usr/bin/env python3
"""Sage skin mask bake (2026-12-10, realism pass 2).

Why: her face is painted on the same Meshy body material as the armour, hair and wings, so the renderer can't treat skin as skin (soft
scatter, satin-not-plastic roughness, tone-matched hands). This bakes one float attribute _SKINW (0..1) on the body primitive: 1 on
the visible skin of the face and front of the neck, 0 elsewhere (armour, hair, wings, eyes stay 0 by colour), smoothed over the mesh
so there is no seam. It also stores the median skin colour (sRGB 0..255) in asset.extras.skinRGB so the separate real hands can be
tinted to exactly her face (base/sage-skin.js).
Usage: python3 tools/sage-skin-bake.py base/assets/sage/sage_rigged.glb [more.glb ...]   (idempotent; run after sage-hair-bake.py).
"""
import sys, os, importlib.util
import numpy as np
from PIL import Image
from scipy.sparse import coo_matrix, diags

here = os.path.dirname(os.path.abspath(__file__))
_argv = sys.argv; sys.argv = [sys.argv[0]]
spec = importlib.util.spec_from_file_location("hb", os.path.join(here, "sage-hair-bake.py")); hb = importlib.util.module_from_spec(spec); spec.loader.exec_module(hb)
sys.argv = _argv
hr, ss = hb.hr, hb.ss

def process(path):
    j, b = hr.load(path)
    bodyNode = next(i for i, n in enumerate(j["nodes"]) if "skin" in n and "mesh" in n and n.get("name") != "SageHands")
    prim = j["meshes"][j["nodes"][bodyNode]["mesh"]]["primitives"][0]; at = prim["attributes"]
    P = hr.read(j, b, at["POSITION"]); UV = hr.read(j, b, at["TEXCOORD_0"])
    I = hr.read(j, b, prim["indices"]).ravel().reshape(-1, 3)
    HW = hr.read(j, b, at["_HAIRW"]).ravel() if "_HAIRW" in at else np.zeros(len(P))
    mat = j["materials"][prim["material"]]; d = os.path.dirname(path)
    img = lambda ti: np.asarray(Image.open(os.path.join(d, j["images"][j["textures"][ti]["source"]]["uri"])).convert("RGB")).astype(np.float32) / 255
    base = img(mat["pbrMetallicRoughness"]["baseColorTexture"]["index"]); mr = img(mat["pbrMetallicRoughness"]["metallicRoughnessTexture"]["index"])
    H, W = base.shape[:2]; u = np.clip((UV[:, 0] % 1) * W, 0, W - 1).astype(int); v = np.clip((UV[:, 1] % 1) * H, 0, H - 1).astype(int)
    C = base[v, u]; M = mr[v, u]; hsv = hb.rgb2hsv(C)
    names = [j["nodes"][i]["name"].replace("mixamorig:", "") for i in j["skins"][0]["joints"]]
    IB = hr.read(j, b, j["skins"][0]["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
    hp = np.linalg.inv(IB[names.index("Head")])[:3, 3]
    dx, dy, dz = P[:, 0] - hp[0], P[:, 1] - hp[1], P[:, 2] - hp[2]
    # region: front of the head below the hairline (soft box), plus the front of the neck down to the collar
    face = ss(0.095, 0.075, np.abs(dx)) * ss(0.02, 0.045, dz) * ss(-0.075, -0.045, dy) * ss(0.13, 0.10, dy)
    neck = ss(0.055, 0.04, np.abs(dx)) * ss(-0.005, 0.015, dz) * ss(-0.15, -0.12, dy) * ss(-0.03, -0.05, dy)
    region = np.maximum(face, neck)
    # colour: her warm brown skin (hue ~18-38, mid saturation, not too dark: eyes/brows/lashes, not too bright: eye whites/teeth), not metal
    col = ss(14, 20, hsv[:, 0]) * (1 - ss(38, 44, hsv[:, 0])) * ss(0.12, 0.2, hsv[:, 1]) * (1 - ss(0.55, 0.68, hsv[:, 1]))
    col *= ss(0.2, 0.3, hsv[:, 2]) * (1 - ss(0.86, 0.95, hsv[:, 2])) * (1 - ss(0.2, 0.35, M[:, 2]))
    s = region * col * (1 - np.clip(HW * 3, 0, 1))
    n = len(P); r = np.concatenate([I[:, 0], I[:, 1], I[:, 2], I[:, 1], I[:, 2], I[:, 0]]); c = np.concatenate([I[:, 1], I[:, 2], I[:, 0], I[:, 0], I[:, 1], I[:, 2]])
    A = coo_matrix((np.ones(len(r)), (r, c)), shape=(n, n)).tocsr(); A.data[:] = 1
    Dn = diags(1 / (np.asarray(A.sum(1)).ravel() + 1e-9)) @ A
    for _ in range(3): s = 0.5 * s + 0.5 * (Dn @ s)
    w = np.clip(ss(0.15, 0.55, s) * (region > 0.01), 0, 1).astype(np.float32)
    if "_SKINW" in at: hr.write(j, b, at["_SKINW"], w.reshape(-1, 1))
    else: at["_SKINW"] = hr.append_accessor(j, b, w, 5126, "SCALAR")
    strong = w > 0.6
    med = (np.median(C[strong], 0) * 255).round().astype(int).tolist() if strong.sum() > 20 else [120, 98, 75]
    ex = j.setdefault("asset", {}).setdefault("extras", {}); ex["skinRGB"] = med; ex["skinBake"] = "2026-12-10 tools/sage-skin-bake.py"
    hr.save(path, j, b)
    print(path, "skin verts (w>0.05):", int((w > 0.05).sum()), "strong:", int(strong.sum()), "median skin sRGB:", med)

if __name__ == "__main__":
    for p in sys.argv[1:]: process(p)
