class_name Viewmodel
extends Node
## The first-person viewmodel (view/viewmodel.js): the lantern in your off hand with your class's fist, sleeve and cuff,
## its glass brightness, flicker and sputter showing oil, the heat needle, the curved oil gauge, and the beam cone in
## the world. Drawn in its own world (a transparent SubViewport over the 3D view, under the HUD) with its own camera
## (fov 55) and lights, as the web draws it in its own scene, so it never clips into walls.
## Lamplighter and Keeper use the PTR's Blender-baked PBR sets (vmPbr.js); Arc-wright and Tinkerer use the older
## vertex-coloured set with the warm rim light (avatarModels.js viewmodelLantern). Data: viewmodel/vm.json
## (tools/vm_to_json.mjs).

const PBR_SETS := {lamplighter = {halo = 1.0, glow = 1.0, tint = Color(1.0, 0.72, 0.4)},
	keeper = {halo = 0.25, glow = 0.6, tint = Color(0.28, 0.2, 0.11)}}
# vmPbr.js VMK (live-tuned on the web)
const K := {flame = 0.18, glassEmit = 0.12, glassGlow = 0.10, glassOpacity = 0.2, halo = 0.6}
const FLAME_LIGHT := 1.0         # Godot energy for VMK.flame (three's physically based point light)
## The Lamplighter's lantern: "refined" (refined_lantern.gd) or "original" (the baked one from vm.json). The original is
## also what you get if the refined files are missing. play.gd: --lantern=original|refined.
const LANTERN := "refined"
const PLAYING := ["walk", "stand", "boss", "bossIntro"]

var G: Dictionary
var VM: Dictionary
var vp: SubViewport
var vm_box: SubViewportContainer   # hidden while you watch a teammate (main.js render: !G.watching)
var cam: Camera3D
var root := Node3D.new()         # the viewmodel root (web: g)
var L := Node3D.new()            # the lantern group
var arm: Node3D
var flame: MeshInstance3D
var flame_mat: StandardMaterial3D
var needle_pivot: Node3D
var halo: MeshInstance3D
var halo_mat: StandardMaterial3D
var gauge: MeshInstance3D
var gauge_mat: ShaderMaterial
var gauge_plate_mat: ShaderMaterial   # v8.16 the dark plate behind the gauge
var flame_light: OmniLight3D
var moon: DirectionalLight3D
var env: Environment
var glass_pbr: StandardMaterial3D
var glow_mat: StandardMaterial3D
var basic_glass: StandardMaterial3D
var rim_mats: Array = []
var lantern := LANTERN
var refined: RefinedLantern      # set while the refined lantern is drawn; null for the original and the other classes
var gear: Node3D
var spark: Node3D
var beam: MeshInstance3D
var beam_inner: MeshInstance3D
var beam_mat: ShaderMaterial
var beam_inner_mat: ShaderMaterial

var cls := ""
var is_pbr := false
var halo_k := 1.0
var glow_k := 1.0
var pane_k := 1.0                         # the refined lantern's panes glow less, so its flame reads
var glass_col := Color(1, 0.86, 0.55)    # viewmodel.js glassMat.color: the oil brightness, drives glass, glow and light
var base := Vector3(0.22, -0.04, -0.62)
var t := 0.0
var sway_x := 0.0
var sway_y := 0.0
var raise := 0.0
var sput_t := 0.0
var sput_next := 0.0
var sput_k := 0.0
var steady_t := 0.0
var cast_mem := {}
var gauge_state := {alpha = 0.0, fill = 1.0, mode = "steady", visible = false}
var beam_on := 0.0
var tex_cache := {}


func setup(g: Dictionary, main_cam: Camera3D, parent: Node) -> void:
	G = g
	VM = JSON.parse_string(FileAccess.get_file_as_string("res://viewmodel/vm.json"))
	var layer := CanvasLayer.new()
	layer.layer = -1                     # over the 3D view, under the HUD
	parent.add_child(layer)
	var box := SubViewportContainer.new()
	vm_box = box
	box.stretch = true
	box.set_anchors_preset(Control.PRESET_FULL_RECT)
	box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	layer.add_child(box)
	vp = SubViewport.new()
	vp.own_world_3d = true
	vp.transparent_bg = true
	vp.msaa_3d = Viewport.MSAA_4X
	vp.positional_shadow_atlas_size = 1024
	box.add_child(vp)
	cam = Camera3D.new()
	cam.fov = 55
	cam.near = 0.01
	cam.far = 10
	vp.add_child(cam)
	_environment()
	vp.add_child(root)
	root.add_child(L)
	L.position = Vector3(0, -0.06, 0)
	root.rotation_order = EULER_ORDER_XYZ
	# halo: an additive glow sprite at the glass
	halo = MeshInstance3D.new()
	var q := QuadMesh.new()
	q.size = Vector2.ONE
	halo.mesh = q
	halo_mat = StandardMaterial3D.new()
	halo_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	halo_mat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED
	halo_mat.billboard_keep_scale = true
	halo_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	halo_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	halo_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	halo_mat.albedo_texture = _radial(Color(1, 0.82, 0.55, 1), Color(1, 0.59, 0.2, 0))
	halo_mat.render_priority = 3
	halo.material_override = halo_mat
	halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	L.add_child(halo)
	# the oil gauge: a ring sector beside the glass, always facing the camera
	gauge = MeshInstance3D.new()
	gauge.mesh = _arc(0.11, 0.142, PI * 1.2, PI * 0.58, 48)
	gauge_mat = ShaderMaterial.new()
	gauge_mat.shader = load("res://shaders/gauge.gdshader")
	gauge_mat.render_priority = 30
	gauge.material_override = gauge_mat
	gauge.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gauge.position = Vector3(0.005, -0.215, 0)
	root.add_child(gauge)
	# v8.16 (#36): a dark plate behind it, so it never melts into bright Blazing ground
	var plate := MeshInstance3D.new()
	plate.mesh = _arc(0.092, 0.161, PI * 1.2 + 0.06, PI * 0.58 - 0.06, 48)
	gauge_plate_mat = ShaderMaterial.new()
	gauge_plate_mat.shader = load("res://shaders/gauge_plate.gdshader")
	gauge_plate_mat.render_priority = 29
	plate.material_override = gauge_plate_mat
	plate.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	gauge.add_child(plate)
	# the beam cone in the world, on the main camera
	var cone := _cone(tan(deg_to_rad(GameData.DATA.beam.halfAngleDeg)), 0.003, 24)
	beam_mat = ShaderMaterial.new()
	beam_mat.shader = load("res://shaders/beam.gdshader")
	beam_mat.render_priority = 6
	beam = MeshInstance3D.new()
	beam.mesh = cone
	beam.material_override = beam_mat
	beam.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	main_cam.add_child(beam)
	beam_inner_mat = ShaderMaterial.new()
	beam_inner_mat.shader = beam_mat.shader
	beam_inner_mat.set_shader_parameter("inner", 1.0)
	beam_inner_mat.render_priority = 7
	beam_inner = MeshInstance3D.new()
	beam_inner.mesh = cone
	beam_inner.material_override = beam_inner_mat
	beam_inner.scale = Vector3(0.45, 0.45, 1)
	beam_inner.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	beam.add_child(beam_inner)
	root.scale = Vector3.ONE * 0.72      # 0.6 x 1.2: the modelled lanterns are drawn a fifth larger (v8.9.1)


func _environment() -> void:
	var we := WorldEnvironment.new()
	env = Environment.new()
	env.background_mode = Environment.BG_CLEAR_COLOR
	var sky := Sky.new()
	var sm := ProceduralSkyMaterial.new()           # vmEnv: teal-black sky, a cool moon patch, warm street glow below
	sm.sky_top_color = Color(0.05, 0.065, 0.075)
	sm.sky_horizon_color = Color(0.02, 0.026, 0.03)
	sm.ground_horizon_color = Color(0.06, 0.035, 0.016)
	sm.ground_bottom_color = Color(0.16, 0.09, 0.04)
	sm.sun_angle_max = 30
	sky.sky_material = sm
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.16, 0.22, 0.25)
	env.ambient_light_energy = 0.35
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	we.environment = env
	vp.add_child(we)
	moon = DirectionalLight3D.new()
	moon.light_color = Color(0.55, 0.66, 0.80)
	moon.light_energy = 0.25
	vp.add_child(moon)


# ---------------------------------------------------------------- the class's lantern, fist, sleeve and cuff
func set_class(c: String) -> void:
	if c == cls: return
	cls = c
	for n in L.get_children():
		if n != halo: n.queue_free()
	if arm != null: arm.queue_free()
	arm = Node3D.new()
	root.add_child(arm)
	gear = null; spark = null; refined = null
	rim_mats.clear()
	is_pbr = PBR_SETS.has(c)
	var D: Dictionary
	if is_pbr:
		D = VM.pbr[c]
		_build_pbr(c, D)
	else:
		D = VM.basic.get(c, VM.basic.lamplighter)
		_build_basic(D)
	halo.position = Vector3(0.0 if refined == null else RefinedLantern.HALO_BACK, D.haloY, 0)
	L.rotation.y = D.yaw
	# the heat needle over the printed dial
	needle_pivot = Node3D.new()
	needle_pivot.position = Vector3(-0.0925, -0.255, 0)
	needle_pivot.rotation.y = -PI / 2
	var needle := MeshInstance3D.new()
	var nb := BoxMesh.new()
	nb.size = Vector3(0.0035, 0.024, 0.0025)
	needle.mesh = nb
	needle.position.y = 0.009
	var nm := StandardMaterial3D.new()
	nm.albedo_color = Color(0.04, 0.024, 0.016)
	nm.roughness = 0.4
	nm.metallic = 0.6
	needle.material_override = nm
	var hold := Node3D.new()           # the needle turns about z in the pivot's frame
	hold.name = "needle"
	hold.add_child(needle)
	needle_pivot.add_child(hold)
	(L if refined == null else refined.heat_mount).add_child(needle_pivot)
	if refined != null: refined.dress_needle(needle)


func _build_pbr(c: String, D: Dictionary) -> void:
	var S: Dictionary = PBR_SETS[c]
	halo_k = S.halo
	glow_k = S.glow
	pane_k = 1.0
	var dir := "res://assets/vm-%s/" % c
	var body := _mi(_pbr_mesh(D.lantern), _pbr_mat(dir, "lantern"))
	if c == "lamplighter" and lantern == "refined": _build_refined(body)
	if refined != null:
		body.free()
		pane_k = RefinedLantern.GLOW
	else:
		body.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		L.add_child(body)
	glass_pbr = StandardMaterial3D.new()
	glass_pbr.albedo_color = Color(S.tint.r, S.tint.g, S.tint.b, K.glassOpacity)
	glass_pbr.roughness = 0.08
	glass_pbr.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_pbr.cull_mode = BaseMaterial3D.CULL_DISABLED
	glass_pbr.emission_enabled = true
	glass_pbr.render_priority = 2
	var gm := _pbr_mesh(D.glass) if refined == null else refined.glass_mesh
	if refined == null:
		var glass := _mi(gm, glass_pbr)
		glass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		L.add_child(glass)
	glow_mat = StandardMaterial3D.new()
	glow_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glow_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glow_mat.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	glow_mat.cull_mode = BaseMaterial3D.CULL_FRONT      # BackSide
	glow_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	glow_mat.render_priority = 1
	var glow := _mi(gm, glow_mat)
	glow.scale = Vector3.ONE * 0.985
	glow.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	(L if refined == null else refined.asset).add_child(glow)
	flame_mat = StandardMaterial3D.new()
	flame_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	flame = _mi(_pbr_mesh(D.flame), flame_mat)
	flame.position = _v3(D.flameAt)
	flame.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	flame.visible = refined == null
	L.add_child(flame)
	flame_light = OmniLight3D.new()
	flame_light.light_color = Color(1, 0.69, 0.38)
	flame_light.omni_range = 1.5
	flame_light.omni_attenuation = 2.0
	flame_light.shadow_enabled = true
	flame_light.light_specular = 0.12   # this close, full specular burns white rims into every brass edge
	flame_light.shadow_bias = 0.01
	flame_light.shadow_normal_bias = 0.3
	flame_light.position = _v3(D.flameAt) + Vector3(0, 0.012, 0)
	L.add_child(flame_light)
	if refined != null: refined.split_light(flame_light)
	var a := _mi(_pbr_mesh(D.arm), _pbr_mat(dir, "arm"))
	a.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
	arm.add_child(a)


## The refined lantern in place of the baked one; refined stays null (so the baked one is built) if it can't be made.
func _build_refined(baked: MeshInstance3D) -> void:
	if not RefinedLantern.available():
		push_warning("Refined lantern files missing: using the original lantern")
		return
	var R := RefinedLantern.new()
	L.add_child(R)
	if R.build(baked.mesh, baked.material_override): refined = R
	else:
		push_warning("Refined lantern could not be built: using the original lantern")
		L.remove_child(R)
		R.queue_free()


func _build_basic(D: Dictionary) -> void:
	halo_k = 1.0
	glow_k = 1.0
	glass_pbr = null
	flame_light = null
	var rim0 := _rim_mat(0.55)
	var rim1 := _rim_mat(1.8)
	rim_mats = [rim0, rim1]
	L.add_child(_mi(_basic_mesh(D.body), rim0))
	basic_glass = StandardMaterial3D.new()
	basic_glass.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	basic_glass.vertex_color_use_as_albedo = true
	basic_glass.vertex_color_is_srgb = true
	basic_glass.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	basic_glass.blend_mode = BaseMaterial3D.BLEND_MODE_ADD
	basic_glass.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	basic_glass.render_priority = 1
	L.add_child(_mi(_basic_mesh(D.glass), basic_glass))
	flame_mat = StandardMaterial3D.new()
	flame_mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	flame_mat.vertex_color_use_as_albedo = true
	flame_mat.vertex_color_is_srgb = true
	flame = _mi(_basic_mesh(D.flame), flame_mat)
	flame.position = _v3(D.flameAt)
	L.add_child(flame)
	if D.has("gear"):
		gear = Node3D.new()
		gear.position = _v3(D.gearAt)
		gear.add_child(_mi(_basic_mesh(D.gear), rim0))
		L.add_child(gear)
	if D.has("spark"):
		var sm := StandardMaterial3D.new()
		sm.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		sm.vertex_color_use_as_albedo = true
		sm.albedo_color = Color("eef8ff")
		spark = _mi(_basic_mesh(D.spark), sm)
		spark.position = _v3(D.sparkAt)
		L.add_child(spark)
	arm.add_child(_mi(_basic_mesh(D.arm), rim1))
	for n in L.get_children() + arm.get_children():
		if n is GeometryInstance3D: n.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF


# ---------------------------------------------------------------- per frame (viewmodel.js update)
func update(dt: float) -> void:
	var P: Dictionary = G.player
	var D: Dictionary = GameData.DATA
	var st: Dictionary = G.stats0
	t += dt
	set_class(String(JS.or_(P.get("cls"), JS.or_(G.get("cls"), "lamplighter"))))
	var alive := JS.truthy(P.alive)
	var oil_f := clampf(JS.num(P, "oil") / float(D.player.maxOil), 0, 1.3)
	var spk := (0.5 - oil_f) / 0.5 if alive and G.phase != "title" and oil_f < 0.5 else 0.0
	sput_t = maxf(0, sput_t - dt)
	if spk > 0 and dt > 0:
		sput_next -= dt
		if sput_next <= 0:
			sput_t = 0.12 + 0.22 * spk
			sput_k = spk
			sput_next = (2.6 - 2.15 * spk) * (0.6 + 0.8 * randf())
	else:
		sput_next = 0.4
	var sput_dip := (0.35 + 0.5 * sput_k) * (0.6 + 0.4 * sin(t * 60)) if sput_t > 0 else 0.0
	var n := sin(t * 23) * 0.5 + sin(t * 37.7 + 1) * 0.3 + sin(t * 7.3) * 0.2
	var fl := 1 - maxf(0, n) * (1 - minf(1, oil_f)) * 0.9 - (0.5 if oil_f < 0.25 and sin(t * 3.1) > 0.85 else 0.0) - sput_dip
	var b := clampf((0.25 + 0.75 * minf(1, oil_f)) * fl, 0.05, 1.2)
	var hot := 1.0 if JS.num(P, "lock") > 0 else JS.num(P, "heat")
	var c := Color(lerpf(0.35, 1.0, b), lerpf(0.13, 0.86, b * b), lerpf(0.03, 0.55, b * b * b))
	var beam_now := JS.truthy(P.get("beamOn"))
	if beam_now: c = Color(1, minf(1, c.g + 0.1), minf(1, c.b + 0.15))
	if hot > 0.7: c = c.lerp(Color(1, 0.35, 0.15), (hot - 0.7) / 0.3 * 0.6)
	if not alive: c = Color(0.06, 0.05, 0.04)
	glass_col = c
	flame_mat.albedo_color = Color(1, lerpf(0.6, 1, b), lerpf(0.3, 0.9, b))
	flame.scale = Vector3(0.6 + 0.6 * b, (0.8 + 1.4 * b) * (0.9 + 0.1 * n), 0.6 + 0.6 * b)
	if sput_t > 0: flame.scale *= 0.55
	flame.visible = alive and refined == null
	var burning := alive
	if refined != null:
		var fuel := clampf(JS.num(P, "oil") / float(JS.or_(P.get("stats0", {}).get("maxOil"), G.stats0.maxOil)), 0, 1)
		burning = alive and fuel > 0         # no oil, no flame: no light, glow or halo either
		refined.set_fuel(fuel, dt)
		refined.burn(burning, b, flame_mat.albedo_color.lerp(c, clampf((hot - 0.7) / 0.3, 0, 1) * 0.6), sput_t > 0, dt)
		if not burning: glass_col = Color.BLACK
		flame_light.visible = burning
	halo.scale = Vector3.ONE * (0.12 + 0.55 * b if burning else 0.0) * (1.3 if beam_now else 1.0) * (K.halo * halo_k if is_pbr else 1.0)
	halo_mat.albedo_color = Color(1, 1, 1, 0.5 + 0.4 * b)
	needle_pivot.get_node("needle").rotation.z = lerpf(1.2, -1.2, hot) + (sin(t * 50) * 0.08 if JS.num(P, "lock") > 0 else 0.0)
	if refined != null: refined.set_heat(hot, JS.num(P, "lock") > 0, t)
	_update_glass()
	_extras()
	_update_gauge(P, dt)
	_update_lights(P)
	# sway + bob + raise when beaming
	var inp: Dictionary = G.get("lastInput", {})
	sway_x += (JS.num(inp, "lookX") * 3 - sway_x) * minf(1, dt * 10)
	sway_y += (JS.num(inp, "lookY") * 3 - sway_y) * minf(1, dt * 10)
	raise += ((1.0 if beam_now else 0.0) - raise) * minf(1, dt * 10)
	var mv := minf(1, JS.num(P, "moving"))
	var bob := sin(JS.num(P, "bob") * 2) * 0.012 * mv
	var bob2 := absf(cos(JS.num(P, "bob"))) * 0.01 * mv
	var hurt := maxf(0, JS.num(P, "hurtT")) * 0.1
	var vib := sin(t * 70) * 0.002 if beam_now else 0.0
	root.position = Vector3(base.x + sway_x * 0.05 + bob - raise * 0.08 + vib, base.y + bob2 - sway_y * 0.05 + raise * 0.06 - hurt, base.z + raise * 0.08)
	root.rotation = Vector3(0.15 + raise * 0.25, -0.35 + raise * 0.25, 0.05 + sin(t * 1.3) * 0.02)
	L.rotation.z = sin(JS.num(P, "bob")) * 0.08 * mv - sway_x * 0.3
	L.rotation.x = -sway_y * 0.2
	if not alive: root.position.y -= minf(0.4, JS.num(G, "phaseT") * 0.3)
	gauge.quaternion = root.quaternion.inverse()
	# beam cone
	var rr := tan(float(st.beamHalfAngle)) / tan(deg_to_rad(D.beam.halfAngleDeg))
	var rng: float = st.beamRange
	beam.scale = Vector3(rng * rr, rng * rr, rng)
	beam.position = Vector3(0.26, -0.3 + raise * 0.05, -0.45)
	beam.rotation = Vector3(0.025, 0.02, 0)
	beam_on += ((1.0 if beam_now else 0.0) - beam_on) * minf(1, dt * 20)
	for m in [beam_mat, beam_inner_mat]:
		m.set_shader_parameter("on_", beam_on)
		m.set_shader_parameter("heat", JS.num(P, "heat"))
	beam.visible = beam_on > 0.01


func _update_glass() -> void:
	var c := glass_col
	if is_pbr:
		var lum := maxf(0.02, c.r * 0.5 + c.g * 0.4 + c.b * 0.1)
		flame_light.light_color = c
		flame_light.light_energy = FLAME_LIGHT * K.flame * lum
		if refined != null: refined.sync_light(flame_light)
		glass_pbr.emission = c * K.glassEmit * glow_k * 2.0
		glow_mat.albedo_color = c * K.glassGlow * glow_k * pane_k * 2.0
	else:
		basic_glass.albedo_color = c
		var lamp := flame.global_position
		for m in rim_mats:
			m.set_shader_parameter("lamp", lamp)
			m.set_shader_parameter("rim", Vector3(c.r, c.g, c.b))


func _extras() -> void:
	var P: Dictionary = G.player
	if gear != null:
		var cd: Dictionary = P.get("cd", {})
		for id in cd:
			var left := maxf(0, float(cd[id]) - G.time)
			if cast_mem.has(id) and left > cast_mem[id] + 0.5: cast_mem.castAt = G.time
			cast_mem[id] = left
		var cast_t: float = G.time - cast_mem.castAt if cast_mem.has("castAt") else 99.0
		gear.rotation.x = t * 1.5 + (cast_t * 30 if cast_t < 0.6 else 0.0)
	if spark != null:
		spark.visible = sin(t * 37) * sin(t * 11) > 0 or JS.truthy(P.get("beamOn"))
		spark.position.x = sin(t * 53) * 0.02


## The light around the lantern: the moon turned into the viewmodel camera's frame, the light where you stand.
func _update_lights(P: Dictionary) -> void:
	var main_cam := get_viewport().get_camera_3d()
	if main_cam == null: return
	var moon_dir := Basis.from_euler(Vector3(deg_to_rad(-50), deg_to_rad(30), 0)) * Vector3.BACK
	var local := main_cam.global_basis.inverse() * moon_dir
	moon.look_at_from_position(Vector3.ZERO, -local, Vector3.UP if absf(local.y) < 0.99 else Vector3.BACK)
	var lvl := Light.level_at(G, P.x, P.z) if G.world != null else 0
	var fill: float = [0.0, 0.25, 0.55, 0.9][clampi(lvl, 0, 3)]
	env.ambient_light_color = Color(0.13, 0.19, 0.22).lerp(Color(0.5, 0.32, 0.15), minf(1, fill))
	env.ambient_light_energy = 0.35 + fill * 1.7


func _update_gauge(P: Dictionary, dt: float) -> void:
	var D: Dictionary = GameData.DATA
	var mx: float = JS.or_(P.get("stats0", {}).get("maxOil"), G.stats0.maxOil)
	var f := clampf(JS.num(P, "oil") / mx, 0, 1)
	var r := JS.num(P, "oilRate")
	var playing: bool = G.phase in PLAYING and JS.truthy(P.alive)
	var mode := "low" if JS.num(P, "oil") < float(D.player.lowOil) else ("refill" if r > 0.05 else ("drain" if r < -0.05 else "steady"))
	var want := playing and (mode != "steady" or f < 0.6)
	steady_t = 0.0 if want else steady_t + dt
	var rest: float = D.player.gaugeRestAlpha if playing else 0.0
	var a0: float = gauge_state.alpha
	var target := 1.0 if want else (rest if steady_t > 1.2 else maxf(rest, a0))
	var a := a0 + (target - a0) * minf(1, dt * (6.0 if target > a0 else 1.8))
	gauge_mat.set_shader_parameter("fill", f)
	gauge_mat.set_shader_parameter("alpha", a)
	gauge_plate_mat.set_shader_parameter("alpha", a)
	gauge_mat.set_shader_parameter("tick", Vector2(clampf(float(D.streetLamps.relightCost) / mx, 0, 1), D.player.oilTrickleCap))
	gauge_mat.set_shader_parameter("mode", {low = 3.0, drain = 2.0, refill = 1.0}.get(mode, 0.0))
	gauge.visible = a > 0.01
	gauge_state = {alpha = a, fill = f, mode = mode, visible = a > 0.05}


# ---------------------------------------------------------------- meshes and materials
func _mi(mesh: Mesh, mat: Material) -> MeshInstance3D:
	var m := MeshInstance3D.new()
	m.mesh = mesh
	m.material_override = mat
	return m


func _v3(a: Array) -> Vector3:
	return Vector3(a[0], a[1], a[2])


## arcBeacon.js arcGeometry: pos int16 at 0.1 mm, nrm / tan int8 (tan.w = bitangent sign), uv uint16, indexed.
func _pbr_mesh(d: Dictionary) -> ArrayMesh:
	var p := Marshalls.base64_to_raw(d.pos)
	var nv := p.size() / 6
	var pos := PackedVector3Array(); pos.resize(nv)
	var nrm := PackedVector3Array(); nrm.resize(nv)
	var nb := Marshalls.base64_to_raw(d.nrm)
	for i in nv:
		pos[i] = Vector3(p.decode_s16(i * 6), p.decode_s16(i * 6 + 2), p.decode_s16(i * 6 + 4)) * 0.0001
		nrm[i] = Vector3(_s8(nb, i * 3), _s8(nb, i * 3 + 1), _s8(nb, i * 3 + 2)).normalized()
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = pos
	arrays[Mesh.ARRAY_NORMAL] = nrm
	if d.has("uv"):
		var ub := Marshalls.base64_to_raw(d.uv)
		var uv := PackedVector2Array(); uv.resize(nv)
		var tb := Marshalls.base64_to_raw(d.tan)
		var tan := PackedFloat32Array(); tan.resize(nv * 4)
		for i in nv:
			uv[i] = Vector2(ub.decode_u16(i * 4) / 65535.0, 1.0 - ub.decode_u16(i * 4 + 2) / 65535.0)
			var tv := Vector3(_s8(tb, i * 4), _s8(tb, i * 4 + 1), _s8(tb, i * 4 + 2)).normalized()
			tan[i * 4] = tv.x; tan[i * 4 + 1] = tv.y; tan[i * 4 + 2] = tv.z
			tan[i * 4 + 3] = signf(_s8(tb, i * 4 + 3)) * Kit.TANGENT_W
		arrays[Mesh.ARRAY_TEX_UV] = uv
		arrays[Mesh.ARRAY_TANGENT] = tan
	var ib := Marshalls.base64_to_raw(d.idx)
	var idx := PackedInt32Array()
	if d.get("idx32", false): idx = ib.to_int32_array()
	else:
		idx.resize(ib.size() / 2)
		for i in idx.size(): idx[i] = ib.decode_u16(i * 2)
	for i in range(0, idx.size(), 3):   # three.js fronts are counter-clockwise, Godot's clockwise
		var tmp := idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = tmp
	arrays[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


## avatarModels.js vmGeometry: non-indexed, pos int16 at 0.1 mm, colour u8 rgb (shading baked in), normals int8.
func _basic_mesh(d: Dictionary) -> ArrayMesh:
	var p := Marshalls.base64_to_raw(d.pos)
	var cb := Marshalls.base64_to_raw(d.col)
	var nb := Marshalls.base64_to_raw(d.nrm) if d.has("nrm") else PackedByteArray()
	var nv := p.size() / 6
	var pos := PackedVector3Array(); pos.resize(nv)
	var col := PackedColorArray(); col.resize(nv)
	var nrm := PackedVector3Array(); nrm.resize(nv)
	for i in nv:
		var j := i - 1 if i % 3 == 2 else (i + 1 if i % 3 == 1 else i)   # swap the 2nd and 3rd vertex of each triangle
		pos[j] = Vector3(p.decode_s16(i * 6), p.decode_s16(i * 6 + 2), p.decode_s16(i * 6 + 4)) * 0.0001
		col[j] = Color(cb[i * 3] / 255.0, cb[i * 3 + 1] / 255.0, cb[i * 3 + 2] / 255.0)
		nrm[j] = Vector3(_s8(nb, i * 3), _s8(nb, i * 3 + 1), _s8(nb, i * 3 + 2)).normalized() if nb.size() > 0 else Vector3.UP
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = pos
	arrays[Mesh.ARRAY_COLOR] = col
	arrays[Mesh.ARRAY_NORMAL] = nrm
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return mesh


func _s8(b: PackedByteArray, o: int) -> float:
	return maxf(b.decode_s8(o) / 127.0, -1.0)


func _pbr_mat(dir: String, k: String) -> ORMMaterial3D:
	var m := ORMMaterial3D.new()
	m.albedo_texture = load(dir + k + "_base.webp")
	m.orm_texture = load(dir + k + "_orm.webp")
	m.normal_enabled = true
	m.normal_texture = load(dir + k + "_normal.webp")
	m.roughness = 1.0
	m.metallic = 1.0
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	return m


func _rim_mat(k: float) -> ShaderMaterial:
	var m := ShaderMaterial.new()
	m.shader = load("res://shaders/vm_rim.gdshader")
	m.set_shader_parameter("k", k)
	return m


func _radial(inner: Color, outer: Color) -> GradientTexture2D:
	var g := Gradient.new()
	g.set_color(0, inner)
	g.set_color(1, outer)
	var tx := GradientTexture2D.new()
	tx.gradient = g
	tx.fill = GradientTexture2D.FILL_RADIAL
	tx.fill_from = Vector2(0.5, 0.5)
	tx.fill_to = Vector2(1.0, 0.5)
	tx.width = 64
	tx.height = 64
	return tx


## shaders.js arcGeometry: a ring sector a0..a1 between radii r0 and r1 in the xy plane, UV.x along the arc.
func _arc(r0: float, r1: float, a0: float, a1: float, seg: int) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in seg:
		var q: Array = []
		for k in [i, i + 1]:
			var tt := float(k) / seg
			var a := a0 + (a1 - a0) * tt
			q.append([Vector3(cos(a) * r0, sin(a) * r0, 0), Vector2(tt, 0)])
			q.append([Vector3(cos(a) * r1, sin(a) * r1, 0), Vector2(tt, 1)])
		for v in [q[0], q[1], q[2], q[1], q[3], q[2]]:
			st.set_uv(v[1])
			st.add_vertex(v[0])
	return st.commit()


## The beam cone: apex (radius r_apex) at the lantern, opening to r_far 1 m ahead (-Z); UV.y 1 at the lantern.
func _cone(r_far: float, r_apex: float, seg: int) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in seg:
		var q: Array = []
		for k in [i, i + 1]:
			var u := float(k) / seg
			var a := u * TAU
			var d := Vector3(cos(a), sin(a), 0)
			q.append([d * r_apex, Vector2(u, 1), d])
			q.append([d * r_far + Vector3(0, 0, -1), Vector2(u, 0), d])
		for v in [q[0], q[1], q[2], q[1], q[3], q[2]]:
			st.set_uv(v[1])
			st.set_normal(v[2])
			st.add_vertex(v[0])
	return st.commit()
