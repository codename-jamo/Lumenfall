# The four lamplighter classes (docs/MODELS_BRAINSTORM.md §2): a shared greatcoat body (split tails, double-breasted
# front with lit buttons, turned-up collar, gloves, boots) plus each class's silhouette, gear and lantern.
#
#   python probe/tools/models/blender/run.py avatars
# writes probe/web/src/view/models/avatarMesh.js ({ keeper, lamplighter, arcwright, tinkerer }) and probe/art/avatars.blend
# (one collection per class). Bone names and pivots must match baseBody() / GEAR in avatarModels.js, and HAND / LAMP_C
# below must match the constants there (the animation hangs the lantern from HAND and aims the beam from LAMP_C).
# The Murk's guttering tendrils stay in code (they are an effect, the same for every class).
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from lib import tube, prim, loft, ribbon, strip, wrap, hit, tag, bake, js_entry, run, log, reset

H = lambda h: ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)
COAT, COAT2, LEATHER, BOOT, TROUSER, SKIN = H(0x1d1611), H(0x2a2018), H(0x140e0a), H(0x0e0a08), H(0x17120f), H(0x4a3426)
GLOVE, BRASS, BRASSD, IRON, COPPER, HAIR = H(0x241812), H(0x6a4a20), H(0x34230f), H(0x1c1b1a), H(0x7a3a1c), H(0x1a120c)
APRON = H(0x4a2e1a)
WHITE = (1, 1, 1)
TRIM, GLASS, GLOW2 = 2, 1, 3
BONES = ['root', 'hips', 'chest', 'head', 'armR', 'foreR', 'armL', 'legL', 'shinL', 'legR', 'shinR', 'tailL', 'tailR', 'lamp', 'tendril', 'gear']
HAND = (0.27, 0.86, 0.02)
LAMP_C = (0.27, 0.69, 0.02)
CLASSES = ['keeper', 'lamplighter', 'arcwright', 'tinkerer']
TAU = math.tau

P = ''          # name prefix of the class being built
MADE = []       # objects of the class being built


def T(ob, bone, col, glow=0.0, flat=True, jit=0.0, wob=None):
    MADE.append(ob)
    return tag(ob, bone, col, glow=glow, flat=flat, jit=jit, wob=wob)


def n(s):
    return f'{P}_{s}'


def arc_pts(c, r, a0, a1, k, plane='xy'):
    """Points on a circular arc around c (plane 'xy': x right, y up; 'zy': z forward, y up; 'xz': flat)."""
    out = []
    for i in range(k + 1):
        a = a0 + (a1 - a0) * i / k
        ca, sa = math.cos(a) * r, math.sin(a) * r
        if plane == 'xy':
            out.append((c[0] + ca, c[1] + sa, c[2]))
        elif plane == 'zy':
            out.append((c[0], c[1] + sa, c[2] + ca))
        else:
            out.append((c[0] + sa, c[1], c[2] + ca))
    return out


def on_front(target, x, y, out=0.0):
    """The point on target's front surface at (x, y), pushed out along +z."""
    h = hit(target, (x, y, 1.0), (0, 0, -1))
    return (x, y, (h[0][2] if h else 0.2) + out)


# ---------------------------------------------------------------------------------------------- shared body
def base_body():
    # legs: trousers on thigh and shin, boots with a toe, a heel and a turned-down cuff
    for s, leg, shin in ((-1, 'legL', 'shinL'), (1, 'legR', 'shinR')):
        x = 0.1 * s
        T(tube(n(f'thigh{leg}'), [(x, 0.93, 0), (x, 0.72, 0.012), (x, 0.5, 0.01)], [0.088, 0.078, 0.064], sides=7, cap=False), leg, TROUSER, jit=0.05)
        T(tube(n(f'shin{leg}'), [(x, 0.52, 0.01), (x, 0.34, -0.006), (x, 0.24, 0)], [0.064, 0.06, 0.056], sides=7, cap=False), shin, TROUSER, jit=0.05)
        T(tube(n(f'boot{leg}'), [(x, 0.31, 0), (x, 0.2, -0.004), (x, 0.08, -0.01)], [0.072, 0.066, 0.064], sides=7), shin, BOOT)
        T(tube(n(f'cuff{leg}'), [(x, 0.3, 0), (x, 0.26, 0)], [0.078, 0.077], sides=7, cap=False), shin, LEATHER)
        T(tube(n(f'foot{leg}'), [(x, 0.07, -0.06), (x, 0.07, 0.05), (x, 0.055, 0.15), (x, 0.04, 0.175)], [0.064, 0.06, 0.044, 0.02], sides=6, squash=0.72), shin, BOOT)
        T(prim(n(f'sole{leg}'), 'box', at=(x, 0.014, 0.045), s=(0.118, 0.028, 0.27)), shin, LEATHER)
        T(prim(n(f'heel{leg}'), 'box', at=(x, 0.035, -0.055), s=(0.1, 0.04, 0.07)), shin, LEATHER)

    # coat skirt: flared, pleated, open at the back where the two split tails hang
    T(loft(n('skirt'), [(0.48, 0.3, 0.28, 0.02), (0.62, 0.27, 0.25, 0.015), (0.8, 0.235, 0.215, 0.01), (0.99, 0.205, 0.19, 0.0)],
           sides=14, arc=(-2.05, 2.05), folds=7, depth=0.05), 'hips', COAT, jit=0.06)
    # the front edges of the coat skirt part a little: a darker facing on each side
    for s in (-1, 1):
        T(strip(n(f'facing{s}'), [(0.035 * s, 0.98, 0.3), (0.05 * s, 0.75, 0.3), (0.06 * s, 0.5, 0.3)], 0.03, 0.04), 'hips', COAT2)
    for s, tail in ((-1, 'tailL'), (1, 'tailR')):
        top = (0.095 * s, 0.95, -0.185)
        out = (0.35 * s, 0, -0.94)
        T(ribbon(n(f'tail{tail}'), top, out, 0.52, 0.19, 0.15, segs=4, bend=0.07), tail, COAT, wob=(0.95, 0.5, 0.35))
    # belt and buckle
    T(prim(n('belt'), 'cyl', at=(0, 0.975, 0), seg=12, r1=0.21, r2=0.21, h=0.055, cap=False), 'hips', LEATHER)
    T(prim(n('buckle'), 'box', at=(0, 0.975, 0.21), s=(0.065, 0.05, 0.02)), 'hips', WHITE, glow=TRIM)

    # torso: a cut-in waist, a full chest and square shoulders
    torso = T(loft(n('torso'), [(0.95, 0.205, 0.185, 0.0), (1.1, 0.222, 0.19, 0.005), (1.28, 0.25, 0.195, 0.012), (1.4, 0.245, 0.18, 0.0),
                                (1.46, 0.19, 0.14, -0.01), (1.5, 0.09, 0.08, -0.01)], sides=12, cap_top=True), 'chest', COAT, jit=0.05)
    # lapels shrink-wrapped onto the chest, two rows of lit buttons (double-breasted)
    for s in (-1, 1):
        lap = T(strip(n(f'lapel{s}'), [(0.015 * s, 1.1, 0.35), (0.07 * s, 1.28, 0.35), (0.13 * s, 1.43, 0.35)], 0.025, 0.1), 'chest', COAT2)
        wrap(lap, torso, 0.008)
        for i in range(3):
            y = 1.13 + i * 0.085
            p = on_front(torso, 0.075 * s, y, 0.012)
            T(prim(n(f'btn{s}{i}'), 'box', at=p, rot=(0, 0, math.pi / 4), s=(0.022, 0.022, 0.016)), 'chest', WHITE, glow=TRIM)
    # turned-up collar, open at the throat
    T(loft(n('collar'), [(1.44, 0.135, 0.12, -0.01), (1.52, 0.135, 0.125, -0.015), (1.6, 0.155, 0.145, -0.025)], sides=12, arc=(0.6, TAU - 0.6)), 'chest', COAT2)

    # head: neck, an egg of a head with a nose, ears and a jaw
    T(tube(n('neck'), [(0, 1.46, 0), (0, 1.56, 0.01)], [0.05, 0.048], sides=6, cap=False), 'head', SKIN)
    T(loft(n('head'), [(1.5, 0.055, 0.06, 0.012), (1.535, 0.085, 0.095, 0.018), (1.6, 0.1, 0.112, 0.012), (1.66, 0.098, 0.106, 0.004),
                       (1.705, 0.07, 0.076, -0.004), (1.722, 0.02, 0.022, -0.008)], sides=10, cap_top=True), 'head', SKIN, jit=0.04)
    T(tube(n('nose'), [(0, 1.615, 0.118), (0, 1.585, 0.14)], [0.014, 0.004], sides=4), 'head', SKIN)
    for s in (-1, 1):
        T(prim(n(f'ear{s}'), 'box', at=(0.1 * s, 1.6, 0.0), rot=(0, 0.3 * s, 0), s=(0.02, 0.045, 0.03)), 'head', SKIN)

    # right arm (two bones, carries the lantern): sleeve, turned-back cuff with a lit band, gloved fist
    T(tube(n('upperR'), [(0.235, 1.43, 0), (0.25, 1.27, 0.0), (0.258, 1.12, 0.0)], [0.07, 0.062, 0.056], sides=7, cap=False), 'armR', COAT, jit=0.05)
    T(tube(n('foreR'), [(0.258, 1.14, 0), (0.262, 1.02, 0.006), (0.265, 0.95, 0.01)], [0.057, 0.053, 0.05], sides=7, cap=False), 'foreR', COAT, jit=0.05)
    T(tube(n('cuffR'), [(0.265, 0.975, 0.01), (0.266, 0.925, 0.012)], [0.064, 0.066], sides=7, cap=False), 'foreR', COAT2)
    T(prim(n('cuffbandR'), 'cyl', at=(0.266, 0.94, 0.012), seg=7, r1=0.068, r2=0.068, h=0.016, cap=False), 'foreR', WHITE, glow=TRIM)
    T(tube(n('gloveR'), [(0.266, 0.93, 0.012), (0.268, 0.87, 0.018), (0.27, 0.82, 0.025)], [0.044, 0.05, 0.034], sides=6, squash=0.78), 'foreR', GLOVE)
    T(tube(n('thumbR'), [(0.245, 0.89, 0.04), (0.248, 0.85, 0.058)], [0.016, 0.012], sides=4), 'foreR', GLOVE)
    # left arm (one bone)
    T(tube(n('upperL'), [(-0.235, 1.43, 0), (-0.25, 1.27, 0.0), (-0.258, 1.12, 0.0), (-0.262, 1.0, 0.006), (-0.265, 0.95, 0.01)],
           [0.07, 0.062, 0.056, 0.053, 0.05], sides=7, cap=False), 'armL', COAT, jit=0.05)
    T(tube(n('cuffL'), [(-0.265, 0.975, 0.01), (-0.266, 0.925, 0.012)], [0.064, 0.066], sides=7, cap=False), 'armL', COAT2)
    T(tube(n('gloveL'), [(-0.266, 0.93, 0.012), (-0.268, 0.87, 0.018), (-0.27, 0.82, 0.025)], [0.044, 0.05, 0.034], sides=6, squash=0.78), 'armL', GLOVE)
    T(tube(n('thumbL'), [(-0.245, 0.89, 0.04), (-0.248, 0.85, 0.058)], [0.016, 0.012], sides=4), 'armL', GLOVE)

    # lantern bail: an arch from the lantern's top up into the right fist
    hx, hy, hz = HAND
    T(tube(n('bail'), arc_pts((hx, hy - 0.06, hz), 0.05, 0, math.pi, 5), [0.007] * 6, sides=3, cap=False), 'lamp', BRASSD)
    return torso


def spectacles(head_y=1.615, z=0.122, r=0.026, gap=0.046, rim=0.009, col=BRASSD, rims=True, arms=True, lens_glow=TRIM):
    for s in (-1, 1):
        if rims:
            T(prim(n(f'rim{s}'), 'cyl', at=(gap * s, head_y, z - 0.003), rot=(math.pi / 2, 0, 0), seg=7, r1=r + rim, r2=r + rim, h=0.016, cap=False), 'head', col)
        T(prim(n(f'lens{s}'), 'cyl', at=(gap * s, head_y, z), rot=(math.pi / 2, 0, 0), seg=7, r1=r, r2=r, h=0.012), 'head', WHITE, glow=lens_glow)
        if arms:
            T(tube(n(f'arm{s}'), [((gap + r) * s, head_y + 0.004, z - 0.01), (0.1 * s, head_y + 0.01, 0.0)], [0.004, 0.004], sides=3), 'head', col)
    T(tube(n('bridge'), [(-(gap - r), head_y + 0.006, z + 0.002), (0, head_y + 0.012, z + 0.006), (gap - r, head_y + 0.006, z + 0.002)], [0.004] * 3, sides=3), 'head', col)


# ---------------------------------------------------------------------------------------------- classes
def keeper(torso):
    # rounded hood, open at the face, with a lit trim along the opening
    rings = [(1.49, 0.15, 0.15, -0.012), (1.6, 0.162, 0.168, -0.016), (1.7, 0.148, 0.155, -0.028), (1.775, 0.095, 0.105, -0.045), (1.805, 0.025, 0.03, -0.06)]
    T(loft(n('hood'), rings, sides=12, arc=(0.72, TAU - 0.72), cap_top=True), 'head', COAT2, jit=0.04)
    edge = []
    for s, sel in ((-1, rings), (1, rings[::-1])):
        a = -0.72 if s < 0 else 0.72
        for (y, rx, rz, zo) in sel[:-1]:
            edge.append((math.sin(a) * rx * 1.02, y, zo + math.cos(a) * rz * 1.02))
    T(tube(n('hoodtrim'), edge, [0.012] * len(edge), sides=4, cap=False), 'head', WHITE, glow=TRIM)
    # bell cape to the elbows, clasped at the throat with a lit brooch; a lit band along its hem
    cape = [(1.06, 0.5, 0.47, -0.01), (1.2, 0.43, 0.4, -0.01), (1.36, 0.31, 0.28, -0.01), (1.47, 0.165, 0.145, -0.01)]
    T(loft(n('cape'), cape, sides=16, arc=(0.3, TAU - 0.3), folds=8, depth=0.05), 'chest', COAT, jit=0.06)
    y, rx, rz, zo = cape[0]
    hem = [(math.sin(a) * rx * (1 + 0.05 * math.cos(a * 8)), y, zo + math.cos(a) * rz * (1 + 0.05 * math.cos(a * 8)))
           for a in [0.3 + (TAU - 0.6) * i / 11 for i in range(12)]]
    T(tube(n('capehem'), hem, [0.011] * len(hem), sides=3, cap=False), 'chest', WHITE, glow=TRIM)
    T(prim(n('brooch'), 'ico', at=(0, 1.44, 0.17), sub=0, r=0.03), 'chest', WHITE, glow=TRIM)
    spectacles(r=0.026, gap=0.045, col=BRASS, arms=False)
    # bandolier from the right shoulder to the left hip with three glowing vials; a satchel on the left hip
    strap = T(strip(n('strap'), [(0.2, 1.46, 0.4), (0.05, 1.27, 0.4), (-0.12, 1.08, 0.4), (-0.2, 0.97, 0.4)], 0.045, 0.045), 'chest', LEATHER)
    wrap(strap, torso, 0.01)
    for i, t in enumerate((0.25, 0.45, 0.65)):
        x = 0.2 - 0.4 * t
        yy = 1.46 - 0.49 * t
        p = on_front(torso, x, yy, 0.03)
        T(prim(n(f'vial{i}'), 'cyl', at=p, rot=(0, 0, 0.7), seg=6, r1=0.02, r2=0.02, h=0.075), 'chest', WHITE, glow=GLOW2)
        T(prim(n(f'cork{i}'), 'cyl', at=(p[0] + 0.03, p[1] + 0.027, p[2]), rot=(0, 0, 0.7), seg=4, r1=0.012, r2=0.012, h=0.025), 'chest', LEATHER)
    T(prim(n('satchel'), 'box', at=(-0.27, 0.86, 0.06), rot=(0, -0.25, 0), s=(0.17, 0.17, 0.09)), 'hips', LEATHER)
    T(prim(n('flap'), 'box', at=(-0.272, 0.92, 0.075), rot=(0.15, -0.25, 0), s=(0.18, 0.08, 0.1)), 'hips', COAT2)
    T(prim(n('clasp'), 'box', at=(-0.26, 0.895, 0.13), rot=(0, -0.25, 0), s=(0.03, 0.03, 0.012)), 'hips', BRASS)
    # scarf tail in a dyed class colour, blowing behind
    sc = tuple(c * 0.38 for c in H(0xff9f6b))
    T(ribbon(n('scarf'), (-0.08, 1.5, -0.14), (-0.25, 0.0, -0.97), 0.55, 0.11, 0.06, segs=4, bend=0.12, twist=0.3), 'chest', sc, wob=(1.5, 0.55, 0.8))
    # the hearth globe: squat round glass, brass cap and foot, a band, a chimney
    x, y, z = LAMP_C
    T(prim(n('globe'), 'ball', at=LAMP_C, s=(1, 0.86, 1), u=9, v=6, r=0.115), 'lamp', WHITE, glow=GLASS, flat=False)
    T(prim(n('gcap'), 'cyl', at=(x, y + 0.105, z), seg=10, r1=0.088, r2=0.05, h=0.045), 'lamp', BRASS)
    T(prim(n('gchim'), 'cyl', at=(x, y + 0.14, z), seg=6, r1=0.022, r2=0.026, h=0.04), 'lamp', BRASSD)
    T(prim(n('gfoot'), 'cyl', at=(x, y - 0.105, z), seg=10, r1=0.06, r2=0.088, h=0.045), 'lamp', BRASS)
    T(prim(n('gband'), 'torus', at=LAMP_C, rot=(0, 0, math.pi / 2), R=0.116, r=0.008, ms=9, ns=3), 'lamp', BRASSD)
    # gear: the oil flask in the left hand (shown while casting)
    gx, gy, gz = -0.265, 0.8, 0.07
    T(loft(n('flask'), [(gy - 0.05, 0.028, 0.028, gz, gx), (gy - 0.01, 0.042, 0.042, gz, gx), (gy + 0.035, 0.03, 0.03, gz, gx), (gy + 0.06, 0.013, 0.013, gz, gx),
                        (gy + 0.08, 0.013, 0.013, gz, gx)], sides=7, cap_top=True), 'gear', WHITE, glow=GLOW2)
    T(prim(n('fcork'), 'cyl', at=(gx, gy + 0.09, gz), seg=5, r1=0.016, r2=0.016, h=0.03), 'gear', BRASS)


def lamplighter(torso):
    # stovepipe hat: a curled oval brim, a slightly flared crown, a lit band
    T(loft(n('brim'), [(1.718, 0.21, 0.19, 0.0), (1.703, 0.195, 0.178, 0.0), (1.706, 0.12, 0.112, 0.0)], sides=14), 'head', LEATHER)
    T(loft(n('crown'), [(1.705, 0.125, 0.117, 0), (1.76, 0.122, 0.114, 0), (1.94, 0.13, 0.122, 0), (2.03, 0.136, 0.128, 0)], sides=12, cap_top=True), 'head', LEATHER, jit=0.05)
    T(prim(n('hatband'), 'cyl', at=(0, 1.74, 0), seg=12, r1=0.126, r2=0.125, h=0.04, cap=False, s=(1.0, 1, 0.94)), 'head', WHITE, glow=TRIM)
    # brass driving goggles under the brim, a strap round the head
    spectacles(head_y=1.62, r=0.031, gap=0.05, rim=0.011, col=BRASSD)
    T(prim(n('gstrap'), 'cyl', at=(0, 1.625, 0.0), seg=10, r1=0.104, r2=0.104, h=0.018, cap=False, s=(1, 1, 1.06)), 'head', LEATHER)
    # mutton-chop whiskers
    for s in (-1, 1):
        T(prim(n(f'chop{s}'), 'box', at=(0.088 * s, 1.56, 0.04), rot=(0.1, 0.35 * s, 0), s=(0.03, 0.08, 0.06)), 'head', HAIR, jit=0.1)
    # oil can on the belt with a long spout
    T(loft(n('can'), [(0.8, 0.05, 0.05, -0.1, 0.22), (0.9, 0.055, 0.055, -0.1, 0.22), (0.93, 0.03, 0.03, -0.1, 0.22)], sides=7, cap_top=True), 'hips', BRASS)
    T(tube(n('spout'), [(0.24, 0.92, -0.08), (0.27, 0.99, -0.03)], [0.012, 0.005], sides=4), 'hips', BRASSD)
    # the 6-pane lantern (matches the viewmodel): glass, pyramid roof with a chimney, base, six struts
    x, y, z = LAMP_C
    T(prim(n('glass'), 'cyl', at=LAMP_C, seg=6, r1=0.062, r2=0.062, h=0.13), 'lamp', WHITE, glow=GLASS)
    T(prim(n('roof'), 'cyl', at=(x, y + 0.095, z), seg=6, r1=0.082, r2=0.02, h=0.06), 'lamp', BRASS)
    T(prim(n('chim'), 'cyl', at=(x, y + 0.14, z), seg=6, r1=0.018, r2=0.024, h=0.035), 'lamp', BRASSD)
    T(prim(n('base'), 'cyl', at=(x, y - 0.085, z), seg=6, r1=0.07, r2=0.082, h=0.04), 'lamp', BRASS)
    for i in range(6):
        a = i / 6 * TAU + math.pi / 6
        T(prim(n(f'strut{i}'), 'box', at=(x + math.cos(a) * 0.063, y, z + math.sin(a) * 0.063), rot=(0, -a, 0), s=(0.01, 0.13, 0.01)), 'lamp', BRASSD)
    # the 2.3 m lighting pole over the left shoulder: ferrule, ladder hook, a wick flame at the tip
    tilt, hx, hy, hz = 0.376, -0.265, 0.84, 0.03
    dy, dz = math.cos(tilt), math.sin(tilt)
    along = lambda t, o=(0, 0): (hx, hy + dy * t + o[0], hz + dz * t + o[1])
    T(tube(n('pole'), [along(-0.15), along(1.0), along(2.12)], [0.016, 0.015, 0.012], sides=5), 'gear', IRON)
    T(tube(n('ferrule'), [along(2.0), along(2.12)], [0.022, 0.022], sides=6), 'gear', BRASS)
    T(tube(n('grip'), [along(0.05), along(0.35)], [0.02, 0.02], sides=5, cap=False), 'gear', LEATHER)
    # hook: out from the pole, then curling back down (in the pole's plane)
    perp = (dz, -dy)   # forward-down, perpendicular to the pole in the y-z plane
    hk = [along(1.92), along(1.98, (perp[0] * 0.07, perp[1] * -0.07)), along(2.08, (perp[0] * 0.1, perp[1] * -0.1)), along(2.15, (perp[0] * 0.07, perp[1] * -0.07)),
          along(2.13, (perp[0] * 0.03, perp[1] * -0.03))]
    T(tube(n('hook'), hk, [0.008] * 5, sides=4), 'gear', BRASSD)
    fx, fy, fz = along(2.2)
    T(loft(n('wick'), [(fy - 0.06, 0.012, 0.012, fz - 0.025, fx), (fy - 0.02, 0.026, 0.026, fz - 0.012, fx), (fy + 0.03, 0.016, 0.016, fz + 0.006, fx),
                       (fy + 0.07, 0.003, 0.003, fz + 0.022, fx)], sides=5, cap_top=True), 'gear', WHITE, glow=GLOW2)


def arcwright(torso):
    # flat cap with a peak; goggles with two glowing lenses on the cap front
    T(loft(n('cap'), [(1.675, 0.128, 0.13, -0.005), (1.715, 0.142, 0.148, 0.005), (1.745, 0.12, 0.128, 0.0), (1.752, 0.05, 0.05, -0.01)], sides=12, cap_top=True), 'head', LEATHER, jit=0.05)
    T(loft(n('peak'), [(1.684, 0.125, 0.128, 0.0), (1.676, 0.14, 0.215, 0.0)], sides=8, arc=(-1.05, 1.05)), 'head', LEATHER)
    T(prim(n('gband'), 'cyl', at=(0, 1.668, -0.002), seg=12, r1=0.131, r2=0.131, h=0.022, cap=False), 'head', IRON)
    for s in (-1, 1):
        T(prim(n(f'gcup{s}'), 'cyl', at=(0.054 * s, 1.672, 0.122), rot=(math.pi / 2 - 0.2, 0, 0), seg=7, r1=0.038, r2=0.034, h=0.03), 'head', IRON)
        T(prim(n(f'glens{s}'), 'cyl', at=(0.054 * s, 1.675, 0.137), rot=(math.pi / 2 - 0.2, 0, 0), seg=7, r1=0.03, r2=0.03, h=0.01), 'head', WHITE, glow=TRIM)
    # a stubbled jaw strap (the goggles' chin strap) keeps the face from reading bare
    T(prim(n('chin'), 'cyl', at=(0, 1.56, 0.03), rot=(-0.45, 0, 0), seg=10, r1=0.094, r2=0.094, h=0.014, cap=False), 'head', IRON)
    # one big layered pauldron on the right shoulder (rides the arm), riveted, with a lit trim
    px = 0.27
    T(loft(n('paul'), [(1.32, 0.155, 0.16, 0, px + 0.02), (1.39, 0.15, 0.155, 0, px), (1.445, 0.105, 0.115, 0, px - 0.01), (1.47, 0.035, 0.04, 0, px - 0.02)], sides=10, cap_top=True), 'armR', BRASSD, jit=0.06)
    T(loft(n('lame'), [(1.24, 0.135, 0.14, 0, px + 0.03), (1.3, 0.15, 0.155, 0, px + 0.025)], sides=10), 'armR', BRASSD)
    T(prim(n('paultrim'), 'torus', at=(px + 0.02, 1.322, 0), R=0.155, r=0.01, ms=8, ns=3), 'armR', WHITE, glow=TRIM)
    for i in range(4):
        a = i / 4 * TAU + 0.4
        T(prim(n(f'rivet{i}'), 'box', at=(px + 0.02 + math.sin(a) * 0.14, 1.37, math.cos(a) * 0.14), s=(0.015, 0.015, 0.015)), 'armR', BRASS)
    # twin battery cylinders on the back, banded, with terminals and an arc crackling between them
    for s in (-1, 1):
        bx = 0.095 * s
        T(prim(n(f'batt{s}'), 'cyl', at=(bx, 1.24, -0.27), seg=8, r1=0.062, r2=0.062, h=0.42), 'chest', COPPER, jit=0.05)
        for yy in (1.08, 1.4):
            T(prim(n(f'bband{s}{yy}'), 'cyl', at=(bx, yy, -0.27), seg=8, r1=0.066, r2=0.066, h=0.025, cap=False), 'chest', BRASSD)
        T(prim(n(f'bcap{s}'), 'cyl', at=(bx, 1.47, -0.27), seg=8, r1=0.05, r2=0.056, h=0.03), 'chest', BRASS)
        T(tube(n(f'term{s}'), [(bx, 1.48, -0.27), (bx, 1.54, -0.27)], [0.008, 0.006], sides=3), 'chest', IRON)
    zz = [(-0.095, 1.545), (-0.05, 1.585), (-0.01, 1.55), (0.03, 1.595), (0.065, 1.56), (0.095, 1.545)]
    T(tube(n('arc'), [(x, y, -0.27) for x, y in zz], [0.008] * len(zz), sides=3), 'chest', WHITE, glow=GLOW2)
    # straps over the shoulders holding the pack, and a rubber cable from the pack to the right shoulder
    for s in (-1, 1):
        st = T(strip(n(f'pstrap{s}'), [(0.11 * s, 1.1, 0.4), (0.12 * s, 1.3, 0.4), (0.13 * s, 1.44, 0.3)], 0.035, 0.035), 'chest', LEATHER)
        wrap(st, torso, 0.01)
    T(tube(n('cable'), [(0.095, 1.47, -0.27), (0.16, 1.5, -0.18), (0.21, 1.46, -0.06), (0.2, 1.4, 0.05)], [0.012] * 4, sides=4), 'chest', IRON)
    # the arc lamp: a copper coil cage around a white-blue core, two posts, a spark, a reflector dish behind
    x, y, z = LAMP_C
    T(prim(n('core'), 'ball', at=LAMP_C, u=7, v=5, r=0.05), 'lamp', WHITE, glow=GLASS, flat=False)
    coil = [(x + math.cos(a) * 0.07, y - 0.065 + 0.13 * i / 21, z + math.sin(a) * 0.07) for i, a in enumerate([j / 7 * TAU for j in range(22)])]
    T(tube(n('coil'), coil, [0.007] * len(coil), sides=3, cap=False), 'lamp', COPPER)
    for i in range(2):
        a = i * math.pi
        T(tube(n(f'post{i}'), [(x + math.cos(a) * 0.075, y - 0.09, z + math.sin(a) * 0.075), (x + math.cos(a) * 0.075, y + 0.09, z + math.sin(a) * 0.075)], [0.007, 0.007], sides=4), 'lamp', BRASSD)
    T(prim(n('spark'), 'ico', at=(x, y + 0.075, z + 0.02), sub=0, r=0.025), 'lamp', WHITE, glow=GLOW2)
    T(prim(n('dish'), 'cyl', at=(x, y, z - 0.1), rot=(math.pi / 2, 0, 0), seg=10, r1=0.15, r2=0.035, h=0.07, cap=False), 'lamp', BRASSD)
    T(prim(n('top'), 'cyl', at=(x, y + 0.1, z), seg=6, r1=0.05, r2=0.04, h=0.04), 'lamp', BRASS)
    T(prim(n('bot'), 'cyl', at=(x, y - 0.1, z), seg=6, r1=0.04, r2=0.05, h=0.03), 'lamp', BRASS)


def tinkerer(torso):
    # bare head: a shock of hair, welding goggles pushed up on the brow
    T(loft(n('hair'), [(1.6, 0.108, 0.118, -0.012), (1.665, 0.104, 0.112, -0.012), (1.71, 0.078, 0.084, -0.015), (1.735, 0.03, 0.03, -0.02)],
           sides=10, arc=(0.95, TAU - 0.95), cap_top=True), 'head', HAIR, jit=0.1)
    for i, (x, zz, a) in enumerate(((-0.04, 0.06, -0.4), (0.0, 0.08, 0.0), (0.045, 0.055, 0.45), (0.02, -0.02, 0.2))):
        T(tube(n(f'tuft{i}'), [(x, 1.7, zz), (x + 0.05 * math.sin(a), 1.765, zz + 0.04)], [0.03, 0.0], sides=4), 'head', HAIR)
    T(prim(n('gstrap'), 'cyl', at=(0, 1.67, -0.005), rot=(-0.25, 0, 0), seg=10, r1=0.112, r2=0.112, h=0.022, cap=False), 'head', LEATHER)
    for s in (-1, 1):
        T(prim(n(f'gcup{s}'), 'cyl', at=(0.055 * s, 1.698, 0.1), rot=(math.pi / 2 - 0.55, 0, 0), seg=7, r1=0.042, r2=0.036, h=0.034), 'head', COPPER)
        T(prim(n(f'glens{s}'), 'cyl', at=(0.055 * s, 1.708, 0.114), rot=(math.pi / 2 - 0.55, 0, 0), seg=7, r1=0.03, r2=0.03, h=0.008), 'head', H(0x5a2a0e))
    # a leather work apron over the coat front: bib on the chest, skirt panel on the hips
    bib = T(strip(n('bib'), [(0, 1.0, 0.4), (0, 1.2, 0.4), (0, 1.38, 0.4)], 0.2, 0.15), 'chest', APRON, jit=0.05)
    wrap(bib, torso, 0.012)
    T(loft(n('apron'), [(0.58, 0.31, 0.3, 0.02), (0.8, 0.25, 0.24, 0.016), (0.99, 0.215, 0.2, 0.006)], sides=6, arc=(-0.75, 0.75)), 'hips', APRON, jit=0.05)
    # backpack frame: two rails, cross bars, the wire spool on a drum, the whip antenna with a copper bead light
    for s in (-1, 1):
        T(tube(n(f'rail{s}'), [(0.16 * s, 0.98, -0.28), (0.165 * s, 1.3, -0.3), (0.16 * s, 1.62, -0.29)], [0.016] * 3, sides=4), 'chest', IRON)
    for yy in (1.02, 1.58):
        T(prim(n(f'bar{yy}'), 'box', at=(0, yy, -0.29), s=(0.35, 0.028, 0.028)), 'chest', IRON)
    T(prim(n('spool'), 'torus', at=(0, 1.32, -0.37), rot=(0, 0, math.pi / 2), R=0.2, r=0.06, ms=12, ns=4), 'chest', COPPER, jit=0.08)
    T(prim(n('drum'), 'cyl', at=(0, 1.32, -0.37), rot=(0, 0, math.pi / 2), seg=8, r1=0.11, r2=0.11, h=0.16), 'chest', BRASSD)
    T(tube(n('antenna'), [(0.15, 1.6, -0.3), (0.152, 1.9, -0.31), (0.16, 2.2, -0.33)], [0.011, 0.008, 0.005], sides=3), 'chest', IRON, wob=(1.6, -0.6, 1.0))
    T(prim(n('bead'), 'ico', at=(0.16, 2.22, -0.33), sub=0, r=0.032), 'chest', WHITE, glow=GLOW2, wob=(9.0, 0.01, 1.0))
    # grabber arm folded over the right shoulder: two segments, joints, a two-finger claw
    j0, j1, j2 = (0.17, 1.58, -0.26), (0.18, 1.68, -0.04), (0.19, 1.56, 0.15)
    T(tube(n('grab1'), [j0, j1], [0.018, 0.016], sides=4), 'chest', BRASSD)
    T(tube(n('grab2'), [j1, j2], [0.016, 0.014], sides=4), 'chest', BRASSD)
    for j in (j0, j1, j2):
        T(prim(n(f'joint{j[2]}'), 'ico', at=j, sub=0, r=0.026), 'chest', BRASS)
    for s in (-1, 1):
        T(tube(n(f'claw{s}'), [j2, (j2[0] + 0.025 * s, j2[1] - 0.05, j2[2] + 0.02), (j2[0] + 0.01 * s, j2[1] - 0.09, j2[2] + 0.01)], [0.01, 0.008, 0.0], sides=3), 'chest', BRASS)
    # tool belt: three pouches and a hanging wrench
    for i in range(3):
        a = -0.85 + i * 0.85
        T(prim(n(f'pouch{i}'), 'box', at=(math.sin(a) * 0.235, 0.9, math.cos(a) * 0.235), rot=(0, a, 0), s=(0.09, 0.1, 0.06)), 'hips', LEATHER)
    T(tube(n('wrench'), [(-0.225, 0.93, -0.06), (-0.235, 0.74, -0.06)], [0.011, 0.011], sides=4), 'hips', IRON)
    T(prim(n('wjaw'), 'torus', at=(-0.237, 0.72, -0.06), rot=(math.pi / 2, 0, 0), R=0.025, r=0.009, ms=6, ns=3), 'hips', IRON)
    # the copper-caged lantern with a gear on its side
    x, y, z = LAMP_C
    T(prim(n('glass'), 'box', at=LAMP_C, s=(0.085, 0.11, 0.085)), 'lamp', WHITE, glow=GLASS)
    T(prim(n('ltop'), 'box', at=(x, y + 0.07, z), s=(0.12, 0.025, 0.12)), 'lamp', COPPER)
    T(prim(n('lroof'), 'cyl', at=(x, y + 0.095, z), seg=4, r1=0.07, r2=0.02, h=0.035, rot=(0, math.pi / 4, 0)), 'lamp', COPPER)
    T(prim(n('lbot'), 'box', at=(x, y - 0.07, z), s=(0.12, 0.03, 0.12)), 'lamp', COPPER)
    for i in range(4):
        a = i / 4 * TAU + math.pi / 4
        T(prim(n(f'bar{i}'), 'box', at=(x + math.cos(a) * 0.07, y, z + math.sin(a) * 0.07), s=(0.012, 0.12, 0.012)), 'lamp', COPPER)
    T(prim(n('gear'), 'cyl', at=(x + 0.066, y, z), rot=(0, 0, math.pi / 2), seg=8, r1=0.045, r2=0.045, h=0.015), 'lamp', BRASS)
    for i in range(8):
        a = i / 8 * TAU
        T(prim(n(f'tooth{i}'), 'box', at=(x + 0.066, y + math.cos(a) * 0.052, z + math.sin(a) * 0.052), rot=(a, 0, 0), s=(0.014, 0.018, 0.016)), 'lamp', BRASS)
    # gear bone: the crank on the left of the pack (spins on casts)
    T(prim(n('crank'), 'box', at=(-0.21, 1.4, -0.37), s=(0.03, 0.2, 0.03)), 'gear', BRASS)
    T(tube(n('handle'), [(-0.21, 1.49, -0.37), (-0.29, 1.49, -0.37)], [0.018, 0.018], sides=5), 'gear', LEATHER)


BUILD = {'keeper': keeper, 'lamplighter': lamplighter, 'arcwright': arcwright, 'tinkerer': tinkerer}


def build(web):
    global P, MADE
    reset()
    entries, total = [], {}
    for cls in CLASSES:
        P, MADE = cls, []
        coll = bpy.data.collections.new(cls)
        bpy.context.scene.collection.children.link(coll)
        torso = base_body()
        BUILD[cls](torso)
        objs = list(MADE)
        for ob in objs:
            for c in ob.users_collection:
                c.objects.unlink(ob)
            coll.objects.link(ob)
        fields, tris, per = bake(BONES, objects=objs)
        by = {}
        for _, b, t in per:
            by[b] = by.get(b, 0) + t
        log(cls, 'tris', tris, dict(sorted(by.items())))
        log('  top', sorted(((t, nm[len(cls) + 1:]) for nm, _, t in per), reverse=True)[:22])
        total[cls] = tris
        entries.append(f'  {cls}: {{\n' + js_entry(BONES, {}, fields, tris, indent='    ') + '  },\n')
    out = os.path.join(web, 'web', 'src', 'view', 'models', 'avatarMesh.js')
    with open(out, 'w', encoding='utf-8', newline='\n') as f:
        f.write(f'// GENERATED by probe/tools/models/blender/avatars.py (Blender {bpy.app.version_string}). Do not edit by hand:\n'
                '// change the script and run `python probe/tools/models/blender/run.py avatars`. Source: probe/art/avatars.blend.\n'
                '// One baked body per class, decoded by RigBuilder.baked() (rig.js): pos int16 mm, nrm int8, col u8 rgb, glow u8 (aGlow*10), bone u8.\n'
                'export default {\n')
        f.write(''.join(entries))
        f.write('};\n')
    log('wrote', out, total)
    art = os.path.join(web, 'art', 'avatars.blend')
    bpy.ops.wm.save_as_mainfile(filepath=art)


if __name__ == '__main__':
    run(build, sys.argv[sys.argv.index('--') + 1:])
