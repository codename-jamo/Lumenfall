class_name Keeper
extends RefCounted
## rules/classes/keeper.js: the Keeper (the medic): Oil Flask, Mend, Sanctuary, and their helpers (pouring oil,
## finding the teammate / cut-off light you aim at). Assembled into the ability table by Classes; each returns a
## reason string to refuse, or null. Line for line with the web build.


static func _A() -> Dictionary:
	return GameData.DATA.abilities


static func oil_flask(G: Dictionary, P: Dictionary, l) -> Variant:
	var amt = Cards.num("oil_flask", "amount", l)
	if G.players.size() < 2:
		# solo: a flask you drink, refilled at stations
		if float(JS.nn(P.get("flask"), 1.0)) <= 0:
			return "Your flask is empty: refill it at a station"
		if P.oil >= P.stats0.maxOil - 1:
			return "Your oil is full"
		P.flask = 0.0
		P.oil = minf(P.stats0.maxOil, P.oil + amt)
		if G.audio.has_method("oilFlask"): G.audio.oilFlask()
		if G.ui.has_method("pulseOil"): G.ui.pulseOil()
		Classes.fx_event(G, "sparks", P.x, 1.2, P.z, 12.0, true, 2.0)
		return null
	var T = _teammate_in_front(G, P, _A().flaskRange, _A().flaskCone)
	if not JS.truthy(T):
		return "Look at a teammate within 6 m to pour"
	var cost = amt / 2.0
	if P.oil < cost + 5:
		return "Pouring costs you %s oil" % JS.str(cost)
	P.oil -= cost
	_pour(G, T, amt)
	if l >= 3:
		for O in G.players:
			if not JS.same(O, T) and not JS.same(O, P) and JS.same(O.state, "up") and GMath.hypot(O.x - T.x, O.z - T.z) < 4:
				_pour(G, O, amt / 2.0)
	if G.audio.has_method("oilFlask"): G.audio.oilFlask()
	Classes.fx_event(G, "sparks", T.x, 1.2, T.z, 16.0, true, 3.0)
	if G.ui.has_method("oilSpent"): G.ui.oilSpent(cost)
	return null


static func mend(G: Dictionary, P: Dictionary, l) -> Variant:
	var t = _mend_target(G, P)
	if not JS.truthy(t):
		return "Aim at a cut-off or dim-only lamp within 10 m"
	var extra = Cards.num("mend", "extra", l)
	var do_one := func(o: Dictionary) -> void:
		if JS.flag(o, "dimOnly"):
			Lamps.restore_street_lamp(G, o)
			return
		o.gutterT = maxf(-extra, JS.num(o, "gutterT") - extra)   # negative = extra seconds before it starts guttering
		o.flareAt = G.time
		Classes.fx_event(G, "sparks", o.x, 2.8, o.z, 14.0, true, 2.0)
	do_one.call(t)
	if l >= 3:
		for o in _cut_lights(G):
			if not JS.same(o, t) and GMath.hypot(o.x - t.x, o.z - t.z) < 6:
				do_one.call(o)
	if G.audio.has_method("mend"): G.audio.playAt("mend", t.x, t.z, t.x, t.z)
	Classes.fx_event(G, "ring", t.x, t.z, 1.6, 1.0, 0.85, 0.5)
	G.stats.mends = JS.num(G.stats, "mends") + 1
	return null


static func sanctuary(G: Dictionary, P: Dictionary, l) -> Variant:
	var cost = Cards.num("sanctuary", "cost", l)
	var pool = Cards.num("sanctuary", "pool", l)
	if P.oil < cost + 10:
		return "Sanctuary costs %s oil" % JS.str(cost)
	var xz := Classes.aim_point(G, P, 4.0)
	var x: float = xz[0]
	var z: float = xz[1]
	P.oil -= cost
	G.sanct = JS.or_(G.get("sanct"), [])
	G.sanctSeq = JS.num(G, "sanctSeq") + 1
	G.sanct.append({id = G.sanctSeq, x = x, z = z, res = pool, cap = pool, owner = JS.or_(P.get("id"), 0.0), until = G.time + (_A().sanctTimeL3 if l >= 3 else _A().sanctTime)})
	if G.audio.has_method("sanctuary"): G.audio.playAt("sanctuary", x, z, x, z)
	Classes.fx_event(G, "ring", x, z, _A().sanctRadius, 1.0, 0.75, 0.45)
	if G.ui.has_method("oilSpent"): G.ui.oilSpent(cost)
	return null


static func _pour(G: Dictionary, T: Dictionary, amt) -> void:
	T.oil = minf(T.stats0.maxOil, T.oil + amt)
	G.withCtx.call(T, func():
		if G.ui.has_method("pulseOil"): G.ui.pulseOil()
		G.ui.toast("Oil poured: +%s" % JS.str(GMath.js_round(amt)), "good"))


static func _teammate_in_front(G: Dictionary, P: Dictionary, range_: float, cone: float) -> Variant:
	var fx := -sin(float(P.yaw))
	var fz := -cos(float(P.yaw))
	var best = null
	var bs := -INF
	for O in G.players:
		if JS.same(O, P) or not JS.same(O.state, "up"):
			continue
		var dx: float = O.x - P.x
		var dz: float = O.z - P.z
		var d := GMath.hypot(dx, dz)
		if d > range_:
			continue
		var c := 1.0 if d < 0.01 else (dx * fx + dz * fz) / d
		if c < cone and d > 2.5:
			continue
		var s := c * 2 - d / range_
		if s > bs:
			bs = s
			best = O
	return best


static func _cut_lights(G: Dictionary) -> Array:
	var out: Array = []
	for l in G.world.streetLamps:
		if JS.flag(l, "lit") and (JS.same(l.get("connected"), false) or JS.flag(l, "dimOnly")):
			out.append(l)
	for l in G.lamps:
		if JS.flag(l, "lit") and JS.same(l.get("connected"), false):
			out.append(l)
	return out


static func _mend_target(G: Dictionary, P: Dictionary) -> Variant:
	var fx := -sin(float(P.yaw))
	var fz := -cos(float(P.yaw))
	var cos_max := cos(_A().mendCone * PI / 180)
	var R: float = _A().mendRange
	var best = null
	var bs := INF
	for o in _cut_lights(G):
		var dx: float = o.x - P.x
		var dz: float = o.z - P.z
		var d := GMath.hypot(dx, dz)
		if d > R:
			continue
		var c := 1.0 if d < 0.5 else (dx * fx + dz * fz) / d
		if c < cos_max and d > 2:
			continue
		var s := d * (2 - c)
		if s < bs:
			bs = s
			best = o
	return best
