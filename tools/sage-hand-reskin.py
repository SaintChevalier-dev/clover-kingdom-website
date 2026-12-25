#!/usr/bin/env python3
"""Sage hand re-skin (2026-12-09, round 2).

Why: the Meshy auto-rig left the hands badly skinned.
  * Left hand: the thumb bones own most of the palm and even some wrist skin (Thumb1 has 247 vertices, some 9 cm up the wrist),
    while the four fingers own only a few scattered vertices each (Ring: 14, all under 0.5). Any finger or thumb rotation (from the
    clips or the procedural relaxed curl) therefore tore single vertices out into spikes: the "horn" thumb Saint Chevalier saw.
  * Right hand: no finger bones at all (a stiff, splayed "mitten").
What this does (geometry-based, deterministic, re-runnable on the full and the lite GLB):
  1. Left hand: every vertex that the hand chain influences gets its hand-chain share redistributed by geometry: the nearest finger
     capsule (with a soft blend across the knuckle and each finger joint), the palm to the hand bone. Non-hand influences
     (forearm) keep their weight, so the wrist blend is unchanged.
  2. Right hand: adds a mirrored finger skeleton (20 bones, fitted onto the right hand by a rigid ICP of the mirrored left hand),
     then skins it the same way. Bone frames are the left frames mirrored (S M S), so a left curl (x, y, z) is (x, -y, -z) on the right.
Usage: python3 tools/sage-hand-reskin.py base/assets/sage/sage_rigged.glb [more.glb ...]   (rewrites in place; idempotent guard)
Needs numpy and scipy.
"""
import json, struct, sys
import numpy as np
from scipy.spatial import cKDTree

FINGERS = ["Thumb", "Index", "Middle", "Ring", "Pinky"]
CT = {5126: np.float32, 5123: np.uint16, 5121: np.uint8, 5125: np.uint32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}

def load(path):
    d = open(path, "rb").read()
    jl = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + jl])
    bo = 20 + jl
    bl = struct.unpack("<I", d[bo:bo + 4])[0]
    b = bytearray(d[bo + 8:bo + 8 + bl])
    return j, b

def save(path, j, b):
    while len(b) % 4: b.append(0)
    js = json.dumps(j, separators=(",", ":")).encode()
    while len(js) % 4: js += b" "
    total = 12 + 8 + len(js) + 8 + len(b)
    out = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(b), 0x004E4942) + bytes(b)
    open(path, "wb").write(out)

def view(j, b, ai):
    a = j["accessors"][ai]; bv = j["bufferViews"][a["bufferView"]]
    n = NC[a["type"]]; dt = np.dtype(CT[a["componentType"]])
    off = bv.get("byteOffset", 0) + a.get("byteOffset", 0); cnt = a["count"]
    stride = bv.get("byteStride", 0) or dt.itemsize * n
    return a, off, stride, dt, n, cnt

def read(j, b, ai):
    a, off, stride, dt, n, cnt = view(j, b, ai)
    raw = np.frombuffer(bytes(b[off:off + stride * (cnt - 1) + dt.itemsize * n].ljust(stride * cnt, b"\0")), dtype=np.uint8).reshape(cnt, stride)[:, :dt.itemsize * n]
    return raw.copy().view(dt).reshape(cnt, n)

def write(j, b, ai, arr):
    a, off, stride, dt, n, cnt = view(j, b, ai)
    arr = np.ascontiguousarray(arr.astype(dt)).reshape(cnt, n)
    rb = arr.view(np.uint8).reshape(cnt, dt.itemsize * n)
    for i in range(cnt):
        b[off + i * stride: off + i * stride + dt.itemsize * n] = rb[i].tobytes()

def append_accessor(j, b, arr, ctype, typ):
    while len(b) % 4: b.append(0)
    off = len(b); data = np.ascontiguousarray(arr.astype(CT[ctype])).tobytes(); b.extend(data)
    j["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
    j["accessors"].append({"bufferView": len(j["bufferViews"]) - 1, "componentType": ctype, "count": int(arr.shape[0]), "type": typ})
    j["buffers"][0]["byteLength"] = len(b) + (-len(b)) % 4
    return len(j["accessors"]) - 1

def seg_dist(p, a, c):
    ab = c - a; L2 = max(float(ab @ ab), 1e-12)
    t = np.clip(((p - a) @ ab) / L2, 0, 1)
    q = a + np.outer(t, ab)
    return np.linalg.norm(p - q, axis=1), t

def chain_weights(P, chains, hand_pos):
    """per vertex: dict bone-name -> weight inside the hand group (sums to 1)."""
    nV = len(P); names = ["HAND"]; cols = [np.zeros(nV)]
    fdist = []; per = []
    for f, J in chains.items():
        J = [np.asarray(x, float) for x in J]
        tip = J[3] + (J[3] - J[2]) / np.linalg.norm(J[3] - J[2]) * (0.018 if f != "Thumb" else 0.014)
        pts = [J[0], J[1], J[2], tip]
        # distance to the finger polyline, and which segment
        ds = []; ts = []
        for k in range(3):
            d, t = seg_dist(P, pts[k], pts[k + 1]); ds.append(d); ts.append(t)
        ds = np.stack(ds, 1); ts = np.stack(ts, 1)
        dmin = ds.min(1); kmin = ds.argmin(1)
        # signed position along the finger from the knuckle (metres): before the knuckle -> palm
        ax0 = (pts[1] - pts[0]); ax0 /= np.linalg.norm(ax0)
        s0 = (P - pts[0]) @ ax0
        seglen = [np.linalg.norm(pts[k + 1] - pts[k]) for k in range(3)]
        s = np.where(kmin == 0, ts[np.arange(nV), 0] * seglen[0], 0.0)
        s = np.where(kmin == 1, seglen[0] + ts[np.arange(nV), 1] * seglen[1], s)
        s = np.where(kmin == 2, seglen[0] + seglen[1] + ts[np.arange(nV), 2] * seglen[2], s)
        s = np.where((kmin == 0) & (ts[:, 0] <= 0), s0, s)
        fdist.append(dmin); per.append((f, s, seglen))
    fdist = np.stack(fdist, 1)                                  # nV x 5
    R = np.array([0.016 if f == "Thumb" else 0.0125 for f in chains])
    # soft finger membership: gaussian on distance, zero beyond the capsule radius (+ margin)
    sig = R * 0.7
    m = np.exp(-(fdist / sig) ** 2) * (fdist < R * 1.6)
    msum = m.sum(1)
    memb = np.where(msum[:, None] > 1e-6, m / np.maximum(msum[:, None], 1e-9), 0)
    strength = np.clip(1.5 - fdist.min(1) / R.min() * 0.6, 0, 1)   # how much the nearest finger owns this vertex at all
    out = {"HAND": np.ones(nV)}
    for fi, (f, s, seglen) in enumerate(per):
        w_f = memb[:, fi] * strength
        bw = 0.0075 if f != "Thumb" else 0.010  # blend half-width at each joint (m)
        # knuckle blend: hand -> bone 1 (the thumb base stays half on the palm: the thenar pad)
        k1 = np.clip((s + bw) / (2 * bw), 0, 1)
        if f == "Thumb": k1 = k1 * np.clip(0.35 + 0.65 * s / max(seglen[0], 1e-6), 0.35, 1.0)
        j1 = seglen[0]; j2 = seglen[0] + seglen[1]
        a12 = np.clip((s - (j1 - bw)) / (2 * bw), 0, 1)
        a23 = np.clip((s - (j2 - bw)) / (2 * bw), 0, 1)
        b1 = k1 * (1 - a12); b2 = k1 * a12 * (1 - a23); b3 = k1 * a12 * a23
        out["HAND"] = out["HAND"] - w_f * k1
        for k, bwk in ((1, b1), (2, b2), (3, b3)):
            out["%s%d" % (f, k)] = w_f * bwk
    out["HAND"] = np.clip(out["HAND"], 0, 1)
    return out

def rigid_fit(src, dst, iters=40):
    """ICP: rotation R and translation t so R@src+t ~ dst."""
    tree = cKDTree(dst); Rm = np.eye(3); t = dst.mean(0) - src.mean(0); cur = src + t
    for _ in range(iters):
        d, idx = tree.query(cur); keep = d < np.percentile(d, 90)
        A = cur[keep]; B = dst[idx[keep]]
        ca, cb = A.mean(0), B.mean(0); H = (A - ca).T @ (B - cb)
        U, S, Vt = np.linalg.svd(H); Rk = Vt.T @ U.T
        if np.linalg.det(Rk) < 0: Vt[-1] *= -1; Rk = Vt.T @ U.T
        tk = cb - Rk @ ca; cur = (Rk @ cur.T).T + tk; Rm = Rk @ Rm; t = Rk @ t + tk
    d, _ = tree.query(cur)
    return Rm, t, float(np.median(d))

def mat_to_trs(M):
    t = M[:3, 3].copy(); A = M[:3, :3]; s = np.linalg.norm(A, axis=0); Rm = A / s
    # rotation matrix -> quaternion (x,y,z,w)
    tr = np.trace(Rm)
    if tr > 0:
        S = np.sqrt(tr + 1.0) * 2; w = 0.25 * S; x = (Rm[2, 1] - Rm[1, 2]) / S; y = (Rm[0, 2] - Rm[2, 0]) / S; z = (Rm[1, 0] - Rm[0, 1]) / S
    elif Rm[0, 0] > Rm[1, 1] and Rm[0, 0] > Rm[2, 2]:
        S = np.sqrt(1.0 + Rm[0, 0] - Rm[1, 1] - Rm[2, 2]) * 2; w = (Rm[2, 1] - Rm[1, 2]) / S; x = 0.25 * S; y = (Rm[0, 1] + Rm[1, 0]) / S; z = (Rm[0, 2] + Rm[2, 0]) / S
    elif Rm[1, 1] > Rm[2, 2]:
        S = np.sqrt(1.0 + Rm[1, 1] - Rm[0, 0] - Rm[2, 2]) * 2; w = (Rm[0, 2] - Rm[2, 0]) / S; x = (Rm[0, 1] + Rm[1, 0]) / S; y = 0.25 * S; z = (Rm[1, 2] + Rm[2, 1]) / S
    else:
        S = np.sqrt(1.0 + Rm[2, 2] - Rm[0, 0] - Rm[1, 1]) * 2; w = (Rm[1, 0] - Rm[0, 1]) / S; x = (Rm[0, 2] + Rm[2, 0]) / S; y = (Rm[1, 2] + Rm[2, 1]) / S; z = 0.25 * S
    q = np.array([x, y, z, w]); q /= np.linalg.norm(q)
    return t, q, s

def process(path):
    j, b = load(path)
    if any(n.get("name") == "mixamorig:RightHandIndex1" for n in j["nodes"]):
        print(path, "already re-skinned; skipping"); return
    sk = j["skins"][0]; joints = list(sk["joints"])
    nm = lambda ni: j["nodes"][ni].get("name", "").replace("mixamorig:", "")
    jn = [nm(ni) for ni in joints]; jidx = {n: i for i, n in enumerate(jn)}
    ibm = read(j, b, sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    Wb = {n: np.linalg.inv(ibm[i]) for i, n in enumerate(jn)}          # world bind matrices
    mesh = next(m for m in j["meshes"] if m["name"] != "SageBook")
    pr = mesh["primitives"][0]; at = pr["attributes"]
    P = read(j, b, at["POSITION"]).astype(np.float64)
    JN = read(j, b, at["JOINTS_0"]).astype(np.int64); WT = read(j, b, at["WEIGHTS_0"]).astype(np.float64)
    # --- right finger skeleton: mirror the left one and fit it onto the right hand ---
    S = np.diag([-1.0, 1, 1, 1])
    hgL = [jidx["LeftHand"]] + [jidx[n] for n in jn if n.startswith("LeftHand") and n != "LeftHand"]
    wL = sum(((JN == g) * WT).sum(1) for g in hgL); wR = ((JN == jidx["RightHand"]) * WT).sum(1)
    Lv = P[wL > 0.3]; Rv = P[wR > 0.3]
    Rm, t, med = rigid_fit(Lv * np.array([-1, 1, 1]), Rv)
    Fit = np.eye(4); Fit[:3, :3] = Rm; Fit[:3, 3] = t
    print(path, "right-hand fit median residual %.4f m" % med)
    new_nodes = {}
    rh_node = joints[jidx["RightHand"]]
    base = len(j["nodes"]); new_ibm = []
    for f in FINGERS:
        parent_node = rh_node; parent_W = Wb["RightHand"]
        for k in range(1, 5):
            Lname = "LeftHand%s%d" % (f, k)
            WR = Fit @ S @ Wb[Lname] @ S
            local = np.linalg.inv(parent_W) @ WR
            tt, qq, ss = mat_to_trs(local)
            node = {"name": "mixamorig:RightHand%s%d" % (f, k), "translation": tt.tolist(), "rotation": qq.tolist()}
            j["nodes"].append(node); ni = len(j["nodes"]) - 1
            j["nodes"][parent_node].setdefault("children", []).append(ni)
            joints.append(ni); jn.append("RightHand%s%d" % (f, k)); jidx["RightHand%s%d" % (f, k)] = len(joints) - 1
            Wb["RightHand%s%d" % (f, k)] = parent_W @ local
            new_ibm.append(np.linalg.inv(parent_W @ local))
            parent_node = ni; parent_W = parent_W @ local
    allibm = np.concatenate([ibm, np.array(new_ibm)], 0).transpose(0, 2, 1).reshape(-1, 16)
    sk["joints"] = joints
    sk["inverseBindMatrices"] = append_accessor(j, b, allibm.astype(np.float32), 5126, "MAT4")
    # --- re-skin both hands ---
    for side in ("Left", "Right"):
        grp = [side + "Hand"] + ["%sHand%s%d" % (side, f, k) for f in FINGERS for k in range(1, 5)]
        gi = np.array([jidx[n] for n in grp])
        wg = sum(((JN == g) * WT).sum(1) for g in gi)
        sel = np.where(wg > 1e-4)[0]
        chains = {f: [Wb["%sHand%s%d" % (side, f, k)][:3, 3] for k in range(1, 5)] for f in FINGERS}
        cw = chain_weights(P[sel], chains, Wb[side + "Hand"][:3, 3])
        for r, vi in enumerate(sel):
            other = {}
            for c in range(4):
                bj = int(JN[vi, c]); w = WT[vi, c]
                if w <= 0 or bj in gi: continue
                other[bj] = other.get(bj, 0) + w
            share = wg[vi]
            infl = dict(other)
            infl[jidx[side + "Hand"]] = infl.get(jidx[side + "Hand"], 0) + share * cw["HAND"][r]
            for f in FINGERS:
                for k in (1, 2, 3):
                    w = cw["%s%d" % (f, k)][r] * share
                    if w > 1e-4: infl[jidx["%sHand%s%d" % (side, f, k)]] = infl.get(jidx["%sHand%s%d" % (side, f, k)], 0) + w
            top = sorted(infl.items(), key=lambda kv: -kv[1])[:4]
            tot = sum(w for _, w in top) or 1
            JN[vi] = 0; WT[vi] = 0
            for c, (bj, w) in enumerate(top): JN[vi, c] = bj; WT[vi, c] = w / tot
        dom = {}
        for f in FINGERS:
            s = sum(((JN[sel] == jidx["%sHand%s%d" % (side, f, k)]) * WT[sel]).sum(1) for k in (1, 2, 3))
            dom[f] = int((s > 0.5).sum())
        print(path, side, "hand vertices", len(sel), "finger-owned (>0.5):", dom)
    write(j, b, at["JOINTS_0"], JN.astype(np.uint8))
    write(j, b, at["WEIGHTS_0"], WT.astype(np.float32))
    j.setdefault("asset", {}).setdefault("extras", {})["handReskin"] = "2026-12-09 tools/sage-hand-reskin.py"
    save(path, j, b)

if __name__ == "__main__":
    for p in sys.argv[1:]: process(p)
