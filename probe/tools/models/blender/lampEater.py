# The Lamp-Eater, "the quilled glutton" (docs/MODELS_BRAINSTORM.md): a 4 m knuckle-walking boss, a bigger Gloam gone
# to fat on stolen light. A faceted coal hide over a hump and a sagging belly, embers glowing through cracks round the
# core in its chest, a cage of bone ribs gripping that core, a low skull with a heavy brow and a vertical split jaw
# lined with teeth, broken lamp stubs grown into its forearms. The six swallowed street lamps on its spine (its health
# readout) stay in enemyModels.js: they are the world's own lamp prop.
#
#   python probe/tools/models/blender/run.py lampEater
# writes probe/web/src/view/models/lampEaterMesh.js and probe/art/lampEater.blend.
# Bone names and pivots must match lampEater() in enemyModels.js.
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from lib import V, blob, halve, lumpy, decimate_to, tube, prim, strip, wrap, hit, tag, export_js, run, log, reset

BODY = (0.07, 0.11, 0.12)
BODY2 = (0.05, 0.08, 0.09)
COAL = (0.1, 0.14, 0.16)
BONE = (0.36, 0.38, 0.34)
IRON = (0.045, 0.055, 0.06)
BLACK = (0.0, 0.0, 0.0)
BONES = ['root', 'pelvis', 'torso', 'head', 'jawL', 'jawR', 'armL', 'armR', 'legL', 'legR']
MAW = 3 + 6   # glow slot 6: the maw's light, brighter as the jaw gapes


def build(web):
    reset()

    # ------------------------------------------------------------------ the mass (torso): hump, shoulders, sagging belly
    body = blob('torso_mass', [
        ((0, 2.5, 0.05), 1.55, (1.35, 1.1, 1.05), 2.0),     # chest
        ((0, 3.3, -0.2), 1.3, (1.6, 0.8, 1.05), 2.0),       # the hump the quills grow from
        ((-1.1, 3.0, 0.4), 0.72, (1, 1, 1), 2.0),           # shoulders into the arms
        ((1.1, 3.0, 0.4), 0.72, (1, 1, 1), 2.0),
        ((0, 1.85, 0.5), 1.2, (1.2, 0.9, 1.0), 2.0),        # the belly sags forward
    ], res=0.12)
    lumpy(body, 0.12, 0.5)
    decimate_to(body, 320)
    tag(body, 'torso', BODY, flat=True, jit=0.22)
    pel = blob('pelvis_hips', [((0, 1.5, -0.35), 0.95, (1.6, 0.8, 1.1), 2.0)], res=0.12)
    lumpy(pel, 0.08, 0.5)
    decimate_to(pel, 70)
    tag(pel, 'pelvis', BODY2, flat=True, jit=0.18)
    bpy.context.view_layer.update()
    for y in (2.0, 2.45, 3.0, 3.6, 4.0):
        h = hit(body, (0, y, 4.0), (0, 0, -1))
        log('front z at y', y, round(h[0].z, 2) if h else None)
    top = hit(body, (0, 6.0, -0.2), (0, -1, 0))
    log('hump top y', round(top[0].y, 2) if top else None)

    # ------------------------------------------------------------------ the core and the cage of ribs gripping it
    cy = 2.45
    h = hit(body, (0, cy, 4.0), (0, 0, -1))
    cz = h[0].z if h else 1.1
    log('core surface z', round(cz, 3))
    tag(prim('torso_core', 'ball', at=(0, cy, cz - 0.08), u=9, v=7, r=0.42, s=(1, 1, 0.7)), 'torso', (1, 1, 1), glow=1, flat=True)
    for s in (-1, 1):
        for i in range(4):
            y = 2.02 + i * 0.28
            k = 1 - abs(i - 1.5) * 0.12
            pts = [(0.16 * s, y + 0.02, cz + 0.06), (0.4 * s * k, y + 0.04, cz + 0.08), (0.62 * s * k, y - 0.01, cz - 0.08), (0.75 * s * k, y - 0.08, cz - 0.38)]
            tag(tube(f'torso_rib{"LR"[s > 0]}{i}', pts, [0.035, 0.055, 0.06, 0.05], sides=4), 'torso', BONE, flat=True, jit=0.12)
    # ember cracks radiating from the core across the hide
    cracks = [
        [(0.55, 2.95, 1), (0.75, 3.25, 1), (0.95, 3.4, 1), (1.15, 3.35, 1)],
        [(-0.5, 2.95, 1), (-0.72, 3.2, 1), (-0.8, 3.45, 1)],
        [(0.5, 1.95, 1), (0.75, 1.75, 1), (0.85, 1.5, 1)],
        [(-0.45, 1.9, 1), (-0.6, 1.65, 1), (-0.85, 1.5, 1), (-0.95, 1.3, 1)],
        [(0.15, 1.85, 1), (0.2, 1.55, 1), (0.1, 1.3, 1)],
    ]
    for i, pts in enumerate(cracks):
        out = []
        for (x, y, _) in pts:
            r = hit(body, (x, y, 4.0), (0, 0, -1))
            out.append(tuple(r[0]) if r else (x, y, 1.0))
        c = strip(f'torso_crack{i}', out, 0.12, 0.025)
        wrap(c, body, 0.02)
        tag(c, 'torso', (1, 1, 1), glow=1, flat=True)
    # coal shards along the hump, between the quills
    for i, (x, z, L) in enumerate(((0.0, 0.2, 0.5), (-0.75, -0.1, 0.4), (0.8, 0.05, 0.42), (0.05, -0.6, 0.45), (-0.5, -0.9, 0.35), (0.6, -0.75, 0.38), (0.0, -1.2, 0.32))):
        r = hit(body, (x, 6.0, z), (0, -1, 0))
        if not r:
            continue
        p, n = r
        d = (n + Vector((0, 0.2, -0.5))).normalized()
        b0 = p - d * 0.1
        tag(tube(f'torso_shard{i}', [tuple(b0), tuple(b0 + d * L * 0.55), tuple(b0 + d * L)], [0.16 * L / 0.45, 0.1 * L / 0.45, 0.0], sides=4, twist=0.3),
            'torso', COAL, flat=True, jit=0.25)

    # ------------------------------------------------------------------ the head: low skull, heavy brow, small eyes, the maw's light
    head = blob('head_skull', [
        ((0, 3.45, 1.15), 0.8, (1.15, 0.8, 1.05), 2.0),
        ((0, 3.68, 1.5), 0.48, (1.6, 0.4, 0.62), 2.0),
        ((0, 3.25, 0.85), 0.7, (1.1, 0.9, 1.0), 2.0),      # thick neck into the hump
    ], res=0.07)
    lumpy(head, 0.05, 0.3)
    decimate_to(head, 130)
    tag(head, 'head', BODY, flat=True, jit=0.18)
    bpy.context.view_layer.update()
    e = hit(head, (0.26, 3.55, 4.0), (0, 0, -1))
    ez = e[0].z if e else 1.7
    log('eye surface z', round(ez, 3))
    for s in (-1, 1):
        tag(prim(f'head_socket{"LR"[s > 0]}', 'ball', at=(0.26 * s, 3.55, ez - 0.03), u=6, v=4, r=0.11, s=(1.3, 0.75, 0.6)), 'head', BLACK, flat=True)
        tag(prim(f'head_eye{"LR"[s > 0]}', 'ball', at=(0.26 * s, 3.55, ez - 0.01), u=5, v=4, r=0.075, s=(1.3, 0.8, 1)), 'head', (1, 1, 1), glow=1, flat=True)
    tag(prim('head_maw', 'ball', at=(0, 3.05, 1.45), u=7, v=5, r=0.3), 'head', (1, 1, 1), glow=MAW, flat=True)

    # ------------------------------------------------------------------ the split jaw: two halves that swing open sideways, teeth on the inner edges
    for s, b in ((-1, 'jawL'), (1, 'jawR')):
        j = blob(f'{b}_shell', [((0.0, 2.98, 1.55), 0.78, (0.75, 1.3, 1.0), 2.0), ((0.0, 2.55, 1.75), 0.45, (0.7, 0.9, 0.8), 2.0)], res=0.06)
        halve(j, s)
        j.location = V(0.03 * s, 0, 0)
        lumpy(j, 0.04, 0.25)
        decimate_to(j, 95)
        tag(j, b, BODY, flat=True, jit=0.18)
        bpy.context.view_layer.update()
        for i in range(5):
            y = 2.42 + i * 0.17
            r = hit(j, (0.06 * s, y, 4.0), (0, 0, -1))
            z = (r[0].z - 0.06) if r else 1.9
            L = 0.16 + 0.06 * (i % 2)
            tag(tube(f'{b}_tooth{i}', [(0.04 * s, y, z), (-0.06 * s, y - 0.03, z + 0.02), (-0.04 * s - L * s * 0.5, y - 0.07, z + 0.03)],
                     [0.05, 0.03, 0.0], sides=3), b, BONE, flat=True, jit=0.1)
        # a tusk at the chin, hooking up and out
        r = hit(j, (0.12 * s, 2.3, 4.0), (0, 0, -1))
        z = r[0].z if r else 1.9
        tag(tube(f'{b}_tusk', [(0.14 * s, 2.32, z - 0.05), (0.24 * s, 2.45, z + 0.08), (0.3 * s, 2.7, z + 0.12)], [0.07, 0.045, 0.0], sides=5), b, BONE, flat=True, jit=0.1)

    # ------------------------------------------------------------------ forelimbs: massive, on the knuckles, lamp stubs grown into them
    for s, a in ((-1, 'armL'), (1, 'armR')):
        sh, el, wr = Vector((1.3 * s, 3.05, 0.5)), Vector((1.75 * s, 1.75, 0.95)), Vector((1.72 * s, 0.32, 1.25))
        tag(tube(f'{a}_upper', [tuple(sh), tuple(sh + (el - sh) * 0.4 + Vector((0.08 * s, 0, 0))), tuple(el)], [0.5, 0.5, 0.36], sides=6), a, BODY, flat=False, jit=0.12)
        tag(tube(f'{a}_fore', [tuple(el), tuple(el + (wr - el) * 0.5), tuple(wr), tuple(wr + Vector((0, -0.12, 0.05)))], [0.36, 0.46, 0.52, 0.4], sides=6), a, BODY, flat=False, jit=0.12)
        tag(prim(f'{a}_fist', 'box', at=(1.72 * s, 0.2, 1.38), rot=(0.12, 0, 0), s=(0.74, 0.32, 0.58)), a, BODY2, flat=True, jit=0.15)
        for i in range(3):
            x = (1.72 + (i - 1) * 0.22) * s
            sp = (i - 1) * 0.08 * s
            tag(tube(f'{a}_claw{i}', [(x, 0.24, 1.6), (x + sp, 0.24, 1.82), (x + sp * 1.5, 0.15, 2.0), (x + sp * 1.8, 0.02, 2.08)], [0.09, 0.07, 0.04, 0.0], sides=4, squash=0.75),
                a, BODY2, flat=True)
        # a broken lamp post grown into the forearm: an iron stub with a collar, jutting back and out
        p0 = el + (wr - el) * 0.35
        d = Vector((0.6 * s, 0.35, -0.7)).normalized()
        tag(tube(f'{a}_stub', [tuple(p0), tuple(p0 + d * 0.55)], [0.07, 0.06], sides=6), a, IRON, flat=True)
        tag(tube(f'{a}_stubcollar', [tuple(p0 + d * 0.42), tuple(p0 + d * 0.5)], [0.11, 0.1], sides=6), a, IRON, flat=True)
        tag(tube(f'{a}_stubbracket', [tuple(p0 + d * 0.52), tuple(p0 + d * 0.62 + Vector((0, 0.12, 0))), tuple(p0 + d * 0.58 + Vector((0, 0.24, 0.05)))], [0.03, 0.025, 0.02], sides=4), a, IRON, flat=True)

    # ------------------------------------------------------------------ short thick legs
    for s, b in ((-1, 'legL'), (1, 'legR')):
        tag(tube(f'{b}_leg', [(0.72 * s, 1.55, -0.3), (0.82 * s, 1.0, -0.12), (0.85 * s, 0.6, -0.1), (0.8 * s, 0.2, -0.22)], [0.48, 0.44, 0.36, 0.3], sides=6), b, BODY, flat=False, jit=0.12)
        tag(prim(f'{b}_foot', 'box', at=(0.8 * s, 0.1, 0.02), rot=(0.05, 0, 0), s=(0.62, 0.22, 0.78)), b, BODY2, flat=True, jit=0.15)
        for i in range(3):
            x = (0.8 + (i - 1) * 0.18) * s
            tag(tube(f'{b}_claw{i}', [(x, 0.12, 0.38), (x, 0.1, 0.52), (x, 0.0, 0.62)], [0.07, 0.045, 0.0], sides=4, squash=0.8), b, BODY2, flat=True)

    bpy.context.view_layer.update()
    out = os.path.join(web, 'web', 'src', 'view', 'models', 'lampEaterMesh.js')
    header = ('// GENERATED by probe/tools/models/blender/lampEater.py (Blender %s). Do not edit by hand:\n'
              '// change the script and run `python probe/tools/models/blender/run.py lampEater`. Source: probe/art/lampEater.blend.\n'
              '// Decoded by RigBuilder.baked() (rig.js): pos int16 mm, nrm int8, col u8 rgb, glow u8 (aGlow*10), bone u8.\n') % bpy.app.version_string
    n, per = export_js(out, BONES, {}, header)
    by = {}
    for name, bone, t in per:
        by[bone] = by.get(bone, 0) + t
    log('tris', n, by)
    art = os.path.join(web, 'art')
    os.makedirs(art, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(art, 'lampEater.blend'), compress=True)
    log('wrote', out)


run(build, sys.argv[sys.argv.index('--') + 1:])
