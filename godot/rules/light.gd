class_name Light
extends RefCounted
## rules/light.js (v8.8): the gameplay light field. Line for line with the web build (tests/test_parity.gd).
##
## Sources: G.lights = [{x, z, lit, dim, player:bool, kind, ref}]. Beams: every player's P.beam =
## {on, ox, oz, dx, dz, range, cos}; G.beam is the local one.
## Rule: highest band wins; Blazing = the Lit cores of 2+ PLACED lights overlap, OR a lantern's Lit core (any
## player's glow, not the beam) overlaps one placed light's Lit core. The beam alone never counts.

const DARK := 0
const DIM := 1
const LIT := 2
const BLAZING := 3
const LEVEL_NAMES := ["Dark", "Dim", "Lit", "Blazing"]
const SHRINK := 0.2

static var _los := {}
static var _los_world = null


static func in_beam(beam, x: float, z: float, pad := 0.0) -> bool:
	if beam == null or not beam.on:
		return false
	var dx: float = x - beam.ox
	var dz: float = z - beam.oz
	var l := sqrt(dx * dx + dz * dz)
	if l > beam.range + pad:
		return false
	if l < 0.3 + pad:
		return true
	# widen by the target's radius so big enemies are easier to hit
	var c: float = (dx * beam.dx + dz * beam.dz) / l
	var pad_angle := atan(pad / l) if pad > 0 else 0.0
	return acos(minf(1, maxf(-1, c))) <= acos(beam.cos) + pad_angle


# Footprints are oriented rectangles, shrunk a little so a beam grazing a facade still reaches (cached on b._fp).
static func _footprint(b: Dictionary) -> Dictionary:
	if not b.has("_fp"):
		var c := cos(b.rot)
		var s := sin(b.rot)
		b._fp = {c = c, s = s, hw = maxf(0.05, b.w / 2.0 - SHRINK), hd = maxf(0.05, b.d / 2.0 - SHRINK), R = GMath.hypot(b.w, b.d) / 2.0}
	return b._fp


static func _inside_fp(f: Dictionary, b: Dictionary, x: float, z: float) -> bool:
	var ax: float = x - b.x
	var az: float = z - b.z
	return absf(ax * f.c - az * f.s) <= f.hw and absf(ax * f.s + az * f.c) <= f.hd


## Is the segment (x0,z0)->(x1,z1) cut by a building footprint or a tall round obstacle?
## skip_ends (links): ignore a building or tall obstacle that contains either end.
static func segment_blocked(world, x0: float, z0: float, x1: float, z1: float, skip_ends := false) -> bool:
	if world == null:
		return false
	var sx := x1 - x0
	var sz := z1 - z0
	var len2 := sx * sx + sz * sz
	if len2 < 1e-6:
		return false
	for b in world.buildings:
		var f := _footprint(b)
		# cheap reject: distance from the footprint's centre to the segment vs its bounding radius
		var t: float = ((b.x - x0) * sx + (b.z - z0) * sz) / len2
		t = 0.0 if t < 0 else (1.0 if t > 1 else t)
		var qx: float = x0 + sx * t - b.x
		var qz: float = z0 + sz * t - b.z
		if qx * qx + qz * qz > f.R * f.R:
			continue
		if skip_ends and (_inside_fp(f, b, x0, z0) or _inside_fp(f, b, x1, z1)):
			continue
		# links: a corner clipped by less than DATA.chain.losCorner metres doesn't block
		var k := maxf(0, GameData.DATA.chain.get("losCorner", 0.0) - SHRINK) if skip_ends else 0.0
		# slab test in the building's local frame
		var ax: float = x0 - b.x
		var az: float = z0 - b.z
		var p0: float = ax * f.c - az * f.s
		var q0: float = ax * f.s + az * f.c
		var dp: float = sx * f.c - sz * f.s
		var dq: float = sx * f.s + sz * f.c
		var tmin := 0.0
		var tmax := 1.0
		var ok := true
		for odh in [[p0, dp, maxf(0.05, f.hw - k)], [q0, dq, maxf(0.05, f.hd - k)]]:
			var o: float = odh[0]
			var d: float = odh[1]
			var h: float = odh[2]
			if absf(d) < 1e-9:
				if o < -h or o > h:
					ok = false
					break
				continue
			var ta := (-h - o) / d
			var tb := (h - o) / d
			if ta > tb:
				var tt := ta
				ta = tb
				tb = tt
			if ta > tmin: tmin = ta
			if tb < tmax: tmax = tb
			if tmin > tmax:
				ok = false
				break
		if ok:
			return true
	for o in world.obstacles:
		if not o.tall:
			continue
		if skip_ends and (GMath.hypot(x0 - o.x, z0 - o.z) < o.r or GMath.hypot(x1 - o.x, z1 - o.z) < o.r):
			continue
		var t: float = ((o.x - x0) * sx + (o.z - z0) * sz) / len2
		t = 0.0 if t < 0 else (1.0 if t > 1 else t)
		var qx: float = x0 + sx * t - o.x
		var qz: float = z0 + sz * t - o.z
		if qx * qx + qz * qz < (o.r - 0.3) * (o.r - 0.3):
			return true
	return false


## The beam reaches (x, z): inside the cone and not behind a wall. pad = target radius.
static func beam_reaches(G: Dictionary, x: float, z: float, pad := 0.0, B = null) -> bool:
	if B == null:
		B = G.get("beam")
	if not in_beam(B, x, z, pad):
		return false
	var W = G.get("world")
	if W == null or not segment_blocked(W, B.ox, B.oz, x, z):
		return true
	if pad > 0.3:
		var dx: float = x - B.ox
		var dz: float = z - B.oz
		var l := GMath.hypot(dx, dz)
		if l == 0: l = 1
		var nx := -dz / l * pad * 0.8
		var nz := dx / l * pad * 0.8
		if not segment_blocked(W, B.ox, B.oz, x + nx, z + nz) or not segment_blocked(W, B.ox, B.oz, x - nx, z - nz):
			return true
	return false


## Every player's beam that reaches (x, z) (co-op: two beams on one enemy both sear it).
static func beams_reaching(G: Dictionary, x: float, z: float, pad := 0.0) -> Array:
	var out: Array = []
	var Ps = G.get("players")
	if Ps == null or Ps.size() < 2:
		if beam_reaches(G, x, z, pad, G.get("beam")):
			out.append(G.beam)
		return out
	for P in Ps:
		if P.beam.on and beam_reaches(G, x, z, pad, P.beam):
			out.append(P.beam)
	return out


## {level, worldLit, playerLit, highest}. exclude skips one source ref.
static func sample(G: Dictionary, x: float, z: float, pad := 0.0, exclude = null) -> Dictionary:
	var highest := DARK
	var world_lit := 0
	var mask := 0
	var glow := false
	for s in G.lights:
		if exclude != null and is_same(s.get("ref"), exclude):
			continue
		var dx: float = x - s.x
		var dz: float = z - s.z
		var d2 := dx * dx + dz * dz
		if d2 <= s.lit * s.lit and s.lit > 0:
			highest = LIT
			if s.get("player", false):
				mask |= 1 << int(s.ref.get("id", 0))
				glow = true
			else:
				world_lit += 1
		elif d2 <= s.dim * s.dim:
			if highest < DIM:
				highest = DIM
	var Ps = G.get("players")
	if Ps == null or Ps.size() < 2:
		if beam_reaches(G, x, z, pad):
			highest = maxi(highest, LIT)
			var pl = G.get("player")
			mask |= 1 << int(pl.get("id", 0) if pl != null else 0)
	else:
		for P in Ps:
			if P.beam.on and beam_reaches(G, x, z, pad, P.beam):
				highest = maxi(highest, LIT)
				mask |= 1 << int(P.id)
	var p_owners := 0
	var m := mask
	while m:
		m &= m - 1
		p_owners += 1
	var level := BLAZING if highest >= LIT and (world_lit >= 2 or (world_lit >= 1 and glow)) else highest
	return {level = level, worldLit = world_lit, playerLit = p_owners > 0, highest = highest}


## Links need line of sight: a building between two lights stops them linking. Cached per pair of positions.
static func link_blocked(world, x0: float, z0: float, x1: float, z1: float) -> bool:
	if world == null or not GameData.DATA.chain.get("linkNeedsLOS", false):
		return false
	if not is_same(_los_world, world):
		_los.clear()
		_los_world = world
	var a := [x0, z0, x1, z1] if (x0 < x1 or (x0 == x1 and z0 < z1)) else [x1, z1, x0, z0]
	var k := "%.2f,%.2f,%.2f,%.2f" % a
	if not _los.has(k):
		if _los.size() > 60000:
			_los.clear()
		_los[k] = segment_blocked(world, x0, z0, x1, z1, true)
	return _los[k]


static func level_at(G: Dictionary, x: float, z: float, pad := 0.0) -> int:
	return sample(G, x, z, pad).level


## Level ignoring the player's glow and beam: "is this spot lit by the world?"
static func world_level_at(G: Dictionary, x: float, z: float) -> int:
	var highest := DARK
	var world_lit := 0
	for s in G.lights:
		if s.get("player", false):
			continue
		var d2: float = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z)
		if d2 <= s.lit * s.lit:
			highest = LIT
			world_lit += 1
		elif d2 <= s.dim * s.dim and highest < DIM:
			highest = DIM
	return BLAZING if highest >= LIT and world_lit >= 2 else highest
