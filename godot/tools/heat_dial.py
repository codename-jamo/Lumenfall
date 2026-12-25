"""Paints the refined lantern's heat dial: heat_dial.png (the face) and heat_dial_glow.png (what lights up as it heats).
Run from the repo root: python godot/tools/heat_dial.py   (needs Pillow)
The scale matches viewmodel.gd's needle: +1.2 rad (cold, left) to -1.2 rad (locked, right); red from 0.7, where the
lantern's glass starts to redden. It is about 40 px wide on screen, so everything is drawn bold."""
from math import sin, cos, degrees
from PIL import Image, ImageDraw, ImageFilter

N, SS = 256, 4
W = N * SS
C = W / 2
OUT = 'godot/assets/lantern-refined/'
RED_FROM = 0.7
FACE, CREAM, AMBER, RED = (26, 21, 19), (232, 214, 176), (222, 138, 44), (214, 38, 22)


def ang(h):                      # PIL degrees (0 = right, clockwise) of heat h
    return degrees(1.2 * (2 * h - 1)) - 90


def arc(d, a, b, r0, r1, col):
    d.arc([C - r1 * C, C - r1 * C, C + r1 * C, C + r1 * C], ang(a), ang(b), fill=col, width=int((r1 - r0) * C))


def tick(d, h, r0, r1, w, col):
    t = 1.2 * (2 * h - 1)
    d.line([C + sin(t) * r0 * C, C - cos(t) * r0 * C, C + sin(t) * r1 * C, C - cos(t) * r1 * C], fill=col, width=int(w * C))


def bez(p, n=40):
    return [tuple((1 - t) ** 3 * p[0][k] + 3 * (1 - t) ** 2 * t * p[1][k] + 3 * (1 - t) * t * t * p[2][k] + t ** 3 * p[3][k]
                  for k in (0, 1)) for t in (i / n for i in range(n + 1))]


def flame(d, cy, s, col):        # a teardrop flame with a leaning tip, s = half height
    pts = (bez([(0.12, -1), (0.2, -0.5), (0.72, -0.2), (0.68, 0.35)]) + bez([(0.68, 0.35), (0.64, 0.8), (0.3, 1), (0, 1)])
           + bez([(0, 1), (-0.35, 1), (-0.68, 0.78), (-0.68, 0.32)]) + bez([(-0.68, 0.32), (-0.68, -0.1), (0.1, -0.35), (0.12, -1)]))
    d.polygon([(C + x * s * C, C + (cy + y * s) * C) for x, y in pts], fill=col)


face = Image.new('RGB', (W, W), FACE)
glow = Image.new('RGB', (W, W), (0, 0, 0))
d, g = ImageDraw.Draw(face), ImageDraw.Draw(glow)
arc(d, 0, RED_FROM, 0.80, 0.88, CREAM)
arc(d, RED_FROM, 1, 0.58, 0.90, RED)
arc(g, RED_FROM, 1, 0.58, 0.90, (255, 40, 16))
for h in (0, 0.35, RED_FROM): tick(d, h, 0.60, 0.88, 0.06, CREAM)
flame(d, 0.50, 0.36, AMBER)
flame(d, 0.62, 0.17, FACE)
flame(g, 0.50, 0.36, (255, 120, 30))
flame(g, 0.62, 0.17, (90, 30, 6))
d.ellipse([C - 0.1 * C, C - 0.1 * C, C + 0.1 * C, C + 0.1 * C], fill=(150, 112, 62))
halo = glow.filter(ImageFilter.GaussianBlur(0.09 * C)).point(lambda v: int(v * 0.45))
glow = Image.composite(glow, halo, glow.convert('L').point(lambda v: 255 if v > 8 else 0))
face.resize((N, N), Image.LANCZOS).save(OUT + 'heat_dial.png')
glow.resize((N, N), Image.LANCZOS).save(OUT + 'heat_dial_glow.png')
