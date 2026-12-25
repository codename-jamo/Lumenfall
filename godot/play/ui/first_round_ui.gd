class_name FirstRoundUI
extends Control
## ui/firstRound.js (v8.10): the First Round tutorial's screen furniture. Reads G.fr (rules/first_round.gd); changes no
## gameplay state. The bar: "TUTORIAL · 3 / 11" + "Esc · skip". The marker: the target's label over it on screen, or an
## arrow at the screen edge pointing at it. The gauge callout: during the oil beat, "your oil ▶" toward the lantern.
## v8.16 the HUD tour: a step's `hud` (G.fr.hud) outlines that HUD element (a pulsing gold frame, drawn here).
## v8.17 the info card (G.fr.card) over the paused game, "Click or press Space to continue"; a card's `spot` dims the
## screen except a cut-out round one HUD element, with an arrow and a label; the light-levels card draws its rings
## diagram. A left click, Space or Enter on a card continues it (FirstRound.continue_first_round) and never reaches the
## game (no beam, no jump): _input marks it handled before play.gd's _unhandled_input.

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
var ui = null                     # the GameUI (its HUD elements, for the spotlight and the outline)
var veil_on := false
var spot_r = null                 # Rect2 of the spotlit HUD element (screen), round for the gauge
var spot_round := false
var hl_r = null                   # Rect2 of the outlined HUD element (step `hud`)
var card: PanelContainer
var card_t: Label
var card_b: RichTextLabel
var card_rows: GridContainer
var card_d: Control
var card_go: RichTextLabel
var callout: Control
var co_arr: Label
var co_lbl: Label
var _card_key := ""
var _eat_until := 0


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
	# v8.17 the spotlight's arrow and label (#frcallout), and the info card (#frcard)
	callout = Control.new()
	callout.mouse_filter = Control.MOUSE_FILTER_IGNORE
	co_arr = S.label("\u25B6", 34, Color("#ffe6b0"))
	co_arr.add_theme_color_override("font_shadow_color", Color("#ffb54a"))
	co_arr.add_theme_constant_override("shadow_outline_size", 8)
	co_lbl = S.label("", 17, S.GOLD, S.SERIF, 0.16)
	var lb := S.box(Color(6 / 255.0, 10 / 255.0, 12 / 255.0, 0.85), Color("#ffd98a"), 1, 4, Vector4(10, 4, 10, 4))
	co_lbl.add_theme_stylebox_override("normal", lb)
	callout.add_child(co_arr); callout.add_child(co_lbl)
	add_child(callout)
	card = PanelContainer.new()
	card.mouse_filter = Control.MOUSE_FILTER_IGNORE
	card.add_theme_stylebox_override("panel", S.box(Color(8 / 255.0, 12 / 255.0, 14 / 255.0, 0.94), S.AMBER, 1, 6, Vector4(22, 16, 22, 14)))
	var v := VBoxContainer.new()
	v.add_theme_constant_override("separation", 8)
	card_t = S.label("", 15, S.AMBER2, S.CINZEL, 0.2)
	var row := HBoxContainer.new()
	row.add_theme_constant_override("separation", 18)
	card_d = Control.new()
	card_d.custom_minimum_size = Vector2(250, 177)
	card_d.draw.connect(_draw_levels)
	var body := VBoxContainer.new()
	body.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card_b = S.rich(19, Color("#fff2d6"), S.SERIF, 300)
	card_b.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	card_rows = GridContainer.new()
	card_rows.columns = 2
	card_rows.add_theme_constant_override("h_separation", 12)
	card_rows.add_theme_constant_override("v_separation", 6)
	body.add_child(card_b); body.add_child(card_rows)
	row.add_child(card_d); row.add_child(body)
	card_go = S.rich(14, Color("#ffe6b0"), S.SERIF)
	card_go.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	v.add_child(card_t); v.add_child(row); v.add_child(card_go)
	card.add_child(v)
	add_child(card)
	card.visible = false; callout.visible = false
	visible = false


# the screen rect of a HUD element ("gauge": the oil gauge on the lantern, projected from the viewmodel)
func _hud_rect(id) -> Variant:
	if id == null or ui == null: return null
	var c: Control = null
	match id:
		"gauge":
			var vm = get_tree().current_scene.get("vm") if get_tree().current_scene != null else null
			if vm == null or vm.get("gauge") == null or vm.get("cam") == null: return null
			var cam: Camera3D = vm.cam   # the lantern draws in its own full-screen SubViewport, through its own camera
			var gp: Vector3 = vm.gauge.global_position
			var c0 := cam.unproject_position(gp)
			var e := cam.unproject_position(gp + cam.global_transform.basis.x * 0.2)
			var rad := maxf(40.0, absf(e.x - c0.x) / 2)
			return Rect2(c0 - Vector2(rad, rad), Vector2(rad * 2, rad * 2))
		"minimap": c = ui.minimap
		"houses": c = ui.houses
		"lamps": c = ui.lamps_box
		"chip": c = ui.chip
		"standbar": c = ui.standbar
		"emberbar": c = ui.hud.hud82.emberbar if ui.hud != null and ui.hud.get("hud82") != null else null
		"abil": c = ui.hud.hud82.slots[0].get_parent() if ui.hud != null and ui.hud.get("hud82") != null and ui.hud.hud82.slots.size() > 0 else null
	if c == null or not c.is_visible_in_tree(): return null
	var r := c.get_global_rect()
	return r if r.size.x > 2 and r.size.y > 2 else null


func _draw() -> void:
	var t := Time.get_ticks_msec() / 1000.0
	var p := 0.5 + 0.5 * sin(t * PI / 0.8)
	var vs := get_viewport_rect().size
	if veil_on: draw_rect(Rect2(Vector2.ZERO, vs), Color(2 / 255.0, 5 / 255.0, 6 / 255.0, 0.38))
	if spot_r != null:
		var r: Rect2 = spot_r
		var dark := Color(2 / 255.0, 5 / 255.0, 6 / 255.0, 0.74)
		if spot_round:
			# a round cut-out: a thick ring of dark around it, then the rest of the screen
			var c := r.get_center(); var rad := r.size.x / 2
			var far := vs.length() * 2
			for i in 64:
				var a0 := TAU * i / 64.0
				var a1 := TAU * (i + 1) / 64.0
				var d0 := Vector2(cos(a0), sin(a0)); var d1 := Vector2(cos(a1), sin(a1))
				draw_colored_polygon(PackedVector2Array([c + d0 * rad, c + d0 * far, c + d1 * far, c + d1 * rad]), dark)
			draw_arc(c, rad, 0, TAU, 64, Color(1, 217 / 255.0, 138 / 255.0, 0.55 + 0.45 * p), 2, true)
		else:
			draw_rect(Rect2(0, 0, vs.x, r.position.y), dark)
			draw_rect(Rect2(0, r.end.y, vs.x, vs.y - r.end.y), dark)
			draw_rect(Rect2(0, r.position.y, r.position.x, r.size.y), dark)
			draw_rect(Rect2(r.end.x, r.position.y, vs.x - r.end.x, r.size.y), dark)
			draw_rect(r, Color(1, 217 / 255.0, 138 / 255.0, 0.55 + 0.45 * p), false, 2)
			draw_rect(r.grow(4), Color(1, 210 / 255.0, 120 / 255.0, 0.25 * p), false, 6)
	if hl_r != null:
		draw_rect((hl_r as Rect2).grow(5), Color(1, 217 / 255.0, 138 / 255.0, 0.45 + 0.55 * p), false, 2)


# the light levels as rings (the web's levelsSVG, 240 x 170): a lamp's Dim edge and Lit core, your lantern's core
# overlapping it (Blazing where they meet)
func _draw_levels() -> void:
	var k := card_d.size.x / 240.0
	var o := Vector2.ZERO
	var P := func(x: float, y: float) -> Vector2: return o + Vector2(x, y) * k
	var f: Font = S.SERIF
	card_d.draw_rect(Rect2(o, Vector2(240, 170) * k), Color("#06090b"))
	card_d.draw_circle(P.call(96, 88), 70 * k, Color(1, 190 / 255.0, 90 / 255.0, 0.16))
	card_d.draw_arc(P.call(96, 88), 70 * k, 0, TAU, 64, Color("#c98a35"), 1.5, true)
	card_d.draw_circle(P.call(96, 88), 46 * k, Color(1, 200 / 255.0, 110 / 255.0, 0.42))
	card_d.draw_circle(P.call(152, 88), 30 * k, Color(1, 226 / 255.0, 160 / 255.0, 0.30))
	card_d.draw_arc(P.call(152, 88), 30 * k, 0, TAU, 48, Color("#ffe6b0"), 1, true)
	# Blazing: the lens where the lantern's core and the lamp's Lit core overlap
	var lens := PackedVector2Array()
	for i in 49:
		var a := -PI + TAU * i / 48.0
		var q := Vector2(152, 88) + Vector2(cos(a), sin(a)) * 30
		if q.distance_to(Vector2(96, 88)) <= 46: lens.append(P.call(q.x, q.y))
	for i in 49:
		var a := -PI + TAU * i / 48.0
		var q := Vector2(96, 88) + Vector2(cos(a), sin(a)) * 46
		if q.distance_to(Vector2(152, 88)) <= 30: lens.append(P.call(q.x, q.y))
	if lens.size() >= 3:
		var hull := Geometry2D.convex_hull(lens)
		card_d.draw_colored_polygon(hull, Color("#fff3cf"))
	card_d.draw_circle(P.call(96, 88), 4 * k, Color("#ffd98a"))
	card_d.draw_circle(P.call(160, 88), 3 * k, Color("#ffe6b0"))
	var fs := int(11 * k)
	var ss := int(9 * k)
	card_d.draw_string(f, P.call(84, 104), "lamp", HORIZONTAL_ALIGNMENT_LEFT, -1, ss, Color("#9c8a66"))
	card_d.draw_string(f, P.call(146, 125), "your lantern", HORIZONTAL_ALIGNMENT_LEFT, -1, ss, Color("#9c8a66"))
	card_d.draw_string(f, P.call(10, 18), "DARK", HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color("#d9a457"))
	card_d.draw_string(f, P.call(40, 36), "DIM", HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color("#d9a457"))
	card_d.draw_string(f, P.call(66, 70), "LIT", HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color("#2a1a06"))
	card_d.draw_line(P.call(133, 74), P.call(150, 34), Color("#fff3cf"), 1, true)
	card_d.draw_string(f, P.call(150, 28), "BLAZING", HORIZONTAL_ALIGNMENT_LEFT, -1, fs, Color("#fff7dc"))


const LV_COL := {dark = Color("#7fa9a3"), dim = Color("#d9a457"), lit = Color("#ffd98a"), blazing = Color("#fff7dc")}


func _draw_card(C) -> void:
	var vs := get_viewport_rect().size
	if C == null:
		card.visible = false; callout.visible = false; veil_on = false; spot_r = null; _card_key = ""
		return
	var touch: bool = G.get("input") != null and JS.truthy(G.input.get("isTouch"))
	var k := "%s|%s|%s" % [C.id, C.text, touch]
	if k != _card_key:
		_card_key = k
		card_t.text = str(C.title) if str(C.title) != "" else "Tutorial"
		card_b.text = str(C.text)
		for ch in card_rows.get_children(): ch.queue_free()
		card_rows.visible = C.get("rows") != null
		if C.get("rows") != null:
			for r in C.rows:
				var th := VBoxContainer.new()
				th.add_theme_constant_override("separation", 0)
				th.add_child(S.label(r.name, 14, LV_COL.get(r.k, S.AMBER2), S.SERIF, 0.14))
				th.add_child(S.label(r.where, 11, Color("#b9a887"), S.SERIF))
				var td := S.rich(15, Color("#f3e3c0"), S.SERIF, 360)
				td.text = "%s\n[color=#d9c08a]%s[/color]" % [r.murk, r.oil]
				card_rows.add_child(th); card_rows.add_child(td)
		card_d.visible = C.get("diagram") == "levels"
		card_d.queue_redraw()
		card_go.text = "[color=#e6a64acc][font_size=11]PAUSED[/font_size][/color]    [right]%s [b]\u25B8[/b][/right]" % ("TAP TO CONTINUE" if touch else "CLICK OR PRESS SPACE TO CONTINUE")
		co_lbl.text = str(C.get("label", "")).to_upper()
	var wide: bool = C.get("diagram") != null
	var side: bool = JS.truthy(C.get("side")) and not touch
	var w := minf(maxf(820.0, vs.x * 0.46), vs.x * 0.94) if wide else (minf(maxf(460.0, vs.x * 0.24), vs.x * 0.38) if side else minf(maxf(540.0, vs.x * 0.30), vs.x * 0.9))
	card.custom_minimum_size.x = w
	card.size = Vector2(w, 0)
	card.reset_size()
	card.size.x = w
	card_b.custom_minimum_size.x = w - 44 - (268 if card_d.visible else 0)
	var pos := Vector2(14, 54) if side else Vector2((vs.x - w) / 2, vs.y * (0.17 if wide else (0.08 if touch else 0.21)))
	var go := 0.5 + 0.5 * sin(Time.get_ticks_msec() / 1000.0 * PI / 0.9)
	card_go.modulate.a = 0.6 + 0.4 * go
	card.visible = true
	var R = _hud_rect(C.get("spot")) if C.get("spot") != null else null
	veil_on = R == null and not JS.truthy(C.get("side"))   # a card about the world leaves the world undimmed
	spot_r = null; callout.visible = false
	if R != null:
		spot_round = C.spot == "gauge"
		var pad := 6.0 if spot_round else 10.0
		var r: Rect2 = (R as Rect2).grow(pad)
		spot_r = r
		# the arrow and label sit on the side of the spotlight that faces the middle of the screen, pointing at it
		var c := r.get_center()
		var horiz := c.x > vs.x * 0.72 or c.x < vs.x * 0.28
		var cls := ""
		var a := Vector2.ZERO
		if horiz:
			cls = "to-r" if c.x > vs.x / 2 else "to-l"
			a = Vector2(r.position.x - 12 if c.x > vs.x / 2 else r.end.x + 12, c.y)
		else:
			cls = "to-b" if c.y > vs.y / 2 else "to-t"
			a = Vector2(c.x, r.position.y - 12 if c.y > vs.y / 2 else r.end.y + 12)
		co_arr.text = {"to-r": "\u25B6", "to-l": "\u25C0", "to-b": "\u25BC", "to-t": "\u25B2"}[cls]
		co_arr.reset_size(); co_lbl.reset_size()
		var asz := co_arr.size
		var lsz := co_lbl.size
		match cls:
			"to-r":
				co_arr.position = Vector2(-asz.x, -asz.y / 2); co_lbl.position = Vector2(-asz.x - 10 - lsz.x, -lsz.y / 2)
			"to-l":
				co_arr.position = Vector2(0, -asz.y / 2); co_lbl.position = Vector2(asz.x + 10, -lsz.y / 2)
			"to-b":
				co_arr.position = Vector2(-asz.x / 2, -asz.y); co_lbl.position = Vector2(-lsz.x / 2, -asz.y - 8 - lsz.y)
			"to-t":
				co_arr.position = Vector2(-asz.x / 2, 0); co_lbl.position = Vector2(-lsz.x / 2, asz.y + 8)
		var poke := 4.0 * sin(Time.get_ticks_msec() / 1000.0 * PI / 0.6)
		var pd: Vector2 = {"to-r": Vector2(poke, 0), "to-l": Vector2(-poke, 0), "to-b": Vector2(0, poke), "to-t": Vector2(0, -poke)}[cls]
		callout.position = a + pd
		callout.visible = true
		# the card keeps clear of the spotlight, its arrow and label: below them if they would meet
		var lr := Rect2(callout.position + co_lbl.position, lsz)
		var box := r.merge(lr).merge(Rect2(a - Vector2(20, 20), Vector2(40, 40)))
		var cr := Rect2(pos, Vector2(w, card.size.y))
		if cr.grow(16).intersects(box):
			var below := box.end.y + 24
			pos.y = below if below + card.size.y < vs.y else maxf(8, box.position.y - 24 - card.size.y)
	card.position = pos


# the card is live: a click / Space / Enter continues it (the web's bindFirstRoundInput)
func _card_live() -> bool:
	var T = G.get("fr") if G != null else null
	return visible and T != null and T.get("card") != null and not JS.truthy(T.done) and G.phase in ["walk", "stand"]


func _input(e: InputEvent) -> void:
	if G == null: return
	var live := _card_live()
	if e is InputEventMouseButton and e.button_index == MOUSE_BUTTON_LEFT:
		if e.pressed and live:
			get_viewport().set_input_as_handled()
			_eat_until = Time.get_ticks_msec() + 450
			if not JS.truthy(G.get("testMode")) and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED and not (G.get("input") != null and JS.truthy(G.input.get("isTouch"))):
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED   # the click that continues may also capture the mouse, but never fires the beam
			if G.get("input") != null and G.input.get("mouse_beam") != null: G.input.mouse_beam = false
			FirstRound.continue_first_round(G, false)
		elif e.pressed and Time.get_ticks_msec() < _eat_until:
			get_viewport().set_input_as_handled()
	elif e is InputEventKey and e.pressed and live and e.physical_keycode in [KEY_SPACE, KEY_ENTER, KEY_KP_ENTER]:
		get_viewport().set_input_as_handled()
		if not e.echo: FirstRound.continue_first_round(G, false)


func update(playing_screen: bool) -> void:
	var T = G.get("fr")
	var on: bool = T != null and playing_screen and G.phase in ["walk", "stand", "frDone"] and not JS.truthy(G.get("paused"))
	visible = on
	if not on:
		_draw_card(null); hl_r = null; queue_redraw()
		return
	var vs := get_viewport_rect().size
	var C = null if JS.truthy(T.done) else T.get("card")
	_draw_card(C)
	hl_r = null if JS.truthy(T.done) or (C != null and C.get("spot") != null) else _hud_rect(T.get("hud"))
	queue_redraw()
	var k := "%s|%s" % [T.beat, T.done]
	if k != _key:
		_key = k
		step_lbl.text = "TUTORIAL COMPLETE" if JS.truthy(T.done) else "TUTORIAL \u00B7 %d / %d" % [int(T.beat), FirstRound.BEATS]
		key_lbl.visible = not JS.truthy(T.done)
	bar.position = Vector2(14, 14)   # top left, as the web (#frbar)
	gauge.visible = JS.truthy(T.get("gauge")) and not (C != null and C.get("spot") != null)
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
