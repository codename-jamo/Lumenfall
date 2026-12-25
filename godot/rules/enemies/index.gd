class_name Enemies
extends RefCounted
## rules/enemies/index.js: spawn, damage, kills and Blazing bursts, targeting, watchers, surge goals and the shared
## per-frame update loop. Each enemy type's own behaviour lives in wisp.gd, gloam.gd, snuffer.gd, lamp_eater.gd.
## Line for line with the web build (tests/test_enemies.gd).

const BLAZING := Light.BLAZING
const LIT := Light.LIT
const DIM := Light.DIM
const DARK := Light.DARK


## JS `d.k > t` where d.k may be missing (undefined > t: false) or null (0 > t).
static func _gt(d: Dictionary, k: String, t: float) -> bool:
	if not d.has(k):
		return false
	var v = d[k]
	if v == null:
		return 0.0 > t
	return float(v) > t


# optional sound hooks (the audio engineer may add these; silently skipped if absent)
static func sfx(G: Dictionary, name: String, ...a: Array):
	if G.audio.has_method(name):
		G.audio.callv(name, a)


static func spawn_enemy(G: Dictionary, type: String, x: float, z: float) -> Dictionary:
	var D: Dictionary = GameData.DATA.enemies[type]
	# health x the team factor: v8.8 G.murkHp for every Murk; v8.9 the Lamp-Eater uses its own G.bossHp instead
	var hpk: float = float(JS.or_(G.get("bossHp"), 1.0)) if type == "lampEater" else float(JS.or_(G.get("murkHp"), 1.0))
	# (the mesh is made by the view the first time it draws this enemy)
	var e := {
		type = type, D = D, x = x, z = z, y = 0.0, vx = 0.0, vz = 0.0, px = 0.0, pz = 0.0, hp = D.hp * hpk, maxHp = D.hp * hpk, lvl = 0,
		flash = 0.0, rise = 0.0, dead = false, deadT = 0.0, state = "approach", t = 0.0, cd = 0.0, critCd = 0.0, beamed = false, beamedT = 0.0,
		slowT = 0.0, yaw = 0.0, scale = 1.0, target = null, snuffT = 0.0, retarget = 0.0, seed = G.rng.next(), lastHitSnd = 0.0,
	}
	G.enemyUid = JS.num(G, "enemyUid") + 1   # co-op snapshots name enemies by id
	e.id = G.enemyUid
	if type == "lampEater":
		e.scale = 1.0; e.state = "approach"; e.spawnT = D.spawnWispEvery
	G.enemies.append(e)
	G.fx.puff(x, 0.3, z, 30 if type == "lampEater" else 6, 3.0 if type == "lampEater" else 1.4, true, 1.2)
	return e


static func damage_enemy(G: Dictionary, e: Dictionary, amount: float, source = null):
	var DATA: Dictionary = GameData.DATA
	if e.dead or e.rise < 0.5:
		return
	if JS.truthy(e.get("scripted")):   # taught cut: it lands first
		if G.time - e.lastHitSnd > 0.25:
			G.fx.sparks(e.x, 2.2, e.z, 3, false, 2)
			e.lastHitSnd = G.time
		return
	if JS.truthy(e.get("frShield")) and source != "beam" and source != "burst": return   # the First Round (v8.17): only the beam hurts its Wisps
	if source == "burn": e.burnT = G.time   # (the First Round tutorial calls out the first Wisp the light burns)
	var lvl: int = int(e.lvl)
	var st: Dictionary = G.stats0
	var mult := 1.0
	if source == "beam": mult = st.critMult if lvl == BLAZING else DATA.light.enemyDamageTaken[lvl]
	elif source == "arc" or source == "furnace": mult = DATA.light.enemyDamageTaken[lvl]
	var dmg := amount * mult
	# Barbed Jaws (TEAM, v8.7): pinned, tripped or stunned Murk take more damage from everyone
	if (_gt(e, "pinUntil", G.time) or _gt(e, "stunUntil", G.time)) and JS.truthy(Cards.tlv(G, "barbed_jaws")):
		dmg *= float(Cards.tnum(G, "barbed_jaws", "bonus"))
	if e.type == "lampEater" and lvl < BLAZING:
		dmg *= DATA.enemies.lampEater.nonBlazingDamage
		if G.time - e.lastHitSnd > 0.25:
			G.fx.sparks(e.x, 2.5 * e.scale, e.z, 3, false, 2)
			e.lastHitSnd = G.time
		G.ui.hint(DATA.hints.boss, "bossImmune")   # once per key
		if dmg <= 0:
			return
	e.hp -= dmg
	e.flash = maxf(e.flash, 0.18) if (source == "beam" or source == "burn" or source == "furnace") else minf(1, e.flash + 0.7)
	if e.hp <= 0:
		_kill_enemy(G, e, source, lvl)


static func _kill_enemy(G: Dictionary, e: Dictionary, source, lvl: int):
	var DATA: Dictionary = GameData.DATA
	var boss: bool = e.type == "lampEater"
	e.dead = true; e.deadT = 0.0; e.hp = 0.0; e.killedBy = source
	G.stats.kills += 1
	G.fx.sparks(e.x, e.y + 1, e.z, 60 if boss else 12, lvl >= LIT, 4)
	G.fx.puff(e.x, e.y + 0.6, e.z, 30 if boss else 5, 3.0 if boss else 1.2, true)
	G.audio.playAt("enemyDie", e.x, e.z, e.type)
	# fling the corpse away from the lantern (it dissolves while drifting)
	if source == "beam" or source == "burst":
		var bm = JS.or_(e.get("lastBeam"), G.beam)
		var ox: float = bm.ox if source == "beam" else float(JS.nn(e.get("burstX"), e.x))
		var oz: float = bm.oz if source == "beam" else float(JS.nn(e.get("burstZ"), e.z))
		var dx: float = e.x - ox
		var dz: float = e.z - oz
		var d := GMath.hypot(dx, dz)
		if d == 0: d = 1
		e.px += dx / d * DATA.beam.killKnock / e.D.mass; e.pz += dz / d * DATA.beam.killKnock / e.D.mass
	# Snap Trap III: a Murk killed while pinned by it bursts like a Blazing kill
	var pin_burst: bool = JS.flag(e, "pinBurst") and _gt(e, "pinUntil", G.time)
	if pin_burst and not JS.flag(e, "burstOwner"): e.burstOwner = JS.or_(e.get("pinOwner"), null)
	var blazing_burst: bool = (source == "beam" and lvl == BLAZING) or source == "burst" or boss or pin_burst
	var chain: float = JS.num(e, "chainN") + 1 if source == "burst" else 0.0
	if blazing_burst:
		var lb = e.get("lastBeam")
		var owner = JS.or_(JS.or_(e.get("burstOwner"), lb.get("P") if JS.truthy(lb) else lb), null)
		G.pendingBursts.append({x = e.x, z = e.z, t = DATA.beam.chainDelay if source == "burst" else 0.0, from = e, big = boss, chain = chain, owner = owner})
	# hit-stop: a short real-time slow-mo on the kill that starts a Blazing burst (and a shorter one per chain link)
	if blazing_burst:
		G.hitStop = maxf(JS.num(G, "hitStop"), DATA.beam.hitStop * (0.6 if chain else 1.0) * (4.0 if boss else 1.0))


static func do_burst(G: Dictionary, b: Dictionary):
	var DATA: Dictionary = GameData.DATA
	var O: Dictionary = JS.or_(b.get("owner"), G.player)
	var st: Dictionary = JS.or_(O.get("stats0"), G.stats0)   # the killer's cards (Chain Flash) size the burst
	var R: float = st.burstRadius * (2.5 if JS.flag(b, "big") else 1.0)
	var chain: float = JS.num(b, "chain")
	G.fx.burst(b.x, b.z, R)
	# chained bursts escalate: more sparks, a rising column, harder shake, a counter
	if chain > 0:
		G.fx.sparks(b.x, 1.2, b.z, 10 + chain * 8, true, 5 + chain)
		var i := 0
		while i < 6 + chain * 3:
			G.fx.glow.emit(b.x, 0.4 + i * 0.35, b.z, 0, 2 + chain, 0, 0.45, 1, 0.9, 0.6, 1, 0.5 - i * 0.02, 0.05, 0)
			i += 1
		if chain >= 1: G.ui.toast("CHAIN \u00D7%s" % JS.str(chain + 1), "good")
	G.fx.addShake(0.25 + 0.1 * minf(4, chain))
	G.audio.playAt("burst", b.x, b.z, chain)   # chain index: the audio engineer may pitch it up per link
	G.stats.bursts += 1
	G.ui.flash(0.12 + 0.04 * minf(3, chain))
	var from = b.get("from")
	var k := 0
	while k < G.enemies.size():   # JS for...of: sees enemies appended meanwhile
		var o: Dictionary = G.enemies[k]
		k += 1
		if o.dead or JS.same(o, from): continue
		var d2: float = (o.x - b.x) * (o.x - b.x) + (o.z - b.z) * (o.z - b.z)
		if d2 < R * R:
			var d := sqrt(d2)
			if d == 0: d = 1
			o.px += (o.x - b.x) / d * 6 / o.D.mass; o.pz += (o.z - b.z) / d * 6 / o.D.mass
			o.chainN = chain; o.burstX = b.x; o.burstZ = b.z; o.burstOwner = O
			damage_enemy(G, o, st.burstDamage, "burst")
	# Chain Flash III: each burst sets off one more at the nearest Murk just outside it
	if not JS.flag(b, "extra") and JS.truthy(O.get("cards")) and float(Cards.lv_in(O.cards, "chain_flash")) >= 3:
		var best = null
		var bd := (R * 2.2) * (R * 2.2)
		k = 0
		while k < G.enemies.size():
			var o: Dictionary = G.enemies[k]
			k += 1
			if o.dead or JS.same(o, from): continue
			var d2: float = (o.x - b.x) * (o.x - b.x) + (o.z - b.z) * (o.z - b.z)
			if d2 >= R * R and d2 < bd:
				bd = d2; best = o
		if best != null: G.pendingBursts.append({x = best.x, z = best.z, t = DATA.beam.chainDelay, from = null, big = false, chain = chain + 1, owner = O, extra = true})


static func clear_enemies(G: Dictionary, dissolve := true):
	# (the view drops the meshes of enemies that leave G.enemies)
	var k := 0
	while k < G.enemies.size():
		var e: Dictionary = G.enemies[k]
		k += 1
		if dissolve and not e.dead:
			e.dead = true; e.deadT = 0.0; G.fx.sparks(e.x, 1, e.z, 6, true, 2)
	if not dissolve: G.enemies.clear()


static func find_bell(G: Dictionary, e: Dictionary) -> Variant:
	var T: Dictionary = GameData.DATA.lamps.types.bell
	var best = null
	var bd := INF
	for l in G.lamps:
		if l.type != "bell" or not JS.truthy(l.get("lit")): continue
		var R: float = float(JS.or_(Lamps.lamp_num(G, l, "range"), T.lureRange))
		var d: float = (l.x - e.x) * (l.x - e.x) + (l.z - e.z) * (l.z - e.z)
		if d < R * R and d < bd:
			bd = d; best = l
	return best


static func _in_slow_bell(G: Dictionary, e: Dictionary) -> bool:
	for l in G.lamps:
		if l.type == "bell" and JS.truthy(l.get("lit")) and (l.x - e.x) * (l.x - e.x) + (l.z - e.z) * (l.z - e.z) < l.dimR * l.dimR and float(Cards.lamp_lv(G, l)) >= 3:
			return true
	return false


static func _snuff_goal(G: Dictionary, l: Dictionary):
	# Loopwright III: surges can't snuff a lamp in a loop
	if JS.flag(l, "looped") and JS.flag(l, "connected") and float(Cards.tlv(G, "loopwright")) >= 3:
		l.surgeSnuff = 0.0; G.fx.sparks(l.x, 2.6, l.z, 12, true, 3); G.ui.toast("The loop held: the surge could not snuff it", "good"); return
	if l.get("kind") == "planted": Lamps.remove_lamp(G, l)
	else: Lamps.snuff_street_lamp(G, l)
	l.surgeSnuff = 0.0
	G.stats.surgeSnuffed = JS.num(G.stats, "surgeSnuffed") + 1
	G.ui.toast("The surge snuffed a lamp", "bad")


# ---- WATCHERS (v8): unaggroed Murk that hang just outside your light ring (mostly glowing eyes), creep in as your ring
# shrinks, scatter when beamed, and commit to an attack after a while (sooner when you're low). Real enemies.
static func watcher_count(G: Dictionary) -> float:
	var n := 0.0
	for e in G.enemies:
		if not e.dead and (e.state == "watch" or e.state == "scatter"): n += 1
	return n


static func start_watch(G: Dictionary, e: Dictionary, P: Dictionary):
	var W: Dictionary = GameData.DATA.watchers
	e.state = "watch"; e.watchT = 0.0; e.commitAt = G.rng.range_(W.commit[0], W.commit[1])
	e.watchAng = atan2(e.x - P.x, e.z - P.z); e.posed = false
	G.stats.watchers = JS.num(G.stats, "watchers") + 1


# inside a CONNECTED light's ring (the chain's ground): watchers won't step into it
static func _in_connected_light(G: Dictionary, x: float, z: float) -> bool:
	for s in G.lights:
		if JS.flag(s, "player") or not JS.flag(s, "connected"): continue
		if (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z) <= s.dim * s.dim: return true
	return false


# v8.11 the nearest dark, walkable spot on the ring of radius R around P, searching out from bearing ang (15 degree
# steps both ways, then a ring further out). A spot counts when its orbit centre (R + orbit) is dark too.
# Returns {a, R} or null when your chain's light covers the whole ring.
static func _dark_spot(G: Dictionary, P: Dictionary, ang: float, R: float, orbit: float) -> Variant:
	for rr in [R, R + 2.5]:
		for k in range(0, 13):
			for sg in ([1, -1] if k else [1]):
				var a: float = ang + sg * k * 0.2618
				var sx := sin(a)
				var cz := cos(a)
				var x: float = P.x + sx * rr
				var z: float = P.z + cz * rr
				var ox: float = P.x + sx * (rr + orbit)
				var oz: float = P.z + cz * (rr + orbit)
				if not World.walkable_at(G.world, ox, oz, 0.4) or _in_connected_light(G, x, z) or _in_connected_light(G, ox, oz): continue
				return {a = a, R = rr}
	return null


# behaviour while watching / scattering: sets the steering target. Returns {tx, tz, speed, want}, or null when it
# commits to an attack (it is an ordinary hunter from then on).
# v8.11 WATCHERS NEVER FREEZE: they prowl a slow loop in the dark just outside your ring, move along the edge to the
# nearest dark spot when their own spot is lit, commit when your light leaves them nowhere to stand, and never wait
# longer than watchers.maxWait.
static func _watch_step(G: Dictionary, e: Dictionary, P: Dictionary, dt: float, dpx: float, dpz: float, dP: float) -> Variant:
	var DATA: Dictionary = GameData.DATA
	var Wt: Dictionary = DATA.watchers
	var D: Dictionary = e.D
	var st: Dictionary = JS.or_(P.get("stats0"), G.stats0)
	var oilF := maxf(0, minf(1, P.oil / st.maxOil))
	e.watchAll = JS.num(e, "watchAll") + dt
	if e.beamed and e.state == "watch":
		e.state = "scatter"; e.scatterEnd = e.t + Wt.scatterTime
		# a scattered watcher comes back sooner, and nearer to its attack
		e.commitAt = minf(e.commitAt, e.watchT + 3 + 5 * e.seed)
		G.audio.playAt("watcherScatter", e.x, e.z, e.x, e.z)
	if e.state == "scatter" and e.t > e.scatterEnd: e.state = "watch"
	if e.state == "scatter":
		# v8.11: flee to a walkable dark spot a few metres further out
		if not _gt(e, "fleeT", e.t):
			e.fleeT = e.t + 0.5
			var sp = _dark_spot(G, P, atan2(-dpx, -dpz), maxf(dP, 4) + 5, 0)
			var dd: float = dP if dP != 0 else 1.0
			e.fleeX = P.x + sin(sp.a) * sp.R if sp != null else e.x - dpx / dd * 4
			e.fleeZ = P.z + cos(sp.a) * sp.R if sp != null else e.z - dpz / dd * 4
		if GMath.hypot(e.fleeX - e.x, e.fleeZ - e.z) > 0.8: return {tx = e.fleeX, tz = e.fleeZ, speed = D.speed * 1.15, want = true}
		e.state = "watch"   # got there: back to prowling
	e.watchT += dt * (1.0 if JS.flag(P, "inMurk") else Wt.lightPatience)
	if not JS.flag(P, "alive") or e.watchT > e.commitAt * (0.35 + 0.65 * oilF) or e.watchAll > Wt.maxWait or JS.num(e, "noSpotT") > Wt.noSpotCommit:
		e.state = "approach"
		G.stats.watcherCommits = JS.num(G.stats, "watcherCommits") + 1
		G.audio.playAt("watcherCommit", e.x, e.z, e.x, e.z)
		return null
	# its bearing from you follows it as you walk (slowly), so it keeps to its side of you
	var gap: float = Wt.gap[0] + (Wt.gap[1] - Wt.gap[0]) * (1 - oilF)
	var R := maxf(2.5, JS.num(P, "glowR") + gap)
	var orb: float = Wt.orbit
	var cur := atan2(e.x - P.x, e.z - P.z)
	var da: float = cur - e.watchAng
	da = atan2(sin(da), cos(da))
	e.watchAng += da * minf(1, dt * 0.8)
	# the nearest dark spot on the edge of your light (looked up a few times a second)
	if not _gt(e, "spotT", G.time):
		e.spotT = G.time + 0.3
		var sp = _dark_spot(G, P, e.watchAng, R, orb)
		if sp != null:
			e.spotA = sp.a; e.spotR = sp.R; e.noSpot = false
		else: e.noSpot = true
	e.noSpotT = JS.num(e, "noSpotT") + dt if e.noSpot else 0.0
	var a: float = JS.nn(e.get("spotA"), e.watchAng)
	var rr: float = R if e.noSpot or e.get("spotR") == null else maxf(R, e.spotR)
	# prowl: a slow loop around a point just beyond the ring, chasing a point a little ahead of itself on the loop
	var cx: float = P.x + sin(a) * (rr + orb)
	var cz: float = P.z + cos(a) * (rr + orb)
	var dC := GMath.hypot(e.x - cx, e.z - cz)
	if not JS.truthy(e.get("orbDir")): e.orbDir = 1.0 if e.seed < 0.5 else -1.0
	var tx := cx
	var tz := cz
	var speed: float = D.speed * Wt.speed
	if dC > orb + 2: speed *= 1.6   # on its way to the edge
	else:
		var q: float = atan2(e.x - cx, e.z - cz) + e.orbDir * 0.9
		tx = cx + sin(q) * orb; tz = cz + cos(q) * orb
		speed *= Wt.prowl
		# the loop runs into a wall or your light: turn back (it paces along the edge instead)
		if (not World.walkable_at(G.world, tx, tz, D.radius) or _in_connected_light(G, tx, tz)) and not _gt(e, "orbFlip", e.t):
			e.orbDir = -e.orbDir; e.orbFlip = e.t + 1
	if not e.posed and dC < orb + 1.5 and dP < rr + orb + 3:
		e.posed = true
		if dP < 16:
			G.audio.playAt("watcherCue", e.x, e.z, e.x, e.z)
			if not JS.truthy(G.get("tut")): G.ui.caption(DATA.hints.watcher, "cap:watcher")
	return {tx = tx, tz = tz, speed = speed, want = true}


# Who an enemy goes for: the nearest lamplighter still standing (co-op); solo: you.
# v8.2 Shutter: a lamplighter with a closed lantern is invisible: Murk go for the spot they last saw them.
static func _target_of(G: Dictionary, e: Dictionary) -> Dictionary:
	var Ps: Array = G.players if (G.get("players") != null and G.players.size() > 0) else [G.player]
	var best = null
	var bd := INF
	var hidden = null
	for P in Ps:
		if not JS.flag(P, "alive"): continue
		if _gt(P, "shutT", G.time):
			hidden = JS.or_(hidden, P)
			continue
		var d: float = (P.x - e.x) * (P.x - e.x) + (P.z - e.z) * (P.z - e.z)
		if d < bd:
			bd = d; best = P
	if best != null: return best
	if hidden != null: return _ghost_of(hidden)
	return G.player


static func _ghost_of(P: Dictionary) -> Dictionary:
	if not JS.truthy(P.get("ghost")):
		P.ghost = {id = -1.0, fake = true, alive = true, state = "up", invuln = 1e9, radius = 0.4, vx = 0.0, vz = 0.0, glowR = 0.0, litR = 0.0, inMurk = true, beam = {on = false}}
	var g: Dictionary = P.ghost
	g.x = JS.nn(P.get("shutX"), P.x); g.z = JS.nn(P.get("shutZ"), P.z); g.oil = P.oil; g.stats0 = P.get("stats0")
	return g


# beam damage multiplier from abilities (Overcharge, the shot after a Shutter)
static func beam_mul(G: Dictionary, P = null) -> float:
	if not JS.truthy(P): return 1.0
	var m := 1.0
	if _gt(P, "overT", G.time): m *= float(JS.or_(P.get("overMul"), 1.5))
	if _gt(P, "shutBonusUntil", G.time): m *= GameData.DATA.abilities.shutBonus
	return m


static func update_enemies(G: Dictionary, dt: float):
	var DATA: Dictionary = GameData.DATA
	var st0: Dictionary = G.stats0
	var list: Array = G.enemies
	for i in range(list.size() - 1, -1, -1):
		var e: Dictionary = list[i]
		var P: Dictionary = _target_of(G, e)
		var st: Dictionary = st0
		var beam = G.beam
		e.t += dt
		if e.dead:
			e.deadT += dt
			var a: float = 1 - e.deadT / DATA.enemies.dissolveTime
			if a <= 0: list.remove_at(i)   # (the view fades it out meanwhile)
			continue
		var D: Dictionary = e.D
		e.rise = minf(1, e.rise + dt / 0.7)
		var smp := Light.sample(G, e.x, e.z, D.radius)
		e.lvl = smp.level
		var bms: Array = Light.beams_reaching(G, e.x, e.z, D.radius * 0.8) if e.rise >= 0.5 else []
		e.beamed = bms.size() > 0
		var nb := bms.size()
		e.critCd -= dt; e.cd -= dt
		e.gutter = maxf(0, JS.num(e, "gutter") - dt)
		var guttering: bool = e.gutter > 0

		# ---- light effects
		var slow := 1.0
		# each beam on it sears it (co-op: two lanterns on one Murk = twice the sear); its owner's cards count
		for bi in nb:
			beam = bms[bi]
			var bp = beam.get("P")
			st = JS.or_(bp.get("stats0") if JS.truthy(bp) else bp, st0)
			e.lastBeam = beam
			e.beamedT = 0.4
			var pre: int = int(e.lvl)
			if pre == BLAZING and e.critCd <= 0:
				e.critCd = DATA.beam.critPopCooldown
				G.fx.sparks(e.x, e.y + 1.2 * e.scale, e.z, 10, true, 5)
				G.audio.playAt("crit", e.x, e.z)
				G.stats.crits += 1
				damage_enemy(G, e, DATA.beam.critPop, "beam")
				if e.dead: break
			damage_enemy(G, e, st.beamDps * dt * beam_mul(G, bp), "beam")
			if e.dead: break
			slow = 0.8 if e.type == "lampEater" else st.beamSlow
			var dx: float = e.x - beam.ox
			var dz: float = e.z - beam.oz
			var d := GMath.hypot(dx, dz)
			if d == 0: d = 1
			# focus: 0 at the cone's edge, 1 dead centre. A centred beam shoves much harder.
			var c: float = (dx * beam.dx + dz * beam.dz) / d
			var focus := maxf(0, minf(1, (c - beam.cos) / (1 - beam.cos)))
			e.focus = focus
			var push: float = st.beamPush / D.mass * (0.3 if e.type == "lampEater" else 1.0) * (DATA.beam.focusPushMin + (DATA.beam.focusPushMax - DATA.beam.focusPushMin) * focus)
			e.px += (dx / d) * push * dt * 4; e.pz += (dz / d) * push * dt * 4
			if G.fx.rng.next() < dt * 30:
				var ex: float = e.x + (G.fx.rng.next() - 0.5) * 0.5
				var ey: float = e.y + 0.6 + G.fx.rng.next() * e.scale
				var ez: float = e.z + (G.fx.rng.next() - 0.5) * 0.5
				G.fx.ember(ex, ey, ez, -dx / d * 1.5, 1.5, -dz / d * 1.5, 1.2, e.lvl == BLAZING)
			if e.type == "snuffer" and bi == 0: e.snuffT = maxf(0, e.snuffT - dt * 3)
		if e.dead: continue
		if not nb: e.beamedT -= dt
		beam = bms[0] if nb else G.beam
		st = st0
		var mirrored: bool = G.time - float(JS.nn(e.get("mirrorHitT"), -9.0)) < 0.15   # caught by a mirror post's ray (lamps.js)
		if mirrored:
			slow = minf(slow, 0.8 if e.type == "lampEater" else st.beamSlow); e.beamedT = maxf(e.beamedT, 0.2)
		if e.lvl == BLAZING: damage_enemy(G, e, DATA.light.blazingBurnDps * dt, "burn")
		if e.dead: continue
		if e.lvl <= DIM and e.beamedT <= 0:
			var regen: float = JS.num(D, "regenDark") * (1.0 if e.lvl == DARK else 0.4)
			e.hp = minf(e.maxHp, e.hp + regen * dt)

		# ---- behaviour: desired direction
		var tx: float = P.x
		var tz: float = P.z
		var speed: float = D.speed
		var want := true
		var dpx: float = P.x - e.x
		var dpz: float = P.z - e.z
		var dP := GMath.hypot(dpx, dpz)
		# ---- surge Murk: head for the target lamp and snuff it, unless you're right on top of them
		var surging := false
		# a spent surge (its lamp is out, or it lost it) that isn't fighting you sinks back into the Murk after a while
		if JS.truthy(e.get("surge")) and not JS.truthy(e.get("goal")) and e.type != "lampEater":
			e.spentT = JS.num(e, "spentT") + dt if dP > 16 else 0.0
			if e.spentT > 12:
				e.dead = true; e.deadT = 0.0; G.fx.puff(e.x, 0.8, e.z, 4, 1.2, true, 1)
				continue
		if JS.truthy(e.get("goal")) and e.type != "snuffer" and e.type != "lampEater":
			var l: Dictionary = e.goal
			if JS.same(l.get("lit"), false) or (l.get("kind") == "planted" and not JS.has(G.lamps, l)): e.goal = null   # already snuffed: the surge spent, now they hunt you
			elif JS.same(l, G.world.hearth): e.goal = null
		var pinned := _gt(e, "pinUntil", G.time)   # v8.7 Snap Trap: can't move, strike or snuff
		if JS.truthy(e.get("goal")) and not pinned and e.type != "snuffer" and e.type != "lampEater" and dP > 6 and not (e.state == "tell" or e.state == "lunge" or e.state == "windup"):
			surging = true
			var l: Dictionary = e.goal
			var dl := GMath.hypot(l.x - e.x, l.z - e.z)
			tx = l.x; tz = l.z
			if dl < 2.2 and e.rise >= 1 and l.get("kind") == "decoy":
				want = false
				if not e.beamed: l.snuffing = true
			elif dl < 2.2 and e.rise >= 1:
				want = false
				if not e.beamed:
					l.surgeSnuff = JS.num(l, "surgeSnuff") + dt; l.surgeTouch = G.time
				if _gt(l, "wardT", G.time) and float(Cards.tlv(G, "ward_coils")) >= 3:
					damage_enemy(G, e, float(JS.or_(Cards.tnum(G, "ward_coils", "dps"), 0.0)) * dt, "ward")
					if e.dead: continue
				var f := minf(1, JS.num(l, "surgeSnuff") / (DATA.surge.snuffTime * float(Cards.snuff_slow(G, "lamp"))))
				if G.fx.rng.next() < dt * 4: G.fx.groundArc(l.x, l.z, 1.3, 0, PI * f, 0.14, 0.4, 0.95, 0.9, 0.9, maxf(1, GMath.js_round(12 * f)))
				if G.fx.rng.next() < dt * 10: G.fx.puff(l.x, 1 + G.fx.rng.next() * 2, l.z, 1, 1, true, 1.4)
				if f >= 1:   # one lamp per surge: then they hunt you
					_snuff_goal(G, l); e.goal = null
		# v8.2 the Bell ability: pulled toward the bell for a few seconds; Bell III stuns them once they reach Lit light
		if pinned:
			surging = true; want = false
		elif e.type != "lampEater" and _gt(e, "stunUntil", G.time):
			surging = true; want = false
		elif e.type != "lampEater" and _gt(e, "pullUntil", G.time):
			surging = true; tx = e.pullX; tz = e.pullZ; speed = D.speed * 1.25
			want = GMath.hypot(tx - e.x, tz - e.z) > 1.2
			if e.state == "watch" or e.state == "scatter": e.state = "approach"
			if JS.flag(e, "pullStun") and not JS.flag(e, "stunned") and e.lvl >= LIT:
				e.stunned = true; e.stunUntil = G.time + DATA.abilities.bellStun; G.fx.sparks(e.x, 1.2, e.z, 8, true, 2)
		var watching := false
		if not surging and (e.state == "watch" or e.state == "scatter"):
			var w = _watch_step(G, e, P, dt, dpx, dpz, dP)
			if w != null:
				watching = true; tx = w.tx; tz = w.tz; speed = w.speed; want = w.want
				if e.type == "wisp": Wisp.wisp_watch_y(e)
		# ---- per-type behaviour (wisp.gd, gloam.gd, snuffer.gd, lamp_eater.gd): reads and updates the steering in sv
		if surging or watching:
			pass   # steering below
		else:
			var sv := {P = P, D = D, dt = dt, dpx = dpx, dpz = dpz, dP = dP, guttering = guttering, beam = beam, tx = tx, tz = tz, speed = speed, want = want}
			if e.type == "wisp": Wisp.update_wisp(G, e, sv)
			elif e.type == "gloam": Gloam.update_gloam(G, e, sv)
			elif e.type == "snuffer":
				if Snuffer.update_snuffer(G, e, sv): continue
			elif e.type == "lampEater": LampEater.update_lamp_eater(G, e, sv)
			tx = sv.tx; tz = sv.tz; speed = sv.speed; want = sv.want

		if surging and e.type == "wisp": Wisp.wisp_surge_y(e)

		# ---- move: straight at the target when the way is clear, else along the nav field (around the blocks)
		# v8.11: the clear-way test uses the Murk's own width against the real buildings, and along the field it aims at
		# the furthest point it can walk to in a straight line (string-pulling)
		e.navOn = false
		if want and e.state != "retreat" and e.rise >= 0.6:
			var nav: Dictionary = G.world.nav
			var dT := GMath.hypot(tx - e.x, tz - e.z)
			var rw: float = D.radius * minf(e.scale, 1.2) * 0.85
			# (v8.8: or when the straight line looked clear but a building corner is stopping it: e.stallT)
			if dT > 1.2 and (dT > 16 or JS.num(e, "stallT") > 0.3 or not Nav.clear_line(nav, e.x, e.z, tx, tz) or (e.type != "lampEater" and not Nav.clear_path(G.world, e.x, e.z, tx, tz, rw))):
				var nearP := GMath.hypot(tx - P.x, tz - P.z) < 4
				var ax: float = P.x if nearP else tx
				var az: float = P.z if nearP else tz
				var field := Nav.field_to(nav, ax, az, G.time, 0.4 if nearP else 1.0)
				var stp: Array = Nav.step_along(nav, field, e.x, e.z) if e.type == "lampEater" else Nav.look_ahead(G.world, nav, field, e.x, e.z, rw, 8)
				tx = stp[0]; tz = stp[1]
				e.navOn = true
		var ddx: float = tx - e.x
		var ddz: float = tz - e.z
		var dl := GMath.hypot(ddx, ddz)
		if dl == 0: dl = 1
		ddx /= dl; ddz /= dl
		# separation. v8.11: a neighbour in the way is slid round (sideways, on the side we are already heading) instead of
		# pushed straight back, and one behind doesn't hold us up, so a pack flows through a doorway rather than jamming in it.
		var sepX := 0.0
		var sepZ := 0.0
		for o in list:
			if JS.same(o, e) or o.dead: continue
			var sx: float = e.x - o.x
			var sz: float = e.z - o.z
			var s2 := sx * sx + sz * sz
			var rr: float = (D.radius + o.D.radius) * 1.1
			if s2 >= rr * rr or s2 < 1e-6: continue
			var s := sqrt(s2)
			var ax := sx / s
			var az := sz / s
			var over := 1 - s / rr
			var ahead := -(ddx * ax + ddz * az)   # > 0: it is in front of us
			if ahead > 0:
				var txn := -az
				var tzn := ax
				var side := txn * ddx + tzn * ddz
				if side < 0 or (absf(side) < 0.1 and e.id > o.id):
					txn = -txn; tzn = -tzn
				sepX += txn * ahead * 1.2 + ax * over * 0.6; sepZ += tzn * ahead * 1.2 + az * over * 0.6
			else:
				sepX += ax * (0.25 + over * 0.6); sepZ += az * (0.25 + over * 0.6)
		if sepX != 0 or sepZ != 0:
			ddx += sepX; ddz += sepZ
			var l3 := GMath.hypot(ddx, ddz)
			# never let the push-apart cancel the step (that was the dead stop behind a neighbour): keep moving at least sideways
			if l3 > 1e-3:
				ddx /= l3; ddz /= l3
		# steer around round obstacles (the lighthouse / beacon) instead of pinning against them
		for o in G.world.obstacles:
			var rx: float = e.x - o.x
			var rz: float = e.z - o.z
			var d := GMath.hypot(rx, rz)
			if d == 0: d = 1e-3
			var clear: float = o.r + D.radius * e.scale + 0.6
			if d > clear + 3.5: continue
			var inward := -(ddx * rx + ddz * rz) / d           # >0: heading toward the obstacle
			var lateral := absf(ddx * rz - ddz * rx)             # how far the straight path passes from its centre
			if inward <= 0.1 or lateral > clear or GMath.hypot(tx - e.x, tz - e.z) < d - o.r: continue
			# tangent on the side the target is on
			var txn := -rz / d
			var tzn := rx / d
			if (tx - e.x) * txn + (tz - e.z) * tzn < 0:
				txn = -txn; tzn = -tzn
			var w := minf(1, (clear + 3.5 - d) / 3.5) * inward
			ddx = ddx * (1 - w) + txn * w + rx / d * w * 0.3; ddz = ddz * (1 - w) + tzn * w + rz / d * w * 0.3
			var l2 := GMath.hypot(ddx, ddz)
			if l2 == 0: l2 = 1
			ddx /= l2; ddz /= l2
		# (v8.11: it starts walking over the last part of its rise instead of standing up and only then setting off)
		if e.rise < 0.6: want = false
		elif e.rise < 1: speed *= e.rise
		e.steerX = tx; e.steerZ = tz; e.wantMove = want   # (read by the aidebug view only)
		if G.lamps.size() and _in_slow_bell(G, e): speed *= 0.5   # Bell Lamp III: Murk in its ring move at half speed
		var sp: float = speed * slow * (DATA.enemies.gutterSlow if guttering else 1.0) if want else 0.0
		var k := minf(1, dt * 6)
		e.vx += (ddx * sp - e.vx) * k; e.vz += (ddz * sp - e.vz) * k
		e.px *= maxf(0, 1 - dt * 4); e.pz *= maxf(0, 1 - dt * 4)
		if _gt(e, "pinUntil", G.time):   # pinned: held where it stands
			e.vx = 0.0; e.vz = 0.0; e.px = 0.0; e.pz = 0.0
		var nx: float = e.x + (e.vx + e.px) * dt
		var nz: float = e.z + (e.vz + e.pz) * dt
		var wx: float = nx - e.x
		var wz: float = nz - e.z
		var cw := World.clamp_walkable(G.world, nx, nz, D.radius * minf(e.scale, 1.2))
		nx = cw[0]; nz = cw[1]
		# v8.8 STALLED: it wants to move but a wall takes most of the step (the straight line clipped a corner the 1 m grid
		# missed). After 0.3 s it follows the nav field instead (above) until it has moved freely for a while.
		var ww := wx * wx + wz * wz
		if want and ww > 1e-4 and (nx - e.x) * (nx - e.x) + (nz - e.z) * (nz - e.z) < ww * 0.09: e.stallT = minf(2, JS.num(e, "stallT") + dt)
		elif JS.truthy(e.get("stallT")): e.stallT = maxf(0, e.stallT - dt * 0.25)
		# v8.8 STUCK INSIDE A HOUSE: if its centre ends up inside a building / the water / an obstacle, put it on the
		# nearest walkable cell.
		if e.type != "lampEater" and not World.walkable_at(G.world, nx, nz, 0.05):
			var nav: Dictionary = G.world.nav
			var c := Nav.nearest_walkable(nav, nx, nz)
			nx = Nav.cell_x(nav, c); nz = Nav.cell_z(nav, c)
		e.x = nx; e.z = nz
		# face movement / player
		var faceX := dpx
		var faceZ := dpz
		if e.type == "snuffer" and JS.truthy(e.get("target")):
			faceX = e.target.x - e.x; faceZ = e.target.z - e.z
		var ll = e.get("drinkLamp") if e.state == "drink" else (e.get("lungeLamp") if (e.state == "lampTell" or e.state == "lampLunge") else null)
		if e.type == "lampEater" and JS.truthy(ll):
			faceX = ll.x - e.x; faceZ = ll.z - e.z
		if e.type == "wisp" and (e.state == "tell" or e.state == "lunge"):
			faceX = float(JS.nn(e.get("lockX"), P.x)) - e.x; faceZ = float(JS.nn(e.get("lockZ"), P.z)) - e.z
		var gw: bool = e.type == "gloam" and e.state == "windup"
		var yawT: float = e.windYaw if gw else atan2(faceX, faceZ)
		e.yaw += GMath.angle_wrap(yawT - e.yaw) * minf(1, dt * (20.0 if gw else 8.0))
		e.strikeT = maxf(0, JS.num(e, "strikeT") - dt)

		# for the view (it poses the mesh from these each frame); the hit flash fades here
		e.flash = maxf(0, e.flash - dt * 4)
		e.mirrored = mirrored; e.guttering = guttering
		if e.beamed and G.time - e.lastHitSnd > 0.12:
			e.lastHitSnd = G.time; G.audio.playAt("sizzle", e.x, e.z, e.lvl == BLAZING)
	# a lamp nobody is snuffing recovers
	for arr in [G.world.streetLamps, G.lamps]:
		for l in arr:
			if _gt(l, "surgeSnuff", 0.0) and G.time - JS.num(l, "surgeTouch") > 0.3: l.surgeSnuff = maxf(0, l.surgeSnuff - dt * 0.5)


# v8.5: lights being snuffed, for the minimap (host here; co-op clients fill it from the snapshot in net.js)
static func mark_snuff(G: Dictionary, id, x: float, z: float, f: float):
	if not JS.truthy(G.get("snuffMarks")): G.snuffMarks = {}
	G.snuffMarks[id] = {x = x, z = z, f = f, t = G.time}
