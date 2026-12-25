#!/usr/bin/env python3
"""Sage armored gauntlets inject (2026-12-11, Saint Chevalier: black glove, white-and-gold plates only on the back of the hand and fingers).
The gauntlets are modelled in Blender by tools/sage-gauntlets-blender.py (glove = her real five-finger hand surface inflated 0.9 mm,
plates ray-fitted to the back of the hand / each finger segment, bevelled + subdivided, each plate rigid to its own bone).
This appends them to her GLB as node "SageGauntlets" on her EXISTING skin 0 (no new bones, no re-rig, body/animations/morphs untouched),
with three materials (armor ivory, gold trim, black glove) and small tiling detail maps. Idempotent: replaces an earlier SageGauntlets.
Usage: python3 tools/sage-gauntlets-inject.py <gauntlets_export.npz> <glb> <tex-prefix>
"""
import sys, os, importlib.util, numpy as np
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("hr", os.path.join(here, "sage-hand-reskin.py")); hr = importlib.util.module_from_spec(spec); spec.loader.exec_module(hr)
NPZ, GLB, PFX = sys.argv[1], sys.argv[2], sys.argv[3]
d = np.load(NPZ); j, b = hr.load(GLB)
for i, n in enumerate(j["nodes"]):
    if n.get("name") == "SageGauntlets":
        for m in j["nodes"]:
            if i in m.get("children", []): m["children"].remove(i)
        for sc in j["scenes"]:
            if i in sc["nodes"]: sc["nodes"].remove(i)
        j["nodes"][i] = {"name": "SageGauntlets_removed"}
def tex(uri):
    for k, im in enumerate(j["images"]):
        if im.get("uri") == uri: break
    else:
        j["images"].append({"name": uri.split(".")[0], "uri": uri}); k = len(j["images"]) - 1
    for t, tx in enumerate(j["textures"]):
        if tx["source"] == k: return t
    j["textures"].append({"sampler": 0, "source": k}); return len(j["textures"]) - 1
def material(name, spec_):
    for i, m in enumerate(j["materials"]):
        if m.get("name") == name: j["materials"][i] = spec_; return i
    j["materials"].append(spec_); return len(j["materials"]) - 1
srgb = lambda c: [((x / 255) ** 2.2) for x in c] + [1]
mats = {
  "GauntletArmor": material("SageGauntletArmor", {"name": "SageGauntletArmor", "normalTexture": {"index": tex(PFX + "armor_n.jpg"), "scale": 0.12}, "pbrMetallicRoughness": {"baseColorFactor": srgb((201, 186, 168)), "metallicFactor": 1.0, "roughnessFactor": 1.0, "metallicRoughnessTexture": {"index": tex(PFX + "armor_mr.jpg")}}}),
  "GauntletGold": material("SageGauntletGold", {"name": "SageGauntletGold", "normalTexture": {"index": tex(PFX + "armor_n.jpg"), "scale": 0.08}, "pbrMetallicRoughness": {"baseColorFactor": srgb((176, 140, 88)), "metallicFactor": 0.85, "roughnessFactor": 0.32}}),
  "GauntletGlove": material("SageGauntletGlove", {"name": "SageGauntletGlove", "normalTexture": {"index": tex(PFX + "glove_n.jpg"), "scale": 0.1}, "pbrMetallicRoughness": {"baseColorFactor": srgb((24, 22, 21)), "metallicFactor": 0.0, "roughnessFactor": 0.6}}),
}
prims = []; allP = []
for k, mi in mats.items():
    P = d[k + "_P"].astype(np.float32); N = d[k + "_N"].astype(np.float32); UV = d[k + "_UV"].astype(np.float32); J = d[k + "_J"].astype(np.uint16); W = d[k + "_W"].astype(np.float32); I = d[k + "_I"].astype(np.uint32)
    W /= W.sum(1, keepdims=True) + 1e-12; allP.append(P)
    # lean: joints as bytes (skin has < 256 joints), weights as normalized bytes summing to exactly 255
    J = J.astype(np.uint8); Wq = np.floor(W * 255 + 0.5).astype(np.int32); Wq[np.arange(len(Wq)), Wq.argmax(1)] += 255 - Wq.sum(1); W = Wq.astype(np.uint8)
    acc = lambda arr, ct, typ: hr.append_accessor(j, b, arr, ct, typ)
    pa = acc(P, 5126, "VEC3"); j["accessors"][pa]["min"] = P.min(0).tolist(); j["accessors"][pa]["max"] = P.max(0).tolist()
    prims.append({"attributes": {"POSITION": pa, "NORMAL": acc(N, 5126, "VEC3"), "TEXCOORD_0": acc(UV, 5126, "VEC2"), "JOINTS_0": acc(J, 5121, "VEC4"), "WEIGHTS_0": acc(W, 5121, "VEC4")}, "indices": acc(I.ravel(), 5123 if len(P) < 65535 else 5125, "SCALAR"), "material": mi})
    j["accessors"][prims[-1]["attributes"]["WEIGHTS_0"]]["normalized"] = True
j["meshes"].append({"name": "SageGauntlets", "primitives": prims})
node = {"name": "SageGauntlets", "mesh": len(j["meshes"]) - 1, "skin": 0}; j["nodes"].append(node); ni = len(j["nodes"]) - 1
hi = next(i for i, n in enumerate(j["nodes"]) if n.get("name") == "SageHands")
parent = next((i for i, n in enumerate(j["nodes"]) if hi in n.get("children", [])), None)
if parent is not None: j["nodes"][parent]["children"].append(ni)
else: j["scenes"][0]["nodes"].append(ni)
j.setdefault("asset", {}).setdefault("extras", {})["gauntletsBake"] = "2026-12-11 tools/sage-gauntlets-blender.py + sage-gauntlets-inject.py (black glove, dorsal white-and-gold plates)"
hr.save(GLB, j, b)
print(GLB, "gauntlet verts", sum(len(p) for p in allP))
