class_name UiStyle
extends RefCounted
## The web game's overlay look (probe/web/style.css) for Godot Controls: its colours, Cinzel + Georgia, the .caps
## letter-spacing, text shadows, the brass buttons and the dark scrims. Sizes are CSS pixels (1 px = 1 Godot px).

const AMBER := Color("#e6a64a")
const AMBER2 := Color("#ffcf7a")
const GOLD := Color("#fff0c8")
const INK := Color("#071013")
const BAD := Color("#7fd6c8")
const BODY := Color("#d8c9a4")      # screen paragraphs
const DIMTXT := Color("#b9ab89")
const TEALTXT := Color("#8ff7e4")

static var CINZEL: Font
static var CINZEL_B: Font
static var SERIF: Font
static var SERIF_B: Font
static var MONO: Font
static var _var := {}
static var _overlay_shader: Shader


static func _static_init() -> void:
	SERIF = _sys(["Georgia", "Times New Roman", "serif"], 400)
	SERIF_B = _sys(["Georgia", "Times New Roman", "serif"], 700)
	MONO = _sys(["Consolas", "Menlo", "monospace"], 400)
	CINZEL = _file("res://play/ui/fonts/cinzel-latin-400-normal.woff2")
	CINZEL_B = _file("res://play/ui/fonts/cinzel-latin-700-normal.woff2")
	_overlay_shader = load("res://play/ui/overlay.gdshader")


static func _sys(names: Array, weight: int) -> Font:
	var f := SystemFont.new()
	f.font_names = PackedStringArray(names)
	f.font_weight = weight
	f.allow_system_fallback = true
	return f


static func _file(path: String) -> Font:
	var f = load(path)
	if f is FontFile:
		f.fallbacks = [SERIF]
		return f
	return SERIF


## A font with CSS letter-spacing (em of the size) baked in; cached.
static func font(base: Font, size: int, em := 0.0) -> Font:
	if em == 0.0: return base
	var px := int(round(em * size))
	var k := "%d|%d" % [base.get_instance_id(), px]
	if not _var.has(k):
		var v := FontVariation.new()
		v.base_font = base
		v.spacing_glyph = px
		_var[k] = v
	return _var[k]


## A label: size px, colour, font, .caps (uppercase + letter-spacing em), CSS text-shadow 0 1px 4px #000.
static func label(text: String, size: int, color: Color, base: Font = null, caps_em := 0.0, shadow := true) -> Label:
	var l := Label.new()
	l.text = text
	l.mouse_filter = Control.MOUSE_FILTER_IGNORE
	style_label(l, size, color, base, caps_em, shadow)
	return l


static func style_label(l: Control, size: int, color: Color, base: Font = null, caps_em := 0.0, shadow := true) -> void:
	if base == null: base = SERIF
	l.add_theme_font_override("font" if l is Label else "normal_font", font(base, size, caps_em))
	l.add_theme_font_size_override("font_size" if l is Label else "normal_font_size", size)
	l.add_theme_color_override("font_color" if l is Label else "default_color", color)
	if l is Label and caps_em > 0.0: l.uppercase = true
	if shadow:
		l.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.75))
		l.add_theme_constant_override("shadow_offset_x", 0)
		l.add_theme_constant_override("shadow_offset_y", 1)
		l.add_theme_constant_override("shadow_outline_size", 1)


## A RichTextLabel that sizes itself to its text (bbcode on).
static func rich(size: int, color: Color, base: Font = null, width := 0.0) -> RichTextLabel:
	var r := RichTextLabel.new()
	r.bbcode_enabled = true
	r.fit_content = true
	r.scroll_active = false
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	r.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART if width > 0 else TextServer.AUTOWRAP_OFF
	if width > 0: r.custom_minimum_size.x = width
	style_label(r, size, color, base)
	if base == null: base = SERIF
	r.add_theme_font_override("bold_font", font(SERIF_B if base == SERIF else CINZEL_B, size))
	r.add_theme_font_size_override("bold_font_size", size)
	r.add_theme_color_override("font_shadow_color", Color(0, 0, 0, 0.75))
	r.add_theme_constant_override("shadow_offset_x", 0)
	r.add_theme_constant_override("shadow_offset_y", 1)
	r.add_theme_constant_override("shadow_outline_size", 1)
	return r


static func box(bg: Color, border := Color(0, 0, 0, 0), bw := 0, radius := 4, pad := Vector4(0, 0, 0, 0)) -> StyleBoxFlat:
	var s := StyleBoxFlat.new()
	s.bg_color = bg
	s.border_color = border
	s.set_border_width_all(bw)
	s.set_corner_radius_all(radius)
	s.content_margin_left = pad.x; s.content_margin_top = pad.y; s.content_margin_right = pad.z; s.content_margin_bottom = pad.w
	s.anti_aliasing = true
	return s


static func panel(sb: StyleBox) -> PanelContainer:
	var p := PanelContainer.new()
	p.add_theme_stylebox_override("panel", sb)
	p.mouse_filter = Control.MOUSE_FILTER_IGNORE
	return p


## .btn (brass gradient, dark ink) or .btn.ghost (amber outline). size: font px.
static func button(text: String, ghost := false, size := 18, pad := Vector2(26, 12)) -> Button:
	var b := Button.new()
	b.text = text.to_upper()
	b.focus_mode = Control.FOCUS_NONE
	b.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	b.add_theme_font_override("font", font(SERIF, size, 0.16))
	b.add_theme_font_size_override("font_size", size)
	var pv := Vector4(pad.x, pad.y, pad.x, pad.y)
	if ghost:
		b.add_theme_stylebox_override("normal", box(Color(0, 0, 0, 0), AMBER, 1, 3, pv))
		b.add_theme_stylebox_override("hover", box(Color(1, 0.8, 0.5, 0.08), AMBER2, 1, 3, pv))
		b.add_theme_stylebox_override("pressed", box(Color(1, 0.8, 0.5, 0.15), AMBER2, 1, 3, pv))
		for k in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]: b.add_theme_color_override(k, AMBER2)
	else:
		b.add_theme_stylebox_override("normal", brass(pv, 1.0))
		b.add_theme_stylebox_override("hover", brass(pv, 1.1))
		b.add_theme_stylebox_override("pressed", brass(pv, 0.92))
		for k in ["font_color", "font_hover_color", "font_pressed_color", "font_focus_color"]: b.add_theme_color_override(k, INK)
	b.add_theme_stylebox_override("focus", StyleBoxEmpty.new())
	return b


## linear-gradient(#ffd98a, #d99535) with a soft warm glow (box-shadow 0 0 24px rgba(255,180,80,0.3))
static func brass(pad: Vector4, bright := 1.0) -> StyleBoxTexture:
	var g := Gradient.new()
	g.set_color(0, Color("#ffd98a") * Color(bright, bright, bright))
	g.set_color(1, Color("#d99535") * Color(bright, bright, bright))
	var t := GradientTexture2D.new()
	t.gradient = g
	t.fill_from = Vector2(0, 0); t.fill_to = Vector2(0, 1)
	t.width = 4; t.height = 64
	var s := StyleBoxTexture.new()
	s.texture = t
	s.content_margin_left = pad.x; s.content_margin_top = pad.y; s.content_margin_right = pad.z; s.content_margin_bottom = pad.w
	return s


## A full-screen radial gradient (CSS radial-gradient(ellipse at cx cy, c0 s0, c1 s1, c2 s2), farthest-corner).
static func radial(c0: Color, s0: float, c1: Color, s1: float, c2: Color, s2: float, center := Vector2(0.5, 0.5)) -> ColorRect:
	var r := ColorRect.new()
	r.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	var m := ShaderMaterial.new()
	m.shader = _overlay_shader
	m.set_shader_parameter("c0", c0); m.set_shader_parameter("c1", c1); m.set_shader_parameter("c2", c2)
	m.set_shader_parameter("stops", Vector3(s0, s1, s2))
	m.set_shader_parameter("center", center)
	r.material = m
	return r


## Anchor a control at a fraction of the screen, growing both ways around that point horizontally (CSS left:50% +
## translateX(-50%)). y_top: offset from the top (or from the bottom when from_bottom).
static func center_x(c: Control, y: float, from_bottom := false) -> void:
	c.anchor_left = 0.5; c.anchor_right = 0.5
	c.grow_horizontal = Control.GROW_DIRECTION_BOTH
	if from_bottom:
		c.anchor_top = 1.0; c.anchor_bottom = 1.0
		c.grow_vertical = Control.GROW_DIRECTION_BEGIN
		c.offset_top = -y; c.offset_bottom = -y
	else:
		c.anchor_top = 0.0; c.anchor_bottom = 0.0
		c.offset_top = y; c.offset_bottom = y
	c.offset_left = 0; c.offset_right = 0


## break text into lines no wider than width (word wrap by hand: wrapped Labels in shrinking containers misreport height)
static func wrap(f: Font, size: int, text: String, width: float) -> String:
	var lines := PackedStringArray()
	var cur := ""
	for w in text.split(" "):
		var t := w if cur == "" else cur + " " + w
		if cur != "" and f.get_string_size(t, HORIZONTAL_ALIGNMENT_LEFT, -1, size).x > width:
			lines.append(cur); cur = w
		else: cur = t
	lines.append(cur)
	return "\n".join(lines)


static func hex(s: String) -> Color:
	return Color(s) if s.begins_with("#") else Color.WHITE
