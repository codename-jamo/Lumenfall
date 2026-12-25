class_name GameUI
extends Control
## ui/ui.js for Godot: the G.ui object the rules call (banner, caption, hint, toast, hurt, flash, fade, ...) with the
## web's queueing and timing, and the in-game HUD it draws (banner, district map, houses line, beacon / boss bars,
## crosshair heat arc, interact ring, hint line, toasts, lamps, light chip, burst zone, oil spent, controls strip,
## surge marker, test HUD, and the full-screen hurt / low-oil / surge / flash / fade overlays).
## Method names stay camelCase because the rules call them as the web does. Screens live in screens.gd, the v8.2
## HUD (ember bar, card tray, abilities) in hud82.gd.

const S = preload("res://play/ui/ui_style.gd")
const PLAYING := ["walk", "stand", "boss", "bossIntro"]
const HINTS_FILE := "user://lamplighters_hints.json"

var G: Dictionary
var hud: Node                       # the Hud (screens, hud82)

# ---- ui.js state (same names)
var hintQ: Array = []
var hintShown := {}                 # a JS Set: has(k) / hintShown[k] = true
var hintT := 0.0
var hintCur = null
var hurtA := 0.0
var flashA := 0.0
var debug := false
var sticky = null
var hudMode := 0
var chipKey := ""
var mapT := 0.0
var mapBig := false
var mapRotate := false
var mapArrow = null
var oilSpentT := 0.0
var bannerT = null
var capFree := 0.0
var stripKey := ""
var housesKey := ""
var standKey := ""
var screen_name = null              # the open screen, or null in play
var tray_on := false                # hud82: the tray is up (the hint line moves up)

# ---- nodes
var hud_root: Control               # #hud: hidden under every screen
var fr_ui: FirstRoundUI             # ui/firstRound.js: the tutorial's bar, target marker and oil callout
var banner_box: VBoxContainer
var banner_t: Label
var banner_s: Label
var banner_a := 0.0
var banner_want := 0.0
var minimap: Minimap
var houses: VBoxContainer
var houses_b: Label
var houses_s: Label
var standbar: VBoxContainer
var stand_lbl: Label
var stand_small: Label
var stand_fill: FillBar
var bossbar: VBoxContainer
var boss_fill: FillBar
var crosshair: Crosshair
var coop_hud: CoopHud               # main.js updateCoopHud + the spectator label (v8 / v8.8)
var spectate := Spectate.new()
var interact: Interact
var hint_box: PanelContainer
var hint_lbl: Label
var hint_a := 0.0
var hint_want := 0.0
var toasts: VBoxContainer
var lamps_row: Label
var lamps_lbl: Label
var lamps_box: VBoxContainer
var chip: PanelContainer
var chip_arrow: Label
var chip_word: Label
var chip_line: Label
var burst_box: PanelContainer
var oilspent: Label
var ctlstrip: PanelContainer
var ctl_flow: HFlowContainer
var debug_lbl: Label
var surgemark: Control
var surge_arr: Label
var surge_lbl: Label
var vignette: ColorRect
var lowoil: ColorRect
var surgewarn: ColorRect
var flash_rect: ColorRect
var fade_rect: ColorRect
var fade_want := 0.0


func setup(g: Dictionary, h: Node) -> void:
	G = g
	hud = h
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	_build()


## The remembered first-run hints (web: localStorage 'lamplighters.hints'); never in test runs.
func load_hints() -> void:
	if not FileAccess.file_exists(HINTS_FILE): return
	var j = JSON.parse_string(FileAccess.get_file_as_string(HINTS_FILE))
	if j is Array:
		for k in j: hintShown[str(k)] = true


# ================================================================ the G.ui API (ui.js names)
func oilSpent(n = 0) -> void:
	oilSpentT = 1.4
	oilspent.text = "\u2212%s oil" % JS.str(n)


func persist(..._a: Array) -> void:
	if JS.truthy(G.get("testMode")): return
	var f := FileAccess.open(HINTS_FILE, FileAccess.WRITE)
	if f: f.store_string(JSON.stringify(hintShown.keys()))


func resetHints() -> void:
	hintShown.clear(); persist()


func clearHints(..._a: Array) -> void:
	hintQ.clear(); hintT = 0.0; hintCur = null
	hint_want = 0.0; hint_a = 0.0
	hint_box.modulate.a = 0.0


## one hint at a time; key = shown once per player. valid(): checked again when it reaches the front; stale ones drop.
func hint(text = null, key = null, force = false, valid = null) -> void:
	if not JS.truthy(text) or G.get("fr") != null: return   # the First Round tutorial speaks alone (its caption is G.ui.sticky)
	if key != null and hintShown.has(key) and not force: return
	if key != null:
		hintShown[key] = true; persist()
	if hintCur == text: return
	for q in hintQ:
		if q.text == text: return
	var item := {text = text, valid = valid, t = JS.num(G, "time"), dur = 4.2, cap = false}
	if force:
		hintQ.push_front(item)
		if hintCur != null: hintT = minf(hintT, 0.6)
	else:
		hintQ.append(item)


## a once-per-player explanation that jumps the queue and stays up a little longer
func caption(text = null, key = null) -> void:
	if not JS.truthy(text) or G.get("fr") != null or (key != null and hintShown.has(key)): return
	if key != null:
		hintShown[key] = true; persist()
	var i := -1
	for j in hintQ.size():
		if not hintQ[j].cap: i = j; break
	hintQ.insert(hintQ.size() if i < 0 else i, {text = text, valid = null, t = JS.num(G, "time"), dur = 6.0, cap = true})
	if hintCur != null: hintT = minf(hintT, 0.3)


## H cycles: 0 normal, 1 + test HUD, 2 clean (no chip, strip or test HUD)
func cycleHud() -> void:
	hudMode = (hudMode + 1) % 3
	debug = hudMode == 1
	debug_lbl.visible = debug


func toast(text = "", cls = "") -> void:
	var l := S.label(str(text), 15, S.AMBER2 if cls == "good" else S.BAD if cls == "bad" else S.GOLD)
	l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	l.set_meta("age", 0.0)
	l.modulate.a = 0.0
	toasts.add_child(l)
	while toasts.get_child_count() > 3:
		var c := toasts.get_child(0)
		toasts.remove_child(c); c.queue_free()


func hurt(a = 0.0) -> void: hurtA = minf(1.0, hurtA + 0.35 + float(a) * 0.5)
func flash(a = 0.0) -> void: flashA = minf(0.6, flashA + float(a))
func pulseOil(..._a: Array) -> void: flash(0.15)


func banner(title = "", sub = "", hold = 4.0) -> void:
	banner_t.text = str(title)
	banner_s.text = str(sub)
	banner_want = 1.0
	bannerT = float(hold)


func fade(on = false) -> void: fade_want = 1.0 if JS.truthy(on) else 0.0


func showDawn(_G = null, choices = null, _on_pick = null) -> void:
	hud.screens.show_dawn(choices if choices != null else G.get("draft"))


func showEnd(_G = null, won = false) -> void:
	hud.screens.show_end(JS.truthy(won))


## ui.js screen(name): one screen at a time; no HUD under any screen
func screen(name) -> void:
	screen_name = name
	hud.screens.show_screen(name)
	if name == "dawn" or name == "end":
		for c in toasts.get_children(): c.queue_free()
		clearHints()
	hud_root.visible = name == null
	for o in [lowoil, surgewarn]: o.visible = name == null or name == "pause"


# ================================================================ per frame (ui.js update)
func update(dt: float) -> void:
	if fr_ui != null: fr_ui.update(screen_name == null)
	if coop_hud != null: coop_hud.update(screen_name == null and hud_root.visible)
	crosshair.visible = not spectate.watching   # (body.spectating #crosshair)
	var P: Dictionary = G.player
	var D: Dictionary = GameData.DATA
	var now := JS.num(G, "time")
	# ---- hints
	hintT -= dt
	if hintT <= 0:
		while not hintQ.is_empty() and ((hintQ[0].valid is Callable and not hintQ[0].valid.call()) or now - hintQ[0].t > (40.0 if hintQ[0].cap else 10.0)):
			hintQ.pop_front()
		var wait: bool = sticky != null and not hintQ.is_empty() and hintQ[0].cap and now < capFree
		if not hintQ.is_empty() and not wait:
			var it: Dictionary = hintQ.pop_front()
			hintCur = it.text
			_hint_style(str(it.text), "cap" if it.cap else "")
			hint_want = 1.0
			hintT = it.dur
			if it.cap:
				if sticky != null: hintT = 4.5
				capFree = now + hintT + 4
		elif sticky != null and G.phase in ["walk", "stand"] and P.alive:
			if hintCur != sticky:
				hintCur = sticky
				_hint_style(str(sticky), "sticky")
			hint_want = 1.0; hintT = 0.25
		elif hintCur != null:
			hintCur = null; hint_want = 0.0
	hint_a = move_toward(hint_a, hint_want, dt / 0.4)
	hint_box.modulate.a = hint_a
	hint_box.offset_bottom = -(310.0 if tray_on else 92.0); hint_box.offset_top = hint_box.offset_bottom
	# v8.10.1: with the hand up (left side, taller with its footer), hints move to the right so they never cover it
	var right: bool = tray_on and not JS.truthy(G.input.isTouch)
	if right != _hint_right:
		_hint_right = right
		if _hint_raw != "": _hint_style(_hint_raw, _hint_kind)
	hint_box.anchor_left = 1.0 if right else 0.5; hint_box.anchor_right = hint_box.anchor_left
	hint_box.grow_horizontal = Control.GROW_DIRECTION_BEGIN if right else Control.GROW_DIRECTION_BOTH
	hint_box.offset_left = -24.0 if right else 0.0; hint_box.offset_right = hint_box.offset_left
	if bannerT != null:
		bannerT -= dt
		if bannerT < 0: banner_want = 1.0 if G.phase == "stand" or G.phase == "boss" else 0.0
	banner_a = move_toward(banner_a, banner_want, dt / 0.6)
	banner_box.modulate.a = banner_a
	# ---- toasts: fade in 10%, hold, fade out from 80% of 3.2 s
	for t in toasts.get_children():
		var age: float = t.get_meta("age") + dt
		t.set_meta("age", age)
		var f := age / 3.2
		t.modulate.a = clampf(f / 0.1, 0, 1) if f < 0.1 else 1.0 if f < 0.8 else clampf((1.0 - f) / 0.2, 0, 1)
		if age > 3.3: t.queue_free()
	# ---- overlays
	hurtA = maxf(0, hurtA - dt * 1.6)
	flashA = maxf(0, flashA - dt * 3)
	vignette.modulate.a = hurtA
	flash_rect.modulate.a = flashA
	fade_rect.modulate.a = move_toward(fade_rect.modulate.a, fade_want, dt / 1.2)
	var oilF: float = P.oil / D.player.maxOil
	lowoil.modulate.a = maxf(0, (0.35 - oilF) / 0.35) * 0.8 * (0.85 + 0.15 * sin(now * 6)) if G.world != null and P.alive else 0.0
	var si: float = float(G.surge.intensity) if G.world != null and P.alive and G.phase in ["walk", "stand"] else 0.0
	surgewarn.modulate.a = minf(1, si * 1.1) * (0.8 + 0.2 * sin(now * 3)) if si > 0.05 else 0.0
	if G.world == null: return
	# ---- heat arc
	var heat: float = 1.0 if JS.num(P, "lock") > 0 else JS.num(P, "heat")
	crosshair.heat = heat
	crosshair.arc_color = (Color("#ff6a3a") if sin(now * 20) > 0 else Color("#7a2a10")) if JS.num(P, "lock") > 0 else Color("#ff9a4a") if heat > 0.75 else Color("#ffcf7a")
	crosshair.queue_redraw()
	# ---- interact ring
	var I: Dictionary = P.interact
	if I.target != null and G.phase in ["walk", "stand", "boss"]:
		interact.visible = true
		interact.progress = I.progress
		interact.denied = JS.same(I.target.get("afford"), false)
		interact.set_label(str(I.target.label))
		interact.queue_redraw()
	else:
		interact.visible = false
	# ---- light chip
	var playing: bool = G.phase in PLAYING and P.alive
	var ci = UiText.chip_info(G, int(G.feet)) if playing and G.has("feet") else null
	if ci != null:
		var k: String = ci.cls + ci.word + ci.line + str(ci.burst)
		if k != chipKey:
			chipKey = k
			var col: Color = {up = Color("#ffd98a"), full = Color("#fff0c8"), hold = Color("#d8c49a"), down = Color("#8ff7e4"), cut = Color("#5fd3c4")}.get(ci.cls, S.GOLD)
			chip_arrow.text = ci.arrow; chip_word.text = ci.word
			# max-width min(320px, 44vw): long lines wrap
			var avail := minf(320, get_viewport_rect().size.x * 0.44) - 16 - 20 - 16 - S.font(S.CINZEL_B, 12, 0.18).get_string_size(str(ci.word).to_upper(), HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x
			chip_line.text = S.wrap(S.SERIF, 13, str(ci.line), avail)
			chip.reset_size()
			chip_arrow.add_theme_color_override("font_color", col)
			chip_word.add_theme_color_override("font_color", col)
			burst_box.visible = ci.burst
	chip.visible = ci != null and hudMode != 2
	if ci == null or hudMode == 2: burst_box.visible = false
	oilSpentT = maxf(0, oilSpentT - dt)
	oilspent.modulate.a = minf(1, oilSpentT * 2) if oilSpentT > 0 else 0.0
	# ---- controls strip: night 1 only (hidden under 1100 px like the web)
	var vw := get_viewport_rect().size.x
	var show_strip: bool = playing and int(G.night) == 0 and hudMode != 2 and vw >= 1100
	ctlstrip.visible = show_strip and G.get("fr") == null   # (body.fr-on #ctlstrip: hidden in the First Round)
	if show_strip:
		var multi: bool = G.unlockedLamps.size() > 1
		var k := "%d|%s|%s" % [int(P.lamps), multi, P.lampType]
		if k != stripKey:
			stripKey = k
			_fill_strip(int(P.lamps), multi)
		var total := -14.0
		for c in ctl_flow.get_children(): if not c.is_queued_for_deletion(): total += c.get_combined_minimum_size().x + 14
		ctl_flow.custom_minimum_size.x = minf(total, vw - 720)
	# ---- lamps
	var mx: int = maxi(int(G.stats0.maxLamps), int(P.lamps))
	var row := ""
	for i in mx: row += "\u25C6" if i < int(P.lamps) else "\u25C7"
	lamps_row.text = row
	var t_name: String = D.lamps.types[P.lampType].name
	lamps_lbl.text = "%s  (R to switch)" % t_name if G.unlockedLamps.size() > 1 else "Lamps  \u00B7  RMB"
	# ---- houses + reclaimed
	var W: Dictionary = G.world
	var ns: Dictionary = G.nightStats
	var hk := "%d|%d|%d|%d" % [int(ns.saved), W.houses.size(), int(ns.lost), int(GMath.js_round(G.chain.reclaimed * 100))]
	if hk != housesKey:
		housesKey = hk
		houses_b.text = "District reclaimed %d%%" % int(GMath.js_round(G.chain.reclaimed * 100))
		houses_s.text = "Houses saved %d / %d%s" % [int(ns.saved), W.houses.size(), (" \u00B7 %d lost" % int(ns.lost)) if ns.lost else ""]
	# ---- stand / boss bars
	var b: Dictionary = W.beacon
	standbar.visible = G.phase == "stand"
	if G.phase == "stand":
		var out: bool = not JS.truthy(G.get("inStandRing")) or not JS.truthy(G.get("beaconLinked"))
		stand_fill.frac = b.progress
		if out: stand_fill.set_colors(Color("#50605e"), Color("#50605e"))
		else: stand_fill.set_colors(Color("#b47a2e"), Color("#ffe3a0"))
		var lostN: float = ns.lost * D.houses.lostExtraEnemies
		var lbl: String = "The beacon is cut off: link your chain to it!" if not JS.truthy(G.get("beaconLinked")) else ("Lighting the lighthouse" if JS.truthy(W.get("isHarbour")) else "Lighting the beacon") if JS.truthy(G.get("inStandRing")) else "Get back inside the ring!"
		var key := lbl + JS.str(lostN)
		if standKey != key:
			standKey = key
			stand_lbl.text = lbl
			stand_small.text = "The lost come back as Murk: +%s" % JS.str(lostN)
			stand_small.visible = lostN > 0
	var boss = null
	for e in G.enemies:
		if e.type == "lampEater" and not JS.truthy(e.get("dead")): boss = e; break
	bossbar.visible = boss != null
	if boss != null: boss_fill.frac = boss.hp / boss.maxHp
	# ---- district map (throttled), M = big
	var mm := 250.0
	if mapBig:
		var vs := get_viewport_rect().size
		mm = minf(420, minf(vs.y * 0.55, vs.x * 0.5 - 160))
	minimap.size = Vector2(mm, mm)
	minimap.position = Vector2(get_viewport_rect().size.x - 14 - mm, 14)
	houses.offset_top = mm + 20; houses.offset_bottom = mm + 20
	mapT -= dt
	if mapT <= 0:
		mapT = 0.05 if mapRotate else 0.12
		minimap.redraw()
	# ---- surge marker at the screen edge, pointing where it comes from
	var mk = G.surge.marker() if G.phase in ["walk", "stand"] and P.alive else null
	if mk != null:
		var fx := -sin(P.yaw); var fz := -cos(P.yaw); var rx := cos(P.yaw); var rz := -sin(P.yaw)
		var dx: float = mk.x - P.x; var dz: float = mk.z - P.z
		var ang := atan2(dx * rx + dz * rz, dx * fx + dz * fz)
		var vs := get_viewport_rect().size
		var ex := vs.x / 2 - 70; var ey := vs.y / 2 - 90
		var kk := minf(ex / maxf(1e-3, absf(sin(ang))), ey / maxf(1e-3, absf(cos(ang))))
		surgemark.position = Vector2(vs.x / 2 + sin(ang) * kk, vs.y / 2 - cos(ang) * kk)
		surge_arr.rotation = ang
		surge_lbl.text = "SURGE in %d" % int(ceil(mk.t)) if mk.warn else "SURGE %d m" % int(GMath.js_round(GMath.hypot(dx, dz)))
		surge_arr.modulate.a = (0.45 + 0.55 * (0.5 + 0.5 * sin(now * TAU))) if mk.warn else 1.0
		surgemark.visible = true
	else:
		surgemark.visible = false
	# ---- test HUD (H)
	if debug:
		var lvn: Array = Light.LEVEL_NAMES
		var sc = G.surge.cur
		var alive_n := 0
		for e in G.enemies: if not JS.truthy(e.get("dead")): alive_n += 1
		var surge_s := ""
		if sc != null:
			var left := 0
			for e in sc.foes: if not JS.truthy(e.get("dead")): left += 1
			surge_s = "%s %d left" % [sc.phase, left]
		else: surge_s = "next in %d s" % int(G.surge.nextT)
		debug_lbl.text = ("fps %d  seed %s  night %d  %s\n" % [Engine.get_frames_per_second(), JS.str(G.seed), int(G.night) + 1, G.phase]) + \
			("oil %.1f / %s  ring %.2f m\n" % [P.oil, JS.str(G.stats0.maxOil), JS.num(P, "glowR")]) + \
			("heat %d%%%s  lamps %d\n" % [int(JS.num(P, "heat") * 100), " LOCKED" if JS.num(P, "lock") > 0 else "", int(P.lamps)]) + \
			("light here %s  world %s\n" % [lvn[int(JS.num(G, "lightLevelAtPlayer"))], lvn[int(JS.num(P, "worldLevel"))]]) + \
			("pos %.1f, %.1f  oil %s%.1f/s  %s\n" % [P.x, P.z, "+" if JS.num(P, "oilRate") >= 0 else "", JS.num(P, "oilRate"), "MURK" if JS.truthy(P.get("inMurk")) else "connected"]) + \
			("chain %d connected, %d cut  reclaimed %d%%  hearth x%.2f\n" % [int(G.chain.connectedCount), int(G.chain.cutCount), int(G.chain.reclaimed * 100), G.chain.hearthScale]) + \
			("surge %s  #%d\n" % [surge_s, int(G.surge.count)]) + \
			("enemies %d  lights %d\n" % [alive_n, G.lights.size()]) + \
			("cards %d%s" % [G.cards.size(), "  GOD" if JS.truthy(G.get("god")) else ""])


var _hint_raw := ""
var _hint_kind := ""
var _hint_right := false
func _hint_style(text: String, kind: String) -> void:
	_hint_raw = text; _hint_kind = kind
	# max-width 86vw; v8.10.1 beside the hand (right side): 100vw - 660px, at 16 px
	var fs := 16 if _hint_right else 18
	hint_lbl.add_theme_font_size_override("font_size", fs)
	hint_lbl.text = S.wrap(S.SERIF, fs, text, (get_viewport_rect().size.x - 660 if _hint_right else get_viewport_rect().size.x * 0.86) - 28)
	var border := Color("#fff0c8") if kind == "cap" else S.AMBER if kind == "sticky" else Color(0.9, 0.65, 0.29, 0.5)
	var sb := S.box(Color(0.02, 0.047, 0.055, 0.75 if kind == "cap" else 0.6), Color(0, 0, 0, 0), 0, 4, Vector4(14, 6, 14, 6))
	sb.corner_radius_bottom_left = 0; sb.corner_radius_bottom_right = 0
	sb.border_color = border; sb.border_width_bottom = 1
	hint_box.add_theme_stylebox_override("panel", sb)


func _fill_strip(lamps: int, multi: bool) -> void:
	for c in ctl_flow.get_children(): c.queue_free()
	var items := [["WASD", "move"], ["Mouse", "look"], ["LMB", "beam"], ["RMB", "plant lamp (%d)" % lamps], ["Q / F", "abilities"], ["Space", "jump"], ["Hold E", "use"]]
	if multi: items.append(["R", "switch lamp"])
	items.append(["Esc", "guide"])
	for it in items: ctl_flow.add_child(key_item(it[0], it[1], 12))


## <b>KEY</b> verb: a bordered key cap and its word (the controls strip and the title's controls line)
static func key_item(key: String, verb: String, size := 12) -> HBoxContainer:
	var h := HBoxContainer.new()
	h.add_theme_constant_override("separation", 3)
	h.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var kp := S.panel(S.box(Color(0, 0, 0, 0), Color(0.9, 0.65, 0.29, 0.6), 1, 3, Vector4(4, 0, 4, 0)))
	kp.add_child(S.label(key, size, S.AMBER2))
	h.add_child(kp)
	if verb != "": h.add_child(S.label(verb, size, S.BODY))
	return h


# ================================================================ building the nodes
func _build() -> void:
	hud_root = Control.new()
	hud_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	hud_root.mouse_filter = Control.MOUSE_FILTER_IGNORE
	add_child(hud_root)
	coop_hud = CoopHud.new()
	coop_hud.setup(G, G.get("audio"), spectate)
	hud_root.add_child(coop_hud)
	fr_ui = FirstRoundUI.new()
	fr_ui.ui = self
	fr_ui.setup(G)
	hud_root.add_child(fr_ui)
	var aid := AiDebug.new()   # view/aiDebug.js: Murk labels + steering lines (flag aidebug)
	aid.setup(G)
	hud_root.add_child(aid)
	# banner
	banner_box = VBoxContainer.new()
	banner_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	banner_box.add_theme_constant_override("separation", 4)
	S.center_x(banner_box, 14)
	var trow := HBoxContainer.new()
	trow.alignment = BoxContainer.ALIGNMENT_CENTER
	trow.add_theme_constant_override("separation", 16)
	trow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	trow.add_child(_rule())
	banner_t = S.label("", 28, S.GOLD, S.CINZEL, 0.2)
	banner_t.add_theme_constant_override("shadow_offset_y", 2)
	banner_t.add_theme_constant_override("shadow_outline_size", 2)
	trow.add_child(banner_t)
	trow.add_child(_rule())
	banner_box.add_child(trow)
	banner_s = S.label("", 14, S.AMBER2, S.CINZEL, 0.18)
	banner_s.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	banner_box.add_child(banner_s)
	banner_box.modulate.a = 0.0
	hud_root.add_child(banner_box)
	# district map + houses line
	minimap = Minimap.new()
	minimap.setup(G, false)
	hud_root.add_child(minimap)
	houses = VBoxContainer.new()
	houses.mouse_filter = Control.MOUSE_FILTER_IGNORE
	houses.anchor_left = 1; houses.anchor_right = 1
	houses.grow_horizontal = Control.GROW_DIRECTION_BEGIN
	houses.offset_right = -14; houses.offset_left = -14
	houses.add_theme_constant_override("separation", 0)
	houses_b = S.label("", 12, S.GOLD, S.CINZEL, 0.12)
	houses_s = S.label("", 11, S.AMBER2, S.SERIF, 0.15)
	houses_s.modulate.a = 0.85
	for l in [houses_b, houses_s]:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		houses.add_child(l)
	hud_root.add_child(houses)
	# beacon stand bar
	standbar = VBoxContainer.new()
	standbar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	standbar.add_theme_constant_override("separation", 2)
	S.center_x(standbar, 116)
	stand_lbl = S.label("", 13, S.AMBER2)
	stand_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	stand_small = S.label("", 11, S.BAD)
	stand_small.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	stand_fill = FillBar.new(); stand_fill.custom_minimum_size = Vector2(380, 8)
	stand_fill.set_colors(Color("#b47a2e"), Color("#ffe3a0"))
	for c in [stand_lbl, stand_small, stand_fill]: standbar.add_child(c)
	standbar.visible = false
	hud_root.add_child(standbar)
	# boss bar
	bossbar = VBoxContainer.new()
	bossbar.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bossbar.add_theme_constant_override("separation", 4)
	S.center_x(bossbar, 150)
	var bl := S.label("The Lamp-Eater", 13, S.BAD, S.SERIF, 0.18)
	bl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	boss_fill = FillBar.new(); boss_fill.custom_minimum_size = Vector2(460, 8); boss_fill.frac = 1.0
	boss_fill.set_colors(Color("#1b4a46"), Color("#7fffe0"))
	bossbar.add_child(bl); bossbar.add_child(boss_fill)
	bossbar.visible = false
	hud_root.add_child(bossbar)
	# crosshair + interact ring
	crosshair = Crosshair.new()
	hud_root.add_child(crosshair)
	interact = Interact.new()
	interact.visible = false
	hud_root.add_child(interact)
	# hint line
	hint_box = S.panel(StyleBoxEmpty.new())
	S.center_x(hint_box, 92, true)
	hint_lbl = S.label("", 18, S.GOLD)
	hint_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	hint_lbl.autowrap_mode = TextServer.AUTOWRAP_OFF
	hint_lbl.add_theme_constant_override("shadow_outline_size", 2)
	hint_box.add_child(hint_lbl)
	hint_box.modulate.a = 0.0
	hud_root.add_child(hint_box)
	_hint_style("", "")
	# toasts
	toasts = VBoxContainer.new()
	toasts.mouse_filter = Control.MOUSE_FILTER_IGNORE
	toasts.add_theme_constant_override("separation", 8)
	S.center_x(toasts, 170)
	hud_root.add_child(toasts)
	# lamps (bottom right)
	lamps_box = VBoxContainer.new()
	lamps_box.mouse_filter = Control.MOUSE_FILTER_IGNORE
	lamps_box.add_theme_constant_override("separation", 0)
	lamps_box.anchor_left = 1; lamps_box.anchor_right = 1; lamps_box.anchor_top = 1; lamps_box.anchor_bottom = 1
	lamps_box.grow_horizontal = Control.GROW_DIRECTION_BEGIN; lamps_box.grow_vertical = Control.GROW_DIRECTION_BEGIN
	lamps_box.offset_right = -26; lamps_box.offset_left = -26; lamps_box.offset_bottom = -22; lamps_box.offset_top = -22
	lamps_row = S.label("", 26, S.AMBER2)
	lamps_row.add_theme_font_override("font", S.font(S.SERIF, 26, 6.0 / 26.0))
	lamps_lbl = S.label("", 11, S.GOLD, S.SERIF, 0.18)
	lamps_lbl.modulate.a = 0.85
	for l in [lamps_row, lamps_lbl]:
		l.horizontal_alignment = HORIZONTAL_ALIGNMENT_RIGHT
		lamps_box.add_child(l)
	hud_root.add_child(lamps_box)
	# light chip, burst zone, oil spent (bottom left)
	chip = S.panel(S.box(Color(0.02, 0.047, 0.055, 0.6), Color(0, 0, 0, 0), 0, 4, Vector4(6, 5, 10, 5)))
	_bottom_left(chip, 18, 20)
	var ch := HBoxContainer.new()
	ch.add_theme_constant_override("separation", 8)
	ch.mouse_filter = Control.MOUSE_FILTER_IGNORE
	chip_arrow = S.label("", 15, S.GOLD); chip_arrow.custom_minimum_size.x = 20; chip_arrow.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	chip_word = S.label("", 12, S.GOLD, S.CINZEL_B, 0.18)
	chip_line = S.label("", 13, S.BODY)
	for c in [chip_arrow, chip_word, chip_line]: ch.add_child(c)
	chip.add_child(ch)
	chip.visible = false
	hud_root.add_child(chip)
	burst_box = S.panel(S.box(Color("#ffe6a6"), Color(0, 0, 0, 0), 0, 4, Vector4(12, 5, 12, 5)))
	burst_box.material = null
	burst_box.get_theme_stylebox("panel").shadow_color = Color(1, 0.9, 0.65, 0.7)
	burst_box.get_theme_stylebox("panel").shadow_size = 10
	_bottom_left(burst_box, 18, 62)
	var bh := HBoxContainer.new()
	bh.add_theme_constant_override("separation", 6)
	bh.mouse_filter = Control.MOUSE_FILTER_IGNORE
	bh.add_child(S.label("Burst zone", 13, Color("#2a1a08"), S.CINZEL_B, 0.06, false))
	bh.add_child(S.label("beam x3 \u00B7 kills burst", 11, Color("#2a1a08"), S.SERIF, 0.0, false))
	burst_box.add_child(bh)
	burst_box.visible = false
	hud_root.add_child(burst_box)
	oilspent = S.label("", 15, TEAL_TXT(), S.SERIF_B)
	_bottom_left(oilspent, 22, 96)
	oilspent.modulate.a = 0.0
	hud_root.add_child(oilspent)
	# controls strip (night 1)
	ctlstrip = S.panel(S.box(Color(0.02, 0.047, 0.055, 0.55), Color(0, 0, 0, 0), 0, 4, Vector4(10, 4, 10, 4)))
	S.center_x(ctlstrip, 18, true)
	ctl_flow = HFlowContainer.new()
	ctl_flow.alignment = FlowContainer.ALIGNMENT_CENTER
	ctl_flow.add_theme_constant_override("h_separation", 14)
	ctl_flow.add_theme_constant_override("v_separation", 4)
	ctl_flow.mouse_filter = Control.MOUSE_FILTER_IGNORE
	ctlstrip.add_child(ctl_flow)
	ctlstrip.visible = false
	hud_root.add_child(ctlstrip)
	# test HUD
	debug_lbl = S.label("", 12, Color("#ccffee"), S.MONO, 0.0, false)
	var dp := S.panel(S.box(Color(0, 0, 0, 0.55), Color(0, 0, 0, 0), 0, 4, Vector4(10, 8, 10, 8)))
	dp.position = Vector2(14, 14)
	dp.add_child(debug_lbl)
	debug_lbl.visibility_changed.connect(func(): dp.visible = debug_lbl.visible)
	debug_lbl.visible = false
	dp.visible = false
	hud_root.add_child(dp)
	# full-screen overlays (over the HUD, as in the page)
	lowoil = S.radial(Color(0, 0, 0, 0), 0.35, Color(0, 0, 0, 0.85), 1.0, Color(0, 0, 0, 0.85), 1.0)
	surgewarn = S.radial(Color(0, 0, 0, 0), 0.4, Color(20 / 255.0, 70 / 255.0, 66 / 255.0, 0.45), 0.7, Color(4 / 255.0, 22 / 255.0, 22 / 255.0, 0.9), 1.0)
	vignette = S.radial(Color(0, 0, 0, 0), 0.45, Color(10 / 255.0, 60 / 255.0, 60 / 255.0, 0.55), 0.75, Color(0, 10 / 255.0, 12 / 255.0, 0.95), 1.0)
	for o in [lowoil, surgewarn]:
		o.modulate.a = 0.0
		add_child(o)
	# surge marker
	surgemark = Control.new()
	surgemark.mouse_filter = Control.MOUSE_FILTER_IGNORE
	surge_arr = S.label("\u25B2", 24, TEAL_TXT())
	surge_arr.add_theme_color_override("font_shadow_color", Color("#2f6e66"))
	surge_arr.add_theme_constant_override("shadow_outline_size", 8)
	surge_arr.add_theme_constant_override("shadow_offset_y", 0)
	surge_arr.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	surge_arr.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
	surge_arr.size = Vector2(28, 28); surge_arr.position = Vector2(-14, -14); surge_arr.pivot_offset = Vector2(14, 14)
	surge_lbl = S.label("", 12, TEAL_TXT(), S.SERIF, 0.14)
	surge_lbl.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	surge_lbl.size = Vector2(120, 16); surge_lbl.position = Vector2(-60, 16)
	surgemark.add_child(surge_arr); surgemark.add_child(surge_lbl)
	surgemark.visible = false
	add_child(surgemark)
	vignette.modulate.a = 0.0
	add_child(vignette)
	flash_rect = ColorRect.new()
	flash_rect.color = Color("#fff6dc")
	flash_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	flash_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var add := CanvasItemMaterial.new(); add.blend_mode = CanvasItemMaterial.BLEND_MODE_ADD
	flash_rect.material = add
	flash_rect.modulate.a = 0.0
	add_child(flash_rect)


## the fade to black sits over everything but the screens: hud.gd adds it after hud82
func make_fade() -> ColorRect:
	fade_rect = ColorRect.new()
	fade_rect.color = Color("#040a0c")
	fade_rect.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	fade_rect.mouse_filter = Control.MOUSE_FILTER_IGNORE
	fade_rect.modulate.a = 0.0
	return fade_rect


static func TEAL_TXT() -> Color: return Color("#8ff7e4")


func _rule() -> ColorRect:
	var r := ColorRect.new()
	r.color = Color(1, 0.94, 0.78, 0.7)
	r.custom_minimum_size = Vector2(70, 1)
	r.size_flags_vertical = Control.SIZE_SHRINK_CENTER
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return r


static func _bottom_left(c: Control, left: float, bottom: float) -> void:
	c.anchor_top = 1; c.anchor_bottom = 1
	c.grow_vertical = Control.GROW_DIRECTION_BEGIN
	c.offset_left = left; c.offset_right = left
	c.offset_top = -bottom; c.offset_bottom = -bottom


# ================================================================ small drawn widgets
## A thin framed bar with a horizontal gradient fill (beacon stand, boss).
class FillBar extends Control:
	var frac := 0.0:
		set(v): frac = clampf(v, 0, 1); queue_redraw()
	var c0 := Color.WHITE
	var c1 := Color.WHITE
	func _init() -> void: mouse_filter = Control.MOUSE_FILTER_IGNORE
	func set_colors(a: Color, b: Color) -> void:
		if a != c0 or b != c1:
			c0 = a; c1 = b; queue_redraw()
	func _draw() -> void:
		var r := Rect2(Vector2.ZERO, size)
		draw_rect(r, Color(0, 0, 0, 0.4))
		var w := size.x * frac
		if w > 0:
			var pts := PackedVector2Array([Vector2(0, 0), Vector2(w, 0), Vector2(w, size.y), Vector2(0, size.y)])
			var ce := c0.lerp(c1, frac)
			draw_polygon(pts, PackedColorArray([c0, ce, ce, c0]))
		draw_rect(r, UiStyle.AMBER, false, 1.0)


## The crosshair and the beam's heat arc around it (r 17, from the top, clockwise).
class Crosshair extends Control:
	var heat := 0.0
	var arc_color := Color("#ffcf7a")
	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		anchor_left = 0.5; anchor_right = 0.5; anchor_top = 0.5; anchor_bottom = 0.5
		offset_left = -23; offset_right = 23; offset_top = -23; offset_bottom = 23
	func _draw() -> void:
		var c := Vector2(23, 23)
		if heat > 0.02:
			var col := arc_color; col.a = 0.9
			draw_arc(c, 17, -PI / 2, -PI / 2 + TAU * heat, 64, col, 2.5, true)
		var lc := Color(1, 0.94, 0.78, 0.85)
		for s in [[Vector2(23, 13), Vector2(23, 19)], [Vector2(23, 27), Vector2(23, 33)], [Vector2(13, 23), Vector2(19, 23)], [Vector2(27, 23), Vector2(33, 23)]]:
			draw_line(s[0], s[1], lc, 1.6, true)


## The hold-E ring (r 44) and its key + label under it; teal when you can't afford it.
class Interact extends Control:
	var progress := 0.0
	var denied := false
	var lbl: HBoxContainer
	var key: Label
	var text: Label
	func _init() -> void:
		mouse_filter = Control.MOUSE_FILTER_IGNORE
		anchor_left = 0.5; anchor_right = 0.5; anchor_top = 0.5; anchor_bottom = 0.5
		offset_left = -60; offset_right = 60; offset_top = -60; offset_bottom = 60
		lbl = HBoxContainer.new()
		lbl.add_theme_constant_override("separation", 6)
		lbl.mouse_filter = Control.MOUSE_FILTER_IGNORE
		var kp := UiStyle.panel(UiStyle.box(Color(0, 0, 0, 0), UiStyle.AMBER, 1, 4, Vector4(6, 0, 6, 0)))
		key = UiStyle.label("E", 14, UiStyle.AMBER2)
		kp.add_child(key)
		text = UiStyle.label("", 14, UiStyle.GOLD)
		lbl.add_child(kp); lbl.add_child(text)
		add_child(lbl)
		lbl.resized.connect(func(): lbl.position = Vector2(60 - lbl.size.x / 2, 118))
	func set_label(t: String) -> void:
		if text.text != t: text.text = t
		text.add_theme_color_override("font_color", Color("#8ff7e4") if denied else UiStyle.GOLD)
	func _draw() -> void:
		var c := Vector2(60, 60)
		draw_arc(c, 44, 0, TAU, 96, Color(1, 0.94, 0.78, 0.25), 5, true)
		if progress > 0:
			draw_arc(c, 44, -PI / 2, -PI / 2 + TAU * progress, 96, Color("#5fd3c4") if denied else Color("#ffcf7a"), 5, true)
