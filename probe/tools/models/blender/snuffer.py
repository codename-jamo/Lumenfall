# The Snuffer, "the verger" (docs/MODELS_BRAINSTORM.md): a tall stooped churchman of smoke in a pleated robe and
# shoulder cape, a liripipe hood with a dark void for a face, a stole and a knotted cincture, long pale fingers on a
# verger's staff; a candle-snuffer cone hangs from the staff's head. The light it drinks crawls up the staff.
#
#   python probe/tools/models/blender/run.py snuffer
# writes probe/web/src/view/models/snufferMesh.js and probe/art/snuffer.blend.
# Bone names and pivots must match snuffer() in enemyModels.js, and POLE below must match POLE there.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import blob, lumpy, decimate_to, tube, prim, robe, ribbon, hit, tag, export_js, run, log, reset

BODY = (0.07, 0.11, 0.12)
BODY2 = (0.05, 0.08, 0.09)
CAPE = (0.085, 0.13, 0.14)     # the cape a shade lighter so its ragged edge reads over the robe
STOLE = (0.11, 0.16, 0.15)
IRON = (0.045, 0.055, 0.06)
VERD = (0.1, 0.16, 0.15)       # verdigris bands on the staff and cone: catch the rim light
HAND = (0.2, 0.22, 0.2)        # long pale fingers
VOID = (0.01, 0.015, 0.02)
BONES = ['root', 'body', 'chest', 'hood', 'armL', 'armR', 'pole', 'bell']
SLOT = lambda k: 3 + k
CRAWL = 11

# POLE (must match enemyModels.js)
PB, PT = Vector((0.1, 0.62, 0.22)), Vector((0.44, 3.12, 0.52))
at = lambda t: PB + (PT - PB) * t
HAND_L, HAND_R = at(0.3), at(0.45)
ELBOW_L, ELBOW_R = Vector((-0.17, 1.42, 0.26)), Vector((0.4, 1.56, 0.14))
SHOULDER_L, SHOULDER_R = Vector((-0.21, 1.86, 0.04)), Vector((0.21, 1.86, 0.04))


def T(v):
    return tuple(v)


def build(web):
    reset()

    # ------------------------------------------------------------------ the robe (body): deep pleats, a torn hem
    hem = 0.42
    tag(robe('body_robe', [(hem, 0.5, 0.0), (0.75, 0.42, -0.01), (1.12, 0.32, -0.03), (1.54, 0.26, -0.05)], sides=18, folds=9, depth=0.1, rag=0.09),
        'body', BODY, flat=True, jit=0.12)
    # tatters of smoke below the hem (they sway: aRig.y)
    for i in range(7):
        a = i / 7 * math.tau + 0.2
        out = Vector((math.sin(a), 0, math.cos(a)))
        top = Vector((0, hem + 0.06, 0)) + out * 0.47
        L = 0.5 + 0.18 * ((i * 37) % 5) / 4
        tag(ribbon(f'body_tatter{i}', T(top), T(out), L, 0.36, 0.02, segs=4, bend=0.08, twist=0.5 * (1 if i % 2 else -1)),
            'body', BODY, flat=True, wob=(hem + 0.06, L, 1.5))
    # the cincture: a knotted rope at the waist, two cords hanging with knots
    tag(prim('body_cincture', 'torus', at=(0, 1.42, -0.04), rot=(0, 0, 0), R=0.3, r=0.026, ms=12, ns=4, s=(1, 1, 1)), 'body', BODY2, flat=True)
    for s, L in ((-1, 0.62), (1, 0.5)):
        x0 = 0.1 * s
        pts = [(x0, 1.42, 0.27), (x0 + 0.02 * s, 1.2, 0.3), (x0 + 0.03 * s, 1.42 - L, 0.33)]
        tag(tube(f'body_cord{"LR"[s > 0]}', pts, [0.02, 0.018, 0.016], sides=4), 'body', BODY2, flat=True, wob=(1.3, 0.6, 0.5))
        tag(prim(f'body_knot{"LR"[s > 0]}', 'ico', at=pts[2], sub=0, r=0.04), 'body', BODY2, flat=True, wob=(1.3, 0.6, 0.5))

    # ------------------------------------------------------------------ chest: upper robe with a stoop, shoulder cape, stole
    tag(robe('chest_robe', [(1.5, 0.26, -0.05), (1.74, 0.29, -0.07), (1.94, 0.22, -0.05), (2.06, 0.1, -0.02)], sides=14, folds=7, depth=0.06),
        'chest', BODY, flat=True, jit=0.12)
    # a hunched back under the cloth
    hump = blob('chest_hump', [((0, 1.86, -0.17), 0.24, (1.3, 0.9, 0.8), 2.0)], res=0.05)
    decimate_to(hump, 40)
    tag(hump, 'chest', BODY, flat=True, jit=0.12)
    # the shoulder cape (mozzetta): a flared ring, its edge torn into points
    tag(robe('chest_cape', [(1.58, 0.42, -0.06), (1.82, 0.34, -0.07), (2.02, 0.16, -0.04)], sides=16, folds=8, depth=0.12, rag=0.12, seed=4),
        'chest', CAPE, flat=True, jit=0.1)
    # the stole: two narrow bands hanging down the front from the neck
    for s in (-1, 1):
        tag(ribbon(f'chest_stole{"LR"[s > 0]}', (0.09 * s, 1.98, 0.17), (0.05 * s, 0, 1), 0.62, 0.07, 0.085, segs=3, bend=0.16),
            'chest', STOLE, flat=True)

    # ------------------------------------------------------------------ the hood: a liripipe cowl, the void where a face should be
    hood = tube('hood_cowl', [(0, 1.96, -0.01), (0, 2.12, 0.0), (0, 2.3, -0.06), (0, 2.46, -0.18), (0, 2.58, -0.34), (0, 2.66, -0.52)],
                [0.2, 0.25, 0.22, 0.15, 0.07, 0.0], sides=8)
    tag(hood, 'hood', BODY, flat=True, jit=0.1)
    bpy.context.view_layer.update()
    fh = hit(hood, (0, 2.14, 2.0), (0, 0, -1))
    fz = fh[0].z if fh else 0.24
    log('hood front z', round(fz, 3))
    # the cowl's lip and the void inside it (glow slot 1: it fills with the stolen light as it feeds)
    tag(prim('hood_lip', 'torus', at=(0, 2.13, fz - 0.01), rot=(math.pi / 2 - 0.12, 0, 0), R=0.15, r=0.04, ms=10, ns=3, s=(1.0, 1.25, 1.0)), 'hood', BODY2, flat=True)
    tag(prim('hood_void', 'cyl', at=(0, 2.13, fz - 0.005), rot=(math.pi / 2 - 0.12, 0, 0), seg=10, r1=0.135, r2=0.135, h=0.03, s=(1.0, 1.0, 1.25)),
        'hood', VOID, glow=SLOT(1), flat=True)

    # ------------------------------------------------------------------ arms: wide sleeves to the elbow, bony forearms ride the staff
    for s, b, sh, el, hd in ((-1, 'armL', SHOULDER_L, ELBOW_L, HAND_L), (1, 'armR', SHOULDER_R, ELBOW_R, HAND_R)):
        d = (el - sh)
        tag(tube(f'{b}_sleeve', [T(sh), T(sh + d * 0.5), T(el + d.normalized() * 0.05)], [0.07, 0.09, 0.13], sides=6, cap=False), b, BODY, flat=True, jit=0.1)
        tag(tube(f'pole_fore{"LR"[s > 0]}', [T(el), T(hd)], [0.04, 0.03], sides=5), 'pole', HAND, flat=False)
        # long fingers curled round the staff: four, each three joints
        axis = (PT - PB).normalized()
        side = axis.cross(Vector((0, 0, 1))).normalized()
        fwd = side.cross(axis).normalized()
        for f in range(4):
            c = hd + axis * (0.035 - f * 0.028)
            pts = []
            for k in range(4):
                ang = -0.6 + k * 1.1 + (0.2 if s > 0 else 0)
                r = 0.045 - k * 0.002
                pts.append(T(c + (side * math.cos(ang) * s + fwd * math.sin(ang)) * r - axis * k * 0.006))
            tag(tube(f'pole_finger{"LR"[s > 0]}{f}', pts, [0.013, 0.012, 0.01, 0.0], sides=3), 'pole', HAND, flat=True)

    # ------------------------------------------------------------------ the verger's staff (pole): the crawl glow runs up it
    axis = (PT - PB).normalized()
    tag(tube('pole_staff', [T(PB), T(at(0.5)), T(PT)], [0.024, 0.023, 0.02], sides=5), 'pole', BODY, glow=CRAWL, flat=False,
        prm=(PB.y, PT.y, 1 / 0.68))
    for t in (0.06, 0.62, 0.9):   # verdigris bands
        c = at(t)
        tag(tube(f'pole_band{int(t * 100)}', [T(c - axis * 0.02), T(c + axis * 0.02)], [0.034, 0.034], sides=5), 'pole', VERD, flat=True)
    tag(tube('pole_ferrule', [T(PB - axis * 0.06), T(PB + axis * 0.02)], [0.0, 0.03], sides=5), 'pole', IRON, flat=True)
    # the staff's head above the hook: a little spire with a knop
    tag(tube('pole_finial', [T(PT), T(PT + axis * 0.06), T(PT + axis * 0.1), T(PT + axis * 0.22)], [0.03, 0.045, 0.03, 0.0], sides=5), 'pole', VERD, flat=True)

    # ------------------------------------------------------------------ the snuffer cone (bell): hangs plumb from the head
    tag(prim('bell_link0', 'torus', at=(PT.x, PT.y - 0.03, PT.z), rot=(math.pi / 2, 0, 0), R=0.025, r=0.008, ms=6, ns=3, s=(1, 1, 1)), 'bell', IRON, flat=True)
    tag(prim('bell_link1', 'torus', at=(PT.x, PT.y - 0.075, PT.z), rot=(math.pi / 2, math.pi / 2, 0), R=0.025, r=0.008, ms=6, ns=3), 'bell', IRON, flat=True)
    top = PT.y - 0.1
    cone = [(top, 0.0), (top - 0.02, 0.04), (top - 0.06, 0.05), (top - 0.08, 0.065), (top - 0.3, 0.15), (top - 0.34, 0.19)]
    pts = [(PT.x, y, PT.z) for y, _ in cone]
    tag(tube('bell_cone', pts, [r for _, r in cone], sides=9, cap=False), 'bell', BODY, flat=True, jit=0.1)
    tag(tube('bell_band', [(PT.x, top - 0.17, PT.z), (PT.x, top - 0.13, PT.z)], [0.122, 0.105], sides=9), 'bell', VERD, flat=True)
    # the interior that fills with the victim light (slot 0) and the rim's slow glint (slot 2)
    tag(tube('bell_inside', [(PT.x, top - 0.325, PT.z), (PT.x, top - 0.05, PT.z)], [0.175, 0.0], sides=9, cap=False), 'bell', BODY2, glow=SLOT(0), flat=True)
    tag(prim('bell_rim', 'torus', at=(PT.x, top - 0.34, PT.z), rot=(0, 0, 0), R=0.19, r=0.014, ms=12, ns=3), 'bell', BODY2, glow=SLOT(2), flat=True)

    bpy.context.view_layer.update()
    anchors = {'eye': (0.065, 2.15, fz + 0.012), 'mask': (0, 2.14, fz - 0.02)}
    out = os.path.join(web, 'web', 'src', 'view', 'models', 'snufferMesh.js')
    header = ('// GENERATED by probe/tools/models/blender/snuffer.py (Blender %s). Do not edit by hand:\n'
              '// change the script and run `python probe/tools/models/blender/run.py snuffer`. Source: probe/art/snuffer.blend.\n'
              '// Decoded by RigBuilder.baked() (rig.js): pos int16 mm, nrm int8, col u8 rgb, glow u8 (aGlow*10), bone u8,\n'
              '// aux int16 pairs (sway weight, crawl parameter) / 1000.\n') % bpy.app.version_string
    n, per = export_js(out, BONES, anchors, header)
    by = {}
    for name, bone, t in per:
        by[bone] = by.get(bone, 0) + t
    log('tris', n, by)
    art = os.path.join(web, 'art')
    os.makedirs(art, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(art, 'snuffer.blend'), compress=True)
    log('wrote', out)


run(build, sys.argv[sys.argv.index('--') + 1:])
