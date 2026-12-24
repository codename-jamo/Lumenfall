class_name Hud82
extends Control
## ui/hud82.js: the ember bar, the card tray (1 / 2 / 3 in connected light; the solo pause shows the hand large in the
## middle, X for later; hold C to read it large while the night runs on), the ability slots (Q / F with cooldown
## sweeps), the "blocked by a building" plant label and the warm glow when the bar fills. Co-op parts are left out.

const S = preload("res://play/ui/ui_style.gd")
const AB_ICON := {oil_flask = "\u26B1", mend = "\u2695", sanctuary = "\u25CE", flare = "\u2738", bridge_lamp = "\u27B6", bell = "\u237E", flash = "\u2735",
	overcharge = "\u26A1", shutter = "\u25D0", snap_trap = "\u2699", splice = "\u21AF", decoy_lamp = "\u2316"}

var G: Dictionary
var ui: GameUI
var emberbar: HBoxContainer
var eb_fill: EmberFill
var eb_n: Label
var tray: PanelContainer
var tray_v: VBoxContainer
var tray_h: Label
var tray_cards: HBoxContainer
var tray_f: Label                  # v8.10.1 footer: level, cards held, how to read pips and stat lines
var levelup: VBoxContainer         # v8.10.1 LEVEL UP callout (the ember bar filled)
var lu_s: Label
var lu_t := 99.0
var slots: Array = []
var plantlbl: Label
var cardglow: ColorRect
var glow_t := 9.0
var key_bar := ""
var key_tray := ""
var key_ab := ["", ""]
var last_picks = null
var last_denied = null
var read_held := false


func setup(g: Dictionary, u: GameUI) -> void:
	G = g
	ui = u
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build()


func update(dt: float, playing_screen: bool) -> void:
	var P: Dictionary = G.player
	var playing: bool = G.world != null and G.phase in ["walk", "stand", "boss", "bossIntro"] and playing_screen
	var hide: bool = not playing or ui.hudMode == 2
	var cls_col := S.hex(str(Cards.class_of(P).color))
	read_held = Input.is_physical_key_pressed(KEY_C) and get_window().has_focus()
	# ---- the bar just filled: a warm glow, and a nudge if you're out of the light
	var bp = G.get("barPicks")
	if bp != last_picks:
		if last_picks != null and bp != null and bp > last_picks and playing:
			glow_t = 0.0
			# v8.10.1: a LEVEL UP callout above the hand: which level, and what it gives you
			var inL: bool = JS.num(P, "connLevel") >= 1
			var touch: bool = JS.truthy(G.input.isTouch)
			lu_s.text = ("Level %d · " % (int(JS.num(G, "barPicks")) + 1)) + (("%s a card: it lasts the whole run" % ("tap" if touch else "pick")) if inL else "step into the light to pick a card")
			lu_t = 0.0
			if not (JS.num(P, "connLevel") >= 1): ui.toast("Cards ready: step into the light to choose", "good")
		last_picks = bp
	glow_t += dt
	var gf := glow_t / 1.6
	cardglow.modulate.a = 0.0 if gf >= 1 else (gf / 0.15 if gf < 0.15 else 1.0 - (gf - 0.15) / 0.85)
	# the LEVEL UP animation (style.css @keyframes levelup, 3.2 s): pop in, hold, fade
	lu_t += dt
	var lf := lu_t / 3.2
	levelup.visible = lf < 1 and playing_screen
	if levelup.visible:
		levelup.modulate.a = lf / 0.1 if lf < 0.1 else (1.0 if lf < 0.75 else 1.0 - (lf - 0.75) / 0.25)
		var sc := 0.85 + 0.21 * lf / 0.1 if lf < 0.1 else (1.06 - 0.06 * (lf - 0.1) / 0.08 if lf < 0.18 else 1.0)
		levelup.scale = Vector2(sc, sc)
		var vs := get_viewport_rect().size
		levelup.pivot_offset = levelup.size / 2
		levelup.position = Vector2(vs.x / 2 - levelup.size.x / 2, vs.y * 0.24)
	# main.js playerIntents: a pick denied out of the light
	var pd = P.get("pickDeniedT")
	if pd != last_denied:
		if last_denied != null or pd != null:
			if pd != null and playing: ui.toast("Step into the light to choose a card", "bad")
		last_denied = pd
	# ---- ember bar
	var bar = G.get("bar")
	emberbar.visible = not hide and JS.truthy(bar)
	if emberbar.visible:
		var f := clampf(bar.v / maxf(1, bar.need), 0, 1)
		var full: bool = JS.truthy(bar.get("full")) and G.time - bar.full < 2.5
		var k := "%s|%s|%s|%s" % [JS.str(bar.v), JS.str(bar.need), str(bp), full]
		if k != key_bar:
			key_bar = k
			eb_fill.target = 1.0 if full else f
			eb_n.text = "CARDS!" if full else "%s / %s" % [JS.str(bar.v), JS.str(bar.need)]
			eb_n.add_theme_color_override("font_color", Color("#fff1c8") if full else S.AMBER2)
			eb_n.add_theme_font_override("font", S.SERIF_B if full else S.SERIF)
		eb_fill.full = full
		eb_fill.step(dt)
	# ---- tray
	var offers: Array = JS.or_(P.get("offers"), [])
	var show_tray: bool = not hide and not offers.is_empty() and P.get("state", "up") == "up"
	tray.visible = show_tray
	ui.tray_on = show_tray
	if show_tray:
		var in_light: bool = JS.num(P, "connLevel") >= 1
		var pp = G.get("pickPause")
		var pause: bool = pp != null
		var left := (" \u00B7 %d" % int(ceil(pp.t))) if pause and is_finite(pp.t) else ""
		var read: bool = not pause and read_held
		var big: bool = pause or read
		var read_tip := "" if pause or read else " \u00B7 Hold C to read"
		var head: String = ("Step into the light to choose" if not in_light else \
			("Paused \u00B7 press 1, 2 or 3 \u00B7 X for later%s" % left) if pause else \
			"Press 1, 2 or 3 to take one%s" % ((" \u00B7 %d hands waiting" % offers.size()) if offers.size() > 1 else "")) + read_tip
		var k := "%s|%s|%s|%d|%d|%s" % [",".join(PackedStringArray(offers[0].cards.map(func(x): return str(x)))), in_light, head, P.cards.size(), offers.size(), big]
		if k != key_tray:
			key_tray = k
			tray_h.text = head
			tray_h.add_theme_color_override("font_color", Color("#8ff7e4") if not in_light else S.GOLD)
			tray_h.add_theme_font_size_override("font_size", 15 if big else 13)
			tray_h.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER if big else HORIZONTAL_ALIGNMENT_LEFT
			tray_cards.add_theme_constant_override("separation", 14 if big else 7)
			for c in tray_cards.get_children(): c.queue_free()
			for i in offers[0].cards.size():
				var c = Cards.CARD.get(offers[0].cards[i])
				if c == null: continue
				var cf := CardFace.new().build(G, c, P, "big" if big else "tray", i + 1)
				cf.dim = not in_light
				cf.picked.connect(_pick.bind(i))
				tray_cards.add_child(cf)
			# v8.10.1 footer: your level, what you hold, and how to read the cards (pips, tags, stat lines)
			var held := []
			for id in P.cards:
				var cid = id.id if id is Dictionary else id
				if Cards.CARD.has(cid):
					var nm: String = str(Cards.CARD[cid].name) + ["", "", " II", " III"][mini(3, int(Cards.lv(P, cid)))]
					if not held.has(nm): held.append(nm)
			tray_f.text = "Level %d · your cards: %s\n◆◇◇ card level: take it again to upgrade (max ◆◆◆) · lines under a card: stat now → after" % [
				int(JS.num(G, "barPicks")) + 1, ", ".join(PackedStringArray(held)) if held.size() else "none yet"]
			tray_f.visible = not JS.truthy(G.input.isTouch)
			tray_f.custom_minimum_size.x = 0.0 if big else 506.0
			tray_f.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER if big else HORIZONTAL_ALIGNMENT_LEFT
			_place_tray(big, read)
		var free_mouse := Input.mouse_mode != Input.MOUSE_MODE_CAPTURED
		for cf in tray_cards.get_children():
			if cf is CardFace: cf.set_clickable(free_mouse)
	# ---- abilities
	var ab_ids: Array = Cards.ability_slots(P)
	for s in 2:
		var sl: AbSlot = slots[s]
		sl.visible = not hide
		if hide: continue
		var id = ab_ids[s] if s < ab_ids.size() else null
		var cd: float = maxf(0, JS.num(JS.or_(P.get("cd"), {}), id) - G.time) if id != null else 0.0
		var mx: float = JS.num(JS.or_(P.get("cdMax"), {}), id, 1.0) if id != null else 1.0
		if mx == 0: mx = 1.0
		var active: bool = JS.num(P, "overT") > G.time if id == "overcharge" else JS.num(P, "shutT") > G.time if id == "shutter" else false
		var flask_empty: bool = id == "oil_flask" and G.players.size() < 2 and float(JS.nn(P.get("flask"), 1.0)) <= 0
		var lvl := int(Cards.lv(P, id)) if id != null else 0
		var k := "%s|%d|%s|%s|%d|%s" % [str(id), int(ceil(cd * 4)), active, flask_empty, lvl, cls_col.to_html()]
		if key_ab[s] == k: continue
		key_ab[s] = k
		sl.cls_col = cls_col
		sl.empty = id == null
		sl.cool = cd > 0 or flask_empty
		sl.active = active
		sl.frac = cd / mx if cd > 0 else 0.0
		sl.icon.text = AB_ICON.get(id, "\u2726") if id != null else ""
		sl.nm.text = ("%s%s" % [Cards.CARD[id].name, ["", "", " II", " III"][mini(3, lvl)]]) if id != null else ("pick an ability" if s else "")
		sl.cdn.text = (JS.str(ceil(cd)) if cd >= 10 else "%.1f" % cd) if cd > 0 else "empty" if flask_empty else ""
		sl.icon.modulate.a = 0.4 if sl.cool else 1.0
		sl.modulate.a = 0.35 if sl.empty else 1.0
		sl.queue_redraw()
	# ---- plant preview blocked by a building (an E prompt already sits there)
	var pv = P.get("plantPreview")
	plantlbl.visible = not hide and pv is Dictionary and JS.truthy(pv.get("blocked")) and not (P.interact.target != null)


## a click on a tray card (mouse free): the same queued pick as 1 / 2 / 3 (the solo pause takes it in play.gd's frame)
func _pick(i: int) -> void:
	G.input.pick_q = i


func _place_tray(big: bool, read: bool) -> void:
	var sb: StyleBox = S.box(Color(0.02, 0.047, 0.055, 0.72), Color(1, 0.81, 0.48, 0.35), 1, 8, Vector4(14, 12, 14, 14)) if read else StyleBoxEmpty.new()
	tray.add_theme_stylebox_override("panel", sb)
	tray.reset_size()
	if big:
		tray.anchor_left = 0.5; tray.anchor_right = 0.5; tray.anchor_top = 0.5; tray.anchor_bottom = 0.5
		tray.grow_horizontal = Control.GROW_DIRECTION_BOTH; tray.grow_vertical = Control.GROW_DIRECTION_BOTH
		tray.offset_left = 0; tray.offset_right = 0; tray.offset_top = 0; tray.offset_bottom = 0
	else:
		tray.anchor_left = 0; tray.anchor_right = 0; tray.anchor_top = 1; tray.anchor_bottom = 1
		tray.grow_horizontal = Control.GROW_DIRECTION_END; tray.grow_vertical = Control.GROW_DIRECTION_BEGIN
		tray.offset_left = 18; tray.offset_right = 18; tray.offset_top = -100; tray.offset_bottom = -100


func _build() -> void:
	# ember bar
	emberbar = HBoxContainer.new()
	emberbar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	emberbar.add_theme_constant_override("separation", 8)
	emberbar.custom_minimum_size.x = 260
	S.center_x(emberbar, 94)
	var el := S.label("Embers", 10, Color("#ffb35c"), S.SERIF, 0.16)
	eb_fill = EmberFill.new()
	eb_fill.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	eb_fill.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	eb_fill.custom_minimum_size = Vector2(0, 6)
	eb_n = S.label("", 11, S.AMBER2)
	eb_n.custom_minimum_size.x = 46
	eb_n.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
	for c in [el, eb_fill, eb_n]: emberbar.add_child(c)
	emberbar.visible = false
	add_child(emberbar)
	# tray
	tray = S.panel(StyleBoxEmpty.new())
	tray.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tray_v = VBoxContainer.new()
	tray_v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tray_v.add_theme_constant_override("separation", 6)
	tray_h = S.label("", 13, S.GOLD, S.SERIF, 0.14)
	tray_cards = HBoxContainer.new()
	tray_cards.mouse_filter = Control.MOUSE_FILTER_IGNORE
	tray_cards.alignment = BoxContainer.ALIGNMENT_CENTER
	tray_v.add_child(tray_h); tray_v.add_child(tray_cards)
	tray_f = S.label("", 11, Color("#e6d8b4"), S.SERIF, 0.0, false)
	tray_f.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var tf := PanelContainer.new()
	tf.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var tsb := S.box(Color(5 / 255.0, 12 / 255.0, 14 / 255.0, 0.82), Color(0, 0, 0, 0), 0, 3, Vector4(8, 5, 8, 5))
	tsb.border_width_left = 2; tsb.border_color = S.AMBER
	tf.add_theme_stylebox_override("panel", tsb)
	tf.add_child(tray_f)
	tray_v.add_child(tf)
	# v8.10.1 LEVEL UP callout: big gold title in the upper middle, clear of the hand and the bar
	levelup = VBoxContainer.new()
	levelup.mouse_filter = Control.MOUSE_FILTER_IGNORE
	levelup.add_theme_constant_override("separation", 6)
	var lt: Label = S.label("LEVEL UP", 46, Color("#ffd98a"), S.CINZEL_B, 0.22)
	lt.add_theme_color_override("font_shadow_color", Color(1, 0.67, 0.24, 0.85))
	lt.add_theme_constant_override("shadow_outline_size", 18)
	lu_s = S.label("", 16, S.AMBER2, S.CINZEL, 0.08)
	var ln: Label = S.label("Cards make you, or your whole team, stronger for the rest of the run.", 14, Color("#e8dcc0"), S.SERIF, 0.0, true)
	for l in [lt, lu_s, ln]:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		levelup.add_child(l)
	levelup.visible = false
	add_child(levelup)
	tray.add_child(tray_v)
	tray.visible = false
	_place_tray(false, false)
	add_child(tray)
	# ability slots (bottom right, above the lamps)
	var ab := HBoxContainer.new()
	ab.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ab.add_theme_constant_override("separation", 10)
	ab.anchor_left = 1; ab.anchor_right = 1; ab.anchor_top = 1; ab.anchor_bottom = 1
	ab.grow_horizontal = Control.GROW_DIRECTION_BEGIN; ab.grow_vertical = Control.GROW_DIRECTION_BEGIN
	ab.offset_right = -26; ab.offset_left = -26; ab.offset_bottom = -96; ab.offset_top = -96
	for s in 2:
		var sl := AbSlot.new()
		sl.key.text = ["Q", "F"][s]
		slots.append(sl)
		ab.add_child(sl)
	add_child(ab)
	# plant label
	plantlbl = S.label("Blocked by a building \u00B7 won\u2019t link", 12, Color("#8ff7e4"), S.SERIF, 0.14)
	plantlbl.anchor_left = 0.5; plantlbl.anchor_right = 0.5; plantlbl.anchor_top = 0.58; plantlbl.anchor_bottom = 0.58
	plantlbl.grow_horizontal = Control.GROW_DIRECTION_BOTH
	plantlbl.visible = false
	add_child(plantlbl)
	# the warm glow round the screen edge when the bar fills
	cardglow = S.radial(Color(1, 190 / 255.0, 90 / 255.0, 0), 0.55, Color(1, 190 / 255.0, 90 / 255.0, 0.25), 0.85, Color(1, 190 / 255.0, 90 / 255.0, 0.7), 1.0)
	cardglow.modulate.a = 0.0
	add_child(cardglow)


## the ember bar's fill: dark ember -> orange -> pale gold, eased toward its target (CSS transition 0.25 s), pulsing when full
class EmberFill extends Control:
	var target := 0.0
	var cur := 0.0
	var full := false
	func _init() -> void: mouse_filter = Control.MOUSE_FILTER_IGNORE
	func step(dt: float) -> void:
		cur = move_toward(cur, target, dt / 0.25)
		queue_redraw()
	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		var pulse := 0.5 + 0.5 * sin(Time.get_ticks_msec() / 1000.0 * PI * 2.0) if full else 0.0
		if full:
			var g := UiStyle.box(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 3)
			g.shadow_color = Color(1, 0.83, 0.54, 0.4 + 0.5 * pulse); g.shadow_size = int(2 + 14 * pulse)
			draw_style_box(g, r)
		draw_style_box(UiStyle.box(Color(0, 0, 0, 0.45), Color(0, 0, 0, 0), 0, 3), r)
		var w := size.x * cur
		if w > 1:
			var c0 := Color("#a2420e"); var c1 := Color("#ffb35c"); var c2 := Color("#ffe7b0")
			var x1 := minf(w, size.x * 0.7)
			draw_polygon(PackedVector2Array([Vector2(0, 0), Vector2(x1, 0), Vector2(x1, size.y), Vector2(0, size.y)]),
				PackedColorArray([c0, c0.lerp(c1, x1 / (size.x * 0.7)), c0.lerp(c1, x1 / (size.x * 0.7)), c0]))
			if w > x1:
				var ce := c1.lerp(c2, (w - x1) / (size.x * 0.3))
				draw_polygon(PackedVector2Array([Vector2(x1, 0), Vector2(w, 0), Vector2(w, size.y), Vector2(x1, size.y)]), PackedColorArray([c1, ce, ce, c1]))
		var bc := Color(1, 0.9, 0.69) if full and pulse > 0.5 else Color(1, 170 / 255.0, 80 / 255.0, 0.6)
		draw_style_box(UiStyle.box(Color(0, 0, 0, 0), bc, 1, 3), r)


## one ability slot: 56 px, class-coloured border, the icon, a dark cooldown sweep from the top, key, seconds, name above
class AbSlot extends Control:
	var cls_col := Color("#ffcf7a")
	var empty := true
	var cool := false
	var active := false
	var frac := 0.0
	var icon: Label
	var key: Label
	var cdn: Label
	var nm: Label
	func _init() -> void:
		custom_minimum_size = Vector2(56, 56)
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		icon = UiStyle.label("", 26, UiStyle.GOLD, UiStyle.SERIF, 0.0, false)
		icon.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		icon.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; icon.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		add_child(icon)
		key = UiStyle.label("", 11, UiStyle.GOLD, UiStyle.SERIF_B, 0.0, false)
		key.position = Vector2(4, 1)
		add_child(key)
		cdn = UiStyle.label("", 16, Color.WHITE, UiStyle.SERIF_B)
		cdn.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		cdn.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER; cdn.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
		add_child(cdn)
		nm = UiStyle.label("", 10, UiStyle.AMBER2, UiStyle.SERIF, 0.06)
		nm.uppercase = false
		nm.anchor_left = 0.5; nm.anchor_right = 0.5
		nm.grow_horizontal = Control.GROW_DIRECTION_BOTH
		nm.offset_top = -16; nm.offset_bottom = -16
		add_child(nm)
	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		if active:
			var g := UiStyle.box(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 10)
			g.shadow_color = cls_col; g.shadow_size = 12
			draw_style_box(g, r)
		draw_style_box(UiStyle.box(Color(10 / 255.0, 16 / 255.0, 18 / 255.0, 0.6), Color(0, 0, 0, 0), 0, 10), r)
		if frac > 0:
			var c := size / 2
			var pie := PackedVector2Array([c])
			var n := maxi(2, int(48 * frac))
			for i in n + 1:
				var a := -PI / 2 + TAU * frac * i / n
				pie.append(c + Vector2(cos(a), sin(a)) * 60)
			var sq := CardFace._round_rect(r.grow(-1), 9)
			for poly in Geometry2D.intersect_polygons(pie, sq):
				draw_colored_polygon(poly, Color(0, 0, 0, 0.65))
		var b := UiStyle.box(Color(0, 0, 0, 0), cls_col, 2 if not empty else 1, 10)
		draw_style_box(b, r)
