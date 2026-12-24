class_name AiDebug
extends Control
## view/aiDebug.js (v8.11, flag aidebug, off by default: --flags=aidebug). Above each Murk a small label with its type
## and what it is doing ("gloam · hunt", "wisp · watch", "snuffer · → lamp 12", "stalled"), and a thin line from it to
## the point it is steering at (amber: walking straight, teal: following the nav field round the blocks).
## View only: reads the rules state (e.steerX/Z, e.navOn, e.state...) and changes nothing. Drawn as a screen overlay.

var G: Dictionary
var font: Font


func setup(g: Dictionary) -> void:
	G = g
	set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	font = SystemFont.new()
	font.font_names = PackedStringArray(["Consolas", "Courier New", "monospace"])
	font.font_weight = 700


static func _gt(e: Dictionary, k: String, t: float) -> bool:
	var v = e.get(k)
	return v != null and float(v) > t


static func _lamp_name(o) -> String:
	return " " + JS.str(o.id) if o is Dictionary and o.get("id") != null else ""


## what this enemy is doing, in a few words
static func ai_label(G: Dictionary, e: Dictionary) -> String:
	var what: String
	var t: float = JS.num(G, "time")
	if _gt(e, "pinUntil", t): what = "trapped"
	elif _gt(e, "stunUntil", t): what = "stunned"
	elif _gt(e, "pullUntil", t): what = "\u2192 bell"
	elif e.state == "watch": what = "watch (no dark spot)" if JS.truthy(e.get("noSpot")) else "watch"
	elif e.state == "scatter": what = "scatter"
	elif e.type == "snuffer":
		var tg = e.get("target")
		if tg == null: what = "lurk"
		else:
			what = ("snuffing " if JS.same(e.get("wantMove"), false) else "\u2192 ") + ("lamp" if tg.kind == "street" or tg.kind == "lamp" else str(tg.kind)) + _lamp_name(tg.get("obj"))
	elif JS.truthy(e.get("goal")): what = "surge \u2192 lamp" + _lamp_name(e.goal)
	elif e.type == "gloam": what = "WINDUP" if e.state == "windup" else "between swings" if JS.truthy(e.get("shuffling")) else "hunt"
	elif e.type == "wisp": what = "hunt" if e.state == "approach" else str(e.state)
	else: what = str(e.state)
	if JS.num(e, "stallT") > 0.3: what += " \u00B7 stalled"
	elif JS.truthy(e.get("navOn")): what += " \u00B7 path"
	return "%s \u00B7 %s" % [e.type, what]


func _process(_dt: float) -> void:
	visible = Flags.flag("aidebug") and G.get("world") != null
	if visible: queue_redraw()


func _draw() -> void:
	var cam := get_viewport().get_camera_3d()
	if cam == null: return
	for e in G.enemies:
		if JS.truthy(e.get("dead")) or e.get("steerX") == null: continue
		var text := ai_label(G, e)
		var col := Color("#ff6a5a") if "stalled" in text else Color("#8ff7e4") if e.state == "watch" or e.state == "scatter" else Color("#ffcf7a") if e.type == "gloam" else Color("#e8f4f0")
		var a := Vector3(e.x, 0.15, e.z)
		var b := Vector3(e.steerX, 0.15, e.steerZ)
		if not JS.same(e.get("wantMove"), false) and not cam.is_position_behind(a) and not cam.is_position_behind(b):
			draw_line(cam.unproject_position(a), cam.unproject_position(b), Color("#5fe8d0") if JS.truthy(e.get("navOn")) else Color("#ffb347"), 1.5, true)
		var top: float = 5.2 * JS.num(e, "scale") if e.type == "lampEater" else JS.num(e, "y") + 0.9 if e.type == "wisp" else 2.7 if e.type == "gloam" else 3.1
		var p := Vector3(e.x, top, e.z)
		if cam.is_position_behind(p): continue
		var sp := cam.unproject_position(p)
		var sz := font.get_string_size(text, HORIZONTAL_ALIGNMENT_LEFT, -1, 14)
		draw_rect(Rect2(sp - Vector2(sz.x / 2 + 8, 11), Vector2(sz.x + 16, 22)), Color(4 / 255.0, 8 / 255.0, 10 / 255.0, 0.72))
		draw_string(font, sp + Vector2(-sz.x / 2, 5), text, HORIZONTAL_ALIGNMENT_LEFT, -1, 14, col)
