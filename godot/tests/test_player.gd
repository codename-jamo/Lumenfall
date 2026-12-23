extends SceneTree
## Unit parity for rules/player.gd and rules/run.gd against the web build (tools/trace_player.mjs writes
## tests/traces/player.json). Covers what needs only world, nav and light: makePlayer, glowRadii, relight costs,
## movePlayer, connectedLevel, connectWhy / wouldConnect, teamScales, depthOf, spotByPath, snufferScale, draftSize,
## hurtPlayer (no Second Wind) and revivePlayer.
## Run: godot --headless --path godot -s res://tests/test_player.gd    exit 0 = every case matches

var failed := 0
var passed := 0


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var path := "res://tests/traces/player.json"
	if not FileAccess.file_exists(path):
		print("SKIP: no trace (run: node godot/tools/trace_player.mjs)")
		quit(1)
		return
	var T: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(path))
	var st: Dictionary = T.stats0
	var D: Dictionary = GameData.DATA

	_check("makePlayer", T.makePlayer, Player.make_player())
	_check("KEEP", T.KEEP, Player.KEEP)

	var glow: Array = []
	for g in T.glow: glow.append([g[0], Player.glow_radii({oil = float(g[0])}, st)])
	_check("glowRadii", T.glow, glow)

	var rel: Array = []
	for G in T.relight.gs:
		var row: Array = []
		for l in T.relight.ls: row.append([Player.relight_cost(G), Player.relit_lamp(G, l), Player.relight_cost_for(G, l)])
		rel.append(row)
	_check("relightCost / relitLamp / relightCostFor", T.relight.res, rel)

	var dr: Array = []
	for c in T.draft: dr.append({saved = c.saved, houses = c.houses, r = Run.draft_size({nightStats = {saved = float(c.saved), houses = float(c.houses)}})})
	_check("draftSize", T.draft, dr)

	var sn: Array = []
	for c in T.snuffer: sn.append([c[0], c[1], c[2], Run.snuffer_scale({night = float(c[0]), phase = c[1], phaseT = float(c[2])})])
	_check("snufferScale", T.snuffer, sn)

	var tm: Array = []
	for c in T.team:
		var n := int(c.n)
		var G := {enemies = [{type = "lampEater", hp = 900.0, maxHp = 1000.0}, {type = "wisp", hp = 5.0, maxHp = 5.0}, {type = "lampEater", dead = true, hp = 1.0, maxHp = 1000.0}]}
		if n > 0:
			var ps: Array = []
			for i in n: ps.append({id = float(i)})
			G.players = ps
		if c.prev != null: G.bossHp = float(c.prev)
		Run.team_scales(G)
		tm.append({n = c.n, prev = c.prev, coopScale = G.coopScale, murkHp = G.murkHp, bossHp = G.bossHp, enemies = G.enemies})
	_check("teamScales", T.team, tm)

	for W in T.worlds:
		var night := int(W.night)
		var world := World.generate_night(W.seed, night, D.nights[night])
		Nav.build_nav(world)
		var tag := "seed %d" % int(W.seed)

		# movePlayer
		var P := Player.make_player()
		P.stats0 = st; P.x = float(W.move.start[0]); P.z = float(W.move.start[1]); P.kx = 2.0; P.kz = -1.0
		var G := {world = world, stats0 = st, audio = Sinks.Audio.new()}
		var snaps: Array = []
		var k := 0
		for s in W.move.steps:
			P.beamOn = s[7]; P.state = s[8]
			Player.move_player(G, P, 1.0 / 60.0, {moveX = s[0], moveY = s[1], lookX = s[2], lookY = s[3], sprint = s[4], jump = s[5]}, s[6])
			if k % 15 == 14:
				snaps.append({x = P.x, z = P.z, yaw = P.yaw, pitch = P.pitch, vx = P.vx, vz = P.vz, kx = P.kx, kz = P.kz, y = P.y, vy = P.vy, moving = P.moving, bob = P.bob, sprint = P.sprint})
			k += 1
		_check("movePlayer " + tag, W.move.snaps, snaps)

		# connectedLevel
		var Gl := {lights = W.lights}
		var cl: Array = []
		for c in W.cl:
			var r := Player.connected_level(Gl, c[0], c[1])
			cl.append([c[0], c[1], r.level, r.any, r.cut])
		_check("connectedLevel " + tag, W.cl, cl)

		# connectWhy / wouldConnect
		var Gc := {world = world, chain = {nodes = W.nodes}, stats0 = st}
		var cw: Array = []
		for c in W.cw:
			cw.append([c[0], c[1], c[2], Player.connect_why(Gc, c[0], c[1], c[2]), Player.would_connect(Gc, c[0], c[1]), Player.would_connect(Gc, c[0], c[1], "lamp", c[2])])
		_check("connectWhy / wouldConnect " + tag, W.cw, cw)

		# depthOf
		var dp: Array = []
		for c in W.depth:
			dp.append([c[0], c[1], Run.depth_of({world = world, player = {x = c[0], z = c[1]}}), Run.depth_of({world = world}, {x = c[0], z = c[1]})])
		_check("depthOf " + tag, W.depth, dp)

		# spotByPath
		var lights: Array = []
		for l in W.lights:
			var l2: Dictionary = l.duplicate()
			l2.player = false
			lights.append(l2)
		var players: Array = W.spotPlayers
		var Gs := {world = world, time = 3.5, rng = Rng.new(77 + int(W.seed)), players = players, player = players[0], lights = lights}
		var sp: Array = []
		for c in W.spots:
			sp.append([c[0], c[1], c[2], c[3], c[4], Run.spot_by_path(Gs, c[0], c[1], c[2], c[3], c[4])])
		_check("spotByPath " + tag, W.spots, sp)
		_check("spotByPath rng after " + tag, W.spotRngAfter, Gs.rng.next())

	# hurtPlayer / revivePlayer
	for c in T.hurt:
		var remote: bool = c.remote
		var P := Player.make_player()
		P.stats0 = st; P.x = 20.0; P.z = 30.0; P.vx = 1.5; P.oil = 80.0
		var sent: Array = []
		if remote:
			P.remote = true
			P.send = func(m): sent.append(m)
		var G := {phase = "walk", god = false, fx = Sinks.Fx.new(), ui = Sinks.UI.new(), audio = Sinks.Audio.new(), stats = {damageTaken = 0.0}, player = P, local = null if remote else P, stats0 = st}
		var log: Array = []
		for h in [[7.0, 22.0, 31.0, "wisp", 0.0], [5.0, 20.0, 30.0, null, 0.0], [12.4, 18.0, 33.0, "gloam", 1.0], [3.0, 25.0, 25.0, "wisp", 2.0]]:
			P.invuln -= h[4]
			Player.hurt_player(G, h[0], h[1], h[2], h[3])
			log.append({oil = P.oil, invuln = P.invuln, hurtT = P.hurtT, kx = P.kx, kz = P.kz, glowR = P.glowR, litR = P.litR})
		P.state = "down"; P.alive = false; P.oil = 10.0
		Player.revive_player(G, P, 40.0)
		var act := {remote = remote, log = log, sent = sent, stats = G.stats, fxNext = G.fx.rng.next(),
			revived = {state = P.state, alive = P.alive, oil = P.oil, invuln = P.invuln, glowR = P.glowR, litR = P.litR}}
		_check("hurtPlayer / revivePlayer %s" % ("remote" if remote else "local"), c, act)

	print("Player: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


func _check(name: String, exp: Variant, act: Variant) -> void:
	var p := Parity.new()
	p.compare(exp, act)
	if p.errors.is_empty():
		passed += 1
		print("ok   ", name)
	else:
		failed += 1
		print("FAIL ", name)
		for e in p.errors:
			print("       ", e)
