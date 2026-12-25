class_name Stations
extends RefCounted
## rules/stations.js: REFILL STATIONS (v8). Light stops the drain, it doesn't heal. Real oil comes from stations: the
## Hearth and every anchored house (a saved house your chain has reached). Standing in a station's inner ring refills you
## fast from that station's own reservoir; the reservoir recovers slowly while nobody draws on it (v8.9: the Hearth's
## never runs dry, DATA.stations.hearth.endless). Numbers: DATA.stations.
## Line for line with the web build (tests/test_econ.gd). draw_stations runs every step: it draws from G.fx.rng.


static func _sq(v: float) -> float:
	return v * v


## (G.stats0 && G.stats0[k]) || 1
static func _stat0(G: Dictionary, k: String) -> Variant:
	var s0 = G.get("stats0")
	return JS.or_(s0.get(k) if JS.truthy(s0) else s0, 1.0)


## where a house's station sits: its doorstep, 1.6 m out from the door lantern toward the street (the anchor rings)
static func doorstep(h: Dictionary) -> Array:
	var ox: float = h.lightX - h.lanternX
	var oz: float = h.lightZ - h.lanternZ
	var ol: float = JS.or_(GMath.hypot(ox, oz), 1.0)
	return [h.lanternX + ox / ol * 1.6, h.lanternZ + oz / ol * 1.6]


## every live station this night: [{ kind, obj, x, z, r, res, cap }]
static func station_list(G: Dictionary) -> Array:
	var W = G.get("world")
	var S: Dictionary = GameData.DATA.stations
	var out: Array = []
	if not JS.truthy(W): return out
	var hold = _stat0(G, "stationHold")   # Wellspring (TEAM)
	# v8.9 the Hearth never runs dry: its reservoir is endless (always full; capacity only sizes its gauge)
	var H: Dictionary = W.hearth
	var endless := JS.flag(S.hearth, "endless")
	var hcap: float = S.hearth.capacity * (1.0 if endless else hold)
	if endless or not H.has("res"): H.res = hcap
	out.append({kind = "hearth", obj = H, x = H.x, z = H.z, r = S.hearth.ring, res = H.res, cap = hcap, id = 0.0, endless = endless})
	for h in W.houses:
		if h.state != "saved" or not JS.truthy(h.get("anchor")): continue
		if not h.has("res"): h.res = S.house.capacity
		var ds := doorstep(h)
		out.append({kind = "house", obj = h, x = ds[0], z = ds[1], r = S.house.ring, res = h.res, cap = S.house.capacity * hold, id = h.id})
	# the great beacon, once lit and while your chain reaches it: the stand's own station (at its hold spot)
	var B: Dictionary = W.beacon
	if B.progress > 0 and JS.truthy(B.get("connected")):
		if not B.has("res"): B.res = S.beacon.capacity
		out.append({kind = "beacon", obj = B, x = B.useX, z = B.useZ, r = S.beacon.ring, res = B.res, cap = S.beacon.capacity * hold, id = -1.0})
	# v8.2 the Keeper's Sanctuary: a temporary refill ring paid from their oil (does not recover)
	for q in JS.or_(G.get("sanct"), []):
		out.append({kind = "sanctuary", obj = q, x = q.x, z = q.z, r = GameData.DATA.abilities.sanctRadius, res = q.res, cap = q.cap, id = -100 - q.id, owner = q.owner})
	return out


## the station whose inner ring (x, z) stands in, or null
## (co-op: a Sanctuary is for teammates, not the Keeper who set it down)
static func station_at(G: Dictionary, x: float, z: float, P = null) -> Variant:
	var coop: bool = JS.truthy(G.get("players")) and G.players.size() > 1
	for s in station_list(G):
		if s.kind == "sanctuary" and coop and JS.truthy(P) and JS.same(s.owner, P.get("id")): continue
		if _sq(x - s.x) + _sq(z - s.z) <= s.r * s.r: return s
	return null


## draw oil from the station P stands in. Returns the oil moved (0 if none / dry / full).
static func draw_station(G: Dictionary, P: Dictionary, dt: float, max_oil: float) -> float:
	if G.get("fr") != null and JS.truthy(G.fr.get("holdOil")):   # First Round: the low-oil lesson
		P.station = null; P.stationDry = false; return 0.0
	var s = station_at(G, P.x, P.z, P)
	P.station = s.kind if s != null else null; P.stationDry = false
	if s == null: return 0.0
	var S: Dictionary = GameData.DATA.stations
	if s.res < S.minToUse:
		P.stationDry = true; return 0.0
	var want := maxf(0, max_oil - P.oil)
	if want <= 0.001: return 0.0
	var rate: float = GameData.DATA.abilities.sanctRate if s.kind == "sanctuary" else S.refillRate * JS.or_(S[s.kind].get("rateMul"), 1.0)
	var take := minf(minf(rate * dt, s.res), want)
	if not JS.flag(s, "endless"): s.obj.res = s.res - take
	s.obj.drawT = G.time
	G.stats.stationOil = JS.num(G.stats, "stationOil") + take
	# one "refill taken" per visit that actually moved oil
	if not JS.flag(P, "refilling"):
		P.refilling = true; G.stats.stationRefills = JS.num(G.stats, "stationRefills") + 1
	P.refillT = G.time
	return take


## host: reservoirs recover while nobody draws on them; a player who left the ring ends their visit
static func update_stations(G: Dictionary, dt: float) -> void:
	var S: Dictionary = GameData.DATA.stations
	for s in station_list(G):
		if s.kind == "sanctuary" or JS.flag(s, "endless"): continue
		var o: Dictionary = s.obj
		var rec: float = JS.num(S[s.kind], "recover") * _stat0(G, "stationRecover")
		if not (G.time - JS.nn(o.get("drawT"), -9.0) < 0.4): o.res = minf(s.cap, o.res + rec * dt)
	for P in (G.players if JS.truthy(G.get("players")) else [G.player]):
		if JS.flag(P, "refilling") and G.time - JS.nn(P.get("refillT"), -9.0) > 0.6: P.refilling = false


## the rings on the ground (every sim step, host and client): a faint track, the reservoir as a bright arc that empties
## clockwise, and while someone refills, sparks drawn from the station into them. Plus the Hearth's spare-lamp kindling.
static func draw_stations(G: Dictionary) -> void:
	var fx = G.fx
	var P: Dictionary = G.player
	var t: float = G.time
	for s in station_list(G):
		if _sq(s.x - P.x) + _sq(s.z - P.z) > 80 * 80: continue
		var f := maxf(0, minf(1, s.res / s.cap))
		var R: float = s.r
		var dry: bool = s.res < GameData.DATA.stations.minToUse
		var busy: bool = t - JS.nn(s.obj.get("drawT"), -9.0) < 0.3
		var p := 0.5 + 0.5 * sin(t * (9.0 if busy else 2.2) + s.id)
		fx.groundArc(s.x, s.z, R, 0, PI, 0.2, 0.16, 0.09, 0.03, 0.85, 28, 0.065)
		if f > 0.004:
			var half := PI * f
			fx.groundArc(s.x, s.z, R, half, half, 0.15 + 0.05 * p, 1, 0.72 + 0.15 * p, 0.3 + 0.2 * p, 0.95, maxf(1, GMath.js_round(28 * f)), 0.07)
		if dry: fx.groundArc(s.x, s.z, R + 0.25, t * 0.5, PI, 0.08, 0.37, 0.83, 0.77, 0.5 + 0.3 * p, 14, 0.07)
		# v8.9 endless (the Hearth): a bright bead of light runs round the full ring, so it never reads as a draining arc
		if JS.flag(s, "endless"): fx.groundArc(s.x, s.z, R, t * 0.9, 0.45, 0.17, 1, 0.95, 0.7, 0.85, 4, 0.075)
		# refilling: sparks drawn into whoever stands in the ring
		if busy:
			for Q in (G.players if JS.truthy(G.get("players")) else [G.player]):
				if _sq(Q.x - s.x) + _sq(Q.z - s.z) > R * R or fx.rng.next() > 0.7: continue
				var a: float = fx.rng.next() * PI * 2
				var sx: float = s.x + cos(a) * R
				var sz: float = s.z + sin(a) * R
				fx.glow.emit(sx, 0.2, sz, (Q.x - sx) * 1.6, 1.6, (Q.z - sz) * 1.6, 0.55, 1, 0.8, 0.4, 1, 0.16, 0.05, 0)
	_draw_gauges(G)
	# the Hearth kindling a spare lamp: a small arc filling round the brazier (the tester's "progress bar at the hearth")
	var W = G.get("world")
	var k := JS.num(G, "hearthLampT")
	if JS.truthy(W) and k > 0 and G.phase == "walk":
		var f := minf(1, k / GameData.DATA.hearth.spareLampEvery)
		var half := PI * f
		fx.groundArc(W.hearth.x, W.hearth.z, 2.2, half, half, 0.1, 1, 0.95, 0.75, 0.9, maxf(1, GMath.js_round(18 * f)), 0.075)


## v8.8 HOW MUCH OIL IS LEFT: an upright gauge at every Hearth / anchored house / beacon station near you, readable from
## down the street. One cell per DATA.stations.gaugeCell oil (a house's 100 = 5 cells): bright amber = full cells, the
## top one fills partly; dark = spent. Dry: the empty cells glow teal. Camera-facing ribbons via G.fx (visual only).
static func _gauge_spot(s: Dictionary) -> Array:
	var W: Dictionary = s.obj
	if s.kind == "house":
		# beside the door, on the street side of the door lantern (where you stand to refill)
		var ox: float = W.lightX - W.lanternX
		var oz: float = W.lightZ - W.lanternZ
		var ol: float = JS.or_(GMath.hypot(ox, oz), 1.0)
		return [W.lanternX + ox / ol * 0.55, W.lanternZ + oz / ol * 0.55, 0.75, 2.25]
	if s.kind == "hearth": return [s.x, s.z, 5.0, 7.4]          # above the brazier's flame
	return [s.x, s.z, 2.6, 4.0]                                     # the beacon's hold spot


static func _draw_gauges(G: Dictionary) -> void:
	var fx = G.fx
	var P: Dictionary = G.player
	var S: Dictionary = GameData.DATA.stations
	var R2: float = S.gaugeRange * S.gaugeRange
	var t: float = G.time
	for s in station_list(G):
		if s.kind == "sanctuary" or _sq(s.x - P.x) + _sq(s.z - P.z) > R2: continue
		var sp := _gauge_spot(s)
		var x: float = sp[0]
		var z: float = sp[1]
		var y0: float = sp[2]
		var y1: float = sp[3]
		if JS.flag(s, "endless"):
			_draw_endless_gauge(G, s, x, z, y0, y1); continue
		var cells := maxf(2, GMath.js_round(s.cap / S.gaugeCell))
		var left: float = maxf(0, s.res) / s.cap * cells
		var dry: bool = s.res < S.minToUse
		var busy: bool = t - JS.nn(s.obj.get("drawT"), -9.0) < 0.3
		var h := (y1 - y0) / cells
		var gap := minf(0.06, h * 0.18)
		# a dark backing post so it reads against a lit wall
		fx.dashLine(x, y0 - 0.06, z, x, y1 + 0.06, z, 0.32, 0.05, 0.035, 0.02, 0.85, 50, 0, false)
		for i in int(ceil(cells)):
			var a := y0 + i * h + gap / 2
			var b := y0 + (i + 1) * h - gap / 2
			var f := maxf(0, minf(1, left - i))
			if f < 1: fx.dashLine(x, a, z, x, b, z, 0.21, 0.25 if dry else 0.3, 0.75 if dry else 0.2, 0.7 if dry else 0.1, (0.45 + 0.3 * sin(t * 4)) if dry else 0.75, 50, 0, false)
			if f > 0.02:
				var glow := (0.5 + 0.5 * sin(t * 14)) if busy and i == ceil(left) - 1 else 0.0
				fx.dashLine(x, a, z, x, a + (b - a) * f, z, 0.21, 1, 0.72 + 0.2 * glow, 0.28 + 0.4 * glow, 0.95, 50, 0, false)


## v8.9 the Hearth's oil never runs out: one unbroken gold column (no cells) with light flowing up it, crowned by an
## infinity loop that turns to face you. Visual only.
static func _draw_endless_gauge(G: Dictionary, s: Dictionary, x: float, z: float, y0: float, y1: float) -> void:
	var fx = G.fx
	var P: Dictionary = G.player
	var t: float = G.time
	var busy: bool = t - JS.nn(s.obj.get("drawT"), -9.0) < 0.3
	fx.dashLine(x, y0 - 0.06, z, x, y1 + 0.06, z, 0.32, 0.05, 0.035, 0.02, 0.85, 50, 0, false)
	fx.dashLine(x, y0, z, x, y1, z, 0.21, 1, 0.74, 0.3, 0.95, 50, 0, false)
	# flowing light: short bright dashes scrolling upward (faster while someone draws on it)
	fx.dashLine(x, y0, z, x, y1, z, 0.13, 1, 0.97, 0.78, 0.9, 0.18, t * (3.2 if busy else 1.1), false)
	# the infinity loop, in the vertical plane facing the local player
	var ux: float = P.z - z
	var uz: float = -(P.x - x)
	var ul: float = JS.or_(GMath.hypot(ux, uz), 1.0)
	ux /= ul; uz /= ul
	var cy := y1 + 0.55
	var A := 0.5
	var n := 28
	var px := 0.0
	var py := 0.0
	for i in n + 1:
		var a := (float(i) / n) * PI * 2
		var d := 1 + pow(sin(a), 2)
		var lx := A * cos(a) / d
		var ly := A * sin(a) * cos(a) / d
		if i > 0: fx.dashLine(x + ux * px, cy + py, z + uz * px, x + ux * lx, cy + ly, z + uz * lx, 0.09, 1, 0.85, 0.45, 0.95, 50, 0, false)
		px = lx; py = ly


## QA hook: every station with its reservoir
static func station_info(G: Dictionary) -> Array:
	return station_list(G).map(func(s): return {kind = s.kind, id = s.id, x = JS.fixed(s.x, 2), z = JS.fixed(s.z, 2), r = s.r, res = JS.fixed(s.res, 1), cap = s.cap,
		busy = G.time - JS.nn(s.obj.get("drawT"), -9.0) < 0.3})
