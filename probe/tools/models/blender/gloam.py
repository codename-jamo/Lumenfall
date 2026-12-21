# The Gloam, "the coal-sack brute" (docs/MODELS_BRAINSTORM.md): a hunched 2 m knuckle-walker, a faceted sack of coal
# with a cracked furnace grille in its chest, embers showing through cracks in its hide, two stubby flues on its hump,
# gorilla forearms ending in three hooked talons.
#
#   python probe/tools/models/blender/run.py gloam
# writes probe/web/src/view/models/gloamMesh.js (decoded by RigBuilder.baked) and probe/art/gloam.blend (the source).
# Bone names and pivots must match gloam() in enemyModels.js: the rig and every animation stay in code.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import V, blob, lumpy, decimate_to, tube, prim, strip, wrap, hit, tag, export_js, run, log, reset

BODY = (0.07, 0.11, 0.12)
BODY2 = (0.05, 0.08, 0.09)
COAL = (0.10, 0.14, 0.16)      # the shards on its back: a touch lighter so the rim catches their facets
IRON = (0.04, 0.05, 0.055)
TUSK = (0.30, 0.28, 0.24)
BONES = ['root', 'pelvis', 'torso', 'head', 'armL', 'foreL', 'armR', 'foreR', 'legL', 'legR']


def build(web):
    reset()

    # ------------------------------------------------------------------ the sack (torso)
    body = blob('torso_sack', [
        ((0, 1.24, 0.06), 0.9, (1.0, 0.95, 0.84), 2.0),     # belly
        ((0, 1.72, 0.02), 0.76, (1.3, 0.62, 0.92), 2.0),    # shoulder yoke
        ((0, 1.88, -0.26), 0.56, (1.0, 0.8, 1.0), 2.0),     # the hunch
        ((-0.58, 1.68, 0.22), 0.36, (1, 1, 1), 2.0),        # shoulders, blending into the arms
        ((0.58, 1.68, 0.22), 0.36, (1, 1, 1), 2.0),
        ((0, 0.98, 0.14), 0.54, (1.1, 0.8, 1.0), 2.0),      # the sag of the sack over the hips
    ], res=0.07)
    lumpy(body, 0.09, 0.32)
    decimate_to(body, 270)
    tag(body, 'torso', BODY, flat=True, jit=0.22)

    pel = blob('pelvis_hips', [((0, 0.9, -0.12), 0.56, (1.5, 0.75, 1.1), 2.0)], res=0.08)
    lumpy(pel, 0.05, 0.3)
    decimate_to(pel, 60)
    tag(pel, 'pelvis', BODY2, flat=True, jit=0.18)
    bpy.context.view_layer.update()

    # ------------------------------------------------------------------ the furnace grille (it swallows light)
    gy = 1.24
    h = hit(body, (0, gy, 2.5), (0, 0, -1))
    gz = h[0].z if h else 0.6
    log('grille surface z', round(gz, 3))
    tag(prim('torso_grille_glow', 'cyl', at=(0, gy, gz - 0.03), rot=(math.pi / 2, 0, 0), seg=10, r1=0.3, r2=0.3, h=0.04), 'torso', (1, 1, 1), glow=1, flat=True)
    tag(prim('torso_grille_frame', 'torus', at=(0, gy, gz + 0.005), rot=(math.pi / 2, 0, 0), R=0.33, r=0.055, ms=10, ns=4), 'torso', IRON, flat=True)
    for i in range(5):
        hh = 0.6 - abs(i - 2) * 0.13
        tag(prim(f'torso_grille_bar{i}', 'box', at=((i - 2) * 0.12, gy, gz + 0.02), s=(0.05, hh, 0.06)), 'torso', IRON, flat=True)
    tag(prim('torso_grille_cross', 'box', at=(0, gy + 0.08, gz + 0.04), s=(0.6, 0.045, 0.05)), 'torso', IRON, flat=True)

    # ------------------------------------------------------------------ ember cracks in the hide (glow), radiating from the grille
    cracks = [
        [(0.3, 1.42, 1), (0.42, 1.55, 1), (0.47, 1.72, 1), (0.58, 1.8, 1)],
        [(-0.3, 1.4, 1), (-0.45, 1.5, 1), (-0.52, 1.62, 1)],
        [(0.28, 1.04, 1), (0.4, 0.92, 1), (0.45, 0.8, 1)],
        [(-0.25, 1.02, 1), (-0.32, 0.88, 1), (-0.45, 0.82, 1), (-0.5, 0.7, 1)],
        [(0.0, 1.58, 1), (0.08, 1.72, 1), (0.02, 1.86, 1)],
    ]
    back = [   # on the hunch: from behind it smoulders too
        [(0.05, 2.12, -0.4), (0.15, 1.95, -0.6), (0.1, 1.75, -0.72), (0.2, 1.55, -0.75)],
        [(-0.2, 2.0, -0.5), (-0.32, 1.82, -0.62), (-0.3, 1.62, -0.7)],
    ]
    for i, pts in enumerate(cracks + back):
        # place each point on the body: front cracks are cast from the front, back ones from behind
        out = []
        for (x, y, z) in pts:
            d = -1 if z > 0 else 1
            r = hit(body, (x, y, 2.5 * (1 if z > 0 else -1)), (0, 0, d))
            out.append(tuple(r[0]) if r else (x, y, z))
        c = strip(f'torso_crack{i}', out, 0.08, 0.015)
        wrap(c, body, 0.014)
        tag(c, 'torso', (1, 1, 1), glow=1, flat=True)

    # ------------------------------------------------------------------ coal shards along the spine and hunch
    shards = [(0.0, 2.15, -0.3, 0.42), (0.22, 2.08, -0.22, 0.34), (-0.24, 2.06, -0.24, 0.36), (0.1, 1.98, -0.55, 0.3),
              (-0.12, 1.92, -0.6, 0.32), (0.42, 1.98, -0.05, 0.26), (-0.44, 1.97, -0.06, 0.28), (0.02, 1.7, -0.78, 0.24)]
    for i, (x, y, z, L) in enumerate(shards):
        # cast toward the creature's centre line to sit the shard on the surface, then grow it along the normal, raked back
        c = Vector((0, 1.6, -0.1))
        o = Vector((x, y, z)) + (Vector((x, y, z)) - c).normalized() * 1.5
        r = hit(body, tuple(o), tuple((c - o).normalized()))
        if not r:
            continue
        p, n = r
        d = (n + Vector((0, 0.35, -0.55))).normalized()
        base = p - d * 0.06
        side = d.cross(Vector((1, 0, 0))).normalized()
        tag(tube(f'torso_shard{i}', [tuple(base), tuple(base + d * L * 0.55 + side * 0.02), tuple(base + d * L)],
                 [0.09 * L / 0.35, 0.06 * L / 0.35, 0.0], sides=4, twist=0.3), 'torso', COAL, flat=True, jit=0.25)

    # ------------------------------------------------------------------ two stubby flues on the hump (amber inside)
    for s in (-1, 1):
        x, y, z = 0.3 * s, 1.96, -0.4
        r = hit(body, (x * 2, y + 1.0, z - 1.0), (-x, -1.0, 1.0))
        p = r[0] if r else Vector((x, y, z))
        d = Vector((0.25 * s, 1.0, -0.45)).normalized()
        a = p - d * 0.1
        b = a + d * 0.3
        tag(tube(f'torso_flue{"LR"[s > 0]}', [tuple(a), tuple(b), tuple(b + d * 0.04)], [0.08, 0.075, 0.1], sides=6, cap=False), 'torso', IRON, flat=True)
        tag(tube(f'torso_flue{"LR"[s > 0]}_ember', [tuple(b - d * 0.02), tuple(b + d * 0.035)], [0.07, 0.07], sides=6), 'torso', (1, 1, 1), glow=1, flat=True)

    # ------------------------------------------------------------------ the head: low, jutting, a heavy brow and an underbite
    head = blob('head_skull', [
        ((0, 1.62, 0.72), 0.27, (1.0, 0.85, 1.1), 2.0),     # cranium
        ((0, 1.74, 0.86), 0.2, (1.45, 0.4, 0.55), 2.0),     # brow ridge
        ((0, 1.46, 0.84), 0.23, (1.15, 0.55, 0.95), 2.0),   # underslung jaw
        ((0, 1.66, 0.55), 0.24, (1.1, 0.9, 1.0), 2.0),      # neck into the yoke
    ], res=0.045)
    lumpy(head, 0.03, 0.18)
    decimate_to(head, 120)
    tag(head, 'head', BODY, flat=True, jit=0.18)
    bpy.context.view_layer.update()
    eye = hit(head, (0.1, 1.655, 2.0), (0, 0, -1))
    ez = eye[0].z if eye else 0.97
    log('eye surface z', round(ez, 3))
    for s in (-1, 1):   # dark sockets under the brow, the JS eyes sit in them
        tag(prim(f'head_socket{"LR"[s > 0]}', 'ball', at=(0.1 * s, 1.655, ez - 0.02), u=6, v=3, r=0.075, s=(1.2, 0.75, 0.6)), 'head', (0.0, 0.0, 0.0), flat=True)
    jaw = hit(head, (0, 1.42, 2.0), (0, 0, -1))
    jz = jaw[0].z if jaw else 0.98
    for s in (-1, 1):   # two broken tusks jutting up out of the underbite
        a = (0.13 * s, 1.44, jz - 0.04)
        tag(tube(f'head_tusk{"LR"[s > 0]}', [a, (0.15 * s, 1.53, jz + 0.02), (0.13 * s, 1.6, jz + 0.03)], [0.04, 0.028, 0.0], sides=5), 'head', TUSK, flat=True, jit=0.1)
    for k in range(3):  # a row of short lower teeth
        x = (k - 1) * 0.06
        tag(tube(f'head_tooth{k}', [(x, 1.47, jz - 0.03), (x, 1.53, jz - 0.01)], [0.018, 0.0], sides=3), 'head', TUSK, flat=True)

    # ------------------------------------------------------------------ arms: thick upper arm, gorilla forearm, three hooked talons
    for s, a, f in ((-1, 'armL', 'foreL'), (1, 'armR', 'foreR')):
        sh, el = (0.62 * s, 1.68, 0.25), (0.76 * s, 1.02, 0.42)
        tag(tube(f'{a}_upper', [sh, (0.7 * s, 1.5, 0.27), (0.74 * s, 1.3, 0.33), (0.76 * s, 1.12, 0.39), el],
                 [0.17, 0.18, 0.16, 0.14, 0.12], sides=6), a, BODY, flat=False, jit=0.12)
        tag(tube(f'{f}_fore', [el, (0.78 * s, 0.82, 0.45), (0.8 * s, 0.6, 0.49), (0.81 * s, 0.4, 0.53), (0.8 * s, 0.24, 0.57)],
                 [0.12, 0.15, 0.18, 0.19, 0.16], sides=6), f, BODY, flat=False, jit=0.12)
        # the knuckle pad it walks on
        tag(prim(f'{f}_fist', 'box', at=(0.8 * s, 0.15, 0.62), rot=(0.15, 0, 0), s=(0.32, 0.18, 0.28)), f, BODY2, flat=True, jit=0.15)
        # coal ridge on the back of the forearm: shows against the sky when the arms go up for the slam
        for k, (y, L) in enumerate(((0.75, 0.2), (0.55, 0.24))):
            b0 = Vector((0.86 * s, y, 0.38))
            d = Vector((0.5 * s, 0.25, -0.8)).normalized()
            tag(tube(f'{f}_ridge{k}', [tuple(b0), tuple(b0 + d * L)], [0.06, 0.0], sides=4), f, COAL, flat=True, jit=0.25)
        # talons: hooked forward and down, a hand-width apart
        for i in range(3):
            x = (0.8 + (i - 1) * 0.1) * s
            spread = (i - 1) * 0.05 * s
            tag(tube(f'{f}_talon{i}', [(x, 0.17, 0.72), (x + spread, 0.17, 0.84), (x + spread * 1.5, 0.12, 0.95), (x + spread * 1.8, 0.03, 1.0)],
                     [0.05, 0.04, 0.025, 0.0], sides=4, squash=0.75), f, BODY2, flat=True)

    # ------------------------------------------------------------------ legs: short, thick, digitigrade, three toe claws
    for s, b in ((-1, 'legL'), (1, 'legR')):
        tag(tube(f'{b}_leg', [(0.32 * s, 0.98, -0.15), (0.36 * s, 0.72, -0.06), (0.38 * s, 0.5, -0.02), (0.38 * s, 0.3, -0.12), (0.37 * s, 0.14, -0.08)],
                 [0.21, 0.2, 0.15, 0.12, 0.11], sides=6), b, BODY, flat=False, jit=0.12)
        tag(prim(f'{b}_foot', 'box', at=(0.37 * s, 0.06, 0.02), rot=(0.05, 0, 0), s=(0.26, 0.12, 0.34)), b, BODY2, flat=True, jit=0.15)
        for i in range(3):
            x = (0.37 + (i - 1) * 0.08) * s
            tag(tube(f'{b}_claw{i}', [(x, 0.06, 0.17), (x, 0.05, 0.26), (x, 0.0, 0.31)], [0.035, 0.022, 0.0], sides=4, squash=0.8), b, BODY2, flat=True)

    bpy.context.view_layer.update()
    anchors = {'eye': (0.1, 1.655, ez - 0.008), 'mask': (0, 1.64, ez - 0.02)}
    out = os.path.join(web, 'web', 'src', 'view', 'models', 'gloamMesh.js')
    header = ('// GENERATED by probe/tools/models/blender/gloam.py (Blender %s). Do not edit by hand:\n'
              '// change the script and run `python probe/tools/models/blender/run.py gloam`. Source: probe/art/gloam.blend.\n'
              '// Decoded by RigBuilder.baked() (rig.js): pos int16 mm, nrm int8, col u8 rgb, glow u8 (aGlow*10), bone u8.\n') % bpy.app.version_string
    n, per = export_js(out, BONES, anchors, header)
    by = {}
    for name, bone, t in per:
        by[bone] = by.get(bone, 0) + t
    log('tris', n, by)
    art = os.path.join(web, 'art')
    os.makedirs(art, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(art, 'gloam.blend'), compress=True)
    log('wrote', out)


run(build, sys.argv[sys.argv.index('--') + 1:])
