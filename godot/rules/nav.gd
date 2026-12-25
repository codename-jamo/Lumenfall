class_name Nav
extends RefCounted
## rules/nav.js: a 1 m walkable grid, BFS distance fields toward targets, and the reachability check run on every
## generated district. Fields are PackedInt32Array with 65535 for unreachable (the web build's Uint16Array).

const CELL := 1.0
const CLEAR := 0.45          # a cell is walkable if a circle this big fits at its centre
const UNREACHED := 65535


static func build_nav(world: Dictionary) -> Dictionary:
	var n := int(ceil(world.E / CELL))
	var walk := PackedByteArray()
	walk.resize(n * n)
	for j in n:
		for i in n:
			walk[j * n + i] = 1 if World.walkable_at(world, (i + 0.5) * CELL, (j + 0.5) * CELL, CLEAR) else 0
	var queue := PackedInt32Array()
	queue.resize(n * n)
	var nav := {n = n, walk = walk, cache = {}, queue = queue, tick = 0}
	world.nav = nav
	return nav


static func cell_of(nav: Dictionary, x: float, z: float) -> int:
	var i := int(maxf(0, minf(nav.n - 1, floor(x / CELL))))
	var j := int(maxf(0, minf(nav.n - 1, floor(z / CELL))))
	return j * nav.n + i


static func cell_x(nav: Dictionary, c: int) -> float:
	return ((c % nav.n) + 0.5) * CELL


static func cell_z(nav: Dictionary, c: int) -> float:
	return (floor(float(c) / nav.n) + 0.5) * CELL


## nearest walkable cell to (x, z) (spiral search)
static func nearest_walkable(nav: Dictionary, x: float, z: float) -> int:
	var c0 := cell_of(nav, x, z)
	if nav.walk[c0]:
		return c0
	var n: int = nav.n
	var i0 := c0 % n
	var j0 := c0 / n
	for r in range(1, 8):
		var best := -1
		var bd := INF
		for dj in range(-r, r + 1):
			for di in range(-r, r + 1):
				if maxi(absi(di), absi(dj)) != r:
					continue
				var i := i0 + di
				var j := j0 + dj
				if i < 0 or j < 0 or i >= n or j >= n:
					continue
				var c := j * n + i
				if not nav.walk[c]:
					continue
				var d := di * di + dj * dj
				if d < bd:
					bd = d
					best = c
		if best >= 0:
			return best
	return c0


## BFS distance field (4-neighbour, in cells) from a set of source cells. Unreachable = 65535.
static func bfs(nav: Dictionary, sources: Array, max_d := 65534) -> PackedInt32Array:
	var n: int = nav.n
	var dist := PackedInt32Array()
	dist.resize(n * n)
	dist.fill(UNREACHED)
	var q: PackedInt32Array = nav.queue
	var walk: PackedByteArray = nav.walk
	var h := 0
	var t := 0
	for c in sources:
		if dist[c] != 0:
			dist[c] = 0
			q[t] = c
			t += 1
	while h < t:
		var c := q[h]
		h += 1
		var d := dist[c] + 1
		if d > max_d:
			continue
		var i := c % n
		if i > 0:
			var k := c - 1
			if walk[k] and dist[k] > d:
				dist[k] = d
				q[t] = k
				t += 1
		if i < n - 1:
			var k := c + 1
			if walk[k] and dist[k] > d:
				dist[k] = d
				q[t] = k
				t += 1
		if c >= n:
			var k := c - n
			if walk[k] and dist[k] > d:
				dist[k] = d
				q[t] = k
				t += 1
		if c < n * n - n:
			var k := c + n
			if walk[k] and dist[k] > d:
				dist[k] = d
				q[t] = k
				t += 1
	return dist


## Cached field toward (x, z). Fields are keyed by the target cell (2 m buckets) and kept for max_age seconds.
static func field_to(nav: Dictionary, x: float, z: float, now: float, max_age := 0.5) -> PackedInt32Array:
	var c := nearest_walkable(nav, x, z)
	var n: int = nav.n
	var key := ((c % n) / 2) * 10000 + ((c / n) / 2)
	var hit = nav.cache.get(key)
	if hit != null and now - hit.t <= max_age:
		return hit.dist
	var dist := bfs(nav, [c])
	nav.cache[key] = {dist = dist, t = now}
	if nav.cache.size() > 24:
		var old_k = null
		var old_t := INF
		for k in nav.cache:
			if nav.cache[k].t < old_t:
				old_t = nav.cache[k].t
				old_k = k
		nav.cache.erase(old_k)
	return dist


## Next point to walk toward along a field from (x, z): the lowest neighbour within 2 cells. Returns [x, z].
static func step_along(nav: Dictionary, dist: PackedInt32Array, x: float, z: float) -> Array:
	var n: int = nav.n
	var c := cell_of(nav, x, z)
	var cur := dist[c]
	if cur == UNREACHED:
		var w := nearest_walkable(nav, x, z)
		return [cell_x(nav, w), cell_z(nav, w)]
	var i0 := c % n
	var j0 := c / n
	var best := c
	var bd := float(cur)
	for dj in range(-2, 3):
		for di in range(-2, 3):
			var i := i0 + di
			var j := j0 + dj
			if i < 0 or j < 0 or i >= n or j >= n:
				continue
			var k := j * n + i
			var d := dist[k]
			if d == UNREACHED:
				continue
			# prefer real progress per metre, and skip cells we can't step to in a straight line (corners)
			var score := d + GMath.hypot(di, dj) * 0.35
			if score < bd and _line_walkable(nav, i0, j0, i, j):
				bd = score
				best = k
	return [cell_x(nav, best), cell_z(nav, best)]


static func _line_walkable(nav: Dictionary, i0: int, j0: int, i1: int, j1: int) -> bool:
	var steps := maxi(absi(i1 - i0), absi(j1 - j0))
	for s in range(1, steps + 1):
		var i := int(GMath.js_round(i0 + (i1 - i0) * float(s) / steps))
		var j := int(GMath.js_round(j0 + (j1 - j0) * float(s) / steps))
		if not nav.walk[j * nav.n + i]:
			return false
	return true


# v8.11 STRING-PULLING: follow the field downhill from (x, z) for up to max_cells cells and return the furthest of those
# cells that a circle of radius r can walk to in a straight line (tested against the real buildings, not the 1 m grid).
# Murk aim at that point, so they cut corners in one smooth line instead of stepping cell to cell. Falls back to
# step_along when even the first cell isn't clear.
static func look_ahead(world: Dictionary, nav: Dictionary, dist: PackedInt32Array, x: float, z: float, r := 0.45, max_cells := 8) -> Array:
	var n: int = nav.n
	var c := cell_of(nav, x, z)
	if dist[c] == UNREACHED:
		# v8.15: standing off the grid (a wide Murk pressed into a cell the 0.45 m clearance calls blocked, common by angled
		# houses): head for the nearby on-grid cell, best by field distance, that its own width can reach in a straight line;
		# the plain nearest cell can sit behind the very corner it is stuck on
		var i0 := c % n
		var j0 := c / n
		var best := -1
		var bd := INF
		for dj in range(-2, 3):
			for di in range(-2, 3):
				var i := i0 + di
				var j := j0 + dj
				if i < 0 or j < 0 or i >= n or j >= n: continue
				var q := j * n + i
				var d := dist[q]
				if d == UNREACHED: continue
				var score := d + GMath.hypot(di, dj) * 0.5
				if score < bd and clear_path(world, x, z, cell_x(nav, q), cell_z(nav, q), r):
					bd = score
					best = q
		return [cell_x(nav, best), cell_z(nav, best)] if best >= 0 else step_along(nav, dist, x, z)
	var bx = null
	var bz = null
	for k in max_cells:
		var cur := dist[c]
		if cur == 0: break
		var i := c % n
		var j := c / n
		var best := -1
		var bd := cur
		for dj in range(-1, 2):
			for di in range(-1, 2):
				if di == 0 and dj == 0: continue
				var ii := i + di
				var jj := j + dj
				if ii < 0 or jj < 0 or ii >= n or jj >= n: continue
				var q := jj * n + ii
				var d := dist[q]
				if d >= bd: continue
				if di != 0 and dj != 0 and (not nav.walk[j * n + ii] or not nav.walk[jj * n + i]): continue   # no squeezing past a corner diagonally
				bd = d; best = q
		if best < 0: break
		c = best
		var cx := cell_x(nav, c)
		var cz := cell_z(nav, c)
		if not clear_path(world, x, z, cx, cz, r): break
		bx = cx; bz = cz
	return step_along(nav, dist, x, z) if bx == null else [bx, bz]


# v8.11: a straight walk for a circle of radius r between two points, sampled every 0.4 m against the real buildings
static func clear_path(world: Dictionary, x0: float, z0: float, x1: float, z1: float, r := 0.45) -> bool:
	var L := GMath.hypot(x1 - x0, z1 - z0)
	var steps := int(ceil(L / 0.4))
	for s in range(1, steps + 1):
		var t := float(s) / steps
		if not World.walkable_at(world, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t, r): return false
	return true


## Path distance in metres from a field at (x, z) (INF if unreachable)
static func path_dist(nav: Dictionary, dist: PackedInt32Array, x: float, z: float) -> float:
	var d := dist[nearest_walkable(nav, x, z)]
	return INF if d == UNREACHED else d * CELL


## Straight walkable line between two points (cheap: samples the grid every metre)
static func clear_line(nav: Dictionary, x0: float, z0: float, x1: float, z1: float) -> bool:
	var L := GMath.hypot(x1 - x0, z1 - z0)
	var steps := int(ceil(L / CELL))
	for s in range(1, steps):
		var t := float(s) / steps
		if not nav.walk[cell_of(nav, x0 + (x1 - x0) * t, z0 + (z1 - z0) * t)]:
			return false
	return true


## The check: every street lamp, house door and the beacon can be reached on foot from the Hearth.
static func check_reachable(world: Dictionary) -> Dictionary:
	var nav: Dictionary = world.nav
	var H: Dictionary = world.hearth
	var dist := bfs(nav, [nearest_walkable(nav, H.x, H.z - 4)])
	var bad: Array = []
	var n: int = nav.n
	var reach := func(x: float, z: float, r: float) -> bool:
		var c := cell_of(nav, x, z)
		var i0 := c % n
		var j0 := c / n
		var R := int(ceil(r))
		for dj in range(-R, R + 1):
			for di in range(-R, R + 1):
				var i := i0 + di
				var j := j0 + dj
				if i < 0 or j < 0 or i >= n or j >= n:
					continue
				if di * di + dj * dj > r * r:
					continue
				if dist[j * n + i] != UNREACHED:
					return true
		return false
	for l in world.streetLamps:
		if not reach.call(l.x, l.z, 2.2):
			bad.append({kind = "lamp", id = l.id, x = l.x, z = l.z})
	for h in world.houses:
		if not reach.call(h.x, h.z, 1.5):
			bad.append({kind = "house", id = h.id, x = h.x, z = h.z})
	var b: Dictionary = world.beacon
	if not reach.call(b.useX, b.useZ, 1.5):
		bad.append({kind = "beacon", x = b.x, z = b.z})
	var walk_cells := 0
	var reached := 0
	var walk: PackedByteArray = nav.walk
	for c in walk.size():
		if walk[c]:
			walk_cells += 1
			if dist[c] != UNREACHED:
				reached += 1
	return {ok = bad.is_empty(), unreachable = bad, walkCells = walk_cells, reached = reached}
