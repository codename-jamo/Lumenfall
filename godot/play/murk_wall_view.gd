class_name MurkWallView
extends Node3D
## view/murkWall.js (v8.16): the First Round's walls of Murk (feedback #36). Each wall the tutorial holds up across a
## street (G.fr.walls, rules/first_round.gd) is a short stretch of the surge's smog wall (shaders/tide.gdshader, three
## layers stacked into the closed side). A wall that lifts sinks and fades over ~1.5 s. View only: reads G.fr.

const LAYERS := [{off = 0.0, op = 0.9}, {off = 0.7, op = 0.95}, {off = 1.6, op = 1.0}]
const H := 11.0   # plane height (the tide's ragged top sits at about half to nine-tenths of it)

var src = null    # the G.fr.walls array the meshes were built for
var items := []
var shader: Shader = preload("res://shaders/tide.gdshader")


func _build(walls: Array) -> void:
	for c in get_children(): c.queue_free()
	items = []
	for w in walls:
		var len: float = GMath.hypot(w.x1 - w.x0, w.z1 - w.z0) + 1.2
		var yaw := atan2(w.x1 - w.x0, w.z1 - w.z0) + PI / 2   # the plane's width runs along the wall
		var meshes := []
		for i in LAYERS.size():
			var L: Dictionary = LAYERS[i]
			var m := MeshInstance3D.new()
			var q := QuadMesh.new()
			q.size = Vector2(len, H)
			m.mesh = q
			var mat := ShaderMaterial.new()
			mat.shader = shader
			mat.set_shader_parameter("uLayer", float(i))
			mat.set_shader_parameter("uOpacity", L.op)
			mat.render_priority = 3 + (LAYERS.size() - i)
			m.material_override = mat
			m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			# into the closed side by L.off: the front layer stands on the wall's line
			m.position = Vector3((w.x0 + w.x1) / 2 - w.nx * L.off, H / 2 - 0.4, (w.z0 + w.z1) / 2 - w.nz * L.off)
			m.rotation = Vector3(0, yaw, 0)
			add_child(m)
			meshes.append(m)
		items.append({w = w, meshes = meshes, a = 1.0 if w.active else 0.0})
	src = walls


func sync(G: Dictionary, dt: float) -> void:
	var T = G.get("fr")
	var walls = T.get("walls") if T != null else null
	if walls == null or G.get("world") == null or not JS.truthy(G.world.get("authored")):
		visible = false
		return
	if not is_same(walls, src): _build(walls)
	var any := false
	for it in items:
		var want := 1.0 if it.w.active else 0.0
		it.a += (want - it.a) * minf(1.0, dt * (4.0 if want > it.a else 1.6))
		if absf(it.a - want) < 0.003: it.a = want
		var vis: bool = it.a > 0.01
		for i in it.meshes.size():
			var m: MeshInstance3D = it.meshes[i]
			m.visible = vis
			if not vis: continue
			m.material_override.set_shader_parameter("uOpacity", LAYERS[i].op * it.a)
			m.position.y = H / 2 - 0.4 - (1.0 - it.a) * 4   # a lifting wall sinks as it thins
		any = any or vis
	visible = any
