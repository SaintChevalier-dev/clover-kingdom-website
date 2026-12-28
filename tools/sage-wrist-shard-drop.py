#!/usr/bin/env python3
"""Sage left-wrist shard drop (2026-12-10).

The pale shard on the back of the LEFT wrist is old paddle skin in the BODY mesh "Sage", not the SageHands wrist stub:
hiding SageHands leaves the shard, hiding the body removes it. These body triangles sit past the cuff on the back/side of
the left wrist and survived the runtime paddle drop in base/sage-hands.js. This removes them from the body index, rewriting
the index in place (same component type, shorter count) so the GLB does not grow. Fingers and SageHands are untouched.

  full: sage_rigged.glb       body triangles 76807, 76894, 77097, 77127, 76822, 76977
  lite: sage_rigged_lite.glb  body triangles 22984, 23009
Usage: python3 tools/sage-wrist-shard-drop.py <glb> <comma-separated triangle ids in that file's body index>
"""
import sys, os, importlib.util
import numpy as np
here = os.path.dirname(os.path.abspath(__file__))
spec = importlib.util.spec_from_file_location("hr", os.path.join(here, "sage-hand-reskin.py")); R = importlib.util.module_from_spec(spec); spec.loader.exec_module(R)
path = sys.argv[1]; drop = set(int(x) for x in sys.argv[2].split(","))
j, b = R.load(path)
ex = j.setdefault("asset", {}).setdefault("extras", {})
if ex.get("wristShardDrop"): print(path, "already done"); sys.exit(0)
prim = [m for m in j["meshes"] if m.get("name") == "Sage"][0]["primitives"][0]
ai = prim["indices"]; a = j["accessors"][ai]
I = R.read(j, b, ai).astype(int).reshape(-1, 3)
keep = np.array([t for t in range(len(I)) if t not in drop])
bv = j["bufferViews"][a["bufferView"]]
off = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
data = I[keep].reshape(-1).astype(R.CT[a["componentType"]]).tobytes()
b[off:off + len(data)] = data
a["count"] = int(len(keep) * 3)
ex["wristShardDrop"] = "2026-12-10 tools/sage-wrist-shard-drop.py dropped %d body triangles" % (len(I) - len(keep))
R.save(path, j, b)
print(path, "dropped", len(I) - len(keep), "of", len(I))
