# The first-person lanterns: one per class, held in a gloved fist at the end of a coat sleeve with the class's cuff.
#
#   python probe/tools/models/blender/run.py viewmodel
# writes probe/web/src/view/models/viewmodelMesh.js and probe/art/viewmodel.blend (one collection per class).
#
# The viewmodel draws with unlit MeshBasicMaterial, so the shading is baked into vertex colours here: a key light from
# the upper left, the lantern's own glow on the metal and sleeve next to the glass, a warm lit interior behind the
# glass. Parts (each its own mesh in the game, positions relative to its own origin):
#   body   the lantern's metal, leading, interior and burner (frame: the lantern group L, hand on the bail at y +0.005)
#   glass  the panes (drawn additive with the oil-brightness colour: vertex grey = how close the flame is)
#   flame  scaled per frame by the oil level (origin at its base; the Arc-wright's arc at its centre)
#   gear   the Tinkerer's side gear (spins about x), spark: the Arc-wright's jumping spark
#   arm    fist, glove, sleeve and cuff (frame: the viewmodel root; the lantern group hangs at (0, -0.06, 0))
# Every lantern keeps the heat gauge face at (-0.085, -0.255, 0) facing -x: the needle stays in code.
import math, os, sys, base64, struct
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, Matrix
from lib import tri_count, V, G, _link, tube, prim, blob, decimate_to, run, log, reset

H = lambda h: ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)
BRASS, BRASSD, COPPER, LEAD = H(0x5e4019), H(0x2e1f0e), H(0x7a3a1c), H(0x1a120a)
GLOVE, COAT, CERAMIC, WOOD = H(0x3a2617), H(0x141b1d), H(0xbdb39e), H(0x4a2e1a)
INNER, INNERB, FACE, RED = H(0x6a3812), H(0x1c2a34), H(0xe8d6a8), H(0x8a1a0c)
WHITE = (1.0, 1.0, 1.0)
CLASSES = ['keeper', 'lamplighter', 'arcwright', 'tinkerer']
TAU = math.tau
GAUGE = (-0.085, -0.255, 0.0)
BAIL_TOP = 0.005                 # L frame: the fist closes on the bail here
L_IN_ROOT = Vector((0, -0.06, 0))
# The pose, as in the mock-up: the lantern is turned a quarter in the hand (VM_YAW, applied to the lantern group in the game:
# the heat gauge then faces you) so its grip points away from you; the right hand closes on it from the side, thumb toward
# you, knuckles up and left, the back of the hand up and right; the forearm leaves the wrist down, right and toward you,
# off the bottom-right of the screen. The arm is authored in the lantern's unturned frame (grip along x) and turned by
# VM_YAW too. Directions solved from the camera's view (viewmodel group rotation (0.15, -0.35, 0.05)).
VM_YAW = 1.621
HS = 1.2                                        # the hand is authored at 1/HS size round the grip centre
HF = Vector((0, 0.69, -0.724)).normalized()     # wrist -> knuckles
HB = Vector((0, 0.724, 0.69)).normalized()      # out of the back of the hand
ARM_DIR = Vector((-0.119, -0.498, 0.859)).normalized()
_GC = Vector((0.0, -0.055, 0.0))
ARM_O = _GC + (HB * 0.008 - HF * 0.068) * HS   # the wrist: cuffs and the sleeve are placed from here along ARM_DIR
CUFF_S = -0.005                         # cuffs sit this much further up the arm than authored
KEY = Vector((-0.45, 0.75, 0.5)).normalized()

P = ''
MADE = []


def n(s):
    return f'{P}_{s}'


def T(ob, part, col, kind='body', smooth=False):
    """kind: body (key light + glow bounce), glass, inner (lit interior), flame, emit (unshaded)."""
    ob['part'], ob['col'], ob['kind'], ob['smooth'] = part, list(col), kind, bool(smooth)
    MADE.append(ob)
    return ob


# ---------------------------------------------------------------------------------------------- shapes
def mesh(name, verts, faces):
    bm = bmesh.new()
    vs = [bm.verts.new(V(v)) for v in verts]
    for f in faces:
        bm.faces.new([vs[i] for i in f])
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def corner(a, r, y, x0=0.0, z0=0.0):
    return (x0 + math.sin(a) * r, y, z0 + math.cos(a) * r)


def drum(name, rings, sides=12, a0=0.0, caps=True, inward=False):
    """A lathe around game Y, top to bottom or bottom to top: rings = [(y, r)], corners at a0 + tau * k / sides
    (angles from +Z toward +X). caps closes both ends flat. inward flips it to be seen from inside."""
    verts, faces = [], []
    for y, r in rings:
        for k in range(sides):
            verts.append(corner(a0 + TAU * k / sides, r, y))
    m = len(rings)
    for i in range(m - 1):
        for k in range(sides):
            a, b = i * sides + k, i * sides + (k + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    if caps:
        for i, (y, r) in ((0, rings[0]), (m - 1, rings[-1])):
            if r > 1e-5:
                verts.append((0, y, 0))
                c = len(verts) - 1
                for k in range(sides):
                    faces.append((i * sides + k, c, i * sides + (k + 1) % sides))
    ob = mesh(name, verts, faces)
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if inward:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return ob


def panes(name, r, y0, y1, sides, a0=0.0, nx=3, ny=6):
    """The flat glass faces of an n-sided prism (corner radius r), each split into an nx x ny grid (for the glow gradient)."""
    verts, faces = [], []
    for k in range(sides):
        A = corner(a0 + TAU * k / sides, r, 0)
        B = corner(a0 + TAU * (k + 1) / sides, r, 0)
        base = len(verts)
        for j in range(ny + 1):
            y = y1 + (y0 - y1) * j / ny
            for i in range(nx + 1):
                t = i / nx
                verts.append((A[0] + (B[0] - A[0]) * t, y, A[2] + (B[2] - A[2]) * t))
        for j in range(ny):
            for i in range(nx):
                a = base + j * (nx + 1) + i
                faces.append((a, a + 1, a + nx + 2, a + nx + 1))
    ob = mesh(name, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def pane_frame(k, r, sides, a0):
    """Centre direction, tangent and apothem of pane k."""
    am = a0 + TAU * (k + 0.5) / sides
    apo = r * math.cos(math.pi / sides)
    return am, apo


def bar(name, p0, p1, w, d, am, off):
    """A flat strip on pane plane (angle am, apothem off) from (u0, y0) to (u1, y1): u along the pane, y up."""
    (u0, y0), (u1, y1) = p0, p1
    L = math.hypot(u1 - u0, y1 - y0) + w
    roll = math.atan2(y1 - y0, u1 - u0)
    um, ym = (u0 + u1) / 2, (y0 + y1) / 2
    t = (math.cos(am), 0, -math.sin(am))
    nn = (math.sin(am), 0, math.cos(am))
    at = (nn[0] * off + t[0] * um, ym, nn[2] * off + t[2] * um)
    return prim(name, 'box', at=at, rot=(0, am, roll), s=(L, w, d))


def bail(y_end, x_end=0.05, attach=None):
    """The wire bail from x = -x_end to +x_end, topping out at BAIL_TOP, with lugs down to `attach`."""
    cy = y_end
    R = BAIL_TOP - cy
    s = x_end / R
    # a squared-off arc (flat across the top, where the fist closes on the wooden grip)
    sp = lambda c: math.copysign(abs(c) ** 0.45, c)
    pts = [(sp(math.cos(a)) * x_end, cy + abs(math.sin(a)) ** 0.45 * R, 0) for a in [i / 16 * math.pi for i in range(17)]]
    T(tube(n('bail'), pts, [0.0045] * 17, sides=6), 'body', BRASSD)
    T(prim(n('grip'), 'cyl', at=(0, BAIL_TOP, 0), rot=(0, 0, math.pi / 2), seg=10, r1=0.011, r2=0.011, h=0.062), 'body', WOOD, smooth=True)
    for sx in (-1, 1):
        T(prim(n(f'gripcap{sx}'), 'cyl', at=(sx * 0.032, BAIL_TOP, 0), rot=(0, 0, math.pi / 2), seg=10, r1=0.0125, r2=0.0125, h=0.004), 'body', BRASS)
    for sx in (-1, 1):
        T(prim(n(f'lugB{sx}'), 'ball', at=(sx * x_end, cy, 0), u=6, v=4, r=0.0075), 'body', BRASS)
        if attach is not None:
            T(prim(n(f'lug{sx}'), 'box', at=(sx * (x_end - 0.002), (cy + attach) / 2, 0), s=(0.006, cy - attach + 0.006, 0.01)), 'body', BRASS)


def gauge(mount_x):
    """The heat gauge face, bezel, red zone and a bracket back to the lantern at x = mount_x."""
    x, y, z = GAUGE
    T(prim(n('gface'), 'cyl', at=(x - 0.0005, y, z), rot=(0, 0, math.pi / 2), seg=16, r1=0.029, r2=0.029, h=0.008), 'body', FACE, kind='emit')
    T(prim(n('gbezel'), 'torus', at=(x - 0.003, y, z), rot=(0, 0, math.pi / 2), R=0.031, r=0.0045, ms=16, ns=4), 'body', BRASS, smooth=True)
    for i in range(4):
        f = 0.75 + i * 0.17
        T(prim(n(f'gred{i}'), 'box', at=(x - 0.005, y + math.cos(f) * 0.021, z + math.sin(f) * 0.021), rot=(-f, 0, 0), s=(0.002, 0.008, 0.004)), 'body', RED, kind='emit')
    for i in range(5):
        f = -1.2 + i * 0.6
        T(prim(n(f'gtick{i}'), 'box', at=(x - 0.005, y + math.cos(f) * 0.024, z + math.sin(f) * 0.024), rot=(-f, 0, 0), s=(0.002, 0.005, 0.0015)), 'body', LEAD, kind='emit')
    T(prim(n('gpin'), 'cyl', at=(x - 0.006, y, z), rot=(0, 0, math.pi / 2), seg=6, r1=0.003, r2=0.003, h=0.003), 'body', BRASSD)
    T(prim(n('gbracket'), 'box', at=((x + mount_x) / 2 + 0.002, y, z), s=(abs(mount_x - x) + 0.006, 0.014, 0.012)), 'body', BRASSD)


def knob(y, x0=0.078):
    """The wick-adjuster knob on the lantern's right side."""
    T(prim(n('kstem'), 'cyl', at=(x0 + 0.007, y, 0), rot=(0, 0, math.pi / 2), seg=8, r1=0.005, r2=0.005, h=0.016), 'body', BRASSD)
    T(prim(n('knob'), 'cyl', at=(x0 + 0.017, y, 0), rot=(0, 0, math.pi / 2), seg=12, r1=0.014, r2=0.014, h=0.007), 'body', BRASS)
    T(prim(n('kcap'), 'cyl', at=(x0 + 0.022, y, 0), rot=(0, 0, math.pi / 2), seg=12, r1=0.009, r2=0.011, h=0.004), 'body', BRASS)


def flame(height=0.034, width=0.012):
    rings = [(0.0, 0.0), (0.004, width * 0.7), (0.012, width), (0.022, width * 0.75), (0.03, width * 0.35), (height, 0.0)]
    T(drum(n('flame'), rings, sides=8, caps=False), 'flame', WHITE, kind='flame', smooth=True)


def burner(y_floor, y_top):
    T(drum(n('burner'), [(y_floor, 0.022), (y_top + 0.006, 0.018), (y_top, 0.008)], sides=10), 'body', BRASS)
    T(drum(n('wick'), [(y_top, 0.004), (y_top + 0.004, 0.004)], sides=6), 'body', LEAD)


# ---------------------------------------------------------------------------------------------- lanterns
def lamplighter():
    """The six-pane carriage lantern with leaded diamond panes (the mock-up's lantern)."""
    bail(-0.045, attach=-0.055)
    T(prim(n('finial'), 'ball', at=(0, -0.029, 0), u=8, v=6, r=0.008), 'body', BRASS, smooth=True)
    T(drum(n('hat'), [(-0.033, 0.026), (-0.039, 0.028)], sides=12), 'body', BRASS)
    T(drum(n('chim'), [(-0.039, 0.016), (-0.054, 0.02)], sides=12), 'body', BRASSD)
    T(drum(n('crown'), [(-0.052, 0.042), (-0.06, 0.042)], sides=12), 'body', BRASSD)
    T(drum(n('roof'), [(-0.06, 0.044), (-0.077, 0.068), (-0.099, 0.088)], sides=6), 'body', BRASS)
    T(drum(n('drip'), [(-0.099, 0.092), (-0.106, 0.092)], sides=6), 'body', BRASSD)
    T(drum(n('ftop'), [(-0.106, 0.069), (-0.114, 0.069)], sides=6), 'body', BRASS)
    r, y0, y1 = 0.064, -0.245, -0.114
    T(panes(n('glass'), r, y0, y1, 6, nx=3, ny=6), 'glass', WHITE, kind='glass')
    for k in range(6):
        a = TAU * k / 6
        T(prim(n(f'strut{k}'), 'box', at=corner(a, r + 0.002, (y0 + y1) / 2), rot=(0, a, 0), s=(0.009, y1 - y0, 0.009)), 'body', BRASS)
        am, apo = pane_frame(k, r, 6, 0)
        yc, hh, hw = (y0 + y1) / 2, 0.03, 0.017
        w, d, off = 0.0032, 0.003, apo + 0.0018
        for i, (p0, p1) in enumerate([((0, y1), (0, yc + hh)), ((0, yc - hh), (0, y0)), ((0, yc + hh), (hw, yc)), ((hw, yc), (0, yc - hh)),
                                      ((0, yc - hh), (-hw, yc)), ((-hw, yc), (0, yc + hh))]):
            T(bar(n(f'lead{k}_{i}'), p0, p1, w, d, am, off), 'body', LEAD)
    T(drum(n('fbot'), [(-0.245, 0.069), (-0.253, 0.069)], sides=6), 'body', BRASS)
    T(drum(n('base'), [(-0.253, 0.074), (-0.266, 0.083), (-0.278, 0.083), (-0.287, 0.072)], sides=6), 'body', BRASS)
    T(drum(n('font'), [(-0.287, 0.058), (-0.298, 0.052), (-0.306, 0.032), (-0.309, 0.0)], sides=12), 'body', BRASSD, smooth=True)
    T(drum(n('inner'), [(-0.116, 0.06), (-0.243, 0.06)], sides=6, inward=True), 'body', INNER, kind='inner')
    burner(-0.243, -0.224)
    flame()
    knob(-0.271, 0.08)
    gauge(-0.074)
    return dict(haloY=-0.18, flameAt=(0, -0.224, 0))


def keeper():
    """The round hearth-globe lantern in a wire guard."""
    bail(-0.045, attach=-0.058)
    T(prim(n('finial'), 'ball', at=(0, -0.028, 0), u=8, v=6, r=0.008), 'body', BRASS, smooth=True)
    T(drum(n('dome'), [(-0.032, 0.006), (-0.036, 0.022), (-0.044, 0.036), (-0.054, 0.046), (-0.062, 0.05)], sides=14), 'body', BRASS, smooth=True)
    T(drum(n('vent'), [(-0.062, 0.052), (-0.073, 0.052)], sides=14), 'body', BRASSD)
    for k in range(8):
        a = TAU * k / 8 + 0.2
        T(prim(n(f'hole{k}'), 'box', at=corner(a, 0.0525, -0.0675), rot=(0, a, 0), s=(0.009, 0.005, 0.002)), 'body', LEAD)
    T(drum(n('collar'), [(-0.073, 0.05), (-0.083, 0.046), (-0.092, 0.04)], sides=14), 'body', BRASS, smooth=True)
    cy, R, sy = -0.165, 0.085, 0.85
    T(prim(n('glass'), 'ball', at=(0, cy, 0), s=(1, sy, 1), u=18, v=12, r=R), 'glass', WHITE, kind='glass')
    for k in range(6):
        a = TAU * k / 6 + TAU / 12
        pts = [(math.sin(a) * math.sin(t) * (R + 0.004), cy + math.cos(t) * (R * sy + 0.004), math.cos(a) * math.sin(t) * (R + 0.004))
               for t in [0.55 + i / 8 * (math.pi - 1.1) for i in range(9)]]
        T(tube(n(f'rib{k}'), pts, [0.0032] * 9, sides=4), 'body', BRASSD)
    T(prim(n('equator'), 'torus', at=(0, cy, 0), R=R + 0.004, r=0.0042, ms=24, ns=4), 'body', BRASS, smooth=True)
    T(drum(n('cup'), [(-0.236, 0.04), (-0.245, 0.052), (-0.257, 0.066), (-0.27, 0.071), (-0.281, 0.065)], sides=14), 'body', BRASS, smooth=True)
    T(drum(n('font'), [(-0.281, 0.056), (-0.294, 0.049), (-0.302, 0.028), (-0.305, 0.0)], sides=14), 'body', BRASSD, smooth=True)
    T(prim(n('inner'), 'ball', at=(0, cy, 0), s=(1, sy, 1), u=12, v=8, r=R - 0.004), 'body', INNER, kind='inner')
    MADE[-1]['inward'] = True
    burner(-0.238, -0.21)
    flame(0.032, 0.013)
    knob(-0.264, 0.068)
    gauge(-0.066)
    return dict(haloY=-0.165, flameAt=(0, -0.21, 0))


def arcwright():
    """The arc lamp: a glass bulb with an electric arc, a copper coil cage on four posts, ceramic insulator, battery cell."""
    bail(-0.045, attach=-0.066)
    T(drum(n('post'), [(-0.024, 0.007), (-0.034, 0.007)], sides=10), 'body', BRASS)
    T(drum(n('nut'), [(-0.033, 0.012), (-0.04, 0.012)], sides=6), 'body', BRASSD)
    T(drum(n('insul'), [(-0.04, 0.012), (-0.044, 0.025), (-0.048, 0.025), (-0.052, 0.016), (-0.055, 0.029), (-0.059, 0.029), (-0.064, 0.018)], sides=14),
      'body', CERAMIC, smooth=True)
    T(drum(n('ptop'), [(-0.064, 0.06), (-0.073, 0.066), (-0.078, 0.062)], sides=8, a0=TAU / 16), 'body', BRASS)
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        x, _, z = corner(a, 0.07, 0)
        T(tube(n(f'pst{k}'), [(x, -0.078, z), (x, -0.25, z)], [0.0055, 0.0055], sides=6), 'body', BRASSD)
        for yy in (-0.084, -0.244):
            T(prim(n(f'bead{k}{yy}'), 'ball', at=(x, yy, z), u=6, v=4, r=0.008), 'body', CERAMIC)
    coil = [(math.sin(t) * 0.058, -0.09 - 0.15 * t / (TAU * 5), math.cos(t) * 0.058) for t in [i / 16 * TAU for i in range(81)]]
    T(tube(n('coil'), coil, [0.0042] * len(coil), sides=4), 'body', COPPER)
    T(prim(n('glass'), 'ball', at=(0, -0.165, 0), u=16, v=12, r=0.046), 'glass', WHITE, kind='glass')
    T(prim(n('inner'), 'ball', at=(0, -0.165, 0), u=12, v=8, r=0.043), 'body', INNERB, kind='inner')
    MADE[-1]['inward'] = True
    T(drum(n('sockT'), [(-0.078, 0.016), (-0.112, 0.016), (-0.122, 0.024)], sides=12), 'body', BRASS)
    T(drum(n('sockB'), [(-0.208, 0.024), (-0.218, 0.016), (-0.25, 0.016)], sides=12), 'body', BRASS)
    T(tube(n('elT'), [(0, -0.122, 0), (0, -0.149, 0)], [0.0035, 0.002], sides=5), 'body', BRASSD)
    T(tube(n('elB'), [(0, -0.181, 0), (0, -0.208, 0)], [0.002, 0.0035], sides=5), 'body', BRASSD)
    T(drum(n('pbot'), [(-0.25, 0.062), (-0.256, 0.068), (-0.268, 0.07)], sides=8, a0=TAU / 16), 'body', BRASS)
    T(drum(n('cell'), [(-0.268, 0.05), (-0.302, 0.05)], sides=14), 'body', COPPER, smooth=True)
    for yy in (-0.274, -0.296):
        T(drum(n(f'band{yy}'), [(yy + 0.002, 0.053), (yy - 0.002, 0.053)], sides=14), 'body', BRASSD)
    T(prim(n('ring'), 'torus', at=(0, -0.285, 0), R=0.0515, r=0.003, ms=20, ns=4), 'body', H(0x8fd8ff), kind='emit')
    T(drum(n('cap'), [(-0.302, 0.046), (-0.308, 0.03), (-0.311, 0.0)], sides=14), 'body', BRASSD, smooth=True)
    # the toggle on the right side
    T(prim(n('tbase'), 'box', at=(0.074, -0.262, 0), s=(0.012, 0.016, 0.02)), 'body', BRASSD)
    T(prim(n('tlever'), 'cyl', at=(0.084, -0.256, 0), rot=(0, 0, 1.0), seg=6, r1=0.003, r2=0.0025, h=0.018), 'body', BRASS)
    gauge(-0.068)
    # the arc (scaled about its centre) and the spark
    T(drum(n('flame'), [(-0.017, 0.0), (-0.009, 0.005), (0.0, 0.0065), (0.009, 0.005), (0.017, 0.0)], sides=6, caps=False), 'flame', WHITE, kind='flame')
    zz = [(0, 0.012, 0), (0.006, 0.004, 0.002), (-0.004, -0.002, -0.001), (0.005, -0.01, 0.001), (0.0, -0.015, 0)]
    T(tube(n('spark'), zz, [0.0005, 0.0028, 0.0028, 0.0025, 0.0005], sides=3), 'spark', WHITE, kind='emit')
    return dict(haloY=-0.165, flameAt=(0, -0.165, 0), sparkAt=(0, -0.105, 0))


def gear_mesh(name, teeth=10, r0=0.044, r1=0.053, th=0.011):
    """A spur gear in the YZ plane (axis x), centred on the origin."""
    prof = []
    for i in range(teeth):
        a = TAU * i / teeth
        da = TAU / teeth
        for f, r in ((0.0, r0), (0.18, r1), (0.5, r1), (0.68, r0)):
            prof.append((a + f * da, r))
    m = len(prof)
    verts = [(sx * th / 2, math.cos(a) * r, math.sin(a) * r) for sx in (-1, 1) for a, r in prof]
    verts += [(-th / 2, 0, 0), (th / 2, 0, 0)]
    faces = []
    for k in range(m):
        k2 = (k + 1) % m
        faces.append((k, k2, k2 + m, k + m))
        faces.append((k2, k, 2 * m))
        faces.append((k + m, k2 + m, 2 * m + 1))
    ob = mesh(name, verts, faces)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    return ob


def tinkerer():
    """The caged square lantern with a turning side gear and a crank."""
    bail(-0.045, attach=-0.06)
    T(prim(n('finial'), 'ball', at=(0, -0.03, 0), u=8, v=6, r=0.008), 'body', BRASS, smooth=True)
    T(drum(n('roof'), [(-0.036, 0.016), (-0.068, 0.086)], sides=4, a0=TAU / 8), 'body', COPPER)
    T(tube(n('pipe'), [(0.03, -0.056, 0.02), (0.03, -0.034, 0.02)], [0.0065, 0.0065], sides=8), 'body', BRASSD)
    T(drum(n('pcap'), [(-0.034, 0.011), (-0.029, 0.011)], sides=8), 'body', BRASSD)
    MADE[-1].location += V(0.03, 0, 0.02)
    T(prim(n('ptop'), 'box', at=(0, -0.074, 0), s=(0.126, 0.012, 0.126)), 'body', COPPER)
    for sx in (-1, 1):
        for sz in (-1, 1):
            T(prim(n(f'rv{sx}{sz}'), 'ball', at=(sx * 0.054, -0.067, sz * 0.054), u=6, v=4, r=0.0045), 'body', BRASS)
            T(prim(n(f'rb{sx}{sz}'), 'ball', at=(sx * 0.057, -0.233, sz * 0.057), u=6, v=4, r=0.0045), 'body', BRASS)
    r, y0, y1 = 0.0425 * math.sqrt(2), -0.232, -0.08
    T(panes(n('glass'), r, y0, y1, 4, a0=TAU / 8, nx=3, ny=6), 'glass', WHITE, kind='glass')
    for k in range(4):
        a = TAU * k / 4 + TAU / 8
        T(prim(n(f'bar{k}'), 'box', at=corner(a, 0.066, (y0 + y1) / 2), rot=(0, a, 0), s=(0.011, y1 - y0, 0.011)), 'body', COPPER)
        am, apo = pane_frame(k, r, 4, TAU / 8)
        for yy in (-0.118, -0.196):
            T(bar(n(f'strap{k}{yy}'), (-0.046, yy), (0.046, yy), 0.0045, 0.004, am, apo + 0.004), 'body', COPPER)
        T(bar(n(f'wire{k}'), (0, y1), (0, y0), 0.0028, 0.003, am, apo + 0.003), 'body', BRASSD)
    T(prim(n('pbot'), 'box', at=(0, -0.247, 0), s=(0.13, 0.03, 0.13)), 'body', COPPER)
    T(drum(n('font'), [(-0.262, 0.076), (-0.288, 0.062), (-0.296, 0.0)], sides=4, a0=TAU / 8), 'body', BRASSD)
    T(drum(n('inner'), [(-0.082, 0.056), (-0.23, 0.056)], sides=4, a0=TAU / 8, inward=True), 'body', INNER, kind='inner')
    burner(-0.23, -0.215)
    flame(0.03, 0.011)
    # gear axle (body) and the gear itself (its own part, pivot-local)
    T(prim(n('axle'), 'cyl', at=(-0.06, -0.165, 0), rot=(0, 0, math.pi / 2), seg=8, r1=0.005, r2=0.005, h=0.026), 'body', BRASSD)
    T(gear_mesh(n('gear')), 'gear', BRASS)
    T(prim(n('ghub'), 'cyl', at=(-0.007, 0, 0), rot=(0, 0, math.pi / 2), seg=10, r1=0.03, r2=0.03, h=0.004), 'gear', BRASSD)
    T(prim(n('gboss'), 'cyl', at=(-0.008, 0, 0), rot=(0, 0, math.pi / 2), seg=8, r1=0.009, r2=0.009, h=0.008), 'gear', BRASS)
    for k in range(4):
        a = TAU * k / 4
        T(prim(n(f'ghole{k}'), 'cyl', at=(-0.0095, math.cos(a) * 0.019, math.sin(a) * 0.019), rot=(0, 0, math.pi / 2), seg=6, r1=0.006, r2=0.006, h=0.002), 'gear', LEAD, kind='emit')
    # the crank on the right
    T(prim(n('caxle'), 'cyl', at=(0.058, -0.15, 0), rot=(0, 0, math.pi / 2), seg=8, r1=0.005, r2=0.005, h=0.024), 'body', BRASSD)
    T(prim(n('carm'), 'box', at=(0.071, -0.15, 0.016), s=(0.006, 0.01, 0.042)), 'body', BRASS)
    T(prim(n('cknob'), 'cyl', at=(0.08, -0.15, 0.034), rot=(0, 0, math.pi / 2), seg=8, r1=0.006, r2=0.006, h=0.018), 'body', WOOD, smooth=True)
    gauge(-0.065)
    return dict(haloY=-0.165, flameAt=(0, -0.215, 0), gearAt=(-0.073, -0.165, 0))


# ---------------------------------------------------------------------------------------------- arm
def arm_frame():
    d = ARM_DIR
    u = d.cross(Vector((0, 1, 0))).normalized()
    v = u.cross(d).normalized()
    return d, u, v


def around(s, r, phi, tilt=0.0):
    d, u, v = arm_frame()
    p = ARM_O + d * (s + CUFF_S) + (u * math.cos(phi) + v * math.sin(phi)) * r + d * (tilt * math.cos(phi))
    return (p.x, p.y, p.z)


def ring(name, s, r, w, col, tilt=0.0, sides=3, k=16):
    pts = [around(s, r, TAU * i / k, tilt) for i in range(k + 1)]
    return T(tube(name, pts, [w] * (k + 1), sides=sides, cap=False), 'arm', col)


def facing():
    """The angle around the forearm that faces the camera (up and toward the screen centre)."""
    d, u, v = arm_frame()
    w0 = Vector((-0.35, 0.55, 0.75))     # toward the camera in the root frame; into the unturned frame:
    c, sn = math.cos(-VM_YAW), math.sin(-VM_YAW)
    w = Vector((w0.x * c + w0.z * sn, w0.y, -w0.x * sn + w0.z * c))
    return math.atan2(w.dot(v), w.dot(u))


def frame_pt(c, x, b, f):
    """A point from the grip centre c in the hand frame: x along the grip, b out of the back of the hand, f wrist -> knuckles."""
    p = Vector(c) + (Vector((1, 0, 0)) * x + HB * b + HF * f) * HS
    return (p.x, p.y, p.z)


def box_mesh(name, c, half, axes):
    """A box from a centre and three (unit axis, half size) pairs, for a subdivision-rounded palm."""
    (ax, hx), (ay, hy), (az, hz) = zip(axes, half)
    vs = [tuple(Vector(c) + ax * hx * sx + ay * hy * sy + az * hz * sz) for sx in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
    f = [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]
    ob = mesh(name, vs, f)
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(ob.data)
    bm.free()
    m = ob.modifiers.new('round', 'SUBSURF')
    m.levels = m.render_levels = 2
    return ob


def sleeve_and_fist():
    """The gloved right hand closed over the lantern's wooden grip (back of the hand up toward the camera, four fingers over
    the far side and curled under, the thumb wrapped round the near side), the flared gauntlet, and the coat sleeve."""
    d, u, v = arm_frame()
    c = (0.0, L_IN_ROOT.y + BAIL_TOP, 0.0)       # the grip's centre in the root frame (the grip runs along x)
    R0 = 0.011 / HS + 0.0092                      # finger centre line round the grip (in hand units, scaled by HS)
    # palm and back of the hand: a rounded block behind the knuckles
    T(box_mesh(n('palm'), frame_pt(c, 0.002, 0.012, -0.03), tuple(h * HS for h in (0.05, 0.022, 0.044)), (Vector((1, 0, 0)), HB, HF)), 'arm', GLOVE, smooth=True)
    # four fingers: base inside the palm, a proud knuckle on top, then round the grip
    for i, (x, rr, end) in enumerate(((-0.028, 0.0098, 1.3), (-0.0095, 0.0101, 1.34), (0.0095, 0.0097, 1.3), (0.027, 0.0088, 1.22))):
        pts, rad = [frame_pt(c, x, 0.016, -0.03)], [rr * 1.05]
        for k in range(9):
            th = -0.55 + (end * math.pi + 0.55) * k / 8
            r = R0 + 0.004 * max(0.0, 1 - k / 3)
            pts.append(frame_pt(c, x * (1 - 0.06 * k / 8), math.cos(th) * r, math.sin(th) * r))
            rad.append(rr * (1.08 if k in (1, 4, 6) else 1.0) * (1 - 0.18 * k / 8))
        rad[-1] *= 0.75
        T(tube(n(f'finger{i}'), pts, [r_ * HS for r_ in rad], sides=8), 'arm', GLOVE, smooth=True)
    # the thumb: from the palm's near corner round the near side of the grip, tip resting on the index finger
    tp = [frame_pt(c, -0.04, 0.008, -0.04), frame_pt(c, -0.042, -0.006, -0.028), frame_pt(c, -0.036, -0.018, -0.016),
          frame_pt(c, -0.026, -0.024, -0.004), frame_pt(c, -0.017, -0.024, 0.006)]
    T(tube(n('thumb'), tp, [r_ * HS for r_ in (0.0125, 0.0118, 0.0105, 0.0095, 0.0068)], sides=8), 'arm', GLOVE, smooth=True)
    # glove seams: across the knuckles and down the back
    T(tube(n('seam'), [frame_pt(c, -0.04, 0.0335, -0.02), frame_pt(c, 0.0, 0.035, -0.022), frame_pt(c, 0.036, 0.033, -0.02)], [0.0016] * 3, sides=3), 'arm', H(0x120c08))
    T(tube(n('seam2'), [frame_pt(c, 0.004, 0.0345, -0.03), frame_pt(c, 0.006, 0.03, -0.062)], [0.0014] * 2, sides=3), 'arm', H(0x120c08))
    # the gauntlet: from inside the palm to the wrist, then flaring along the forearm
    w = Vector(frame_pt(c, 0.004, 0.008, -0.068))
    g = [Vector(frame_pt(c, 0.004, 0.01, -0.045)), w, w + d * 0.03, w + d * 0.06]
    T(tube(n('gauntlet'), [tuple(p) for p in g], [0.034, 0.034, 0.037, 0.04], sides=14), 'arm', GLOVE, smooth=True)
    T(tube(n('gstrap'), [around(-0.025 - CUFF_S, 0.0328, TAU * k / 16) for k in range(17)], [0.0032] * 17, sides=4, cap=False), 'arm', H(0x120c08))
    # the coat sleeve: tapering up to the elbow, soft folds (radius and a little sideways drift per ring), off the screen
    S = [0.05 + 0.034 * i for i in range(15)]
    pts, R = [], []
    for i, s_ in enumerate(S):
        k = s_ / S[-1]
        fold = 0.07 * math.sin(i * 2.1) * (0.4 + k)
        drift = (u * math.sin(i * 1.3) + v * math.cos(i * 1.7)) * 0.003 * (0.3 + k)
        pts.append(tuple(w + d * s_ + drift))
        R.append((0.037 + 0.019 * k) * (1 + fold))
    T(tube(n('sleeve'), pts, R, sides=16, twist=0.05), 'arm', COAT, smooth=True)
    # a seam line down the outside of the sleeve
    f = facing()
    T(tube(n('sseam'), [around(s_ - CUFF_S, R[i] + 0.0006, f + 1.6 + 0.05 * i) for i, s_ in enumerate(S[1:], 1)], [0.0013] * (len(S) - 1), sides=3, cap=False), 'arm', H(0x0b1011))


def cuff_lamplighter():
    f = facing()
    T(tube(n('cuff'), [around(s, 0, 0) for s in (0.062, 0.075, 0.098, 0.104)], [0.039, 0.043, 0.045, 0.041], sides=14), 'arm', H(0x6b4a22), smooth=True)
    ring(n('cuffedge'), 0.063, 0.04, 0.0028, BRASSD, sides=4)
    for i, ph in enumerate((f - 0.45, f + 0.45)):
        T(prim(n(f'btn{i}'), 'ball', at=around(0.088, 0.046, ph), u=8, v=6, r=0.005), 'arm', BRASS, smooth=True)


def cuff_keeper():
    f = facing()
    cols = [H(0x8a7c66), H(0x6e6250), H(0x8a7c66), H(0x7a6c58)]
    for i, s in enumerate((0.064, 0.077, 0.09, 0.102)):
        ring(n(f'wrap{i}'), s, 0.041 + 0.001 * i, 0.0065, cols[i], tilt=0.006 * (1 if i % 2 else -1), sides=4)
    # a loose end of bandage hanging off the wrist
    a = around(0.07, 0.04, f + 2.2)
    T(tube(n('tail'), [a, (a[0] + 0.004, a[1] - 0.02, a[2] + 0.004), (a[0] + 0.01, a[1] - 0.035, a[2] + 0.002)], [0.005, 0.0045, 0.003], sides=3, squash=0.35),
      'arm', H(0x8a7c66))


def cuff_arcwright():
    f = facing()
    T(tube(n('bracer'), [around(s, 0, 0) for s in (0.06, 0.068, 0.11, 0.116)], [0.037, 0.041, 0.042, 0.038], sides=14), 'arm', COPPER, smooth=True)
    ring(n('bandA'), 0.074, 0.0425, 0.003, BRASSD)
    ring(n('bandB'), 0.104, 0.043, 0.003, BRASSD)
    ring(n('glow'), 0.089, 0.0435, 0.0026, H(0x8fd8ff), sides=4)
    MADE[-1]['kind'] = 'emit'
    for i in range(4):
        T(prim(n(f'rivet{i}'), 'ball', at=around(0.081 if i % 2 else 0.097, 0.0435, f + (i - 1.5) * 0.5), u=6, v=4, r=0.0032), 'arm', BRASS)
    cab = [around(0.11 + 0.025 * i, 0.047 + 0.002 * i, f + 1.4 + 0.5 * i) for i in range(9)]
    T(tube(n('cable'), cab, [0.0038] * 9, sides=5), 'arm', H(0x2a1a10), smooth=True)


def cuff_tinkerer():
    f = facing()
    T(tube(n('bracer'), [around(s, 0, 0) for s in (0.06, 0.066, 0.118, 0.124)], [0.036, 0.04, 0.041, 0.037], sides=14), 'arm', H(0x3a2a1a), smooth=True)
    for s in (0.074, 0.106):
        ring(n(f'strap{s}'), s, 0.0415, 0.0035, H(0x1e140c))
        T(prim(n(f'buckle{s}'), 'box', at=around(s, 0.044, f - 1.0), s=(0.009, 0.009, 0.009)), 'arm', BRASS)
    # the wrist gadget: a little copper box with a dial
    c = around(0.09, 0.047, f)
    d, u, v = arm_frame()
    nrm = (u * math.cos(f) + v * math.sin(f)).normalized()
    box = prim(n('gadget'), 'box', at=c, s=(0.024, 0.012, 0.03))
    box.rotation_mode = 'QUATERNION'
    box.rotation_quaternion = V(nrm).to_track_quat('Z', 'Y') @ box.rotation_quaternion
    T(box, 'arm', COPPER)
    dc = Vector(c) + nrm * 0.0065
    dial = prim(n('dial'), 'cyl', at=tuple(dc), seg=12, r1=0.008, r2=0.008, h=0.002)
    dial.rotation_mode = 'QUATERNION'
    dial.rotation_quaternion = V(nrm).to_track_quat('Z', 'Y') @ dial.rotation_quaternion
    T(dial, 'arm', FACE, kind='emit')


# ---------------------------------------------------------------------------------------------- bake
def shade(kind, col, p, nrm, lamp):
    """Vertex colour for the unlit viewmodel material."""
    c = Vector(col)
    if kind == 'emit':
        return c
    to = lamp - p
    dist = to.length
    near = max(0.0, 1 - dist / 0.11)
    if kind == 'glass':
        g = 0.32 + 0.68 * max(0.0, 1 - dist / 0.125) ** 1.2
        return Vector((g, g, g))
    if kind == 'inner':
        return c * (0.45 + 1.1 * near)
    if kind == 'flame':
        return c
    dif = max(0.0, nrm.dot(KEY))
    bounce = max(0.0, nrm.dot(to.normalized())) * max(0.0, 1 - dist / 0.16) ** 1.5
    # (the lantern's own glow is added live by the rim-light shader now; a little stays baked for the hidden faces)
    out = c * (0.5 + 0.55 * dif) + Vector((0.55, 0.32, 0.12)) * bounce * 0.15
    return Vector((min(1, out.x), min(1, out.y), min(1, out.z)))


def bake_part(objs, origin, lamp, normals=False):
    pos, col, nrm = bytearray(), bytearray(), bytearray()
    tris = 0
    dg = bpy.context.evaluated_depsgraph_get()
    for ob in sorted(objs, key=lambda o: o.name):
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        W = ev.matrix_world
        N3 = W.to_3x3().inverted().transposed()
        cn = me.corner_normals
        flip = -1 if ob.get('inward') else 1
        for lt in me.loop_triangles:
            fn = (N3 @ lt.normal).normalized() * flip
            loops = list(lt.loops)
            if flip < 0:
                loops.reverse()
            for li in loops:
                v = Vector(G(W @ me.vertices[me.loops[li].vertex_index].co))
                nn = (N3 @ cn[li].vector).normalized() * flip if ob['smooth'] else fn
                nn = Vector(G(nn))
                c = shade(ob['kind'], ob['col'], v, nn, lamp)
                q = v - origin
                pos += struct.pack('<3h', *(int(round(a * 10000)) for a in q))
                col += bytes(max(0, min(255, round(x * 255))) for x in c)
                if normals:
                    nrm += struct.pack('<3b', *(int(round(max(-1, min(1, a)) * 127)) for a in nn))
            tris += 1
        ev.to_mesh_clear()
    b64 = lambda b: base64.b64encode(bytes(b)).decode('ascii')
    out = {'tris': tris, 'pos': b64(pos), 'col': b64(col)}
    if normals:
        out['nrm'] = b64(nrm)
    return out


BUILD = {'keeper': (keeper, cuff_keeper), 'lamplighter': (lamplighter, cuff_lamplighter),
         'arcwright': (arcwright, cuff_arcwright), 'tinkerer': (tinkerer, cuff_tinkerer)}


def build(web):
    global P, MADE
    reset()
    out = {}
    root = bpy.context.scene.collection
    for cls in CLASSES:
        P, MADE = cls[:4], []
        lantern, cuff = BUILD[cls]
        info = lantern()
        n0 = len(MADE)
        sleeve_and_fist()
        cuff()
        bpy.context.view_layer.update()
        turn = Matrix.Rotation(VM_YAW, 4, 'Z')      # game y = Blender z
        for ob in MADE[n0:]:
            ob.matrix_world = turn @ ob.matrix_world
        info['yaw'] = VM_YAW
        coll = bpy.data.collections.new(cls)
        root.children.link(coll)
        for ob in MADE:
            for c in ob.users_collection:
                c.objects.unlink(ob)
            coll.objects.link(ob)
        bpy.context.view_layer.update()
        haloC = Vector((0, info['haloY'], 0))
        parts = {}
        for part in ('body', 'glass', 'flame', 'gear', 'spark', 'arm'):
            objs = [o for o in MADE if o['part'] == part]
            if not objs:
                continue
            origin = Vector((0, 0, 0))   # flame, gear and spark are authored round their own origins
            lamp = haloC + L_IN_ROOT if part == 'arm' else haloC
            if part == 'flame' and cls != 'arcwright':
                lamp = Vector(info['flameAt'])
            parts[part] = bake_part(objs, origin, lamp, normals=part in ('body', 'arm', 'gear'))
        # the flame mesh was authored at its origin: move it into place in the .blend for viewing
        for o in MADE:
            if o['part'] == 'flame':
                o.location = V(info['flameAt'])
            if o['part'] == 'gear':
                o.location += V(info['gearAt'])
            if o['part'] == 'spark':
                o.location += V(info['sparkAt'])
        info.update(parts)
        out[cls] = info
        per = sorted(((o.name, tri_count(o)) for o in MADE), key=lambda t: -t[1])[:8]
        log('  top:', ', '.join(f'{a}={b}' for a, b in per))
        log(cls, ' '.join(f'{k}={v["tris"]}' for k, v in parts.items()), 'total', sum(v['tris'] for v in parts.values()))
    path = os.path.join(web, 'web', 'src', 'view', 'models', 'viewmodelMesh.js')
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('// GENERATED by probe/tools/models/blender/viewmodel.py (python probe/tools/models/blender/run.py viewmodel). Do not edit.\n')
        f.write('// The first-person lanterns, fists and sleeves per class: positions int16 at 0.1 mm, colours u8 rgb (shading baked in), normals int8 (body, arm, gear: for the live rim light).\n')
        f.write('export default {\n')
        for cls, info in out.items():
            f.write(f'  {cls}: {{\n')
            for k, v in info.items():
                if isinstance(v, dict):
                    f.write(f"    {k}: {{ " + ', '.join(f"{kk}: '{vv}'" if isinstance(vv, str) else f'{kk}: {vv}' for kk, vv in v.items()) + ' },\n')
                elif isinstance(v, tuple):
                    f.write(f"    {k}: [{', '.join(f'{x:.4f}' for x in v)}],\n")
                else:
                    f.write(f'    {k}: {v},\n')
            f.write('  },\n')
        f.write('};\n')
    art = os.path.join(web, 'art')
    os.makedirs(art, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(art, 'viewmodel.blend'))


if __name__ == '__main__':
    run(build, sys.argv[sys.argv.index('--') + 1:])
