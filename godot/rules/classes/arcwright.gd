class_name Arcwright
extends RefCounted
## rules/classes/arcwright.js: the Arc-wright (the fighter): Flash, Overcharge, Shutter, plus do_flash / free_flash
## (Cold Brass III) and open_shutter (used by index.gd for the second press and the timer). Assembled into the ability
## table by Classes (index.gd). Line for line with the web build.


static func _A() -> Dictionary:
	return GameData.DATA.abilities


static func flash(G: Dictionary, P: Dictionary, l) -> Variant:
	do_flash(G, P, l)
	return null


static func overcharge(G: Dictionary, P: Dictionary, l) -> Variant:
	P.overT = G.time + _A().overTime
	P.overMul = Cards.num("overcharge", "mult", l)
	P.heat = 0.0
	P.lock = 0.0
	if G.audio.has_method("overcharge"): G.audio.overcharge()
	Classes.fx_event(G, "sparks", P.x, 1.3, P.z, 16.0, false, 3.0)
	return null


static func shutter(G: Dictionary, P: Dictionary, l) -> Variant:
	P.shutT = G.time + Cards.num("shutter", "time", l)
	P.shutX = P.x
	P.shutZ = P.z
	P.beamOn = false
	P.beam.on = false
	# Murk that were after you lose you (watchers forget, lunges miss the spot)
	for e in G.enemies:
		if not JS.truthy(e.dead) and (JS.same(e.state, "watch") or JS.same(e.state, "scatter")):
			e.state = "approach"
	if G.audio.has_method("shutter"): G.audio.shutter()
	Classes.fx_event(G, "puff", P.x, 1.2, P.z, 6.0, 1.0, true, 0.6)
	return null


## Flash: a burst of light around you. Murk knocked back and burned, watchers scatter.
static func do_flash(G: Dictionary, P: Dictionary, l) -> void:
	var R = Cards.num("flash", "radius", l)
	var dmg = Cards.num("flash", "dmg", l)
	for e in G.enemies:
		if JS.truthy(e.dead):
			continue
		var dx: float = e.x - P.x
		var dz: float = e.z - P.z
		var d: float = JS.or_(GMath.hypot(dx, dz), 0.01)
		if d > R + e.D.radius:
			continue
		e.lastBeam = P.beam
		G.damageEnemy.call(e, dmg * (0.5 if JS.same(e.type, "lampEater") else 1.0), "flash")
		e.px += dx / d * _A().flashPush / e.D.mass
		e.pz += dz / d * _A().flashPush / e.D.mass
		if JS.same(e.state, "watch"):
			e.state = "scatter"
			e.scatterEnd = e.t + GameData.DATA.watchers.scatterTime
		if JS.same(e.state, "tell") or JS.same(e.state, "windup"):
			e.state = "approach"
			e.cd = maxf(JS.num(e, "cd"), 1.0)
	if G.audio.has_method("flash"): G.audio.playAt("flash", P.x, P.z, P.x, P.z)
	Classes.fx_event(G, "flashOut", P.x, P.z, R)
	Classes.fx_event(G, "addShake", 0.3)
	G.stats.flashes = JS.num(G.stats, "flashes") + 1


## Cold Brass III: overheating sets off a free Flash (at your Flash level, or level 1)
static func free_flash(G: Dictionary, P: Dictionary) -> void:
	do_flash(G, P, maxf(1.0, float(Cards.lv(P, "flash"))))


static func open_shutter(G: Dictionary, P: Dictionary) -> void:
	P.shutT = 0.0
	P.shutBonusUntil = G.time + _A().shutBonusTime + 0.5
	if G.audio.has_method("unshutter"): G.audio.unshutter()
	Classes.fx_event(G, "sparks", P.x, 1.3, P.z, 10.0, true, 2.0)
