# The Wisp, "the drowned flame" (docs/MODELS_BRAINSTORM.md): a teardrop of smoke that burns like a cold flame, tongues
# licking up and back off its crown; a skull of dim bone-light pushes through the front, framed by a ragged collar of
# smoke, drowned strands dripping off its jaw; its tail is three twisting smoke ribbons. No mouth: nothing that can read
# as a grin.
#
#   python probe/tools/models/blender/run.py wisp
# writes probe/web/src/view/models/wispMesh.js and probe/art/wisp.blend.
# Bone names and pivots must match wisp() in enemyModels.js.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import V, blob, lumpy, decimate_to, tube, prim, ribbon_path, hit, tag, export_js, run, log, reset

BODY = (0.07, 0.11, 0.12)
BODY2 = (0.05, 0.08, 0.09)
BLACK = (0.0, 0.0, 0.0)
BONES = ['root', 'head', 'rib0', 'rib1', 'rib2', 'eyeL', 'eyeR', 'slit']
RIBS = [Vector((-0.11, 0.02, -0.16)), Vector((0.11, 0.02, -0.16)), Vector((0, 0.08, -0.2))]
SLOT0 = 3   # the skull's bone-light (uSlot[0], animated: brighter in the tell and lunge)


def build(web):
    reset()

    # ------------------------------------------------------------------ the smoke teardrop (head), trailing up and back
    head = blob('head_smoke', [
        ((0, 0.0, 0.03), 0.52, (1.0, 1.0, 0.95), 2.0),
        ((0, 0.13, -0.12), 0.4, (1.0, 1.0, 1.0), 2.0),
        ((0, 0.27, -0.26), 0.26, (1.0, 1.0, 1.0), 2.0),
        ((0, 0.38, -0.38), 0.15, (1.0, 1.0, 1.0), 2.0),
    ], res=0.04)
    lumpy(head, 0.05, 0.12)
    decimate_to(head, 130)
    tag(head, 'head', BODY, flat=True, jit=0.15)
    bpy.context.view_layer.update()

    # flame tongues licking off the crown (they sway with the smoke: aRig.y)
    tongues = [(0.0, 0.42, -0.42, 0.0, 0.3), (-0.1, 0.3, -0.3, -0.35, 0.24), (0.1, 0.3, -0.3, 0.35, 0.26),
               (-0.14, 0.18, -0.2, -0.6, 0.18), (0.15, 0.17, -0.19, 0.6, 0.17), (0.0, 0.3, -0.18, 0.0, 0.16)]
    for i, (x, y, z, lean, L) in enumerate(tongues):
        b = Vector((x, y, z))
        d1 = Vector((lean * 0.5, 0.7, -0.6)).normalized()
        d2 = Vector((lean * 0.8, 0.35, -0.9)).normalized()
        pts = [b, b + d1 * L * 0.45, b + d1 * L * 0.75 + d2 * L * 0.2, b + d1 * L * 0.8 + d2 * L * 0.55]
        tag(tube(f'head_tongue{i}', [tuple(p) for p in pts], [0.06 * L / 0.25, 0.045 * L / 0.25, 0.025, 0.0], sides=4, twist=0.4),
            'head', BODY, flat=True, jit=0.12, wob=(y, L, 0.9))

    # ------------------------------------------------------------------ the skull face (bone-light, slot 0)
    fh = hit(head, (0, 0.035, 2.0), (0, 0, -1))
    hz = fh[0].z if fh else 0.33
    log('head front z', round(hz, 3))
    sz = hz - 0.07           # skull centre depth: its front stands proud of the smoke
    skull = blob('head_skull', [
        ((0, 0.06, sz), 0.3, (1.05, 1.0, 0.55), 2.0),               # cranium front and brow
        ((-0.1, -0.03, sz + 0.01), 0.13, (1.0, 0.8, 0.7), 2.0),     # cheekbones
        ((0.1, -0.03, sz + 0.01), 0.13, (1.0, 0.8, 0.7), 2.0),
        ((0, -0.11, sz - 0.01), 0.16, (0.75, 0.7, 0.55), 2.0),      # the jaw, tapering
    ], res=0.03)
    decimate_to(skull, 110)
    tag(skull, 'head', BODY, glow=SLOT0, flat=True)
    bpy.context.view_layer.update()
    ff = hit(skull, (0, 0.065, 2.0), (0, 0, -1))
    if ff:   # push the skull forward until its brow stands 4 cm proud of the smoke
        skull.location = V(0, 0, hz + 0.04 - ff[0].z)
        bpy.context.view_layer.update()
        ff = hit(skull, (0, 0.065, 2.0), (0, 0, -1))
    fz = ff[0].z if ff else hz + 0.04
    log('skull front z', round(fz, 3))
    # hollow black sockets, angled like a skull's, and a nose cavity point-up
    for s in (-1, 1):
        tag(prim(f'head_socket{"LR"[s > 0]}', 'ball', at=(0.072 * s, 0.065, fz - 0.025), rot=(0, 0, 0.35 * s), u=7, v=5, r=0.056, s=(1.15, 0.95, 0.6)), 'head', BLACK, flat=True)
        tag(prim(f'head_cheek{"LR"[s > 0]}', 'ball', at=(0.13 * s, -0.08, fz - 0.035), rot=(0, 0, -0.6 * s), u=5, v=4, r=0.04, s=(0.7, 1.5, 0.5)), 'head', BODY2, flat=True)
    tag(tube('head_nose', [(0, -0.05, fz - 0.012), (0, 0.0, fz - 0.008)], [0.028, 0.0], sides=3), 'head', BLACK, flat=True)
    # brow cracks: two dark hairlines across the bone
    tag(ribbon_path('head_crack0', [(0.03, 0.2, fz - 0.03), (0.06, 0.15, fz - 0.012), (0.04, 0.11, fz - 0.008)], 0.014, 0.006, up=(0, 0, 1)), 'head', BODY2, flat=True)
    tag(ribbon_path('head_crack1', [(-0.1, 0.17, fz - 0.035), (-0.12, 0.13, fz - 0.02)], 0.012, 0.005, up=(0, 0, 1)), 'head', BODY2, flat=True)

    # ------------------------------------------------------------------ a ragged collar of smoke framing the face
    for k in range(9):
        a = -2.3 + k / 8 * 4.6                    # around the face, open at the top-back
        c = Vector((math.sin(a) * 0.22, math.cos(a) * -0.2 + 0.04, fz - 0.1))
        out = Vector((math.sin(a), -math.cos(a) * 0.9, -0.5)).normalized()
        L = 0.11 + 0.05 * ((k * 5) % 3)
        tag(tube(f'head_collar{k}', [tuple(c), tuple(c + out * L * 0.6), tuple(c + out * L + Vector((0, -0.03, -0.04)))], [0.04, 0.025, 0.0], sides=3),
            'head', BODY, flat=True, jit=0.12, wob=(c.y + 0.05, 0.3, 0.6))
    # drowned strands dripping off the jaw
    for k, (x, L) in enumerate(((-0.08, 0.24), (0.0, 0.32), (0.07, 0.2), (0.13, 0.15), (-0.14, 0.17))):
        b = Vector((x, -0.17, fz - 0.07 - abs(x) * 0.3))
        pts = [b, b + Vector((x * 0.1, -L * 0.45, -0.02)), b + Vector((x * 0.25, -L * 0.8, -0.05)), b + Vector((x * 0.3, -L, -0.07))]
        tag(tube(f'head_drip{k}', [tuple(p) for p in pts], [0.022, 0.016, 0.012, 0.0], sides=3), 'head', BODY, flat=True, wob=(b.y, L, 1.0))

    # ------------------------------------------------------------------ the tail: three twisting ribbons, each with a thin wisp
    for i, pv in enumerate(RIBS):
        L = 0.95 - i * 0.12
        side = (-1, 1, 0)[i]
        d = Vector((side * 0.18, -0.68, -0.72)).normalized()
        pts = []
        for k in range(7):
            t = k / 6
            wig = Vector((math.sin(t * 5 + i) * 0.05, 0, math.cos(t * 4 + i) * 0.03)) * t
            pts.append(tuple(pv + d * L * t + Vector((0, 0.1 * t * t, 0)) + wig))
        tag(ribbon_path(f'rib{i}_tail', pts, 0.2, 0.012, up=(0, 0, 1), twist=(1.2 if i % 2 else -1.2)),
            f'rib{i}', BODY, flat=True, jit=0.1, wob=(pv.y + 0.15 * L, L, 1.3))
        w = [tuple(pv + Vector((side * 0.05 + 0.03, 0.02, 0.0)) + d * L * 0.85 * t + Vector((math.sin(t * 7 + i) * 0.06 * t, 0, 0))) for t in (0, 0.3, 0.6, 1.0)]
        tag(tube(f'rib{i}_wisp', w, [0.03, 0.022, 0.012, 0.0], sides=3), f'rib{i}', BODY2, flat=True, wob=(pv.y + 0.15 * L, L, 1.6))

    bpy.context.view_layer.update()
    anchors = {'eye': (0.072, 0.06, fz - 0.005), 'slit': (0, 0.07, fz + 0.005), 'mask': (0, 0.07, fz - 0.1)}
    # the watcher eye column: three pairs on the smoke's flanks, cast in from the side so they sit on the surface
    for k, (y, z) in enumerate(((0.19, 0.09), (-0.03, 0.09), (0.28, 0.06))):
        w = hit(head, (2.0, y, z), (-1, 0, 0))
        anchors[f'watch{k}'] = (w[0].x + 0.01, y, z) if w else (0.24, y, z)
    out = os.path.join(web, 'web', 'src', 'view', 'models', 'wispMesh.js')
    header = ('// GENERATED by probe/tools/models/blender/wisp.py (Blender %s). Do not edit by hand:\n'
              '// change the script and run `python probe/tools/models/blender/run.py wisp`. Source: probe/art/wisp.blend.\n'
              '// Decoded by RigBuilder.baked() (rig.js): pos int16 mm, nrm int8, col u8 rgb, glow u8 (aGlow*10), bone u8,\n'
              '// aux int16 pairs (sway weight, free parameter) / 1000.\n') % bpy.app.version_string
    n, per = export_js(out, BONES, anchors, header)
    by = {}
    for name, bone, t in per:
        by[bone] = by.get(bone, 0) + t
    log('tris', n, by)
    art = os.path.join(web, 'art')
    os.makedirs(art, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(art, 'wisp.blend'), compress=True)
    log('wrote', out)


run(build, sys.argv[sys.argv.index('--') + 1:])
