class_name Snuffer
extends RefCounted
## rules/enemies/snuffer.js. The Snuffer: goes for the link in your chain whose loss would cut off the most lights,
## stands at it and snuffs it (a lamp, a street lamp or a dark house). Called from Enemies.update_enemies with the
## steering state `sv` ({tx, tz, speed, want} in/out); returns true when the Snuffer died this frame.


# Snuffers go for the link in your chain whose loss would cut off the most lights (chain.js cutValue),
# then the nearest lamp, then a dark house.
# v8.8 (the stuck Snuffer): distance is the WALKING distance (one BFS from the Snuffer), not the straight line, and the
# light it already goes for gets a bonus (D.keepTarget).
static func _snuffer_target(G: Dictionary, e: Dictionary) -> Variant:
	var DATA: Dictionary = GameData.DATA
	var D: Dictionary = e.D
	var R2: float = D.seekRange * D.seekRange
	# the taught cut (night 1 tutorial): this one goes for the lamp it was sent at
	if JS.truthy(e.get("scripted")):
		var l: Dictionary = e.scripted
		if not JS.same(l.get("lit"), false) and (l.get("kind") != "planted" or JS.has(G.lamps, l)):
			return {obj = l, x = l.x, z = l.z, kind = "lamp" if l.get("kind") == "planted" else "street"}
		e.scripted = null
	# v8.7 a Decoy Lamp within decoySnuffers m comes first
	var dc = Tinkerer.nearest_decoy(G, e.x, e.z, DATA.abilities.decoySnuffers)
	if JS.truthy(dc): return {obj = dc, x = dc.x, z = dc.z, kind = "decoy"}
	var nav = G.world.get("nav")
	var tg = e.get("target")
	var cur = tg.obj if JS.truthy(tg) else tg
	var dist = Nav.bfs(nav, [Nav.nearest_walkable(nav, e.x, e.z)], int(ceil(D.seekRange * 2))) if JS.truthy(nav) else null
	# `consider` (a JS closure that writes best / bs): the state travels in a Dictionary
	var S := {e = e, D = D, R2 = R2, nav = nav, dist = dist, cur = cur, best = null, bs = -INF}
	for l in G.lamps:
		if JS.truthy(l.get("lit")): _consider(S, l, l.x, l.z, "lamp", JS.num(l, "cutValue") + (0.5 if JS.flag(l, "connected") else 0.0))
	for l in G.world.streetLamps:
		if JS.truthy(l.get("lit")): _consider(S, l, l.x, l.z, "street", JS.num(l, "cutValue") + (0.5 if JS.flag(l, "connected") else 0.0))
	for h in G.world.houses:
		if h.state == "dark": _consider(S, h, h.x, h.z, "house", 0.0)
	return S.best


static func _consider(S: Dictionary, obj: Dictionary, x: float, z: float, kind: String, value: float):
	var e: Dictionary = S.e
	var d2: float = (x - e.x) * (x - e.x) + (z - e.z) * (z - e.z)
	if d2 > S.R2: return
	var dw := sqrt(d2)
	if S.dist != null:
		var c: int = S.dist[Nav.nearest_walkable(S.nav, x, z)]
		if c == 65535: return   # can't walk there: skip
		dw = maxf(dw, c)
	var s: float = value * 10 - dw * 0.15 + (S.D.keepTarget if JS.same(obj, S.cur) else 0.0)
	if s > S.bs:
		S.bs = s; S.best = {obj = obj, x = x, z = z, kind = kind}


static func update_snuffer(G: Dictionary, e: Dictionary, sv: Dictionary) -> bool:
	var DATA: Dictionary = GameData.DATA
	var P: Dictionary = sv.P
	var D: Dictionary = sv.D
	var dt: float = sv.dt
	var dP: float = sv.dP
	e.retarget -= dt
	var T = e.get("target")
	if e.retarget <= 0 or not JS.truthy(T) or (T.kind != "house" and not JS.truthy(T.obj.get("lit"))) or (T.kind == "house" and T.obj.state != "dark"):
		# (v6 fix: only a NEW target resets the snuff progress; v5 reset it on every 1.2 s re-pick, so a 2.4 s snuff never landed)
		var was = T.obj if JS.truthy(T) else T
		var nt = _snuffer_target(G, e)
		e.target = nt; e.retarget = 1.2
		if not JS.truthy(nt) or not JS.same(nt.obj, was):
			e.snuffT = 0.0; e.announced = false
	if JS.truthy(e.target):
		sv.tx = e.target.x; sv.tz = e.target.z
		var dT := GMath.hypot(sv.tx - e.x, sv.tz - e.z)
		# tether: a thin teal line from its snuffer bell to the light it is going for
		if e.rise >= 1 and dP < 45:
			var o: Dictionary = e.target.obj
			var k: String = e.target.kind
			var ex: float = float(JS.nn(o.get("lanternX"), o.x)) if k == "house" else o.x
			var ez: float = float(JS.nn(o.get("lanternZ"), o.z)) if k == "house" else o.z
			var ey := 3.4 if k == "street" else 2.4
			var close := dT < 1.4
			var pulse: float = 0.5 + 0.5 * sin(G.time * 14) if close else 0.0
			var s := sin(e.yaw)
			var c := cos(e.yaw)
			G.fx.dashLine(e.x + c * 0.6 + s * 0.3, 3.0, e.z - s * 0.6 + c * 0.3, ex, ey, ez, 0.13 if close else 0.09,
				0.55, 1, 0.95, 0.65 + 0.35 * pulse if close else 0.7, 0.45, -G.time * 3, false)
			if close:
				var need: float = (D.snuffTimeHouse * float(Cards.snuff_slow(G, "house"))) if k == "house" else (D.snuffTimeLamp * float(Cards.snuff_slow(G)))
				var f := minf(1, e.snuffT / need)
				# snuff progress: a teal ring closing around the light's foot
				G.fx.groundArc(ex, ez, 1.1, 0, PI * f, 0.12, 0.4, 0.95, 0.9, 0.85, maxf(1, GMath.js_round(12 * f)))
		if dT < 1.4 and e.target.kind == "decoy":
			sv.want = false
			if e.rise >= 1: e.target.obj.snuffing = true
		elif dT < 1.4 and JS.truthy(e.get("hold")): sv.want = false   # First Round (v8.14): it waits at the lamp while the player looks away
		elif dT < 1.4:
			sv.want = false
			e.snuffT += dt
			# Ward Coils (TEAM): a lamp an Arc-wright beamed lately shocks the Snuffer at it
			if e.target.kind != "house" and Enemies._gt(e.target.obj, "wardT", G.time):
				var wd: float = float(JS.or_(Cards.tnum(G, "ward_coils", "dps"), 0.0))
				if JS.truthy(wd):
					Enemies.damage_enemy(G, e, wd * dt, "ward")
					if G.fx.rng.next() < dt * 10: G.fx.dashLine(e.target.obj.x, 2.4, e.target.obj.z, e.x, 1.6, e.z, 0.06, 0.7, 0.9, 1, 0.9, 0.3, 0, false)
					if e.dead: return true
			if e.target.kind != "house": Enemies.mark_snuff(G, e.id, e.target.obj.x, e.target.obj.z, minf(1, e.snuffT / (D.snuffTimeLamp * float(Cards.snuff_slow(G)))))
			else: Enemies.mark_snuff(G, e.id, float(JS.nn(e.target.obj.get("lanternX"), e.target.obj.x)), float(JS.nn(e.target.obj.get("lanternZ"), e.target.obj.z)), minf(1, e.snuffT / (D.snuffTimeHouse * float(Cards.snuff_slow(G, "house")))))
			if e.snuffT > 0.3 and not JS.flag(e, "announced"):
				e.announced = true
				if dP < 35:
					G.ui.hint(DATA.hints.snuffer, "snuffer", true); if G.get("fr") == null and G.ui.has_method("story"): G.ui.story("snuffer")
					G.audio.playAt("snufferHiss", e.x, e.z)
				else: G.ui.toast("A house is going dark: see the map" if e.target.kind == "house" else "A lamp is going out: see the map", "bad")
				G.audio.playAt("telegraph", e.x, e.z, "snuffer", ((D.snuffTimeHouse * float(Cards.snuff_slow(G, "house"))) if e.target.kind == "house" else (D.snuffTimeLamp * float(Cards.snuff_slow(G)))) - 0.3)
			if G.fx.rng.next() < dt * 12: G.fx.puff(sv.tx, 1 + G.fx.rng.next() * 2, sv.tz, 1, 1, true, 1.4)
			var need: float = (D.snuffTimeHouse * float(Cards.snuff_slow(G, "house"))) if e.target.kind == "house" else (D.snuffTimeLamp * float(Cards.snuff_slow(G)))
			if e.snuffT >= need:
				var t: Dictionary = e.target
				# Long Thread III: each light survives one Snuffer per night (it frays instead)
				if t.kind != "house" and not JS.flag(t.obj, "frayed") and float(Cards.tlv(G, "long_thread")) >= 3:
					t.obj.frayed = true; G.fx.sparks(t.obj.x, 2.6, t.obj.z, 10, true, 2); G.ui.toast("Long Thread: the lamp frayed but held", "good")
				elif t.kind == "lamp": Lamps.remove_lamp(G, t.obj)
				elif t.kind == "street": Lamps.snuff_street_lamp(G, t.obj)
				else: Houses.lose_house(G, t.obj, "snuffer")
				if JS.truthy(e.get("scripted")):
					e.scripted = null
					if JS.truthy(G.get("tut")): G.tut.cutDone = true
				e.target = null; e.snuffT = 0.0; e.announced = false
		else:
			e.snuffT = 0.0; e.announced = false
	else:
		# nothing to snuff: lurk near you
		# (v8.8: on walkable ground, so it doesn't press against a wall when the circle passes through a building)
		var ang: float = e.seed * 6.28 + e.t * 0.3
		var nav = G.world.get("nav")
		sv.tx = P.x + cos(ang) * 7; sv.tz = P.z + sin(ang) * 7
		if JS.truthy(nav):
			var c := Nav.nearest_walkable(nav, sv.tx, sv.tz)
			sv.tx = Nav.cell_x(nav, c); sv.tz = Nav.cell_z(nav, c)
	return false
