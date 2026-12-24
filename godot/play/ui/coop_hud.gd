class_name CoopHud
extends Control
## main.js updateCoopHud (v8) and the spectator label (view/spectate.js, v8.8): the teammates under the map (name, oil,
## guttering timer), your own guttering overlay (countdown + revive bar) or "Out until dawn", a brief alert when a
## teammate goes down, edge arrows to downed teammates, and who you are watching.
const S = preload("res://play/ui/ui_style.gd")
const ACT := ["walk", "stand", "boss", "bossIntro", "snuffed"]
const TEAL := Color("#8ff7e4")

var G: Dictionary
var audio
var spectate: Spectate
var team: VBoxContainer
var team_key := ""
var downed: VBoxContainer
var dn_t: Label
var dn_s: Label
var dn_bar: ColorRect
var dn_fill: ColorRect
var alert: PanelContainer
var alert_l: Label
var spec: VBoxContainer
var sp_w: RichTextLabel
var sp_k: Label
var mate_state := {}
var mate_down_at := {}
var font: Font


func setup(g: Dictionary, a, sp: Spectate) -> void:
	G = g; audio = a; spectate = sp
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	font = S.SERIF
	team = VBoxContainer.new()
	team.mouse_filter = Control.MOUSE_FILTER_IGNORE
	team.add_theme_constant_override("separation", 4)
	add_child(team)
	downed = VBoxContainer.new()
	downed.mouse_filter = Control.MOUSE_FILTER_IGNORE
	downed.add_theme_constant_override("separation", 4)
	dn_t = S.label("", 26, TEAL, S.CINZEL, 0.2)
	dn_s = S.label("", 14, Color("#d6fbf5"), S.SERIF)
	dn_bar = ColorRect.new(); dn_bar.color = Color(0, 0, 0, 0.5); dn_bar.custom_minimum_size = Vector2(220, 6)
	dn_bar.size_flags_horizontal = Control.SIZE_SHRINK_CENTER
	dn_fill = ColorRect.new(); dn_fill.color = Color("#ffcf7a"); dn_bar.add_child(dn_fill)
	for l in [dn_t, dn_s]: l.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	for c in [dn_t, dn_s, dn_bar]: downed.add_child(c)
	add_child(downed)
	alert = PanelContainer.new()
	alert.mouse_filter = Control.MOUSE_FILTER_IGNORE
	alert.add_theme_stylebox_override("panel", S.box(Color(4 / 255.0, 18 / 255.0, 18 / 255.0, 0.72), Color(TEAL, 0.6), 1, 3, Vector4(16, 6, 16, 6)))
	alert_l = S.label("", 15, TEAL, S.SERIF, 0.14)
	alert.add_child(alert_l)
	add_child(alert)
	spec = VBoxContainer.new()
	spec.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sp_w = RichTextLabel.new()
	sp_w.bbcode_enabled = true; sp_w.fit_content = true; sp_w.autowrap_mode = TextServer.AUTOWRAP_OFF
	sp_w.mouse_filter = Control.MOUSE_FILTER_IGNORE
	sp_w.add_theme_font_override("normal_font", S.CINZEL); sp_w.add_theme_font_override("bold_font", S.CINZEL_B)
	sp_w.add_theme_font_size_override("normal_font_size", 18); sp_w.add_theme_font_size_override("bold_font_size", 18)
	sp_w.add_theme_color_override("default_color", Color("#d6fbf5"))
	sp_w.add_theme_constant_override("shadow_offset_y", 2); sp_w.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.9))
	sp_k = S.label("", 13, Color("#bff8f0"), S.SERIF)
	sp_k.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	spec.add_child(sp_w); spec.add_child(sp_k)
	add_child(spec)


func update(hud_visible: bool) -> void:
	var on: bool = JS.truthy(G.get("coop")) and G.get("world") != null and G.phase in ACT and hud_visible
	var vs := get_viewport_rect().size
	var me: Dictionary = G.player
	var dn: bool = on and me.get("state", "up") != "up"
	# your own guttering overlay (58% down; under the spectator label at the top while you watch someone)
	downed.visible = dn
	if dn:
		var watching := spectate.watching
		if me.state == "out":
			dn_t.text = "OUT UNTIL DAWN"
			dn_s.text = "Your teammates carry the night. You come back at the Hearth at dawn."
			dn_bar.visible = false
		else:
			dn_t.text = "GUTTERING \u00B7 %d S" % ceili(JS.num(me, "downT"))
			dn_s.text = "A teammate can hold E on you \u00B7 or crawl into connected Lit light"
			dn_bar.visible = true
			dn_fill.size = Vector2(220 * clampf(JS.num(me, "reviveP"), 0, 1), 6)
		dn_t.add_theme_font_size_override("font_size", 18 if watching else 26)
		dn_s.visible = not watching
		downed.reset_size()
		downed.position = Vector2(vs.x / 2 - downed.size.x / 2, 166.0 if watching else vs.y * 0.58)
	# spectator label: who you watch + how to switch (under the ember bar), or how to start watching
	spec.visible = on and (spectate.text_keys != "")
	if spec.visible:
		sp_w.visible = spectate.text_who != ""
		sp_w.text = "[center]WATCHING [b][color=#%s]%s[/color][/b][/center]" % [spectate.who_color.to_html(false), spectate.text_who.to_upper()] if sp_w.visible else ""
		sp_k.text = spectate.text_keys
		spec.reset_size()
		spec.position = Vector2(vs.x / 2 - spec.size.x / 2, 112.0 if spectate.watching else vs.y * 0.74 - spec.size.y)
	team.visible = on
	if not on:
		alert.visible = false
		queue_redraw()
		return
	# a teammate just went down: a sound and a brief alert (host and client alike, from the synced state)
	var al := ""
	var now := Time.get_ticks_msec()
	for P in G.players:
		if P == me: continue
		var pid := int(P.id)
		var was = mate_state.get(pid)
		var st: String = P.get("state", "up")
		if st == "down" and was != null and was != "down":
			mate_down_at[pid] = now
			if audio != null and audio.has_method("partnerDown"): audio.partnerDown()
		mate_state[pid] = st
		if st == "down" and now - int(mate_down_at.get(pid, -100000)) < 4500: al = "%s is guttering \u00B7 go to them" % P.name
	alert.visible = al != ""
	if alert.visible:
		alert_l.text = al.to_upper()
		alert.reset_size()
		alert.position = Vector2(vs.x / 2 - alert.size.x / 2, vs.y * 0.32)
		alert.modulate.a = 0.75 + 0.25 * sin(now / 1000.0 * 7)
	# the teammates, right-aligned under the map
	var key := ""
	for P in G.players:
		if P == me: continue
		key += "%s|%s|%s|%d|%d;" % [P.id, P.name, P.get("state", "up"), int(clampf(JS.num(P, "oil") / GameData.DATA.player.maxOil, 0, 1) * 70), ceili(JS.num(P, "downT"))]
	if key != team_key:
		team_key = key
		for c in team.get_children(): c.queue_free()
		for P in G.players:
			if P == me: continue
			var st: String = P.get("state", "up")
			var row := HBoxContainer.new()
			row.mouse_filter = Control.MOUSE_FILTER_IGNORE
			row.alignment = BoxContainer.ALIGNMENT_END
			row.add_theme_constant_override("separation", 7)
			var col := Color(str(P.color)) if P.get("color") != null else S.AMBER
			var dot := ColorRect.new(); dot.color = col; dot.custom_minimum_size = Vector2(9, 9); dot.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			var nm := S.label(str(P.name), 12, TEAL if st == "down" else S.GOLD, S.SERIF, 0.06)
			var bar := ColorRect.new(); bar.color = Color(0, 0, 0, 0.5); bar.custom_minimum_size = Vector2(70, 5); bar.size_flags_vertical = Control.SIZE_SHRINK_CENTER
			var fill := ColorRect.new(); fill.color = col
			fill.size = Vector2(70 * clampf(JS.num(P, "oil") / GameData.DATA.player.maxOil, 0, 1), 5); bar.add_child(fill)
			for c in [dot, nm, bar]: row.add_child(c)
			var tag := "GUTTERING %d s" % ceili(JS.num(P, "downT")) if st == "down" else "out until dawn" if st == "out" else ""
			if tag != "": row.add_child(S.label(tag, 11, TEAL, S.SERIF))
			if st == "out": row.modulate.a = 0.5
			team.add_child(row)
	team.reset_size()
	var mm := 250.0
	team.position = Vector2(vs.x - 14 - team.size.x, mm + 64)
	queue_redraw()


## edge arrows to downed teammates, so you can find them (main.js .matemark)
func _draw() -> void:
	if not visible or not team.visible: return
	var me: Dictionary = G.player
	var vs := get_viewport_rect().size
	var fx := -sin(me.yaw)
	var fz := -cos(me.yaw)
	var rx := cos(me.yaw)
	var rz := -sin(me.yaw)
	var t := Time.get_ticks_msec() / 1000.0
	for P in G.players:
		if P == me or P.get("state", "up") != "down": continue
		var dx: float = P.x - me.x
		var dz: float = P.z - me.z
		var ang := atan2(dx * rx + dz * rz, dx * fx + dz * fz)
		var ex := vs.x / 2 - 80
		var ey := vs.y / 2 - 100
		var k := minf(ex / maxf(1e-3, absf(sin(ang))), ey / maxf(1e-3, absf(cos(ang))))
		var c := Vector2(vs.x / 2 + sin(ang) * k, vs.y / 2 - cos(ang) * k)
		var a := 0.7 + 0.3 * sin(t * 2 * PI)
		var tip := c + Vector2(sin(ang), -cos(ang)) * 13
		var l := c + Vector2(sin(ang - 2.5), -cos(ang - 2.5)) * 11
		var r := c + Vector2(sin(ang + 2.5), -cos(ang + 2.5)) * 11
		draw_colored_polygon(PackedVector2Array([tip, l, r]), Color(TEAL, a))
		var txt := "%s \u00B7 %d S \u00B7 %d M" % [str(P.name).to_upper(), ceili(JS.num(P, "downT")), roundi(GMath.hypot(dx, dz))]
		var sz := font.get_string_size(txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 12)
		draw_string(font, c + Vector2(-sz.x / 2 + 1, 31), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color(0, 0, 0, 0.8))
		draw_string(font, c + Vector2(-sz.x / 2, 30), txt, HORIZONTAL_ALIGNMENT_LEFT, -1, 12, Color("#bff8f0"))
