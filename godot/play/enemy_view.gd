class_name EnemyView
extends Node3D
## The Murk, drawn from G.enemies each frame (enemyView.js): flat soot-dark silhouettes with glowing weak points, one
## merged mesh per type built on first use, posed from the rules state (rise out of the ground, wind-up rear and
## strike lurch, the Wisp's swell and lunge, the Lamp-Eater's roar and lamp tells), the hit flash, and a dithered
## dissolve on death. Uses shaders/enemy.gdshader with per-instance uniforms. A type with a real model in MODELS (made
## with Meshy from the concept sheets in art/concepts) draws that instead, with shaders/enemy_pbr.gdshader (the same
## instance uniforms). The Gloam, Snuffer and Lamp-Eater are rigged (RIGGED: Meshy rig and clips merged in Blender into
## one glb each); their clip follows the rules state (_animate) and the procedural squash and tilt are left off.

const BODY := Color(0.07, 0.11, 0.12)
const GLOW := {wisp = Color("8ff7e4"), gloam = Color("ffb347"), snuffer = Color("9be9ff"), lampEater = Color("7fffe0")}
const BLAZING := 3
## type -> glb (one mesh, +Z forward, origin where the flat silhouette's is, sized for the game)
const MODELS := {wisp = "res://assets/murk/wisp.glb"}
## type -> rigged glb (skinned mesh + AnimationPlayer, +Z forward), its game scale, and the lift (model units) that puts
## its feet on the ground; optional: glass (lamp-glass glow gain) and light (height of a lamp light it carries)
const RIGGED := {
	gloam = {path = "res://assets/murk/gloam.glb", scale = 1.35, lift = 0.61},
	snuffer = {path = "res://assets/murk/snuffer.glb", scale = 1.26, lift = 0.02},
	lampEater = {path = "res://assets/murk/lampEater.glb", scale = 1.8, lift = 1.1, glass = 2.0, light = 3.4},
}
const LOOPS := ["run", "trot", "idle", "walk", "snuff", "beamed", "roar", "drink", "tell"]
## The Gloam's gallop: at play rate 1 the run clip's planted rear paws slide back at ~GALLOP m/s (toes 4.4, foot
## bones 5.0, at RIGGED scale 1.35). Below TROT_UNDER m/s it plays "trot" (made from the run in _make_trot), whose stride is TROT_STRIDE of the
## gallop's, so the legs keep a brisk beat at the hound's 3.2 m/s instead of a slow-motion gallop.
const GALLOP := 4.6
const TROT_STRIDE := 0.72
const TROT_UNDER := 4.0

var G: Dictionary
var nodes := {}                  # enemy (instance id) -> Node3D (the MeshInstance3D itself, or a rigged model's holder)
var geos := {}                   # enemy -> the GeometryInstance3D carrying the instance uniforms
var anims := {}                  # enemy -> AnimationPlayer (rigged types)
var speeds := {}                 # enemy -> [last position, smoothed ground speed]
var rig_mats := {}               # type -> ShaderMaterial for a rigged model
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
	nodes.clear(); geos.clear(); anims.clear(); speeds.clear()


func sync() -> void:
	var seen := {}
	var dissolve: float = GameData.DATA.enemies.dissolveTime
	for e in G.enemies:
		var id := _id(e)
		seen[id] = true
		var n: Node3D = nodes.get(id)
		if n == null: n = _spawn(id, e.type, Vector3(e.x, -3, e.z))
		var g: GeometryInstance3D = geos[id]
		if JS.truthy(e.get("dead")):
			var a := 1.0 - JS.num(e, "deadT") / dissolve
			g.set_instance_shader_parameter("alpha", maxf(0.0, a))
			g.set_instance_shader_parameter("flash", maxf(0.0, a) * 0.8)
			if anims.has(id):
				if anims[id].assigned_animation != "death": anims[id].play("death", 0.15)
				var lamps: OmniLight3D = n.get_node_or_null("Lamps")
				if lamps: lamps.light_energy = 1.2 * maxf(0.0, a)
			else:
				n.position.y = JS.num(e, "y") + JS.num(e, "deadT") * 0.6
			continue
		if e.get("guttering") == null: continue      # not simulated yet: stays below ground
		_pose(id, n, g, e)
	for id in nodes.keys():
		if not seen.has(id):
			nodes[id].queue_free()
			for d in [nodes, geos, anims, speeds]: d.erase(id)


func _spawn(id: int, type: String, at: Vector3) -> Node3D:
	var n: Node3D
	var g: GeometryInstance3D
	if RIGGED.has(type) and ResourceLoader.exists(RIGGED[type].path):
		var R: Dictionary = RIGGED[type]
		n = Node3D.new()
		var model: Node3D = (load(R.path) as PackedScene).instantiate()
		model.scale = Vector3.ONE * R.scale
		model.position.y = R.lift * R.scale
		n.add_child(model)
		var mi: MeshInstance3D = model.find_children("*", "MeshInstance3D", true, false)[0]
		mi.material_override = _rig_mat(type, mi)
		g = mi
		var ap: AnimationPlayer = model.find_children("*", "AnimationPlayer", true, false)[0]
		if type == "gloam" and not ap.has_animation("trot"): _make_trot(ap)
		for a in LOOPS:
			if ap.has_animation(a): ap.get_animation(a).loop_mode = Animation.LOOP_LINEAR
		anims[id] = ap
		if R.has("light"):
			var l := OmniLight3D.new()
			l.name = "Lamps"
			l.position.y = R.light
			l.omni_range = 6.0
			l.light_energy = 1.2
			l.shadow_enabled = false
			n.add_child(l)
	else:
		var mi := MeshInstance3D.new()
		mi.mesh = _mesh(type)
		mi.material_override = model_mats.get(type, mat)
		n = mi
		g = mi
	n.rotation_order = EULER_ORDER_YXZ
	n.position = at
	g.set_instance_shader_parameter("glow_col", GLOW.get(type, Color.WHITE))
	add_child(n)
	nodes[id] = n
	geos[id] = g
	return n


## A trot made from the gallop: every bone's run key pulled toward its idle pose by (1 - TROT_STRIDE), so the paws
## travel TROT_STRIDE as far per beat. The clip goes into the model's (shared, imported) library once.
static func _make_trot(ap: AnimationPlayer) -> void:
	var run := ap.get_animation("run")
	var idle := ap.get_animation("idle")
	var trot := run.duplicate(true) as Animation
	var k := TROT_STRIDE
	for t in trot.get_track_count():
		var path := trot.track_get_path(t)
		var ty := trot.track_get_type(t)
		var it := idle.find_track(path, ty)
		if it < 0: continue
		for i in trot.track_get_key_count(t):
			match ty:
				Animation.TYPE_ROTATION_3D:
					var q: Quaternion = trot.track_get_key_value(t, i)
					trot.track_set_key_value(t, i, idle.rotation_track_interpolate(it, 0.0).slerp(q, k))
				Animation.TYPE_POSITION_3D:
					var pv: Vector3 = trot.track_get_key_value(t, i)
					trot.track_set_key_value(t, i, idle.position_track_interpolate(it, 0.0).lerp(pv, k))
	var lib := ap.get_animation_library(ap.find_animation_library(run))
	lib.add_animation("trot", trot)


## Pick a rigged model's clip from the rules state. Wind-ups and strikes are scrubbed by their progress so the clip
## lands with the hit; the loops run at a rate that follows the enemy's ground speed.
func _animate(id: int, e: Dictionary) -> void:
	var ap: AnimationPlayer = anims[id]
	var D: Dictionary = e.D
	var t := JS.num(e, "t")
	var st: String = e.state
	var p := Vector3(e.x, 0, e.z)
	var dt := get_process_delta_time()
	var sp: Array = speeds.get(id, [p, 0.0])
	if dt > 0: sp[1] = lerpf(sp[1], minf(sp[0].distance_to(p) / dt, 12.0), 0.15)
	sp[0] = p
	speeds[id] = sp
	var v: float = sp[1]
	var clip := ""
	var seek := -1.0
	var rate := 1.0
	match e.type:
		"gloam":
			if st == "windup":
				clip = "attack"
				seek = clampf(1.0 - (JS.num(e, "windEnd") - t) / float(D.windup), 0.0, 1.0) * 0.83
			elif JS.num(e, "strikeT") > 0:
				clip = "attack"
				seek = 0.83 + (1.0 - JS.num(e, "strikeT") / 0.22) * 0.83
			elif v > 0.3:
				# hysteresis so a hound hovering near TROT_UNDER doesn't flicker between gaits
				var galloping := ap.assigned_animation == "run"
				if v < TROT_UNDER - (0.3 if galloping else 0.0):
					clip = "trot"; rate = clampf(v / (GALLOP * TROT_STRIDE), 0.35, 1.5)
				else:
					clip = "run"; rate = clampf(v / GALLOP, 0.35, 1.4)
			else:
				clip = "idle"
		"snuffer":
			if JS.truthy(e.get("beamed")): clip = "beamed"
			elif JS.num(e, "snuffT") > 0: clip = "snuff"
			else:
				clip = "walk"; rate = clampf(v / 2.0, 0.4, 1.8)
		"lampEater":
			match st:
				"roar": clip = "roar"
				"drink": clip = "drink"
				"lampTell": clip = "tell"
				"lampLunge": clip = "lunge"
				"windup":
					clip = "lunge"
					seek = clampf(1.0 - (JS.num(e, "windEnd") - t) / float(D.windup), 0.0, 1.0) * 0.5
				_:
					clip = "walk"; rate = clampf(v / 1.5, 0.4, 1.6)
	if ap.assigned_animation != clip: ap.play(clip, 0.2)
	ap.speed_scale = rate
	if seek >= 0: ap.seek(seek, true)


func _rig_mat(type: String, mi: MeshInstance3D) -> ShaderMaterial:
	if rig_mats.has(type): return rig_mats[type]
	var src = mi.get_active_material(0)
	var sm := ShaderMaterial.new()
	sm.shader = load("res://shaders/enemy_pbr.gdshader")
	if src is BaseMaterial3D:
		sm.set_shader_parameter("albedo_tex", src.albedo_texture)
		sm.set_shader_parameter("orm_tex", src.roughness_texture)
		sm.set_shader_parameter("normal_tex", src.normal_texture)
	sm.set_shader_parameter("glass_gain", RIGGED[type].get("glass", 0.0))
	rig_mats[type] = sm
	return sm


func _id(e) -> int:
	return e.get_instance_id() if e is Object else hash(e.get("id", e.get("seed", 0)))


## enemyView.js poseEnemy.
func _pose(id: int, n: Node3D, g: GeometryInstance3D, e: Dictionary) -> void:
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
		var lc: Color = Color("ffd27a") if int(JS.num(e, "lvl")) == BLAZING else GLOW.lampEater
		g.set_instance_shader_parameter("glow_col", lc)
		var lamps: OmniLight3D = n.get_node_or_null("Lamps")
		if lamps:
			lamps.light_color = lc
			lamps.light_energy = 1.2 * (1.0 + 0.3 * maxf(hot, 0.0))
	if anims.has(id):
		_animate(id, e)
		sy = 1.0; sxz = 1.0; tilt = 0.0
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
	g.set_instance_shader_parameter("lvl", JS.num(e, "lvl"))
	g.set_instance_shader_parameter("eye", eye)
	g.set_instance_shader_parameter("hot", hot)
	g.set_instance_shader_parameter("flash", fl)
	g.set_instance_shader_parameter("alpha", 1.0)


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
