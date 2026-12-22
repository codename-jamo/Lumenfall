class_name Lamplighter
extends RefCounted
## rules/classes/lamplighter.js: the Lamplighter (the builder): Flare, Bridge Lamp, Bell. Assembled into the ability
## table by Classes (flares and bells burn out in Classes.update_abilities; a flare's light is Classes.flare_lights).
## Each returns a reason to refuse, or null. Line for line with the web build.


static func _A() -> Dictionary:
	return GameData.DATA.abilities


static func flare(G: Dictionary, P: Dictionary, l) -> Variant:
	var xz := Classes.aim_point(G, P, _A().aimRange)
	var x: float = xz[0]
	var z: float = xz[1]
	G.flares = JS.or_(G.get("flares"), [])
	G.flareSeq = JS.num(G, "flareSeq") + 1
	G.flares.append({id = G.flareSeq, x = x, z = z, until = G.time + Cards.num("flare", "time", l), owner = JS.or_(P.get("id"), 0.0), lit = true, kind = "flare", t0 = G.time})
	if G.audio.has_method("flare"): G.audio.playAt("flare", x, z, x, z)
	Classes.fx_event(G, "sparks", x, 0.6, z, 30.0, true, 5.0)
	G.stats.flares = JS.num(G.stats, "flares") + 1
	return null


static func bridge_lamp(G: Dictionary, P: Dictionary, l) -> Variant:
	if P.lamps <= 0:
		return "No lamp charges to throw"
	var xz := Classes.aim_point(G, P, Cards.num("bridge_lamp", "range", l))
	var x: float = xz[0]
	var z: float = xz[1]
	if GMath.hypot(x - P.x, z - P.z) < 2:
		return "Aim further out to throw a lamp"
	var lxz := World.clamp_walkable(G.world, x, z, 0.5)
	var lamp: Dictionary = Lamps.plant_lamp(G, lxz[0], lxz[1], P.lampType, JS.or_(P.get("id"), 0.0))
	lamp.linkBonus = Cards.num("bridge_lamp", "link", l)
	lamp.thrown = true
	P.lamps -= 1
	if G.audio.has_method("throwWhoosh"): G.audio.throwWhoosh()
	return null


static func bell(G: Dictionary, P: Dictionary, l) -> Variant:
	var xz := Classes.aim_point(G, P, _A().aimRange)
	var x: float = xz[0]
	var z: float = xz[1]
	var R = Cards.num("bell", "radius", l)
	var T = Cards.num("bell", "time", l)
	var n := 0.0
	for e in G.enemies:
		if JS.truthy(e.dead) or JS.same(e.type, "lampEater") or GMath.hypot(e.x - x, e.z - z) > R:
			continue
		e.pullUntil = G.time + T
		e.pullX = x
		e.pullZ = z
		e.pullStun = l >= 3
		e.stunned = false
		n += 1
	G.bells = JS.or_(G.get("bells"), [])
	G.bells.append({x = x, z = z, until = G.time + T})
	if G.audio.has_method("bellAbility"): G.audio.playAt("bellAbility", x, z, x, z)
	Classes.fx_event(G, "ring", x, z, 2.2, 1.0, 0.82, 0.4)
	G.stats.bellPulled = JS.num(G.stats, "bellPulled") + n
	return null
