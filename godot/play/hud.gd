class_name Hud
extends CanvasLayer
## The HUD and screens over the game (ui/ui.js, ui/hud82.js). First pass: a text stand-in.
## play.gd calls setup(play) once and update() every frame; play exposes game, G, input and the flow calls
## (new_run, take_dawn_card).

var play: Node
var G: Dictionary
var input: PlayInput
var hud: Label
var center: Label


func setup(p: Node) -> void:
	play = p
	G = p.G
	input = p.input
	_build()


func _build() -> void:
	var layer := self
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


func update() -> void:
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
	center.position = play.get_viewport().get_visible_rect().size / 2 - center.size / 2
