class_name AvatarsView
extends Node3D
## Co-op: the other lamplighters as you see them (view/avatars.js, the v7 figure): a dark coated figure with a
## top hat banded in their class colour, a lantern glowing in it, their beam, a name tag and an oil bar over the
## head; guttering, lying low with a teal pulse. The local player has no avatar (first person). The rigged class
## figures (avatarModels.js) come with the art pass (M6): a class in MODELS shows its rigged model (Meshy rig, clips merged
## in Blender: idle, walk, run, down) in place of the primitive figure, the lantern in its right hand.

const DARK := Color(0.043, 0.078, 0.086)
const TEAL := Color("5fd3c4")

## class -> rigged glb (skinned mesh + AnimationPlayer, +Z forward, feet at the origin, 1.8 m tall)
const MODELS := {lamplighter = "res://assets/classes/lamplighter.glb"}
## ground speed (m/s) the walk and run clips are paced for at play rate 1, and where the run takes over
const WALK_PACE := 1.5
const RUN_PACE := 4.8
const RUN_OVER := 2.4

var G: Dictionary
var figs := {}                   # player id -> {root, body, lamp, halo, beam_pivot, beam, beam_mat, tag, bar, fill, t, cls}
var dark_mat: StandardMaterial3D


func setup(g: Dictionary) -> void:
	G = g
	dark_mat = _unshaded(DARK)


func _unshaded(c: Color, add := false) -> StandardMaterial3D:
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.albedo_color = c
	if add or c.a < 1:
		m.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
		m.blend_mode = BaseMaterial3D.BLEND_MODE_ADD if add else BaseMaterial3D.BLEND_MODE_MIX
		m.no_depth_test = false
		m.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
		m.cull_mode = BaseMaterial3D.CULL_DISABLED
		m.disable_fog = true   # (fog on an additive surface paints its whole quad)
	return m


func _part(parent: Node3D, mesh: PrimitiveMesh, mat: Material, y: float, x := 0.0, z := 0.0) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	mi.position = Vector3(x, y, z)
	mi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(mi)
	return mi


func _cyl(top: float, bottom: float, h: float, seg := 10) -> CylinderMesh:
	var c := CylinderMesh.new()
	c.top_radius = top; c.bottom_radius = bottom; c.height = h; c.radial_segments = seg; c.rings = 1
	return c


func _make(P: Dictionary) -> Dictionary:
	var D: Dictionary = GameData.DATA
	var cls: String = str(JS.or_(P.get("cls"), "lamplighter"))
	var col := S_hex(str(D.classes[cls].color) if D.classes.has(cls) else str(JS.or_(P.get("color"), "#ffcf7a")))
	var root := Node3D.new()
	root.rotation_order = EULER_ORDER_YXZ
	add_child(root)
	var body := Node3D.new()
	root.add_child(body)
	var ap: AnimationPlayer = null
	var hand: Node3D = null
	var light: OmniLight3D = null
	if MODELS.has(cls) and ResourceLoader.exists(MODELS[cls]):
		var model: Node3D = (load(MODELS[cls]) as PackedScene).instantiate()
		model.rotation.y = PI                 # the model faces +Z, the figure -Z
		body.add_child(model)
		for mi in model.find_children("*", "MeshInstance3D", true, false):
			(mi as MeshInstance3D).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_ON
		var aps := model.find_children("*", "AnimationPlayer", true, false)
		if aps.size() > 0:
			ap = aps[0]
			for a in ["idle", "walk", "run"]:
				if ap.has_animation(a): ap.get_animation(a).loop_mode = Animation.LOOP_LINEAR
			ap.play("idle")
		var sks := model.find_children("*", "Skeleton3D", true, false)
		if sks.size() > 0:
			var sk: Skeleton3D = sks[0]
			for bn in ["mixamorig:RightHand", "mixamorig_RightHand", "RightHand"]:
				if sk.find_bone(bn) >= 0:
					var ba := BoneAttachment3D.new()
					ba.bone_name = bn
					sk.add_child(ba)
					hand = Node3D.new()
					hand.position = Vector3(0, 0.12, 0.03)   # just past the knuckles, in the bone's frame
					ba.add_child(hand)
					break
	else:
		_part(body, _cyl(0.0, 0.42, 1.35), dark_mat, 0.68)                       # coat
		_part(body, _cyl(0.2, 0.3, 0.45), dark_mat, 1.3)                         # chest
		var hs := SphereMesh.new(); hs.radius = 0.19; hs.height = 0.38; hs.radial_segments = 10; hs.rings = 6
		_part(body, hs, dark_mat, 1.66)                                          # head
		_part(body, _cyl(0.15, 0.17, 0.22), dark_mat, 1.86)                      # hat
		_part(body, _cyl(0.3, 0.3, 0.03, 12), dark_mat, 1.76)                    # brim
		_part(body, _cyl(0.155, 0.17, 0.05), _unshaded(col), 1.79)               # band
	# the lantern, held out front-right (or in the model's hand), glowing in their colour
	var ls := SphereMesh.new(); ls.radius = 0.1; ls.height = 0.2; ls.radial_segments = 10; ls.rings = 6
	var lamp := _part(body, ls, _unshaded(col.lerp(Color.WHITE, 0.45)), 1.0, 0.32, -0.3)
	if hand != null:
		lamp.reparent(hand, false)
		lamp.position = Vector3.ZERO
		lamp.scale = Vector3.ONE * 0.7
	if ap != null:
		# a textured model sits in the dark without it (other players' lanterns are not rule lights here)
		light = OmniLight3D.new()
		light.light_color = col.lerp(Color(1.0, 0.7, 0.42), 0.6)
		light.omni_attenuation = 1.5
		light.shadow_enabled = false
		light.light_volumetric_fog_energy = 0.5
		lamp.add_child(light)
	var halo := MeshInstance3D.new()
	var q := QuadMesh.new(); q.size = Vector2(1, 1)
	halo.mesh = q
	var hm := ShaderMaterial.new()
	hm.shader = _halo_shader()
	hm.set_shader_parameter("col", col)
	halo.material_override = hm
	halo.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	lamp.add_child(halo)
	# the beam: an additive cone along -z from the lantern
	var pivot := Node3D.new()
	pivot.position = lamp.position
	body.add_child(pivot)
	var bm := _cyl(tan(deg_to_rad(D.beam.halfAngleDeg)), 0.0, 1.0, 20)
	bm.cap_top = false; bm.cap_bottom = false
	var beam_mat := _unshaded(Color(col.lerp(Color(1, 0.95, 0.8), 0.5), 0.16), true)
	var beam := _part(pivot, bm, beam_mat, 0.0)
	beam.rotation.x = -PI / 2            # the cylinder's axis (y) along -z, its wide end out front
	beam.position = Vector3(0, 0, -0.5)
	var tag := Label3D.new()
	tag.text = str(JS.or_(P.get("name"), "Lamplighter"))
	tag.modulate = col
	tag.outline_modulate = Color(0.016, 0.04, 0.047, 0.9)
	tag.outline_size = 10
	tag.font_size = 40
	tag.pixel_size = 0.0045
	tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	tag.no_depth_test = true
	tag.render_priority = 20
	tag.position.y = 2.1
	root.add_child(tag)
	# their oil, a slim bar over the head (avatars.js draws an arc gauge)
	var bar := MeshInstance3D.new()
	var bq := QuadMesh.new(); bq.size = Vector2(0.9, 0.07)
	bar.mesh = bq
	var bmat := _unshaded(Color(0, 0, 0, 0.55)); bmat.billboard_mode = BaseMaterial3D.BILLBOARD_ENABLED; bmat.no_depth_test = true
	bar.material_override = bmat
	bar.position.y = 2.42
	root.add_child(bar)
	var fill := MeshInstance3D.new()
	var fq := QuadMesh.new(); fq.size = Vector2(0.86, 0.045)
	fill.mesh = fq
	var fmat := ShaderMaterial.new()
	fmat.shader = _fill_shader()
	fmat.set_shader_parameter("col", col)
	fmat.render_priority = 1
	fill.material_override = fmat
	fill.position.y = 2.42
	root.add_child(fill)
	return {root = root, body = body, lamp = lamp, halo = halo, halo_mat = hm, pivot = pivot, beam = beam, beam_mat = beam_mat,
		tag = tag, bar = bar, fill = fill, fill_mat = fmat, t = 0.0, cls = cls, col = col,
		ap = ap, light = light, last = Vector2(INF, INF), spd = 0.0, was_down = false}


static func S_hex(s: String) -> Color:
	return Color(s) if s.begins_with("#") else Color("#" + s)


var _hs: Shader
func _halo_shader() -> Shader:
	if _hs == null:
		_hs = Shader.new()
		_hs.code = """shader_type spatial;
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform vec4 col : source_color = vec4(1.0);
void vertex() {   // billboard
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
	MODELVIEW_MATRIX = MODELVIEW_MATRIX * mat4(vec4(length(MODEL_MATRIX[0].xyz), 0, 0, 0), vec4(0, length(MODEL_MATRIX[1].xyz), 0, 0), vec4(0, 0, 1, 0), vec4(0, 0, 0, 1));
}
void fragment() {
	float d = length(UV - 0.5) * 2.0;
	float a = pow(clamp(1.0 - d, 0.0, 1.0), 2.0);
	ALBEDO = mix(vec3(1.0, 0.9, 0.7), col.rgb, 0.6) * a;
}"""
	return _hs


var _fs: Shader
func _fill_shader() -> Shader:
	if _fs == null:
		_fs = Shader.new()
		_fs.code = """shader_type spatial;
render_mode unshaded, depth_test_disabled, cull_disabled, shadows_disabled, fog_disabled;
uniform vec4 col : source_color = vec4(1.0);
uniform float fill = 1.0;
uniform float low = 0.0;
void vertex() {
	MODELVIEW_MATRIX = VIEW_MATRIX * mat4(INV_VIEW_MATRIX[0], INV_VIEW_MATRIX[1], INV_VIEW_MATRIX[2], MODEL_MATRIX[3]);
}
void fragment() {
	if (UV.x > fill) discard;
	vec3 c = mix(col.rgb, vec3(0.37, 0.83, 0.77), low);
	ALBEDO = c;
}"""
	return _fs


func sync(_camera: Camera3D, dt: float) -> void:
	var D: Dictionary = GameData.DATA
	var live := {}
	var Ps: Array = G.players if G.get("players") is Array else []
	if Ps.size() > 1:
		for P in Ps:
			if P == G.player: continue
			var id := int(P.id)
			live[id] = true
			var A = figs.get(id)
			if A != null and A.cls != str(JS.or_(P.get("cls"), "lamplighter")):   # class changed (lobby)
				A.root.queue_free(); A = null
			if A == null:
				A = _make(P); figs[id] = A
			A.t += dt
			var state: String = P.get("state", "up")
			var show_: bool = state != "out" and not JS.truthy(P.get("gone")) and G.world != null
			A.root.visible = show_
			if not show_: continue
			var down := state == "down"
			A.bar.visible = not down; A.fill.visible = not down
			var st: Dictionary = JS.or_(P.get("stats0"), G.stats0)
			A.fill_mat.set_shader_parameter("fill", clampf(JS.num(P, "oil") / float(st.maxOil), 0, 1))
			A.fill_mat.set_shader_parameter("low", 1.0 if JS.num(P, "oil") < float(D.player.lowOil) else 0.0)
			A.root.position = Vector3(P.x, JS.num(P, "y"), P.z)
			A.root.rotation.y = P.yaw
			if A.ap != null:
				_animate(A, P, down, dt)
			else:
				A.body.rotation.x = -1.35 if down else 0.0
				A.body.position.y = 0.25 if down else absf(sin(A.t * 9)) * 0.04 * minf(1, JS.num(P, "moving"))
			A.tag.position.y = 1.1 if down else 2.1
			var oilF := clampf(JS.num(P, "oil") / float(D.player.maxOil), 0.15, 1)
			var hsz: float = 0.7 + 0.25 * sin(A.t * 5) if down else 0.7 + 0.9 * oilF
			A.halo.scale = Vector3(hsz, hsz, hsz)
			A.halo_mat.set_shader_parameter("col", TEAL if down else A.col)
			var on: bool = JS.truthy(P.beam.get("on")) and not down
			A.pivot.visible = on
			if on:
				var R: float = st.beamRange
				var rr: float = tan(st.beamHalfAngle) / tan(deg_to_rad(D.beam.halfAngleDeg))
				A.beam.scale = Vector3(R * rr, R, R * rr)     # y is the cone's length (rotated onto -z)
				A.beam.position = Vector3(0, 0, -R / 2)
				A.pivot.rotation.x = JS.num(P, "pitch")
				A.beam_mat.albedo_color.a = 0.12 + 0.05 * sin(A.t * 40)
	for id in figs.keys():
		if not live.has(id):
			figs[id].root.queue_free()
			figs.erase(id)


## The rigged figure's clip from the rules state: down plays the knock-down once and holds its last frame; up, idle, walk
## or run by measured ground speed (the net only sends positions), paced to it. The lantern light follows their oil.
func _animate(A: Dictionary, P: Dictionary, down: bool, dt: float) -> void:
	var ap: AnimationPlayer = A.ap
	var at := Vector2(P.x, P.z)
	if A.last.x != INF and dt > 0:
		var v: float = at.distance_to(A.last) / dt
		A.spd += (minf(v, 12.0) - A.spd) * minf(1.0, dt * 8.0)
	A.last = at
	if down:
		if not A.was_down and ap.has_animation("down"):
			ap.play("down", 0.15)
			ap.speed_scale = 1.0
	else:
		var clip := "idle"
		var rate := 1.0
		if A.spd > RUN_OVER:
			clip = "run"; rate = clampf(A.spd / RUN_PACE, 0.7, 1.6)
		elif A.spd > 0.35:
			clip = "walk"; rate = clampf(A.spd / WALK_PACE, 0.6, 1.8)
		if ap.current_animation != clip or A.was_down:
			ap.play(clip, 0.2)
		ap.speed_scale = rate
	A.was_down = down
	if A.light != null:
		var oilF := clampf(JS.num(P, "oil") / float(GameData.DATA.player.maxOil), 0.0, 1.0)
		A.light.omni_range = 1.5 if down else 2.0 + 2.5 * oilF
		A.light.light_energy = 0.6 if down else 1.0 + 1.0 * oilF
