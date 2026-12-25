class_name World
extends RefCounted
## rules/world.js: the seeded district. A grid of blocks and streets, the Hearth square at the south edge, the
## beacon square at the north, dead street lamps at crossings and halfway along streets, houses on the blocks.
## Coordinates: x east, z north, 0..world.E. Line for line with the web build: parity is checked by
## tests/test_parity.gd against traces written by tools/trace.mjs.

const FAMILIES := ["Pell", "Harrow", "Marsh", "Quill", "Thorne", "Ashby", "Vane", "Coyle", "Brindle", "Locke", "Moth",
	"Fenwick", "Grail", "Hobb", "Sallow", "Tindall", "Wren", "Bligh", "Crane", "Dunmore", "Ember", "Kettle", "Lark", "Oakes",
	"Pryce", "Rook", "Tallow", "Voss"]

# front direction -> rotation (front = (sin rot, cos rot))
const ROT := {n = 0.0, s = PI, e = PI / 2.0, w = -PI / 2.0}
const HC := 10.0


static func _make_building(rng: Rng, x: float, z: float, face: String, w: float, d: float, h: float, kind: String,
		extra := {}) -> Dictionary:
	var rot: float = ROT[face]
	var b := {x = x, z = z, rot = rot, face = face, w = w, d = d, h = h, kind = kind}
	b.roof = "gable" if rng.next() < 0.75 else "flat"
	b.overhang = rng.next() < 0.45
	b.chimneys = rng.int_(0, 2)
	b.merge(extra, true)
	var fx := GMath.js_round(sin(rot))
	var fz := GMath.js_round(cos(rot))
	b.fx = fx
	b.fz = fz
	# axis-aligned half extents
	b.hx = d / 2.0 if fx != 0 else w / 2.0
	b.hz = w / 2.0 if fx != 0 else d / 2.0
	b.doorX = x + fx * (d / 2.0)
	b.doorZ = z + fz * (d / 2.0)
	b.useX = x + fx * (d / 2.0 + 1.0)
	b.useZ = z + fz * (d / 2.0 + 1.0)
	return b


# tall back buildings closing one side of the district (same draws as ever: generate_night's order)
static func _outer_ring(world: Dictionary, rng: Rng, side: String) -> void:
	var E: float = world.E
	var spans := _tile_span(rng, -10.0, E + 10.0, 7.0, 12.0)
	for sp in spans:
		var a0: float = sp[0]
		var a1: float = sp[1]
		var w := a1 - a0
		var d := rng.range_(7, 10)
		var h := rng.range_(9, 15)
		var m := (a0 + a1) / 2.0
		if side == "s": world.buildings.append(_make_building(rng, m, -d / 2.0, "n", w, d, h, "back"))
		if side == "n": world.buildings.append(_make_building(rng, m, E + d / 2.0, "s", w, d, h, "back"))
		if side == "w": world.buildings.append(_make_building(rng, -d / 2.0, m, "e", w, d, h, "back"))
		if side == "e": world.buildings.append(_make_building(rng, E + d / 2.0, m, "w", w, d, h, "back"))


# ---------------------------------------------------------------- authored districts (v8.10 First Round tutorial)
# The same world shape generate_night returns, built from a hand-written layout instead of the seeded generator:
#   L = {name, N, special: {"c,r": "hearth" | "beacon"}, custom: {"c,r": Callable(world, rng, blk, api)}, lamps: [[x, z, kind]], seed}
# Every ordinary block is filled the generator's way from a fixed RNG; a custom block builds its own buildings
# (api.makeBuilding / fillRow / fillCol) and may mark one savable house with api.house(b, name).
static func authored_district(L: Dictionary) -> Dictionary:
	var rng := Rng.new(GMath.hash_seed([JS.or_(L.get("seed"), "authored"), "district", 0.0]))
	var D: Dictionary = GameData.DATA.district
	var N := int(L.N)
	var B: float = D.blockSize
	var S: float = D.streetWidth
	var pitch := B + S
	var E := N * pitch + S
	var world := {seed = JS.or_(L.get("seed"), 0.0), nightIndex = 0.0, isHarbour = false, N = N, B = B, S = S, pitch = pitch, E = E,
		buildings = [], houses = [], streetLamps = [], obstacles = [], water = [], blocks = [], alleys = [], bridges = [], plazaBlock = null,
		canalLine = -1.0, authored = JS.or_(L.get("name"), "authored")}
	var line_mid := func(i: float) -> float: return i * pitch + S / 2.0
	var blk0 := func(j: float) -> float: return j * pitch + S
	var blk1 := func(j: float) -> float: return (j + 1) * pitch
	world.lineMid = line_mid; world.blk0 = blk0; world.blk1 = blk1
	var houses := []
	var api := {
		makeBuilding = func(r: Rng, x, z, face, w, d, h, kind, extra := {}): return _make_building(r, x, z, face, w, d, h, kind, extra),
		fillRow = func(wo, r, x0, x1, z0, z1, face, blk): _fill_row(wo, r, x0, x1, z0, z1, face, blk),
		fillCol = func(wo, r, x0, x1, z0, z1, face, blk): _fill_col(wo, r, x0, x1, z0, z1, face, blk),
		house = func(b, name): houses.append([b, name]); return b,
	}
	var special: Dictionary = JS.or_(L.get("special"), {})
	var custom: Dictionary = JS.or_(L.get("custom"), {})
	for r in N:
		for c in N:
			var x0: float = blk0.call(c)
			var x1: float = blk1.call(c)
			var z0: float = blk0.call(r)
			var z1: float = blk1.call(r)
			var kind: String = special.get("%d,%d" % [c, r], "block")
			var blk := {c = float(c), r = float(r), x0 = x0, x1 = x1, z0 = z0, z1 = z1, kind = kind, id = float(world.blocks.size())}
			world.blocks.append(blk)
			if kind != "block": continue
			var own = custom.get("%d,%d" % [c, r])
			if own != null:
				own.call(world, rng, blk, api)
				continue
			var m := (z0 + z1) / 2.0
			_fill_row(world, rng, x0, x1, z0, m, "s", blk)
			_fill_row(world, rng, x0, x1, m, z1, "n", blk)
	for side in ["s", "w", "e", "n"]: _outer_ring(world, rng, side)
	var hb := _find_kind(world.blocks, "hearth")
	world.hearth = {x = (hb.x0 + hb.x1) / 2.0, z = (hb.z0 + hb.z1) / 2.0, r = 1.6, block = hb}
	world.obstacles.append({x = world.hearth.x, z = world.hearth.z, r = 1.7, tall = false})
	var bb := _find_kind(world.blocks, "beacon")
	var bx: float = (bb.x0 + bb.x1) / 2.0
	var bz: float = (bb.z0 + bb.z1) / 2.0
	world.plaza = {x = bx, z = bz, r = B / 2.0, tx = 0.0, tz = 1.0, block = bb}
	world.beacon = {x = bx, z = bz, r = 1.3, progress = 0.0, lit = false}
	world.beacon.useX = bx; world.beacon.useZ = bz - (world.beacon.r + 1.2)
	world.obstacles.append({x = bx, z = bz, r = world.beacon.r + 0.3, tall = false})
	for lp in L.lamps: world.streetLamps.append({x = float(lp[0]), z = float(lp[1]), lit = false, kind = lp[2] if lp.size() > 2 and lp[2] != null else "mid"})
	for i in world.streetLamps.size(): world.streetLamps[i].id = float(i)
	_build_solids(world)
	for hp in houses:
		var b: Dictionary = hp[0]
		b.savable = true
		var house := {id = float(world.houses.size()), b = b, name = hp[1], state = "dark", alley = -1.0}
		world.houses.append(house)
		b.house = house
	_house_spots(world)
	world.viewRng = rng
	return world


# tile the span [a0, a1] with widths in [lo, hi]
static func _tile_span(rng: Rng, a0: float, a1: float, lo := 5.5, hi := 9.5) -> Array:
	var L := a1 - a0
	var out: Array = []
	var s := 0.0
	while L - s > hi:
		var w := rng.range_(lo, hi)
		if L - s - w < lo:
			break
		out.append(w)
		s += w
	out.append(L - s)
	# if the last piece is too wide, split it
	var last: float = out[-1]
	if last > hi:
		out[-1] = last / 2.0
		out.append(last / 2.0)
	var res: Array = []
	var p := a0
	for w in out:
		res.append([p, p + w])
		p += w
	return res


# v8.15: districts are street networks (rules/streets.gd); --flags=-streets for the old 6x6 grid.
static func generate_night(seed: float, night_index: int, night_data: Dictionary) -> Dictionary:
	return _street_night(seed, night_index, night_data) if Flags.flag("streets") else _grid_night(seed, night_index, night_data)


static func _grid_night(seed: float, night_index: int, night_data: Dictionary) -> Dictionary:
	var rng := Rng.new(GMath.hash_seed([seed, "district", night_index]))
	var D: Dictionary = GameData.DATA.district
	var N := int(D.blocks)
	var B: float = D.blockSize
	var S: float = D.streetWidth
	var pitch := B + S
	var E := N * pitch + S
	var is_harbour := bool(night_data.get("harbour", false))
	var world := {seed = seed, nightIndex = night_index, isHarbour = is_harbour, N = N, B = B, S = S, pitch = pitch, E = E,
		buildings = [], houses = [], streetLamps = [], obstacles = [], water = [], blocks = [], alleys = [], bridges = [],
		plazaBlock = null}
	var line_lo := func(i: float) -> float: return i * pitch
	var line_hi := func(i: float) -> float: return i * pitch + S
	var line_mid := func(i: float) -> float: return i * pitch + S / 2.0
	var blk0 := func(j: float) -> float: return j * pitch + S
	var blk1 := func(j: float) -> float: return (j + 1) * pitch
	world.lineMid = line_mid
	world.blk0 = blk0
	world.blk1 = blk1

	# ---- special blocks
	var hearth_col := int(floor(N / 2.0)) - (1 if rng.next() < 0.5 else 0)
	var beacon_col := rng.int_(0, N - 1)
	var special := {}
	special["%d,0" % hearth_col] = "hearth"
	special["%d,%d" % [beacon_col, N - 1]] = "beacon"
	if night_data.get("plaza", false):
		for t in 20:
			var c := rng.int_(1, N - 2)
			var r := rng.int_(2, N - 3)
			if not special.has("%d,%d" % [c, r]):
				special["%d,%d" % [c, r]] = "plaza"
				world.plazaBlock = {c = c, r = r}
				break
	# canal: replaces one horizontal street (between rows), crossed by 2-3 bridges
	var canal_line := -1
	if night_data.get("canal", false):
		canal_line = rng.int_(2, N - 2)
		var cols: Array = []
		for i in N + 1:
			cols.append(i)
		for i in range(cols.size() - 1, 0, -1):
			var k := int(floor(rng.next() * (i + 1)))
			var tmp = cols[i]
			cols[i] = cols[k]
			cols[k] = tmp
		var nb := 2 if rng.next() < 0.5 else 3
		var br: Array = cols.slice(0, nb)
		br.sort()
		world.bridges = br
		# water rects between bridges
		var x := 0.0
		for bi in br + [N + 1]:
			var x1: float = line_lo.call(bi) if bi <= N else E
			if x1 - x > 0.1:
				world.water.append({x0 = x, x1 = x1, z0 = line_lo.call(canal_line), z1 = line_hi.call(canal_line)})
			x = line_hi.call(bi) if bi <= N else E
	world.canalLine = canal_line

	# ---- blocks: fill with buildings
	for r in N:
		for c in N:
			var x0: float = blk0.call(c)
			var x1: float = blk1.call(c)
			var z0: float = blk0.call(r)
			var z1: float = blk1.call(r)
			var kind: String = special.get("%d,%d" % [c, r], "block")
			var blk := {c = c, r = r, x0 = x0, x1 = x1, z0 = z0, z1 = z1, kind = kind, id = world.blocks.size()}
			world.blocks.append(blk)
			if kind != "block":
				continue
			var alley = null
			if rng.next() < D.alleyChance:
				alley = "x" if rng.next() < 0.5 else "z"
			var A: float = D.alleyWidth
			if alley == "x":
				var m := (z0 + z1) / 2.0
				world.alleys.append({x0 = x0, x1 = x1, z0 = m - A / 2.0, z1 = m + A / 2.0, axis = "x", block = blk.id})
				_fill_row(world, rng, x0, x1, z0, m - A / 2.0, "n", blk)
				_fill_row(world, rng, x0, x1, m + A / 2.0, z1, "s", blk)
			elif alley == "z":
				var m := (x0 + x1) / 2.0
				world.alleys.append({x0 = m - A / 2.0, x1 = m + A / 2.0, z0 = z0, z1 = z1, axis = "z", block = blk.id})
				_fill_col(world, rng, x0, m - A / 2.0, z0, z1, "e", blk)
				_fill_col(world, rng, m + A / 2.0, x1, z0, z1, "w", blk)
			else:
				var m := (z0 + z1) / 2.0
				_fill_row(world, rng, x0, x1, z0, m, "s", blk)
				_fill_row(world, rng, x0, x1, m, z1, "n", blk)

	# ---- outer ring: tall back buildings closing the district (the harbour night leaves the north side to the sea)
	var ring := func(side: String) -> void: _outer_ring(world, rng, side)
	ring.call("s")
	ring.call("w")
	ring.call("e")
	if not is_harbour:
		ring.call("n")

	# ---- Hearth, beacon, plaza
	var hb: Dictionary = _find_kind(world.blocks, "hearth")
	world.hearth = {x = (hb.x0 + hb.x1) / 2.0, z = (hb.z0 + hb.z1) / 2.0, r = 1.6, block = hb}
	world.obstacles.append({x = world.hearth.x, z = world.hearth.z, r = 1.7, tall = false})
	var bb: Dictionary = _find_kind(world.blocks, "beacon")
	var bx: float = (bb.x0 + bb.x1) / 2.0
	var bz: float = (bb.z0 + bb.z1) / 2.0
	world.plaza = {x = bx, z = bz, r = B / 2.0, tx = 0.0, tz = 1.0, block = bb}
	world.beacon = {x = bx, z = bz, r = 2.4 if is_harbour else 1.3, progress = 0.0, lit = false}
	world.beacon.useX = bx
	world.beacon.useZ = bz - (world.beacon.r + 1.2)
	world.obstacles.append({x = bx, z = bz, r = world.beacon.r + 0.3, tall = is_harbour})
	if world.plazaBlock != null:
		var pb: Dictionary = _find_kind(world.blocks, "plaza")
		world.fountain = {x = (pb.x0 + pb.x1) / 2.0, z = (pb.z0 + pb.z1) / 2.0}
		world.obstacles.append({x = world.fountain.x, z = world.fountain.z, r = 2.2, tall = false})

	# ---- street lamps: crossings (near the centre) + halfway along every street, on one side
	var posts: Array = []
	for i in N + 1:
		for j in N + 1:
			# crossing of vertical street i (x) and horizontal street j (z)
			if j == canal_line and not (i in world.bridges):
				continue
			var ox := rng.sign() * 1.2
			var oz := rng.sign() * 1.2
			posts.append({x = line_mid.call(i) + ox, z = line_mid.call(j) + oz, kind = "cross"})
	var side := S / 2.0 - 0.7
	for j in N + 1:   # horizontal streets (along x)
		for c in N:
			if j == canal_line:
				continue
			var px: float = (blk0.call(c) + blk1.call(c)) / 2.0 + rng.range_(-1, 1)
			var pz: float = line_mid.call(j) + rng.sign() * side
			posts.append({x = px, z = pz, kind = "mid", blocks = [[c, j - 1], [c, j]]})
	for i in N + 1:   # vertical streets (along z)
		for r in N:
			var px: float = line_mid.call(i) + rng.sign() * side
			var pz: float = (blk0.call(r) + blk1.call(r)) / 2.0 + rng.range_(-1, 1)
			posts.append({x = px, z = pz, kind = "mid", blocks = [[i - 1, r], [i, r]]})
	# the streets beside the Hearth and the beacon squares are never broken and stand on the square's side
	for p in posts:
		for blk in [hb, bb]:
			if not _besides(p, blk):
				continue
			p.keep = true
			var cx: float = (blk.x0 + blk.x1) / 2.0
			var cz: float = (blk.z0 + blk.z1) / 2.0
			if absf(p.z - cz) > absf(p.x - cx):
				p.z = line_mid.call(GMath.js_round((p.z - S / 2.0) / pitch)) + signf(cz - p.z) * side
			else:
				p.x = line_mid.call(GMath.js_round((p.x - S / 2.0) / pitch)) + signf(cx - p.x) * side
	for p in posts:
		if not p.get("keep", false) and rng.next() < night_data.brokenLamps:
			continue
		world.streetLamps.append({x = p.x, z = p.z, lit = false, kind = p.kind})
	# plaza lamps
	if world.has("fountain"):
		for o in [[-5.5, -5.5], [5.5, 5.5]]:
			world.streetLamps.append({x = world.fountain.x + o[0], z = world.fountain.z + o[1], lit = false, kind = "plaza"})
	# alley lamps
	for a in world.alleys:
		world.streetLamps.append({x = (a.x0 + a.x1) / 2.0, z = (a.z0 + a.z1) / 2.0, lit = false, kind = "alley"})
	for i in world.streetLamps.size():
		world.streetLamps[i].id = i

	# ---- spatial hash of solid boxes (buildings + water) for walking
	_build_solids(world)

	_choose_houses(world, rng, night_index)
	_house_spots(world)
	world.viewRng = rng   # the meshes draw the rest of this stream, after all layout draws
	return world


# ---- saveable houses: front on walkable ground, spread out, not right by the Hearth
static func _choose_houses(world: Dictionary, rng: Rng, night_index: int) -> void:
	var cands: Array = []
	for b in world.buildings:
		if b.kind == "main" and b.w >= 5.5 and walkable_at(world, b.useX, b.useZ, 0.5) \
				and GMath.hypot(b.useX - world.hearth.x, b.useZ - world.hearth.z) > 20:
			cands.append(b)
	for i in range(cands.size() - 1, 0, -1):
		var k := int(floor(rng.next() * (i + 1)))
		var tmp = cands[i]
		cands[i] = cands[k]
		cands[k] = tmp
	var counts: Array = GameData.DATA.houses.count
	var want: int = int(counts[night_index]) if night_index < counts.size() and counts[night_index] != null else 12
	var chosen: Array = []
	for min_d in [24.0, 18.0, 13.0, 9.0]:
		for b in cands:
			if chosen.size() >= want:
				break
			if _has_ref(chosen, b):
				continue
			var near := false
			for c in chosen:
				if GMath.hypot(c.useX - b.useX, c.useZ - b.useZ) < min_d:
					near = true
					break
			if near:
				continue
			chosen.append(b)
	var fam: Array = FAMILIES.duplicate()
	for b in chosen:
		b.savable = true
		var name: String = "Smith"
		var pick := int(floor(rng.next() * fam.size()))   # drawn even when the list is empty, as splice() is
		if fam.size() > 0:
			name = fam.pop_at(pick)
		var house := {id = world.houses.size(), b = b, name = name, state = "dark", alley = 1 if b.get("alley", false) else -1}
		world.houses.append(house)
		b.house = house


# ---------------------------------------------------------------- v8.15: the street-network district
# Tries seeded layouts until the walk from the Hearth to the beacon winds (at least 1.45x the straight line, no
# straight stretch over 55 m); keeps the best if none does in 12 tries. Same world shape as _grid_night, except:
# buildings stand at any angle (b.rot; solids carry their rotation), world.blocks are the terrace blocks found on the
# 1 m raster (world.blockMap: block id per cell), world.bridges are bridge objects, no grid fields (N, pitch, lineMid).
static func _street_night(seed: float, night_index: int, night_data: Dictionary) -> Dictionary:
	var D: Dictionary = GameData.DATA.district
	var E: float = D.blocks * (D.blockSize + D.streetWidth) + D.streetWidth
	var is_harbour := bool(night_data.get("harbour", false))
	var opts := {canal = bool(night_data.get("canal", false)), harbour = is_harbour, market = true, maxBridges = 3}
	var L = null
	var rng: Rng = null
	var best := -INF
	for attempt in range(12):
		var r := Rng.new(GMath.hash_seed([seed, "district", night_index, attempt]))
		var lay := Streets.street_layout(r, E, opts)
		var rt := Streets.route_of(lay)
		if not (rt.len < INF):
			continue
		var score: float = rt.len / rt.straight - (1.0 if rt.longest > 55 else 0.0)
		if score > best:
			best = score
			L = lay
			rng = r
			L.route = rt
			L.attempt = attempt
		if rt.len / rt.straight >= 1.45 and rt.longest <= 55:
			break
	var world := {seed = seed, nightIndex = night_index, isHarbour = is_harbour, E = E, S = Streets.WIDTH.street, buildings = [], houses = [],
		streetLamps = [], obstacles = [], water = [], blocks = [], alleys = [], bridges = [], plazaBlock = null, canalLine = -1.0,
		streets = L.streets, squares = L.squares, canal = L.canal, layoutTry = L.attempt,
		route = {len = L.route.len, straight = L.route.straight, turns = L.route.turns}}

	# ---- buildings from the layout (terraces), then the tall back buildings closing the district
	for lb in L.buildings:
		world.buildings.append(_rot_building(rng, lb.x, lb.z, lb.rot, lb.w, lb.d, lb.h, "main", {street = lb.street.id, alley = lb.street.kind == "lane"}))
	_outer_ring(world, rng, "s")
	_outer_ring(world, rng, "w")
	_outer_ring(world, rng, "e")
	if not is_harbour:
		_outer_ring(world, rng, "n")

	# ---- the canal: water cells (not under a bridge) merged into row runs
	var n: int = L.n
	var wet := PackedByteArray()
	if L.canal != null:
		wet.resize(n * n)
		var CP: Array = L.canal.pts
		var cw: float = L.canal.w
		for j in range(n):
			var run := -1
			for i in range(n + 1):
				var w := false
				if i < n:
					var x := i + 0.5
					var z := j + 0.5
					var dc := INF
					for k in range(CP.size() - 1):
						dc = minf(dc, _seg_dist_w(x, z, CP[k], CP[k + 1]))
					if dc < cw / 2.0:
						w = true
						for br in L.bridges:
							if br.has("x2") and _seg_dist_w(x, z, [br.x, br.z], [br.x2, br.z2]) < br.w / 2.0:
								w = false
								break
				if w:
					wet[j * n + i] = 1
				if w and run < 0:
					run = i
				if not w and run >= 0:
					world.water.append({x0 = float(run), x1 = float(i), z0 = float(j), z1 = float(j + 1)})
					run = -1
		for br in L.bridges:
			if br.has("x2"):
				world.bridges.append({x = br.x, z = br.z, x2 = br.x2, z2 = br.z2, w = br.w})
	L.wet = wet
	var is_wet := func(c: int) -> bool: return wet.size() > 0 and wet[c] != 0

	# ---- squares: the Hearth, the beacon (lighthouse on the harbour night), the market (with the fountain on plaza nights)
	var hq: Dictionary = {}
	var bq: Dictionary = {}
	var mq: Dictionary = {}
	for q in L.squares:
		if q.kind == "hearth" and hq.is_empty(): hq = q
		if q.kind == "beacon" and bq.is_empty(): bq = q
		if q.kind == "market" and mq.is_empty(): mq = q
	world.hearth = {x = hq.x, z = hq.z, r = 1.6, block = null}
	world.obstacles.append({x = hq.x, z = hq.z, r = 1.7, tall = false})
	world.plaza = {x = bq.x, z = bq.z, r = minf(bq.hw, bq.hd), tx = 0.0, tz = 1.0, block = null}
	world.beacon = {x = bq.x, z = bq.z, r = 2.4 if is_harbour else 1.3, progress = 0.0, lit = false}
	world.beacon.useX = bq.x
	world.beacon.useZ = bq.z - (world.beacon.r + 1.2)
	world.obstacles.append({x = bq.x, z = bq.z, r = world.beacon.r + 0.3, tall = is_harbour})
	if not mq.is_empty() and night_data.get("plaza", false):
		world.fountain = {x = mq.x, z = mq.z}
		world.plazaBlock = {x = mq.x, z = mq.z}
		world.obstacles.append({x = mq.x, z = mq.z, r = 2.2, tall = false})

	_build_solids(world)
	# ---- yards: ground that is neither street, square, towpath, water nor building is solid (the backs of the
	# terraces); a 1 m raster the walking checks read (world.yard)
	var open: PackedByteArray = L.open
	var yard := PackedByteArray()
	yard.resize(n * n)
	for j in range(n):
		for i in range(n):
			var c := j * n + i
			if open[c] or is_wet.call(c):
				continue
			if walkable_at(world, i + 0.5, j + 0.5, 0.05):
				yard[c] = 1
	world.yard = yard
	world.yardN = n
	# pockets: walkable ground you can't reach from the Hearth (a towpath cut off by buildings, a sliver behind a
	# corner) is sealed too, so no lamp, house or Murk spawn ends up in one (same clearance as rules/nav.gd)
	var walk := PackedByteArray()
	walk.resize(n * n)
	var seen := PackedByteArray()
	seen.resize(n * n)
	for j in range(n):
		for i in range(n):
			walk[j * n + i] = 1 if not yard[j * n + i] and walkable_at(world, i + 0.5, j + 0.5, 0.45) else 0
	var c0 := int(floor(world.hearth.z - 4)) * n + int(floor(world.hearth.x))
	var stack := PackedInt32Array([c0])
	seen[c0] = 1
	while stack.size() > 0:
		var c: int = stack[stack.size() - 1]
		stack.remove_at(stack.size() - 1)
		var i := c % n
		var j := c / n
		for k in [c - 1 if i > 0 else -1, c + 1 if i < n - 1 else -1, c - n if j > 0 else -1, c + n if j < n - 1 else -1]:
			if k >= 0 and walk[k] and not seen[k]:
				seen[k] = 1
				stack.append(k)
	for c in range(n * n):
		if walk[c] and not seen[c] and not is_wet.call(c):
			yard[c] = 1
	world.yard = yard

	# ---- street lamps: along every street every lampSpacing, alternating sides; the first on a side street is a
	# heavy crossing post; one at each lane's middle; never broken near the Hearth or the beacon
	var posts: Array = []
	for s in L.streets:
		if s.kind == "lane":
			var sp := _street_point(s.pts, s.len / 2.0)
			posts.append({x = sp[0] - sp[3] * (s.w / 2.0 - 0.5), z = sp[1] + sp[2] * (s.w / 2.0 - 0.5), kind = "alley"})
			continue
		var side := rng.sign()
		var first := true
		var d := rng.range_(3, 8)
		while d < s.len - 2:
			var sp := _street_point(s.pts, d)
			var o: float = s.w / 2.0 - 0.7
			var px: float = sp[0] - sp[3] * side * o
			var pz: float = sp[1] + sp[2] * side * o
			side = -side
			var close := false
			for p in posts:
				if (p.x - px) * (p.x - px) + (p.z - pz) * (p.z - pz) < 36.0:
					close = true
					break
			if not close and walkable_at(world, px, pz, 0.5):
				posts.append({x = px, z = pz, kind = "cross" if first and s.kind != "high" else "mid"})
				first = false
			d += D.lampSpacing
	if world.has("fountain"):
		var cc: float = mq.ax
		var sn: float = mq.az
		for o in [[-5.5, -5.5], [5.5, 5.5]]:
			posts.append({x = mq.x + o[0] * cc - o[1] * sn, z = mq.z + o[0] * sn + o[1] * cc, kind = "plaza", keep = true})
	for p in posts:
		var keep: bool = p.get("keep", false) or GMath.hypot(p.x - hq.x, p.z - hq.z) < 22 or GMath.hypot(p.x - bq.x, p.z - bq.z) < 24
		if not keep and p.kind != "plaza" and rng.next() < night_data.brokenLamps:
			continue
		if not walkable_at(world, p.x, p.z, 0.5):
			continue
		world.streetLamps.append({x = p.x, z = p.z, lit = false, kind = p.kind})
	for i in world.streetLamps.size():
		world.streetLamps[i].id = i

	# ---- blocks: 4-connected runs of solid ground (terraces + yards) on the raster, for the map and reclaim shares
	_find_blocks(world, L)

	_choose_houses(world, rng, night_index)
	_house_spots(world)
	world.viewRng = rng   # the meshes draw the rest of this stream, after all layout draws
	return world


static func _seg_dist_w(x: float, z: float, a: Array, b: Array) -> float:
	var abx: float = b[0] - a[0]
	var abz: float = b[1] - a[1]
	var l2 := abx * abx + abz * abz
	var t: float = ((x - a[0]) * abx + (z - a[1]) * abz) / l2 if l2 > 0 else 0.0
	t = 0.0 if t < 0 else (1.0 if t > 1 else t)
	return GMath.hypot(a[0] + abx * t - x, a[1] + abz * t - z)


static func _street_point(pts: Array, d: float) -> Array:
	return Streets.point_at(pts, d)


# a building at any angle: front = (sin rot, cos rot); hx / hz are its axis-aligned half extents (for the hash)
static func _rot_building(rng: Rng, x: float, z: float, rot: float, w: float, d: float, h: float, kind: String, extra: Dictionary) -> Dictionary:
	var b := {x = x, z = z, rot = rot, face = null, w = w, d = d, h = h, kind = kind}
	b.roof = "gable" if rng.next() < 0.75 else "flat"
	b.overhang = rng.next() < 0.45
	b.chimneys = rng.int_(0, 2)
	b.merge(extra, true)
	var fx := sin(rot)
	var fz := cos(rot)
	b.fx = fx
	b.fz = fz
	b.hx = absf(fx) * d / 2.0 + absf(fz) * w / 2.0
	b.hz = absf(fz) * d / 2.0 + absf(fx) * w / 2.0
	b.doorX = x + fx * (d / 2.0)
	b.doorZ = z + fz * (d / 2.0)
	b.useX = x + fx * (d / 2.0 + 1.0)
	b.useZ = z + fz * (d / 2.0 + 1.0)
	b.angled = true
	return b


static func _find_blocks(world: Dictionary, L: Dictionary) -> void:
	var n: int = L.n
	var open: PackedByteArray = L.open
	var wet: PackedByteArray = L.wet
	var has_wet := wet.size() > 0
	var map := PackedInt32Array()
	map.resize(n * n)
	map.fill(-1)
	var solid := PackedByteArray()
	solid.resize(n * n)
	for c in range(n * n):
		solid[c] = 1 if not open[c] and not (has_wet and wet[c]) else 0
	var stack := PackedInt32Array()
	for c0 in range(n * n):
		if not solid[c0] or map[c0] >= 0:
			continue
		if has_wet and wet[c0]:
			continue
		var id: int = world.blocks.size()
		var blk := {id = id, kind = "block", x0 = INF, x1 = -INF, z0 = INF, z1 = -INF, cells = 0}
		stack.append(c0)
		map[c0] = id
		while stack.size() > 0:
			var c: int = stack[stack.size() - 1]
			stack.remove_at(stack.size() - 1)
			var i := c % n
			var j := c / n
			blk.cells += 1
			blk.x0 = minf(blk.x0, i)
			blk.x1 = maxf(blk.x1, i + 1)
			blk.z0 = minf(blk.z0, j)
			blk.z1 = maxf(blk.z1, j + 1)
			for k in [c - 1 if i > 0 else -1, c + 1 if i < n - 1 else -1, c - n if j > 0 else -1, c + n if j < n - 1 else -1]:
				if k >= 0 and solid[k] and map[k] < 0 and not (has_wet and wet[k]):
					map[k] = id
					stack.append(k)
		world.blocks.append(blk)
	world.blockMap = map


static func _find_kind(blocks: Array, kind: String) -> Dictionary:
	for b in blocks:
		if b.kind == kind:
			return b
	return {}


static func _besides(p: Dictionary, blk: Dictionary) -> bool:
	if p.kind != "mid":
		return false
	for cr in p.blocks:
		if cr[0] == blk.c and cr[1] == blk.r:
			return true
	return false


static func _has_ref(arr: Array, x: Variant) -> bool:
	for e in arr:
		if is_same(e, x):
			return true
	return false


# a row of buildings along x in [x0,x1] x [z0,z1], all facing `face` ('n' or 's')
static func _fill_row(world: Dictionary, rng: Rng, x0: float, x1: float, z0: float, z1: float, face: String, blk: Dictionary) -> void:
	var d := z1 - z0
	var cz := (z0 + z1) / 2.0
	for ab in _tile_span(rng, x0, x1):
		var a: float = ab[0]
		var b: float = ab[1]
		var has_alley := false
		if d < 9:
			for al in world.alleys:
				if al.block == blk.id:
					has_alley = true
					break
		var bl := _make_building(rng, (a + b) / 2.0, cz, face, b - a, d, rng.range_(6, 10.5), "main", {block = blk.id, alley = has_alley})
		world.buildings.append(bl)


static func _fill_col(world: Dictionary, rng: Rng, x0: float, x1: float, z0: float, z1: float, face: String, blk: Dictionary) -> void:
	var d := x1 - x0
	var cx := (x0 + x1) / 2.0
	for ab in _tile_span(rng, z0, z1):
		var a: float = ab[0]
		var b: float = ab[1]
		var bl := _make_building(rng, cx, (a + b) / 2.0, face, b - a, d, rng.range_(6, 10.5), "main", {block = blk.id, alley = true})
		world.buildings.append(bl)


# ---------------------------------------------------------------- solids + walking

static func _build_solids(world: Dictionary) -> void:
	var solids: Array = []
	for b in world.buildings:
		var sd := {x0 = b.x - b.hx, x1 = b.x + b.hx, z0 = b.z - b.hz, z1 = b.z + b.hz}
		# v8.15: an angled building is an oriented box: local u along its frontage (fz, -fx), v towards its front (fx, fz)
		if b.get("angled", false):
			sd.rot = true; sd.cx = b.x; sd.cz = b.z; sd.fx = b.fx; sd.fz = b.fz; sd.hw = b.w / 2.0; sd.hd = b.d / 2.0
		solids.append(sd)
	for w in world.water:
		var s: Dictionary = w.duplicate()
		s.water = true
		solids.append(s)
	var hash := {}
	for s in solids:
		for cx in range(int(floor(s.x0 / HC)), int(floor(s.x1 / HC)) + 1):
			for cz in range(int(floor(s.z0 / HC)), int(floor(s.z1 / HC)) + 1):
				var k := cx * 4096 + cz
				if not hash.has(k):
					hash[k] = []
				hash[k].append(s)
	world.solids = solids
	world.solidHash = hash


# the hash cells a circle at (x, z) of radius r can touch (1, 2 or 4 lists; duplicates only cost a re-check)
static func _solids_around(world: Dictionary, x: float, z: float, r: float) -> Array:
	var out: Array = []
	var seen := {}
	for ox in [-r, r]:
		for oz in [-r, r]:
			var k := int(floor((x + ox) / HC)) * 4096 + int(floor((z + oz) / HC))
			if seen.has(k):
				continue
			seen[k] = true
			var l = world.solidHash.get(k)
			if l != null:
				out.append(l)
	return out


## Is (x, z) free for a circle of radius r (inside the district, not in a building, the water or an obstacle)?
static func walkable_at(world: Dictionary, x: float, z: float, r := 0.4) -> bool:
	if x < r or z < r or x > world.E - r or z > world.E - r:
		return false
	if world.has("yard") and _yard_hit(world, x, z, r):
		return false
	for arr in _solids_around(world, x, z, r):
		for s in arr:
			if x > s.x0 - r and x < s.x1 + r and z > s.z0 - r and z < s.z1 + r:
				if s.has("rot"):
					var dx: float = x - s.cx
					var dz: float = z - s.cz
					var u: float = dx * s.fz - dz * s.fx
					var v: float = dx * s.fx + dz * s.fz
					var cu: float = maxf(-s.hw, minf(s.hw, u))
					var cv: float = maxf(-s.hd, minf(s.hd, v))
					if (u - cu) * (u - cu) + (v - cv) * (v - cv) < r * r:
						return false
					continue
				# rounded corners
				var cx := maxf(s.x0, minf(s.x1, x))
				var cz := maxf(s.z0, minf(s.z1, z))
				if (x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r:
					return false
	for o in world.obstacles:
		if (x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) < (o.r + r) * (o.r + r):
			return false
	return true


# v8.15: does a circle touch a solid yard cell (1 m boxes)?
static func _yard_hit(world: Dictionary, x: float, z: float, r: float) -> bool:
	var n: int = world.yardN
	var Y: PackedByteArray = world.yard
	for j in range(maxi(0, int(floor(z - r))), mini(n - 1, int(floor(z + r))) + 1):
		for i in range(maxi(0, int(floor(x - r))), mini(n - 1, int(floor(x + r))) + 1):
			if not Y[j * n + i]:
				continue
			var cx := maxf(i, minf(i + 1, x))
			var cz := maxf(j, minf(j + 1, z))
			if (x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r:
				return true
	return false


## A position pushed out of buildings / water / obstacles and kept inside the district: [x, z].
static func clamp_walkable(world: Dictionary, x: float, z: float, r := 0.4, air := false) -> Array:
	for it in 3:
		var moved := false
		for arr in _solids_around(world, x, z, r):
			for s in arr:
				if x <= s.x0 - r or x >= s.x1 + r or z <= s.z0 - r or z >= s.z1 + r:
					continue
				if s.has("rot"):
					var ox: float = x - s.cx
					var oz: float = z - s.cz
					var u: float = ox * s.fz - oz * s.fx
					var v: float = ox * s.fx + oz * s.fz
					var cu: float = maxf(-s.hw, minf(s.hw, u))
					var cv: float = maxf(-s.hd, minf(s.hd, v))
					var du := u - cu
					var dv := v - cv
					var nu := u
					var nv := v
					var d2r := du * du + dv * dv
					if d2r > 1e-8:
						if d2r >= r * r:
							continue
						var dd := sqrt(d2r)
						nu = cu + du / dd * r
						nv = cv + dv / dd * r
					else:
						var pl2: float = u + s.hw
						var pr2: float = s.hw - u
						var pd2: float = v + s.hd
						var pu2: float = s.hd - v
						var m2 := minf(minf(pl2, pr2), minf(pd2, pu2))
						if m2 == pl2: nu = -s.hw - r
						elif m2 == pr2: nu = s.hw + r
						elif m2 == pd2: nv = -s.hd - r
						else: nv = s.hd + r
					x = s.cx + nu * s.fz + nv * s.fx
					z = s.cz - nu * s.fx + nv * s.fz
					moved = true
					continue
				var cx := maxf(s.x0, minf(s.x1, x))
				var cz := maxf(s.z0, minf(s.z1, z))
				var dx := x - cx
				var dz := z - cz
				var d2 := dx * dx + dz * dz
				if d2 > 1e-8:
					if d2 >= r * r:
						continue
					var d := sqrt(d2)
					x = cx + dx / d * r
					z = cz + dz / d * r
					moved = true
				else:
					# centre inside the box: out along the shallowest side
					var pl: float = x - s.x0
					var pr: float = s.x1 - x
					var pd: float = z - s.z0
					var pu: float = s.z1 - z
					var m := minf(minf(pl, pr), minf(pd, pu))
					if m == pl: x = s.x0 - r
					elif m == pr: x = s.x1 + r
					elif m == pd: z = s.z0 - r
					else: z = s.z1 + r
					moved = true
		if world.has("yard"):
			var n: int = world.yardN
			var Y: PackedByteArray = world.yard
			for j in range(maxi(0, int(floor(z - r))), mini(n - 1, int(floor(z + r))) + 1):
				for i in range(maxi(0, int(floor(x - r))), mini(n - 1, int(floor(x + r))) + 1):
					if not Y[j * n + i]:
						continue
					var cx := maxf(i, minf(i + 1, x))
					var cz := maxf(j, minf(j + 1, z))
					var dx := x - cx
					var dz := z - cz
					var d2 := dx * dx + dz * dz
					if d2 >= r * r:
						continue
					if d2 > 1e-8:
						var d := sqrt(d2)
						x = cx + dx / d * r
						z = cz + dz / d * r
					else:
						var pl := x - i
						var pr := i + 1 - x
						var pd := z - j
						var pu := j + 1 - z
						var m := minf(minf(pl, pr), minf(pd, pu))
						if m == pl: x = i - r
						elif m == pr: x = i + 1 + r
						elif m == pd: z = j - r
						else: z = j + 1 + r
					moved = true
		for o in world.obstacles:
			if air and not o.tall:
				continue   # mid-jump: low obstacles pass under
			var dx: float = x - o.x
			var dz: float = z - o.z
			var d := GMath.hypot(dx, dz)
			var m: float = o.r + r
			if d < m and d > 1e-4:
				x = o.x + dx / d * m
				z = o.z + dz / d * m
				moved = true
		x = maxf(r, minf(world.E - r, x))
		z = maxf(r, minf(world.E - r, z))
		if not moved:
			break
	# v8.15 street districts: pushed deep into the terraces (a shove into a wall, a spawn on a seam), push-out can
	# bounce between solid cells; then step to the nearest walkable cell centre (rings out to 20 m)
	if world.has("yard") and not walkable_at(world, x, z, r * 0.5):
		var i0 := int(floor(x))
		var j0 := int(floor(z))
		for R in range(1, 21):
			var bx := 0.0
			var bz := 0.0
			var bd := INF
			for dj in range(-R, R + 1):
				for di in range(-R, R + 1):
					if maxi(absi(di), absi(dj)) != R:
						continue
					var cx := i0 + di + 0.5
					var cz := j0 + dj + 0.5
					if not walkable_at(world, cx, cz, r):
						continue
					var d := (cx - x) * (cx - x) + (cz - z) * (cz - z)
					if d < bd:
						bd = d
						bx = cx
						bz = cz
			if bd < INF:
				x = bx
				z = bz
				break
	return [x, z]


# where a saved house's lights and glints sit (the house light, the door lantern, the window glint)
static func _house_spots(world: Dictionary) -> void:
	for house in world.houses:
		var b: Dictionary = house.b
		var x: float = b.x
		var z: float = b.z
		var rot: float = b.rot
		var w: float = b.w
		var d: float = b.d
		var h: float = b.h
		var cs := cos(rot)
		var sn := sin(rot)
		var front := d / 2.0 + (0.33 if b.overhang else 0.0) + 0.03
		var front_ground := d / 2.0 + 0.03
		var cols := maxf(2.0, floor(w / 2.1))
		var lx := 1.0
		var lz := front_ground + 0.25
		house.lanternX = x + lx * cs + lz * sn
		house.lanternZ = z - lx * sn + lz * cs
		house.x = b.useX
		house.z = b.useZ
		# the house's light sits a little out in the street, in front of the door
		house.lightX = x + (d / 2.0 + 1.6) * sn
		house.lightZ = z + (d / 2.0 + 1.6) * cs
		var up := h > 5.6
		var gl := -w / 2.0 + (0.5 if up else cols - 0.5) * (w / cols)
		var gz := (front if up else front_ground) + 0.12
		house.glintX = x + gl * cs + gz * sn
		house.glintZ = z - gl * sn + gz * cs
		house.glintY = 4.45 if up else 1.55


## which block (index) a point belongs to for the map
static func block_at(world: Dictionary, x: float, z: float) -> int:
	if world.has("blockMap"):
		var n: int = world.yardN
		var i := clampi(int(floor(x)), 0, n - 1)
		var j := clampi(int(floor(z)), 0, n - 1)
		return world.blockMap[j * n + i]
	var p: float = world.pitch
	var S: float = world.S
	var c := int(maxf(0, minf(world.N - 1, floor((x - S / 2.0) / p))))
	var r := int(maxf(0, minf(world.N - 1, floor((z - S / 2.0) / p))))
	return r * world.N + c
