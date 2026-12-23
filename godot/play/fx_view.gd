class_name FxView
extends Node3D
## G.fx for the play scene (view/fx.js): embers and burst sparks (additive glow pool), smog puffs (smoke pool), ground
## ribbons (telegraph arcs, tethers, the chain links), mirror rays, burst ground flashes and screen shake.
## The rules call it during the sim step exactly as on the web; update(dt) runs at the end of each step (main.js
## simStep), draw() once per rendered frame uploads it.
## rng is the shared seeded stream (777): ember / sparks / puff / burst draw from it in the web's order, so the rules
## that also read G.fx.rng see the same numbers as with the headless Sinks.Fx.

var rng := Rng.new(777)
var glow: Pool
var smoke: Pool
var halos: Pool
var lines: Ribbons
var rays: Ribbons
var shake := 0.0
var shake_t := 0.0
var cam_pos := Vector3.ZERO      # set by play.gd each frame (camera-facing ribbons)
var flashes: Array = []          # {x, z, r, R, t, T}
var flash_lights: Array[OmniLight3D] = []


func _init() -> void:
	glow = Pool.new(700, preload("res://shaders/points.gdshader"))
	smoke = Pool.new(380, preload("res://shaders/smoke.gdshader"))
	halos = Pool.new(160, preload("res://shaders/points.gdshader"))
	lines = Ribbons.new(4000, false, self)
	rays = Ribbons.new(200, true, self)
	for p in [glow, smoke, halos]: add_child(p.node)
	for r in [lines, rays]: add_child(r.node)
	for i in 4:
		var l := OmniLight3D.new()
		l.light_color = Color(1.0, 0.92, 0.75)
		l.omni_attenuation = 1.0
		l.visible = false
		add_child(l)
		flash_lights.append(l)


func reset(..._a: Array) -> void:
	glow.clear(); smoke.clear(); halos.clear(); lines.clear(); rays.clear()
	flashes.clear()
	shake = 0.0


## dashed arc on the ground: centre, radius, facing yaw (atan2(dx, dz) convention), half-angle, dash count
func groundArc(x, z, R, yaw, half, w, r, g, b, a, dashes = 9, y = 0.06) -> void:
	var n: int = int(dashes) * 2
	var i := 0
	while i < n:
		var a0: float = yaw - half + (2 * half) * (float(i) / n)
		var a1: float = yaw - half + (2 * half) * ((i + 1.3) / n)
		lines.seg(x + sin(a0) * R, y, z + cos(a0) * R, x + sin(a1) * R, y, z + cos(a1) * R, w, r, g, b, a)
		i += 2


## dashed straight line (tethers); phase scrolls the dashes
func dashLine(x0, y0, z0, x1, y1, z1, w, r, g, b, a, dash = 0.6, phase = 0.0, flat = false) -> void:
	var L := Vector3(x1 - x0, y1 - y0, z1 - z0).length()
	if L < 0.05: return
	var step: float = dash * 2
	var off := fposmod(phase, step)
	var d := off - step
	while d < L:
		var t0 := maxf(0, d) / L
		var t1 := minf(L, d + dash) / L
		if t1 > t0:
			lines.seg(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, z0 + (z1 - z0) * t0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1, z0 + (z1 - z0) * t1, w, r, g, b, a, flat)
		d += step


## a hot ray (mirror reflection): white core + amber sheath
func ray(x0, y0, z0, x1, y1, z1, k = 1.0) -> void:
	rays.seg(x0, y0, z0, x1, y1, z1, 0.22 * k, 1, 0.55, 0.18, 0.5)
	rays.seg(x0, y0, z0, x1, y1, z1, 0.07 * k, 1, 0.95, 0.8, 0.95)


func ember(x = 0.0, y = 0.0, z = 0.0, dirx = 0.0, diry = 0.0, dirz = 0.0, spread = 1.5, hot = false) -> void:
	var r := rng
	var vx: float = dirx + r.range_(-spread, spread)
	var vy: float = diry + r.range_(0, spread * 1.2)
	var vz: float = dirz + r.range_(-spread, spread)
	var life := r.range_(0.35, 0.8)
	var gg := 0.9 if hot else r.range_(0.45, 0.7)
	var bb := 0.6 if hot else 0.15
	glow.emit(x, y, z, vx, vy, vz, life, 1, gg, bb, 1, r.range_(0.06, 0.12), 0.02, 4)


func sparks(x = 0.0, y = 0.0, z = 0.0, n = 0, hot = false, speed = 4.0) -> void:
	for i in int(n):
		var r := rng
		var a := r.next() * PI * 2
		var e := r.range_(-0.3, 1)
		var vx: float = cos(a) * speed * r.range_(0.4, 1)
		var vz: float = sin(a) * speed * r.range_(0.4, 1)
		ember(x, y, z, vx, e * speed, vz, 0.4, hot)


func puff(x = 0.0, y = 0.0, z = 0.0, n = 6, size = 1.4, dark = true, rise = 0.8) -> void:
	for i in int(n):
		var r := rng
		var c := r.range_(0.01, 0.05) if dark else 0.6
		var px: float = x + r.range_(-0.5, 0.5)
		var py: float = y + r.range_(0, 0.6)
		var pz: float = z + r.range_(-0.5, 0.5)
		var vx := r.range_(-0.4, 0.4)
		var vy := r.range_(0.2, rise + 0.4)
		var vz := r.range_(-0.4, 0.4)
		var life := r.range_(0.9, 1.8)
		smoke.emit(px, py, pz, vx, vy, vz, life, c, c * (2.6 if dark else 1.0), c * (2.6 if dark else 1.0), 0.75 if dark else 0.35, size * 0.6, size * 1.6, -0.1)


func burst(x = 0.0, z = 0.0, radius = 3.0) -> void:
	flashes.append({x = x, z = z, r = 0.3, R = radius, t = 0.0, T = 0.45})
	for i in 40:
		var r := rng
		var a := r.next() * PI * 2
		var sp := r.range_(3, 9)
		var y := 1 + r.range_(-0.3, 0.6)
		var vy := r.range_(1, 6)
		var life := r.range_(0.3, 0.7)
		glow.emit(x, y, z, cos(a) * sp, vy, sin(a) * sp, life, 1, 0.95, 0.8, 1, r.range_(0.12, 0.25), 0.03, 9)
	glow.emit(x, 1.1, z, 0, 0, 0, 0.25, 1, 0.97, 0.85, 1, radius * 1.6, radius * 2.6, 0)


func addShake(a) -> void:
	shake = minf(1.2, shake + a)


## End of a sim step (fx.js update).
func update(dt) -> void:
	glow.update(dt); smoke.update(dt)
	lines.flush(); rays.flush()
	shake = maxf(0, shake - dt * 2.2)
	shake_t += dt
	flashes = flashes.filter(func(f): f.t += dt; return f.t < f.T)


func shake_offset() -> Vector3:
	var s := shake * shake * 0.22
	var t := shake_t * 40
	return Vector3(sin(t * 1.3) * s, sin(t * 1.7 + 1) * s, sin(t * 1.1 + 2) * s * 0.5)


## Once per rendered frame: upload pools, ribbons and the burst flashes (the web's ground flash, here a short light).
func draw(cam: Vector3) -> void:
	cam_pos = cam
	glow.upload(); smoke.upload(); halos.upload()
	lines.upload(); rays.upload()
	var shown := flashes.slice(-4)
	for i in 4:
		var l := flash_lights[i]
		if i < shown.size():
			var f: Dictionary = shown[i]
			var t: float = f.t / f.T
			l.visible = true
			l.position = Vector3(f.x, 1.2, f.z)
			l.omni_range = (f.r + (f.R - f.r) * sqrt(t)) * 1.6
			l.light_energy = 8.0 * (1 - t)
		else:
			l.visible = false


# ---------------------------------------------------------------- particle pool (fx.js PointPool)
class Pool:
	var n: int
	var pos: PackedVector3Array
	var vel: PackedVector3Array
	var life: PackedFloat32Array
	var max_: PackedFloat32Array
	var base: PackedColorArray
	var grav: PackedFloat32Array
	var s0: PackedFloat32Array
	var s1: PackedFloat32Array
	var size: PackedFloat32Array
	var col: PackedColorArray
	var next := 0
	var mm: MultiMesh
	var node: MultiMeshInstance3D

	func _init(count: int, shader: Shader) -> void:
		n = count
		pos.resize(n); vel.resize(n)
		life.resize(n); max_.resize(n); grav.resize(n); s0.resize(n); s1.resize(n); size.resize(n)
		base.resize(n); col.resize(n)
		mm = MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = true
		mm.use_custom_data = true
		var q := QuadMesh.new()
		q.size = Vector2(1, 1)
		mm.mesh = q
		mm.instance_count = n
		mm.visible_instance_count = 0
		node = MultiMeshInstance3D.new()
		node.multimesh = mm
		var m := ShaderMaterial.new()
		m.shader = shader
		node.material_override = m
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		node.extra_cull_margin = 16384.0
		node.custom_aabb = AABB(Vector3(-1e4, -1e4, -1e4), Vector3(2e4, 2e4, 2e4))

	func emit(x, y, z, vx, vy, vz, l, r, g, b, a, size0, size1, gr = 0.0) -> void:
		var i := next
		next = (next + 1) % n
		pos[i] = Vector3(x, y, z); vel[i] = Vector3(vx, vy, vz)
		life[i] = l; max_[i] = l; base[i] = Color(r, g, b, a)
		s0[i] = size0; s1[i] = size1; grav[i] = gr

	func update(dt: float) -> void:
		for i in n:
			if life[i] <= 0:
				size[i] = 0
				continue
			life[i] -= dt
			var t := 1.0 - maxf(0, life[i]) / max_[i]
			var v := vel[i]
			v.y -= grav[i] * dt
			vel[i] = v
			pos[i] += v * dt
			size[i] = s0[i] + (s1[i] - s0[i]) * t
			var fade := t / 0.15 if t < 0.15 else 1 - (t - 0.15) / 0.85
			var c := base[i]
			c.a *= maxf(0, fade)
			col[i] = c

	func clear() -> void:
		life.fill(0); size.fill(0)

	func upload() -> void:
		var k := 0
		for i in n:
			if size[i] <= 0 or life[i] <= 0: continue
			mm.set_instance_transform(k, Transform3D(Basis(), pos[i]))
			mm.set_instance_color(k, col[i])
			mm.set_instance_custom_data(k, Color(size[i], 0, 0, 0))
			k += 1
		mm.visible_instance_count = k


# ---------------------------------------------------------------- flat ribbons (fx.js Ribbons)
class Ribbons:
	var n: int
	var pending: Array = []      # segments pushed during this step
	var shown: Array = []        # the last finished step's
	var fx                       # owner (camera position)
	var mesh := ImmediateMesh.new()
	var node := MeshInstance3D.new()
	var mat := StandardMaterial3D.new()

	func _init(count: int, additive: bool, owner) -> void:
		n = count
		fx = owner
		mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		mat.vertex_color_use_as_albedo = true
		mat.vertex_color_is_srgb = true
		mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
		mat.disable_fog = true
		mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		mat.render_priority = 4
		if additive: mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
		node.mesh = mesh
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		node.custom_aabb = AABB(Vector3(-1e4, -1e4, -1e4), Vector3(2e4, 2e4, 2e4))

	## segment (x0, y0, z0) -> (x1, y1, z1), width w. flat: the width lies on the ground; else it faces the camera.
	func seg(x0, y0, z0, x1, y1, z1, w, r, g, b, a, flat = true) -> void:
		if pending.size() >= n: return
		var p0 := Vector3(x0, y0, z0)
		var p1 := Vector3(x1, y1, z1)
		var d := p1 - p0
		var side: Vector3
		if flat:
			var l := Vector2(d.x, d.z).length()
			if l == 0: l = 1
			side = Vector3(-d.z / l, 0, d.x / l)
		else:
			var m: Vector3 = (p0 + p1) / 2 - fx.cam_pos
			side = d.cross(m).normalized() if d.cross(m).length() > 0 else Vector3.RIGHT
		side *= w / 2.0
		pending.append([p0, p1, side, Color(r, g, b, a)])

	func flush() -> void:
		shown = pending
		pending = []

	func clear() -> void:
		pending = []; shown = []

	func upload() -> void:
		mesh.clear_surfaces()
		if shown.is_empty(): return
		mesh.surface_begin(Mesh.PRIMITIVE_TRIANGLES, mat)
		for s in shown:
			var p0: Vector3 = s[0]
			var p1: Vector3 = s[1]
			var w: Vector3 = s[2]
			mesh.surface_set_color(s[3])
			mesh.surface_add_vertex(p0 - w); mesh.surface_add_vertex(p0 + w); mesh.surface_add_vertex(p1 + w)
			mesh.surface_add_vertex(p0 - w); mesh.surface_add_vertex(p1 + w); mesh.surface_add_vertex(p1 - w)
		mesh.surface_end()
