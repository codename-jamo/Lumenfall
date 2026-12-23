class_name DistrictView
extends Node3D
## The night's district, built from the generated world (worldView.js): ground, buildings, street lamps, the Hearth,
## the beacon, water; and the planted lamps, synced each frame. build(W) once per night, sync_lamps() per frame.

const TEX_DIR := "res://assets/drowned-coast/"

var G: Dictionary
var world = null                 # the world dict this district was built from
var mats := {}
var lamp_nodes := {}             # planted lamp -> Node3D


func setup(g: Dictionary) -> void:
	G = g


func build(W) -> void:
	for c in get_children(): c.queue_free()
	lamp_nodes.clear()
	world = W
	if W == null: return
	var E: float = W.E
	# ground: cobbles over the whole district, brick-paved plaza
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(E + 40, E + 40)
	ground.mesh = pm
	ground.position = Vector3(E / 2, 0, E / 2)
	ground.material_override = _tri_material("DC_Cobble", 0.35)
	add_child(ground)
	# buildings: a box each, brick walls, a dark roof slab
	var walls := _tri_material("DC_Brick", 0.4)
	var roof := StandardMaterial3D.new()
	roof.albedo_color = Color(0.09, 0.08, 0.08)
	roof.roughness = 0.8
	for b in W.buildings:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(b.w, b.h, b.d)
		mi.mesh = bm
		mi.material_override = walls
		mi.position = Vector3(b.x, b.h / 2.0, b.z)
		mi.rotation.y = b.rot
		add_child(mi)
		var r := MeshInstance3D.new()
		var rm := BoxMesh.new()
		rm.size = Vector3(b.w + 0.3, 0.25, b.d + 0.3)
		r.mesh = rm
		r.material_override = roof
		r.position = Vector3(b.x, b.h + 0.12, b.z)
		r.rotation.y = b.rot
		add_child(r)
	# street lamps, house lanterns, the Hearth and the beacon as glowing posts
	for l in W.streetLamps:
		var n := _post(Color(1.0, 0.6, 0.3) if l.lit else Color(0.15, 0.05, 0.03), 4.0)
		n.position = Vector3(l.x, 0, l.z)
		add_child(n)
	var h := _post(Color(1.0, 0.55, 0.25), 3.0, 0.6)
	h.position = Vector3(W.hearth.x, 0, W.hearth.z)
	add_child(h)
	var bc := _post(Color(1.0, 0.85, 0.6), 7.0, 0.8)
	bc.position = Vector3(W.beacon.x, 0, W.beacon.z)
	add_child(bc)
	for w in W.water:
		var wm := MeshInstance3D.new()
		var q := PlaneMesh.new()
		q.size = Vector2(w.x1 - w.x0, w.z1 - w.z0)
		wm.mesh = q
		wm.position = Vector3((w.x0 + w.x1) / 2, -0.3, (w.z0 + w.z1) / 2)
		var mm := StandardMaterial3D.new()
		mm.albedo_color = Color(0.02, 0.04, 0.05)
		mm.roughness = 0.05
		mm.metallic = 0.3
		wm.material_override = mm
		add_child(wm)


func _post(glow: Color, height: float, head := 0.3) -> Node3D:
	var n := Node3D.new()
	var p := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.06
	c.bottom_radius = 0.09
	c.height = height
	p.mesh = c
	p.position.y = height / 2
	p.material_override = _iron()
	n.add_child(p)
	var g := MeshInstance3D.new()
	var s := SphereMesh.new()
	s.radius = head * 0.5
	s.height = head
	g.mesh = s
	g.position.y = height + head * 0.3
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = glow
	m.emission_enabled = true
	m.emission = glow
	m.emission_energy_multiplier = 4.0
	g.material_override = m
	g.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	n.add_child(g)
	return n


func _iron() -> StandardMaterial3D:
	if not mats.has("iron"):
		var m := StandardMaterial3D.new()
		m.albedo_color = Color(0.05, 0.05, 0.05)
		m.metallic = 0.8
		m.roughness = 0.5
		mats.iron = m
	return mats.iron


## A Drowned Coast PBR set mapped in world space (triplanar), so any box gets bricks of the right size.
func _tri_material(name: String, scale: float) -> ORMMaterial3D:
	if mats.has(name): return mats[name]
	var m := ORMMaterial3D.new()
	m.albedo_texture = load(TEX_DIR + name + "_base.webp")
	m.orm_texture = load(TEX_DIR + name + "_orm.webp")
	m.normal_enabled = true
	m.normal_texture = load(TEX_DIR + name + "_normal.webp")
	m.roughness = 1.0
	m.metallic = 1.0
	m.uv1_triplanar = true
	m.uv1_world_triplanar = true
	m.uv1_scale = Vector3.ONE * scale
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mats[name] = m
	return m


func sync_lamps() -> void:
	# planted lamps (G.lamps): a post and a glowing head each
	var seen := {}
	for l in G.get("lamps", []):
		var id := hash([l.get("x"), l.get("z"), l.get("type")])
		seen[id] = true
		if not lamp_nodes.has(id):
			var n := _post(Color(1.0, 0.85, 0.55), 2.4)
			n.position = Vector3(l.x, 0, l.z)
			add_child(n)
			lamp_nodes[id] = n
	for id in lamp_nodes.keys():
		if not seen.has(id):
			lamp_nodes[id].queue_free()
			lamp_nodes.erase(id)
