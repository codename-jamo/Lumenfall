class_name Screens
extends Control
## The web game's screens (index.html #title, #pause, #dawn, #end; ui.js showDawn / showEnd; main.js title class pick,
## pause() and leaveToTitle()): the title with the class pick and seed, the Esc pause menu with the field guide and
## your cards, the dawn draft, and the end screen with the run summary (Meta.finish_run's result). Co-op, the Ledger,
## the card list and patch notes are left out; Send feedback (title, pause) opens a GitHub issue labelled ptr. Volume, Music and Music style sit on the title and
## the pause menu, as on the web (remembered: settings.gd).

const S = preload("res://play/ui/ui_style.gd")

var hud: Node
var G: Dictionary
var cur = null
var pages := {}
var leave_row: HBoxContainer
var seed_edit: LineEdit
var classpick: HFlowContainer
var title_page: VBoxContainer
var end_R = null
var dawn_foot: Label
var dawn_faces: Array = []
var addr_edit: LineEdit


func setup(h: Node) -> void:
	hud = h
	G = h.G
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	for n in ["title", "pause", "dawn", "end", "coop", "frdone"]:
		var root := Control.new()
		root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		root.mouse_filter = Control.MOUSE_FILTER_STOP
		root.add_child(S.radial(Color(30 / 255.0, 62 / 255.0, 64 / 255.0, 0.6), 0.0, Color(4 / 255.0, 10 / 255.0, 12 / 255.0, 0.96), 0.7, Color(4 / 255.0, 10 / 255.0, 12 / 255.0, 0.96), 1.0, Vector2(0.5, 0.4)))
		var sc := ScrollContainer.new()
		sc.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
		sc.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
		root.add_child(sc)
		var cc := CenterContainer.new()
		cc.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		cc.size_flags_vertical = Control.SIZE_EXPAND_FILL
		sc.add_child(cc)
		var pad := MarginContainer.new()
		for k in ["left", "right", "top", "bottom"]: pad.add_theme_constant_override("margin_" + k, 20)
		cc.add_child(pad)
		var v := VBoxContainer.new()
		v.alignment = BoxContainer.ALIGNMENT_CENTER
		v.add_theme_constant_override("separation", 0)
		pad.add_child(v)
		root.visible = false
		add_child(root)
		pages[n] = {root = root, box = v, scroll = sc, footer = null}
		if n == "pause":
			# the menu buttons stay on screen under the (long) field guide, which scrolls above them
			sc.offset_bottom = -140
			var ft := VBoxContainer.new()
			ft.add_theme_constant_override("separation", 0)
			ft.anchor_top = 1; ft.anchor_bottom = 1; ft.anchor_right = 1
			ft.offset_top = -140; ft.offset_bottom = -6
			ft.grow_vertical = Control.GROW_DIRECTION_BEGIN   # (#28) grows up with its contents, never off the bottom
			ft.alignment = BoxContainer.ALIGNMENT_END
			root.add_child(ft)
			pages[n].footer = ft
			# the guide scrolls in whatever is left above the footer
			ft.minimum_size_changed.connect(func(): sc.offset_bottom = -(ft.get_combined_minimum_size().y + 12))
		# keep the page as tall as the screen so short pages centre (the dawn page starts at the top)
		# (height only: the width comes from the scroll area, and feeding its width back in grew it without end on a resize, #28)
		sc.resized.connect(func(): cc.custom_minimum_size = Vector2(0, sc.size.y if n != "dawn" else 0))


## (#28) the screens are laid out for the window's size when they open: when it changes (maximized, resized),
## the open one is rebuilt for the new size
func _ready() -> void:
	get_viewport().size_changed.connect(func():
		if _relayout_queued: return
		_relayout_queued = true
		(func():
			_relayout_queued = false
			if cur in ["title", "pause", "coop", "frdone"] and pages.has(cur) and pages[cur].root.visible: show_screen(cur)).call_deferred())
var _relayout_queued := false


func show_screen(name) -> void:
	cur = name
	for n in pages: pages[n].root.visible = n == name
	if name == "title": _build_title()
	if name == "pause": _build_pause()
	if name == "coop": render_coop()
	if name == "frdone": _build_frdone()


# ---------------------------------------------------------------- helpers
func _clear(n: String) -> VBoxContainer:
	var v: VBoxContainer = pages[n].box
	for c in v.get_children():
		v.remove_child(c); c.queue_free()
	pages[n].scroll.scroll_vertical = 0
	return v


func _h1(text: String) -> Label:
	var vw := get_viewport_rect().size.x
	var sz := int(clampf(vw * 0.07, 34, 68))
	var l := S.label(text, sz, S.GOLD, S.CINZEL, 0.12)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.add_theme_color_override("font_shadow_color", Color(1, 0.75, 0.35, 0.12))
	l.add_theme_constant_override("shadow_offset_y", 0)
	l.add_theme_constant_override("shadow_outline_size", 10)
	return l


func _h2(text: String) -> Label:
	var vw := get_viewport_rect().size.x
	var sz := int(clampf(vw * 0.04, 20, 32))
	var l := S.label(text, sz, S.GOLD, S.CINZEL, 0.16, false)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	return l


func _sub(text: String, top := 8, bottom := 22) -> Control:
	var l := S.label(text, 15, S.AMBER2, S.SERIF, 0.2, false)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	return _margin(l, top, bottom)


func _p(text: String, color := S.BODY, size := 15, width := 560.0) -> Label:
	var l := S.label(text, size, color, S.SERIF, 0.0, false)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	var w := S.SERIF.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x
	l.custom_minimum_size.x = minf(width, w + 4)
	l.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	l.add_theme_constant_override("line_spacing", int(size * 0.5))
	return l


func _rp(bb: String, color := S.BODY, size := 15, width := 560.0) -> RichTextLabel:
	var r := S.rich(size, color, S.SERIF, width)
	r.add_theme_font_override("bold_font", S.font(S.CINZEL_B, size, 0.04))
	r.add_theme_constant_override("shadow_outline_size", 0)
	r.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0))
	r.text = "[center]%s[/center]" % bb
	r.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	return r


func _margin(c: Control, top := 0, bottom := 0) -> MarginContainer:
	var m := MarginContainer.new()
	m.add_theme_constant_override("margin_top", top)
	m.add_theme_constant_override("margin_bottom", bottom)
	m.mouse_filter = Control.MOUSE_FILTER_IGNORE
	m.add_child(c)
	return m


## a range input in the web's colours: a dark track with an amber fill
func _slider_look(sl: HSlider) -> void:
	var track := S.box(Color(1, 0.94, 0.78, 0.14), Color(0, 0, 0, 0), 0, 3); track.content_margin_top = 3; track.content_margin_bottom = 3
	var fill := S.box(S.AMBER, Color(0, 0, 0, 0), 0, 3); fill.content_margin_top = 3; fill.content_margin_bottom = 3
	sl.add_theme_stylebox_override("slider", track)
	sl.add_theme_stylebox_override("grabber_area", fill)
	sl.add_theme_stylebox_override("grabber_area_highlight", fill)


## index.html's Volume and Music sliders and the Music style switch (Full / Ambient / Off)
func _audio_opts() -> HBoxContainer:
	var play: Node = hud.play
	var h := _row(14)
	for it in [["Volume", play.audio.vol, play.set_volume], ["Music", play.music.vol_wanted, play.set_music_volume]]:
		h.add_child(S.label(it[0], 14, S.BODY, S.SERIF, 0.0, false))
		var sl := HSlider.new()
		sl.min_value = 0; sl.max_value = 1; sl.step = 0.05; sl.value = it[1]
		sl.custom_minimum_size = Vector2(130, 16)
		sl.focus_mode = Control.FOCUS_NONE
		_slider_look(sl)
		sl.value_changed.connect(it[2])
		h.add_child(sl)
	h.add_child(S.label("Music style", 14, S.BODY, S.SERIF, 0.0, false))
	var seg := HBoxContainer.new()
	seg.add_theme_constant_override("separation", 0)
	seg.tooltip_text = "Full: the score. Ambient: no melody, only wind, creaks and drones that swell with danger. Off: no music."
	var btns := {}
	var paint := func(on: String):
		for k in btns:
			var b: Button = btns[k]
			var lit: bool = k == on
			for st in ["normal", "hover", "pressed", "focus"]:
				b.add_theme_stylebox_override(st, S.box(S.AMBER if lit else (Color(1, 0.8, 0.5, 0.1) if st == "hover" else Color(0, 0, 0, 0)), S.AMBER, 1, 0, Vector4(10, 6, 10, 6)))
			for c in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]: b.add_theme_color_override(c, S.INK if lit else S.AMBER2)
	for m in [["full", "Full"], ["ambient", "Ambient"], ["off", "Off"]]:
		var b := Button.new()
		b.text = m[1]
		b.focus_mode = Control.FOCUS_NONE
		b.add_theme_font_override("font", S.SERIF)
		b.add_theme_font_size_override("font_size", 13)
		var key: String = m[0]
		b.pressed.connect(func(): G.audio.click(); play.set_music_style(key); paint.call(key))
		btns[key] = b
		seg.add_child(b)
	paint.call(play.music.mode_wanted)
	h.add_child(seg)
	return h


func _row(sep := 0) -> HBoxContainer:
	var h := HBoxContainer.new()
	h.alignment = BoxContainer.ALIGNMENT_CENTER
	h.add_theme_constant_override("separation", sep)
	return h


func _btn(text: String, ghost: bool, cb: Callable, size := 18, pad := Vector2(26, 12)) -> Control:
	var b := S.button(text, ghost, size, pad)
	b.pressed.connect(cb)
	if not ghost:
		var g := S.box(Color(0, 0, 0, 0), Color(0, 0, 0, 0), 0, 3)
		g.shadow_color = Color(1, 0.7, 0.31, 0.3); g.shadow_size = 18
		var w := PanelContainer.new()
		w.add_theme_stylebox_override("panel", g)
		w.mouse_filter = Control.MOUSE_FILTER_IGNORE
		w.add_child(b)
		return _wrap(w)
	return _wrap(b)


func _wrap(c: Control) -> MarginContainer:
	var m := MarginContainer.new()
	m.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	for k in ["left", "right", "top", "bottom"]: m.add_theme_constant_override("margin_" + k, 8)
	m.add_child(c)
	return m


## "PTR 0.1.0 · rules v8.9.4-ptr.7": the Godot test build's version, then the web rules it follows.
static func version_text() -> String:
	return "PTR %s  ·  rules %s" % [GameData.PTR_VERSION, GameData.VERSION]


const ISSUES := "https://github.com/codename-jamo/Lumenfall/issues/new"

## The web game's Send feedback: this repo's GitHub "new issue" page, pre-filled and labelled ptr (no token ships).
func _send_feedback() -> void:
	var body := "**What happened / what you thought:**\n\n\n---\nVersion: PTR %s (rules %s)\nOS: %s\nClass: %s · seed %s · night %s" % [
		GameData.PTR_VERSION, GameData.VERSION, OS.get_name() + " " + OS.get_version(),
		JS.str(G.get("cls", "-")), JS.str(G.get("seed", "-")), JS.str(G.get("night", "-"))]
	var title := "PTR %s feedback" % GameData.PTR_VERSION
	OS.shell_open("%s?labels=ptr,feedback&title=%s&body=%s" % [ISSUES, title.uri_encode(), body.uri_encode()])


# ---------------------------------------------------------------- title + class pick (index.html #title, main.js)
func _build_title() -> void:
	var D: Dictionary = GameData.DATA
	var v := _clear("title")
	v.add_child(_h1("THE LAMPLIGHTERS"))
	var ver := S.label(version_text(), 12, S.GOLD, S.SERIF, 0.18, false)
	ver.uppercase = false
	ver.modulate.a = 0.55
	ver.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(ver)
	v.add_child(_sub("The Murk has taken the city. Take it back."))
	v.add_child(_p("Your lantern is your weapon, your health and your leash. Walk out from the last lit Hearth, relight the dead lamps into a chain of light, save the households in the dark, and carry the chain to the great beacon. Three nights. The Murk surges back."))
	# seed
	var opts := _row(14)
	opts.add_child(S.label("Seed", 14, S.BODY, S.SERIF, 0.0, false))
	var prev_seed := seed_edit.text if seed_edit != null else str(randi_range(1, 99999))
	seed_edit = LineEdit.new()
	seed_edit.text = prev_seed
	seed_edit.max_length = 12
	seed_edit.custom_minimum_size = Vector2(140, 0)
	seed_edit.add_theme_font_override("font", S.SERIF)
	seed_edit.add_theme_font_size_override("font_size", 15)
	seed_edit.add_theme_color_override("font_color", S.GOLD)
	seed_edit.add_theme_stylebox_override("normal", S.box(Color(0, 0, 0, 0.4), S.AMBER, 1, 3, Vector4(8, 6, 8, 6)))
	seed_edit.add_theme_stylebox_override("focus", S.box(Color(0, 0, 0, 0.4), S.AMBER2, 1, 3, Vector4(8, 6, 8, 6)))
	seed_edit.text_submitted.connect(func(_t): _start_solo())
	opts.add_child(seed_edit)
	var rs := S.button("New", true, 12, Vector2(10, 6))
	rs.pressed.connect(func(): seed_edit.text = str(randi_range(1, 99999)))
	opts.add_child(rs)
	v.add_child(_margin(opts, 12, 4))
	v.add_child(_margin(_audio_opts(), 4, 12))
	# class pick
	classpick = HFlowContainer.new()
	classpick.alignment = FlowContainer.ALIGNMENT_CENTER
	classpick.add_theme_constant_override("h_separation", 10)
	classpick.add_theme_constant_override("v_separation", 10)
	classpick.custom_minimum_size.x = 960
	for k in D.classOrder: classpick.add_child(_class_button(k))
	v.add_child(_margin(classpick, 10, 12))
	v.add_child(_btn("Play solo", false, _start_solo))
	if Flags.flag("firstRound"):
		v.add_child(_margin(_btn("Tutorial  ·  First Round, about 5 minutes", true, func(): G.audio.click(); hud.start_first_round("title", null), 14, Vector2(16, 8)), 6, 0))
	var co := _row()
	co.add_child(_btn("Host co-op", true, func(): G.audio.click(); show_coop("host"); hud.play.coop.host_lobby(), 15, Vector2(18, 9)))
	co.add_child(_btn("Join co-op", true, func(): G.audio.click(); hud.play.coop.leave(); show_coop("join"), 15, Vector2(18, 9)))
	v.add_child(_margin(co, 4, 0))
	var meta := _row()
	meta.add_child(_btn("Today's street  %s" % JS.str(Meta.daily_seed()), true, func(): seed_edit.text = JS.str(Meta.daily_seed()); _start_solo(), 14, Vector2(16, 9)))
	v.add_child(meta)
	var mini := _row()
	var rt := S.button("Replay tutorial", true, 12, Vector2(10, 5))
	rt.visible = not Flags.flag("firstRound")   # the Tutorial button replaces it
	rt.pressed.connect(func(): hud.ui.resetHints(); rt.text = "TUTORIAL WILL PLAY NEXT RUN")
	var m := MarginContainer.new()
	for kk in ["left", "right", "top", "bottom"]: m.add_theme_constant_override("margin_" + kk, 4)
	m.add_child(rt)
	mini.add_child(m)
	var fb := S.button("Send feedback", true, 12, Vector2(10, 5))
	fb.pressed.connect(_send_feedback)
	var fm := MarginContainer.new()
	for kk in ["left", "right", "top", "bottom"]: fm.add_theme_constant_override("margin_" + kk, 4)
	fm.add_child(fb)
	mini.add_child(fm)
	v.add_child(mini)
	if not Meta.pacts_unlocked():
		var pl := _p("Light the harbour once to unlock the Murk Pacts.", S.GOLD, 13)
		pl.modulate.a = 0.8
		v.add_child(pl)
	v.add_child(_margin(_controls_line(), 14, 0))


## lobby = true: the co-op lobby's pick (mine: this player's class; taken_by: a teammate who has it)
func _class_button(k: String, mine = "__solo", taken_by = null) -> Control:
	var D: Dictionary = GameData.DATA
	var C: Dictionary = D.classes[k]
	var col := S.hex(str(C.color))
	var lobby: bool = not (mine is String and mine == "__solo")
	var on: bool = (mine == k) if lobby else G.get("cls") == k
	var b := Button.new()
	b.focus_mode = Control.FOCUS_NONE
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.custom_minimum_size = Vector2(228, 0)
	var sb := S.box(Color(30 / 255.0, 24 / 255.0, 14 / 255.0, 0.75) if on else Color(10 / 255.0, 16 / 255.0, 18 / 255.0, 0.55), col if on else Color(0.9, 0.65, 0.29, 0.35), 2 if on else 1, 8, Vector4(11, 9, 11, 9))
	if on:
		sb.shadow_color = Color(col, 0.45); sb.shadow_size = 10
	b.add_theme_stylebox_override("normal", sb)
	var hsb := sb.duplicate(); hsb.border_color = col
	b.add_theme_stylebox_override("hover", hsb)
	b.add_theme_stylebox_override("pressed", hsb)
	var v := VBoxContainer.new()
	v.mouse_filter = Control.MOUSE_FILTER_IGNORE
	v.add_theme_constant_override("separation", 1)
	v.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	v.offset_left = 11; v.offset_top = 9; v.offset_right = -11; v.offset_bottom = -9
	v.add_child(S.label(str(C.name), 15, col, S.SERIF_B, 0.06, false))
	v.get_child(0).uppercase = false
	var role := S.label("%s \u00B7 %s \u00B7 %s" % [C.role, Cards.CARD[C.start].name, D.lamps.types[C.lamp].name], 10, Color("#e8d9b0"), S.SERIF, 0.12, false)
	role.modulate.a = 0.75
	role.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	role.custom_minimum_size.x = 206
	v.add_child(role)
	var bl := S.label(str(C.blurb), 12, Color("#e8d9b0"), S.SERIF, 0.0, false)
	bl.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	bl.custom_minimum_size.x = 206
	bl.modulate.a = 0.85
	v.add_child(_margin(bl, 3, 0))
	b.add_child(v)
	b.custom_minimum_size.y = v.get_combined_minimum_size().y + 18
	v.minimum_size_changed.connect(func(): b.custom_minimum_size.y = v.get_combined_minimum_size().y + 18)
	if taken_by != null:
		b.disabled = true
		b.modulate.a = 0.45
		v.add_child(S.label("Taken by %s" % taken_by, 11, S.AMBER2, S.SERIF, 0.1, false))
	b.pressed.connect(func():
		G.audio.click()
		if lobby: hud.play.coop.set_class(k)
		else:
			G.cls = k
			_build_title())
	return b


func _controls_line() -> Control:
	var f := HFlowContainer.new()
	f.alignment = FlowContainer.ALIGNMENT_CENTER
	f.custom_minimum_size.x = 640
	f.add_theme_constant_override("h_separation", 10)
	f.add_theme_constant_override("v_separation", 6)
	for it in [["WASD", "walk"], ["Mouse", "look"], ["Shift", "sprint"], ["Space", "jump"], ["LMB", "beam"], ["RMB", "plant lamp"], ["Q / F", "abilities (mouse side buttons too)"],
			["1 2 3", "take a card"], ["R", "lamp type"], ["E", "hold to relight / save / pick up your lamp"], ["\u2190 \u2192", "turn"], ["M", "bigger map"], ["H", "hide hints / test HUD"], ["Esc", "pause + field guide + map"]]:
		var h: HBoxContainer = GameUI.key_item(it[0], it[1], 13)
		h.get_child(1).add_theme_color_override("font_color", S.DIMTXT)
		f.add_child(h)
	return f


func _start_solo() -> void:
	var s := int(seed_edit.text) if seed_edit.text.is_valid_int() and int(seed_edit.text) > 0 else randi_range(1, 99999)
	# v8.10 (flag firstRound): a first-time player plays the First Round tutorial first, then night 1 on this seed
	if Flags.flag("firstRound") and not hud.ui.hintShown.has("tutorialDone"):
		hud.start_first_round("run", float(s))
		return
	hud.start_run(G.cls, float(s))


# v8.10 the First Round's continue screen (index.html #frdone)
func _build_frdone() -> void:
	var v := _clear("frdone")
	v.add_child(_h1("YOU’RE READY"))
	v.add_child(_sub("First Round complete"))
	v.add_child(_p("Relight, link, loop, save, refill, hold the beacon. Three nights are waiting."))
	var row := _row(8)
	var then_run: bool = G.get("fr") != null and G.fr.then == "run"
	row.add_child(_btn("Start night 1" if then_run else "Play solo", false, func(): hud.leave_first_round("run")))
	row.add_child(_btn("Title", true, func(): hud.leave_first_round("title")))
	row.add_child(_btn("Play the tutorial again", true, func():
		var th: String = G.fr.then if G.get("fr") != null else "title"
		if G.get("fr") != null: FirstRound.mark_tutorial_done(G)
		hud.start_first_round(th, G.get("frSeed"))))
	v.add_child(_margin(row, 18, 0))


# ---------------------------------------------------------------- co-op lobby (index.html #coop, main.js renderCoop)
func show_coop(mode: String) -> void:
	hud.play.coop.mode = mode
	hud.ui.screen("coop")
	render_coop()


func render_coop() -> void:
	if cur != "coop": return
	var coop: Coop = hud.play.coop
	var net: Net = coop.net
	var mode := coop.mode
	var host := mode == "host"
	var join := mode == "join"
	var lost := mode == "lost"
	var v := _clear("coop")
	v.add_child(_margin(_h2("DISCONNECTED" if lost else "HOST CO-OP" if host else "JOIN CO-OP"), 20, 0))
	v.add_child(_sub("Online, 2 to 4 lamplighters", 6, 14))
	if host and not (net.error != "" and net.code == null):
		v.add_child(_p("Give your friend this address. They open the game, pick Join co-op and type it in.", S.BODY, 14))
		var code := S.label(str(net.code) if net.code != null else "· · ·", 30, S.GOLD, S.SERIF_B, 0.12, false)
		code.uppercase = false
		code.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
		v.add_child(_margin(code, 8, 4))
		var cr := _row(10)
		var cp := S.button("Copy address", true, 12, Vector2(10, 5))
		cp.disabled = net.code == null
		var note := S.label("", 12, S.BODY, S.SERIF, 0.0, false)
		cp.pressed.connect(func(): DisplayServer.clipboard_set(str(net.code)); note.text = "Copied")
		cr.add_child(cp); cr.add_child(note)
		v.add_child(cr)
		var others := Net.local_addresses().slice(1)
		if others.size(): v.add_child(_margin(_p("Other addresses for this machine: %s" % ", ".join(PackedStringArray(others)), S.DIMTXT, 12), 4, 0))
	if join and not (net.role == "client" and net.conn and net.error == ""):
		v.add_child(_p("Type the address from your friend's Host screen (on the same network it looks like 192.168.1.20).", S.BODY, 14))
		var jr := _row(10)
		var prev := addr_edit.text if addr_edit != null else ""
		addr_edit = LineEdit.new()
		addr_edit.text = prev
		addr_edit.placeholder_text = "192.168.1.20"
		addr_edit.custom_minimum_size = Vector2(240, 0)
		addr_edit.add_theme_font_override("font", S.SERIF)
		addr_edit.add_theme_font_size_override("font_size", 16)
		addr_edit.add_theme_color_override("font_color", S.GOLD)
		addr_edit.add_theme_stylebox_override("normal", S.box(Color(0, 0, 0, 0.4), S.AMBER, 1, 3, Vector4(8, 6, 8, 6)))
		addr_edit.add_theme_stylebox_override("focus", S.box(Color(0, 0, 0, 0.4), S.AMBER2, 1, 3, Vector4(8, 6, 8, 6)))
		var go := func(_t = null): G.audio.click(); coop.join_lobby(addr_edit.text)
		addr_edit.text_submitted.connect(go)
		jr.add_child(addr_edit)
		jr.add_child(_btn("Join", false, go, 15, Vector2(18, 8)))
		v.add_child(_margin(jr, 6, 4))
		var ed := addr_edit
		(func(): if is_instance_valid(ed) and ed.is_inside_tree(): ed.grab_focus()).call_deferred()
	if net.status != "": v.add_child(_margin(_p(net.status, S.AMBER2, 14), 8, 0))
	if net.error != "": v.add_child(_margin(_p(net.error, S.BAD, 14), 8, 0))
	var list: Array = net.lobby if not lost else []
	var me_id: float = 0.0 if host else net.localId
	var me = null
	for p in list:
		var r := _row(8)
		var dot := ColorRect.new()
		dot.color = S.hex(GameData.DATA.coop.colors[int(p.id) % 4]); dot.custom_minimum_size = Vector2(12, 12)
		r.add_child(dot)
		var tags := ""
		if JS.same(p.id, me_id): tags += "  (you)"; me = p
		if JS.same(p.id, 0.0): tags += "  host"
		var cls = p.get("cls")
		r.add_child(S.label(str(p.name) + tags + (("  ·  " + str(GameData.DATA.classes[cls].name)) if cls != null else "  ·  picking a class…"), 15, S.GOLD, S.SERIF, 0.0, false))
		v.add_child(_margin(r, 3, 0))
	var in_lobby: bool = not lost and (net.code != null if host else (net.role == "client" and net.conn and net.error == "" and list.size() > 0))
	if in_lobby:
		var taken := {}
		for p in list:
			if p.get("cls") != null and not JS.same(p.id, me_id): taken[p.cls] = str(p.name)
		var cpk := HFlowContainer.new()
		cpk.alignment = FlowContainer.ALIGNMENT_CENTER
		cpk.add_theme_constant_override("h_separation", 10)
		cpk.add_theme_constant_override("v_separation", 10)
		cpk.custom_minimum_size.x = 960
		for kk in GameData.DATA.classOrder:
			var b := _class_button(kk, me.get("cls") if me != null else null, taken.get(kk))
			cpk.add_child(b)
		v.add_child(_margin(cpk, 14, 8))
	v.add_child(_margin(_audio_opts(), 6, 8))
	var br := _row(10)
	if host and net.code != null:
		var all_chose := list.all(func(p): return p.get("cls") != null)
		var label := "Waiting for players…" if list.size() < 2 else "Waiting for everyone to pick a class…" if not all_chose else "Start the night (%d lamplighters)" % list.size()
		var st: Button = S.button(label, false, 16, Vector2(22, 10))
		st.disabled = list.size() < 2 or not all_chose
		st.pressed.connect(func():
			G.audio.click()
			var s := int(seed_edit.text) if seed_edit != null and seed_edit.text.is_valid_int() and int(seed_edit.text) > 0 else randi_range(1, 99999)
			coop.host_start(float(s)))
		br.add_child(st)
	br.add_child(_btn("Back to the title" if lost else "Back", true, func(): G.audio.click(); coop.leave(); hud.to_title(), 15, Vector2(18, 9)))
	v.add_child(_margin(br, 8, 8))
	var nt := _p("The host's game runs the night; you connect straight to them. On the same network that just works; over the internet the host forwards UDP port %d on their router (or you share a network such as Tailscale). Each of you carries your own lamps; the chain is shared. At 0 oil you gutter: a teammate holds E on you to revive you." % Net.PORT, S.DIMTXT, 12, 640)
	v.add_child(_margin(nt, 4, 10))


# ---------------------------------------------------------------- dawn (ui.js showDawn)
func show_dawn(choices) -> void:
	var D: Dictionary = GameData.DATA
	var ns: Dictionary = G.nightStats
	var v := _clear("dawn")
	v.add_child(_margin(_h2("DAWN"), 20, 6))
	v.add_child(_sub("%s  \u00B7  %d%% reclaimed  \u00B7  %d saved, %d lost" % [D.nights[int(G.night)].title, int(GMath.js_round(JS.num(ns, "reclaimed") * 100)), int(ns.saved), int(ns.lost)], 8, 22))
	var Dd: Dictionary = D.dawn
	var share: float = ns.saved / ns.houses if ns.houses else 0.0
	var txt := "Every window in the district burns. The grateful offer their best." if ns.houses and ns.saved >= ns.houses \
		else "The windows you saved burn through the morning. The grateful offer more." if share >= Dd.thirdChoiceAtSavedShare \
		else "Too many windows stayed dark. Little is offered."
	var list: Array = choices if choices is Array else []
	v.add_child(_margin(_p(txt), 6, 6))
	v.add_child(_margin(_p(UiText.draft_why(G, list.size()), S.AMBER2), 6, 6))
	var cards := HFlowContainer.new()
	cards.alignment = FlowContainer.ALIGNMENT_CENTER
	cards.add_theme_constant_override("h_separation", 16)
	cards.add_theme_constant_override("v_separation", 16)
	cards.custom_minimum_size.x = minf(get_viewport_rect().size.x - 40, list.size() * 206)
	dawn_faces = []
	for i in list.size():
		var cf := CardFace.new().build(G, list[i], G.player, "dawn")
		cf.set_clickable(true)
		cf.picked.connect(func(): G.audio.click(); hud.pick_dawn(i))
		cards.add_child(cf)
		dawn_faces.append([list[i].id, cf])
	v.add_child(_margin(cards, 18, 18))
	var pct := func(x): return int(GMath.js_round(x * 100))
	var foot := _p("Pick one. Houses saved decide the offer: %d cards, %d at %d%% saved, %d at %d%%, a rare card when all are saved." % [int(Dd.choices), int(Dd.choices) + 1, pct.call(Dd.thirdChoiceAtSavedShare), int(Dd.choices) + 2, pct.call(Dd.fourthChoiceAtSavedShare)], S.BODY, 13)
	foot.modulate.a = 0.8
	v.add_child(foot)
	dawn_foot = _p("", S.AMBER2, 14)
	dawn_foot.visible = JS.truthy(G.get("coop"))
	v.add_child(_margin(dawn_foot, 10, 0))
	hud.ui.screen("dawn")


## co-op dawn: the card this lamplighter took stays bright, the others dim (main.js markPicked)
func mark_picked(id) -> void:
	for f in dawn_faces:
		f[1].modulate.a = 1.0 if f[0] == id else 0.35


func set_dawn_wait(text: String) -> void:
	if dawn_foot != null:
		dawn_foot.text = text; dawn_foot.visible = true


# ---------------------------------------------------------------- end (ui.js showEnd)
func show_end(won: bool) -> void:
	var D: Dictionary = GameData.DATA
	var St: Dictionary = G.stats
	var R: Dictionary = Meta.finish_run(G, won)
	end_R = R
	var v := _clear("end")
	v.add_child(_h1("DAWN OVER THE HARBOUR" if won else "SNUFFED OUT"))
	v.add_child(_sub("The Lamp-Eater is ash. The harbour light burns." if won else "The Murk took you on %s." % D.nights[int(G.night)].name))
	# the households, by name
	var names := func(arr: Array) -> Array:
		var u := []
		for n in arr:
			var t := "[b][color=#ffcf7a]%s[/color][/b]" % UiText.esc(n)
			if not u.has(t): u.append(t)
		return u.slice(0, 6) + ["%d more" % (u.size() - 6)] if u.size() > 7 else u
	var lst := func(arr: Array) -> String:
		if arr.size() < 2: return "".join(PackedStringArray(arr))
		return ", ".join(PackedStringArray(arr.slice(0, -1))) + " and " + str(arr[-1])
	var fam := []
	if not R.saved.is_empty(): fam.append("The %s household%s safe." % [lst.call(names.call(R.saved)), "s are" if R.saved.size() > 1 else " is"])
	else: fam.append("No window was relit this time. The street will wait for you.")
	if not R.lost.is_empty():
		var lost_names: Array = names.call(R.lost).map(func(t): return t.replace("#ffcf7a", "#7fd6c8"))
		fam.append("[color=#7fd6c8]The Murk took the %s household%s.[/color]" % [lst.call(lost_names), "s" if R.lost.size() > 1 else ""])
	elif won and not R.saved.is_empty(): fam.append("Not one window went dark.")
	for t in fam: v.add_child(_margin(_rp(t, S.GOLD, 16), 4, 4))
	# what the Ledger gained
	var L: Dictionary = Meta.ledger()
	for mi in R.newMilestones: v.add_child(_rp("\u2735 [b][color=#ffcf7a]%s[/color][/b] \u00B7 %s households home: %s" % [UiText.esc(mi.name), JS.str(mi.at), UiText.esc(mi.text)], S.GOLD, 14))
	if R.pactsJustUnlocked: v.add_child(_rp("\u2737 [b][color=#ffcf7a]Murk Pacts unlocked[/color][/b] \u00B7 choose harder streets on the title screen.", S.GOLD, 14))
	if R.recorded and R.best and L.runs > 1: v.add_child(_rp("Your best run yet.", S.BODY, 14))
	if R.recorded:
		var mile := _rp("The Ledger holds %d household%s%s." % [int(L.total), "" if L.total == 1 else "s", "" if Meta.storageOk else " (this session only: the game does not save it yet)"], S.BODY, 12)
		mile.modulate.a = 0.7
		v.add_child(mile)
	# stats
	var mins := int(St.time / 60); var secs := int(fmod(St.time, 60))
	var lvl := int(JS.num(G.meta, "level")) if G.get("meta") is Dictionary else 0
	var rows := [["Nights survived", "%d / 3" % (3 if won else int(G.night))], ["Houses saved", JS.str(St.saved)], ["Houses lost", JS.str(St.lost)],
		["Best reclaimed", "%d%%" % int(GMath.js_round(JS.num(St, "reclaimedMax") * 100))], ["Surges", JS.str(JS.num(St, "surges"))],
		["Street lamps relit", JS.str(St.lampsRelit)], ["Murk burned", JS.str(St.kills)], ["Blazing bursts", JS.str(St.bursts)],
		["Time", "%d:%02d" % [mins, secs]], ["Pact level", str(lvl) if lvl else "None"],
		["Low on oil", "%d%% of the run" % (int(GMath.js_round(100 * JS.num(St, "lowOilT") / St.playerT)) if JS.num(St, "playerT") else 0)],
		["Station refills", "%s \u00B7 %d oil" % [JS.str(JS.num(St, "stationRefills")), int(GMath.js_round(JS.num(St, "stationOil")))]]]
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 22)
	grid.add_theme_constant_override("v_separation", 4)
	for r in rows:
		grid.add_child(S.label(r[0], 14, S.BODY, S.SERIF, 0.0, false))
		var b := S.label(r[1], 14, S.GOLD, S.SERIF, 0.0, false)
		b.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		grid.add_child(b)
	var gc := CenterContainer.new(); gc.add_child(grid)
	v.add_child(_margin(gc, 10, 10))
	v.add_child(_cards_block("Your cards"))
	var sl := S.label("Seed %s" % JS.str(G.seed), 14, S.BODY, S.SERIF, 0.0, false)
	sl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(_margin(sl, 0, 6))
	var row := _row()
	var role = G.get("netRole") if JS.truthy(G.get("coop")) else null
	if role == "host":   # main.js: Restart = coopStart, for everyone still connected
		row.add_child(_btn("Run again (new seed)", false, func(): hud.play.coop.host_start(float(randi_range(1, 99999)))))
		row.add_child(_btn("Same seed", true, func(): hud.play.coop.host_start(float(G.seed))))
	elif role == null:
		row.add_child(_btn("Run again (new seed)", false, func(): hud.start_run(G.cls, float(randi_range(1, 99999)))))
		row.add_child(_btn("Same seed", true, func(): hud.start_run(G.cls, float(G.seed))))
	row.add_child(_btn("Title", true, func(): hud.to_title()))
	v.add_child(row)
	if role == "client": v.add_child(_margin(_p("The host can start another run.", S.BODY, 13), 6, 0))
	hud.ui.screen("end")


# ---------------------------------------------------------------- your cards (hud82.js playerCardsHTML, solo)
func _cards_block(head: String) -> Control:
	var P: Dictionary = G.player
	var box := VBoxContainer.new()
	box.add_theme_constant_override("separation", 4)
	box.custom_minimum_size.x = 760
	var h := S.label(head, 11, S.GOLD, S.SERIF, 0.16, false)
	h.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	box.add_child(h)
	var C := Cards.class_of(P)
	var cn := S.label(str(C.name), 11, S.hex(str(C.color)), S.SERIF, 0.12, false)
	box.add_child(cn)
	var slots: Array = Cards.ability_slots(P)
	var ids := []
	for id in P.cards:
		if Cards.CARD.has(id) and not ids.has(id): ids.append(id)
	var grid := GridContainer.new()
	grid.columns = 2
	grid.add_theme_constant_override("h_separation", 18)
	for scope in ["you", "team"]:
		var col := VBoxContainer.new()
		col.size_flags_horizontal = Control.SIZE_EXPAND_FILL
		col.add_theme_constant_override("separation", 2)
		var tc := Color("#ffcf7a") if scope == "you" else Color("#8ff7e4")
		var tag := S.panel(S.box(Color(0, 0, 0, 0), tc, 1, 3, Vector4(4, 0, 4, 0)))
		tag.size_flags_horizontal = Control.SIZE_SHRINK_BEGIN
		tag.add_child(S.label(UiText.TAG_LABEL[scope], 9, tc, S.SERIF, 0.1, false))
		col.add_child(tag)
		var any := false
		for kd in [["ability", "Abilities"], ["lamp", "Lamps"], ["passive", "Passives"]]:
			var list := ids.filter(func(id): return Cards.CARD[id].kind == kd[0] and UiText.scope_of(Cards.CARD[id]) == scope)
			if list.is_empty(): continue
			if kd[0] == "ability": list.sort_custom(func(x, y): return slots.find(x) < slots.find(y))
			any = true
			var bb := "[color=#ffffff99][font_size=9]%s[/font_size][/color]   " % kd[1].to_upper()
			var chips := []
			for id in list:
				var s := slots.find(id)
				var l := int(Cards.lv(P, id))
				var pips := "".join(PackedStringArray([1, 2, 3].map(func(i): return "\u25C6" if i <= l else "\u25C7")))
				chips.append("%s[color=%s]%s[/color] [color=#ffcf7a][font_size=9]%s[/font_size][/color]" % [("[b][color=#fff0c8][font_size=10]%s[/font_size][/color][/b] " % ["Q", "F"][s]) if s >= 0 and s < 2 else "", "#fff0c8" if scope == "you" else "#8ff7e4", UiText.esc(Cards.CARD[id].name), pips])
			var r := S.rich(12, Color("#e8d9b0"), S.SERIF, 370)
			r.add_theme_constant_override("shadow_outline_size", 0)
			r.text = bb + "    ".join(PackedStringArray(chips))
			col.add_child(r)
		if not any:
			var nl := S.label("none yet", 12, Color("#e8d9b0"), S.SERIF, 0.0, false)
			nl.modulate.a = 0.5
			col.add_child(nl)
		grid.add_child(col)
	box.add_child(grid)
	var line := ColorRect.new(); line.color = Color(1, 0.94, 0.78, 0.12); line.custom_minimum_size = Vector2(0, 1)
	box.add_child(line)
	box.move_child(line, 1)
	var cc := CenterContainer.new(); cc.add_child(box)
	return _margin(cc, 6, 10)


# ---------------------------------------------------------------- pause (main.js pause(), guide.js field guide)
func _build_pause() -> void:
	var D: Dictionary = GameData.DATA
	var Gd: Dictionary = D.guide
	var v := _clear("pause")
	var coop: bool = JS.truthy(G.get("coop"))
	var fr: bool = G.get("fr") != null
	v.add_child(_margin(_h2("MENU" if coop else "TUTORIAL PAUSED" if fr else "PAUSED"), 6, 0))
	if coop: v.add_child(_p("Co-op: the night keeps going while this menu is open. Resume quickly!", S.AMBER2, 13))
	v.add_child(_sub("Field guide", 2, 8))
	var fg := HBoxContainer.new()
	fg.add_theme_constant_override("separation", 22)
	fg.alignment = BoxContainer.ALIGNMENT_CENTER
	# map column
	var c1 := VBoxContainer.new()
	c1.custom_minimum_size.x = 300
	c1.add_child(_fg_head("The district \u00B7 %d%% reclaimed" % int(GMath.js_round(G.chain.reclaimed * 100))))
	var mp := Minimap.new()
	mp.setup(G, true)
	mp.custom_minimum_size = Vector2(300, 300)
	mp.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	c1.add_child(mp)
	c1.add_child(_fg_note(Gd.goal))
	fg.add_child(c1)
	# chain + light
	var c2 := VBoxContainer.new()
	c2.custom_minimum_size.x = 360
	c2.add_child(_fg_head("The chain of light"))
	for r in Gd.chainRules: c2.add_child(_fg_row(r[0], r[1]))
	fg.add_child(c2)
	# houses, Light, Murk, lamps (v8.16, #36: the top of the pause screen was cut off: Light moved to the short third
	# column, so the guide is less tall)
	var c3 := VBoxContainer.new()
	c3.custom_minimum_size.x = 360
	c3.add_child(_fg_note(Gd.houses))
	c3.add_child(_fg_head("Light"))
	var sw := {dark = D.palette.dark1, dim = D.palette.dim, lit = D.palette.lit, blazing = D.palette.blazing}
	for k in [["dark", "Dark"], ["dim", "Dim"], ["lit", "Lit"], ["blazing", "Blazing"]]:
		c3.add_child(_fg_row(k[1], Gd.tiers[k[0]], false, S.hex(sw[k[0]])))
	c3.add_child(_fg_note(Gd.blazingRule))
	c3.add_child(_fg_head("Murk"))
	for k in Gd.enemies:
		var met: bool = hud.ui.hintShown.has("met:" + k)
		c3.add_child(_fg_row(Gd.enemies[k][0] if met else "???", Gd.enemies[k][1] if met else "Not met yet.", not met))
	c3.add_child(_fg_head("Your lamps (%d left)" % int(G.player.lamps)))
	for k in G.unlockedLamps:
		c3.add_child(_fg_row(str(D.lamps.types[k].name) + (" \u25C0" if G.player.lampType == k and G.unlockedLamps.size() > 1 else ""), UiText.lamp_line(k)))
	fg.add_child(c3)
	for c in [c1, c2, c3]: c.add_theme_constant_override("separation", 3)
	v.add_child(fg)
	var ctl := _p(UiText.CONTROLS, S.DIMTXT, 12, 1060)
	v.add_child(_margin(ctl, 8, 0))
	v.add_child(_cards_block("Your cards"))
	# look speed
	var opts := _row(14)
	opts.add_child(S.label("Look speed", 14, S.BODY, S.SERIF, 0.0, false))
	var sl := HSlider.new()
	sl.min_value = 0.3; sl.max_value = 2.5; sl.step = 0.1; sl.value = hud.input.sens
	sl.custom_minimum_size = Vector2(160, 16)
	sl.focus_mode = Control.FOCUS_NONE
	_slider_look(sl)
	sl.value_changed.connect(func(x): hud.input.sens = x)
	opts.add_child(sl)
	opts.add_child(_audio_opts())
	var ft: VBoxContainer = pages.pause.footer
	for c in ft.get_children():
		ft.remove_child(c); c.queue_free()
	v = ft
	v.add_child(_margin(opts, 4, 8))   # the settings stay on screen with the buttons, under the scrolling guide
	var row := _row()
	row.add_child(_btn("Resume", false, func(): hud.enter_play(), 15, Vector2(20, 9)))
	if fr: row.add_child(_btn("Skip tutorial", true, func(): hud.skip_first_round(), 15, Vector2(20, 9)))
	elif not coop: row.add_child(_btn("Restart run", true, func(): hud.start_run(G.cls, float(G.seed)), 15, Vector2(20, 9)))
	elif G.get("netRole") == "host": row.add_child(_btn("Restart run", true, func(): hud.play.coop.host_start(float(G.seed)), 15, Vector2(20, 9)))
	row.add_child(_btn("Main menu", true, func(): leave_row.visible = true; row.visible = false, 15, Vector2(20, 9)))
	v.add_child(row)
	leave_row = _row(6)
	leave_row.add_child(S.label("Leave this run?" if not coop else "Leave the game? It ends for everyone." if G.get("netRole") == "host" else "Leave the game? The others play on.", 14, S.AMBER2, S.SERIF, 0.18, false))
	leave_row.add_child(_btn("Leave", false, func(): hud.to_title(), 15, Vector2(20, 9)))
	leave_row.add_child(_btn("Stay", true, func(): leave_row.visible = false; row.visible = true, 15, Vector2(20, 9)))
	leave_row.visible = false
	v.add_child(leave_row)
	var fbr := _row()
	fbr.add_child(_btn("Send feedback", true, _send_feedback, 13, Vector2(14, 7)))
	v.add_child(fbr)
	var note := _p("Left/right arrows also turn.", S.GOLD, 13)
	note.modulate.a = 0.8
	v.add_child(note)
	var ver := S.label(version_text(), 12, S.GOLD, S.SERIF, 0.18, false)
	ver.uppercase = false; ver.modulate.a = 0.55
	ver.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	v.add_child(ver)
	mp.redraw()


func _fg_head(t: String) -> Control:
	return _margin(S.label(t, 12, S.AMBER2, S.CINZEL, 0.18, false), 8, 4)


func _fg_note(t) -> Label:
	var l := S.label(str(t), 13, S.BODY, S.SERIF, 0.0, false)
	l.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	l.custom_minimum_size.x = 280
	l.add_theme_constant_override("line_spacing", 3)
	return l


func _fg_row(name, text, unk := false, swatch = null) -> Control:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 8)
	if swatch != null:
		var sp := S.panel(S.box(swatch, Color(1, 0.94, 0.78, 0.4), 1, 3))
		sp.custom_minimum_size = Vector2(14, 14)
		sp.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
		h.add_child(_margin(sp, 2, 0))
	var n := S.label(str(name), 13, S.GOLD, S.SERIF, 0.0, false)
	if swatch == null: n.custom_minimum_size.x = 92
	n.size_flags_vertical = Control.SIZE_SHRINK_BEGIN
	h.add_child(n)
	var t := S.label(str(text), 13, S.BODY, S.SERIF, 0.0, false)
	t.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART
	t.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	t.custom_minimum_size.x = 180
	t.add_theme_constant_override("line_spacing", 2)
	h.add_child(t)
	if unk: h.modulate.a = 0.5
	return h
