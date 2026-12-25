class_name DistrictView
extends Node3D
## The night's district, built from the generated world (worldView.js) out of the Drowned Coast kit: every building's
## faces are rows of 3 m wall modules (doors on the households you can save, windows and timber upper floors along
## the street, plain brick behind), corner piers and base trims, slate gable roofs or coped flat roofs, chimneys;
## gaslamps along the streets, a lantern at every household door, the Hearth, the beacon, the fountain, the canal.
## All of it is batched into one MultiMesh per kit part. Window glass and lamp flames use shaders/glass.gdshader with
## a state per instance, which the rules switch through world.glass (DistrictGlass) exactly as they do on the web.
## build(W) once per night, sync_lamps() per frame (planted lamps).

const MOD_W := 3.0              # wall module width
const MOD_H := 3.2              # wall module height (a storey)
const ROOF_D := 6.4             # the slate roof module covers a building this deep
const PLINTH_MATS := ["DC_Trim_Base_Atlas", "DC_Trim_Base_Door_Atlas"]   # the kit's pale, smudged plinth bake: swapped for a scanned stone

var G: Dictionary
var world = null                 # the world dict this district was built from
var kit: Kit
var glass: DistrictGlass
var glass_mat: ShaderMaterial
var batches := {}                # "module|material" -> {mesh, mat, xf: [], col: [] or null, mm}
var mats := {}
var lamp_nodes := {}             # planted lamp -> Node3D
var stats := {instances = 0, batches = 0}
var _seed := 1


func setup(g: Dictionary) -> void:
	G = g
	kit = Kit.new()
	glass_mat = ShaderMaterial.new()
	glass_mat.shader = load("res://shaders/glass.gdshader")


func build(W) -> void:
	for c in get_children(): c.queue_free()
	lamp_nodes.clear()
	batches = {}
	stats = {instances = 0, batches = 0}
	world = W
	if W == null: return
	glass = DistrictGlass.new()
	_ground(W)
	for b in W.buildings:
		var house = null
		for h in W.houses:
			if JS.same(h.b, b) or (h.b is int and W.buildings[h.b] == b): house = h
		_building(b, house)
	for l in W.streetLamps: _street_lamp(l)
	_hearth(W.hearth)
	_beacon(W)
	if W.get("fountain") != null: _fountain(W.fountain)
	if W.has("yard"): _street_dressing(W)   # v8.15 street districts
	else:
		for w in W.water: _canal(w)
	_flush()
	glass.bind(batches)
	W.glass = glass              # the rules write to this (houses saved / lost, lamps lit / snuffed, the beacon)
	for l in W.streetLamps: glass.setAttr("aState", l.part, [_lamp_state(l)])


# ---------------------------------------------------------------- buildings
func _building(b: Dictionary, house) -> void:
	_seed = hash([b.x, b.z, b.w])
	var w: float = b.w
	var d: float = b.d
	var h: float = b.h
	var base := Transform3D(Basis(Vector3.UP, b.rot), Vector3(b.x, 0, b.z))
	var floors := maxi(1, int(round(h / MOD_H)))
	var sy := h / (floors * MOD_H)
	var back: bool = b.kind == "back"
	var timber := _rnd() < 0.45
	var glass_ids: Array = []                       # this building's window instances (the household's part)
	# faces: 0 front (+Z, the street), 1 right (+X), 2 back, 3 left
	for f in 4:
		var span := w if f % 2 == 0 else d
		var depth := d if f % 2 == 0 else w
		var cols := maxi(1, int(round(span / MOD_W)))
		var sx := span / (cols * MOD_W)
		var rot := Basis(Vector3.UP, f * PI / 2)
		var tan := rot * Vector3.RIGHT
		var nrm := rot * Vector3.BACK
		var start := nrm * (depth / 2) - tan * (span / 2)
		var door_col := cols / 2 if house != null and f == 0 else -1
		for fl in floors:
			for c in cols:
				var mod := _module_for(f, fl, c, door_col, back, timber, house != null)
				var xf := base * Transform3D(rot * Basis.from_scale(Vector3(sx, sy, 1)), start + tan * (c * MOD_W * sx) + Vector3.UP * (fl * MOD_H * sy))
				var ids := _put(mod, xf, house != null and f == 0, 0.0 if house != null else 3.0)
				if house != null and f == 0: glass_ids.append_array(ids)
			if f == 0 and not back:
				# corner piers up the street face
				for e in [0, 1]:
					var p: Vector3 = start + tan * (span * e) + Vector3.UP * (fl * MOD_H * sy)
					_put("DC_Trim_CornerPier_Ground" if fl == 0 else "DC_Trim_CornerPier", base * Transform3D(rot * Basis.from_scale(Vector3(1, sy, 1)), p))
		if f == 0 and not back:
			for c in cols:
				var trim := "DC_Trim_Base_Door" if c == door_col else "DC_Trim_Base"
				_put(trim, base * Transform3D(rot * Basis.from_scale(Vector3(sx, 1, 1)), start + tan * (c * MOD_W * sx)))
	_roof(b, base, w, d, h)
	if house != null:
		house.part = glass.add(glass_ids)
		_house_lantern(b, house)


## Which wall module goes at storey fl, column c of face f.
func _module_for(f: int, fl: int, c: int, door_col: int, back: bool, timber: bool, is_house: bool) -> String:
	var ground := fl == 0
	if f == 0 and not back:
		if c == door_col and ground: return "DC_Wall_Door_Ground"
		if ground: return "DC_Wall_Window_Ground" if is_house or _rnd() < 0.7 else "DC_Wall_Solid_Ground"
		return "DC_Wall_TimberUpper" if timber else ("DC_Wall_Window" if _rnd() < 0.85 else "DC_Wall_Solid")
	if not back and (f == 1 or f == 3) and not ground and _rnd() < 0.25:
		return "DC_Wall_Window"
	return "DC_Wall_Solid_Ground" if ground else "DC_Wall_Solid"


func _roof(b: Dictionary, base: Transform3D, w: float, d: float, h: float) -> void:
	var cols := maxi(1, int(round(w / MOD_W)))
	var sx := w / (cols * MOD_W)
	var sz := d / ROOF_D
	if b.roof == "gable":
		for c in cols:
			_put("DC_Roof_Slate", base * Transform3D(Basis.from_scale(Vector3(sx, sz, sz)), Vector3(-w / 2 + c * MOD_W * sx, h, d / 2)))
		# brick gable ends
		for e in [-1, 1]:
			var rot := Basis(Vector3.UP, -PI / 2 if e < 0 else PI / 2)
			var o := Vector3(e * w / 2, h, (d / 2) * e)
			_put("DC_Gable_Cap", base * Transform3D(rot * Basis.from_scale(Vector3(sz, sz, 1)), o))
	else:
		# flat: a tarred top and coping round the parapet
		var top := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = Vector3(w - 0.2, 0.1, d - 0.2)
		top.mesh = bm
		top.material_override = _flat("tar", Color(0.06, 0.06, 0.065), 0.9)
		top.transform = base * Transform3D(Basis(), Vector3(0, h - 0.05, 0))
		add_child(top)
		for f in 4:
			var span := w if f % 2 == 0 else d
			var depth := d if f % 2 == 0 else w
			var n := maxi(1, int(round(span / MOD_W)))
			var s := span / (n * MOD_W)
			var rot := Basis(Vector3.UP, f * PI / 2)
			var start := rot * Vector3.BACK * (depth / 2) - rot * Vector3.RIGHT * (span / 2)
			for c in n:
				_put("DC_Trim_Coping", base * Transform3D(rot * Basis.from_scale(Vector3(s, 1, 1)), start + rot * Vector3.RIGHT * (c * MOD_W * s) + Vector3.UP * h))
	# chimneys
	for i in int(JS.num(b, "chimneys")):
		var ch := MeshInstance3D.new()
		var cm := BoxMesh.new()
		cm.size = Vector3(0.7, 1.8, 0.7)
		ch.mesh = cm
		ch.material_override = kit.material("DC_Brick_OldRed")
		var lx := (-0.3 + 0.6 * i) * w * 0.5 + (_rnd() - 0.5) * 0.6
		var ry := 2.41 * sz * 0.6 if b.roof == "gable" else 0.0
		ch.transform = base * Transform3D(Basis(), Vector3(lx, h + ry + 0.6, -d * 0.1))
		add_child(ch)


## The lantern by a household's door: the rules light the house from (lanternX, lanternZ).
func _house_lantern(b: Dictionary, house: Dictionary) -> void:
	var xf := Transform3D(Basis(Vector3.UP, b.rot), Vector3(house.lanternX, 2.3, house.lanternZ))
	glass.extend(house.part, _put("DC_Lamp_Wall", xf, true, 0.0))


# ---------------------------------------------------------------- lamps, the Hearth, the beacon
func _street_lamp(l: Dictionary) -> void:
	_seed = hash([l.x, l.z])
	var root := Transform3D(Basis(Vector3.UP, _rnd() * TAU), Vector3(l.x, 0, l.z))
	_iron_post(root, 3.7)
	# the lantern hangs from a short arm: the kit's wall lantern, facing out
	var arm := MeshInstance3D.new()
	var am := BoxMesh.new()
	am.size = Vector3(0.06, 0.06, 0.55)
	arm.mesh = am
	arm.material_override = _iron()
	arm.transform = root * Transform3D(Basis(), Vector3(0, 3.65, 0.25))
	add_child(arm)
	l.part = glass.add(_put("DC_Lamp_Wall", root * Transform3D(Basis(), Vector3(0, 3.6, 0.32)), true, 4.0))


func _iron_post(root: Transform3D, height: float) -> void:
	var post := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = 0.045
	c.bottom_radius = 0.07
	c.height = height
	c.radial_segments = 10
	post.mesh = c
	post.material_override = _iron()
	post.transform = root * Transform3D(Basis(), Vector3(0, height / 2, 0))
	add_child(post)
	var foot := MeshInstance3D.new()
	var fm := CylinderMesh.new()
	fm.top_radius = 0.12
	fm.bottom_radius = 0.2
	fm.height = 0.5
	fm.radial_segments = 10
	foot.mesh = fm
	foot.material_override = _iron()
	foot.transform = root * Transform3D(Basis(), Vector3(0, 0.25, 0))
	add_child(foot)


func _lamp_state(l: Dictionary) -> float:
	if JS.truthy(l.get("lit")): return 7.0 if JS.truthy(l.get("dimOnly")) else 4.0
	return 8.0 if JS.truthy(l.get("ember")) else 5.0


func _hearth(H: Dictionary) -> void:
	var at := Vector3(H.x, 0, H.z)
	var stone := _tri("DC_Stone", 0.55)
	_cyl(at + Vector3(0, 0.25, 0), 2.0, 2.2, 0.5, stone, 40)
	_cyl(at + Vector3(0, 0.7, 0), 1.4, 1.6, 0.4, stone, 40)
	_cyl(at + Vector3(0, 1.6, 0), 0.25, 0.35, 1.4, _iron(), 10)
	_cyl(at + Vector3(0, 2.55, 0), 1.1, 0.45, 0.6, _iron(), 16)
	_cyl(at + Vector3(0, 2.95, 0), 0.8, 0.95, 0.3, _fire(), 16).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	H.part = glass.add([])


func _beacon(W: Dictionary) -> void:
	var B: Dictionary = W.beacon
	var at := Vector3(B.x, 0, B.z)
	var stone := _tri("DC_Stone", 0.55)
	if W.isHarbour:
		# the lighthouse: a tapered stone tower with the lamp room on top
		_cyl(at + Vector3(0, 7, 0), 1.6, 2.4, 14.0, stone, 20)
		_cyl(at + Vector3(0, 14.3, 0), 2.1, 2.1, 0.5, _iron(), 20)
		_cyl(at + Vector3(0, 15.4, 0), 1.2, 1.2, 1.8, _fire(), 16).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		_cyl(at + Vector3(0, 16.7, 0), 0.2, 1.5, 0.9, _iron(), 16)
	else:
		_cyl(at + Vector3(0, 0.3, 0), 1.6, 1.8, 0.6, stone, 12)
		_cyl(at + Vector3(0, 3.0, 0), 0.35, 0.5, 5.4, stone, 12)
		_cyl(at + Vector3(0, 5.95, 0), 0.9, 0.5, 0.5, _iron(), 12)
		_cyl(at + Vector3(0, 6.35, 0), 0.6, 0.7, 0.3, _fire(), 12).cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	B.part = glass.add([])


func _fountain(F: Dictionary) -> void:
	var at := Vector3(F.x, 0, F.z)
	var stone := _tri("DC_Stone", 0.55)
	_cyl(at + Vector3(0, 0.3, 0), 2.1, 2.2, 0.6, stone, 20)
	_cyl(at + Vector3(0, 0.55, 0), 1.9, 1.9, 0.05, _water(), 20)
	_cyl(at + Vector3(0, 1.4, 0), 0.3, 0.45, 2.2, stone, 10)
	_cyl(at + Vector3(0, 2.5, 0), 0.9, 0.4, 0.3, stone, 12)


func _canal(w: Dictionary) -> void:
	var water := MeshInstance3D.new()
	var q := PlaneMesh.new()
	q.size = Vector2(w.x1 - w.x0, w.z1 - w.z0)
	water.mesh = q
	water.position = Vector3((w.x0 + w.x1) / 2, -0.35, (w.z0 + w.z1) / 2)
	water.material_override = _water()
	add_child(water)
	var n := int(ceil((w.x1 - w.x0) / MOD_W))
	for zz in [w.z0, w.z1]:
		var face := Basis(Vector3.UP, 0.0 if zz == w.z1 else PI)
		for i in n:
			var x: float = w.x0 + i * MOD_W if zz == w.z1 else w.x0 + (i + 1) * MOD_W
			_put("DC_Quay_Wall", Transform3D(face, Vector3(x, 0, zz)))


# ---------------------------------------------------------------- v8.15 street districts (worldView.js, props.js)
## A box (unit cube scaled to size) turned rot_y about its centre, batched per key like the kit modules.
func _box(key: String, mat: Material, size: Vector3, pos: Vector3, rot_y := 0.0) -> void:
	if not batches.has(key): batches[key] = {mesh = BoxMesh.new(), mat = mat, xf = [], col = null}
	batches[key].xf.append(Transform3D(Basis(Vector3.UP, rot_y).scaled_local(size), pos))
	stats.instances += 1


func _mesh_batch(key: String, mesh: Mesh, mat: Material, pos: Vector3) -> void:
	if not batches.has(key): batches[key] = {mesh = mesh, mat = mat, xf = [], col = null}
	batches[key].xf.append(Transform3D(Basis(), pos))
	stats.instances += 1


static func _seg_d(x: float, z: float, br: Dictionary) -> float:
	var abx: float = br.x2 - br.x
	var abz: float = br.z2 - br.z
	var l2 := abx * abx + abz * abz
	var t := clampf(((x - br.x) * abx + (z - br.z) * abz) / l2, 0, 1) if l2 > 0 else 0.0
	return GMath.hypot(br.x + abx * t - x, br.z + abz * t - z)


## The backs of the terraces (solid yard cells) as walls, in row runs; the winding canal (water, stone kerbs along both
## banks, gaps at the bridges) with railed bridges; bollards at the corners of the open squares.
func _street_dressing(W: Dictionary) -> void:
	var n: int = W.yardN
	var Y: PackedByteArray = W.yard
	var yr := Rng.new(GMath.hash_seed(["yards", W.seed, W.nightIndex]))
	var wall := _tri("PH_StoneWall05", 0.5)
	for j in n:
		var run := -1
		for i in n + 1:
			var on := i < n and Y[j * n + i] != 0
			if on and run < 0: run = i
			if not on and run >= 0:
				var h := 3.4 + yr.next() * 0.6
				_box("yard", wall, Vector3(i - run, h, 1), Vector3((run + i) / 2.0, h / 2, j + 0.5))
				run = -1
	var C = W.get("canal")
	if C != null:
		# the water: every row run in one mesh
		var st := SurfaceTool.new()
		st.begin(Mesh.PRIMITIVE_TRIANGLES)
		st.set_normal(Vector3.UP)
		for w in W.water:
			var a := Vector3(w.x0, 0.03, w.z0)
			var b := Vector3(w.x1, 0.03, w.z0)
			var c := Vector3(w.x1, 0.03, w.z1)
			var d := Vector3(w.x0, 0.03, w.z1)
			for v in [a, c, b, a, d, c]: st.add_vertex(v)
		var water := MeshInstance3D.new()
		water.mesh = st.commit()
		water.material_override = _water()
		water.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(water)
		var kerb := _tri("DC_Stone", 0.55)
		var pts: Array = C.pts
		for i in pts.size() - 1:
			var a: Array = pts[i]
			var b: Array = pts[i + 1]
			var L := GMath.hypot(b[0] - a[0], b[1] - a[1])
			var tx: float = (b[0] - a[0]) / L
			var tz: float = (b[1] - a[1]) / L
			for sd in [1.0, -1.0]:
				var u := 0.0
				while u < L:
					var sg := minf(2, L - u)
					var mx: float = a[0] + tx * (u + sg / 2) - tz * sd * (C.w / 2.0 + 0.15)
					var mz: float = a[1] + tz * (u + sg / 2) + tx * sd * (C.w / 2.0 + 0.15)
					u += 2
					if W.bridges.any(func(br): return _seg_d(mx, mz, br) < br.w / 2.0 + 0.3): continue
					_box("kerb", kerb, Vector3(sg + 0.05, 0.45, 0.3), Vector3(mx, 0.22, mz), atan2(tx, tz) + PI / 2)
		for br in W.bridges:
			var L := GMath.hypot(br.x2 - br.x, br.z2 - br.z)
			var tx: float = (br.x2 - br.x) / L
			var tz: float = (br.z2 - br.z) / L
			for sd in [1.0, -1.0]:
				var ox: float = -tz * sd * (br.w / 2.0 - 0.15)
				var oz: float = tx * sd * (br.w / 2.0 - 0.15)
				_box("rail", _iron(), Vector3(0.15, 0.9, L), Vector3((br.x + br.x2) / 2 + ox, 0.45, (br.z + br.z2) / 2 + oz), atan2(tx, tz))
	var post := _cylm(0.13, 0.17, 0.75, 8)
	var cap := _cylm(0.16, 0.16, 0.12, 8)
	for q in W.squares:
		if q.kind == "court": continue
		for ab in [[1, 1], [1, -1], [-1, -1], [-1, 1]]:
			var lx: float = ab[0] * (q.hw - 0.5)
			var lz: float = ab[1] * (q.hd - 0.5)
			var cx: float = q.x + q.ax * lx - q.az * lz
			var cz: float = q.z + q.az * lx + q.ax * lz
			_mesh_batch("bollard", post, _iron(), Vector3(cx, 0.38, cz))
			_mesh_batch("bollardCap", cap, _iron(), Vector3(cx, 0.8, cz))


func _ground(W: Dictionary) -> void:
	var E: float = W.E
	var ground := MeshInstance3D.new()
	var pm := PlaneMesh.new()
	# on the harbour night the paving stops at the quay (z = E), where the sea begins
	var south := 60.0
	var north := 0.6 if W.isHarbour else 60.0
	pm.size = Vector2(E + 120, E + south + north)
	ground.mesh = pm
	ground.position = Vector3(E / 2, 0, (E + north - south) / 2)
	ground.material_override = _tri("PH_Cobble08", 0.5)   # Poly Haven "Cobblestone Floor 08" (CC0, 2 m tile), albedo darkened to 50% for the night streets
	add_child(ground)
	var P: Dictionary = W.plaza
	var plaza := _cyl(Vector3(P.x, 0.01, P.z), P.r, P.r, 0.02, _tri("DC_Stone_Ground", 0.3), 48)
	plaza.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	if W.isHarbour:
		var sea := MeshInstance3D.new()
		var sm := PlaneMesh.new()
		sm.size = Vector2(E + 260, 140)
		sea.mesh = sm
		sea.position = Vector3(E / 2, -0.6, E + 70.5)
		sea.material_override = _water()
		add_child(sea)
		for i in int(ceil(E / MOD_W)) + 1:
			_put("DC_Quay_Wall", Transform3D(Basis(), Vector3(i * MOD_W, 0, E + 0.6)))
		# the sea wall along the quay (worldView.js): low stone blocks with gaps
		var x := 1.3
		var stone := _tri("DC_Stone", 0.55)
		while x < E:
			var bl := MeshInstance3D.new()
			var bm := BoxMesh.new()
			bm.size = Vector3(2.6, 0.9, 0.6)
			bl.mesh = bm
			bl.material_override = stone
			bl.position = Vector3(x, 0.45, E + 0.3)
			add_child(bl)
			x += 2.8


# ---------------------------------------------------------------- batching
## Queue one kit module at xf. Its glowing parts (window glass, lantern core) use the glass shader; returns their
## instance ids, each [batch key, index]. lit_part: those parts start in `state`, else glass is boarded (3) and lantern
## cores dead (5).
func _put(module: String, xf: Transform3D, lit_part := false, state := 0.0) -> Array:
	var ids: Array = []
	for p in kit.parts(module):
		var mname: String = p[0]
		var glowing := mname == "DC_Glass" or mname == "DC_Amber_Emission"
		var key := module + "|" + mname
		if not batches.has(key):
			var mat: Material = glass_mat if glowing else kit.material(mname)
			if mname in PLINTH_MATS: mat = _tri("PH_StoneWall05", 0.5)   # Poly Haven "Stone Wall 05" (CC0, 2 m), world-mapped so it doesn't stretch
			batches[key] = {mesh = p[1], mat = mat, xf = [], col = [] if glowing else null}
		var bt: Dictionary = batches[key]
		bt.xf.append(xf)
		if glowing:
			var s := state if lit_part else (3.0 if mname == "DC_Glass" else 5.0)
			bt.col.append(Color(s / 10.0, _rnd(), 0, 1))
			ids.append([key, bt.xf.size() - 1])
		stats.instances += 1
	return ids


func _flush() -> void:
	for key in batches:
		var bt: Dictionary = batches[key]
		var mm := MultiMesh.new()
		mm.transform_format = MultiMesh.TRANSFORM_3D
		mm.use_colors = bt.col != null
		mm.mesh = bt.mesh
		mm.instance_count = bt.xf.size()
		for i in bt.xf.size():
			mm.set_instance_transform(i, bt.xf[i])
			if bt.col != null: mm.set_instance_color(i, bt.col[i])
		var mmi := MultiMeshInstance3D.new()
		mmi.name = key.replace("|", "__")
		mmi.multimesh = mm
		mmi.material_override = bt.mat
		if bt.col != null: mmi.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		add_child(mmi)
		bt.mm = mm
		stats.batches += 1


# ---------------------------------------------------------------- planted lamps (lampView.js)
const HEAD_COLORS := {hearth = Color("ffb070"), long = Color("fff0b0"), lamp = Color("ffe2a0"), arc = Color("cfefff"),
	bell = Color("ffd27a"), furnace = Color("ff9a4a"), mirror = Color("e8fbff"), spring = Color("ffa070"), tripwire = Color("ff8a5a")}

## Per frame: a post for each planted lamp (made when it appears, dropped when it goes), the grow-in, the head's gutter
## tint, the mirror pane's spin and glow.
func sync_lamps() -> void:
	var seen := {}
	for l in G.get("lamps", []):
		var id: int = l.get_instance_id() if l is Object else hash([l.get("x"), l.get("z"), l.get("type")])
		seen[id] = true
		var n: Node3D = lamp_nodes.get(id)
		if n == null:
			n = _lamp_mesh(String(l.type))
			n.position = Vector3(l.x, 0, l.z)
			add_child(n)
			lamp_nodes[id] = n
		var lt := JS.num(l, "t")
		if lt > 0:
			var s := minf(1, lt * 4)
			n.scale = Vector3.ONE * (0.2 + 0.8 * (1 - (1 - s) * (1 - s)) * (1 + 0.15 * sin(s * 9)) if s < 1 else 1.0)
		var head: MeshInstance3D = n.get_meta("head")
		var hm: StandardMaterial3D = head.material_override
		var c: Color = HEAD_COLORS.get(l.type, HEAD_COLORS.lamp)
		if l.type != "mirror":
			var g := JS.num(l, "gutter")
			if g > 0: c = Color(0.55 + 0.45 * (1 - g), 0.85, 0.8 - 0.2 * (1 - g))
		else:
			head.rotation.y = JS.num(l, "spin")
			if JS.truthy(l.get("beamLit")): c = Color(1, 0.97, 0.85)
		hm.albedo_color = c
		hm.emission = c
	for id in lamp_nodes.keys():
		if not seen.has(id):
			lamp_nodes[id].queue_free()
			lamp_nodes.erase(id)


func _lamp_mesh(type: String) -> Node3D:
	var n := Node3D.new()
	var iron := _iron()
	for p in [[0.05, 0.07, 2.2, 1.1], [0.35, 0.45, 0.15, 0.07], [0.0, 0.26, 0.26, 2.72]]:
		var mi := MeshInstance3D.new()
		var c := CylinderMesh.new()
		c.top_radius = p[0]; c.bottom_radius = p[1]; c.height = p[2]; c.radial_segments = 6; c.rings = 1
		mi.mesh = c
		mi.material_override = iron
		mi.position.y = p[3]
		n.add_child(mi)
	var head := MeshInstance3D.new()
	var hm: Mesh
	match type:
		"bell": hm = _cylm(0.12, 0.28, 0.4, 8)
		"furnace": hm = _cylm(0.32, 0.2, 0.36, 8)
		"spring": hm = _cylm(0.2, 0.2, 0.34, 8)
		"arc", "tripwire":
			var sp := SphereMesh.new()
			sp.radius = 0.24 if type == "arc" else 0.22; sp.height = sp.radius * 2; sp.radial_segments = 4; sp.rings = 2
			hm = sp
		"mirror":
			var b := BoxMesh.new()
			b.size = Vector3(0.62, 0.62, 0.05)
			hm = b
			head.rotation.z = PI / 4
		_:
			var b2 := BoxMesh.new()
			b2.size = Vector3(0.24, 0.38, 0.24)
			hm = b2
	head.mesh = hm
	var m := StandardMaterial3D.new()
	m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	m.emission_enabled = true
	m.emission_energy_multiplier = 3.0
	head.material_override = m
	head.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	head.position.y = 2.42
	n.add_child(head)
	n.set_meta("head", head)
	n.scale = Vector3.ONE * 0.01
	return n


func _cylm(top: float, bottom: float, h: float, seg: int) -> CylinderMesh:
	var c := CylinderMesh.new()
	c.top_radius = top; c.bottom_radius = bottom; c.height = h; c.radial_segments = seg; c.rings = 1
	return c


# ---------------------------------------------------------------- small helpers
func _cyl(at: Vector3, top: float, bottom: float, height: float, mat: Material, seg := 12) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	var c := CylinderMesh.new()
	c.top_radius = top
	c.bottom_radius = bottom
	c.height = height
	c.radial_segments = seg
	mi.mesh = c
	mi.material_override = mat
	mi.position = at
	add_child(mi)
	return mi


func _rnd() -> float:
	_seed = (_seed * 1103515245 + 12345) & 0x7fffffff
	return float(_seed) / 2147483648.0


func _iron() -> Material:
	return _flat("iron", Color(0.045, 0.045, 0.05), 0.45, 0.85)


func _fire() -> Material:
	if not mats.has("fire"):
		var m := StandardMaterial3D.new()
		m.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		m.albedo_color = Color(1.0, 0.55, 0.2)
		m.emission_enabled = true
		m.emission = Color(1.0, 0.55, 0.2)
		m.emission_energy_multiplier = 6.0
		mats.fire = m
	return mats.fire


func _water() -> Material:
	return _flat("water", Color(0.012, 0.03, 0.035), 0.02, 0.5)


func _flat(key: String, col: Color, rough: float, metal := 0.0) -> Material:
	if not mats.has(key):
		var m := StandardMaterial3D.new()
		m.albedo_color = col
		m.roughness = rough
		m.metallic = metal
		mats[key] = m
	return mats[key]


## A Drowned Coast PBR set mapped in world space (triplanar).
func _tri(name: String, scale: float) -> ORMMaterial3D:
	if mats.has(name): return mats[name]
	var m := ORMMaterial3D.new()
	m.albedo_texture = load(Kit.TEX_DIR + name + "_base.webp")
	m.orm_texture = load(Kit.TEX_DIR + name + "_orm.webp")
	m.normal_enabled = true
	m.normal_texture = load(Kit.TEX_DIR + name + "_normal.webp")
	m.roughness = 1.0
	m.metallic = 1.0
	m.uv1_triplanar = true
	m.uv1_world_triplanar = true
	m.uv1_scale = Vector3.ONE * scale
	m.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
	mats[name] = m
	return m
