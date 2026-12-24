class_name FirstRoundUI
extends Control
## ui/firstRound.js (v8.10): the First Round tutorial's screen furniture. Reads G.fr (rules/first_round.gd); changes no
## gameplay state. The bar: "TUTORIAL · 3 / 11" + "Esc · skip". The marker: the target's label over it on screen, or an
## arrow at the screen edge pointing at it. The gauge callout: during the oil beat, "your oil ▶" toward the lantern.

const S = preload("res://play/ui/ui_style.gd")

var G: Dictionary
var bar: PanelContainer
var step_lbl: Label
var key_lbl: Label
var mark: Control
var arr: Label
var lbl: Label
var gauge: Label
var _key := ""


func setup(g: Dictionary) -> void:
	G = g
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	bar = PanelContainer.new()
	bar.add_theme_stylebox_override("panel", S.box(Color(4 / 255.0, 10 / 255.0, 12 / 255.0, 0.72), S.AMBER, 1, 4, Vector4(14, 5, 14, 5)))
	bar.set_anchors_preset(Control.PRESET_TOP_LEFT)
	bar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var hb := HBoxContainer.new()
	hb.add_theme_constant_override("separation", 18)
	step_lbl = S.label("Tutorial", 13, S.AMBER2, S.SERIF, 0.18)
	key_lbl = S.label("Esc \u00B7 skip", 12, S.GOLD, S.SERIF, 0.18)
	key_lbl.modulate.a = 0.7
	hb.add_child(step_lbl); hb.add_child(key_lbl)
	bar.add_child(hb)
	add_child(bar)
	mark = Control.new()
	mark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	arr = S.label("\u25B2", 22, Color("#ffd48a"))
	arr.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	arr.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	arr.size = Vector2(26, 26); arr.position = Vector2(-13, -13); arr.pivot_offset = Vector2(13, 13)
	arr.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.8))
	arr.add_theme_constant_override("shadow_outline_size", 6)
	lbl = S.label("", 13, Color("#ffe2a8"), S.SERIF, 0.14)
	lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	lbl.size = Vector2(200, 18); lbl.position = Vector2(-100, 16)
	lbl.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
	lbl.add_theme_constant_override("shadow_outline_size", 6)
	mark.add_child(arr); mark.add_child(lbl)
	add_child(mark)
	gauge = S.label("your oil \u25B6", 14, Color("#ffd48a"), S.SERIF, 0.18)
	gauge.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.85))
	gauge.add_theme_constant_override("shadow_outline_size", 6)
	add_child(gauge)
	visible = false


func update(playing_screen: bool) -> void:
	var T = G.get("fr")
	var on: bool = T != null and playing_screen and G.phase in ["walk", "stand", "frDone"] and not JS.truthy(G.get("paused"))
	visible = on
	if not on: return
	var vs := get_viewport_rect().size
	var k := "%s|%s" % [T.beat, T.done]
	if k != _key:
		_key = k
		step_lbl.text = "TUTORIAL COMPLETE" if JS.truthy(T.done) else "TUTORIAL \u00B7 %d / %d" % [int(T.beat), FirstRound.BEATS]
		key_lbl.visible = not JS.truthy(T.done)
	bar.position = Vector2(14, 14)   # top left, as the web (#frbar)
	gauge.visible = JS.truthy(T.get("gauge"))
	if gauge.visible:
		var p := 0.5 + 0.5 * sin(JS.num(G, "time") * 6)
		gauge.modulate.a = 0.55 + 0.45 * p
		gauge.position = Vector2(vs.x * 0.61 - gauge.size.x, vs.y * 0.70 - gauge.size.y)   # right 39%, bottom 30% (#frgauge)
	var m = T.get("mark")
	if m == null:
		mark.visible = false
		return
	var P: Dictionary = G.player
	var cam := get_viewport().get_camera_3d()
	var wp := Vector3(m.x, JS.or_(m.get("y"), 0.2) + 1.0, m.z)
	var on_screen := false
	var sp := Vector2.ZERO
	if cam != null and not cam.is_position_behind(wp):
		sp = cam.unproject_position(wp)
		on_screen = sp.x > vs.x * 0.04 and sp.x < vs.x * 0.96 and sp.y > vs.y * 0.075 and sp.y < vs.y * 0.925
	var ang := 0.0
	if on_screen:
		mark.position = sp
	else:
		var fx := -sin(P.yaw); var fz := -cos(P.yaw); var rx := cos(P.yaw); var rz := -sin(P.yaw)
		var dx: float = m.x - P.x; var dz: float = m.z - P.z
		ang = atan2(dx * rx + dz * rz, dx * fx + dz * fz)
		var ex := vs.x / 2 - 110; var ey := vs.y / 2 - 150   # clear of the minimap, the lamp row and the caption
		var kk := minf(ex / maxf(1e-3, absf(sin(ang))), ey / maxf(1e-3, absf(cos(ang))))
		mark.position = Vector2(vs.x / 2 + sin(ang) * kk, vs.y / 2 - cos(ang) * kk)
	arr.rotation = PI if on_screen else ang
	var d := int(GMath.js_round(GMath.hypot(m.x - P.x, m.z - P.z)))
	lbl.text = ("%s \u00B7 %d m" % [m.label, d] if d > 4 else str(m.label)).to_upper()
	mark.visible = true
