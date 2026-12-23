class_name Kit
extends RefCounted
## The Drowned Coast kit (kit/harbour_kit.json, converted by tools/kit_to_json.mjs): decoded meshes per module and
## material, and its PBR materials, cached. Shared by the district view; the harbour spike (scripts/harbour.gd) decodes
## the same file its own way.

const TEX_DIR := "res://assets/drowned-coast/"
const TANGENT_W := -1.0         # V is flipped (see _geometry), so the binormal flips with it

var K: Dictionary
var meshes := {}                # "module|material" -> ArrayMesh
var mats := {}


func _init() -> void:
	K = JSON.parse_string(FileAccess.get_file_as_string("res://kit/harbour_kit.json"))


## The module's parts: [[material name, ArrayMesh], ...]
func parts(module: String) -> Array:
	var out: Array = []
	for mname in K.modules[module]:
		var key: String = module + "|" + mname
		if not meshes.has(key): meshes[key] = _geometry(K.modules[module][mname])
		out.append([mname, meshes[key]])
	return out


func aabb(module: String) -> AABB:
	var box := AABB()
	var first := true
	for p in parts(module):
		var b: AABB = p[1].get_aabb()
		box = b if first else box.merge(b)
		first = false
	return box


func material(name: String) -> Material:
	return _material(name)


func _geometry(d: Dictionary) -> ArrayMesh:
	var p := Marshalls.base64_to_raw(d.pos)
	var nv := p.size() / 6
	var pos := PackedVector3Array()
	pos.resize(nv)
	for i in nv:
		pos[i] = Vector3(p.decode_s16(i * 6), p.decode_s16(i * 6 + 2), p.decode_s16(i * 6 + 4)) * 0.001
	var nb := Marshalls.base64_to_raw(d.nrm)
	var nrm := PackedVector3Array()
	nrm.resize(nv)
	for i in nv:
		nrm[i] = Vector3(_s8(nb, i * 3), _s8(nb, i * 3 + 1), _s8(nb, i * 3 + 2)).normalized()
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = pos
	arrays[Mesh.ARRAY_NORMAL] = nrm
	if d.has("uv"):
		var uf := Marshalls.base64_to_raw(d.uv).to_float32_array()
		var uv := PackedVector2Array()
		uv.resize(nv)
		for i in nv:
			uv[i] = Vector2(uf[i * 2], 1.0 - uf[i * 2 + 1])   # three.js loads textures flipped (flipY); Godot doesn't
		arrays[Mesh.ARRAY_TEX_UV] = uv
		var tb := Marshalls.base64_to_raw(d.tan)
		var tan := PackedFloat32Array()
		tan.resize(nv * 4)
		for i in nv:
			var tv := Vector3(_s8(tb, i * 4), _s8(tb, i * 4 + 1), _s8(tb, i * 4 + 2)).normalized()
			tan[i * 4] = tv.x
			tan[i * 4 + 1] = tv.y
			tan[i * 4 + 2] = tv.z
			tan[i * 4 + 3] = signf(_s8(tb, i * 4 + 3)) * TANGENT_W
		arrays[Mesh.ARRAY_TANGENT] = tan
	var ib := Marshalls.base64_to_raw(d.idx)
	var idx := PackedInt32Array()
	if d.get("idx32", false):
		idx = ib.to_int32_array()
	else:
		idx.resize(ib.size() / 2)
		for i in idx.size():
			idx[i] = ib.decode_u16(i * 2)
	# three.js fronts are counter-clockwise, Godot's are clockwise
	for i in range(0, idx.size(), 3):
		var tmp := idx[i + 1]
		idx[i + 1] = idx[i + 2]
		idx[i + 2] = tmp
	arrays[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


func _s8(b: PackedByteArray, o: int) -> float:
	return maxf(b.decode_s8(o) / 127.0, -1.0)


func _m4(a: Array) -> Transform3D:      # three.js Matrix4.fromArray: column-major
	return Transform3D(Basis(Vector3(a[0], a[1], a[2]), Vector3(a[4], a[5], a[6]), Vector3(a[8], a[9], a[10])),
		Vector3(a[12], a[13], a[14]))


func _tex(file: String) -> Texture2D:
	return load(TEX_DIR + file + ".webp")


func _material(name: String) -> Material:
	if mats.has(name):
		return mats[name]
	var d: Dictionary = K.materials[name]
	var m: BaseMaterial3D
	if d.has("base"):
		m = ORMMaterial3D.new()
		m.albedo_texture = _tex(d.base + "_base")
		m.orm_texture = _tex(d.orm + "_orm")
		m.normal_enabled = true
		m.normal_texture = _tex(d.normal + "_normal")
		m.ao_enabled = d.ao
		m.roughness = 1.0
		m.metallic = 1.0
	elif name == "DC_Amber_Emission":
		m = _glow_material()
	elif name == "DC_Glass_Lantern":
		m = StandardMaterial3D.new()
		m.albedo_color = Color(1.0, 0.75, 0.45, 0.35)
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.cull_mode = BaseMaterial3D.CULL_DISABLED
		m.roughness = 0.1
		m.emission_enabled = true
		m.emission = Color(1.0, 0.55, 0.2)
		m.emission_energy_multiplier = 0.6
	else:
		m = StandardMaterial3D.new()
		m.albedo_color = Color(d.color[0], d.color[1], d.color[2])
		m.roughness = d.rough
		m.metallic = d.metal
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mats[name] = m
	return m


func _glow_material() -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = Color(1.0, 0.5, 0.17)
	m.emission_enabled = true
	m.emission = Color(1.0, 0.5, 0.17)
	m.emission_energy_multiplier = 8.0     # the core burns near-white, as the PTR's (4, 2, 0.7) does after the clip
	return m
