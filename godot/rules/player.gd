class_name Player
extends RefCounted
## rules/player.js: first-person lamplighter: movement, oil (= health = glow ring), beam heat, planting, interaction.
## Line for line with the web build (see docs/GODOT_PORT.md, "Port conventions (M2)").

# state: 'up' | 'down' (co-op: guttering, revivable) | 'out' (co-op: until dawn). alive = state === 'up' (solo: false once snuffed).
# Each player owns its beam (a Lit cone; G.beam is the local player's) and, in co-op, its cards and lamp types.
static func make_player() -> Dictionary:
	var DATA: Dictionary = GameData.DATA
	return {
		id = 0.0, x = 0.0, z = 4.0, yaw = PI, pitch = -0.08, vx = 0.0, vz = 0.0, kx = 0.0, kz = 0.0,
		oil = float(DATA.player.maxOil), glowR = 7.0, litR = 3.8, heat = 0.0, lock = 0.0, beamOn = false,
		lamps = float(DATA.lamps.startCharges), lampType = "lamp", plantCd = 0.0, invuln = 0.0, hurtT = 0.0,
		interact = {target = null, progress = 0.0}, bob = 0.0, moving = 0.0, radius = float(DATA.player.radius), alive = true, sprint = false,
		state = "up", downT = 0.0, reviveP = 0.0, y = 0.0, vy = 0.0, cd = {}, gcd = 0.0,
		beam = {on = false, ox = 0.0, oz = 0.0, dx = 0.0, dz = 1.0, range = 15.0, cos = 0.96},
	}

# identity that survives a new night (startNight resets everything else)
static var KEEP := ["id", "name", "color", "remote", "replica", "peer", "cards", "unlocked", "cls", "offers", "owed", "beam", "stats0", "net", "send", "uiSink", "audioSink"]


## `v > t` where v may be undefined (JS: undefined > t is false)
static func _gt(v: Variant, t: float) -> bool:
	return v != null and float(v) > t


static func glow_radii(P: Dictionary, st: Dictionary) -> Array:
	var DATA: Dictionary = GameData.DATA
	var t := GMath.clamp(P.oil / DATA.player.maxOil, 0, 2)
	var r: float = 0.0 if P.oil <= 0 else st.glowMinRadius + (st.glowMaxRadius - st.glowMinRadius) * t
	return [r, r * DATA.player.litShare]


static func relight_cost(G: Dictionary) -> Variant:
	var s0 = G.get("stats0")
	return s0.relightCost if JS.truthy(s0) and s0.has("relightCost") else GameData.DATA.streetLamps.relightCost


# v8.7 Tinkerer "Handy": a lamp already lit tonight (l.barDone) relights for relitCost oil
static func relit_lamp(G: Dictionary, l: Variant) -> bool:
	var s0 = G.get("stats0")
	return JS.truthy(l) and JS.flag(l, "barDone") and JS.truthy(s0) and s0.get("relitCost") != null


static func relight_cost_for(G: Dictionary, l: Variant) -> Variant:
	return minf(relight_cost(G), G.stats0.relitCost) if relit_lamp(G, l) else relight_cost(G)


# v8.2 a lamp type's ring and link reach for player P (Long Lamp levels, Long Thread)
static func plant_ring(G: Dictionary, P: Dictionary, type: String) -> Dictionary:
	var DATA: Dictionary = GameData.DATA
	var st: Dictionary = JS.or_(P.get("stats0"), G.stats0)
	var base: float = DATA.lamps.types[type].dimRadius * st.lampRadius
	var l: float = Cards.lv(P, "long_lamp")
	var ring: float = Cards.num("long_lamp", "ring", maxf(1, l)) if type == "long" else 1.0
	var link: float = Cards.num("long_lamp", "link", maxf(1, l)) if type == "long" else 0.0
	return {ring = base * ring, link = base * ring + link + JS.num(st, "linkBonus")}


static func _interact_candidates(G: Dictionary) -> Variant:
	var DATA: Dictionary = GameData.DATA
	var P: Dictionary = G.player
	var W: Dictionary = G.world
	var out: Array = []
	var R: float = DATA.player.interactRange
	for l in W.streetLamps:
		if JS.flag(l, "locked"): continue   # the First Round tutorial: not this lamp's beat yet
		if JS.truthy(l.get("lit")):
			# a dim-only lamp (relit from embers): a quick, cheap tap restores its full light
			if not JS.flag(l, "dimOnly"): continue
			var d := GMath.hypot(l.x - P.x, l.z - P.z)
			if d >= R: continue
			var S: Dictionary = DATA.streetLamps
			var cost: float = JS.nn(G.stats0.get("restoreCost"), S.restoreCost)
			var afford: bool = P.oil > cost + 0.5 or JS.flag(G, "god")
			var label: String
			if afford: label = ("Restore the lamp \u00B7 %s oil" % JS.str(cost)) if cost > 0 else "Restore the lamp \u00B7 free"
			else: label = "Restoring needs %s oil \u00B7 you have %s" % [JS.str(cost), JS.str(floor(P.oil))]
			out.append({kind = "restore", obj = l, d = d, hold = S.restoreHold, afford = afford, cost = cost, label = label})
			continue
		var d := GMath.hypot(l.x - P.x, l.z - P.z)
		if d >= R: continue
		# RELIGHTING COSTS OIL: you need more than the cost (it can't snuff you), paid when the relight completes
		var cost: float = relight_cost_for(G, l)
		var afford: bool = P.oil > cost + 0.5
		var why := connect_why(G, l.x, l.z, DATA.streetLamps.dimRadius * G.stats0.lampRadius + JS.num(G.stats0, "linkBonus"))
		var links := why == "ok"
		var cs := JS.str(cost)
		var label: String
		if not afford: label = "Relighting needs %s oil · you have %s" % [cs, JS.str(floor(P.oil))]
		elif links: label = "Relight the street lamp · %s oil" % cs
		elif why == "blocked": label = "Relight · %s oil · won’t touch the chain · blocked by a building" % cs
		else: label = "Relight · %s oil · won’t touch the chain (starts cut off)" % cs
		var hold_div: float = JS.or_(G.stats0.get("relitSpeed"), 1.0) if relit_lamp(G, l) else 1.0
		out.append({kind = "street", obj = l, d = d, hold = DATA.streetLamps.holdTime / hold_div, label = label, afford = afford, cost = cost, links = links})
	# v8.2 pick up one of your own planted lamps (hold E): not with Murk close by
	for lamp in G.lamps:
		if JS.num(lamp, "owner") != JS.num(P, "id") or not JS.truthy(lamp.get("lit")) or JS.truthy(lamp.get("frKeep")): continue   # frKeep: the First Round's bridging lamp (v8.17)
		var d := GMath.hypot(lamp.x - P.x, lamp.z - P.z)
		if d >= R: continue
		var A: Dictionary = DATA.lamps.pickup
		var mr: float = JS.nn(G.stats0.get("pickupMurk"), A.murkRange)   # Tinkerer: 0.6 s, Murk as close as 4 m
		var near := INF
		for e in G.enemies:
			if not JS.flag(e, "dead") and e.rise >= 0.5: near = minf(near, GMath.hypot(e.x - lamp.x, e.z - lamp.z))
		var safe := near > mr
		var n := JS.num(lamp, "cutValue")
		var label: String
		if not safe: label = "Can’t pick up: Murk within %s m" % JS.str(mr)
		else: label = "Pick up your lamp%s" % ((" · it holds %s light%s" % [JS.str(n), "" if n == 1 else "s"]) if n > 0 else "")
		out.append({kind = "pickup", obj = lamp, d = d + 0.3, hold = JS.nn(G.stats0.get("pickupHold"), A.hold), label = label, afford = safe})
	# v8.9 pick up your own Snap Trap / Decoy Lamp (hold E): same hold and Murk rule as a lamp; refunds cooldown
	if true:
		var A: Dictionary = DATA.lamps.pickup
		var mr: float = JS.nn(G.stats0.get("pickupMurk"), A.murkRange)
		var me := JS.num(P, "id")
		var mine: Array = []
		for o in JS.or_(G.get("traps"), []):
			if JS.num(o, "owner") == me: mine.append(["trap", o])
		for o in JS.or_(G.get("decoys"), []):
			if JS.num(o, "owner") == me and JS.truthy(o.get("lit")): mine.append(["decoy", o])
		for ko in mine:
			var k: String = ko[0]
			var o: Dictionary = ko[1]
			var d := GMath.hypot(o.x - P.x, o.z - P.z)
			if d >= R: continue
			var near := INF
			for e in G.enemies:
				if not JS.flag(e, "dead") and e.rise >= 0.5: near = minf(near, GMath.hypot(e.x - o.x, e.z - o.z))
			var safe := near > mr
			var back: float = Tinkerer.tinker_refund(G, P, k)
			var label: String
			if safe: label = "Pick up your %s%s" % [k, (" \u00B7 cooldown \u2212%s s" % JS.str(GMath.js_round(back))) if back > 0.5 else ""]
			else: label = "Can\u2019t pick up: Murk within %s m" % JS.str(mr)
			out.append({kind = "trapPickup", what = k, obj = o, d = d + 0.3, hold = JS.nn(G.stats0.get("pickupHold"), A.hold), afford = safe, label = label})
	for h in W.houses:
		if h.state != "dark" or JS.truthy(h.get("locked")): continue   # h.locked: the First Round, until its house step (v8.17)
		var d := minf(GMath.hypot(h.x - P.x, h.z - P.z), GMath.hypot(h.lanternX - P.x, h.lanternZ - P.z) + 0.6)
		if d < R + 0.4: out.append({kind = "house", obj = h, d = d - 0.3, hold = DATA.houses.holdTime, label = "Save the %s household" % h.name})
	# co-op: a guttering teammate (hold E: it costs you oil, they wake with some)
	if JS.truthy(G.get("players")) and G.players.size() > 1:
		var C: Dictionary = DATA.coop
		for O in G.players:
			if JS.same(O, P) or O.state != "down": continue
			var d := GMath.hypot(O.x - P.x, O.z - P.z)
			if d >= C.reviveRange: continue
			var afford: bool = P.oil > C.reviveCost + 0.5 or JS.flag(G, "god")
			var label: String
			if afford: label = "Revive %s · gives %s oil" % [str(O.get("name")), JS.str(C.reviveCost)]
			else: label = "Reviving needs %s oil · you have %s" % [JS.str(C.reviveCost), JS.str(floor(P.oil))]
			out.append({kind = "revive", obj = O, d = d - 1, hold = C.reviveHold, afford = afford, cost = C.reviveCost, label = label})
	var b: Dictionary = W.beacon
	if G.phase == "walk":
		var d: float = GMath.hypot(b.x - P.x, b.z - P.z) - b.r
		if d < R + 0.6 and not JS.truthy(b.get("locked")): out.append({kind = "beacon", obj = b, d = d, hold = DATA.beacon.startHold, label = "Light the harbour lighthouse" if JS.truthy(W.get("isHarbour")) else "Light the beacon"})
	# Prefer what the player is looking at, so a street lamp beside a door doesn't steal the house.
	var fx := -sin(P.yaw)
	var fz := -cos(P.yaw)
	for c in out:
		var o: Dictionary = c.obj
		var tx: float = (o.lanternX if c.kind == "house" else o.x) - P.x
		var tz: float = (o.lanternZ if c.kind == "house" else o.z) - P.z
		var len: float = JS.or_(GMath.hypot(tx, tz), 1.0)
		var dot := (tx * fx + tz * fz) / len
		c.score = c.d + (1 - dot) * 1.6
	JS.sort(out, func(a, bb): return a.score - bb.score)
	return out[0] if out.size() > 0 else null


# Look + walk (the local player on the host and on a co-op client; a client's own movement is client-owned).
static func move_player(G: Dictionary, P: Dictionary, dt: float, input: Dictionary, speedMul := 1.0):
	var st: Dictionary = JS.or_(P.get("stats0"), G.stats0)
	var D: Dictionary = GameData.DATA.player
	P.yaw -= float(JS.nn(input.get("lookX"), 0.0))
	P.pitch = GMath.clamp(P.pitch - float(JS.nn(input.get("lookY"), 0.0)), -1.2, 1.2)
	var fx := -sin(P.yaw)
	var fz := -cos(P.yaw)
	var rx := cos(P.yaw)
	var rz := -sin(P.yaw)
	var mx := float(JS.nn(input.get("moveX"), 0.0))
	var my := float(JS.nn(input.get("moveY"), 0.0))
	var ml := GMath.hypot(mx, my)
	if ml > 1:
		mx /= ml; my /= ml
	P.sprint = JS.truthy(input.get("sprint")) and my > 0.2 and speedMul >= 1
	var speed: float = (st.sprintSpeed if P.sprint else st.moveSpeed) * (0.85 if P.beamOn else 1.0) * speedMul
	var tvx := (fx * my + rx * mx) * speed
	var tvz := (fz * my + rz * mx) * speed
	var k := minf(1, dt * D.accel)
	P.vx += (tvx - P.vx) * k; P.vz += (tvz - P.vz) * k
	P.kx *= maxf(0, 1 - dt * 5); P.kz *= maxf(0, 1 - dt * 5)
	# v8.2 jump: Space, a ~1 m hop; high enough clears low obstacles (the hearth's kerb, the fountain rim)
	if JS.truthy(input.get("jump")) and P.y <= 0 and P.vy <= 0 and P.state != "down" and speedMul >= 0.5:
		P.vy = sqrt(2 * D.gravity * D.jumpHeight); P.y = 1e-3
		if G.audio.has_method("jump"): G.audio.jump()
	if P.y > 0 or P.vy > 0:
		P.vy -= D.gravity * dt; P.y += P.vy * dt
		if P.y <= 0:
			P.y = 0.0; P.vy = 0.0
			if G.audio.has_method("land"): G.audio.land()
	var nx: float = P.x + (P.vx + P.kx) * dt
	var nz: float = P.z + (P.vz + P.kz) * dt
	var c := World.clamp_walkable(G.world, nx, nz, P.radius, P.y > D.jumpClear)
	P.x = c[0]; P.z = c[1]
	var hs := GMath.hypot(P.vx, P.vz)
	P.moving = hs / st.moveSpeed
	P.bob += hs * dt * 1.9


# Co-op GUTTERING: down for DATA.coop.downTime s as a dim cut-off light. A teammate holding E on you revives you
# (interactCandidates 'revive'); lying inside connected Lit light revives you slowly. Run out of time: out until dawn.
static func _update_downed(G: Dictionary, P: Dictionary, dt: float, input: Dictionary) -> void:
	var C: Dictionary = GameData.DATA.coop
	P.beamOn = false; P.beam.on = false; P.interact.target = null; P.plantPreview = null
	if not JS.flag(P, "remote"): move_player(G, P, dt, input, C.downCrawl)
	P.downT -= dt
	var cl := connected_level(G, P.x, P.z)
	P.connLevel = cl.level; P.inCut = cl.cut; P.inMurk = cl.level == Light.DARK; P.oilRate = 0.0
	if cl.level >= Light.LIT: P.reviveP = minf(1, P.reviveP + dt / C.reviveInLight)
	else: P.reviveP = maxf(0, P.reviveP - dt / C.reviveInLight * 0.5)
	if P.reviveP >= 1:
		revive_player(G, P, C.reviveOil)
		return
	if P.downT <= 0:
		P.state = "out"; P.downT = 0.0; P.glowR = 0.0; P.litR = 0.0
		if G.get("onPlayerOut") != null: G.onPlayerOut.call(P)


static func revive_player(G: Dictionary, P: Dictionary, oil: float):
	P.state = "up"; P.alive = true; P.downT = 0.0; P.reviveP = 0.0; P.invuln = 1.5
	P.oil = maxf(P.oil, oil)
	var gr := glow_radii(P, JS.or_(P.get("stats0"), G.stats0))
	P.glowR = gr[0]; P.litR = gr[1]
	if G.get("onRevived") != null: G.onRevived.call(P)


static func update_player(G: Dictionary, dt: float, input: Dictionary):
	var DATA: Dictionary = GameData.DATA
	var P: Dictionary = G.player
	var st: Dictionary = G.stats0
	var D: Dictionary = DATA.player
	if P.state == "down":
		_update_downed(G, P, dt, input)
		return
	if not P.alive:
		P.beam.on = false; P.beamOn = false
		return

	# ---- look + move (a remote co-op client moves itself; the host applies its reported position)
	if not JS.flag(P, "remote"): move_player(G, P, dt, input)
	var fx := -sin(P.yaw)
	var fz := -cos(P.yaw)
	var rx := cos(P.yaw)
	var rz := -sin(P.yaw)

	# ---- oil: your leash. Drains outside CONNECTED light (your own glow never counts). v8: light stops the drain, it
	# doesn't heal: connected Dim holds, connected Lit/Blazing trickles back only up to oilTrickleCap. Stations refill.
	var cl := connected_level(G, P.x, P.z)
	P.worldLevel = cl.any; P.connLevel = cl.level; P.inCut = cl.cut
	P.inMurk = cl.level == Light.DARK
	var doil: float
	var cap: float = st.maxOil * JS.or_(st.get("trickleCap"), D.oilTrickleCap)
	var rate: float = D.oilTrickleBlazing if cl.level == Light.BLAZING else D.oilTrickleLit
	# v8.8 BLAZING REFILLS FASTER: where the Lit cores of 2+ connected PLACED lights overlap at your feet the trickle is
	# faster and goes higher (oilTrickleBlazing / oilTrickleCapBlazing). Your own lantern never counts for oil (else every
	# lamp's core would count, since your glow always covers your own feet): it rewards building overlaps, like the kill bonus.
	if cl.level == Light.BLAZING: cap = maxf(cap, st.maxOil * D.oilTrickleCapBlazing)
	# v8.14 AT THE POST: within oilPostRadius of a connected lit lamp (street or planted) the trickle is quicker (same cap)
	P.atPost = cl.level >= Light.LIT and near_post(G, P.x, P.z)
	if P.atPost: rate = maxf(rate, D.oilTricklePost)
	# Hearth Lamp (Keeper): standing in the Lit core of one of your own Hearth lamps trickles past half
	var hl = Cards.lv(P, "hearth_lamp")
	if JS.truthy(hl):
		for l in G.lamps:
			if l.type == "hearth" and JS.num(l, "owner") == JS.num(P, "id") and JS.truthy(l.get("lit")) and (l.x - P.x) ** 2 + (l.z - P.z) ** 2 <= l.litR * l.litR:
				cap = maxf(cap, st.maxOil * Cards.num("hearth_lamp", "cap", hl)); rate = maxf(rate, Cards.num("hearth_lamp", "rate", hl)); P.inHearthLamp = true
				break
	if cl.level >= Light.LIT or JS.flag(P, "inHearthLamp"):
		doil = rate if P.oil < cap else 0.0
		P.atCap = P.oil >= cap - 0.05
	else:
		doil = 0.0 if cl.level == Light.DIM else (-st.oilDrainCutOff if cl.cut else -st.oilDrainDark)
		P.atCap = false
	P.inHearthLamp = false
	# Lifeline (Keeper, co-op): teammates within 4 m of a Keeper refill from their light, up to 75%
	if G.players.size() > 1:
		for K in G.players:
			if JS.same(K, P) or K.state != "up": continue
			var lr = Cards.pnum(K, "lifeline", "rate")
			if JS.truthy(lr) and (K.x - P.x) ** 2 + (K.z - P.z) ** 2 < DATA.abilities.lifelineRadius ** 2 and P.oil < st.maxOil * DATA.abilities.lifelineCap:
				doil = maxf(doil, 0) + lr; P.lifelineT = G.time
	if _gt(P.get("shutT"), G.time): doil = maxf(doil, 0)   # Shutter: a closed lantern burns nothing
	if G.phase == "bossIntro" or G.phase == "boss": doil = maxf(doil, 0) # the lit lighthouse holds the harbour
	if JS.flag(G, "god"): doil = maxf(doil, 0)
	if G.get("fr") != null and JS.truthy(G.fr.get("holdOil")): doil = minf(doil, 0)   # First Round (v8.14): the low-oil lesson keeps your oil low
	if doil > 0 and not JS.same(P.get("lifelineT"), G.time): doil = minf(doil, maxf(0, cap - P.oil) / dt)
	var fromStation: float = Stations.draw_station(G, P, dt, st.maxOil) / dt
	if fromStation > 0: doil = maxf(0, doil) + fromStation
	P.oil = GMath.clamp(P.oil + doil * dt, 0, st.maxOil)
	P.oilRate = doil
	# danger telemetry: time spent below DATA.player.lowOil
	G.stats.playerT = JS.num(G.stats, "playerT") + dt
	if P.oil < D.lowOil: G.stats.lowOilT = JS.num(G.stats, "lowOilT") + dt
	if Light.level_at(G, P.x, P.z) == Light.BLAZING: G.stats.blazingT = JS.num(G.stats, "blazingT") + dt
	var gr := glow_radii(P, st)
	P.glowR = gr[0]; P.litR = gr[1]
	if _gt(P.get("shutT"), G.time):
		P.glowR = 0.9; P.litR = 0.0
	if P.oil <= 0 and not JS.flag(G, "god") and not second_wind(G, P):
		G.onSnuffed.call(P)
		return

	# ---- beam + heat (LanternMath.StepHeat)
	P.invuln -= dt; P.hurtT -= dt; P.plantCd -= dt
	var wantBeam := JS.truthy(input.get("beam"))
	if P.lock > 0:
		P.lock = maxf(0, P.lock - dt)
		P.heat = maxf(0, P.heat - st.beamCool * dt)
		P.beamOn = false
	elif wantBeam and _gt(P.get("shutT"), G.time):
		P.beamOn = false   # shuttered: the lantern is closed (Q/F or the timer opens it)
	elif wantBeam:
		P.beamOn = true
		if not _gt(P.get("overT"), G.time): P.heat += st.beamHeat * dt   # Overcharge: no heat
		if P.heat >= 1:
			P.heat = 1.0; P.lock = float(DATA.beam.overheatLock); P.beamOn = false; G.audio.overheat(); G.ui.caption(DATA.hints.overheat, "overheat"); G.fx.puff(P.x + fx * 0.6, 1.2, P.z + fz * 0.6, 6, 0.8, false, 1.5); G.stats.overheats += 1
			if Cards.lv(P, "cold_brass") >= 3 and G.get("freeFlash") != null: G.freeFlash.call(P)   # Cold Brass III: overheating sets off a free Flash
	else:
		P.beamOn = false
		P.heat = maxf(0, P.heat - st.beamCool * dt)
	var B: Dictionary = P.beam
	B.on = P.beamOn; B.ox = P.x; B.oz = P.z; B.dx = fx; B.dz = fz; B.range = st.beamRange; B.cos = cos(st.beamHalfAngle)
	# Ward Coils: lamps your beam touches are warded for a while (Snuffers at them get shocked)
	if B.on and JS.truthy(Cards.lv(P, "ward_coils")):
		var until: float = G.time + DATA.abilities.wardWindow
		for l in G.lamps:
			if JS.truthy(l.get("lit")) and Light.beam_reaches(G, l.x, l.z, 0.5, B): l.wardT = until
		for l in G.world.streetLamps:
			if JS.truthy(l.get("lit")) and (l.x - P.x) ** 2 + (l.z - P.z) ** 2 < B.range * B.range and Light.beam_reaches(G, l.x, l.z, 0.5, B): l.wardT = until
	if P.beamOn and G.fx.rng.next() < dt * 40:
		var d: float = 1 + G.fx.rng.next() * st.beamRange * 0.8
		var sp: float = (G.fx.rng.next() - 0.5) * d * 0.4
		G.fx.ember(P.x + fx * d + rx * sp, 1.0 + G.fx.rng.next() * 0.8 + P.pitch * d * 0.6, P.z + fz * d + rz * sp, fx * 2, 0.5, fz * 2, 0.6, false)

	# ---- plant a lamp
	if JS.truthy(input.get("plantPressed")):
		if P.lamps > 0 and P.plantCd <= 0:
			var lp := World.clamp_walkable(G.world, P.x + fx * DATA.lamps.plantDistance, P.z + fz * DATA.lamps.plantDistance, 0.5)
			Lamps.plant_lamp(G, lp[0], lp[1], P.lampType, P.id)
			P.lamps -= 1; P.plantCd = float(DATA.lamps.plantCooldown)
			if G.lamps.size() == 1 and not JS.truthy(G.get("tut")): G.ui.hint(DATA.hints.blazing, "blazing")
		elif P.lamps <= 0:
			G.audio.denied(); G.ui.toast(DATA.hints.noLamps, "bad")
	# plant preview (drawn by whoever's screen it is: a remote client draws its own)
	if not JS.flag(P, "remote"): plant_preview(G, P)
	else: P.plantPreview = null
	if JS.truthy(input.get("cyclePressed")) and G.unlockedLamps.size() > 1:
		var i := JS.idx(G.unlockedLamps, P.lampType)
		P.lampType = G.unlockedLamps[(i + 1) % G.unlockedLamps.size()]
		G.audio.click()

	# ---- interact (hold)
	var cand = _interact_candidates(G)
	var I: Dictionary = P.interact
	if cand == null or (I.target != null and not JS.same(cand.obj, I.target.obj)):
		I.progress = maxf(0, I.progress - dt * 3)
		if cand == null: I.target = null
	if cand != null:
		if I.target == null or not JS.same(I.target.obj, cand.obj): I.progress = 0.0
		I.target = cand
		var blocked: bool = (cand.kind == "street" or cand.kind == "revive" or cand.kind == "restore" or cand.kind == "pickup" or cand.kind == "trapPickup") and not cand.afford
		var use := JS.truthy(input.get("use"))
		if use and blocked:
			I.progress = maxf(0, I.progress - dt * 3)
			if not JS.truthy(I.get("deniedT")) or G.time - I.deniedT > 1.2:
				I.deniedT = G.time; G.audio.denied()
		elif use:
			I.progress += dt * (st.interactSpeed * st.relightSpeed if cand.kind == "street" else st.interactSpeed) / cand.hold
			if G.fx.rng.next() < dt * 20:
				var o: Dictionary = cand.obj
				var ox: float = JS.nn(o.get("lanternX"), o.x)
				var oz: float = JS.nn(o.get("lanternZ"), o.z)
				var ey: float
				if cand.kind == "street" or cand.kind == "restore": ey = 3.4
				elif cand.kind == "revive": ey = 0.6
				elif cand.kind == "trapPickup": ey = 0.3 if cand.what == "trap" else 1.2
				else: ey = 2.4
				G.fx.ember(ox, ey, oz, 0, 0.5, 0, 0.6, true)
			if I.progress >= 1:
				I.progress = 0.0
				if cand.kind == "street":
					var cost: float = relight_cost_for(G, cand.obj)
					if P.oil > cost + 0.5 or JS.flag(G, "god"):
						if not JS.flag(G, "god"): P.oil -= cost
						G.stats.oilSpent = JS.num(G.stats, "oilSpent") + cost
						Lamps.relight_street_lamp(G, cand.obj)
						if G.ui.has_method("oilSpent"): G.ui.oilSpent(cost)
					else: G.audio.denied()
				elif cand.kind == "restore":
					var cost: float = JS.nn(st.get("restoreCost"), DATA.streetLamps.restoreCost)
					if JS.truthy(cand.obj.get("lit")) and JS.flag(cand.obj, "dimOnly") and (P.oil > cost + 0.5 or JS.flag(G, "god")):
						if not JS.flag(G, "god"): P.oil -= cost
						G.stats.oilSpent = JS.num(G.stats, "oilSpent") + cost
						Lamps.restore_street_lamp(G, cand.obj)
						if G.ui.has_method("oilSpent"): G.ui.oilSpent(cost)
				elif cand.kind == "house": Houses.save_house(G, cand.obj)
				elif cand.kind == "pickup":
					var lamp: Dictionary = cand.obj
					if JS.has(G.lamps, lamp):
						Lamps.remove_lamp(G, lamp, "quiet")
						P.lamps = maxf(P.lamps, minf(st.maxLamps + 1, P.lamps + 1))
						G.fx.sparks(lamp.x, 2.4, lamp.z, 10, true, 2)
						G.audio.playAt("lampPickup", lamp.x, lamp.z)
						G.stats.lampsPickedUp = JS.num(G.stats, "lampsPickedUp") + 1
						# Salvage (Tinkerer): oil back; level 3 leaves a free Snap Trap where it stood
						var so = Cards.pnum(P, "salvage", "oil")
						if JS.truthy(so):
							P.oil = minf(st.maxOil, P.oil + so)
							if G.ui.has_method("pulseOil"): G.ui.pulseOil()
						if Cards.lv(P, "salvage") >= 3:
							Tinkerer.place_trap(G, P, lamp.x, lamp.z, maxf(1, Cards.lv(P, "snap_trap")))
							if G.audio.has_method("ratchet"): G.audio.playAt("ratchet", lamp.x, lamp.z, lamp.x, lamp.z, 2)
						G.ui.toast("Lamp picked up (%s carried)%s" % [JS.str(P.lamps), (" \u00B7 Salvage +%s oil" % JS.str(so)) if JS.truthy(so) else ""], "good")
				elif cand.kind == "trapPickup":
					var back: float = Tinkerer.pick_up_tinker(G, P, cand.obj, cand.what)
					if back >= 0: G.ui.toast("%s picked up%s" % ["Trap" if cand.what == "trap" else "Decoy", (" \u00B7 cooldown \u2212%s s" % JS.str(GMath.js_round(back))) if back > 0.05 else ""], "good")
				elif cand.kind == "revive":
					var C: Dictionary = DATA.coop
					var rc: float = C.reviveCost * JS.or_(Cards.pnum(P, "second_wind", "revive"), 1.0)
					if cand.obj.state == "down" and (P.oil > rc + 0.5 or JS.flag(G, "god")):
						if not JS.flag(G, "god"): P.oil -= rc
						revive_player(G, cand.obj, C.reviveOil)
						if G.ui.has_method("oilSpent"): G.ui.oilSpent(rc)
				elif cand.kind == "beacon": G.startStand.call()
				I.target = null
		else: I.progress = maxf(0, I.progress - dt * 2)


# Where a lamp would go: amber if its ring would join the chain, teal if it would start cut off.
static func plant_preview(G: Dictionary, P: Dictionary):
	var DATA: Dictionary = GameData.DATA
	var tut = G.get("tut")
	if P.alive and P.lamps > 0 and (JS.flag(P, "inMurk") or JS.same(P.get("connLevel"), Light.DIM) or (JS.truthy(tut) and tut.get("cur") == "plant")):
		var fx := -sin(P.yaw)
		var fz := -cos(P.yaw)
		var lp := World.clamp_walkable(G.world, P.x + fx * DATA.lamps.plantDistance, P.z + fz * DATA.lamps.plantDistance, 0.5)
		var lx: float = lp[0]
		var lz: float = lp[1]
		var pr := plant_ring(G, P, P.lampType)
		var why := connect_why(G, lx, lz, pr.link)
		var ok := why == "ok"
		var R: float = pr.ring
		P.plantPreview = {x = lx, z = lz, ok = ok, blocked = why == "blocked"}
		if ok: G.fx.groundArc(lx, lz, R, 0, PI, 0.1, 1, 0.8, 0.4, 0.5, 18, 0.07)
		else: G.fx.groundArc(lx, lz, R, 0, PI, 0.1, 0.37, 0.83, 0.77, 0.4, 18, 0.07)
		G.fx.groundArc(lx, lz, 0.45, 0, PI, 0.08, 1 if ok else 0.37, 0.8 if ok else 0.83, 0.4 if ok else 0.77, 0.7, 4, 0.07)
	else: P.plantPreview = null


# Light at (x, z) counting only CONNECTED world lights (oil). level: Dark/Dim/Lit/Blazing (Blazing = 2+ connected Lit
# lights overlap). any: the band from any world light. cut: standing in the light of a cut-off source.
static var _cl := {level = 0, any = 0, cut = false}
# v8.14: is (x, z) right by the post of a connected lamp with a Lit core (a street lamp or a planted lamp)?
static func near_post(G: Dictionary, x: float, z: float) -> bool:
	var r2: float = GameData.DATA.player.oilPostRadius ** 2
	for s in G.lights:
		if JS.truthy(s.get("player")) or not JS.truthy(s.get("connected")) or not (JS.num(s, "lit") > 0) or (s.kind != "street" and s.kind != "lamp"):
			continue
		if (x - s.x) ** 2 + (z - s.z) ** 2 <= r2:
			return true
	return false


static func connected_level(G: Dictionary, x: float, z: float) -> Dictionary:
	var lvl := Light.DARK
	var any := Light.DARK
	var litN := 0
	var cut := false
	for s in G.lights:
		if JS.flag(s, "player"): continue
		var d2: float = (x - s.x) ** 2 + (z - s.z) ** 2
		if d2 > s.dim * s.dim: continue
		var band := Light.LIT if d2 <= s.lit * s.lit else Light.DIM
		if band > any: any = band
		if JS.flag(s, "connected"):
			if band == Light.LIT: litN += 1
			if band > lvl: lvl = band
		else: cut = true
	_cl.level = Light.BLAZING if litN >= 2 else lvl; _cl.any = any; _cl.cut = cut
	return _cl


# Would a lamp planted at (x, z) touch a connected source's ring (with a clear line, v8.2)?
static func would_connect(G: Dictionary, x: float, z: float, type := "lamp", radius = null) -> bool:
	return connect_why(G, x, z, JS.nn(radius, GameData.DATA.lamps.types[type].dimRadius * G.stats0.lampRadius)) == "ok"


# 'ok' | 'blocked' (in reach, but a building is in the way of every link) | 'far'
static func connect_why(G: Dictionary, x: float, z: float, r: float) -> String:
	var slack: float = GameData.DATA.chain.touchSlack
	var blocked := false
	for nd in G.chain.nodes:
		if not JS.flag(nd, "connected"): continue
		var R: float = r + nd.r + slack
		if (nd.x - x) ** 2 + (nd.z - z) ** 2 > R * R: continue
		if Light.link_blocked(G.world, x, z, nd.x, nd.z):
			blocked = true
			continue
		return "ok"
	return "blocked" if blocked else "far"


# Second Wind (Keeper): solo, once a night at 0 oil you get back up (co-op: level 3 only)
static func second_wind(G: Dictionary, P: Dictionary) -> bool:
	var l = Cards.lv(P, "second_wind")
	if not JS.truthy(l) or JS.flag(P, "windUsed") or (G.players.size() > 1 and l < 3): return false
	P.windUsed = true; P.oil = float(Cards.num("second_wind", "oil", l)); P.invuln = 2.0
	var gr := glow_radii(P, JS.or_(P.get("stats0"), G.stats0))
	P.glowR = gr[0]; P.litR = gr[1]
	G.fx.burst(P.x, P.z, 3); G.fx.sparks(P.x, 1.2, P.z, 24, true, 4)
	if G.audio.has_method("houseSaved"): G.audio.houseSaved()
	G.ui.toast("Second Wind: you get back up", "good")
	G.stats.secondWinds = JS.num(G.stats, "secondWinds") + 1
	return true


static func hurt_player(G: Dictionary, amount: float, fromX = null, fromZ = null, src = null, P = null):
	if P == null: P = G.player
	if not P.alive or P.invuln > 0 or G.phase == "dawn" or G.phase == "win": return
	P.invuln = float(GameData.DATA.player.invulnAfterHit)
	if not JS.flag(G, "god"): P.oil = maxf(0, P.oil - amount)
	P.hurtT = 0.4
	var dx: float = P.x - fromX
	var dz: float = P.z - fromZ
	var d: float = JS.or_(GMath.hypot(dx, dz), 1.0)
	G.fx.sparks(P.x - P.vx * 0.05 - dx / d * 0.3, 1.2, P.z - dz / d * 0.3, 6, false, 2)
	if JS.flag(P, "remote"):
		# a co-op client moves itself: it gets the knock, the shake, the sound and the red vignette from this message
		if JS.truthy(P.get("send")): P.send.call(["hurt", GMath.js_round(amount), JS.fixed(dx / d * 3, 2), JS.fixed(dz / d * 3, 2)])
	else:
		P.kx += dx / d * 3; P.kz += dz / d * 3
		if JS.same(P, G.get("local")) or not JS.truthy(G.get("local")):
			G.fx.addShake(GameData.DATA.player.hurtShake + amount * 0.02)
			G.ui.hurt(minf(1, amount / 20))
			G.audio.hurt(amount)
	G.stats.damageTaken += amount
	G.stats.dmgBy = JS.or_(G.stats.get("dmgBy"), {})
	var key = JS.or_(src, "?")
	G.stats.dmgBy[key] = JS.num(G.stats.dmgBy, key) + amount
	var gr := glow_radii(P, JS.or_(P.get("stats0"), G.stats0))
	P.glowR = gr[0]; P.litR = gr[1]
	if P.oil <= 0 and not JS.flag(G, "god") and not second_wind(G, P): G.onSnuffed.call(P)
