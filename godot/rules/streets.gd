class_name Streets
extends RefCounted
## rules/streets.js (v8.15): the district's street network. A winding high street north from the Hearth square that
## leaves the district on the far side from the beacon, side streets, back streets linking them into blocks, lanes and
## courts, a market square, an optional canal with a few bridges. The beacon hides in a north corner behind one or two
## crooked back streets. Buildings stand in terraces along every frontage; what is left behind them is yard (solid).
## Line for line with the web build (parity: tests/test_parity.gd, suite "streets"). Coordinates: x east, z north,
## 0..E; directions are unit vectors [x, z]; a building's front is (sin rot, cos rot).
## Differences in form only: the spatial hashes are Dictionaries of int keys; a segment / building carries an int
## id where the web build keys a Set by object; raster arrays are Packed arrays of the web's typed-array widths.

const WIDTH := {high = 9.0, street = 6.5, back = 5.5, lane = 3.2}
const HC := 10.0   # spatial hash cell (m)
const KIND_ORDER := {high = 0, street = 1, back = 2, lane = 3}


# ---------------------------------------------------------------- small vector helpers
static func seg_dist(px: float, pz: float, ax: float, az: float, bx: float, bz: float) -> float:
	var abx := bx - ax
	var abz := bz - az
	var l2 := abx * abx + abz * abz
	var t := ((px - ax) * abx + (pz - az) * abz) / l2 if l2 > 0 else 0.0
	t = 0.0 if t < 0 else (1.0 if t > 1 else t)
	var qx := ax + abx * t - px
	var qz := az + abz * t - pz
	return sqrt(qx * qx + qz * qz)


# segment a->b against c->d: the fraction along a->b where they cross, or -1
static func seg_hit(ax: float, az: float, bx: float, bz: float, cx: float, cz: float, dx: float, dz: float) -> float:
	var rx := bx - ax
	var rz := bz - az
	var sx := dx - cx
	var sz := dz - cz
	var den := rx * sz - rz * sx
	if absf(den) < 1e-9:
		return -1.0
	var t := ((cx - ax) * sz - (cz - az) * sx) / den
	var u := ((cx - ax) * rz - (cz - az) * rx) / den
	return t if t >= 0 and t <= 1 and u >= 0 and u <= 1 else -1.0


static func poly_length(pts: Array) -> float:
	var L := 0.0
	for i in range(pts.size() - 1):
		L += GMath.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1])
	return L


# point and unit tangent at arclength d along a polyline
static func point_at(pts: Array, d: float) -> Array:
	for i in range(pts.size() - 1):
		var dx: float = pts[i + 1][0] - pts[i][0]
		var dz: float = pts[i + 1][1] - pts[i][1]
		var L := GMath.hypot(dx, dz)
		if d <= L or i + 2 == pts.size():
			var k := 1.0 / L if L > 0 else 0.0
			var t := minf(d, L)
			return [pts[i][0] + dx * k * t, pts[i][1] + dz * k * t, dx * k, dz * k]
		d -= L
	return [pts[0][0], pts[0][1], 1.0, 0.0]


# ---------------------------------------------------------------- the layout object
static func _new_layout(rng: Rng, E: float, opts: Dictionary) -> Dictionary:
	var n := int(ceil(E))
	var open := PackedByteArray()
	open.resize(n * n)
	return {rng = rng, E = E, opts = opts, n = n, streets = [], squares = [], segHash = {}, segN = 0, buildings = [], bldHash = {},
		canal = null, bridges = [], open = open, approach = false, beaconSq = null}


static func _hash_add(map: Dictionary, x0: float, z0: float, x1: float, z1: float, item: Dictionary) -> void:
	for cx in range(int(floor(x0 / HC)), int(floor(x1 / HC)) + 1):
		for cz in range(int(floor(z0 / HC)), int(floor(z1 / HC)) + 1):
			var k := cx * 4096 + cz
			if not map.has(k):
				map[k] = []
			map[k].append(item)


static func _add_street(L: Dictionary, pts: Array, w: float, kind: String, extra := {}) -> Dictionary:
	var s := {id = L.streets.size(), pts = pts, w = w, kind = kind, len = poly_length(pts)}
	for k in extra:
		s[k] = extra[k]
	L.streets.append(s)
	for i in range(pts.size() - 1):
		var a: Array = pts[i]
		var b: Array = pts[i + 1]
		var pad := w / 2.0 + 0.5
		L.segN += 1
		_hash_add(L.segHash, minf(a[0], b[0]) - pad, minf(a[1], b[1]) - pad, maxf(a[0], b[0]) + pad, maxf(a[1], b[1]) + pad,
			{s = s, ax = a[0], az = a[1], bx = b[0], bz = b[1], w = w, gid = L.segN, sid = s.id, hw = w / 2.0})
	return s


# min over nearby streets of (distance to centreline - half width); +INF if none within reach r
static func _street_dist(L: Dictionary, x: float, z: float, r: float, skip: Variant) -> float:
	# (the web build keeps a Set of segments seen to skip re-checks; the minimum is the same without it)
	var m := INF
	var H: Dictionary = L.segHash
	var skip_id: int = skip.id if skip != null else -1
	for cx in range(int(floor((x - r) / HC)), int(floor((x + r) / HC)) + 1):
		for cz in range(int(floor((z - r) / HC)), int(floor((z + r) / HC)) + 1):
			var l = H.get(cx * 4096 + cz)
			if l == null:
				continue
			for g: Dictionary in l:
				if g.sid == skip_id:
					continue
				var ax: float = g.ax
				var az: float = g.az
				var abx: float = g.bx - ax
				var abz: float = g.bz - az
				var l2 := abx * abx + abz * abz
				var t := ((x - ax) * abx + (z - az) * abz) / l2 if l2 > 0 else 0.0
				t = 0.0 if t < 0 else (1.0 if t > 1 else t)
				var qx := ax + abx * t - x
				var qz := az + abz * t - z
				var d: float = sqrt(qx * qx + qz * qz) - g.hw
				if d < m:
					m = d
	return m


static func _add_square(L: Dictionary, x: float, z: float, ax: float, az: float, hw: float, hd: float, kind: String) -> Dictionary:
	var q := {x = x, z = z, ax = ax, az = az, hw = hw, hd = hd, kind = kind}
	L.squares.append(q)
	return q


static func in_square(L: Dictionary, x: float, z: float, pad: float, kind := "") -> bool:
	for q in L.squares:
		if kind != "" and q.kind != kind:
			continue
		var dx: float = x - q.x
		var dz: float = z - q.z
		var lx: float = dx * q.ax + dz * q.az
		var lz: float = -dx * q.az + dz * q.ax
		if absf(lx) < q.hw + pad and absf(lz) < q.hd + pad:
			return true
	return false


static func canal_dist(L: Dictionary, x: float, z: float) -> float:
	var c = L.canal
	if c == null:
		return INF
	var m := INF
	var P: Array = c.pts
	for i in range(P.size() - 1):
		m = minf(m, seg_dist(x, z, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1]))
	return m - c.w / 2.0


static func _canal_tangent(L: Dictionary, x: float, z: float) -> Array:
	var c: Dictionary = L.canal
	var best := 0
	var bd := INF
	var P: Array = c.pts
	for i in range(P.size() - 1):
		var d := seg_dist(x, z, P[i][0], P[i][1], P[i + 1][0], P[i + 1][1])
		if d < bd:
			bd = d
			best = i
	var a: Array = P[best]
	var b: Array = P[best + 1]
	var l := GMath.hypot(b[0] - a[0], b[1] - a[1])
	return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]


# March a street from (x, z) heading (dx, dz) until it meets the edge, another street, a square or the canal bank
# (or crosses the canal on a new bridge while bridges remain). One optional bend after 22-45 m.
static func _march(L: Dictionary, x: float, z: float, dx: float, dz: float, max_len: float, w: float, bend_chance: float) -> Dictionary:
	var rng: Rng = L.rng
	var E: float = L.E
	var pts := [[x, z]]
	var step := 2.0
	var bend_at := rng.range_(22, 45)
	var walked := 0.0
	var bent := false
	var on_bridge = null
	while walked < max_len:
		var nx := x + dx * step
		var nz := z + dz * step
		if nx < 2 or nx > E - 2 or nz < 2 or nz > E - 2:
			pts.append([0.0 if nx < 0 else (E if nx > E else nx), 0.0 if nz < 0 else (E if nz > E else nz)])
			return {pts = pts, end = "edge"}
		if walked > 4:
			# met another street? (look one step plus the widest half-width ahead)
			var reach := step + 4.5
			var ex := x + dx * reach
			var ez := z + dz * reach
			var hit := -1.0
			var into = null
			for cx in range(int(floor((minf(x, ex) - 1) / HC)), int(floor((maxf(x, ex) + 1) / HC)) + 1):
				for cz in range(int(floor((minf(z, ez) - 1) / HC)), int(floor((maxf(z, ez) + 1) / HC)) + 1):
					var l = L.segHash.get(cx * 4096 + cz)
					if l == null:
						continue
					for g in l:
						var gl: float = step + g.w / 2.0
						var t := seg_hit(x, z, x + dx * gl, z + dz * gl, g.ax, g.az, g.bx, g.bz)
						if t >= 0 and (hit < 0 or t * gl < hit):
							hit = t * gl
							into = g.s
			if into != null:
				pts.append([x + dx * hit, z + dz * hit])
				return {pts = pts, end = "street", into = into}
		if not L.approach and walked > 2 and in_square(L, nx, nz, 6, "beacon"):
			pts.append([x, z])
			return {pts = pts, end = "blocked"}
		if walked > 6 and in_square(L, nx, nz, 1):
			pts.append([nx, nz])
			return {pts = pts, end = "square"}
		if L.canal != null:
			var cd := canal_dist(L, nx, nz)
			if cd < w / 2.0 + 1 and on_bridge == null:
				var tg := _canal_tangent(L, nx, nz)
				if L.bridges.size() < L.opts.maxBridges and absf(dx * tg[0] + dz * tg[1]) < 0.55:
					on_bridge = {x = nx, z = nz, dx = dx, dz = dz, w = w}
					L.bridges.append(on_bridge)
				else:
					pts.append([x, z])
					return {pts = pts, end = "canal"}
			if on_bridge != null and cd > w / 2.0 + 2:
				on_bridge.x2 = nx
				on_bridge.z2 = nz
				on_bridge = null
		x = nx
		z = nz
		walked += step
		if not bent and on_bridge == null and walked > bend_at and rng.next() < bend_chance:
			pts.append([x, z])
			var a := rng.range_(-0.38, 0.38)
			var c := cos(a)
			var s := sin(a)
			var ndx := dx * c - dz * s
			var ndz := dx * s + dz * c
			dx = ndx
			dz = ndz
			bent = true
	pts.append([x, z])
	return {pts = pts, end = "open"}


# ---------------------------------------------------------------- the layout
# opts: {canal, harbour, market, maxBridges}. Returns the layout object L (see _new_layout), with L.hearth, L.beacon.
static func street_layout(rng: Rng, E: float, opts: Dictionary) -> Dictionary:
	var L := _new_layout(rng, E, opts)
	# ---- the Hearth square (south) and the beacon square, tucked into a north corner
	var hx := E / 2.0 + rng.range_(-28, 28)
	var hz := 16.5   # as the grid had it: room to circle south of the Hearth
	_add_square(L, hx, hz, 1, 0, 11, 10, "hearth")
	var west := rng.next() < 0.5
	var bx := rng.range_(16, 48) if west else rng.range_(E - 48, E - 16)
	var bz := E - 10 if opts.harbour else rng.range_(E - 32, E - 14)
	L.beaconSq = _add_square(L, bx, bz, 1, 0, 11, 9 if opts.harbour else 10, "beacon")
	L.hearth = [hx, hz]
	L.beacon = [bx, bz]

	# ---- the canal: west to east across the middle, gently winding
	if opts.canal:
		var cz := rng.range_(E * 0.44, E * 0.58)
		var cp := []
		for i in range(5):
			cp.append([E * i / 4.0, cz + (0.0 if i == 0 or i == 4 else rng.range_(-9, 9))])
		cp[0][0] = -2.0
		cp[4][0] = E + 2
		L.canal = {pts = cp, w = 6.0}

	# ---- high street: from the Hearth north through 3 wandering control points, out of the district on the far
	# side from the beacon (the beacon is never on the main road)
	var a0x := hx
	var a0z := hz + 10
	var a1x := rng.range_(E * 0.62, E - 22) if west else rng.range_(22, E * 0.38)
	var a1z := E
	var lx := a1x - a0x
	var lz := a1z - a0z
	var ll := GMath.hypot(lx, lz)
	var sx := -lz / ll
	var sz := lx / ll
	var hp := [[a0x, a0z]]
	var off := 0.0
	for t in [0.22, 0.5, 0.78]:
		off = off * 0.4 + rng.range_(-20, 20)
		var px: float = a0x + lx * t + sx * off
		px = 28.0 if px < 28 else (E - 28 if px > E - 28 else px)
		hp.append([px, a0z + lz * t + sz * off])
	hp.append([a1x, a1z])
	var high := _add_street(L, hp, WIDTH.high, "high")
	if L.canal != null:   # the high street always crosses the canal on a bridge
		var CP: Array = L.canal.pts
		for i in range(hp.size() - 1):
			for j in range(CP.size() - 1):
				var t := seg_hit(hp[i][0], hp[i][1], hp[i + 1][0], hp[i + 1][1], CP[j][0], CP[j][1], CP[j + 1][0], CP[j + 1][1])
				if t < 0:
					continue
				var dx: float = hp[i + 1][0] - hp[i][0]
				var dz: float = hp[i + 1][1] - hp[i][1]
				var l := GMath.hypot(dx, dz)
				var cx: float = hp[i][0] + dx * t
				var cz2: float = hp[i][1] + dz * t
				var half: float = L.canal.w / 2.0 + 2
				L.bridges.append({x = cx - dx / l * half, z = cz2 - dz / l * half, x2 = cx + dx / l * half, z2 = cz2 + dz / l * half,
					dx = dx / l, dz = dz / l, w = WIDTH.high})

	# ---- the beacon's approaches: out of its square sideways (away from the middle) or north, then a hard turn
	# south: the way in doubles back. One or two.
	L.approach = true
	var exits := [[-1.0 if west else 1.0, 0.0], [0.0, 1.0]]
	if opts.harbour:
		exits.pop_back()
	var n_ex := 1 if rng.next() < 0.55 else 2
	var q0: Dictionary = L.beaconSq
	var k := 0
	while k < n_ex and exits.size() > 0:
		var e: Array = exits.pop_at(rng.int_(0, exits.size() - 1))
		k += 1
		if e[0] != 0 and (bx + e[0] * 20 < 4 or bx + e[0] * 20 > E - 4):
			continue
		if e[1] != 0 and bz + q0.hd > E - 12:   # no room north of the square for a street
			continue
		var q: Dictionary = L.beaconSq
		var a := rng.range_(-0.15, 0.15)
		var c := cos(a)
		var s := sin(a)
		var m := _march(L, bx + e[0] * q.hw, bz + e[1] * q.hd, e[0] * c - e[1] * s, e[0] * s + e[1] * c, rng.range_(10, 18), WIDTH.back, 0)
		# sideways exits turn back south; the north exit turns along the edge towards the middle
		var end: Array = m.pts[m.pts.size() - 1]
		var a2: float = (-PI / 2 if e[0] != 0 else (0.0 if west else PI)) + rng.range_(-0.3, 0.3)
		var m2 := _march(L, end[0], end[1], cos(a2), sin(a2), rng.range_(25, 45), WIDTH.back, 0.5)
		for i in range(1, m2.pts.size()):
			m.pts.append(m2.pts[i])
		_add_street(L, m.pts, WIDTH.back, "back", {approach = true})
	L.approach = false

	# ---- market square on the high street (where side streets will meet), unless it would sit on the canal
	if opts.market:
		var mx: float = hp[2][0]
		var mz: float = hp[2][1]
		var ax: float = hp[3][0] - hp[1][0]
		var az: float = hp[3][1] - hp[1][1]
		var al := GMath.hypot(ax, az)
		if canal_dist(L, mx, mz) > 16:
			_add_square(L, mx, mz, ax / al, az / al, 9, 12, "market")

	# ---- side streets off both sides of the high street
	var sides := {l = [], r = []}
	var d := rng.range_(26, 34)
	while d < high.len - 22:
		var pa := point_at(hp, d)
		for sd in ["l", "r"]:
			if rng.next() > 0.82:
				continue
			var nx: float = -pa[3] if sd == "l" else pa[3]
			var nz: float = pa[2] if sd == "l" else -pa[2]
			var a := atan2(nz, nx) + rng.range_(-0.3, 0.3)
			var m := _march(L, pa[0] + nx * WIDTH.high / 2.0, pa[1] + nz * WIDTH.high / 2.0, cos(a), sin(a), 200, WIDTH.street, 0.6)
			if poly_length(m.pts) < 12:
				continue
			sides[sd].append(_add_street(L, m.pts, WIDTH.street, "street"))
		d += rng.range_(27, 38)
	# a street each way along the south row from the Hearth square
	for sd in [-1.0, 1.0]:
		var a: float = (PI if sd < 0 else 0.0) + rng.range_(-0.15, 0.15)
		var m := _march(L, hx + sd * 11, hz + rng.range_(-3, 3), cos(a), sin(a), 200, WIDTH.street, 0.3)
		if poly_length(m.pts) > 12:
			_add_street(L, m.pts, WIDTH.street, "street")

	# ---- back streets linking neighbouring side streets into blocks
	for sd in ["l", "r"]:
		var list: Array = sides[sd]
		for i in range(list.size() - 1):
			var A: Dictionary = list[i]
			var B: Dictionary = list[i + 1]
			if A.len < 30 or B.len < 30:
				continue
			var pa := point_at(A.pts, minf(A.len - 8, rng.range_(28, 50)))
			var pb := point_at(B.pts, minf(B.len - 8, rng.range_(28, 50)))
			var dx: float = pb[0] - pa[0]
			var dz: float = pb[1] - pa[1]
			var dl := GMath.hypot(dx, dz)
			dx /= dl
			dz /= dl
			var m := _march(L, pa[0] + dx * A.w / 2.0, pa[1] + dz * A.w / 2.0, dx, dz, 80, WIDTH.back, 0.35)
			if m.end == "street" and poly_length(m.pts) > 10:
				_add_street(L, m.pts, WIDTH.back, "back")

	# ---- lanes: narrow cuts off a street into a block; some run through, some end in a court
	var tries := rng.int_(5, 8)
	for kk in range(tries):
		var s: Dictionary = L.streets[rng.int_(0, L.streets.size() - 1)]
		if s.len < 30:
			continue
		var pp := point_at(s.pts, rng.range_(10, s.len - 10))
		var sg := rng.sign()
		var nx: float = -pp[3] * sg
		var nz: float = pp[2] * sg
		var x0: float = pp[0] + nx * s.w / 2.0
		var z0: float = pp[1] + nz * s.w / 2.0
		if _street_dist(L, x0 + nx * 3, z0 + nz * 3, 6, s) < 4 or in_square(L, x0, z0, 3) or canal_dist(L, x0, z0) < 6:
			continue
		var a := atan2(nz, nx) + rng.range_(-0.2, 0.2)
		var m := _march(L, x0, z0, cos(a), sin(a), rng.range_(14, 30), WIDTH.lane, 0.2)
		if poly_length(m.pts) < 8:
			continue
		var court: bool = m.end == "open"
		_add_street(L, m.pts, WIDTH.lane, "lane", {court = court})
		if court:
			var e: Array = m.pts[m.pts.size() - 1]
			_add_square(L, e[0], e[1], cos(a), sin(a), 3.5, 3.5, "court")

	# ---- coverage: wherever ground lies far from every street, run a street through it (no dead quarters)
	_raster_open(L)
	var skip := []
	var n: int = L.n
	for pass_ in range(14):
		var dist := _distance_field(L)
		var fx := -1.0
		var fz := -1.0
		var fd := -1.0
		var z := 6
		while z < E - 6:
			var x := 6
			while x < E - 6:
				if in_square(L, x, z, 4) or canal_dist(L, x, z) < 3:
					x += 3
					continue
				var near := false
				for kp in skip:
					if GMath.hypot(kp[0] - x, kp[1] - z) < 10:
						near = true
						break
				if near:
					x += 3
					continue
				var dd := dist[z * n + x]
				if dd > fd:
					fd = dd
					fx = x
					fz = z
				x += 3
			z += 3
		if fd < 19:
			break
		var nb := _nearest_on_streets(L, fx, fz)
		var dx: float = fx - nb.x
		var dz: float = fz - nb.z
		var dl := GMath.hypot(dx, dz)
		dx /= dl
		dz /= dl
		var a := atan2(dz, dx) + rng.range_(-0.15, 0.15)
		var m := _march(L, nb.x + dx * nb.s.w / 2.0, nb.z + dz * nb.s.w / 2.0, cos(a), sin(a), 220, WIDTH.back, 0.4)
		if poly_length(m.pts) < 8:
			skip.append([fx, fz])
			continue
		var s := _add_street(L, m.pts, WIDTH.street if m.end == "edge" else WIDTH.back, "back")
		_stamp_street(L, s)

	# ---- the beacon must join the network: an approach that dead-ended (at the edge, in mid-block) carries on from
	# its end until it meets a street; failing that, a back street from the square's south side
	if not (route_of(L).len < INF):
		L.approach = true
		var appr := []
		for q in L.streets:
			if q.get("approach", false):
				appr.append(q)
		for st in appr:
			var p: Array = st.pts
			var a: Array = p[p.size() - 2]
			var b: Array = p[p.size() - 1]
			var l := GMath.hypot(b[0] - a[0], b[1] - a[1])
			if l == 0:
				l = 1.0
			var dx: float = (b[0] - a[0]) / l
			var dz: float = (b[1] - a[1]) / l
			if b[1] > E - 4 or b[0] < 4 or b[0] > E - 4:   # ran into the edge: head inland
				dx = (1.0 if b[0] < E / 2.0 else -1.0) * 0.7
				dz = -0.7
			var m := _march(L, b[0], b[1], dx, dz, 150, WIDTH.back, 0.4)
			if m.end == "street" or m.end == "square":
				_stamp_street(L, _add_street(L, m.pts, WIDTH.back, "back", {approach = true}))
				if route_of(L).len < INF:
					break
		if not (route_of(L).len < INF):
			var q: Dictionary = L.beaconSq
			var m := _march(L, q.x + rng.range_(-3, 3), q.z - q.hd, rng.range_(-0.3, 0.3), -1, 150, WIDTH.back, 0.6)
			_stamp_street(L, _add_street(L, m.pts, WIDTH.back, "back", {approach = true}))
		L.approach = false

	_place_buildings(L)
	_raster_open(L)   # again: bridges and the towpath are final now
	return L


static func _nearest_on_streets(L: Dictionary, x: float, z: float) -> Dictionary:
	var best := {}
	var bd := INF
	for s in L.streets:
		var P: Array = s.pts
		for i in range(P.size() - 1):
			var a: Array = P[i]
			var b: Array = P[i + 1]
			var abx: float = b[0] - a[0]
			var abz: float = b[1] - a[1]
			var l2 := abx * abx + abz * abz
			var t: float = ((x - a[0]) * abx + (z - a[1]) * abz) / l2 if l2 > 0 else 0.0
			t = 0.0 if t < 0 else (1.0 if t > 1 else t)
			var qx: float = a[0] + abx * t
			var qz: float = a[1] + abz * t
			var d: float = GMath.hypot(x - qx, z - qz) - s.w / 2.0
			if d < bd:
				bd = d
				best = {x = qx, z = qz, s = s}
	return best


# ---------------------------------------------------------------- the 1 m raster: open ground (streets, squares, towpaths)
static func _stamp_street(L: Dictionary, s: Dictionary) -> void:
	var n: int = L.n
	var open: PackedByteArray = L.open
	var P: Array = s.pts
	for i in range(P.size() - 1):
		var a: Array = P[i]
		var b: Array = P[i + 1]
		var r: float = s.w / 2.0 + 0.3
		var i0 := maxi(0, int(floor(minf(a[0], b[0]) - r)))
		var i1 := mini(n - 1, int(floor(maxf(a[0], b[0]) + r)))
		var j0 := maxi(0, int(floor(minf(a[1], b[1]) - r)))
		var j1 := mini(n - 1, int(floor(maxf(a[1], b[1]) + r)))
		for j in range(j0, j1 + 1):
			for k in range(i0, i1 + 1):
				if seg_dist(k + 0.5, j + 0.5, a[0], a[1], b[0], b[1]) < r:
					open[j * n + k] = 1
	L.open = open


static func _raster_open(L: Dictionary) -> void:
	var n: int = L.n
	var open: PackedByteArray = L.open
	open.fill(0)
	L.open = open
	for s in L.streets:
		_stamp_street(L, s)
	open = L.open
	for q in L.squares:
		var R: float = GMath.hypot(q.hw, q.hd) + 0.3
		for j in range(maxi(0, int(floor(q.z - R))), mini(n - 1, int(floor(q.z + R))) + 1):
			for i in range(maxi(0, int(floor(q.x - R))), mini(n - 1, int(floor(q.x + R))) + 1):
				if _in_square_one(q, i + 0.5, j + 0.5, 0.3):
					open[j * n + i] = 1
	if L.canal != null:   # towpaths: 2 m of open bank either side of the water
		# (Godot only, speed: rows farther than w/2 + 2.3 m from every canal point's z can't be within 2.3 m of the water)
		var zlo := INF
		var zhi := -INF
		for cp in L.canal.pts:
			zlo = minf(zlo, cp[1])
			zhi = maxf(zhi, cp[1])
		var reach: float = L.canal.w / 2.0 + 2.3 + 1.0
		for j in range(maxi(0, int(floor(zlo - reach))), mini(n, int(ceil(zhi + reach)) + 1)):
			for i in range(n):
				var d := canal_dist(L, i + 0.5, j + 0.5)
				if d < 2.3:
					open[j * n + i] = 1
	L.open = open


static func _in_square_one(q: Dictionary, x: float, z: float, pad: float) -> bool:
	var dx: float = x - q.x
	var dz: float = z - q.z
	var lx: float = dx * q.ax + dz * q.az
	var lz: float = -dx * q.az + dz * q.ax
	return absf(lx) < q.hw + pad and absf(lz) < q.hd + pad


# metres from each cell to the nearest open cell (two-pass chamfer, 1 / 1.414), float32 as the web build's Float32Array
static func _distance_field(L: Dictionary) -> PackedFloat32Array:
	var n: int = L.n
	var open: PackedByteArray = L.open
	var d := PackedFloat32Array()
	d.resize(n * n)
	for c in range(n * n):
		d[c] = 0.0 if open[c] else 1e6
	for j in range(n):
		for i in range(n):
			var c := j * n + i
			var v := d[c]
			if i > 0: v = minf(v, d[c - 1] + 1)
			if j > 0:
				v = minf(v, d[c - n] + 1)
				if i > 0: v = minf(v, d[c - n - 1] + 1.414)
				if i < n - 1: v = minf(v, d[c - n + 1] + 1.414)
			d[c] = v
	for j in range(n - 1, -1, -1):
		for i in range(n - 1, -1, -1):
			var c := j * n + i
			var v := d[c]
			if i < n - 1: v = minf(v, d[c + 1] + 1)
			if j < n - 1:
				v = minf(v, d[c + n] + 1)
				if i < n - 1: v = minf(v, d[c + n + 1] + 1.414)
				if i > 0: v = minf(v, d[c + n - 1] + 1.414)
			d[c] = v
	return d


# ---------------------------------------------------------------- buildings: terraces along every frontage
# b = {x, z, rot, w, d, h, street, fx, fz} (front = (fx, fz) = (sin rot, cos rot), towards its street)
static func _corners(b: Dictionary) -> Array:
	var rx: float = b.fz
	var rz: float = -b.fx
	var out := []
	for ac in [[1.0, 1.0], [1.0, -1.0], [-1.0, -1.0], [-1.0, 1.0]]:
		out.append([b.x + b.fx * ac[0] * b.d / 2.0 + rx * ac[1] * b.w / 2.0, b.z + b.fz * ac[0] * b.d / 2.0 + rz * ac[1] * b.w / 2.0])
	return out


static func _overlaps(A: Dictionary, B: Dictionary) -> bool:
	var ca := _corners(A)
	var cb := _corners(B)
	for ax in [[A.fx, A.fz], [A.fz, -A.fx], [B.fx, B.fz], [B.fz, -B.fx]]:
		var amin := INF
		var amax := -INF
		var bmin := INF
		var bmax := -INF
		for p in ca:
			var v: float = p[0] * ax[0] + p[1] * ax[1]
			if v < amin: amin = v
			if v > amax: amax = v
		for p in cb:
			var v: float = p[0] * ax[0] + p[1] * ax[1]
			if v < bmin: bmin = v
			if v > bmax: bmax = v
		if amax <= bmin + 0.05 or bmax <= amin + 0.05:
			return false
	return true


static func _overlaps_c(A: Dictionary, ca: Array, B: Dictionary, cb: Array) -> bool:
	for ax in [[A.fx, A.fz], [A.fz, -A.fx], [B.fx, B.fz], [B.fz, -B.fx]]:
		var x0: float = ax[0]
		var x1: float = ax[1]
		var amin := INF
		var amax := -INF
		var bmin := INF
		var bmax := -INF
		for p in ca:
			var v: float = p[0] * x0 + p[1] * x1
			if v < amin: amin = v
			if v > amax: amax = v
		for p in cb:
			var v: float = p[0] * x0 + p[1] * x1
			if v < bmin: bmin = v
			if v > bmax: bmax = v
		if amax <= bmin + 0.05 or bmax <= amin + 0.05:
			return false
	return true


static func _box_ok(L: Dictionary, b: Dictionary) -> bool:
	var E: float = L.E
	var cs := _corners(b)
	var pts := [[b.x, b.z]]
	for i in range(4):
		pts.append(cs[i])
		pts.append([(cs[i][0] + cs[(i + 1) % 4][0]) / 2.0, (cs[i][1] + cs[(i + 1) % 4][1]) / 2.0])
	# (the web build tests each point fully in turn: bounds, streets, squares, canal; then the other buildings. Every
	# test is pure, so the answer is the same in any order: here the cheap ones go first)
	for p in pts:
		if p[0] < 0.5 or p[0] > E - 0.5 or p[1] < 0.5 or p[1] > E - 0.5:
			return false
	for p in pts:
		if in_square(L, p[0], p[1], 0.3):
			return false
	if L.canal != null:
		for p in pts:
			if canal_dist(L, p[0], p[1]) < 2.4:
				return false
	var R: float = GMath.hypot(b.w, b.d) / 2.0
	var seen := {}
	for cx in range(int(floor((b.x - R) / HC)), int(floor((b.x + R) / HC)) + 1):
		for cz in range(int(floor((b.z - R) / HC)), int(floor((b.z + R) / HC)) + 1):
			var l = L.bldHash.get(cx * 4096 + cz)
			if l == null:
				continue
			for o in l:
				if seen.has(o.bid):
					continue
				seen[o.bid] = true
				if _overlaps_c(b, cs, o, o.cs):
					return false
	for p in pts:
		if _street_dist(L, p[0], p[1], 1, null) < -0.05:
			return false
	return true


# A point every candidate box shares as a corner: true only if every such box must fail _box_ok. Margins keep it
# exact: a candidate's own corner differs from (x, z) by rounding (~1e-13 m) only, and a corner more than 0.2 m inside
# another building means the candidate overlaps it by 0.2 m on every axis (a box's shadow on any axis is at least its
# short side, 3 m, long), well past _overlaps' 0.05 m.
const EPS := 1e-7
static func _corner_blocked(L: Dictionary, x: float, z: float) -> bool:
	var E: float = L.E
	if x < 0.5 - EPS or x > E - 0.5 + EPS or z < 0.5 - EPS or z > E - 0.5 + EPS:
		return true
	if in_square(L, x, z, 0.3 - EPS):
		return true
	if L.canal != null and canal_dist(L, x, z) < 2.4 - EPS:
		return true
	var l = L.bldHash.get(int(floor(x / HC)) * 4096 + int(floor(z / HC)))
	if l != null:
		for o in l:
			var dx: float = x - o.x
			var dz: float = z - o.z
			var u: float = dx * o.fz - dz * o.fx
			var v: float = dx * o.fx + dz * o.fz
			if absf(u) < o.w / 2.0 - 0.2 and absf(v) < o.d / 2.0 - 0.2:
				return true
	return _street_dist(L, x, z, 1, null) < -0.05 - EPS


static func _kind_cmp(a: Dictionary, b: Dictionary) -> bool:
	var ka: int = KIND_ORDER[a.kind]
	var kb: int = KIND_ORDER[b.kind]
	return ka < kb if ka != kb else a.id < b.id


static func _place_buildings(L: Dictionary) -> void:
	var rng: Rng = L.rng
	var order: Array = L.streets.duplicate()
	order.sort_custom(func(a, b): return _kind_cmp(a, b))
	for s in order:
		var P: Array = s.pts
		for i in range(P.size() - 1):
			var a: Array = P[i]
			var b: Array = P[i + 1]
			var SL := GMath.hypot(b[0] - a[0], b[1] - a[1])
			if SL < 0.01:
				continue
			var tx: float = (b[0] - a[0]) / SL
			var tz: float = (b[1] - a[1]) / SL
			for sd in [1.0, -1.0]:
				var nx: float = -tz * sd   # out of the street, into this side
				var nz: float = tx * sd
				var u := 0.2
				while u < SL - 2:
					var w := minf(rng.range_(5.5, 9.5), SL - u)
					var dep := rng.range_(6, 8) if s.kind == "lane" else rng.range_(8, 11.5)
					var h := rng.range_(8, 12) if s.kind == "high" else rng.range_(6, 10.5)
					var placed := false
					# Godot only (speed; the web build has no need): every candidate box at this u shares its front corner on
					# this side, at u along the frontage. If that corner is clearly blocked (beyond rounding, see
					# _corner_blocked) every candidate fails _box_ok, so they are skipped; the draws above are made as ever.
					var px0: float = a[0] + tx * u + nx * (s.w / 2.0 + 0.25)
					var pz0: float = a[1] + tz * u + nz * (s.w / 2.0 + 0.25)
					if _corner_blocked(L, px0, pz0):
						u += 0.5
						continue
					for dd in [dep, 6.5, 4.5]:
						# (Godot only, as above: for one depth, every width shares the back corner and the side's midpoint at u)
						var off: float = s.w / 2.0 + 0.25
						if _corner_blocked(L, a[0] + tx * u + nx * (off + dd), a[1] + tz * u + nz * (off + dd)) \
								or _corner_blocked(L, a[0] + tx * u + nx * (off + dd / 2.0), a[1] + tz * u + nz * (off + dd / 2.0)):
							continue
						for ww in [w, w * 0.7, 4.2, 3.2]:
							if ww < 3 or ww > SL - u + 0.01:
								continue
							var cx: float = a[0] + tx * (u + ww / 2.0) + nx * (s.w / 2.0 + 0.25 + dd / 2.0)
							var cz: float = a[1] + tz * (u + ww / 2.0) + nz * (s.w / 2.0 + 0.25 + dd / 2.0)
							var bl := {x = cx, z = cz, fx = -nx, fz = -nz, rot = atan2(-nx, -nz), w = ww, d = dd, h = h, street = s,
								bid = L.buildings.size()}
							if _box_ok(L, bl):
								bl.cs = _corners(bl)
								L.buildings.append(bl)
								var R := GMath.hypot(ww, dd) / 2.0
								_hash_add(L.bldHash, cx - R, cz - R, cx + R, cz + R, bl)
								u += ww
								placed = true
								break
						if placed:
							break
					if not placed:
						u += 0.5


# ---------------------------------------------------------------- the walk from the Hearth to the beacon
# BFS over open cells (8-neighbour). Returns {len, straight, longest straight stretch, turns, path}.
const N8 := [[1, 0, 1.0], [-1, 0, 1.0], [0, 1, 1.0], [0, -1, 1.0], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]]


static func route_of(L: Dictionary) -> Dictionary:
	var n: int = L.n
	var open: PackedByteArray = L.open
	var s := int(floor(L.hearth[1])) * n + int(floor(L.hearth[0]))
	var t := int(floor(L.beacon[1])) * n + int(floor(L.beacon[0]))
	var dist := PackedFloat32Array()
	dist.resize(n * n)
	dist.fill(INF)
	var prev := PackedInt32Array()
	prev.resize(n * n)
	prev.fill(-1)
	dist[s] = 0.0
	var q := PackedInt32Array([s])
	while q.size() > 0:
		var nq := PackedInt32Array()
		for c in q:
			var ci := c % n
			var cj := c / n
			for e in N8:
				var i: int = ci + e[0]
				var j: int = cj + e[1]
				if i < 0 or j < 0 or i >= n or j >= n:
					continue
				var k := j * n + i
				if not open[k]:
					continue
				var nd: float = dist[c] + e[2]
				if nd < dist[k] - 1e-6:
					dist[k] = nd
					prev[k] = c
					nq.append(k)
		q = nq
	var straight := GMath.hypot(L.beacon[0] - L.hearth[0], L.beacon[1] - L.hearth[1])
	if not (dist[t] < INF):
		return {len = INF, straight = straight, longest = 0.0, turns = 0, path = []}
	var path := []
	var c := t
	while c != -1:
		path.append([(c % n) + 0.5, (c / n) + 0.5])
		c = prev[c]
	path.reverse()
	# longest straight stretch: simplify the path (Douglas-Peucker, 2.5 m)
	var keep := PackedByteArray()
	keep.resize(path.size())
	keep[0] = 1
	keep[path.size() - 1] = 1
	var stack := [[0, path.size() - 1]]
	while stack.size() > 0:
		var ab: Array = stack.pop_back()
		var a: int = ab[0]
		var b: int = ab[1]
		var m := -1.0
		var mi := -1
		for i in range(a + 1, b):
			var dd := seg_dist(path[i][0], path[i][1], path[a][0], path[a][1], path[b][0], path[b][1])
			if dd > m:
				m = dd
				mi = i
		if m > 2.5:
			keep[mi] = 1
			stack.append([a, mi])
			stack.append([mi, b])
	var longest := 0.0
	var last := 0
	var turns := -1
	for i in range(path.size()):
		if keep[i]:
			if i > 0:
				longest = maxf(longest, GMath.hypot(path[i][0] - path[last][0], path[i][1] - path[last][1]))
			last = i
			turns += 1
	return {len = dist[t], straight = straight, longest = longest, turns = maxi(0, turns - 1), path = path}
