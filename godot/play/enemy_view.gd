class_name EnemyView
extends Node3D
## The Murk, drawn from G.enemies each frame (enemyView.js): flat soot-dark silhouettes with glowing weak points, one
## merged mesh per type built on first use, posed from the rules state (rise out of the ground, wind-up rear and
## strike lurch, the Wisp's swell and lunge, the Lamp-Eater's roar and lamp tells), the hit flash, and a dithered
## dissolve on death. Uses shaders/enemy.gdshader with per-instance uniforms. A type with a real model in MODELS (made
## with Meshy from the concept sheets in art/concepts) draws that instead, with shaders/enemy_pbr.gdshader (the same
## instance uniforms); the rest keep the flat silhouettes until their models land.

const BODY := Color(0.07, 0.11, 0.12)
const GLOW := {wisp = Color("8ff7e4"), gloam = Color("ffb347"), snuffer = Color("9be9ff"), lampEater = Color("7fffe0")}
const BLAZING := 3
## type -> glb (one mesh, +Z forward, origin where the flat silhouette's is, sized for the game)
const MODELS := {wisp = "res://assets/murk/wisp.glb"}

var G: Dictionary
var nodes := {}                  # enemy (instance id) -> MeshInstance3D
var meshes := {}                 # type -> ArrayMesh
var mat: ShaderMaterial
var model_mats := {}             # type -> ShaderMaterial (enemy_pbr with that model's textures)


func setup(g: Dictionary) -> void:
	G = g
	mat = ShaderMaterial.new()
	mat.shader = load("res://shaders/enemy.gdshader")


## A new night: drop every enemy node.
func reset() -> void:
	for n in nodes.values(): n.queue_free()
	nodes.clear()


func sync() -> void:
	var seen := {}
	var dissolve: float = GameData.DATA.enemies.dissolveTime
	for e in G.enemies:
		var id := _id(e)
		seen[id] = true
		var n: MeshInstance3D = nodes.get(id)
		if n == null:
			n = MeshInstance3D.new()
			n.mesh = _mesh(e.type)
			n.material_override = model_mats.get(e.type, mat)
			n.rotation_order = EULER_ORDER_YXZ
			n.position = Vector3(e.x, -3, e.z)
			n.set_instance_shader_parameter("glow_col", GLOW.get(e.type, Color.WHITE))
			add_child(n)
			nodes[id] = n
		if JS.truthy(e.get("dead")):
			var a := 1.0 - JS.num(e, "deadT") / dissolve
			n.set_instance_shader_parameter("alpha", maxf(0.0, a))
			n.set_instance_shader_parameter("flash", maxf(0.0, a) * 0.8)
			n.position.y = JS.num(e, "y") + JS.num(e, "deadT") * 0.6
			continue
		if e.get("guttering") == null: continue      # not simulated yet: stays below ground
		_pose(n, e)
	for id in nodes.keys():
		if not seen.has(id):
			nodes[id].queue_free()
			nodes.erase(id)


func _id(e) -> int:
	return e.get_instance_id() if e is Object else hash(e.get("id", e.get("seed", 0)))


## enemyView.js poseEnemy.
func _pose(n: MeshInstance3D, e: Dictionary) -> void:
	var D: Dictionary = e.D
	var t := JS.num(e, "t")
	var gt: float = G.time
	var st: String = e.state
	var rise := JS.num(e, "rise")
	var sy := 1.0
	var sxz := 1.0
	var tilt := 0.0
	var hot := 0.0
	var tell := 0.0
	if st == "windup":
		var w := clampf(1.0 - (JS.num(e, "windEnd") - t) / float(D.windup), 0.0, 1.0)
		sy = 1 + 0.18 * w
		sxz = 1 - 0.06 * w
		if e.type == "gloam":
			tilt = -0.55 * sin(w * PI / 2)
			hot = 0.5 + 3.5 * w * w + (1.2 * maxf(0.0, sin(gt * 45)) if w > 0.7 else 0.0)
		else:
			hot = 1.5 * w
	if e.type == "gloam" and JS.num(e, "strikeT") > 0:
		tilt = 0.45 * (JS.num(e, "strikeT") / 0.22)
		hot = 2 * (JS.num(e, "strikeT") / 0.22)
	if e.type == "wisp" and st == "tell":
		var f := 1.0 - maxf(0.0, JS.num(e, "tellEnd") - t) / float(D.tellTime)
		tell = 0.35 + 0.5 * f
		sxz = 1 + 0.35 * f
		sy = 1 - 0.15 * f
	if e.type == "wisp" and st == "lunge":
		tell = 0.4; sy = 1.5; sxz = 0.75; tilt = 1.1
	if e.type == "lampEater":
		if st == "roar":
			var f := sin(gt * 30) * 0.04
			sy = 1.15 + f; sxz = 1.08 - f; tilt = -0.35; hot = 2.5
		elif st == "lampTell":
			var f := 1.0 - maxf(0.0, JS.num(e, "tellEnd") - t) / JS.num(e, "tellDur")
			tilt = -0.35 * f; sy = 1 + 0.12 * f; hot = 2 * f * (0.6 + 0.4 * sin(gt * 25))
		elif st == "lampLunge":
			tilt = 0.3; hot = 1
		elif st == "drink":
			hot = 1.5 if JS.truthy(e.get("phase2")) else 0.8
		n.set_instance_shader_parameter("glow_col", Color("ffd27a") if int(JS.num(e, "lvl")) == BLAZING else GLOW.lampEater)
	var sc := JS.num(e, "scale")
	if sc <= 0: sc = 1.0
	var base_y := JS.num(e, "y") if e.type == "wisp" else 0.0
	n.position = Vector3(e.x, base_y + (1 - rise) * -2.2, e.z)
	n.rotation = Vector3(tilt, JS.num(e, "yaw"), 0)
	n.scale = Vector3(sxz * sc, sy * sc, sxz * sc)
	var eye := 1.0 if st == "watch" or st == "scatter" else 0.0
	if eye > 0 and sin(t * 1.3 + JS.num(e, "seed") * 20) > 0.965: hot = -1.5
	var beamed := JS.truthy(e.get("beamed")) or JS.truthy(e.get("mirrored"))
	var gut := JS.truthy(e.get("guttering"))
	var fl := 0.0 if rise < 1 else minf(0.9, JS.num(e, "flash") + tell + (0.08 + 0.06 * sin(gt * 40) if beamed else 0.0) + (0.2 * maxf(0.0, sin(gt * 18)) if gut else 0.0))
	n.set_instance_shader_parameter("lvl", JS.num(e, "lvl"))
	n.set_instance_shader_parameter("eye", eye)
	n.set_instance_shader_parameter("hot", hot)
	n.set_instance_shader_parameter("flash", fl)
	n.set_instance_shader_parameter("alpha", 1.0)


# ---------------------------------------------------------------- geometry (enemyView.js buildGeo)
func _mesh(type: String) -> Mesh:
	if meshes.has(type): return meshes[type]
	if MODELS.has(type) and ResourceLoader.exists(MODELS[type]):
		var m := _model(type)
		if m: return m
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	var B := BODY
	var W := Color.WHITE
	match type:
		"wisp":
			_add(st, _sph(0.28, 8, 6), B, false, 0, 0.05, 0)
			_add(st, _cone(0.22, 0.9, 6), B, false, 0, -0.45, 0, 0, 1, 1, 1, PI)
			_add(st, _sph(0.075, 6, 4), W, true, -0.1, 0.1, 0.22)
			_add(st, _sph(0.075, 6, 4), W, true, 0.1, 0.1, 0.22)
			_add(st, _sph(0.12, 6, 4), W, true, 0, -0.05, 0)
		"gloam":
			_add(st, _sph(0.75, 9, 7), B, false, 0, 1.35, 0, 0, 1.0, 0.95, 0.8)
			_add(st, _sph(0.55, 8, 6), B, false, 0, 1.75, 0.25, 0, 1.4, 0.7, 0.9)
			_add(st, _sph(0.28, 7, 5), B, false, 0, 1.75, 0.75)
			_add(st, _cyl(0.17, 0.26, 1.5, 6), B, false, -0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, 0.2)
			_add(st, _cyl(0.17, 0.26, 1.5, 6), B, false, 0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, -0.2)
			_add(st, _cyl(0.2, 0.16, 0.9, 6), B, false, -0.35, 0.45, 0)
			_add(st, _cyl(0.2, 0.16, 0.9, 6), B, false, 0.35, 0.45, 0)
			_add(st, _sph(0.06, 5, 4), W, true, -0.11, 1.8, 0.99)
			_add(st, _sph(0.06, 5, 4), W, true, 0.11, 1.8, 0.99)
			for i in 3:
				_add(st, _box(0.42, 0.06, 0.05), W, true, 0.05, 1.25 + i * 0.16, 0.74, 0, 1, 1, 1, 0, -0.35)
		"snuffer":
			_add(st, _cone(0.5, 2.1, 7), B, false, 0, 1.05, 0)
			_add(st, _sph(0.24, 7, 5), B, false, 0, 2.1, 0.04)
			_add(st, _cone(0.27, 0.5, 7), B, false, 0, 2.38, -0.04, 0, 1, 1, 1, -0.35)
			_add(st, _cyl(0.025, 0.025, 2.9, 4), B, false, 0.42, 1.6, 0.15, 0, 1, 1, 1, 0.1, -0.12)
			_add(st, _cone(0.16, 0.32, 6), B, false, 0.6, 3.1, 0.3, 0, 1, 1, 1, PI + 0.1)
			_add(st, _sph(0.045, 5, 4), W, true, -0.08, 2.12, 0.24)
			_add(st, _sph(0.045, 5, 4), W, true, 0.08, 2.12, 0.24)
		"lampEater":
			_add(st, _sph(1.0, 10, 8), B, false, 0, 2.4, 0, 0, 1.5, 1.3, 1.1)
			_add(st, _sph(0.8, 9, 7), B, false, 0, 3.3, 0.3, 0, 2.0, 0.8, 1.0)
			_add(st, _sph(0.45, 8, 6), B, false, 0, 3.6, 1.1)
			_add(st, _cyl(0.3, 0.5, 2.8, 7), B, false, -1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, 0.25)
			_add(st, _cyl(0.3, 0.5, 2.8, 7), B, false, 1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, -0.25)
			_add(st, _cyl(0.4, 0.3, 1.4, 7), B, false, -0.7, 0.7, 0)
			_add(st, _cyl(0.4, 0.3, 1.4, 7), B, false, 0.7, 0.7, 0)
			_add(st, _sph(0.42, 8, 6), W, true, 0, 2.5, 1.18)
			_add(st, _sph(0.08, 5, 4), W, true, -0.18, 3.7, 1.5)
			_add(st, _sph(0.08, 5, 4), W, true, 0.18, 3.7, 1.5)
			_add(st, _box(0.5, 0.06, 0.05), W, true, 0, 3.42, 1.52)
		_:
			_add(st, _sph(0.5, 8, 6), B, false, 0, 1, 0)
	var m := st.commit()
	meshes[type] = m
	return m


## A real model: its first mesh, and an enemy_pbr material carrying the glTF material's textures.
func _model(type: String) -> Mesh:
	var scene: Node = (load(MODELS[type]) as PackedScene).instantiate()
	var found := scene.find_children("*", "MeshInstance3D", true, false)
	if found.is_empty():
		scene.free()
		return null
	var mi: MeshInstance3D = found[0]
	var m: Mesh = mi.mesh
	var src = mi.get_active_material(0)
	var sm := ShaderMaterial.new()
	sm.shader = load("res://shaders/enemy_pbr.gdshader")
	if src is BaseMaterial3D:
		sm.set_shader_parameter("albedo_tex", src.albedo_texture)
		sm.set_shader_parameter("orm_tex", src.roughness_texture)
		sm.set_shader_parameter("normal_tex", src.normal_texture)
	scene.free()
	meshes[type] = m
	model_mats[type] = sm
	return m


## geom.js place(): scale, Euler (rotX, rotY, rotZ) in YXZ order, translate; then merge with the body colour and the
## glow flag in the vertex colour.
func _add(st: SurfaceTool, prim: PrimitiveMesh, col: Color, glow: bool, x: float, y: float, z: float, ry := 0.0,
		sx := 1.0, sy := 1.0, sz := 1.0, rx := 0.0, rz := 0.0) -> void:
	var basis := Basis.from_euler(Vector3(rx, ry, rz), EULER_ORDER_YXZ) * Basis.from_scale(Vector3(sx, sy, sz))
	var xf := Transform3D(basis, Vector3(x, y, z))
	var nb := basis.inverse().transposed()
	var a := prim.get_mesh_arrays()
	var v: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
	var nr: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	var idx: PackedInt32Array = a[Mesh.ARRAY_INDEX]
	var c := Color(col.r, col.g, col.b, 1.0 if glow else 0.0)
	for i in idx:
		st.set_color(c)
		st.set_normal((nb * nr[i]).normalized())
		st.add_vertex(xf * v[i])


func _sph(r: float, seg: int, rings: int) -> SphereMesh:
	var s := SphereMesh.new()
	s.radius = r; s.height = 2 * r; s.radial_segments = seg; s.rings = rings
	return s


func _cone(r: float, h: float, seg: int) -> CylinderMesh:
	return _cyl(0.0, r, h, seg)


func _cyl(top: float, bottom: float, h: float, seg: int) -> CylinderMesh:
	var c := CylinderMesh.new()
	c.top_radius = top; c.bottom_radius = bottom; c.height = h; c.radial_segments = seg; c.rings = 1
	return c


func _box(x: float, y: float, z: float) -> BoxMesh:
	var b := BoxMesh.new()
	b.size = Vector3(x, y, z)
	return b
