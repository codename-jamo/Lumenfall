class_name Minimap
extends Control
## ui.js drawMap: the whole district. North-up by default (beacon side = +z at the top, x runs right to left); with
## G.ui.mapRotate the corner map turns so your facing is up and centres on you (the pause map stays north-up).
## Reclaimed streets amber, blocks teal -> amber, links (looped gold, bridges flickering amber, cut-off teal), lamps,
## the Hearth and anchored houses, stations, embers, pickups, houses found (fog of war), the beacon, the surge, you.
## Drawn in the web canvas' 340 px space and scaled to the control's size.

const CS := 340.0
var G: Dictionary
var big := false
var _img: Image
var _tex: ImageTexture
var _world = null
var _key := ""
var _bimg: Image   # v8.15 street districts: the blocks cell by cell
var _btex: ImageTexture
var _bkey := ""


func setup(g: Dictionary, is_big: bool) -> void:
	G = g
	big = is_big
	mouse_filter = Control.MOUSE_FILTER_IGNORE
	clip_contents = true
	texture_filter = CanvasItem.TEXTURE_FILTER_LINEAR


func redraw() -> void: queue_redraw()


func _ground(W: Dictionary) -> void:
	var nav: Dictionary = W.nav
	var n: int = nav.n
	if _img == null or not is_same(_world, W) or _img.get_width() != n:
		_world = W
		_img = Image.create(n, n, false, Image.FORMAT_RGBA8)
		_tex = null
	var key := JS.str(G.chain.reclaimed)
	if _tex != null and key == _key: return
	_key = key
	var R = G.chain.reclaimedCells
	var walk: PackedByteArray = nav.walk
	var data := PackedByteArray()
	data.resize(n * n * 4)
	for j in n:
		for i in n:
			var cell := j * n + i
			var o := ((n - 1 - j) * n + (n - 1 - i)) * 4
			if walk[cell]:
				if R != null and R[cell]:
					data[o] = 150; data[o + 1] = 98; data[o + 2] = 38
				else:
					data[o] = 22; data[o + 1] = 52; data[o + 2] = 52
				data[o + 3] = 255
	_img.set_data(n, n, false, Image.FORMAT_RGBA8, data)
	if _tex == null: _tex = ImageTexture.create_from_image(_img)
	else: _tex.update(_img)


# v8.15 street districts (W.blockMap): every block cell teal -> amber by its block's reclaimed share
func _blocks(W: Dictionary, fr: Array) -> void:
	var n: int = W.nav.n
	var key := JS.str(fr.map(func(v): return roundi(float(v if v != null else 0.0) * 40)))
	if _btex != null and _bimg.get_width() == n and key == _bkey and is_same(_world, W): return
	_bkey = key
	var bm: PackedInt32Array = W.blockMap
	var data := PackedByteArray()
	data.resize(n * n * 4)
	for j in n:
		for i in n:
			var id: int = bm[j * n + i]
			if id < 0: continue
			var o := ((n - 1 - j) * n + (n - 1 - i)) * 4
			var fb := minf(1, (float(fr[id]) if id < fr.size() and fr[id] != null else 0.0) * 1.4)
			data[o] = roundi(30 + (192 - 30) * fb); data[o + 1] = roundi(64 + (127 - 64) * fb); data[o + 2] = roundi(62 + (44 - 62) * fb); data[o + 3] = 255
	if _bimg == null or _bimg.get_width() != n:
		_bimg = Image.create_from_data(n, n, false, Image.FORMAT_RGBA8, data)
		_btex = ImageTexture.create_from_image(_bimg)
	else:
		_bimg.set_data(n, n, false, Image.FORMAT_RGBA8, data)
		_btex.update(_bimg)


func _draw() -> void:
	if G.is_empty() or G.world == null or not G.world.has("nav"): return
	var W: Dictionary = G.world
	var Sc := size.x / CS
	var S := CS
	var E: float = W.E
	var k := S / E
	var P: Dictionary = G.player
	var rot: bool = not big and G.ui.get("mapRotate") == true
	var ca := 1.0; var sa := 0.0; var e := 0.0; var f := 0.0
	if rot:
		var th := -PI / 2 - atan2(cos(P.yaw), sin(P.yaw))
		ca = cos(th); sa = sin(th)
		var px: float = S - P.x * k; var py: float = S - P.z * k
		e = S / 2 - (ca * px - sa * py); f = S / 2 - (sa * px + ca * py)
	var X := func(x: float) -> float: return S - x * k
	var Y := func(z: float) -> float: return S - z * k
	var proj := func(x: float, z: float) -> Vector2:
		var bx: float = S - x * k; var by: float = S - z * k
		return Vector2(ca * bx - sa * by + e, sa * bx + ca * by + f)
	var screen_xf := Transform2D(0, Vector2.ZERO).scaled(Vector2(Sc, Sc))
	var world_xf := Transform2D(Vector2(ca, sa) * Sc, Vector2(-sa, ca) * Sc, Vector2(e, f) * Sc)
	var t: float = JS.num(G, "time")
	draw_set_transform_matrix(screen_xf)
	draw_rect(Rect2(0, 0, S, S), Color(4 / 255.0, 12 / 255.0, 14 / 255.0, 0.86))
	draw_set_transform_matrix(world_xf)
	for w in W.water:
		draw_rect(Rect2(X.call(w.x1), Y.call(w.z1), (w.x1 - w.x0) * k, (w.z1 - w.z0) * k), Color("#071a22"))
	_ground(W)
	draw_texture_rect(_tex, Rect2(0, 0, S, S), false)
	# blocks: teal -> amber by how much of the ground around them is reclaimed
	var fr: Array = JS.or_(G.chain.get("blockFrac"), [])
	if W.has("blockMap"):
		_blocks(W, fr)
		draw_texture_rect(_btex, Rect2(0, 0, S, S), false)
		for q in W.squares:
			if q.kind != "hearth" and q.kind != "beacon" and q.kind != "market": continue
			var pts := PackedVector2Array()
			for ab in [[1, 1], [1, -1], [-1, -1], [-1, 1]]:
				var x: float = q.x + q.ax * ab[0] * q.hw - q.az * ab[1] * q.hd
				var z: float = q.z + q.az * ab[0] * q.hw + q.ax * ab[1] * q.hd
				pts.append(Vector2(X.call(x), Y.call(z)))
			draw_colored_polygon(pts, Color(192 / 255.0, 127 / 255.0, 44 / 255.0, 0.55) if q.kind == "hearth" else Color(150 / 255.0, 190 / 255.0, 200 / 255.0, 0.18))
	for b in ([] if W.has("blockMap") else W.blocks):
		var fb: float = minf(1, (float(fr[int(b.id)]) if int(b.id) < fr.size() and fr[int(b.id)] != null else 0.0) * 1.4)
		var pad := 0.8 * k
		var col := Color("#c07f2c") if b.kind == "hearth" else Color8(int(round(30 + 162 * fb)), int(round(64 + 63 * fb)), int(round(62 - 18 * fb)))
		if b.kind == "plaza" or b.kind == "beacon": col.a = 0.45
		draw_rect(Rect2(X.call(b.x1) + pad, Y.call(b.z1) + pad, (b.x1 - b.x0) * k - 2 * pad, (b.z1 - b.z0) * k - 2 * pad), col)
	# links
	var lw := 1.4 if big else 1.0
	for L in G.chain.links:
		var a: Dictionary = L[0]; var bb: Dictionary = L[1]
		var p0 := Vector2(X.call(a.x), Y.call(a.z)); var p1 := Vector2(X.call(bb.x), Y.call(bb.z))
		if L[2] and not L[3]: draw_line(p0, p1, Color(1, 222 / 255.0, 140 / 255.0), 3 * lw, true)
		elif L[2]:
			var fk := 0.5 + 0.35 * sin(t * 11 + float(L[4]) * 1.7)
			draw_dashed_line(p0, p1, Color(1, 150 / 255.0, 50 / 255.0, fk), 1.2 * lw, 3.0, false, true)
		else: draw_line(p0, p1, Color(95 / 255.0, 211 / 255.0, 196 / 255.0, 0.9), 1.5 * lw, true)
	# lamps
	var dot := 2.4 if big else 1.8
	for l in W.streetLamps:
		var lit: bool = JS.truthy(l.get("lit"))
		var hot: bool = lit and l.get("flareAt") != null and t - l.flareAt >= 0 and t - l.flareAt < 0.6
		var c := Color.WHITE if hot else (Color("#b9d8e6") if JS.truthy(l.get("dimOnly")) else Color("#ffd98a") if JS.truthy(l.get("connected")) else Color("#5fd3c4")) if lit else Color(230 / 255.0, 90 / 255.0, 40 / 255.0, 0.85) if JS.truthy(l.get("ember")) else Color(1, 240 / 255.0, 200 / 255.0, 0.28)
		var ds := dot * 2.2 if hot else dot
		draw_rect(Rect2(X.call(l.x) - ds / 2, Y.call(l.z) - ds / 2, ds, ds), c)
	for l in G.lamps:
		draw_circle(Vector2(X.call(l.x), Y.call(l.z)), dot * 1.1, Color("#fff0c8") if JS.truthy(l.get("connected")) else Color("#5fd3c4"), true, -1, true)
	# surge target ring
	var mk = G.surge.marker() if G.get("surge") != null else null
	if mk != null and mk.targetAlive and mk.targetKind != "hearth":
		var pulse := 0.5 + 0.5 * sin(t * (9 if mk.warn else 5))
		var al := 0.6 + 0.4 * pulse if mk.warn else 0.4
		draw_arc(Vector2(X.call(mk.tx), Y.call(mk.tz)), (7 if big else 5) + 4 * pulse, 0, TAU, 32, Color(95 / 255.0, 240 / 255.0, 225 / 255.0, al), 3.0 if big else 2.2, true)
	# roots: the Hearth and anchored houses
	var H: Dictionary = W.hearth
	var hp := Vector2(X.call(H.x), Y.call(H.z))
	draw_circle(hp, 6 if big else 4.5, Color("#ffe6a6"), true, -1, true)
	draw_arc(hp, 6 if big else 4.5, 0, TAU, 24, Color("#7a3d0c"), 1.5, true)
	for h in W.houses:
		if not JS.truthy(h.get("anchor")) or h.state != "saved": continue
		var r := (9.0 if big else 7.0) + sin(t * 3 + float(h.id))
		var c := Vector2(X.call(h.x), Y.call(h.z))
		draw_circle(c, r, Color(1, 190 / 255.0, 90 / 255.0, 0.35), true, -1, true)
		draw_arc(c, r, 0, TAU, 32, Color("#ffcf7a"), 1.5, true)
	# the surge wedge + its line to the target
	if mk != null:
		var pulse := 0.5 + 0.5 * sin(t * 8)
		draw_dashed_line(Vector2(X.call(mk.x), Y.call(mk.z)), Vector2(X.call(mk.tx), Y.call(mk.tz)), Color(95 / 255.0, 211 / 255.0, 196 / 255.0, 0.5 + 0.5 * pulse), 3.0 if big else 2.0, 4.0, false, true)
		draw_circle(Vector2(X.call(mk.x), Y.call(mk.z)), (10 if big else 7) * (1 + 0.3 * pulse), Color(95 / 255.0, 211 / 255.0, 196 / 255.0, 0.35 + 0.4 * pulse), true, -1, true)
	# ---- screen space from here (upright glyphs)
	draw_set_transform_matrix(screen_xf)
	for st in Stations.station_list(G):
		var sp: Vector2 = proj.call(st.x, st.z)
		var ff := clampf(st.res / st.cap, 0, 1)
		var rr := (8.0 if big else 6.0) + (2.0 if st.kind == "hearth" else 0.0)
		var w := 3.0 if big else 2.2
		draw_arc(sp, rr, 0, TAU, 32, Color(20 / 255.0, 12 / 255.0, 4 / 255.0, 0.85), w, true)
		var dry: bool = st.res < GameData.DATA.stations.minToUse
		draw_arc(sp, rr, -PI / 2, -PI / 2 + TAU * (1.0 if dry else ff), 32, Color(95 / 255.0, 211 / 255.0, 196 / 255.0, 0.9) if dry else Color("#ffb347"), w, true)
	for em in JS.or_(G.get("barEmbers"), []): draw_circle(proj.call(em.x, em.z), 3.0 if big else 2.2, Color("#ffb35c"), true, -1, true)
	for fl in JS.or_(G.get("flares"), []): draw_circle(proj.call(fl.x, fl.z), 5.0 if big else 4.0, Color("#fff0b0"), true, -1, true)
	var sm = G.get("snuffMarks")
	if sm is Dictionary:
		for id in sm.keys():
			var m: Dictionary = sm[id]
			if t - m.t > 0.6: continue
			var sp: Vector2 = proj.call(m.x, m.z)
			var bl := 0.5 + 0.5 * sin(t * 10)
			draw_circle(sp, (16.0 if big else 18.0) + 4 * bl, Color(1, 60 / 255.0, 40 / 255.0, 0.18 + 0.2 * bl), true, -1, true)
			draw_arc(sp, (11.0 if big else 12.0) + 3 * bl, 0, TAU, 32, Color(1, 70 / 255.0, 50 / 255.0, 0.6 + 0.4 * bl), 3.5 if big else 4.5, true)
			draw_circle(sp, 3.5 if big else 4.5, Color(1, 90 / 255.0, 60 / 255.0), true, -1, true)
	var he := Cards.tlv(G, "hunters_eye")
	if he:
		for en in G.enemies:
			if JS.truthy(en.get("dead")) or not (en.type == "snuffer" or (he >= 2 and (en.get("state") == "watch" or en.get("state") == "scatter"))): continue
			var sp: Vector2 = proj.call(en.x, en.z)
			var r := 5.0 if big else 4.0
			draw_colored_polygon(PackedVector2Array([sp + Vector2(0, -r), sp + Vector2(r, 0), sp + Vector2(0, r), sp + Vector2(-r, 0)]), Color("#7fffe0") if en.type == "snuffer" else Color(127 / 255.0, 1, 224 / 255.0, 0.6))
	for tr in JS.or_(G.get("traps"), []):
		var sp: Vector2 = proj.call(tr.x, tr.z)
		var r := 3.5 if big else 2.8
		draw_rect(Rect2(sp.x - r, sp.y - r, r * 2, r * 2), Color("#d9603b") if JS.truthy(tr.get("power")) else Color("#777777"))
	for dc in JS.or_(G.get("decoys"), []):
		var sp: Vector2 = proj.call(dc.x, dc.z)
		draw_arc(sp, 7.0 if big else 5.5, 0, TAU, 24, Color("#d9603b"), 2.5 if big else 2.0, true)
		draw_circle(sp, 2.5 if big else 2.0, Color("#ffd2a0"), true, -1, true)
	var font: Font = UiStyle.SERIF
	var lm := Cards.tlv(G, "linesman")
	if lm:
		var life: float = GameData.DATA.chain.gutterTime + JS.num(G.stats0, "gutterExtra")
		var fsz := 12 if big else 10
		for l in W.streetLamps + G.lamps:
			if not JS.truthy(l.get("lit")) or not JS.same(l.get("connected"), false): continue
			var left := maxi(0, int(ceil(life - JS.num(l, "gutterT"))))
			var sp: Vector2 = proj.call(l.x, l.z) + Vector2(0, -(12 if big else 10))
			draw_circle(sp, 9.0 if big else 7.5, Color(10 / 255.0, 8 / 255.0, 4 / 255.0, 0.8), true, -1, true)
			_glyph(UiStyle.SERIF_B, str(left), sp, fsz, Color("#ff7050") if left <= 5 else Color("#ffcf7a"))
	for p in JS.or_(G.get("pickups"), []):
		var sp: Vector2 = proj.call(p.x, p.z)
		draw_circle(sp, 6.0 if big else 5.0, Color("#2a1a08"), true, -1, true)
		draw_line(sp + Vector2(-3, 0), sp + Vector2(3, 0), Color("#ffe6a6"), 2)
		draw_line(sp + Vector2(0, -3), sp + Vector2(0, 3), Color("#ffe6a6"), 2)
	# houses (fog of war: only ones someone has found)
	var fs := 15 if big else 12
	for h in W.houses:
		if not JS.truthy(h.get("seen")) and h.state != "saved": continue
		var c := (Color("#fff6dc") if JS.truthy(h.get("anchor")) else Color("#ffcf7a")) if h.state == "saved" else Color("#4f8f86") if h.state == "lost" else Color("#fff0c8")
		_glyph(font, "\u25C6" if h.state == "saved" else "\u2715" if h.state == "lost" else "\u25C7", proj.call(h.x, h.z), fs, c)
	# beacon (clamped to the edge when the turning map leaves it off-screen)
	var B: Dictionary = W.beacon
	var bp: Vector2 = proj.call(B.x, B.z)
	var off := false
	if rot:
		var d := bp - Vector2(S / 2, S / 2)
		var lim := S / 2 - 12
		var mxd := maxf(absf(d.x), absf(d.y))
		if mxd > lim:
			bp = Vector2(S / 2, S / 2) + d * lim / mxd; off = true
	_glyph(font, "\u2737", bp, 26 if big else 16 if off else 20, Color("#fff0c8") if JS.truthy(B.get("lit")) else Color("#ffcf7a") if JS.truthy(B.get("connected")) else Color("#e6a64a"))
	if not JS.truthy(B.get("lit")) and sin(t * 4) > 0:
		draw_arc(bp, 15.0 if big else 8.0 if off else 11.0, 0, TAU, 32, Color(1, 207 / 255.0, 122 / 255.0, 0.6), 1.0, true)
	if rot:
		var nd := Vector2(-sa, -ca)
		var lim2 := S / 2 - 9
		var mxn := maxf(absf(nd.x), absf(nd.y))
		if mxn == 0: mxn = 1
		_glyph(UiStyle.SERIF_B, "N", Vector2(S / 2, S / 2) + nd * lim2 / mxn, 14 if big else 12, Color("#ffcf7a"))
	# co-op teammates: an arrow in their colour with an oil ring (red when low); guttering = a pulsing teal ring with
	# their seconds left (ui.js)
	if G.players.size() > 1:
		for O in G.players:
			if O == P or O.get("state") == "out": continue
			var op: Vector2 = proj.call(O.x, O.z)
			if O.get("state") == "down":
				var pu := 0.5 + 0.5 * sin(t * 6)
				draw_arc(op, (9.0 if big else 7.0) + 3 * pu, 0, TAU, 24, Color(95 / 255.0, 240 / 255.0, 225 / 255.0, 0.5 + 0.5 * pu), 2.5, true)
				_glyph(UiStyle.SERIF_B, str(ceili(JS.num(O, "downT"))), op, 13 if big else 11, Color("#bff8f0"))
				continue
			var oc := Color(str(JS.or_(O.get("color"), "#7ad8ff")))
			var ofx := -sin(O.yaw); var ofz := -cos(O.yaw)
			var osz := 8.0 if big else 6.0
			var oax := ca * -ofx - sa * -ofz; var oay := sa * -ofx + ca * -ofz
			var otri := PackedVector2Array([op + Vector2(oax * osz, oay * osz),
				op + Vector2(-oax * osz * 0.6 - oay * osz * 0.55, -oay * osz * 0.6 + oax * osz * 0.55),
				op + Vector2(-oax * osz * 0.6 + oay * osz * 0.55, -oay * osz * 0.6 - oax * osz * 0.55)])
			var oo := otri.duplicate(); oo.append(otri[0])
			draw_polyline(oo, Color("#06100f"), 2.0, true)
			draw_colored_polygon(otri, oc)
			var st: Dictionary = JS.or_(O.get("stats0"), G.stats0)
			var of := clampf(JS.num(O, "oil") / float(st.maxOil), 0, 1)
			draw_arc(op, osz + 3, 0, TAU, 24, Color(0, 0, 0, 0.6), 2.0, true)
			if of > 0: draw_arc(op, osz + 3, -PI / 2, -PI / 2 + TAU * of, 24, Color("#ff6a3a") if JS.num(O, "oil") < float(GameData.DATA.player.lowOil) else oc, 2.0, true)
	# you
	var fx := -sin(P.yaw); var fz := -cos(P.yaw)
	var sz := 9.0 if big else 7.0
	var pp: Vector2 = proj.call(P.x, P.z)
	var bax := -fx; var bay := -fz
	var ax := ca * bax - sa * bay; var ay := sa * bax + ca * bay
	var tri := PackedVector2Array([pp + Vector2(ax * sz, ay * sz),
		pp + Vector2(-ax * sz * 0.6 - ay * sz * 0.55, -ay * sz * 0.6 + ax * sz * 0.55),
		pp + Vector2(-ax * sz * 0.6 + ay * sz * 0.55, -ay * sz * 0.6 - ax * sz * 0.55)])
	draw_colored_polygon(tri, Color("#fff6dc"))
	var outline := tri.duplicate(); outline.append(tri[0])
	draw_polyline(outline, Color("#2a1a08"), 2.0, true)
	draw_rect(Rect2(0.5, 0.5, S - 1, S - 1), Color(1, 207 / 255.0, 122 / 255.0, 0.6), false, 1.0)


func _glyph(font: Font, s: String, at: Vector2, fs: int, c: Color) -> void:
	var sz := font.get_string_size(s, HORIZONTAL_ALIGNMENT_LEFT, -1, fs)
	draw_string(font, at + Vector2(-sz.x / 2, font.get_ascent(fs) - sz.y / 2), s, HORIZONTAL_ALIGNMENT_LEFT, -1, fs, c)
