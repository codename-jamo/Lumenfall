class_name LightView
extends Node3D
## The night's lighting: environment and fog, the moon, the rules' light list (G.lights) as a pool of real lights,
## the lantern and the beam. Per frame: sync(G, camera, dt).

const MAX_LIGHTS := 40          # nearest rule lights drawn as real lights
const SHADOW_LIGHTS := 6        # of those, the nearest cast shadows

var G: Dictionary
var env: Environment
var light_pool: Array[OmniLight3D] = []
var lantern: OmniLight3D
var beam: SpotLight3D
var camera: Camera3D


func setup(g: Dictionary) -> void:
	G = g
	_build_environment()
	_build_lights()


func sync(cam: Camera3D, dt: float) -> void:
	camera = cam
	var P: Dictionary = G.player
	var D: Dictionary = GameData.DATA
	# fog: thin on reclaimed ground, thicker in the Murk, thick in a surge's smog (the web's uFogDen)
	var murk := 1.0 if JS.truthy(P.get("inMurk")) and G.phase in ["walk", "stand"] else 0.0
	G.fogMurk = JS.num(G, "fogMurk") + (murk - JS.num(G, "fogMurk")) * minf(1.0, dt * 1.5)
	var k: float = G.surge.intensity if G.surge.intensity != null else 0.0
	env.fog_density = D.fog.density + (D.fog.murkDensity - D.fog.density) * G.fogMurk + (D.fog.surgeDensity - D.fog.density) * k * 0.8
	_sync_lights(P)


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
		l.position = Vector3(s.x, 3.45 if kind == "street" else 3.4 if kind == "hearth" else 2.6, s.z)
		l.omni_range = maxf(0.5, s.dim * 1.8)
		l.light_energy = (3.0 + 5.0 * clampf(s.lit / maxf(0.01, s.dim), 0.0, 1.0)) * (2.0 if kind == "hearth" or kind == "beacon" else 1.0)
		l.light_color = Color(1.0, 0.62, 0.32) if kind != "beacon" else Color(1.0, 0.85, 0.6)
		l.shadow_enabled = i < SHADOW_LIGHTS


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
	env.ssr_enabled = true
	env.ssr_max_steps = 96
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
