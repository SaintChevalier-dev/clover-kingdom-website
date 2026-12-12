
import numpy as np, sys
from PIL import Image, ImageFilter
out = sys.argv[1]; rng = np.random.default_rng(7); S = 512
from scipy.ndimage import gaussian_filter
def blur(a, r): b = gaussian_filter(a.astype(np.float64), r, mode='wrap'); return (b - b.min()) / (b.max() - b.min() + 1e-9)
def nrm(h, k):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * k; gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * k
    n = np.stack([-gx, -gy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8))
# armor: soft hammered undulation + very fine grain + a few hairline scuffs
h = blur(rng.random((S, S)), 6) * 1.0 + blur(rng.random((S, S)), 1) * 0.25
sc = np.zeros((S, S))
for _ in range(40):
    x, y = rng.integers(0, S, 2); a = rng.uniform(0, np.pi); L = rng.integers(15, 70)
    for t in range(L):
        xx, yy = int(x + np.cos(a) * t) % S, int(y + np.sin(a) * t) % S; sc[yy, xx] = 1
sc = blur(sc, 0.6)
nrm(h - sc * 0.6, 6).save(out + "armor_n.jpg", quality=90)
rough = 0.30 + 0.06 * (blur(rng.random((S, S)), 10) - 0.5) * 6 + sc * 0.15
mr = np.stack([np.full((S, S), 255), np.clip(rough * 255, 0, 255), np.full((S, S), 0.18 * 255)], -1).astype(np.uint8)
Image.fromarray(mr).save(out + "armor_mr.jpg", quality=90)
# glove: pebbled leather grain
g = blur(rng.random((S, S)), 1.6) + 0.5 * blur(rng.random((S, S)), 4)
nrm(g, 9).save(out + "glove_n.jpg", quality=90)
print("tex ok")
