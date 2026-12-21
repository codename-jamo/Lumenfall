# Shared helpers for the Blender model scripts (run inside Blender by run.py).
#
# Author in the GAME's space (three.js: +Y up, the creature faces +Z, metres); V() converts to Blender's (+Z up,
# faces -Y). Every part is its own object carrying custom properties:
#   bone  (str)   the rig bone it rides (rigid, see probe/web/src/view/models/rig.js)
#   col   (rgb)   vertex colour, linear 0..1 like the game's BODY constants
#   glow  (float) aGlow code (0 body, 1 main glow, ...; see shaders.js)
#   flat  (bool)  faceted normals (coal, bone) instead of smooth (limbs)
#   jit   (float) per-triangle colour jitter (a coal-like grain under the rim light)
# export_js() bakes every part (modifiers applied) into one compact JS module that RigBuilder.baked() decodes.
import base64, math, random, struct, sys
import bpy, bmesh
from mathutils import Vector, Matrix

LOG = None


def log(*a):
    s = ' '.join(str(x) for x in a)
    print(s)
    if LOG:
        LOG.write(s + '\n')
        LOG.flush()


def V(x, y=None, z=None):
    if y is None:
        x, y, z = x
    return Vector((x, -z, y))


def G(v):   # Blender -> game
    return (v.x, v.z, -v.y)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _link(name, me):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def tag(ob, bone, col, glow=0.0, flat=True, jit=0.0, wob=None, prm=None):
    """wob=(y_top, length, k): smoke sway weight clamp01((y_top - y) / length) * k (aRig.y, rest-space y).
    prm=(y0, y1, scale): free parameter (1 - (y - y0) / (y1 - y0)) * scale (aRig.z; e.g. the Snuffer's crawl glow)."""
    if wob:
        ob['wob'] = list(wob)
    if prm:
        ob['prm'] = list(prm)
    ob['bone'] = bone
    ob['col'] = list(col)
    ob['glow'] = float(glow)
    ob['flat'] = bool(flat)
    ob['jit'] = float(jit)
    return ob


def evaluated(ob):
    return ob.evaluated_get(bpy.context.evaluated_depsgraph_get())


def tri_count(ob):
    me = evaluated(ob).to_mesh()
    me.calc_loop_triangles()
    n = len(me.loop_triangles)
    evaluated(ob).to_mesh_clear()
    return n


# ---------------------------------------------------------------------------------------------- shapes
def blob(name, elems, res=0.05, threshold=0.6):
    """Metaball ellipsoids merged into one organic mesh. elems: (centre, radius, (sx, sy, sz) game axes, stiffness)."""
    mb = bpy.data.metaballs.new(name)
    mb.resolution = res
    mb.render_resolution = res
    mb.threshold = threshold
    for co, r, s, k in elems:
        e = mb.elements.new(type='ELLIPSOID')
        e.co = V(co)
        e.radius = r
        e.size_x, e.size_y, e.size_z = s[0], s[2], s[1]
        e.stiffness = k
    tmp = _link(name + 'MB', mb)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(evaluated(tmp))
    bpy.data.objects.remove(tmp)
    bpy.data.metaballs.remove(mb)
    return _link(name, me)


def halve(ob, side):
    """Cut a mesh object at game x = 0 and keep the half on `side` (-1 or 1); the cut is filled flat."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    geom = bm.verts[:] + bm.edges[:] + bm.faces[:]
    res = bmesh.ops.bisect_plane(bm, geom=geom, plane_co=(0, 0, 0), plane_no=(1, 0, 0), clear_inner=side > 0, clear_outer=side < 0)
    cut = [e for e in res['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
    if cut:
        bmesh.ops.holes_fill(bm, edges=cut, sides=0)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return ob


def lumpy(ob, strength=0.05, size=0.35):
    tex = bpy.data.textures.new(ob.name + 'N', 'CLOUDS')
    tex.noise_scale = size
    tex.noise_depth = 1
    m = ob.modifiers.new('lumps', 'DISPLACE')
    m.texture = tex
    m.strength = strength
    m.mid_level = 0.5
    m.texture_coords = 'LOCAL'
    return m


def decimate_to(ob, target):
    n = tri_count(ob)
    if n > target:
        m = ob.modifiers.new('dec', 'DECIMATE')
        m.ratio = target / n
        m.use_collapse_triangulate = True
    return ob


def tube(name, pts, radii, sides=6, cap=True, twist=0.0, squash=1.0):
    """A tapered tube along a polyline (game space). A radius of 0 closes to a point. squash scales the ring's
    second axis (flattened talons, ribbons of iron)."""
    P = [V(p) for p in pts]
    bm = bmesh.new()
    rings = []
    up = Vector((0, 0, 1))
    prev_n = None
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        n = (up - t * up.dot(t))
        if n.length < 1e-4:
            n = Vector((1, 0, 0)) - t * t.x
        n.normalize()
        if prev_n is not None:   # parallel transport: keep the frame from flipping
            n = (prev_n - t * prev_n.dot(t)).normalized()
        prev_n = n
        b = t.cross(n).normalized()
        r = radii[i]
        if r <= 1e-5:
            rings.append([bm.verts.new(p)])
            continue
        ring = []
        for k in range(sides):
            a = k / sides * math.tau + twist * i
            ring.append(bm.verts.new(p + (n * math.cos(a) * squash + b * math.sin(a)) * r))
        rings.append(ring)
    for A, B in zip(rings, rings[1:]):
        if len(A) == 1 and len(B) == 1:
            continue
        if len(B) == 1:
            for k in range(len(A)):
                bm.faces.new((A[k], A[(k + 1) % len(A)], B[0]))
        elif len(A) == 1:
            for k in range(len(B)):
                bm.faces.new((A[0], B[(k + 1) % len(B)], B[k]))
        else:
            for k in range(len(A)):
                bm.faces.new((A[k], A[(k + 1) % len(A)], B[(k + 1) % len(B)], B[k]))
    if cap:
        if len(rings[0]) > 2:
            bm.faces.new(list(reversed(rings[0])))
        if len(rings[-1]) > 2:
            bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def robe(name, rings, sides=18, folds=9, depth=0.08, rag=None, seed=1):
    """A folded lathe around game Y. rings: [(y, r, z_offset)], bottom to top. folds: pleats around the body (radius
    modulated by cos). rag: (amount) drops alternate verts of the bottom ring for a torn hem. Open at both ends."""
    rnd = random.Random(seed)
    bm = bmesh.new()
    R = []
    for j, (y, r, zo) in enumerate(rings):
        ring = []
        for k in range(sides):
            a = k / sides * math.tau
            rr = r * (1 + depth * math.cos(a * folds))
            yy = y - (rag * (0.4 + 0.6 * rnd.random()) if rag and j == 0 and k % 2 == 0 else 0)
            ring.append(bm.verts.new(V(math.sin(a) * rr, yy, zo + math.cos(a) * rr)))
        R.append(ring)
    for A, B in zip(R, R[1:]):
        for k in range(sides):
            bm.faces.new((A[k], A[(k + 1) % sides], B[(k + 1) % sides], B[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def loft(name, rings, sides=10, arc=None, folds=0, depth=0.0, cap_top=False):
    """Elliptical rings around game Y, bottom to top: rings = [(y, rx, rz, z_offset[, x_offset])]. arc=(a0, a1) leaves the rest open
    (angles from +Z toward +X: a coat skirt open at the back is (-2.0, 2.0), a hood open at the face (0.75, tau - 0.75)).
    folds/depth: pleats (radius modulated by cos). cap_top closes the last ring to a point at its centre."""
    bm = bmesh.new()
    full = arc is None
    a0, a1 = (0.0, math.tau) if full else arc
    n = sides if full else sides + 1
    R = []
    for rg in rings:
        y, rx, rz, zo = rg[:4]
        xo = rg[4] if len(rg) > 4 else 0.0
        ring = []
        for k in range(n):
            a = a0 + (a1 - a0) * k / sides
            m = 1 + depth * math.cos(a * folds) if folds else 1
            ring.append(bm.verts.new(V(xo + math.sin(a) * rx * m, y, zo + math.cos(a) * rz * m)))
        R.append(ring)
    for A, B in zip(R, R[1:]):
        for k in range(sides):
            k2 = (k + 1) % n if full else k + 1
            bm.faces.new((A[k], A[k2], B[k2], B[k]))
    if cap_top:
        y, rx, rz, zo = rings[-1][:4]
        c = bm.verts.new(V(rings[-1][4] if len(rings[-1]) > 4 else 0.0, y, zo))
        for k in range(sides):
            k2 = (k + 1) % n if full else k + 1
            bm.faces.new((R[-1][k], R[-1][k2], c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def ribbon(name, top, out, length, w0, w1, segs=4, bend=0.1, twist=0.0):
    """A tapered strip hanging down from `top` (game space), facing `out` (horizontal), curling outward by `bend`."""
    top, out = Vector(top), Vector(out).normalized()
    side = Vector((0, 1, 0)).cross(out).normalized()
    bm = bmesh.new()
    L, Rr = [], []
    for i in range(segs + 1):
        t = i / segs
        c = top + Vector((0, -length * t, 0)) + out * bend * t * t
        a = twist * t
        sd = (side * math.cos(a) + out * math.sin(a)) * ((w0 + (w1 - w0) * t) / 2)
        L.append(bm.verts.new(V(c - sd)))
        Rr.append(bm.verts.new(V(c + sd)))
    for i in range(segs):
        bm.faces.new((L[i], Rr[i], Rr[i + 1], L[i + 1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def ribbon_path(name, pts, w0, w1, up=(0, 1, 0), twist=0.0):
    """A tapered flat strip along a polyline (game space). Its width lies across the path, perpendicular to `up`
    (game space), and turns by `twist` radians from base to tip."""
    P = [Vector(p) for p in pts]
    upv = Vector(up).normalized()
    bm = bmesh.new()
    L, Rr = [], []
    n = len(P)
    for i, p in enumerate(P):
        t = (P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized()
        side = t.cross(upv)
        if side.length < 1e-4:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        nrm = side.cross(t).normalized()
        a = twist * i / (n - 1)
        sd = (side * math.cos(a) + nrm * math.sin(a)) * ((w0 + (w1 - w0) * i / (n - 1)) / 2)
        L.append(bm.verts.new(V(p - sd)))
        Rr.append(bm.verts.new(V(p + sd)))
    for i in range(n - 1):
        bm.faces.new((L[i], Rr[i], Rr[i + 1], L[i + 1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def prim(name, kind, at=(0, 0, 0), rot=(0, 0, 0), s=(1, 1, 1), **kw):
    """A bmesh primitive placed in game space. rot: game-space euler (x, y, z) radians, applied YXZ like the rig."""
    bm = bmesh.new()
    if kind == 'box':
        bmesh.ops.create_cube(bm, size=1.0)
    elif kind == 'cyl':
        bmesh.ops.create_cone(bm, cap_ends=kw.get('cap', True), segments=kw.get('seg', 8), radius1=kw.get('r1', 0.5), radius2=kw.get('r2', 0.5), depth=kw.get('h', 1.0))
    elif kind == 'ball':
        bmesh.ops.create_uvsphere(bm, u_segments=kw.get('u', 8), v_segments=kw.get('v', 6), radius=kw.get('r', 0.5))
    elif kind == 'ico':
        bmesh.ops.create_icosphere(bm, subdivisions=kw.get('sub', 1), radius=kw.get('r', 0.5))
    elif kind == 'torus':
        R, r, ms, ns = kw.get('R', 0.5), kw.get('r', 0.1), kw.get('ms', 10), kw.get('ns', 4)
        verts = [[bm.verts.new(((R + r * math.cos(b)) * math.cos(a), (R + r * math.cos(b)) * math.sin(a), r * math.sin(b)))
                  for b in [j / ns * math.tau for j in range(ns)]] for a in [i / ms * math.tau for i in range(ms)]]
        for i in range(ms):
            for j in range(ns):
                bm.faces.new((verts[i][j], verts[(i + 1) % ms][j], verts[(i + 1) % ms][(j + 1) % ns], verts[i][(j + 1) % ns]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = _link(name, me)
    # bmesh primitives are built around Blender's Z: for cyl/torus that is the game's -Z after V(); rotate in game space
    gx, gy, gz = rot
    Rg = Matrix.Rotation(gy, 4, 'Y') @ Matrix.Rotation(gx, 4, 'X') @ Matrix.Rotation(gz, 4, 'Z')   # game YXZ
    C = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))                          # game -> blender
    S = Matrix.Diagonal((s[0], s[2], s[1], 1)) if not isinstance(s, (int, float)) else Matrix.Scale(s, 4)
    ob.matrix_world = Matrix.Translation(V(at)) @ C @ Rg @ C.inverted() @ S
    return ob


def strip(name, pts, w0, w1):
    """A flat ribbon along a polyline (game space), later shrink-wrapped onto a surface (glowing cracks)."""
    P = [V(p) for p in pts]
    bm = bmesh.new()
    L, R = [], []
    for i, p in enumerate(P):
        t = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        side = t.cross(Vector((0, -1, 0)) if abs(t.y) < 0.9 else Vector((1, 0, 0))).normalized()
        w = (w0 + (w1 - w0) * i / (len(P) - 1)) / 2
        L.append(bm.verts.new(p - side * w))
        R.append(bm.verts.new(p + side * w))
    for i in range(len(P) - 1):
        bm.faces.new((L[i], R[i], R[i + 1], L[i + 1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return _link(name, me)


def wrap(ob, target, offset=0.012):
    m = ob.modifiers.new('wrap', 'SHRINKWRAP')
    m.target = target
    m.wrap_method = 'NEAREST_SURFACEPOINT'
    m.offset = offset
    return ob


def hit(target, origin, direction):
    """Ray-cast in game space onto an object's evaluated surface. Returns (point, normal) in game space or None."""
    ev = evaluated(target)
    inv = ev.matrix_world.inverted()
    o = inv @ V(origin)
    d = (inv.to_3x3() @ V(direction)).normalized()
    ok, loc, nrm, _ = ev.ray_cast(o, d)
    if not ok:
        return None
    w = ev.matrix_world
    return Vector(G(w @ loc)), Vector(G((w.to_3x3() @ nrm).normalized()))


# ---------------------------------------------------------------------------------------------- export
def bake(bones, objects=None, seed=7):
    """Bake mesh objects carrying a 'bone' property (all in the scene, or `objects`) into the compact arrays
    RigBuilder.baked() decodes. Returns (fields: {name: base64}, tris, per-object [(name, bone, tris)])."""
    rnd = random.Random(seed)
    pos, nrm, col, glow, bone, aux = bytearray(), bytearray(), bytearray(), bytearray(), bytearray(), bytearray()
    any_aux = False
    per = []
    n_tris = 0
    dg = bpy.context.evaluated_depsgraph_get()
    obs = objects if objects is not None else bpy.context.scene.objects
    for ob in sorted(obs, key=lambda o: o.name):
        if ob.type != 'MESH' or 'bone' not in ob:
            continue
        ev = ob.evaluated_get(dg)
        me = ev.to_mesh()
        me.calc_loop_triangles()
        W = ev.matrix_world
        N3 = W.to_3x3().inverted().transposed()
        cn = me.corner_normals
        bi = bones.index(ob['bone'])
        c0, g, flat, jit = list(ob['col']), ob['glow'], ob['flat'], ob['jit']
        wb = list(ob['wob']) if 'wob' in ob else None
        pr = list(ob['prm']) if 'prm' in ob else None
        any_aux = any_aux or bool(wb or pr)
        for lt in me.loop_triangles:
            fn = (N3 @ lt.normal).normalized()
            j = 1.0 + (rnd.random() * 2 - 1) * jit
            c = [max(0, min(255, round(min(1.0, x * j) * 255))) for x in c0]
            for li in lt.loops:
                v = W @ me.vertices[me.loops[li].vertex_index].co
                n = fn if flat else (N3 @ cn[li].vector).normalized()
                gx, gy, gz = G(v)
                nx, ny, nz = G(n)
                pos += struct.pack('<3h', *(int(round(a * 1000)) for a in (gx, gy, gz)))
                nrm += struct.pack('<3b', *(int(round(max(-1, min(1, a)) * 127)) for a in (nx, ny, nz)))
                col += bytes(c)
                glow.append(int(round(g * 10)))
                bone.append(bi)
                w = max(0.0, min(1.0, (wb[0] - gy) / wb[1])) * wb[2] if wb else 0.0
                q = (1 - (gy - pr[0]) / (pr[1] - pr[0])) * pr[2] if pr else 0.0
                aux += struct.pack('<2h', int(round(w * 1000)), int(round(q * 1000)))
        per.append((ob.name, ob['bone'], len(me.loop_triangles)))
        n_tris += len(me.loop_triangles)
        ev.to_mesh_clear()
    b64 = lambda b: base64.b64encode(bytes(b)).decode('ascii')
    fields = {'pos': b64(pos), 'nrm': b64(nrm), 'col': b64(col), 'glow': b64(glow), 'bone': b64(bone)}
    if any_aux:
        fields['aux'] = b64(aux)
    return fields, n_tris, per


def js_entry(bones, anchors, fields, tris, indent='  '):
    """One baked mesh as a JS object literal body (no braces)."""
    an = ', '.join(f"{k}: [{', '.join(f'{x:.3f}' for x in v)}]" for k, v in anchors.items())
    out = [f'{indent}tris: {tris},', f"{indent}bones: [{', '.join(repr(b) for b in bones)}],", f'{indent}anchors: {{ {an} }},']
    out += [f"{indent}{k}: '{v}'," for k, v in fields.items()]
    return '\n'.join(out) + '\n'


def export_js(path, bones, anchors, header, seed=7):
    fields, n_tris, per = bake(bones, seed=seed)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        f.write(header)
        f.write('export default {\n')
        f.write(js_entry(bones, anchors, fields, n_tris))
        f.write('};\n')
    return n_tris, per


def run(build, argv):
    """Entry point for a model script: build(web_dir) -> None. argv = sys.argv after '--': web_dir, log, done."""
    global LOG
    web, logp, done = argv
    LOG = open(logp, 'w', encoding='utf-8')
    status = 'fail'
    try:
        build(web)
        status = 'ok'
    except Exception:
        import traceback
        log(traceback.format_exc())
    finally:
        LOG.close()
        with open(done, 'w') as f:
            f.write(status)
