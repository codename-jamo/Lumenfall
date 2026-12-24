"""Generate the street cobblestone texture set (tileable): LF_Cobble_{base,normal,orm}.webp in assets/drowned-coast.

Rounded setts in loose rows (a jittered Voronoi), each stone its own grey and tilt, worn tops, dark grime in the joints.
The ground material tiles it every 1/0.33 = 3 m, so ~20 stones across = 15 cm stones.

    python tools/gen_cobble.py [--size 2048] [--seed 7]
"""
import argparse
import os

import numpy as np
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("--size", type=int, default=2048)
ap.add_argument("--seed", type=int, default=7)
ap.add_argument("--cols", type=int, default=20)
ap.add_argument("--rows", type=int, default=26)
ap.add_argument("--out", default=os.path.join(os.path.dirname(__file__), "..", "assets", "drowned-coast"))
a = ap.parse_args()
N, C, R = a.size, a.cols, a.rows
rng = np.random.default_rng(a.seed)

# cell sites: rows offset like laid setts, jittered so they read as hand-set stones
jx = rng.uniform(-0.28, 0.28, (R, C))
jy = rng.uniform(-0.18, 0.18, (R, C))
row_off = np.where(np.arange(R) % 2 == 1, 0.5, 0.0)[:, None] + rng.uniform(-0.15, 0.15, (R, 1))
sx = (np.arange(C)[None, :] + 0.5 + row_off + jx) / C           # 0..1 (wrapping)
sy = (np.arange(R)[:, None] + 0.5 + jy) / R
sites = np.stack([sx.ravel() % 1.0, sy.ravel() % 1.0], 1)
S = len(sites)
tone = rng.normal(0.0, 1.0, S)                                     # per stone colour variation
warm = rng.uniform(-1, 1, S)
tilt = rng.normal(0, 1, (S, 2)) * 0.25
wear = rng.uniform(0.6, 1.0, S)

def noise(scale, octaves=4, seed=0):
    """Tileable value noise (sum of octaves)."""
    r = np.random.default_rng(a.seed * 100 + seed)
    out = np.zeros((N, N), np.float32); amp = 1.0; tot = 0.0
    for o in range(octaves):
        g = int(scale * 2 ** o)
        grid = r.uniform(-1, 1, (g, g)).astype(np.float32)
        img = Image.fromarray(np.tile(grid, (3, 3)))
        big = np.asarray(img.resize((N * 3, N * 3), Image.BICUBIC))[N:2 * N, N:2 * N]
        out += big * amp; tot += amp; amp *= 0.5
    return out / tot


ys, xs = np.mgrid[0:N, 0:N].astype(np.float32) / N
# warp the lookup so joints curve and corners round off instead of straight Voronoi edges
wx = xs + noise(10, 3, 11) * 0.42 / C
wy = ys + noise(10, 3, 12) * 0.42 / R

# nearest and second-nearest site per pixel, with wraparound (stretch y so stones are a little longer than tall)
ASPECT = R / C * 0.78                                             # world y scale relative to x for distances
f1 = np.full((N, N), 9.0, np.float32); f2 = np.full((N, N), 9.0, np.float32)
idx = np.zeros((N, N), np.int32)
for k in range(S):
    dx = wx - sites[k, 0]; dx -= np.round(dx)
    dy = wy - sites[k, 1]; dy -= np.round(dy)
    d = np.sqrt(dx * dx + (dy * ASPECT) ** 2)
    m1 = d < f1
    f2 = np.where(m1, f1, np.minimum(f2, d))
    idx = np.where(m1, k, idx)
    f1 = np.where(m1, d, f1)
edge = (f2 - f1) * C                                               # ~0 at the joint, ~0.5+ mid stone


n_lo = noise(6, 3, 1); n_hi = noise(48, 4, 2); n_grit = noise(160, 2, 3)

# height: a rounded dome per stone (flattened, worn top), tilted, bumpy; joints sunk
JOINT = 0.085
t = np.clip((edge - JOINT) / 0.38, 0, 1) ** 0.8
dome = t * t * (3 - 2 * t)
dome = np.minimum(dome, wear[idx] * 0.85 + 0.15)                   # worn flat tops
lx = wx - sites[idx, 0]; lx -= np.round(lx)
ly = wy - sites[idx, 1]; ly -= np.round(ly)
height = dome * (0.75 + 0.25 * (tilt[idx, 0] * lx * C + tilt[idx, 1] * ly * R)) + 0.06 * n_hi * dome + 0.015 * n_grit
joint = 1.0 - np.clip(edge / JOINT, 0, 1)                            # 1 in the joint
height = height * (1 - joint) - 0.05 * joint

# albedo: cool greys with a few warm and blue stones, darker sides, grime and moss in the joints
base_v = 0.29 + 0.04 * tone[idx] + 0.04 * n_lo
r_ = base_v * (1.02 + 0.06 * warm[idx]); g_ = base_v * (1.0 + 0.015 * warm[idx]); b_ = base_v * (0.98 - 0.04 * warm[idx])
shade = 0.55 + 0.45 * dome                                         # stone edges darker (dirt, curvature)
speck = 1.0 + 0.10 * n_grit + 0.06 * n_hi
col = np.stack([r_, g_, b_], -1) * (shade * speck)[..., None]
grime = np.array([0.075, 0.07, 0.06], np.float32) * (1 + 0.4 * n_lo)[..., None]
moss = np.array([0.08, 0.10, 0.06], np.float32)
gmix = np.clip(joint * 1.3 + (1 - dome) * 0.35, 0, 1)[..., None]
grime = grime * (1 - np.clip(n_hi, 0, 1)[..., None] * 0.6) + moss * np.clip(n_hi, 0, 1)[..., None] * 0.6
col = col * (1 - gmix) + grime * gmix
col = np.clip(col, 0, 1)

# normal (OpenGL, +Y up as Godot expects) from the height field, wrap-aware
STRENGTH = 7.0
hx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5 * N / 256
hy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5 * N / 256
nx = -hx * STRENGTH; ny = hy * STRENGTH; nz = np.ones_like(nx)
ln = np.sqrt(nx * nx + ny * ny + nz * nz)
nrm = np.stack([nx / ln, ny / ln, nz / ln], -1) * 0.5 + 0.5

# ORM: occlusion (joints and stone feet), roughness (polished tops a little glossier, grime matte), metal 0
ao = np.clip(0.35 + 0.65 * np.clip(height + 0.05, 0, 1) ** 0.5, 0, 1)
rough = np.clip(0.62 + 0.18 * (1 - wear[idx]) * dome + 0.3 * gmix[..., 0] + 0.06 * n_hi, 0, 1)
orm = np.stack([ao, rough, np.zeros_like(ao)], -1)


def save(arr, name):
    Image.fromarray((arr * 255 + 0.5).astype(np.uint8)).save(os.path.join(a.out, name), "WEBP", quality=90, method=6)


save(col, "LF_Cobble_base.webp")
save(nrm, "LF_Cobble_normal.webp")
save(orm, "LF_Cobble_orm.webp")
print("wrote LF_Cobble_{base,normal,orm}.webp", N, "px,", S, "stones")
