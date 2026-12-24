class_name Run
extends RefCounted
## rules/run.js: the run: 3 nights. Each night is a seeded district (Reclaim): push your chain of light from the Hearth
## to the great beacon, light it while it is connected and hold its ring ~30 s, then the dawn draft. Night 3 ends with
## the Lamp-Eater. Line for line with the web build (see docs/GODOT_PORT.md, "Port conventions (M2)").


# re-exported from cards.js (keep these forwarding functions in the port)
static func base_stats() -> Variant:
	return Cards.base_stats()


static func compute_stats(cards = [], cls = null, team = null, solo = true) -> Variant:
	return Cards.compute_stats(cards, cls, team, solo)


# this night's DATA.nights entry (the First Round tutorial has its own: FirstRound.NIGHT)
static func night_data(G: Dictionary, idx = null) -> Dictionary:
	if G.get("fr") != null: return FirstRound.NIGHT
	return GameData.DATA.nights[int(G.night if idx == null else idx)]


# Each player's stats: their class + their own cards + every TEAM card anyone holds (folded into everyone's stats).
static func compute_all_stats(G: Dictionary):
	G.computeAllStats = func(g): Run.compute_all_stats(g)
	var Ps: Array = G.players
	var team := {}
	for P in Ps:
		var seen := {}
		for id in P.cards:
			if seen.has(id): continue
			seen[id] = true
			var c = Cards.CARD.get(id)
			if JS.truthy(c) and c.get("tag") == "team": team[id] = maxf(JS.num(team, id), Cards.lv(P, id))
	for P in Ps:
		P.stats0 = Cards.compute_stats(P.cards, P.cls, team, Ps.size() < 2)
		# the lamp types this player can plant (kept in place: G.unlockedLamps aliases it)
		var types: Array = Cards.lamp_types(P)
		P.unlocked.clear(); P.unlocked.append_array(types)
		if not JS.has(types, P.lampType): P.lampType = types[0]
	G.stats0 = G.player.stats0


# The players: solo = one; co-op = G.roster [{id, name, color, remote, replica, peer}] set up by net.js.
# G.player / G.beam / G.stats0 / G.cards / G.unlockedLamps are the LOCAL player's (main.js swaps them to each player
# in turn while the host simulates that player).
static func _make_players(G: Dictionary) -> void:
	var DATA: Dictionary = GameData.DATA
	var roster: Array = G.roster if JS.truthy(G.get("roster")) and JS.truthy(G.get("coop")) else [{id = 0.0}]
	var C: Dictionary = DATA.coop
	var mk := func(r):
		var P := Player.make_player()
		var rid := int(r.id)
		P.id = float(r.id); P.name = JS.or_(r.get("name"), C.names[rid % C.names.size()]); P.color = JS.or_(r.get("color"), C.colors[rid % C.colors.size()])
		P.remote = JS.flag(r, "remote"); P.replica = JS.flag(r, "replica"); P.peer = r.get("peer")
		var rcls = r.get("cls")
		if rcls != null and JS.truthy(DATA.classes.get(rcls)): P.cls = rcls
		else: P.cls = DATA.classOrder[rid % DATA.classOrder.size()] if JS.truthy(G.get("coop")) else JS.or_(G.get("cls"), DATA.defaultClass)
		P.cards = Cards.start_cards(P.cls); P.unlocked = []; P.beam.P = P; P.offers = []; P.owed = 0.0
		P.lampType = Cards.class_of(P).lamp
		return P
	G.players = roster.map(mk)
	var local_id := JS.num(G, "localId")
	G.local = null
	for P in G.players:
		if JS.same(P.id, local_id):
			G.local = P
			break
	if G.local == null: G.local = G.players[0]
	G.player = G.local; G.beam = G.local.beam; G.cards = G.local.cards; G.unlockedLamps = G.local.unlocked
	team_scales(G)


# v8.8 player-count scaling: solo a little gentler; each extra lamplighter brings more Murk (caps, surge sizes) and
# tougher Murk (health), since every player adds a beam (the boss: G.bossHp). Call again when the team changes (a player leaves).
static func team_scales(G: Dictionary):
	var DATA: Dictionary = GameData.DATA
	var C: Dictionary = DATA.coop
	var n: float = G.players.size() if JS.truthy(G.get("players")) and G.players.size() > 0 else 1.0
	G.coopScale = C.soloScale if n < 2 else 1 + C.scalePerExtraPlayer * (n - 1)
	G.murkHp = 1.0 if n < 2 else 1 + C.hpPerExtraPlayer * (n - 1)
	# v8.9 the Lamp-Eater has its own, steeper factor (instead of murkHp): a 3-player team melted it on v8.7.
	# A player leaving mid-fight scales a live boss down by the same share (its health fraction stays).
	var BD: Dictionary = DATA.enemies.lampEater
	var prev: float = JS.or_(G.get("bossHp"), 1.0)
	G.bossHp = 1.0 if n < 2 else 1 + BD.hpPerExtraPlayer * (n - 1)
	if G.bossHp != prev:
		for e in JS.or_(G.get("enemies"), []):
			if e.type != "lampEater" or JS.flag(e, "dead"): continue
			var k: float = G.bossHp / prev
			e.hp *= k; e.maxHp *= k


# fr: the First Round tutorial's state (FirstRound.make_first_round), else null
static func new_run(G: Dictionary, seed: float, fr = null):
	G.fr = fr
	G.seed = seed
	# every run starts its clock at 0 (G.time drives timers and some light flicker the rules read, so how long the title
	# screen was up must not matter) and with no ability effects left over from the last run
	if G.get("netRole") != "client": G.time = 0.0
	G.flares = []; G.sanct = []; G.bells = []
	# Ledger perks + Murk Pacts: DATA overrides, restored and re-applied every run (none in #test mode or co-op)
	G.meta = Meta.apply_meta({testMode = true} if fr != null else G)   # (none in the First Round either)
	G.daily = JS.same(seed, Meta.daily_seed())
	G.runLog = {saved = [], lost = []}; G.metaRecorded = false
	G.rng = Rng.new(GMath.hash_seed([seed, "run"]))
	G.night = 0.0
	_make_players(G)
	compute_all_stats(G)
	Bar.init_bar(G)
	G.stats = {saved = 0.0, lost = 0.0, kills = 0.0, bursts = 0.0, crits = 0.0, overheats = 0.0, lampsRelit = 0.0, lampsPlanted = 0.0, damageTaken = 0.0, time = 0.0,
		surges = 0.0, surgeSnuffed = 0.0, guttered = 0.0, reclaimedMax = 0.0}
	start_night(G, 0)


# v8.10 FIRST ROUND (flag firstRound): the scripted tutorial street, solo. then: "run" or "title" (the screens decide).
static func new_first_round(G: Dictionary, then := "run"):
	new_run(G, 1.0, FirstRound.make_first_round(then))


static func start_night(G: Dictionary, idx):
	var DATA: Dictionary = GameData.DATA
	var ii := int(idx)
	G.night = float(idx)
	var N: Dictionary = night_data(G, idx)
	G.rng = Rng.new(GMath.hash_seed([G.seed, "nightplay", float(idx)]))
	if JS.truthy(G.get("world")): G.worldView.hide(G.world)
	for l in G.lamps.duplicate(): Lamps.remove_lamp(G, l, "quiet")
	Enemies.clear_enemies(G, false)
	G.pendingBursts.clear()
	G.fx.reset()
	G.world = FirstRound.first_round_world() if G.get("fr") != null else World.generate_night(G.seed, ii, N)
	Nav.build_nav(G.world)
	G.world.reach = Nav.check_reachable(G.world)
	if not G.world.reach.ok: push_warning("district reachability check failed %s" % [G.world.reach.get("unreachable")])
	G.worldView.show(G.world)
	G.chain = Chain.make_chain()
	Bar.night_bar(G)
	G.pickups = []; G.hearthLampT = 0.0
	Tinkerer.clear_tinker(G)   # v8.7: the Tinkerer's traps, decoy and splices fold up at dawn
	G.surge.reset(N)
	var H: Dictionary = G.world.hearth
	for P in G.players:
		var keepType = P.lampType
		var keep := {}
		for k in Player.KEEP:
			if P.has(k): keep[k] = P[k]
		P.merge(Player.make_player(), true)
		P.merge(keep, true)
		var off: Array = DATA.coop.spawn[int(P.id) % DATA.coop.spawn.size()] if G.players.size() > 1 else [1.5, 4.2]
		P.x = H.x + off[0]; P.z = H.z + off[1]; P.yaw = PI # just north of the brazier, facing north into the district
		P.lampType = keepType if JS.has(P.unlocked, keepType) else P.unlocked[0]
		P.oil = float(P.stats0.maxOil); P.lamps = float(P.stats0.maxLamps)
		var gr := Player.glow_radii(P, P.stats0)
		P.glowR = gr[0]; P.litR = gr[1]
	G.beam = G.player.beam
	G.nightStats = {saved = 0.0, lost = 0.0, houses = float(G.world.houses.size()), time = 0.0, reclaimed = 0.0}
	G.spawnT = float(N.spawn.firstDelay); G.waveT = 0.0; G.phase = "walk"; G.phaseT = 0.0; G.inStandRing = false
	G.standBells = 0.0; G.beaconHinted = false; G.murkDebt = 0.0; G.murkT = 0.0
	# Ledger perk: the street lamps nearest the Hearth are already burning
	if JS.truthy(G.get("meta")) and JS.flag(G.meta.flags, "prelitFirst"):
		for l in G.world.streetLamps:
			if GMath.hypot(l.x - H.x, l.z - H.z) < 15:
				l.barDone = true; Lamps.relight_street_lamp(G, l); G.stats.lampsRelit -= 1
	G.ui.clearHints(); G.ui.sticky = null
	G.ui.banner(String(N.name).to_upper(), N.title, 5)
	G.ui.fade(false)
	G.audio.nightStart()
	if G.get("fr") != null: FirstRound.setup_first_round(G)
	Tutorial.start_tutorial(G)
	if not JS.truthy(G.get("tut")): G.ui.hint(DATA.hints.move, "move")
	# co-op: night 1 is never the taught street; a few short captions instead
	if JS.truthy(G.get("coop")) and ii == 0:
		for c in DATA.coop.captions: G.ui.caption(c, null)


static func start_stand(G: Dictionary):
	var DATA: Dictionary = GameData.DATA
	if G.phase != "walk": return
	G.phase = "stand"; G.phaseT = 0.0
	var b: Dictionary = G.world.beacon
	b.progress = 0.001
	G.world.glass.setAttr("aState", b.get("part"), [4.0])
	for P in G.players: P.lamps = maxf(P.lamps, minf(P.stats0.maxLamps, P.lamps + 1))
	G.waveT = 1.5
	# every household a Snuffer took this night comes back as Murk at the stand
	G.murkDebt = G.nightStats.lost * DATA.houses.lostExtraEnemies; G.murkT = 3.0
	G.audio.beaconStart()
	if G.audio.has_method("surgeWarn"): G.audio.surgeWarn()
	G.ui.clearHints()
	G.ui.banner("HOLD THE BEACON", "The harbour lighthouse" if JS.truthy(G.world.get("isHarbour")) else night_data(G).title, 1e9)
	G.ui.hint(DATA.hints.stand, "stand", true)
	if G.murkDebt > 0: G.ui.toast("The lost come back as Murk: +%s" % JS.str(G.murkDebt), "bad")


static func _finish_stand(G: Dictionary) -> void:
	Tutorial.end_tutorial(G)
	var W: Dictionary = G.world
	var b: Dictionary = W.beacon
	b.lit = true; b.progress = 1.0
	G.fx.burst(b.x, b.z, 12)
	G.fx.addShake(0.4)
	G.audio.burst(); G.audio.houseSaved()
	Enemies.clear_enemies(G, true)
	G.ui.clearHints()
	if G.get("fr") != null:
		FirstRound.finish_first_round(G); return
	if JS.truthy(W.get("isHarbour")):
		b.lighthouse = true
		G.phase = "bossIntro"; G.phaseT = 0.0
		G.ui.banner("THE LAMP-EATER", "Burn its core with Blazing light", 1e9)
	else:
		for h in W.houses:
			if h.state == "dark": Houses.lose_house(G, h, "dawn")
		Meta.tally_night(G)
		G.phase = "dawnT"; G.phaseT = 0.0
		G.ui.banner("DAWN", "The district is yours \u00B7 %s%% reclaimed" % JS.str(GMath.js_round(G.nightStats.reclaimed * 100)), 1e9)
		G.audio.dawn()


# A dark, reachable spot at path distance [minD, maxD] from (x, z). opts.notReclaimed keeps it off your chain's ground.
static func spot_by_path(G: Dictionary, x: float, z: float, minD: float, maxD: float, opts := {}) -> Variant:
	var W: Dictionary = G.world
	var nav: Dictionary = W.nav
	var Ps: Array = G.players if JS.truthy(G.get("players")) else [G.player]
	var dist := Nav.field_to(nav, x, z, G.time, 0.5)
	var n: int = nav.n
	var c0 := Nav.nearest_walkable(nav, x, z)
	var i0 := c0 % n
	var j0 := int(floor(float(c0) / n))
	var fallback = null
	for k in 160:
		var i := i0 + int(GMath.js_round((G.rng.next() * 2 - 1) * maxD))
		var j := j0 + int(GMath.js_round((G.rng.next() * 2 - 1) * maxD))
		if i < 0 or j < 0 or i >= n or j >= n: continue
		var c := j * n + i
		var d := dist[c]
		if d == 65535 or d < minD or d > maxD: continue
		var sx := Nav.cell_x(nav, c)
		var sz := Nav.cell_z(nav, c)
		var near := false
		for P in Ps:
			if P.state != "out" and GMath.hypot(sx - P.x, sz - P.z) < maxf(JS.num(opts, "minFromPlayer"), P.glowR + 1.5):
				near = true
				break
		if near: continue
		if Light.world_level_at(G, sx, sz) != Light.DARK: continue
		if JS.flag(opts, "notReclaimed") and JS.truthy(Chain.reclaimed_at(G, sx, sz)):
			fallback = JS.or_(fallback, [sx, sz])
			continue
		return [sx, sz]
	return fallback


static func _alive_count(G: Dictionary) -> int:
	var n := 0
	for e in G.enemies:
		if not JS.flag(e, "dead") and not JS.flag(e, "surge"): n += 1
	return n


static func _lerp(a: float, b: float, t: float) -> float:
	return a + (b - a) * t


static func depth_of(G: Dictionary, P = null) -> float:
	if P == null: P = G.player
	var W: Dictionary = G.world
	return maxf(0, minf(1, GMath.hypot(P.x - W.hearth.x, P.z - W.hearth.z) / (W.E * 0.85)))


# Murk spawn around one standing lamplighter (co-op: a random one each time; solo: you, no extra random draw)
static func _spawn_anchor(G: Dictionary) -> Dictionary:
	var Ps = G.get("players")
	if not JS.truthy(Ps) or Ps.size() < 2: return G.player
	var up: Array = Ps.filter(func(P): return P.alive)
	return up[int(floor(G.rng.next() * up.size()))] if up.size() > 0 else G.player


static func update_run(G: Dictionary, dt: float):
	var DATA: Dictionary = GameData.DATA
	var W = G.world
	var N: Dictionary = night_data(G)
	var K: float = JS.or_(G.get("coopScale"), 1.0)
	var P: Dictionary = G.player
	G.phaseT += dt
	if G.phase in ["walk", "stand", "boss", "bossIntro"]:
		G.stats.time += dt; G.nightStats.time += dt
	if JS.truthy(W): Houses.discover_houses(G)   # v8.8 fog of war (maps only)

	if G.phase == "walk":
		# roaming Murk: more often, more at once and tougher the deeper you are; slower while you stand in connected light
		var held := JS.truthy(Tutorial.tutorial_holds(G)) or G.get("fr") != null   # the First Round sends its own Murk
		# v8: a quiet spell after each spent surge (no roaming spawns)
		if not held and not JS.truthy(G.surge.quiet(G)): G.spawnT -= dt
		if G.spawnT <= 0:
			P = _spawn_anchor(G)
			var S: Dictionary = N.spawn
			var dp := depth_of(G, P)
			G.spawnT = _lerp(S.interval[0], S.interval[1], dp) * (1.0 if JS.flag(P, "inMurk") else DATA.murk.connectedSlow) * G.rng.range_(0.75, 1.25)
			if _alive_count(G) < GMath.js_round(_lerp(S.maxAlive[0], S.maxAlive[1], dp) * K):
				var w := {}
				for k in S.weights[0]: w[k] = _lerp(S.weights[0][k], S.weights[1][k], dp)
				if JS.truthy(w.get("snuffer")): w.snuffer *= snuffer_scale(G)
				var type: String = G.rng.weighted(w)
				# erosion has a ceiling: at most murk.maxSnuffers roaming Snuffers at once (the rest come as Wisps)
				if type == "snuffer":
					var ns := 0
					for e in G.enemies:
						if not JS.flag(e, "dead") and not JS.flag(e, "surge") and e.type == "snuffer": ns += 1
					var snuffers = N.get("snuffers")
					if ns >= (snuffers.max if JS.truthy(snuffers) else DATA.murk.maxSnuffers): type = "wisp"
				var spot = null
				# Snuffers rise in the dark next to your thinnest link nearby (the lamp whose loss cuts off the most): a thin line pays
				if type == "snuffer":
					var M: Dictionary = DATA.murk
					var cands: Array = G.chain.nodes.filter(func(nd): return JS.flag(nd, "connected") and (nd.kind == "street" or nd.kind == "lamp") and JS.num(nd.obj, "cutValue") >= M.snufferHuntMinCut \
						and GMath.hypot(nd.x - P.x, nd.z - P.z) < M.snufferHuntRange)
					JS.sort(cands, func(a, b): return JS.num(b.obj, "cutValue") - JS.num(a.obj, "cutValue"))
					var weak = cands[0] if cands.size() > 0 else null
					if weak != null: spot = spot_by_path(G, weak.x, weak.z, 9, 20, {notReclaimed = true, minFromPlayer = 9.0})
				if spot == null: spot = spot_by_path(G, P.x, P.z, DATA.murk.spawnMin, DATA.murk.spawnMax, {notReclaimed = true, minFromPlayer = 10.0})
				if spot != null:
					var pack = DATA.enemies[type].get("pack")
					var n: int = G.rng.int_(pack[0], pack[1]) if JS.truthy(pack) else 1
					# v8 WATCHERS: out on the Murk's ground, some Wisps/Gloams wait at the edge of your light before they attack
					var Wt: Dictionary = DATA.watchers
					var watch: float = maxf(0, Wt.max - Enemies.watcher_count(G)) if type == "wisp" and JS.flag(P, "inMurk") and not JS.truthy(G.get("tut")) else 0.0
					if JS.truthy(watch) and G.rng.next() >= Wt.share: watch = 0.0
					for k in n:
						var ex: float = spot[0] + (G.rng.range_(-1, 1) if k > 0 else 0.0)
						var ez: float = spot[1] + (G.rng.range_(-1, 1) if k > 0 else 0.0)
						var e = Enemies.spawn_enemy(G, type, ex, ez)
						if k < watch: Enemies.start_watch(G, e, P)
		# no soft-lock: while you carry no lamps and none is waiting at the Hearth, the Hearth kindles a spare (a pickup on its square)
		var H: Dictionary = W.hearth
		var HS: Dictionary = DATA.hearth
		var waiting: bool = G.pickups.any(func(p): return p.get("from") == "hearth")
		if G.players.any(func(Q): return Q.lamps == 0) and not waiting:
			G.hearthLampT = JS.num(G, "hearthLampT") + dt
			if G.hearthLampT >= HS.spareLampEvery:
				G.hearthLampT = 0.0
				G.pickups.append({x = H.x + 1.5, z = H.z + 3.4, kind = "charge", t = 0.0, from = "hearth"})
				G.ui.toast("The Hearth has kindled a spare lamp: fetch it", "good")
				if G.audio.has_method("houseSaved"): G.audio.houseSaved()
		else: G.hearthLampT = 0.0
	elif G.phase == "stand":
		# the final surge: from every side of the beacon
		var S: Dictionary = N.stand
		G.spawnT -= dt
		if G.spawnT <= 0:
			G.spawnT = S.interval * G.rng.range_(0.75, 1.25)
			if _alive_count(G) < GMath.js_round(S.maxAlive * K):
				var spot = spot_by_path(G, W.beacon.x, W.beacon.z, 13, 24)
				if spot != null:
					var type: String = G.rng.weighted(S.weights)
					var pack = DATA.enemies[type].get("pack")
					var n: int = G.rng.int_(pack[0], pack[1]) if JS.truthy(pack) else 1
					for k in n:
						var ex: float = spot[0] + (G.rng.range_(-1, 1) if k > 0 else 0.0)
						var ez: float = spot[1] + (G.rng.range_(-1, 1) if k > 0 else 0.0)
						Enemies.spawn_enemy(G, type, ex, ez)

	if JS.truthy(G.get("tut")):
		var Pc := P
		var spawn_first := func():
			# the taught first enemy: one wisp, a little way off in the dark
			var sp = spot_by_path(G, Pc.x, Pc.z, 9, 15)
			if sp != null: Enemies.spawn_enemy(G, "wisp", sp[0], sp[1])
		var spawn_cutter := func(lamp):
			# the taught cut: one Snuffer rises right beside a middle link of your chain and puts it out
			var a: float = G.rng.next() * PI * 2
			var e = Enemies.spawn_enemy(G, "snuffer", lamp.x + cos(a) * 1.0, lamp.z + sin(a) * 1.0)
			e.scripted = lamp; e.rise = 0.6
			return e
		Tutorial.update_tutorial(G, dt, spawn_first, spawn_cutter)
	if G.get("fr") != null and G.phase in ["walk", "stand"]: FirstRound.update_first_round(G, dt)
	if G.phase == "walk":
		_hints(G)
	elif G.phase == "stand":
		var b: Dictionary = W.beacon
		if G.murkDebt > 0:
			G.murkT -= dt
			if G.murkT <= 0:
				G.murkT = 2.2
				var sp = spot_by_path(G, b.x, b.z, 12, 22)
				if sp != null:
					var e = Enemies.spawn_enemy(G, "gloam" if G.rng.next() < 0.5 else "wisp", sp[0], sp[1])
					e.lost = true
					G.murkDebt -= 1
		G.inStandRing = GMath.hypot(P.x - b.x, P.z - b.z) < DATA.beacon.standRadius
		G.beaconLinked = JS.flag(b, "connected")
		# co-op: any standing lamplighter inside the ring holds it
		var held: bool
		if G.players.size() < 2: held = G.inStandRing
		else: held = G.players.any(func(Q): return Q.alive and GMath.hypot(Q.x - b.x, Q.z - b.z) < DATA.beacon.standRadius)
		if held and G.beaconLinked: b.progress = minf(1, b.progress + dt / N.stand.duration)
		var bells := floorf(b.progress * 6)
		if bells > G.standBells:
			Bar.spawn_bar_embers(G, b.useX, b.useZ, (bells - G.standBells) * DATA.bar.embers.beaconStep, "beacon"); G.standBells = bells; G.audio.beaconBell(bells)
		if b.progress >= 1: _finish_stand(G)
	elif G.phase == "dawnT":
		if G.phaseT > 3.2:
			G.phase = "dawn"; G.onDawn.call()
	elif G.phase == "bossIntro":
		if G.phaseT > 2.5:
			G.phase = "boss"; G.phaseT = 0.0
			# from the land side of the lighthouse square
			var sp = JS.or_(spot_by_path(G, W.beacon.x, W.beacon.z, 9, 14), [W.beacon.x, W.beacon.z - 9])
			var e = Enemies.spawn_enemy(G, "lampEater", sp[0], sp[1])
			e.rise = 0.0
			G.audio.growl(true); G.fx.addShake(0.6)
			G.ui.clearHints()
			G.ui.hint(DATA.hints.boss, "boss", true)
			G.waveT = 6.0; G.bossLampT = 0.0
			# the lit lighthouse hands you a full set of lamps: you'll need them for Blazing light
			var refilled := false
			for Q in G.players:
				if Q.lamps < Q.stats0.maxLamps:
					Q.lamps = float(Q.stats0.maxLamps); refilled = true
			if refilled: G.ui.toast("The lighthouse refills your lamps", "good")
	elif G.phase == "boss":
		var boss = null
		for e in G.enemies:
			if e.type == "lampEater":
				boss = e
				break
		if boss == null or JS.flag(boss, "dead"):
			if not JS.truthy(G.get("bossDeadT")):
				G.bossDeadT = 0.001; G.audio.win(); Enemies.clear_enemies(G, true); G.ui.banner("DAWN OVER THE HARBOUR", "The Lamp-Eater is ash", 1e9)
		if JS.truthy(G.get("bossDeadT")):
			G.bossDeadT += dt
			if G.bossDeadT > 3.5:
				G.phase = "win"; G.onEnd.call(true)
		else:
			# the lit lighthouse keeps handing you lamps: Blazing light is the only thing that hurts the Lamp-Eater
			G.bossLampT = JS.num(G, "bossLampT") + dt
			if G.bossLampT >= DATA.beacon.lighthouseLampEvery:
				G.bossLampT = 0.0
				var handed := false
				for Q in G.players:
					if Q.lamps < Q.stats0.maxLamps:
						Q.lamps += 1; handed = true
				if handed: G.ui.toast("The lighthouse hands you a lamp", "good")
			G.waveT -= dt
			var A = N.get("bossAdds")
			if JS.truthy(A) and G.waveT <= 0:
				G.waveT = A.interval * G.rng.range_(0.8, 1.2)
				if _alive_count(G) < GMath.js_round(A.maxAlive * K) + 1:
					var sp = spot_by_path(G, W.beacon.x, W.beacon.z, 10, 20)
					if sp != null: Enemies.spawn_enemy(G, G.rng.weighted(A.weights), sp[0], sp[1])
	elif G.phase == "frDone":
		# the First Round is over ("You're ready"): the screens show the continue panel
		if G.phaseT > 3:
			G.phase = "frEnd"
			if G.get("onFirstRoundEnd") != null: G.onFirstRoundEnd.call()
	elif G.phase == "snuffed":
		if G.phaseT > 2.6:
			G.phase = "lose"; G.onEnd.call(false)


static func _hints(G: Dictionary) -> void:
	var P: Dictionary = G.player
	var W: Dictionary = G.world
	var H: Dictionary = GameData.DATA.hints
	var ui = G.ui
	if JS.truthy(G.get("tut")) or G.get("fr") != null: return
	for l in W.streetLamps:
		if not JS.truthy(l.get("lit")) and GMath.hypot(l.x - P.x, l.z - P.z) < 7:
			ui.hint(H.relight, "relight", false, func(): return W.streetLamps.any(func(q): return not JS.truthy(q.get("lit")) and GMath.hypot(q.x - P.x, q.z - P.z) < 10))
			break
	for e in G.enemies:
		if not JS.flag(e, "dead") and GMath.hypot(e.x - P.x, e.z - P.z) < 13:
			ui.hint(H.beam, "beam")
			break
	for h in W.houses:
		if h.state == "dark" and GMath.hypot(h.x - P.x, h.z - P.z) < 9:
			ui.hint(H.house, "house", false, func(): return W.houses.any(func(q): return q.state == "dark" and GMath.hypot(q.x - P.x, q.z - P.z) < 12))
			break
	if G.stats.lampsRelit >= 2 and P.lamps > 0: ui.hint(H.plant, "plant")
	if GMath.hypot(W.beacon.x - P.x, W.beacon.z - P.z) < 18 and not JS.truthy(G.get("beaconHinted")):
		G.beaconHinted = true; ui.hint(H.beaconNear, "beaconNear", true, func(): return G.phase == "walk")


# Dawn draft: 2 cards, 3 at >=40% houses saved, 4 at >=80%; rarer cards the more you saved;
# every house saved guarantees a rare card in the offer.
static func draft_size(G: Dictionary) -> Dictionary:
	var D: Dictionary = GameData.DATA.dawn
	var ns: Dictionary = G.nightStats
	var share: float = ns.saved / ns.houses if JS.truthy(ns.houses) else 0.0
	return {share = share, n = D.choices + (1.0 if share >= D.thirdChoiceAtSavedShare else 0.0) + (1.0 if share >= D.fourthChoiceAtSavedShare else 0.0),
		allSaved = ns.houses > 0 and ns.saved >= ns.houses}


# Dawn: each player is dealt draftSize() cards from their class pool + the 'any' pool (disjoint between players: a card
# in a teammate's draft or waiting offer is never dealt), weighted toward cards they own; rarer cards the more houses saved.
static func draft_choices(G: Dictionary, P = null) -> Variant:
	if P == null: P = G.player
	var ds := draft_size(G)
	return Cards.deal_cards(G, P, ds.n, {dawn = true, share = ds.share, guaranteeRare = GameData.DATA.dawn.allSavedGuaranteesRare if ds.allSaved else false})


static func take_card(G: Dictionary, card, P = null) -> Variant:
	if P == null: P = G.player
	var r = Cards.apply_card(P, card)
	compute_all_stats(G)
	return r


# v8.2: (re)assign a player's class mid-run (QA hook / test): fresh starting cards, lamp, stats
static func set_player_class(G: Dictionary, P: Dictionary, cls) -> bool:
	if not JS.truthy(GameData.DATA.classes.get(cls)): return false
	P.cls = cls
	P.cards.clear(); P.cards.append_array(Cards.start_cards(cls))
	P.lampType = Cards.class_of(P).lamp; P.cd = {}; P.gcd = 0.0; P.offers = []
	compute_all_stats(G)
	P.lamps = float(P.stats0.maxLamps); P.oil = float(P.stats0.maxOil)
	return true


# v8.5: Snuffers arrive later and ramp in (walk phase only): 0 before night.snuffers.from s, then 0 -> 1 over ramp s
static func snuffer_scale(G: Dictionary) -> float:
	var nights: Array = GameData.DATA.nights
	var ni := int(G.night)
	var nd = FirstRound.NIGHT if G.get("fr") != null else (nights[ni] if ni >= 0 and ni < nights.size() else null)
	var N = nd.get("snuffers") if JS.truthy(nd) else null
	if not JS.truthy(N) or G.phase != "walk": return 1.0
	return maxf(0, minf(1, (G.phaseT - N.from) / N.ramp))
