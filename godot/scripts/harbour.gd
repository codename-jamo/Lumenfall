extends Node3D
## Godot spike: the PTR harbour test (probe/web/src/view/harbour.js) rebuilt in Godot 4 Forward+.
## Same Drowned Coast kit (kit/harbour_kit.json, converted by tools/kit_to_json.mjs), same textures, same street
## layout and walking. What differs is the renderer: every lamp casts real shadows, SDFGI bounces their light,
## volumetric fog scatters it, SSR reflects it in the water.
## The game's light rule (LightField) decides Dark/Dim/Lit/Blazing; the same lamp list drives the OmniLights, so
## relighting a lamp (E) changes both what you see and what the rules say.
##
## Keys: click to look, WASD walk, Shift sprint, G fly (E/Q up/down while flying), E relight/snuff the nearest lamp,
## N night/dusk, F fog, P glow+grade, H shadows, I global illumination, R light rings, U hide UI.
## Command line (after --): --view=x,z,yaw,pitch[,y]  --time=dusk  --set=fog:0,gi:0,rings:1  --shot=path.png
##   --bench  --warm=N (frames before the shot/bench)

const HOUSES := 4
const PERIOD := 12.0
const EYE := 1.62
const MOVE_SPEED := 4.4
const SPRINT_SPEED := 6.8
const TEX_DIR := "res://assets/drowned-coast/"
const TANGENT_W := -1.0         # V is flipped (see _geometry), so the binormal flips with it

# street lamps and the lantern, as the rules see them (DATA.streetLamps, the player at full oil)
const LAMP_LIT := 5.4
const LAMP_DIM := 7.0
const GLOW_LIT := 3.8
const GLOW_DIM := 7.0

const C_FOG := Color("#132b2d")
const C_DIM := Color("#5e4527")
const C_LIT := Color("#c07f2c")
const C_BLAZE := Color("#ffe6a6")

var K: Dictionary
var S := {time = "night", fog = true, post = true, shadows = true, gi = true, rings = false, fly = false, ui = true}
var cam := {x = -3.5, z = 5.0, y = EYE, yaw = -1.15, pitch = 0.02}

var camera: Camera3D
var env: Environment
var sky_mat: ProceduralSkyMaterial
var moon: DirectionalLight3D
var carry: OmniLight3D
var lamps: Array = []           # [{pos, on, light, glow_mats: [StandardMaterial3D], rings: Decal}]
var lit_glass: StandardMaterial3D
var water_mat: StandardMaterial3D
var hud: Label
var panel: PanelContainer
var deck_y := 0.0
var blocks: Array = []
var piers: Array = []
var x_end := 0.0
var mats := {}
var stats := {tris = 0, meshes = 0}
var t := 0.0
var _rng_a := 7

# shot / bench
var args := {}
var frame_n := 0
var bench_ms: Array = []
var bench_gpu: Array = []

# The PTR's TIMES (harbour.js), converted: Godot light energy = three.js intensity / PI (Godot scales lights by PI).
# fog: the fog and background colour, linear (night = #132b2d). ambient: the PTR's hemisphere + env diffuse; refl: its
# env map intensity (here the sky, which only shows in reflections: the fog pass covers the background).
const TIMES := {
	night = {moon = 0.4, ambient = 14.0, refl = 0.35, lamps = 2.23, carry = 0.8, glass = 0.9,
		fog = Color(0.0065, 0.0242, 0.0262)},
	dusk = {moon = 0.7, ambient = 16.0, refl = 1.0, lamps = 1.27, carry = 0.0, glass = 0.6,
		fog = Color(0.11, 0.15, 0.17)},
}
const FOG_DENSITY := 0.026      # DATA.fog.density

var fog_mi: MeshInstance3D
var fog_mat: ShaderMaterial
var grade: ColorRect


func _ready() -> void:
	_parse_args()
	K = JSON.parse_string(FileAccess.get_file_as_string("res://kit/harbour_kit.json"))
	_build_environment()
	_build_street()
	_build_water_and_ground()
	_build_lights()
	_build_rings()
	_build_hud()
	camera = Camera3D.new()
	camera.fov = 72.0
	camera.near = 0.05
	camera.far = 300.0
	add_child(camera)
	camera.make_current()
	_apply_args()
	_refresh()
	if args.has("shot") or args.has("bench"):
		get_window().unfocusable = true
		RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)


# ---------------------------------------------------------------- kit decoding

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


func _rng() -> float:                   # core/math.js makeRng (mulberry32), so the same windows are lit
	_rng_a = (_rng_a + 0x6D2B79F5) & 0xFFFFFFFF
	var x := _rng_a
	x = ((x ^ (x >> 15)) * (x | 1)) & 0xFFFFFFFF
	x = (x ^ ((x + (((x ^ (x >> 7)) * (x | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF)) & 0xFFFFFFFF
	return float((x ^ (x >> 14)) & 0xFFFFFFFF) / 4294967296.0


# ---------------------------------------------------------------- materials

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


# ---------------------------------------------------------------- the street (same layout as harbour.js)

func _build_street() -> void:
	var items: Array = []
	var H: Array = K.layout.harbour
	var B: Array = K.layout.building
	for k in HOUSES:
		var tr := Transform3D(Basis(), Vector3(k * PERIOD, 0, 0))
		for e in B:
			items.append([e[0], tr * _m4(e[1])])
		for e in H:
			var mod: String = e[0]
			var a: Array = e[1]
			var x: float = a[12]
			if mod == "DC_Street_Cobble" or mod == "DC_Quay_Wall":
				continue
			if mod.begins_with("DC_Pier") or (mod.begins_with("DC_Prop") and a[14] > 6.6):
				if k % 2 == 0:
					items.append([mod, tr * _m4(a)])
				continue
			if (x >= -2 and x < PERIOD - 0.5) or mod == "DC_Lamp_Wall" or mod == "DC_Awning_Shop":
				items.append([mod, tr * _m4(a)])
	var cobble: Array = []
	var quay: Array = []
	for e in H:
		if e[0] == "DC_Street_Cobble" and cobble.is_empty():
			cobble = e[1]
		if e[0] == "DC_Quay_Wall" and quay.is_empty():
			quay = e[1]
	x_end = HOUSES * PERIOD + 3
	for xi in range(-6, int(x_end) + 1, 3):
		var x := float(xi)
		for z in [3.0, 6.0]:
			items.append(["DC_Street_Cobble", _at(cobble, x, z)])
		var in_alley := posmod(xi, int(PERIOD)) == 9 or xi < 0 or xi >= HOUSES * PERIOD
		if in_alley:
			for z in [0.0, -3.0]:
				items.append(["DC_Street_Cobble", _at(cobble, x, z)])
		items.append(["DC_Quay_Wall", _at(quay, x, quay[14])])

	var groups := {}                    # module -> [Transform3D], in first-seen order (as the JS Map)
	for it in items:
		if not groups.has(it[0]):
			groups[it[0]] = []
		groups[it[0]].append(it[1])

	lit_glass = StandardMaterial3D.new()
	lit_glass.albedo_color = Color(0.02, 0.022, 0.025)
	lit_glass.roughness = 0.2
	lit_glass.emission_enabled = true
	lit_glass.emission = Color(1.0, 0.52, 0.22)

	var root := Node3D.new()
	root.name = "Street"
	add_child(root)
	var lamp_xf: Array = groups.get("DC_Lamp_Wall", [])
	for xf in lamp_xf:
		var core: Array = K.lampCore
		lamps.append({pos = xf * Vector3(core[0], core[1], core[2]), on = true, glow_mats = []})

	for mod in groups:
		var list: Array = groups[mod]
		for mname in K.modules[mod]:
			var mesh := _geometry(K.modules[mod][mname])
			if mod == "DC_Pier_Timber" and mname.ends_with("_Atlas"):
				deck_y = mesh.get_aabb().end.y
			var glassy: bool = mname.contains("Glass") or mname == "DC_Amber_Emission"
			# per-lamp pieces that glow: separate meshes, so a snuffed lamp goes dark on its own
			if mod == "DC_Lamp_Wall" and (mname == "DC_Amber_Emission" or mname == "DC_Glass_Lantern"):
				for i in list.size():
					var mi := MeshInstance3D.new()
					mi.mesh = mesh
					var mat: Material = _material(mname).duplicate()
					mi.material_override = mat
					mi.transform = list[i]
					mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
					root.add_child(mi)
					lamps[i].glow_mats.append(mat)
				stats.tris += mesh.surface_get_array_index_len(0) / 3 * list.size()
				stats.meshes += list.size()
				continue
			var sets: Array = []
			if mname == "DC_Glass":
				var lit: Array = []
				var dark: Array = []
				for xf in list:
					(lit if _rng() < 0.45 else dark).append(xf)
				sets = [[_material(mname), dark], [lit_glass, lit]]
			else:
				sets = [[_material(mname), list]]
			for s in sets:
				if s[1].is_empty():
					continue
				var mm := MultiMesh.new()
				mm.transform_format = MultiMesh.TRANSFORM_3D
				mm.mesh = mesh
				mm.instance_count = s[1].size()
				for i in s[1].size():
					mm.set_instance_transform(i, s[1][i])
				var mmi := MultiMeshInstance3D.new()
				mmi.name = mod + "|" + mname
				mmi.multimesh = mm
				mmi.material_override = s[0]
				mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF if glassy else GeometryInstance3D.SHADOW_CASTING_SETTING_ON
				root.add_child(mmi)
				stats.tris += mesh.surface_get_array_index_len(0) / 3 * s[1].size()
				stats.meshes += 1

	for k in HOUSES:
		blocks.append([k * PERIOD - 0.45, k * PERIOD + 9.6, -6.4, 0.45])
	for k in range(0, HOUSES, 2):
		piers.append([k * PERIOD + 3.25, k * PERIOD + 5.75])


func _at(a: Array, x: float, z: float) -> Transform3D:
	var m := _m4(a)
	m.origin.x = x
	m.origin.z = z
	return m


func _build_water_and_ground() -> void:
	var noise := FastNoiseLite.new()
	noise.frequency = 0.02
	noise.fractal_octaves = 3
	var nt := NoiseTexture2D.new()
	nt.width = 512
	nt.height = 512
	nt.seamless = true
	nt.as_normal_map = true
	nt.bump_strength = 6.0
	nt.noise = noise
	water_mat = StandardMaterial3D.new()
	water_mat.albedo_color = Color(0.006, 0.018, 0.02)
	water_mat.roughness = 0.08
	water_mat.normal_enabled = true
	water_mat.normal_texture = nt
	water_mat.normal_scale = 0.35
	water_mat.uv1_scale = Vector3(40, 20, 1)
	var water := MeshInstance3D.new()
	var wp := PlaneMesh.new()
	wp.size = Vector2(400, 200)
	water.mesh = wp
	water.material_override = water_mat
	water.position = Vector3(HOUSES * PERIOD / 2, K.seaY, 106)
	add_child(water)
	var ground := MeshInstance3D.new()
	var gp := PlaneMesh.new()
	gp.size = Vector2(400, 120)
	ground.mesh = gp
	var gm := StandardMaterial3D.new()
	gm.albedo_color = Color(0.02, 0.019, 0.018)
	gm.roughness = 0.95
	ground.material_override = gm
	ground.position = Vector3(HOUSES * PERIOD / 2, -0.02, -54)
	add_child(ground)


# ---------------------------------------------------------------- lights and environment

func _build_environment() -> void:
	sky_mat = ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.02, 0.03, 0.036)
	sky_mat.sky_horizon_color = Color(0.055, 0.075, 0.085)
	sky_mat.ground_horizon_color = Color(0.04, 0.035, 0.03)
	sky_mat.ground_bottom_color = Color(0.01, 0.01, 0.01)
	sky_mat.sun_angle_max = 3.0
	var sky := Sky.new()
	sky.sky_material = sky_mat
	env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	# the PTR's hemisphere light: teal sky over a warm ground, averaged (the sky adds the reflections)
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.16, 0.24, 0.27).lerp(Color(0.35, 0.22, 0.12), 0.3)
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	# as the PTR's 'srgb' display: linear scene, bloom in linear, sRGB encode, then the grade (shaders/grade.gdshader)
	env.tonemap_mode = Environment.TONE_MAPPER_LINEAR
	env.tonemap_exposure = 1.0
	env.glow_blend_mode = Environment.GLOW_BLEND_MODE_ADDITIVE
	env.glow_hdr_threshold = 0.85
	env.glow_hdr_scale = 2.0
	env.glow_intensity = 0.3
	env.glow_strength = 1.0
	env.glow_bloom = 0.0
	for i in range(7):                  # levels 1..7 are indices 0..6
		env.set_glow_level(i, 1.0 if i >= 1 and i <= 5 else 0.0)
	env.ssao_intensity = 1.5
	env.ssr_max_steps = 96
	env.sdfgi_use_occlusion = true
	env.sdfgi_bounce_feedback = 0.6
	env.sdfgi_min_cell_size = 0.15
	# distance fog: the fog pass (shaders/fog.gdshader, the PTR's FogExp2). Volumetric fog only catches the lamps.
	env.fog_enabled = false
	env.volumetric_fog_density = 0.006
	env.volumetric_fog_albedo = Color(1, 1, 1)
	env.volumetric_fog_emission = Color(0, 0, 0)
	env.volumetric_fog_anisotropy = 0.6
	env.volumetric_fog_length = 40.0
	env.volumetric_fog_gi_inject = 0.0
	env.volumetric_fog_sky_affect = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)
	fog_mat = ShaderMaterial.new()
	fog_mat.shader = load("res://shaders/fog.gdshader")
	fog_mat.set_shader_parameter("density", FOG_DENSITY)
	fog_mat.render_priority = 127
	var quad := QuadMesh.new()
	quad.size = Vector2(2, 2)
	fog_mi = MeshInstance3D.new()
	fog_mi.mesh = quad
	fog_mi.material_override = fog_mat
	fog_mi.extra_cull_margin = 16384.0
	fog_mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(fog_mi)
	var layer := CanvasLayer.new()
	layer.layer = -1                    # under the HUD
	add_child(layer)
	grade = ColorRect.new()
	grade.set_anchors_preset(Control.PRESET_FULL_RECT)
	grade.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var gm := ShaderMaterial.new()
	gm.shader = load("res://shaders/grade.gdshader")
	grade.material = gm
	layer.add_child(grade)


func _build_lights() -> void:
	moon = DirectionalLight3D.new()
	moon.light_color = Color(0.55, 0.66, 0.80)
	moon.shadow_enabled = true
	moon.directional_shadow_max_distance = 70.0
	moon.shadow_blur = 1.5
	moon.light_volumetric_fog_energy = 0.0   # the haze is the fog pass's flat colour; only lamps light the volume
	add_child(moon)
	moon.look_at_from_position(Vector3(HOUSES * PERIOD / 2 - 14, 26, 30), Vector3(HOUSES * PERIOD / 2, 0, 0))
	for L in lamps:
		var l := OmniLight3D.new()
		l.light_color = Color(1.0, 0.6, 0.3)
		l.omni_range = 16.0
		l.omni_attenuation = 2.0          # inverse square, as three.js decay 2
		l.shadow_enabled = true
		l.shadow_bias = 0.05
		l.shadow_normal_bias = 1.5
		l.light_size = 0.04
		l.light_volumetric_fog_energy = 3.0
		l.position = L.pos
		add_child(l)
		L.light = l
	carry = OmniLight3D.new()
	carry.light_color = Color(1.0, 0.7, 0.42)
	carry.omni_range = 9.0
	carry.omni_attenuation = 2.0
	carry.shadow_enabled = true
	carry.light_size = 0.03
	carry.light_volumetric_fog_energy = 1.0
	add_child(carry)


func _ring_texture() -> ImageTexture:
	var n := 512
	var img := Image.create(n, n, false, Image.FORMAT_RGBA8)
	var lit_r := LAMP_LIT / LAMP_DIM
	for j in n:
		for i in n:
			var r := Vector2(i + 0.5 - n / 2.0, j + 0.5 - n / 2.0).length() / (n / 2.0)
			var c := Color(0, 0, 0, 0)
			if r <= 1.0 and r > 1.0 - 0.025:
				c = Color(C_DIM.r * 2.2, C_DIM.g * 2.2, C_DIM.b * 2.2, 0.9)
			elif r <= lit_r and r > lit_r - 0.03:
				c = Color(C_LIT.r * 1.6, C_LIT.g * 1.6, C_LIT.b * 1.6, 0.95)
			img.set_pixel(i, j, c)
	img.generate_mipmaps()
	return ImageTexture.create_from_image(img)


func _build_rings() -> void:
	var tex := _ring_texture()
	for L in lamps:
		var d := Decal.new()
		d.size = Vector3(LAMP_DIM * 2, 0.8, LAMP_DIM * 2)   # flat: the ground only, not the walls
		d.texture_albedo = tex
		d.texture_emission = tex
		d.emission_energy = 1.5
		d.position = Vector3(L.pos.x, 0.0, L.pos.z)
		d.visible = false
		add_child(d)
		L.rings = d


func _sources() -> Array:
	var s: Array = [LightField.source(cam.x, cam.z, GLOW_LIT, GLOW_DIM, true)]
	for L in lamps:
		if L.on:
			s.append(LightField.source(L.pos.x, L.pos.z, LAMP_LIT, LAMP_DIM))
	return s


func _set_lamp(L: Dictionary, on: bool) -> void:
	L.on = on
	L.light.visible = on
	for m in L.glow_mats:
		m.emission_energy_multiplier = (8.0 if m.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED else 0.6) if on else 0.0
		if m.shading_mode == BaseMaterial3D.SHADING_MODE_UNSHADED:
			m.albedo_color = Color(1.0, 0.5, 0.17) if on else Color(0.08, 0.05, 0.03)
	L.rings.visible = S.rings and on


# ---------------------------------------------------------------- settings

func _refresh() -> void:
	var P: Dictionary = TIMES[S.time]
	moon.light_energy = P.moon
	sky_mat.sky_energy_multiplier = P.refl
	env.ambient_light_energy = P.ambient
	fog_mat.set_shader_parameter("fog_color", Vector3(P.fog.r, P.fog.g, P.fog.b))
	carry.light_energy = P.carry
	carry.visible = P.carry > 0.0
	lit_glass.emission_energy_multiplier = P.glass
	fog_mi.visible = S.fog
	env.volumetric_fog_enabled = S.fog
	env.glow_enabled = S.post
	grade.visible = S.post
	env.sdfgi_enabled = S.gi
	env.ssil_enabled = S.gi
	env.ssao_enabled = true
	env.ssr_enabled = true
	moon.shadow_enabled = S.shadows
	carry.shadow_enabled = S.shadows
	for L in lamps:
		L.light.shadow_enabled = S.shadows
		L.rings.visible = S.rings and L.on
	panel.visible = S.ui


func _unhandled_input(e: InputEvent) -> void:
	if e is InputEventMouseButton and e.pressed:
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	elif e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		cam.yaw -= e.relative.x * 0.0022
		cam.pitch = clampf(cam.pitch - e.relative.y * 0.0022, -1.45, 1.45)
	elif e is InputEventKey and e.pressed and not e.echo:
		match e.physical_keycode:
			KEY_ESCAPE: Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
			KEY_N: S.time = "dusk" if S.time == "night" else "night"
			KEY_F: S.fog = not S.fog
			KEY_P: S.post = not S.post
			KEY_H: S.shadows = not S.shadows
			KEY_I: S.gi = not S.gi
			KEY_R: S.rings = not S.rings
			KEY_U: S.ui = not S.ui
			KEY_G:
				S.fly = not S.fly
				if not S.fly:
					cam.y = EYE
			KEY_E:
				if not S.fly:
					_toggle_nearest_lamp()
			_: return
		_refresh()


func _toggle_nearest_lamp() -> void:
	var best: Dictionary = {}
	var bd := 3.5
	for L in lamps:
		var d := Vector2(L.pos.x - cam.x, L.pos.z - cam.z).length()
		if d < bd:
			bd = d
			best = L
	if not best.is_empty():
		_set_lamp(best, not best.on)


# ---------------------------------------------------------------- walking (as harbour.js)

func _blocked(x: float, z: float) -> bool:
	if S.fly:
		return false
	for b in blocks:
		if x > b[0] and x < b[1] and z > b[2] and z < b[3]:
			return true
	if z > 6.05:
		var on_pier := false
		for p in piers:
			if x > p[0] and x < p[1] and z < 15.4:
				on_pier = true
		if not on_pier:
			return true
	return x < -14 or x > x_end + 9 or z < -12


func _move(dt: float) -> void:
	var sprint := Input.is_physical_key_pressed(KEY_SHIFT)
	var sp := (SPRINT_SPEED if sprint else MOVE_SPEED) * (2.0 if S.fly else 1.0)
	var f := 0.0
	var s := 0.0
	if Input.is_physical_key_pressed(KEY_W) or Input.is_physical_key_pressed(KEY_UP): f += 1
	if Input.is_physical_key_pressed(KEY_S) or Input.is_physical_key_pressed(KEY_DOWN): f -= 1
	if Input.is_physical_key_pressed(KEY_D): s += 1
	if Input.is_physical_key_pressed(KEY_A): s -= 1
	if Input.is_physical_key_pressed(KEY_LEFT): cam.yaw += dt * 1.8
	if Input.is_physical_key_pressed(KEY_RIGHT): cam.yaw -= dt * 1.8
	var fx := -sin(cam.yaw)
	var fz := -cos(cam.yaw)
	var rx := cos(cam.yaw)
	var rz := -sin(cam.yaw)
	var n := Vector2(f, s).length()
	if n == 0.0: n = 1.0
	var dx := (fx * f + rx * s) / n * sp * dt
	var dz := (fz * f + rz * s) / n * sp * dt
	if not _blocked(cam.x + dx, cam.z): cam.x += dx
	if not _blocked(cam.x, cam.z + dz): cam.z += dz
	if S.fly:
		if Input.is_physical_key_pressed(KEY_E) or Input.is_physical_key_pressed(KEY_SPACE): cam.y += sp * dt
		if Input.is_physical_key_pressed(KEY_Q): cam.y = maxf(0.3, cam.y - sp * dt)
	else:
		cam.y = EYE + (deck_y if cam.z > 6.05 else 0.0)
	camera.position = Vector3(cam.x, cam.y, cam.z)
	camera.rotation = Vector3(cam.pitch, cam.yaw, 0)


# ---------------------------------------------------------------- frame

func _process(dt: float) -> void:
	dt = minf(dt, 0.05)
	t += dt
	_move(dt)
	water_mat.uv1_offset = Vector3(t * 0.012, t * 0.007, 0)
	for i in lamps.size():
		var flick := 1.0 + 0.04 * sin(t * 23.0 + i * 1.7) + 0.03 * sin(t * 7.3 + i)
		lamps[i].light.light_energy = TIMES[S.time].lamps * flick
	var fx := -sin(cam.yaw)
	var fz := -cos(cam.yaw)
	carry.position = Vector3(cam.x + fx * 0.3 + cos(cam.yaw) * 0.3, cam.y - 0.45, cam.z + fz * 0.3 - sin(cam.yaw) * 0.3)
	_update_hud()
	_tick_tools(dt)


func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	panel = PanelContainer.new()
	var sb := StyleBoxFlat.new()
	sb.bg_color = Color(0.024, 0.047, 0.05, 0.82)
	sb.border_color = Color("#5a4425")
	sb.set_border_width_all(1)
	sb.set_content_margin_all(8)
	panel.add_theme_stylebox_override("panel", sb)
	panel.position = Vector2(10, 10)
	layer.add_child(panel)
	hud = Label.new()
	hud.add_theme_font_size_override("font_size", 13)
	hud.add_theme_color_override("font_color", Color("#f3e3c0"))
	panel.add_child(hud)


func _update_hud() -> void:
	if not S.ui:
		return
	var level := LightField.level_at(_sources(), cam.x, cam.z)
	var on := 0
	for L in lamps:
		if L.on: on += 1
	var vp := get_viewport().get_viewport_rid()
	hud.text = "HARBOUR TEST · Godot %s Forward+ · same Drowned Coast kit\n" % Engine.get_version_info().string + \
		"%d fps · GPU %.1f ms · %d draw calls · %dk tris drawn\n" % [Engine.get_frames_per_second(),
			RenderingServer.viewport_get_measured_render_time_gpu(vp),
			Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
			Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME) / 1000] + \
		"scene: %dk tris in %d meshes · %d/%d lamps lit, all casting shadows\n" % [stats.tris / 1000, stats.meshes, on, lamps.size()] + \
		"%s · fog %s · glow %s · shadows %s · GI %s · rings %s\n" % [S.time, _o(S.fog), _o(S.post), _o(S.shadows), _o(S.gi), _o(S.rings)] + \
		"light here: %s   (you x %.1f z %.1f)\n" % [LightField.NAMES[level].to_upper(), cam.x, cam.z] + \
		"click look · WASD · shift sprint · E relight lamp · N dusk · F fog · P glow · H shadows · I GI · R rings · G fly · U hide"


func _o(b: bool) -> String:
	return "on" if b else "off"


# ---------------------------------------------------------------- shots and bench (for tools, not players)

func _parse_args() -> void:
	for a in OS.get_cmdline_user_args():
		var kv: PackedStringArray = a.trim_prefix("--").split("=", true, 1)
		args[kv[0]] = kv[1] if kv.size() > 1 else "1"


func _apply_args() -> void:
	if args.has("view"):
		var v: PackedStringArray = args.view.split(",")
		cam.x = float(v[0]); cam.z = float(v[1]); cam.yaw = float(v[2]); cam.pitch = float(v[3])
		if v.size() > 4:
			S.fly = true
			cam.y = float(v[4])
	if args.has("time"):
		S.time = args.time
	if args.has("set"):
		for kv in args.set.split(","):
			var p: PackedStringArray = kv.split(":")
			S[p[0]] = p[1] == "1"
	if args.has("snuff"):
		for i in args.snuff.split(","):
			_set_lamp(lamps[int(i)], false)
	_move(0.0)


func _tick_tools(dt: float) -> void:
	if not (args.has("shot") or args.has("bench")):
		return
	frame_n += 1
	var warm := int(args.get("warm", "150"))
	if args.has("bench") and frame_n > warm and frame_n <= warm + 240:
		bench_ms.append(dt * 1000.0)
		bench_gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(get_viewport().get_viewport_rid()))
	var done_at := warm + (240 if args.has("bench") else 0) + 1
	if frame_n < done_at:
		return
	if args.has("shot"):
		var img := get_viewport().get_texture().get_image()
		img.save_png(args.shot)
		print("[Shot] ", args.shot, " ", img.get_size())
	if args.has("bench"):
		bench_ms.sort()
		bench_gpu.sort()
		var mean := 0.0
		for x in bench_ms: mean += x
		mean /= bench_ms.size()
		print("[Bench] %s frames=%d meanMs=%.2f medianMs=%.2f worstMs=%.2f gpuMedianMs=%.2f drawCalls=%d tris=%d lamps=%d" % [
			get_viewport().get_visible_rect().size, bench_ms.size(), mean, bench_ms[bench_ms.size() / 2],
			bench_ms[-1], bench_gpu[bench_gpu.size() / 2],
			Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
			Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME), lamps.size()])
	get_tree().quit()
