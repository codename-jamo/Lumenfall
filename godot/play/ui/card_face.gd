class_name CardFace
extends PanelContainer
## ui.js cardHTML: one card face (dawn screen and the tray). ONLY YOU / WHOLE TEAM tag + kind (+ class), the kind
## icon in the class colour, level pips (now and the next), name, what it does, and the "now -> after" lines.
## Sizes follow style.css: "dawn" (.card), "tray" (#tray .mcard), "big" (#tray.big .mcard, the solo pause hand).

signal picked

const SIZES := {
	dawn = {w = 190, pad = Vector4(14, 16, 14, 16), kind = 10, ico = 40, ico_m = 12, nm = 19, tx = 14, delta = 13, minh = 230},
	tray = {w = 186, pad = Vector4(8, 7, 8, 8), kind = 8, ico = 18, ico_m = 2, nm = 16, tx = 10, delta = 10, minh = 0},
	big = {w = 240, pad = Vector4(14, 12, 14, 12), kind = 8, ico = 30, ico_m = 2, nm = 19, tx = 14, delta = 10, minh = 0},
}

var card: Dictionary
var hover := false
var rare := false
var clickable := false
var dim := false:
	set(v): dim = v; modulate = Color(1, 1, 1, 0.5) if v else Color.WHITE


func build(G: Dictionary, c: Dictionary, P: Dictionary, kind: String, num := 0) -> CardFace:
	card = c
	rare = JS.truthy(c.get("rare"))
	var Z: Dictionary = SIZES[kind]
	var D: Dictionary = GameData.DATA
	custom_minimum_size = Vector2(Z.w, Z.minh)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	var sb := StyleBoxEmpty.new()
	sb.content_margin_left = Z.pad.x; sb.content_margin_top = Z.pad.y; sb.content_margin_right = Z.pad.z; sb.content_margin_bottom = Z.pad.w
	add_theme_stylebox_override("panel", sb)
	var v := VBoxContainer.new()
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_theme_constant_override("separation", 0)
	add_child(v)
	var l := int(Cards.lv(P, c.id))
	var C = D.classes.get(c.get("cls")) if c.get("cls") != null else null
	# kind line: tag + kind (+ class name on the big faces)
	var kr := HFlowContainer.new()
	kr.alignment = FlowContainer.ALIGNMENT_CENTER
	kr.add_theme_constant_override("h_separation", 4)
	kr.add_theme_constant_override("v_separation", 1)
	kr.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var scope := UiText.scope_of(c)
	var tc := Color("#ffcf7a") if scope == "you" else Color("#8ff7e4")
	var tag := UiStyle.panel(UiStyle.box(Color(0, 0, 0, 0), tc, 1, 3, Vector4(4, 0, 4, 0)))
	tag.add_child(UiStyle.label(UiText.TAG_LABEL[scope], Z.kind, tc, UiStyle.SERIF, 0.1, false))
	kr.add_child(tag)
	var ktxt: String = UiText.KIND_LABEL[c.kind]
	if C != null and kind == "dawn": ktxt += " \u00B7 " + str(C.name)
	var kl := UiStyle.label(ktxt, Z.kind, UiStyle.AMBER2, UiStyle.SERIF, 0.12, false)
	kl.modulate.a = 0.8
	kr.add_child(kl)
	if rare: kr.add_child(UiStyle.label(" \u00B7  RARE", Z.kind, UiStyle.GOLD, UiStyle.SERIF, 0.12, false))
	if num > 0: kr.add_child(_spacer(12))
	v.add_child(kr)
	# icon + pips
	var ico := UiStyle.label(UiText.ICONS[c.kind], Z.ico, UiStyle.hex(str(C.color)) if C != null else Color("#e8d9b0"), UiStyle.SERIF, 0.0, false)
	ico.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(_spacer(Z.ico_m))
	v.add_child(ico)
	var pips := Pips.new(); pips.level = l
	v.add_child(pips)
	# name, text, deltas
	var nm := UiStyle.label("%s%s" % [c.name, (" " + ["", "II", "III"][mini(2, l)]) if l else ""], Z.nm, UiStyle.GOLD, UiStyle.SERIF, 0.0, false)
	nm.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	nm.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	v.add_child(_spacer(2))
	v.add_child(nm)
	v.add_child(_spacer(8 if kind == "dawn" else 3))
	var tx := UiStyle.label(UiText.card_text(c), Z.tx, UiStyle.BODY, UiStyle.SERIF, 0.0, false)
	tx.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	tx.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	tx.custom_minimum_size.x = Z.w - Z.pad.x - Z.pad.z
	tx.add_theme_constant_override("line_spacing", int(Z.tx * 0.3))
	if kind == "tray":
		tx.max_lines_visible = 5
		tx.text_overrun_behavior = TextServer.OVERRUN_TRIM_ELLIPSIS
	v.add_child(tx)
	var grow := Control.new(); grow.size_flags_vertical = Control.SIZE_EXPAND_FILL; grow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_child(grow)
	var deltas := UiText.card_delta(G, c, P)
	if not deltas.is_empty(): v.add_child(_spacer(10 if kind == "dawn" else 3))
	for d in deltas:
		var rule := ColorRect.new(); rule.color = Color(0.9, 0.65, 0.29, 0.3); rule.custom_minimum_size = Vector2(0, 1)
		rule.mouse_filter = Control.MOUSE_FILTER_IGNORE
		v.add_child(_spacer(4)); v.add_child(rule); v.add_child(_spacer(4))
		var dl := UiStyle.label(d, Z.delta, UiStyle.AMBER2, UiStyle.SERIF, 0.0, false)
		dl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		dl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
		dl.custom_minimum_size.x = Z.w - Z.pad.x - Z.pad.z
		v.add_child(dl)
	if num > 0:
		var n := UiStyle.label(str(num), 15, UiStyle.GOLD, UiStyle.CINZEL_B, 0.0, false)
		n.anchor_left = 1; n.anchor_right = 1
		n.grow_horizontal = Control.GROW_DIRECTION_BEGIN
		n.offset_left = Z.pad.z - 6; n.offset_right = Z.pad.z - 6
		n.offset_top = 4 - Z.pad.y
		var holder := Control.new(); holder.mouse_filter = Control.MOUSE_FILTER_IGNORE
		holder.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		add_child(holder)
		holder.add_child(n)
	return self


func set_clickable(on: bool) -> void:
	clickable = on
	mouse_filter = Control.MOUSE_FILTER_STOP if on else Control.MOUSE_FILTER_IGNORE
	mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND if on else Control.CURSOR_ARROW
	if on and not mouse_entered.is_connected(_on_enter):
		mouse_entered.connect(_on_enter); mouse_exited.connect(_on_exit)
	if not on and hover: _on_exit()


func _on_enter() -> void: hover = true; queue_redraw()
func _on_exit() -> void: hover = false; queue_redraw()


func _gui_input(e: InputEvent) -> void:
	if clickable and e is InputEventMouseButton and e.pressed and e.button_index == MOUSE_BUTTON_LEFT:
		accept_event()
		picked.emit()


func _spacer(h: float) -> Control:
	var s := Control.new()
	s.custom_minimum_size = Vector2(0, h)
	s.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return s


## the card's back: linear-gradient(180deg, rgba(40,30,16,0.92), rgba(12,20,22,0.95)), 1 px amber border, radius 6;
## rare = pale gold border with a glow; hover = lifted glow
func _draw() -> void:
	var r := Rect2(Vector2.ZERO, size)
	var glow := 0.0
	if rare: glow = 0.25
	if hover: glow = 0.4
	if glow > 0:
		var g := UiStyle.box(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 6)
		g.shadow_color = Color(1, 0.75, 0.35, glow) if hover else Color(1, 0.94, 0.78, glow)
		g.shadow_size = 18 if hover else 12
		draw_style_box(g, r)
	var pts := _round_rect(r, 6.0)
	var cols := PackedColorArray()
	var top := Color(40 / 255.0, 30 / 255.0, 16 / 255.0, 0.92)
	var bot := Color(12 / 255.0, 20 / 255.0, 22 / 255.0, 0.95)
	for p in pts: cols.append(top.lerp(bot, p.y / maxf(1, size.y)))
	draw_polygon(pts, cols)
	var b := UiStyle.box(Color(0, 0, 0, 0), UiStyle.GOLD if rare or hover else UiStyle.AMBER, 1, 6)
	draw_style_box(b, r)


static func _round_rect(r: Rect2, rad: float) -> PackedVector2Array:
	var pts := PackedVector2Array()
	var cs := [Vector2(r.end.x - rad, r.position.y + rad), Vector2(r.end.x - rad, r.end.y - rad), Vector2(r.position.x + rad, r.end.y - rad), Vector2(r.position.x + rad, r.position.y + rad)]
	for i in 4:
		for s in 5:
			var a := -PI / 2 + (i + s / 4.0) * PI / 2
			pts.append(cs[i] + Vector2(cos(a), sin(a)) * rad)
	return pts


## level pips: three small diamonds, filled up to the level, the next one half-lit and pulsing
class Pips extends Control:
	var level := 0
	func _init() -> void:
		custom_minimum_size = Vector2(0, 13)
		mouse_filter = Control.MOUSE_FILTER_IGNORE
	func _process(_dt: float) -> void: queue_redraw()
	func _draw() -> void:
		var cx := size.x / 2
		for i in 3:
			var c := Vector2(cx + (i - 1) * 10, 6.5)
			var r := 4.9
			var pts := PackedVector2Array([c + Vector2(0, -r), c + Vector2(r, 0), c + Vector2(0, r), c + Vector2(-r, 0)])
			var lv := i + 1
			if lv <= level: draw_colored_polygon(pts, Color("#ffcf7a"))
			elif lv == level + 1:
				var p := 0.5 + 0.5 * sin(Time.get_ticks_msec() / 1000.0 * TAU / 1.2)
				draw_colored_polygon(pts, Color(1, 207 / 255.0, 122 / 255.0, 0.35 + 0.3 * p))
			var o := pts.duplicate(); o.append(pts[0])
			draw_polyline(o, Color(1, 214 / 255.0, 140 / 255.0, 0.7), 1.0, true)
