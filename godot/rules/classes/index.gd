class_name Classes
extends RefCounted
## rules/classes/index.js (v8.2 ABILITIES): the shared runner; each class's kit is in its own file (keeper.gd,
## lamplighter.gd, arcwright.gd, tinkerer.gd): two slots (Q / F). Slot 1 = the class's starting ability, slot 2 =
## whichever other class ability you picked (Cards.ability_slots). All numbers: DATA.cards (per level) and
## DATA.abilities. Host-authoritative: a client sends {k:'ab', s}; the host runs use_ability inside that player's
## context (G.withCtx). Line for line with the web build.


static func _A() -> Dictionary:
	return GameData.DATA.abilities


# a world effect everyone sees (the host draws it, clients get it in the next snapshot)
const FX_OK := {"burst": true, "sparks": true, "puff": true, "addShake": true, "ring": true, "flashOut": true, "spring": true}


static func fx_event(G: Dictionary, kind: String, ...args: Array) -> void:
	play_fx(G, kind, args)
	if JS.same(G.get("netRole"), "host") and JS.truthy(G.get("netEvent")):
		G.netEvent.call(["fx", kind] + args)


static func play_fx(G: Dictionary, kind: String, args: Array) -> void:
	if not FX_OK.has(kind):
		return
	var fx = G.fx
	if kind == "spring":
		Lamps.spring_puff_fx(G, {x = args[0], z = args[1], litR = args[2]})
		return
	if kind == "ring":
		var x = args[0]
		var z = args[1]
		var r = args[2]
		var cr = args[3]
		var cg = args[4]
		var cb = args[5]
		for i in 3:
			fx.groundArc(x, z, r * (0.7 + i * 0.15), 0.0, PI, 0.18, cr, cg, cb, 0.9 - i * 0.25, 28.0, 0.08)
		fx.sparks(x, 1.0, z, 14, true, 4.0)
		return
	if kind == "flashOut":
		var x = args[0]
		var z = args[1]
		var r = args[2]
		fx.burst(x, z, r)
		fx.sparks(x, 1.2, z, 40, true, 7.0)
		for i in 24:
			var a := float(i) / 24.0 * PI * 2.0
			fx.glow.emit(x, 1.1, z, cos(a) * r * 2.2, 0.4, sin(a) * r * 2.2, 0.4, 0.8, 0.93, 1.0, 1.0, 0.6, 0.1, 0.0)
		if G.ui.has_method("flash") and GMath.hypot(G.player.x - x, G.player.z - z) < r + 4:
			G.ui.flash(0.35)
		return
	if fx.has_method(kind):
		fx.callv(kind, args)


## where you aim on the ground: along your look, up to range_ m, stopping short of walls
static func aim_point(G: Dictionary, P: Dictionary, range_: float) -> Array:
	var fx := -sin(float(P.yaw))
	var fz := -cos(float(P.yaw))
	var eye: float = GameData.DATA.player.eyeHeight
	var d := range_
	if P.pitch < -0.04:
		d = minf(range_, eye / tan(-float(P.pitch)))
	d = maxf(1.5, d)
	var W = G.world
	var x: float = P.x
	var z: float = P.z
	var s := 0.5
	while s <= d + 1e-6:
		var nx: float = P.x + fx * s
		var nz: float = P.z + fz * s
		if not World.walkable_at(W, nx, nz, 0.35) or Light.segment_blocked(W, P.x, P.z, nx, nz):
			break
		x = nx
		z = nz
		s += 0.5
	return [x, z]


static func _cd_left(G: Dictionary, P: Dictionary, id) -> float:
	return maxf(0.0, JS.num(JS.or_(P.get("cd"), {}), id) - G.time)


static func cooldowns(G: Dictionary, P: Dictionary) -> Array:
	var out: Array = []
	var slots: Array = Cards.ability_slots(P)
	for i in slots.size():
		var id = slots[i]
		if JS.truthy(id):
			var mx = JS.or_(JS.or_(JS.or_(P.get("cdMax"), {}).get(id), Cards.num(id, "cd", maxf(1.0, float(Cards.lv(P, id))))), 0.0)
			out.append({"slot": float(i), "id": id, "name": Cards.CARD[id].name, "level": Cards.lv(P, id), "left": JS.fixed(_cd_left(G, P, id), 2),
				"max": mx, "ready": _cd_left(G, P, id) <= 0, "active": _active_of(G, P, id)})
		else:
			out.append(null)
	return out


# JS `P.k > t` where P.k may be undefined (false then)
static func _after(P: Dictionary, k: String, t: float) -> bool:
	var v = P.get(k)
	return v != null and float(v) > t


static func _active_of(G: Dictionary, P: Dictionary, id) -> bool:
	if JS.same(id, "overcharge"):
		return _after(P, "overT", G.time)
	if JS.same(id, "shutter"):
		return _after(P, "shutT", G.time)
	if JS.same(id, "oil_flask") and G.players.size() < 2:
		return float(JS.nn(P.get("flask"), 1.0)) > 0
	return false


## Use the ability in slot (0 / 1). Returns { ok, why }.
static func use_ability(G: Dictionary, P: Dictionary, slot) -> Dictionary:
	var id = Cards.ability_slots(P)[slot]
	var deny := func(why):
		if G.audio.has_method("abilityDenied"): G.audio.abilityDenied()
		if JS.truthy(why): G.ui.toast(why, "bad")
		return {ok = false, why = why}
	if not JS.truthy(id):
		return deny.call("No ability on F yet: take one from your cards" if JS.same(slot, 1) else null)
	if not JS.same(P.state, "up") or not JS.truthy(P.alive):
		return {ok = false, why = "down"}
	if not (G.phase in ["walk", "stand", "boss", "bossIntro"]):
		return {ok = false, why = "phase"}
	if _cd_left(G, P, id) > 0:
		if G.audio.has_method("abilityDenied"): G.audio.abilityDenied()
		return {ok = false, why = "cooldown"}
	if JS.num(P, "gcd") > G.time:
		return {ok = false, why = "gcd"}
	# a second press of Shutter opens the lantern early
	if JS.same(id, "shutter") and _after(P, "shutT", G.time):
		Arcwright.open_shutter(G, P)
		return {ok = true, why = "opened"}
	var l := maxf(1.0, float(Cards.lv(P, id)))
	var why = FN[id].call(G, P, l)
	if JS.truthy(why):
		return deny.call(why)
	var cd = JS.or_(Cards.num(id, "cd", l), 10.0)
	if JS.same(id, "snap_trap") or JS.same(id, "decoy_lamp"):
		cd *= JS.or_(Cards.pnum(P, "spare_springs", "cdcut"), 1.0)   # Spare Springs
	P.cd = JS.or_(P.get("cd"), {})
	P.cdMax = JS.or_(P.get("cdMax"), {})
	P.cd[id] = G.time + cd
	P.cdMax[id] = cd
	P.gcd = G.time + _A().globalCd
	P.abUsed = JS.num(P, "abUsed") + 1
	G.stats.abilities = JS.or_(G.stats.get("abilities"), {})
	G.stats.abilities[id] = JS.num(G.stats.abilities, id) + 1
	return {ok = true}


# ---- the twelve abilities, one module per class (same key order as ever). Each returns a reason string to refuse
# (no cooldown spent), or null.
static var FN: Dictionary


static func _static_init() -> void:
	FN = {
		# KEEPER (keeper.gd)
		oil_flask = Keeper.oil_flask, mend = Keeper.mend, sanctuary = Keeper.sanctuary,
		# LAMPLIGHTER (lamplighter.gd)
		flare = Lamplighter.flare, bridge_lamp = Lamplighter.bridge_lamp, bell = Lamplighter.bell,
		# ARC-WRIGHT (arcwright.gd)
		flash = Arcwright.flash, overcharge = Arcwright.overcharge, shutter = Arcwright.shutter,
		# TINKERER (tinkerer.gd)
		snap_trap = Tinkerer.snap_trap, splice = Tinkerer.splice, decoy_lamp = Tinkerer.decoy_lamp,
	}


# Flash and Shutter live in arcwright.gd (free_flash is re-exported for main.js / game.gd)
static func do_flash(G: Dictionary, P: Dictionary, l) -> Variant:
	Arcwright.do_flash(G, P, l)
	return null


static func free_flash(G: Dictionary, P: Dictionary) -> Variant:
	Arcwright.free_flash(G, P)
	return null


# ---- per step (host): flares burn out, sanctuaries close, shutters open, the solo flask refills at stations
static func update_abilities(G: Dictionary, dt: float) -> void:
	var t: float = G.time
	if JS.truthy(G.get("flares")) and G.flares.size():
		for f in G.flares:
			var left: float = f.until - t
			if G.fx.rng.next() < dt * 30:
				G.fx.glow.emit(f.x + (G.fx.rng.next() - 0.5) * 0.2, 0.25, f.z + (G.fx.rng.next() - 0.5) * 0.2, (G.fx.rng.next() - 0.5) * 0.8, 2 + G.fx.rng.next(), (G.fx.rng.next() - 0.5) * 0.8, 0.5, 1.0, 0.45 + 0.3 * G.fx.rng.next(), 0.2, 1.0, 0.35, 0.05, -1.0)
			if left < 2 and G.fx.rng.next() < dt * 6:
				G.fx.puff(f.x, 0.4, f.z, 1, 0.6, true, 0.6)
		G.flares = G.flares.filter(func(f): return f.until > t)
	if JS.truthy(G.get("sanct")) and G.sanct.size():
		G.sanct = G.sanct.filter(func(q): return q.until > t and q.res > 0.5)
	if JS.truthy(G.get("bells")) and G.bells.size():
		for b in G.bells:
			if G.fx.rng.next() < dt * 8:
				G.fx.groundArc(b.x, b.z, 1.2 + 2 * fmod(t * 1.5, 1.0), 0.0, PI, 0.1, 1.0, 0.8, 0.4, 0.5, 16.0, 0.07)
		G.bells = G.bells.filter(func(b): return b.until > t)
	Tinkerer.update_tinker(G, dt)
	for P in G.players:
		if JS.truthy(P.get("shutT")) and P.shutT <= t and P.shutT > 0:
			G.withCtx.call(P, func(): Arcwright.open_shutter(G, P))
		if G.players.size() < 2 and JS.truthy(P.get("station")) and float(JS.nn(P.get("flask"), 1.0)) <= 0:
			P.flask = 1.0
			G.ui.toast("Flask refilled at the station", "good")
		# a cooldown just finished: a tiny chime
		for id in Cards.ability_slots(P):
			if JS.truthy(id) and JS.truthy(P.get("cd")) and JS.truthy(P.cd.get(id)) and P.cd[id] <= t and P.cd[id] > t - dt:
				G.withCtx.call(P, func():
					if G.audio.has_method("abilityReady"): G.audio.abilityReady())


## a flare's light (light.js / lamps.js buildLights)
static func flare_lights(G: Dictionary, out: Array) -> void:
	for f in JS.or_(G.get("flares"), []):
		var left: float = f.until - G.time
		var k: float = maxf(0.2, left / 1.5) if left < 1.5 else minf(1.0, (G.time - f.t0) * 3 + 0.3)
		var fl: float = 0.94 + 0.06 * sin(G.time * 23 + f.id)
		out.append({x = f.x, z = f.z, lit = _A().flareLit * k * fl, dim = _A().flareDim * k, ref = f, kind = "flare", connected = JS.flag(f, "connected")})
