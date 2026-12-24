extends SceneTree
## Co-op smoke test, headless: a host and a client, each a whole Game with sim/coop.gd and sim/net.gd, in one process
## over a real ENet connection on 127.0.0.1 (a random port). Checks the lobby (join, class pick), the start (the client
## builds the same street, both see two lamplighters), the night (the host gets the client's moves, the client gets
## the host's world: snapshots, Murk, lamps, its own oil), the GUTTERING down state, the dawn draft (each picks a card,
## the next night starts on both) and a client leaving. Also: the forwarders in sim/net_sinks.gd cover sim/sinks.gd.
## Run: godot --headless --path godot -s res://tests/test_coop.gd      exit 0 = every check passes

var failed := 0
var passed := 0
var H: Coop
var Cl: Coop
var gH: Game
var gC: Game


class Rec extends Sinks.UI:   # the client's screen: remembers banners and toasts
	var got: Array = []
	func banner(...a: Array) -> void: got.append(["banner"] + a)
	func toast(...a: Array) -> void: got.append(["toast"] + a)


func _ok(name: String, cond: bool, detail = "") -> void:
	if cond: passed += 1; print("  ok  ", name)
	else: failed += 1; print("  FAIL ", name, "  ", detail)


func _pump(sec: float, until := Callable(), step_sim := false) -> bool:
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < sec * 1000:
		if step_sim:
			for g in [gH, gC]: g.sim_step(Game.STEP, true)
		H.poll(Game.STEP); Cl.poll(Game.STEP)
		if until.is_valid() and until.call(): return true
		OS.delay_msec(1 if step_sim else 5)
	return false


func _init() -> void:
	_check_sinks()
	gH = Game.new(); gC = Game.new()
	gH.G.cls = "lamplighter"; gC.G.cls = "lamplighter"   # both want the same class: the joiner gets the first free one
	var rec := Rec.new()
	gC.G.ui = rec
	H = Coop.new(gH); Cl = Coop.new(gC)
	var port := 20000 + randi() % 20000

	print("lobby")
	H.host_lobby(port)
	_ok("host is open", H.net.role == "host" and H.net.peer != null, H.net.error)
	Cl.join_lobby("127.0.0.1:%d" % port)
	var joined := _pump(5, func(): return H.net.lobby.size() == 2 and Cl.net.lobby.size() == 2)
	_ok("client joins, both see two in the lobby", joined, [H.net.lobby, Cl.net.lobby, Cl.net.error])
	_pump(1, func(): return H.net.lobby.size() == 2 and H.net.lobby[1].cls != null)
	_ok("a joiner whose class is taken gets the first free one", H.net.lobby[1].cls == "keeper", H.net.lobby)
	Cl.set_class("lamplighter")   # taken by the host: refused
	_pump(0.5)
	_ok("a class already taken is refused", H.net.lobby[1].cls == "keeper", H.net.lobby)

	print("start")
	H.host_start(3.0)
	var started := _pump(5, func(): return gC.G.world != null and JS.truthy(gC.G.get("coop")))
	_ok("client starts the run", started)
	_ok("same street", started and gC.G.world.streetLamps.size() == gH.G.world.streetLamps.size() and JS.same(gC.G.seed, gH.G.seed))
	_ok("two lamplighters on both", gH.G.players.size() == 2 and gC.G.players.size() == 2)
	_ok("client is player 1, a Keeper", JS.same(gC.G.local.id, 1.0) and gC.G.local.cls == "keeper" and gH.G.players[1].cls == "keeper",
		[gC.G.local.id, gC.G.local.cls, gH.G.players[1].cls])

	print("night")
	var cp: Dictionary = gC.G.local
	var x0: float = cp.x
	var z0: float = cp.z
	gC.G.forceInput = {moveY = 1.0, beam = true}
	# (the beam may overheat inside the 4 s, which are wall-clock time: so ask whether the host saw it on at any point)
	var seen := [false]
	_pump(4, func():
		var q = gH.G.players[1] if gH.G.players.size() > 1 else null
		if q != null and (JS.truthy(q.get("beamOn")) or JS.truthy(q.beam.on)): seen[0] = true
		return false, true)   # ~ a few hundred sim steps on both
	var hp = gH.G.players[1]
	var moved := GMath.hypot(cp.x - x0, cp.z - z0)
	_ok("client walks (client-owned movement)", moved > 2, moved)
	_ok("host has the client where it is", GMath.hypot(hp.x - cp.x, hp.z - cp.z) < 1.5, [hp.x, hp.z, cp.x, cp.z])
	_ok("host sees the client's beam", seen[0])
	_ok("snapshots arrive", Cl.net.lastSnap != null and int(Cl.net.lastSnap.q) > 20, Cl.net.lastSnap.q if Cl.net.lastSnap else null)
	_ok("client's oil is the host's", absf(float(cp.oil) - float(hp.oil)) < 3, [cp.oil, hp.oil])
	# a few Murk, then check the client draws the same ones
	for i in 3: Enemies.spawn_enemy(gH.G, "wisp", gH.G.local.x + 8 + i, gH.G.local.z + 8)
	_pump(1.5, Callable(), true)
	var hn: int = gH.G.enemies.filter(func(e): return not e.dead).size()
	var cn: int = gC.G.enemies.filter(func(e): return not e.dead).size()
	var ids := func(g: Game):
		var o := {}
		for e in g.G.enemies:
			if not e.dead: o[int(e.id)] = true
		var ks := o.keys(); ks.sort()
		return ks
	_ok("client draws the host's Murk (the same ones)", hn >= 1 and cn == hn and ids.call(gH) == ids.call(gC), [hn, cn])
	# a street lamp the host relights shows lit on the client
	var li := -1
	for i in gH.G.world.streetLamps.size():
		if not gH.G.world.streetLamps[i].lit: li = i; break
	if li >= 0:
		Lamps.relight_street_lamp(gH.G, gH.G.world.streetLamps[li])
		_pump(1.5, Callable(), true)
		_ok("a relit lamp shows on the client", JS.truthy(gC.G.world.streetLamps[li].lit))

	print("guttering")
	gC.G.forceInput = {}
	if hp.get("state") != "up": Player.revive_player(gH.G, hp, 35)   # (the beam may have emptied the tank already)
	hp.oil = 60.0
	_pump(1, func(): return cp.get("state") == "up", true)
	rec.got.clear()
	gH.G.withCtx.call(hp, func(): gH.G.onSnuffed.call(hp))
	_pump(1.5, func(): return cp.get("state") == "down", true)
	_ok("host downs the client (GUTTERING)", hp.get("state") == "down" and gH.G.phase == "walk", [hp.get("state"), gH.G.phase])
	_ok("client sees itself down", cp.get("state") == "down" and not cp.alive)
	_ok("client gets its GUTTERING banner", rec.got.any(func(e): return e[0] == "banner" and e[1] == "GUTTERING"), rec.got)
	Player.revive_player(gH.G, hp, 35)
	_pump(1, func(): return cp.get("state") == "up", true)
	_ok("revived on both", hp.state == "up" and cp.get("state") == "up")
	# feedback #28: someone runs out of time while guttering (out until dawn), the others carry the night
	gH.G.withCtx.call(hp, func(): gH.G.onSnuffed.call(hp))
	_pump(1, func(): return hp.get("state") == "down", true)
	hp.downT = 0.05
	var outd := _pump(2, func(): return cp.get("state") == "out", true)
	_ok("client runs out of time: out until dawn on both", outd and hp.get("state") == "out" and gH.G.phase == "walk", [hp.get("state"), cp.get("state"), gH.G.phase])
	_pump(1, Callable(), true)
	_ok("the host plays on while the client is out", gH.G.phase == "walk", gH.G.phase)

	print("dawn")
	# the night ends the real way: the beacon stand finishes, DAWN, then the draft (feedback #28: with the client out)
	Run.start_stand(gH.G)
	gH.G.world.beacon.progress = 0.999
	Run._finish_stand(gH.G)
	var dawned := _pump(8, func(): return gC.G.phase == "dawn" and gC.G.get("draft") != null, true)
	_ok("dawn comes on the host with the client out", gH.G.phase == "dawn", gH.G.phase)
	_ok("client gets its own draft", dawned and gC.G.draft.size() > 0)
	Cl.pick_dawn(0)
	_pump(1)
	_ok("night waits for the host's pick", gH.G.phase == "dawn" and gH.G.players[1].get("pick") != null)
	var n0: float = gH.G.night
	H.pick_dawn(0)
	var next := _pump(3, func(): return float(gC.G.night) == n0 + 1)
	_ok("next night starts on both", next and float(gH.G.night) == n0 + 1 and gH.G.phase == "walk", [gH.G.night, gC.G.night, gH.G.phase])
	_ok("each took a card", gH.G.players[1].cards.size() > Cards.start_cards("keeper").size())
	_pump(1, Callable(), true)
	_ok("the client is back up for the new night, on both", hp.get("state") == "up" and hp.alive and cp.get("state") == "up" and JS.truthy(cp.alive), [hp.get("state"), cp.get("state")])
	_ok("the client's lamplighter has oil and light again", float(cp.oil) > 0 and float(hp.glowR) > 0, [cp.oil, hp.glowR])

	print("leaving")
	Cl.leave()
	var gone := _pump(3, func(): return gH.G.players.size() == 1)
	_ok("host drops a client who leaves", gone, gH.G.players.size())
	H.leave()
	print("Co-op: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


func _check_sinks() -> void:
	var src := FileAccess.get_file_as_string("res://sim/sinks.gd")
	var want := {}
	for cls in ["Audio", "UI"]:
		var body := src.split("class %s extends" % cls)[1].split("\nclass ")[0]
		var re := RegEx.create_from_string("(?m)^\\tfunc (\\w+)\\(")
		var names: Array = []
		for m in re.search_all(body): names.append(m.get_string(1))
		want[cls] = names
	var have := {"Audio": NetSinks.AUDIO, "UI": NetSinks.UI}
	for cls in want:
		var miss: Array = want[cls].filter(func(n): return not have[cls].has(n))
		_ok("net_sinks covers Sinks.%s (rerun tools/gen_net_sinks.py if not)" % cls, miss.is_empty(), miss)
