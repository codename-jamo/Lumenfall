class_name LampEater
extends RefCounted
## rules/enemies/lampEater.js. The Lamp-Eater (night 3 boss): drinks lamps to heal and grow, lunges at lamps after a
## tell, slams you when close, spawns wisps, and roars into a faster phase 2 at half health. Called from
## Enemies.update_enemies with the steering state `sv` ({tx, tz, speed, want} in/out).


static func update_lamp_eater(G: Dictionary, e: Dictionary, sv: Dictionary):
	var P: Dictionary = sv.P
	var D: Dictionary = sv.D
	var dt: float = sv.dt
	var dpx: float = sv.dpx
	var dpz: float = sv.dpz
	var dP: float = sv.dP
	e.spawnT -= dt
	e.lungeCd = JS.num(e, "lungeCd") - dt
	if JS.flag(e, "phase2"): sv.speed *= D.phase2Speed
	# v8.13 co-op pressure (#33 "the boss needs to be harder to kill"): every extra lamplighter adds coopWisps to each
	# spawn and coopPhase2Wisps to the roar's ring, and a drunk lamp heals in proportion to its team-scaled health
	var players = G.get("players")
	var extra: int = maxi(0, (players.size() if players != null and players.size() > 0 else 1) - 1)
	if e.spawnT <= 0:
		e.spawnT = D.spawnWispEvery
		for k in 2 + extra * int(JS.num(D, "coopWisps")):
			var wx: float = e.x + (G.rng.next() - 0.5) * 4
			var wz: float = e.z + (G.rng.next() - 0.5) * 4
			G.spawnNear.call("wisp", wx, wz)
	# phase change at half health: it roars, throws out a ring of wisps, then drinks faster and walks faster
	if not JS.flag(e, "phase2") and e.hp < e.maxHp * D.phase2At:
		e.phase2 = true; e.state = "roar"; e.roarEnd = e.t + 1.3
		G.fx.addShake(1.0); G.ui.flash(0.25)
		G.audio.playAt("growl", e.x, e.z, true); G.audio.playAt("phase", e.x, e.z)   # Godot: from the creature (the web plays it centred)
		G.ui.toast("The Lamp-Eater roars: it hungers faster now!", "bad")
		G.fx.puff(e.x, 0.3, e.z, 24, 3, true, 1.5)
		var k := 0
		var ring: float = D.phase2Wisps + extra * JS.num(D, "coopPhase2Wisps")
		while k < ring:
			var ang: float = k / ring * PI * 2
			var w = G.spawnNear.call("wisp", e.x + sin(ang) * 4.5, e.z + cos(ang) * 4.5)
			if JS.truthy(w): w.rise = 0.5
			k += 1
	if e.state == "roar":
		sv.want = false
		# shock rings rolling out from its feet
		var f: float = 1 - (e.roarEnd - e.t) / 1.3
		for r in 3:
			var rr: float = fmod(f * 3 + r / 3.0, 1.0) * 7 + 1
			G.fx.groundArc(e.x, e.z, rr, 0, PI, 0.2, 0.5, 1, 0.88, 0.8 * (1 - rr / 8), 14)
		if G.fx.rng.next() < dt * 40:
			var gx: float = e.x + (G.fx.rng.next() - 0.5)
			var gz: float = e.z + (G.fx.rng.next() - 0.5)
			var vx: float = (G.fx.rng.next() - 0.5) * 6
			var vz: float = (G.fx.rng.next() - 0.5) * 6
			G.fx.glow.emit(gx, 3.4 * e.scale, gz, vx, 4, vz, 0.6, 0.5, 1, 0.88, 1, 0.3, 0.05, 6)
		if e.t > e.roarEnd: e.state = "approach"
	elif e.state == "drink":
		sv.want = false
		var l = e.get("drinkLamp")
		if not JS.truthy(l) or not JS.truthy(l.get("lit")): e.state = "approach"
		else:
			if G.fx.rng.next() < dt * (60 if JS.flag(e, "phase2") else 30): G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 1.2, 0.8, (e.z - l.z) * 1.2, 0.6, 1, 0.75, 0.4, 1, 0.3, 0.05, 0)
			if e.t > e.drinkEnd:
				if l.get("kind") == "planted": Lamps.remove_lamp(G, l)
				else: Lamps.snuff_street_lamp(G, l)
				e.hp = minf(e.maxHp, e.hp + D.drinkHeal * (float(JS.or_(G.get("bossHp"), 1.0)) if extra and JS.truthy(D.get("coopDrinkScale")) else 1.0))   # heals, but never past its starting health
				e.scale = minf(1.6, e.scale + D.drinkGrow)
				G.audio.playAt("gulp", e.x, e.z); G.ui.toast("The Lamp-Eater drinks a lamp and grows", "bad")
				e.state = "approach"
	elif e.state == "lampTell" or e.state == "lampLunge":
		var l = e.get("lungeLamp")
		if not JS.truthy(l) or not JS.truthy(l.get("lit")):
			e.state = "approach"
		else:
			var dl := GMath.hypot(l.x - e.x, l.z - e.z)
			# tell: a heavy teal tether from its maw to the lamp + a dashed lane on the ground
			var tellF: float = 1 - maxf(0, e.tellEnd - e.t) / e.tellDur if e.state == "lampTell" else 1.0
			var pulse: float = 0.5 + 0.5 * sin(G.time * (10 + 20 * tellF))
			G.fx.dashLine(e.x, 3.4 * e.scale, e.z, l.x, 2.4, l.z, 0.14, 0.5, 1, 0.88, 0.5 + 0.5 * pulse, 0.5, G.time * 6, false)
			G.fx.dashLine(e.x, 0.06, e.z, l.x, 0.06, l.z, 1.6 * e.scale * (0.4 + 0.6 * tellF), 0.35, 0.9, 0.82, 0.18 + 0.2 * tellF, 0.8, G.time * 4, true)
			if e.state == "lampTell":
				sv.want = false
				if G.fx.rng.next() < dt * 25: G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 0.6, 0.5, (e.z - l.z) * 0.6, 0.5, 0.5, 1, 0.88, 1, 0.25, 0.05, 0)
				if e.t > e.tellEnd:
					e.state = "lampLunge"; e.lungeEnd = e.t + 2.0; G.audio.playAt("slam", e.x, e.z, 0.6); G.fx.addShake(0.35)
			else:
				sv.tx = l.x; sv.tz = l.z; sv.speed = D.lungeSpeed
				if G.fx.rng.next() < dt * 20: G.fx.puff(e.x, 0.2, e.z, 1, 2, true, 0.4)
				if dl < 1.6 * e.scale + 0.5 and l.get("kind") == "decoy":   # v8.7: a wasted lunge
					Tinkerer.burst_decoy(G, l, "boss"); e.state = "approach"; e.lungeCd = 3.0; G.stats.decoyLunges = JS.num(G.stats, "decoyLunges") + 1
				elif dl < 1.6 * e.scale + 0.5:
					e.state = "drink"; e.drinkLamp = l; e.drinkEnd = e.t + D.drinkTime * (D.phase2DrinkMult if JS.flag(e, "phase2") else 1.0); e.lungeCd = 3.0
				elif e.t > e.lungeEnd:
					e.state = "approach"; e.lungeCd = 2.0
	elif e.state == "windup":
		sv.want = false
		var w: float = 1 - maxf(0, e.windEnd - e.t) / D.windup
		G.fx.groundArc(e.x, e.z, D.slamRange * e.scale, 0, PI, 0.22, 1, 0.38, 0.1, 0.5 + 0.5 * w, 16)
		G.fx.groundArc(e.x, e.z, D.slamRange * e.scale * w, 0, PI, 0.1, 1, 0.55, 0.2, 0.6, 1)
		if e.t > e.windEnd:
			e.state = "approach"; e.cd = D.cooldown
			G.fx.addShake(0.5); G.audio.playAt("slam", e.x, e.z, 1)
			G.fx.puff(e.x, 0.2, e.z, 16, 2.5, true, 0.6)
			if dP < D.slamRange * e.scale:
				G.hurtPlayer.call(D.slamDamage, e.x, e.z, "boss", P)
				if not JS.flag(P, "remote"):
					var dPn: float = dP if dP != 0 else 1.0
					P.kx = float(P.get("kx", NAN)) + dpx / dPn * 9; P.kz = float(P.get("kz", NAN)) + dpz / dPn * 9
	else:
		# find a lamp to drink
		var lamp = null
		var bd: float = D.drinkRange * D.drinkRange
		for l in G.lamps:
			if JS.truthy(l.get("lit")):
				var d: float = (l.x - e.x) * (l.x - e.x) + (l.z - e.z) * (l.z - e.z)
				if d < bd:
					bd = d; lamp = l
		# v8.7 a Decoy Lamp in reach comes first (it pops when the lunge lands: no drink, no heal)
		var dc = Tinkerer.nearest_decoy(G, e.x, e.z, D.drinkRange)
		if JS.truthy(dc):
			lamp = dc; bd = (dc.x - e.x) * (dc.x - e.x) + (dc.z - e.z) * (dc.z - e.z)
		var dL := sqrt(bd)
		var reach: float = 1.6 * e.scale + 0.5
		if lamp != null and dP > 3.5:
			sv.tx = lamp.x; sv.tz = lamp.z
			if dL < reach and lamp.get("kind") == "decoy":
				Tinkerer.burst_decoy(G, lamp, "boss"); e.lungeCd = 3.0
			elif dL < reach:
				e.state = "drink"; e.drinkLamp = lamp; e.drinkEnd = e.t + D.drinkTime * (D.phase2DrinkMult if JS.flag(e, "phase2") else 1.0); G.audio.playAt("growl", e.x, e.z, true)
			elif dL < D.lungeRange and e.lungeCd <= 0:
				e.state = "lampTell"; e.lungeLamp = lamp; e.tellDur = D.lungeTell * (0.7 if JS.flag(e, "phase2") else 1.0); e.tellEnd = e.t + e.tellDur
				G.audio.playAt("growl", e.x, e.z, true); G.audio.playAt("telegraph", e.x, e.z, "lampEater", e.tellDur)   # Godot: from the creature (the web plays it centred)
		elif dP < D.slamRange * e.scale * 0.85 and e.cd <= 0:
			e.state = "windup"; e.windEnd = e.t + D.windup; G.audio.playAt("growl", e.x, e.z, true); G.audio.playAt("telegraph", e.x, e.z, "lampEater", D.windup)   # Godot: from the creature (the web plays it centred)
