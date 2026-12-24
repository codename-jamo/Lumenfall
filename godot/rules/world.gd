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


static func generate_night(seed: float, night_index: int, night_data: Dictionary) -> Dictionary:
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

	# ---- saveable houses: front on walkable ground, spread out, not right by the Hearth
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

	_house_spots(world)
	world.viewRng = rng   # the meshes draw the rest of this stream, after all layout draws
	return world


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
		solids.append({x0 = b.x - b.hx, x1 = b.x + b.hx, z0 = b.z - b.hz, z1 = b.z + b.hz})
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
	for arr in _solids_around(world, x, z, r):
		for s in arr:
			if x > s.x0 - r and x < s.x1 + r and z > s.z0 - r and z < s.z1 + r:
				# rounded corners
				var cx := maxf(s.x0, minf(s.x1, x))
				var cz := maxf(s.z0, minf(s.z1, z))
				if (x - cx) * (x - cx) + (z - cz) * (z - cz) < r * r:
					return false
	for o in world.obstacles:
		if (x - o.x) * (x - o.x) + (z - o.z) * (z - o.z) < (o.r + r) * (o.r + r):
			return false
	return true


## A position pushed out of buildings / water / obstacles and kept inside the district: [x, z].
static func clamp_walkable(world: Dictionary, x: float, z: float, r := 0.4, air := false) -> Array:
	for it in 3:
		var moved := false
		for arr in _solids_around(world, x, z, r):
			for s in arr:
				if x <= s.x0 - r or x >= s.x1 + r or z <= s.z0 - r or z >= s.z1 + r:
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
	var p: float = world.pitch
	var S: float = world.S
	var c := int(maxf(0, minf(world.N - 1, floor((x - S / 2.0) / p))))
	var r := int(maxf(0, minf(world.N - 1, floor((z - S / 2.0) / p))))
	return r * world.N + c
