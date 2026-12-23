extends Node3D
## M3: the game, playable solo. The ported simulation (sim/game.gd, proven against the browser game) runs at a fixed
## 1/60 s step exactly as main.js frame() runs it; this script only feeds it the keyboard and mouse and draws its state.
## First pass: the district from the generated world with the Drowned Coast textures, the rules' light list as real
## lights, stand-in enemies, the first-person camera and a text HUD. Art, effects, HUD and screens come in later passes.
##
## Keys as in the web game: click to capture the mouse, WASD, Shift sprint, left mouse = beam, E use, right mouse plant,
## Q / F abilities, Space jump, 1-3 pick a card, X later, Esc frees the mouse.
## Command line (after --): --seed=N --class=keeper --shot=path.png --warm=N (frames before the shot)
##   --view=yaw,pitch (point the camera; for shots)  --skip=stand|boss|dawn|night2|night3

const STEP := 1.0 / 60.0
const TRACE := preload("res://tests/test_run.gd")   # its _f64 decodes the bit-exact recorded numbers
const TEX_DIR := "res://assets/drowned-coast/"
const MAX_LIGHTS := 40          # nearest rule lights drawn as real lights
const SHADOW_LIGHTS := 6        # of those, the nearest cast shadows
const ENEMY_COLORS := {wisp = Color(0.55, 0.85, 1.0), gloam = Color(0.25, 0.2, 0.35), snuffer = Color(0.1, 0.1, 0.12),
	lampEater = Color(0.35, 0.05, 0.05)}
const ENEMY_SIZE := {wisp = Vector2(0.35, 0.9), gloam = Vector2(0.7, 2.0), snuffer = Vector2(0.45, 1.5),
	lampEater = Vector2(1.5, 4.0)}

var game: Game
var G: Dictionary
var input: PlayInput
var acc := 0.0
var args := {}
var frame_n := 0

var camera: Camera3D
var env: Environment
var district: Node3D             # rebuilt each night
var built_world = null           # the world dict the district was built from
var mats := {}
var light_pool: Array[OmniLight3D] = []
var lantern: OmniLight3D
var beam: SpotLight3D
var enemy_nodes := {}            # enemy dict id -> MeshInstance3D
var lamp_nodes := {}             # planted lamp -> Node3D
var hud: Label
var center: Label


func _ready() -> void:
	_parse_args()
	game = Game.new()
	G = game.G
	input = PlayInput.new()
	input.on_key = _on_key
	G.input = input
	_build_environment()
	camera = Camera3D.new()
	camera.fov = 72.0
	camera.near = 0.05
	camera.far = 300.0
	add_child(camera)
	camera.make_current()
	_build_lights()
	_build_hud()
	var seed := float(args.get("seed", randi() % 100000))
	G.cls = args.get("class", "lamplighter")
	G.testMode = args.has("shot")
	game.start_run(seed)
	input.enabled = true
	if args.has("skip"): game.qa_skip_to(args.skip)
	if args.has("replay"): _fast_forward(args.replay, float(args.get("at", 60)))
	if args.has("shot"):
		get_window().unfocusable = true


# ---------------------------------------------------------------- the frame (main.js frame())
func _process(delta: float) -> void:
	var dt := minf(0.1, delta)
	if G.get("pickPause") != null:
		var pp: Dictionary = G.pickPause
		pp.t -= dt
		var P: Dictionary = G.player
		if input.pick_q >= 0:
			var i := input.pick_q
			input.pick_q = -1
			Bar.pick_offer(G, P, i, true)
		if input.later_q or pp.t <= 0 or P.offers.is_empty() or not JS.same(P.offers[0].id, pp.id) or JS.truthy(G.paused):
			input.later_q = false
			G.pickPause = null
		input.look_dx = 0.0; input.look_dy = 0.0
		if G.get("pickPause") != null: dt = 0.0
	if not JS.truthy(G.paused) and not JS.truthy(G.get("manualStep")) and G.get("pickPause") == null:
		if JS.num(G, "hitStop") > 0:
			G.hitStop -= dt
			acc += dt * GameData.DATA.beam.hitStopScale
		else:
			acc += dt
		var n := 0
		var first := true
		while acc >= STEP and n < 6:
			game.sim_step(STEP, first)
			first = false
			acc -= STEP
			n += 1
		if n == 6: acc = 0.0
	else:
		dt = 0.0
	if G.world != built_world: _build_district(G.world)
	_sync(dt)
	_update_hud()
	frame_n += 1
	if args.has("shot") and frame_n == int(args.get("warm", 90)):
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(args.shot)
		get_tree().quit()


func _unhandled_input(e: InputEvent) -> void:
	input.handle(e)


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT: input.focus_lost()


func _on_key(code: String) -> void:
	if code == "Escape": Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	if code == "Enter" and G.phase == "dawn" and G.get("draft") != null and not G.draft.is_empty():
		game._pick_card(G.draft[0])   # stand-in until the dawn screen: Enter takes the first card
	if code == "Enter" and G.phase in ["win", "lose"]:
		game.start_run(float(randi() % 100000))


# ---------------------------------------------------------------- per frame: camera, lights, enemies (syncVisuals)
func _sync(dt: float) -> void:
	var P: Dictionary = G.player
	if G.world == null: return
	var D: Dictionary = GameData.DATA
	var bob_y := sin(JS.num(P, "bob") * 2) * 0.035 * minf(1.0, JS.num(P, "moving"))
	var dead_drop := 0.0 if JS.truthy(P.alive) else minf(1.1, G.phaseT * 0.6)
	var hurt := JS.num(P, "hurtT")
	camera.position = Vector3(P.x, D.player.eyeHeight + JS.num(P, "y") + bob_y - dead_drop, P.z)
	camera.rotation = Vector3(P.pitch + (hurt * 0.08 if hurt > 0 else 0.0), P.yaw,
		0.0 if JS.truthy(P.alive) else minf(0.5, G.phaseT * 0.3))
	if args.has("view"):
		var v: PackedStringArray = String(args.view).split(",")
		camera.rotation = Vector3(float(v[1]), float(v[0]), 0)
	# fog: thin on reclaimed ground, thicker in the Murk, thick in a surge's smog (the web's uFogDen)
	var murk := 1.0 if JS.truthy(P.get("inMurk")) and G.phase in ["walk", "stand"] else 0.0
	G.fogMurk = JS.num(G, "fogMurk") + (murk - JS.num(G, "fogMurk")) * minf(1.0, dt * 1.5)
	var k: float = G.surge.intensity if G.surge.intensity != null else 0.0
	env.fog_density = D.fog.density + (D.fog.murkDensity - D.fog.density) * G.fogMurk + (D.fog.surgeDensity - D.fog.density) * k * 0.8
	_sync_lights(P)
	_sync_enemies()
	_sync_lamps()


func _sync_lights(P: Dictionary) -> void:
	# the lantern (G.lights[0]) and the beam
	var jitter := 0.0
	if P.oil < 30: jitter = (sin(G.time * 31) * 0.5 + sin(G.time * 13.7) * 0.5) * 0.06 * (1 - P.oil / 30.0)
	var glow := maxf(0.0, P.glowR + jitter)
	lantern.position = Vector3(P.x, 1.4, P.z) + camera.global_basis.x * 0.25
	lantern.omni_range = maxf(0.01, glow * 1.6)
	lantern.light_energy = 0.0 if glow <= 0 else 2.0 + 2.0 * clampf(P.litR / 4.0, 0, 1)
	var B: Dictionary = G.beam
	beam.visible = JS.truthy(B.on)
	if beam.visible:
		beam.global_transform = camera.global_transform.translated_local(Vector3(0.2, -0.25, 0))
		beam.spot_range = B.range * 1.3
		beam.spot_angle = rad_to_deg(acos(clampf(B.cos, -1, 1)))
	# the rules' light list: nearest first, each a real light sized by its Dim radius, bright by its Lit radius
	var L: Array = G.lights
	var others: Array = []
	for i in range(1, L.size()):
		var s: Dictionary = L[i]
		if s.get("player", false): continue
		others.append([(s.x - P.x) ** 2 + (s.z - P.z) ** 2, s])
	others.sort_custom(func(a, b): return a[0] < b[0])
	for i in light_pool.size():
		var l := light_pool[i]
		if i >= others.size():
			l.visible = false
			continue
		var s: Dictionary = others[i][1]
		var kind: String = s.get("kind", "")
		l.visible = true
		l.position = Vector3(s.x, 4.2 if kind == "street" else 3.2 if kind == "hearth" else 2.6, s.z)
		l.omni_range = maxf(0.5, s.dim * 1.8)
		l.light_energy = (3.0 + 5.0 * clampf(s.lit / maxf(0.01, s.dim), 0.0, 1.0)) * (2.0 if kind == "hearth" or kind == "beacon" else 1.0)
		l.light_color = Color(1.0, 0.62, 0.32) if kind != "beacon" else Color(1.0, 0.85, 0.6)
		l.shadow_enabled = i < SHADOW_LIGHTS


func _sync_enemies() -> void:
	var seen := {}
	for e in G.enemies:
		var id: int = e.get_instance_id() if e is Object else hash(e.get("id", e.get("seed", 0)))
		seen[id] = true
		var n: MeshInstance3D = enemy_nodes.get(id)
		if n == null:
			n = MeshInstance3D.new()
			var sz: Vector2 = ENEMY_SIZE.get(e.type, Vector2(0.5, 1.6))
			var cap := CapsuleMesh.new()
			cap.radius = sz.x
			cap.height = sz.y
			n.mesh = cap
			var m := StandardMaterial3D.new()
			m.albedo_color = ENEMY_COLORS.get(e.type, Color(0.2, 0.2, 0.2))
			m.roughness = 0.6
			if e.type == "wisp":
				m.emission_enabled = true
				m.emission = Color(0.4, 0.8, 1.0)
				m.emission_energy_multiplier = 2.0
			n.material_override = m
			district.add_child(n)
			enemy_nodes[id] = n
		var sz2: Vector2 = ENEMY_SIZE.get(e.type, Vector2(0.5, 1.6))
		var sc := JS.num(e, "scale")
		if sc <= 0: sc = 1.0
		n.position = Vector3(e.x, JS.num(e, "y") + sz2.y * 0.5 * sc, e.z)
		n.rotation.y = JS.num(e, "yaw")
		n.scale = Vector3.ONE * sc
		n.visible = not JS.truthy(e.get("dead"))
	for id in enemy_nodes.keys():
		if not seen.has(id):
			enemy_nodes[id].queue_free()
			enemy_nodes.erase(id)


func _sync_lamps() -> void:
	# planted lamps (G.lamps): a post and a glowing head each
	var seen := {}
	for l in G.get("lamps", []):
		var id := hash([l.get("x"), l.get("z"), l.get("type")])
		seen[id] = true
		if not lamp_nodes.has(id):
			var n := _post(Color(1.0, 0.85, 0.55), 2.4)
			n.position = Vector3(l.x, 0, l.z)
			district.add_child(n)
			lamp_nodes[id] = n
	for id in lamp_nodes.keys():
		if not seen.has(id):
			lamp_nodes[id].queue_free()
			lamp_nodes.erase(id)


# ---------------------------------------------------------------- the district (worldView.js, first pass)
func _build_district(W) -> void:
	if district != null:
		district.queue_free()
	enemy_nodes.clear()
	lamp_nodes.clear()
	built_world = W
	district = Node3D.new()
	add_child(district)
	if W == null: return
	var E: float = W.E
	# ground: cobbles over the whole district, brick-paved plaza
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	pm.size = Vector2(E + 40, E + 40)
	ground.mesh = pm
	ground.position = Vector3(E / 2, 0, E / 2)
	ground.material_override = _tri_material("DC_Cobble", 0.35)
	district.add_child(ground)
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
		district.add_child(mi)
		var r := MeshInstance3D.new()
		var rm := BoxMesh.new()
		rm.size = Vector3(b.w + 0.3, 0.25, b.d + 0.3)
		r.mesh = rm
		r.material_override = roof
		r.position = Vector3(b.x, b.h + 0.12, b.z)
		r.rotation.y = b.rot
		district.add_child(r)
	# street lamps, house lanterns, the Hearth and the beacon as glowing posts
	for l in W.streetLamps:
		var n := _post(Color(1.0, 0.6, 0.3) if l.lit else Color(0.15, 0.05, 0.03), 4.0)
		n.position = Vector3(l.x, 0, l.z)
		district.add_child(n)
	var h := _post(Color(1.0, 0.55, 0.25), 3.0, 0.6)
	h.position = Vector3(W.hearth.x, 0, W.hearth.z)
	district.add_child(h)
	var bc := _post(Color(1.0, 0.85, 0.6), 7.0, 0.8)
	bc.position = Vector3(W.beacon.x, 0, W.beacon.z)
	district.add_child(bc)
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
		district.add_child(wm)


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


# ---------------------------------------------------------------- environment and lights (from the harbour spike)
func _build_environment() -> void:
	var sky_mat := ProceduralSkyMaterial.new()
	sky_mat.sky_top_color = Color(0.02, 0.03, 0.036)
	sky_mat.sky_horizon_color = Color(0.055, 0.075, 0.085)
	sky_mat.ground_horizon_color = Color(0.04, 0.035, 0.03)
	sky_mat.ground_bottom_color = Color(0.01, 0.01, 0.01)
	var sky := Sky.new()
	sky.sky_material = sky_mat
	env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color(0.16, 0.24, 0.27).lerp(Color(0.35, 0.22, 0.12), 0.3)
	env.ambient_light_energy = 0.6
	env.reflected_light_source = Environment.REFLECTION_SOURCE_SKY
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.glow_enabled = true
	env.glow_hdr_threshold = 0.85
	env.glow_intensity = 0.4
	env.ssao_enabled = true
	env.fog_enabled = true
	env.fog_mode = Environment.FOG_MODE_EXPONENTIAL
	env.fog_light_color = Color(0.0065, 0.0242, 0.0262)
	env.fog_density = GameData.DATA.fog.density
	env.fog_sky_affect = 1.0
	env.volumetric_fog_enabled = true
	env.volumetric_fog_density = 0.006
	env.volumetric_fog_anisotropy = 0.6
	env.volumetric_fog_length = 40.0
	env.volumetric_fog_gi_inject = 0.0
	var we := WorldEnvironment.new()
	we.environment = env
	add_child(we)


func _build_lights() -> void:
	var moon := DirectionalLight3D.new()
	moon.light_color = Color(0.55, 0.66, 0.80)
	moon.light_energy = 0.15
	moon.shadow_enabled = true
	moon.directional_shadow_max_distance = 60.0
	moon.light_volumetric_fog_energy = 0.0
	moon.rotation = Vector3(deg_to_rad(-50), deg_to_rad(30), 0)
	add_child(moon)
	for i in MAX_LIGHTS:
		var l := OmniLight3D.new()
		l.omni_attenuation = 1.2
		l.shadow_bias = 0.05
		l.shadow_normal_bias = 1.5
		l.light_volumetric_fog_energy = 2.0
		l.visible = false
		add_child(l)
		light_pool.append(l)
	lantern = OmniLight3D.new()
	lantern.light_color = Color(1.0, 0.7, 0.42)
	lantern.omni_attenuation = 1.5
	lantern.shadow_enabled = true
	lantern.light_volumetric_fog_energy = 1.0
	add_child(lantern)
	beam = SpotLight3D.new()
	beam.light_color = Color(1.0, 0.88, 0.65)
	beam.light_energy = 6.0
	beam.spot_attenuation = 1.0
	beam.shadow_enabled = true
	beam.light_volumetric_fog_energy = 3.0
	add_child(beam)


# ---------------------------------------------------------------- HUD (text stand-in)
func _build_hud() -> void:
	var layer := CanvasLayer.new()
	add_child(layer)
	hud = Label.new()
	hud.position = Vector2(16, 12)
	hud.add_theme_font_size_override("font_size", 18)
	hud.add_theme_color_override("font_shadow_color", Color.BLACK)
	layer.add_child(hud)
	center = Label.new()
	center.set_anchors_preset(Control.PRESET_CENTER)
	center.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	center.add_theme_font_size_override("font_size", 28)
	center.add_theme_color_override("font_shadow_color", Color.BLACK)
	layer.add_child(center)


func _update_hud() -> void:
	var P: Dictionary = G.player
	if G.world == null: return
	var D: Dictionary = GameData.DATA
	var night: Dictionary = D.nights[int(G.night)]
	var lines := PackedStringArray()
	lines.append("%s  ·  %s  ·  %s" % [night.get("name", "Night %d" % (G.night + 1)), G.phase, G.cls])
	lines.append("Oil %d   Lamps %d   Embers %d" % [int(P.oil), int(JS.num(P, "lamps")), int(JS.num(G.bar, "v"))])
	lines.append("Light here: %s" % ["Dark", "Dim", "Lit", "Blazing"][clampi(int(Light.level_at(G, P.x, P.z)), 0, 3)])
	var saved := 0
	for h in G.world.houses: if h.state == "saved": saved += 1
	lines.append("Households saved %d / %d" % [saved, G.world.houses.size()])
	if G.phase == "stand": lines.append("Beacon %d%%" % int(G.world.beacon.progress * 100))
	hud.text = "\n".join(lines)
	var c := ""
	if G.get("pickPause") != null or (JS.truthy(P.get("offers")) and not P.offers.is_empty()):
		var names := PackedStringArray()
		for i in P.offers.size(): names.append("%d  %s" % [i + 1, P.offers[i].get("name", P.offers[i].get("id", "?"))])
		c = "Pick a card:\n" + "\n".join(names) + ("\nX later" if G.get("pickPause") != null else "")
	if G.phase == "dawn": c = "DAWN\nEnter: take a card and go on"
	if G.phase == "win": c = "DAWN OVER THE HARBOUR\nEnter: new run"
	if G.phase == "lose": c = "SNUFFED OUT\nEnter: new run"
	if not input.locked() and G.phase in ["walk", "stand", "boss"]: c = "Click to play" if c == "" else c
	center.text = c
	center.position = get_viewport().get_visible_rect().size / 2 - center.size / 2


## --replay=<trace> --at=<s>: play a recorded bot run (tests/traces) up to that moment, then hand over (for shots and
## checking the drawing mid-night). The recorded calls are the bot's, so the run is the one the browser played.
func _fast_forward(trace: String, at_s: float) -> void:
	var tr: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/traces/%s.json" % trace))
	game.boot(float(tr.seed))
	var steps := 0
	for c in tr.calls:
		game.replay(TRACE._f64(c))
		if c[0] == "step":
			steps += 1
			if steps >= int(at_s * 10): break
	G.forceInput = null
	G.testMode = true
	G.paused = false
	G.manualStep = false


func _parse_args() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--") and a.contains("="):
			var kv := a.substr(2).split("=", true, 1)
			args[kv[0]] = kv[1]
		elif a.begins_with("--"):
			args[a.substr(2)] = true
