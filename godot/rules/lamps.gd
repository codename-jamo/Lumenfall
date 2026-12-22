class_name Lamps
extends RefCounted
## rules/lamps.js: planted lamps (your towers), street lamps, and the light-source list fed to gameplay (G.lights).
## Rules only: the lamp meshes, the shader upload and the halos live in the view (reached through G.view).
## Line for line with the web build (tests/test_chain.gd against tools/trace_chain.mjs).

# cards.js LAMP_CARD (lamp type -> its card id), built the same way from DATA.cards. The cards.gd stub has no
# LAMP_CARD yet; once cards.gd is ported this can read Cards.LAMP_CARD instead.
static var _lamp_card = null


static func _LAMP_CARD() -> Dictionary:
	if _lamp_card == null:
		_lamp_card = {}
		for c in GameData.DATA.cards:
			if c.get("kind") == "lamp": _lamp_card[c.lamp] = c.id
	return _lamp_card


## v8.2 per-level lamp numbers: the owner's level of that lamp's card (cards.js lampLv)
static func lamp_num(G: Dictionary, lamp: Dictionary, key: String) -> Variant:
	return Cards.num(_LAMP_CARD().get(lamp.type), key, Cards.lamp_lv(G, lamp))


static func lamp_ring(G: Dictionary, lamp: Dictionary) -> Variant:
	return JS.or_(lamp_num(G, lamp, "ring"), 1.0) if lamp.type == "long" else 1.0


## owner: the planting player's id (co-op: the post gets a band in their colour). opts.uid / opts.quiet: a co-op client's
## replica of a lamp the host planted (no sound, no stats).
static func plant_lamp(G: Dictionary, x: float, z: float, type := "lamp", owner = 0.0, opts := {}) -> Dictionary:
	var T: Dictionary = GameData.DATA.lamps.types[type]
	var lamp := {kind = "planted", type = type, x = x, z = z, lit = true, mesh = null, t = 0.0, zapT = 0.5, ringT = 0.0, hp = 1.0,
		litR = T.litRadius, dimR = T.dimRadius, owner = owner}
	if G.get("view") != null and G.view.has_method("addLamp"): G.view.addLamp(G, lamp)   # the post mesh (view/lampView.js)
	if opts.get("uid") != null:
		lamp.uid = opts.uid
	else:
		G.lampUid = JS.num(G, "lampUid") + 1
		lamp.uid = G.lampUid
	G.lamps.append(lamp)
	G.fx.sparks(x, 2.4, z, 14, true, 3)
	if not JS.truthy(opts.get("quiet")):
		G.audio.playAt("plant", x, z)
		G.stats.lampsPlanted += 1
	return lamp


static func remove_lamp(G: Dictionary, lamp: Dictionary, why := "snuffed") -> void:
	lamp.lit = false
	if G.get("view") != null and G.view.has_method("removeLamp"): G.view.removeLamp(G, lamp)
	G.lamps = G.lamps.filter(func(l): return not is_same(l, lamp))
	G.fx.puff(lamp.x, 2.4, lamp.z, 8, 1.2, true)
	if why != "quiet": G.audio.playAt("snuff", lamp.x, lamp.z)


## the glass look of a street lamp: 4 lit, 5 dead, 7 dim-only (relit from embers), 8 embers
static func street_glass(G: Dictionary, l: Dictionary) -> void:
	var s := 5.0
	if JS.truthy(l.get("lit")): s = 7.0 if JS.truthy(l.get("dimOnly")) else 4.0
	elif JS.truthy(l.get("ember")): s = 8.0
	G.world.glass.setAttr("aState", l.get("part"), [s])


static func relight_street_lamp(G: Dictionary, l: Dictionary) -> void:
	l.lit = true; l.gutterT = 0.0; l.joined = false; l.connected = null; l.ember = false; l.dimOnly = false
	street_glass(G, l)
	G.fx.sparks(l.x, 3.4, l.z, 18, true, 3)
	G.audio.playAt("relight", l.x, l.z)
	G.stats.lampsRelit += 1
	# v8.2: the first relight of this lamp tonight shakes loose embers for the bar (re-relights give nothing)
	if not JS.truthy(l.get("barDone")):
		l.barDone = true
		if G.phase == "walk" or G.phase == "stand": Bar.spawn_bar_embers(G, l.x, l.z, GameData.DATA.bar.embers.street, "street")


## snuffed (Snuffer, surge, Lamp-Eater): dead, no embers. ember = true: a cut-off lamp that burned out keeps embers.
static func snuff_street_lamp(G: Dictionary, l: Dictionary, ember = false) -> void:
	l.lit = false; l.gutterT = 0.0; l.joined = false; l.connected = null; l.cutValue = 0.0; l.dimOnly = false; l.ember = JS.truthy(ember)
	street_glass(G, l)
	G.fx.puff(l.x, 3.5, l.z, 8, 1.2, true)
	G.audio.playAt("snuff", l.x, l.z)


## EMBERS (v8): the chain touched an ember lamp: the relink wave brings it back DIM-ONLY (links, no Lit core)
static func ember_relight(G: Dictionary, l: Dictionary, at: float) -> void:
	l.lit = true; l.ember = false; l.dimOnly = true; l.gutterT = 0.0; l.joined = false; l.connected = null
	l.flareAt = at; l.waveAt = at; l.dipAt = null
	street_glass(G, l)
	G.fx.sparks(l.x, 3.4, l.z, 8, false, 2)
	G.stats.embersRelit = JS.num(G.stats, "embersRelit") + 1


## a player taps E on a dim-only lamp: full light again
static func restore_street_lamp(G: Dictionary, l: Dictionary) -> void:
	l.dimOnly = false
	street_glass(G, l)
	l.flareAt = G.time
	G.fx.sparks(l.x, 3.4, l.z, 16, true, 3)
	G.audio.playAt("relight", l.x, l.z)
	if G.audio.has_method("relinkChime"): G.audio.relinkChime(2)
	G.stats.embersRestored = JS.num(G.stats, "embersRestored") + 1


## gutter 0..1 for a source (cut off from the chain): drives shrink + flicker
static func gutter_of(o: Dictionary) -> float:
	return minf(1, JS.num(o, "gutterT") / GameData.DATA.chain.gutterTime)


static func gutter_scale(G: Dictionary, o: Dictionary, seed: float) -> float:
	var g := gutter_of(o)
	if g <= 0: return 1.0
	var flick := 0.82 + 0.18 * sin(G.time * (14 + 26 * g) + seed)
	return (1 - 0.55 * g * g) * (flick if g > 0.3 else 1.0)


## view = a co-op client drawing the host's lamps: looks only (no zaps, burns or bells; the host's sounds arrive as events)
static func update_lamps(G: Dictionary, dt: float, view := false) -> void:
	var st: Dictionary = G.stats0   # derived stats
	for lamp in G.lamps.duplicate():
		lamp.t += dt   # grow-in and head colour: view/lampView.js syncLampMeshes
		var T: Dictionary = GameData.DATA.lamps.types[lamp.type]
		var k := gutter_scale(G, lamp, lamp.x)
		var ring = lamp_ring(G, lamp)
		lamp.litR = T.litRadius * st.lampRadius * k * ring
		lamp.dimR = T.dimRadius * st.lampRadius * k * ring
		lamp.gutter = gutter_of(lamp)
		if view: continue
		if lamp.type == "arc":
			lamp.zapT -= dt
			if lamp.zapT <= 0:
				var zr: float = JS.or_(lamp_num(G, lamp, "range"), T.zapRange)
				var lvA = Cards.lamp_lv(G, lamp)
				var best = null
				var bd := zr * zr
				for e in G.enemies:
					if JS.truthy(e.get("dead")): continue
					var d: float = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2
					if d < bd:
						bd = d
						best = e
				if best != null:
					lamp.zapT = JS.or_(lamp_num(G, lamp, "every"), T.zapEvery)
					var zd: float = JS.or_(lamp_num(G, lamp, "dmg"), T.zapDamage)
					G.damageEnemy.call(best, zd, "arc")
					# level 3: the zap jumps to a second Murk within 5 m of the first
					if lvA >= 3:
						var b2 = null
						var d2b := 25.0
						for e in G.enemies:
							if JS.truthy(e.get("dead")) or is_same(e, best): continue
							var d: float = (e.x - best.x) ** 2 + (e.z - best.z) ** 2
							if d < d2b:
								d2b = d
								b2 = e
						if b2 != null:
							G.damageEnemy.call(b2, zd * 0.6, "arc")
							G.fx.dashLine(best.x, 1, best.z, b2.x, 1, b2.z, 0.08, 0.75, 0.92, 1, 0.9, 0.3, 0, false)
					# jagged bolt of particles
					var n := 10
					for i in n + 1:
						var t := float(i) / n
						var j := 0.35 if (i > 0 and i < n) else 0.0
						var x: float = lamp.x + (best.x - lamp.x) * t + (G.fx.rng.next() - 0.5) * j
						var y: float = 2.42 + (best.y + 0.8 - 2.42) * t + (G.fx.rng.next() - 0.5) * j
						var z: float = lamp.z + (best.z - lamp.z) * t + (G.fx.rng.next() - 0.5) * j
						G.fx.glow.emit(x, y, z, 0, 0, 0, 0.18, 0.75, 0.92, 1, 1, 0.22, 0.05, 0)
					G.audio.playAt("zap", lamp.x, lamp.z)
				else:
					lamp.zapT = 0.2
		elif lamp.type == "bell":
			lamp.ringT -= dt
			if lamp.ringT <= 0:
				lamp.ringT = T.ringEvery
				G.audio.playAt("bellLamp", lamp.x, lamp.z, lamp.x, lamp.z)
				G.fx.sparks(lamp.x, 2.5, lamp.z, 5, false, 1.5)
		elif lamp.type == "mirror":
			_update_mirror(G, lamp, T, dt)
		elif lamp.type == "furnace":
			var dps: float = JS.or_(lamp_num(G, lamp, "dps"), T.burnDps)
			var edge: bool = Cards.lamp_lv(G, lamp) >= 3
			for e in G.enemies:
				if JS.truthy(e.get("dead")): continue
				var d2: float = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2
				if d2 < lamp.litR * lamp.litR: G.damageEnemy.call(e, dps * dt, "furnace")
				elif edge and d2 < lamp.dimR * lamp.dimR: G.damageEnemy.call(e, dps * 0.5 * dt, "furnace")
			if G.fx.rng.next() < dt * 14:
				var a: float = G.fx.rng.next() * PI * 2
				var r: float = G.fx.rng.next() * lamp.litR * 0.9
				G.fx.ember(lamp.x + cos(a) * r, 0.1, lamp.z + sin(a) * r, 0, 1.2, 0, 0.3, false)
		elif lamp.type == "spring":
			_update_spring(G, lamp, dt)
		elif lamp.type == "tripwire":
			_update_tripwire(G, lamp, T)


## v8.7 Spring Lamp (Tinkerer): when Murk step into its Lit ring a steam puff shoves every Murk there push m out (no
## damage), then it recharges for puff s. Spring Lamp III: a Snuffer it puffs loses its snuff progress. Never the boss.
static func _update_spring(G: Dictionary, lamp: Dictionary, dt: float) -> void:
	lamp.zapT -= dt
	if lamp.zapT > 0: return
	var R: float = lamp.litR
	var hit: Array = []
	for e in G.enemies:
		if JS.truthy(e.get("dead")) or e.rise < 1 or e.type == "lampEater" or (e.get("pinUntil") != null and e.pinUntil > G.time): continue
		if (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2 < R * R: hit.append(e)
	if hit.is_empty():
		lamp.zapT = 0.15
		return
	lamp.zapT = JS.or_(lamp_num(G, lamp, "puff"), 4.0)
	var push: float = JS.or_(lamp_num(G, lamp, "push"), 4.0)
	var l3: bool = Cards.lamp_lv(G, lamp) >= 3
	for e in hit:
		var dx: float = e.x - lamp.x
		var dz: float = e.z - lamp.z
		var d: float = JS.or_(GMath.hypot(dx, dz), 0.01)
		# an impulse decays as v*(1 - 4dt) per step, so it travels about v/4 m: v = push*4 carries it push m
		var v := push * 4
		e.px += dx / d * v
		e.pz += dz / d * v
		e.vz = 0.0
		e.vx = 0.0
		if e.state == "tell" or e.state == "windup" or e.state == "lunge":
			e.state = "approach"
			e.cd = maxf(JS.num(e, "cd"), 0.8)
		if l3 and e.type == "snuffer":
			e.snuffT = 0.0
			e.announced = false
	lamp.puffAt = G.time
	G.stats.springPuffs = JS.num(G.stats, "springPuffs") + 1
	Classes.fx_event(G, "spring", lamp.x, lamp.z, lamp.litR)   # drawn here and on every client
	if G.audio.has_method("steamHiss"): G.audio.playAt("steamHiss", lamp.x, lamp.z, lamp.x, lamp.z)


## white steam rolling out across the Lit ring (host and client draw the same)
static func spring_puff_fx(G: Dictionary, lamp: Dictionary) -> void:
	var fx = G.fx
	var R: float = JS.or_(lamp.get("litR"), 4.0)
	for i in 18:
		var a: float = i / 18.0 * PI * 2 + fx.rng.next() * 0.3
		var sp: float = R * (0.7 + 0.4 * fx.rng.next())
		# steam: rolls out across the ring and billows up past head height (so it reads against the dark, not the lit floor)
		var r1: float = fx.rng.next()
		var r2: float = fx.rng.next()
		var r3: float = fx.rng.next()
		fx.smoke.emit(lamp.x + cos(a) * 0.4, 0.4 + r1 * 0.8, lamp.z + sin(a) * 0.4, cos(a) * sp, 0.9 + r2 * 1.1, sin(a) * sp,
			0.8 + r3 * 0.3, 0.8, 0.79, 0.77, 0.8, 1.2, 2.8, -0.4)
		var g1: float = fx.rng.next()
		var g2: float = fx.rng.next()
		var g3: float = fx.rng.next()
		fx.glow.emit(lamp.x + cos(a) * 0.3, 0.6 + g1 * 0.6, lamp.z + sin(a) * 0.3, cos(a) * sp * 0.9, 2 + g2 * 1.5, sin(a) * sp * 0.9,
			0.5 + g3 * 0.2, 0.8, 0.8, 0.76, 0.3, 0.7, 2.0, 0)
	for k in 6:   # a jet from the boiler head
		var j1: float = fx.rng.next()
		var j2: float = fx.rng.next()
		var j3: float = fx.rng.next()
		fx.smoke.emit(lamp.x, 2.6, lamp.z, (j1 - 0.5) * 0.8, 3 + j2 * 2, (j3 - 0.5) * 0.8, 1.1, 0.85, 0.84, 0.82, 0.75, 0.6, 2.6, -1)
	# an expanding white ring on the ground for a moment (drawn by tinker.js drawTinker)
	if G.get("puffRings") == null: G.puffRings = []
	G.puffRings.append({x = lamp.x, z = lamp.z, R = R, t0 = G.time})


## v8.7 Tripwire Post (Tinkerer): a wire to the owner's nearest other lit lamp within wireRange m. A Murk that crosses
## it is stunned for stun s and hurt (each Murk at most once every `every` s). Level 3: the wire links the chain (tinker.js).
static func _update_tripwire(G: Dictionary, lamp: Dictionary, T: Dictionary) -> void:
	var o = Tinkerer.wire_partner(G, lamp)
	lamp.wireTo = o
	lamp.wireLv = Cards.lamp_lv(G, lamp)
	if not JS.truthy(o): return
	var dmg: float = JS.or_(lamp_num(G, lamp, "dmg"), 20.0)
	for e in G.enemies:
		if JS.truthy(e.get("dead")) or e.rise < 1 or JS.num(e, "tripT") > G.time: continue
		if Tinkerer.seg_dist(e.x, e.z, lamp.x, lamp.z, o.x, o.z) > T.wireWidth + e.D.radius * 0.5: continue
		e.tripT = G.time + T.every
		if e.type != "lampEater":
			e.stunUntil = maxf(JS.num(e, "stunUntil"), G.time + T.stun)
			if e.state in ["tell", "lunge", "windup"]: e.state = "approach"
		G.damageEnemy.call(e, dmg, "trip")
		G.fx.sparks(e.x, 0.6, e.z, 10, true, 3)
		if G.audio.has_method("tripZap"): G.audio.playAt("tripZap", e.x, e.z, e.x, e.z)
		G.stats.trips = JS.num(G.stats, "trips") + 1


## Mirror post: while your beam reaches the pane (walls block it), it splits the beam onto the nearest
## reflectTargets enemies within reflectRange that it has a clear line to. Each ray deals reflectShare of your
## beam's sear (Blazing crits apply), slows and shoves.
static func _update_mirror(G: Dictionary, lamp: Dictionary, T: Dictionary, dt: float) -> void:
	lamp.lit2 = maxf(0, JS.num(lamp, "lit2") - dt * 4)
	lamp.spin = JS.num(lamp, "spin") + dt * (0.6 + 6 * lamp.lit2)   # the pane's turn (drawn by view/lampView.js)
	# the first beam (any player's) that reaches the pane
	var B = null
	for P in JS.or_(G.get("players"), [G.player]):
		var b = JS.or_(P.get("beam"), G.beam)
		if JS.truthy(b.get("on")) and Light.beam_reaches(G, lamp.x, lamp.z, 0.45, b):
			B = b
			break
	if B == null or lamp.t < 0.25:
		lamp.beamLit = false
		return
	lamp.lit2 = 1.0
	lamp.beamLit = true   # the pane glows white (view/lampView.js)
	var BP = B.get("P")
	var st: Dictionary = JS.or_(BP.get("stats0") if JS.truthy(BP) else BP, G.stats0)
	var R2: float = T.reflectRange * T.reflectRange
	var hy := 2.42
	var cand: Array = []
	for e in G.enemies:
		if JS.truthy(e.get("dead")) or e.rise < 0.5: continue
		var d2: float = (e.x - lamp.x) ** 2 + (e.z - lamp.z) ** 2
		if d2 < R2 and not Light.segment_blocked(G.world, lamp.x, lamp.z, e.x, e.z): cand.append({e = e, d2 = d2})
	JS.sort(cand, func(a, b): return a.d2 - b.d2)
	# incoming: the beam visibly strikes the pane
	G.fx.ray(B.ox + B.dx * 0.8, 1.3, B.oz + B.dz * 0.8, lamp.x, hy, lamp.z, 0.6)
	var nT: float = JS.or_(lamp_num(G, lamp, "targets"), T.reflectTargets)
	for i in int(minf(nT, cand.size())):
		var e: Dictionary = cand[i].e
		var d: float = JS.or_(sqrt(cand[i].d2), 1.0)
		var ey: float = (e.y if e.type == "wisp" else 0.9 * e.scale) + 0.1
		G.fx.ray(lamp.x, hy, lamp.z, e.x, ey, e.z, 0.9 + 0.15 * sin(G.time * 40 + i))
		e.mirrorHitT = G.time
		G.damageEnemy.call(e, st.beamDps * T.reflectShare * dt, "beam")
		var push: float = st.beamPush / e.D.mass * (0.3 if e.type == "lampEater" else 1.0)
		e.px += (e.x - lamp.x) / d * push * dt * 4
		e.pz += (e.z - lamp.z) / d * push * dt * 4
		if G.fx.rng.next() < dt * 25: G.fx.ember(e.x, ey, e.z, (e.x - lamp.x) / d * 1.5, 1.2, (e.z - lamp.z) / d * 1.5, 1, JS.same(e.get("lvl"), Light.BLAZING))
	if G.fx.rng.next() < dt * 12: G.fx.ember(lamp.x, hy, lamp.z, 0, 0.5, 0, 1.2, true)
	if cand.size(): G.audio.playAt("mirror", lamp.x, lamp.z)   # self rate-limited


## Builds G.lights (all sources, gameplay); the view hook then uploads the nearest MAXL to the shader.
## Each world light carries `connected` (set by chain.gd): the shader draws cut-off rings teal and tints reclaimed ground.
static func build_lights(G: Dictionary) -> void:
	var DATA: Dictionary = GameData.DATA
	var P: Dictionary = G.player
	var st: Dictionary = G.stats0
	var H: Dictionary = DATA.houses
	var S: Dictionary = DATA.streetLamps
	var B: Dictionary = DATA.beacon
	var Hd: Dictionary = DATA.hearth
	var L: Array = G.lights
	L.clear()
	L.append({x = P.x, z = P.z, lit = P.litR, dim = P.glowR, player = true, ref = P, connected = false, down = P.state == "down"})
	# co-op: every other lamplighter's glow (its own owner). A guttering one is a dim cut-off light (no Lit band).
	if G.get("players") != null and G.players.size() > 1:
		for O in G.players:
			if is_same(O, P) or O.state == "out" or JS.truthy(O.get("gone")): continue
			L.append({x = O.x, z = O.z, lit = 0.0 if O.state == "down" else O.litR, dim = O.glowR, player = true, ref = O, connected = false, down = O.state == "down"})
	var W = G.world
	if W != null:
		var hs: float = JS.or_(G.chain.get("hearthScale") if JS.truthy(G.get("chain")) else G.get("chain"), 1.0)
		var hf: float = 1 + 0.025 * sin(G.time * 5.3) + 0.015 * sin(G.time * 11.1)
		L.append({x = W.hearth.x, z = W.hearth.z, lit = Hd.litRadius * hs * hf, dim = Hd.dimRadius * hs, ref = W.hearth, kind = "hearth", connected = true})
		for l in W.streetLamps:
			if not JS.truthy(l.get("lit")): continue
			var k: float = st.lampRadius * gutter_scale(G, l, l.id)
			# a dim-only lamp (relit from embers) has no Lit core until a player restores it
			L.append({x = l.x, z = l.z, lit = 0.0 if JS.truthy(l.get("dimOnly")) else S.litRadius * k, dim = S.dimRadius * k, ref = l, kind = "street", connected = JS.flag(l, "connected")})
		for h in W.houses:
			if h.state == "saved":
				var k: float = st.houseRadius * (DATA.chain.houseCutOffScale if JS.same(h.get("connected"), false) else 1.0)
				L.append({x = h.lightX, z = h.lightZ, lit = H.lightLitRadius * k, dim = H.lightDimRadius * k, ref = h, kind = "house", connected = JS.flag(h, "connected")})
		var b: Dictionary = W.beacon
		if b.progress > 0 or JS.truthy(b.get("lit")):
			var r: float = B.litRadiusEnd if JS.truthy(b.get("lit")) else B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress
			if JS.truthy(b.get("lighthouse")): r = B.lighthouseLitRadius
			L.append({x = b.x, z = b.z, lit = r, dim = r * 1.3, ref = b, kind = "beacon", connected = JS.flag(b, "connected")})
	for l in G.lamps:
		if JS.truthy(l.get("lit")): L.append({x = l.x, z = l.z, lit = l.litR, dim = l.dimR, ref = l, kind = "lamp", connected = JS.flag(l, "connected")})
	if G.get("flares") != null and G.flares.size() > 0: Classes.flare_lights(G, L)
	if G.get("view") != null and G.view.has_method("uploadLights"): G.view.uploadLights(G)   # view/lampView.js


## Pickups (dropped lamp charges): walk over one to collect it. Drawn as a bobbing glow + a small ground ring.
## Any standing lamplighter can take one (co-op: whoever walks over it). view: a co-op client only draws them.
static func update_pickups(G: Dictionary, dt: float, view := false) -> void:
	var list = G.get("pickups")
	var R: float = GameData.DATA.pickups.radius
	if list == null or list.is_empty(): return
	var Ps: Array = JS.or_(G.get("players"), [G.player])
	for i in range(list.size() - 1, -1, -1):
		var p: Dictionary = list[i]
		p.t += dt
		var pulse := 0.5 + 0.5 * sin(G.time * 4 + p.x)
		G.fx.groundArc(p.x, p.z, 0.7 + 0.1 * pulse, G.time * 0.8, PI, 0.09, 1, 0.82, 0.42, 0.8, 6, 0.06)
		if view: continue
		for P in Ps:
			if not JS.truthy(P.get("alive")) or GMath.hypot(p.x - P.x, p.z - P.z) > R: continue
			var take := func() -> bool:
				var st: Dictionary = G.stats0
				var cap: float = st.maxLamps + 1 + st.houseLamps
				if P.lamps >= cap:
					if not JS.truthy(p.get("fullNoted")):
						p.fullNoted = true
						G.ui.toast("Your lamp pouch is full", "")
					return false
				P.lamps += 1
				list.remove_at(i)
				G.fx.sparks(p.x, 0.8, p.z, 14, true, 3)
				if G.audio.has_method("plant"): G.audio.click()
				if G.audio.has_method("relinkChime"): G.audio.relinkChime(4)
				G.ui.toast("You take the Hearth\u2019s spare lamp" if p.get("from") == "hearth" else "You pick up the lamp charge", "good")
				G.stats.pickups = JS.num(G.stats, "pickups") + 1
				return true
			var took = G.withCtx.call(P, take) if G.get("withCtx") != null else take.call()
			if JS.truthy(took): break
