extends SceneTree
## Economy parity: Cards, Bar, Houses, Stations, Tutorial, Meta against the web build (tools/trace_econ.mjs writes
## tests/traces/econ.json). Each case is rebuilt from its "in" field, mirroring trace_econ.mjs step for step.
## Run: godot --headless --path godot -s res://tests/test_econ.gd    exit 0 = every case matches

var failed := 0
var passed := 0
var D: Dictionary


## The UI hooks the rules call, logged (trace_econ.mjs makeUi)
class LogUI extends Sinks.UI:
	var log: Array = []
	func toast(...a: Array) -> void: log.append(["toast"] + a)
	func hint(...a: Array) -> void: log.append(["hint"] + a)
	func caption(...a: Array) -> void: log.append(["caption"] + a)
	func pulseOil(...a: Array) -> void: log.append(["pulseOil"] + a)
	func persist(...a: Array) -> void: log.append(["persist"] + a)
	func take() -> Array:
		var l := log
		log = []
		return l


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	D = GameData.DATA
	var path := "res://tests/traces/econ.json"
	if not FileAccess.file_exists(path):
		print("SKIP econ: no trace (run: node godot/tools/trace_econ.mjs)")
		quit(1)
		return
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string(path))
	for c in cases:
		var act = call("_case_" + c.kind, c["in"])
		var p := Parity.new()
		p.compare(c.out, act)
		_report(c.name, p)
	print("Econ parity: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


func _report(name: String, p: Parity) -> void:
	if p.errors.is_empty():
		passed += 1
		print("ok   ", name)
	else:
		failed += 1
		print("FAIL ", name)
		for e in p.errors:
			print("       ", e)


static func _id(c) -> Variant:
	return c.id if c != null else null


func _ids() -> Array:
	return D.cards.map(func(c): return c.id)


func _fx() -> Sinks.Fx:
	return Sinks.Fx.new()


# ------------------------------------------------------------------ cards
func _case_one(i: Dictionary) -> Variant:
	var P: Dictionary = i.P
	var pn := {}
	for c in D.cards:
		for key in JS.or_(c.get("L"), {}):
			pn[c.id + "." + key] = Cards.pnum(P, c.id, key)
	return {stats = Cards.compute_stats(P.cards, P.cls, i.team, i.solo), lv = _ids().map(func(id): return Cards.lv(P, id)), pnum = pn,
		lampTypes = Cards.lamp_types(P), slots = Cards.ability_slots(P), classOf = Cards.class_of(P).name, start = Cards.start_cards(P.cls)}


func _case_defaults(_i: Dictionary) -> Variant:
	return {a = Cards.compute_stats(), b = Cards.compute_stats([]), c = Cards.compute_stats(["wide_glass", "wide_glass", "lifeline", "lifeline", "lifeline"], "keeper", {}, true),
		d = Cards.compute_stats(["lifeline"], "keeper", null, false), e = Cards.compute_stats(["tithe_wick", "tithe_wick"], "nope"), base = Cards.base_stats(),
		nums = [Cards.num("flare", "nope", 1.0), Cards.num("nope", "x", 1.0), Cards.num("flare", "time", 0.0), Cards.num("flare", "time", 5.0), Cards.num("flare", "cd", 2.0)],
		card = Cards.card("flare").name, cardNone = Cards.card("nope"), lvNull = Cards.lv(null, "flare"), lvIn = Cards.lv_in(null, "x"),
		classNull = Cards.class_of(null).name, classBad = Cards.class_of({cls = "nope"}).name, lampCard = Cards.LAMP_CARD}


func _case_team(i: Dictionary) -> Variant:
	var G: Dictionary = i.G.duplicate(true)
	G.player = G.players[0]
	var players: Array = G.players
	var n := players.size()
	var offer: Array = players.map(func(P): return D.cards.map(func(c): return Cards.offerable(G, P, c)))
	var deals: Array = []
	for d in i.deals:
		var P: Dictionary = players[int(d.pi)]
		deals.append({pi = d.pi, n = d.n, opts = d.opts, ids = Cards.deal_cards(G, P, d.n, d.opts).map(func(c): return c.id), dealN = G.get("dealN")})
	var team := {}
	for id in ["household", "long_thread", "ember_keeper", "wellspring", "brass_collars", "nope"]:
		team[id] = [Cards.tlv(G, id), Cards.tnum(G, id, "slow"), Cards.tnum(G, id, "radius"), Cards.tnum(G, id, "link")]
	var k := int(G.seed) - 1
	return {offer = offer, deals = deals, team = team, lampLv = i.lamps.map(func(l): return Cards.lamp_lv(G, l)),
		snuff = [Cards.snuff_slow(G), Cards.snuff_slow(G, "house")], need = Cards.bar_need(G),
		needP = Cards.bar_need(JS.spread(G, {barPicks = float(k % 4)})), needSolo = Cards.bar_need({player = players[0], barPicks = 1.0})}


func _case_snuff(i: Dictionary) -> Variant:
	var G: Dictionary = i.G.duplicate(true)
	G.player = G.players[0]
	return [Cards.snuff_slow(G), Cards.snuff_slow(G, "house"), Cards.snuff_slow({player = G.player})]


func _case_apply(i: Dictionary) -> Variant:
	var P := {id = 0.0, cls = i.cls, cards = Cards.start_cards(i.cls)}
	var res: Array = []
	for id in i.seq:
		var r := Cards.apply_card(P, Cards.CARD[id])
		res.append({r = r, cards = P.cards.duplicate(), lampType = P.get("lampType"), slots = Cards.ability_slots(P)})
	return res


# ------------------------------------------------------------------ bar
func _case_bar(i: Dictionary) -> Variant:
	var seed: float = i.seed
	var world := World.generate_night(seed, 0, D.nights[0])
	var players: Array = i.players.duplicate(true)
	var ui := LogUI.new()
	var G := {seed = seed, night = 0.0, time = 0.0, world = world, players = players, player = players[0], stats = {}, fx = _fx(), audio = Sinks.Audio.new(), ui = ui}
	G.withCtx = func(_P, fn): return fn.call()
	var snap := func() -> Dictionary:
		return {bar = G.bar.duplicate(true), barPicks = G.barPicks, dealN = G.dealN, barSeq = G.barSeq, offerSeq = G.offerSeq, stats = G.stats.duplicate(true),
			pickPauseWant = G.get("pickPauseWant"), offersDirty = G.get("offersDirty"), cardsDirty = G.get("cardsDirty"),
			embers = G.barEmbers.map(func(e): return JS.spread(e, {grab = e.grab.id if JS.truthy(e.get("grab")) else null})),
			players = players.map(func(P): return {id = P.id, offers = P.offers.duplicate(true), owed = P.owed, cards = P.cards.duplicate(), oil = P.oil, lamps = P.lamps, lampType = P.get("lampType"), canPick = Bar.can_pick(P)}),
			log = ui.take()}
	var out: Array = []
	Bar.init_bar(G); out.append(snap.call())
	Bar.night_bar(G); out.append(snap.call())
	Bar.spawn_bar_embers(G, -20, -20, 3, "qa"); out.append(snap.call())
	Bar.spawn_bar_embers(G, -20, -20, 0, "qa")
	G.netRole = "client"; Bar.spawn_bar_embers(G, -20, -20, 2, "qa"); G.erase("netRole")
	Bar.spawn_bar_embers(G, -25, -18, 2); out.append(snap.call())
	G.bar.v = G.bar.need - 2
	for k in 12:
		G.time += 0.1; Bar.update_bar(G, 0.1)
		if k % 3 == 2: out.append(snap.call())
	for k in 3:
		G.time += 1; Bar.bar_full(G); out.append(snap.call())
	var P: Dictionary = players[0]
	var picks: Array = []
	picks.append(_id(Bar.pick_offer(G, P, 0)))
	P.connLevel = 1.0
	picks.append(_id(Bar.pick_offer(G, P, 5)))
	picks.append(_id(Bar.pick_offer(G, P, 1, true)))
	out.append(snap.call())
	picks.append(_id(Bar.pick_offer(G, P, 2)))
	P.offers.push_front({id = 99.0, cards = ["lamp_crate", "searing", "flare"], at = 0.0})
	P.lamps = 0.0
	picks.append(_id(Bar.pick_offer(G, P, 0, true)))
	P.state = "down"
	picks.append(_id(Bar.pick_offer(G, P, 0)))
	out.append(snap.call())
	out.append({picks = picks, fxNext = G.fx.rng.next()})
	return out


# ------------------------------------------------------------------ houses
func _case_houses(i: Dictionary) -> Variant:
	var inn: Dictionary = i.duplicate(true)
	var players: Array = inn.players
	var houses: Array = inn.houses
	var ui := LogUI.new()
	var G := {world = {glass = Sinks.Glass.new(), houses = houses}, players = players, player = players[0], stats0 = inn.stats0, stats = {saved = 0.0, lost = 0.0},
		nightStats = {saved = 0.0, lost = 0.0}, fx = _fx(), audio = Sinks.Audio.new(), ui = ui}
	var out: Array = []
	var snap := func() -> Dictionary:
		return {houses = houses.duplicate(true), players = players.duplicate(true), stats = G.stats.duplicate(), nightStats = G.nightStats.duplicate(), log = ui.take()}
	Houses.save_house(G, houses[0]); out.append(snap.call())
	Houses.save_house(G, houses[0]); Houses.lose_house(G, houses[0], "snuffer"); out.append(snap.call())
	Houses.lose_house(G, houses[1], "snuffer"); out.append(snap.call())
	Houses.lose_house(G, houses[2], null); out.append(snap.call())
	houses[1].state = "dark"; houses[1].seen = true; houses[2].state = "saved"
	Houses.discover_houses(G); out.append(snap.call())
	Houses.discover_houses({world = null})
	out.append({fxNext = G.fx.rng.next()})
	return out


# ------------------------------------------------------------------ stations
func _case_stations(i: Dictionary) -> Variant:
	var seed: float = i.seed
	var world := World.generate_night(seed, 0, D.nights[0])
	var H: Dictionary = world.hearth
	var hs: Array = world.houses
	hs[0].state = "saved"; hs[0].anchor = true
	hs[1].state = "saved"; hs[1].anchor = true; hs[1].res = 10.0
	hs[2].state = "saved"
	hs[3].state = "saved"; hs[3].anchor = true; hs[3].res = 0.5
	if i.beacon:
		world.beacon.progress = 0.5; world.beacon.connected = true
	var players: Array = i.players.duplicate(true)
	var P0: Dictionary = players[0]
	var P1 = players[1] if players.size() > 1 else {}
	var P2 = players[2] if players.size() > 2 else {}
	var G := {world = world, players = players, player = P0, time = 0.0, stats = {}, fx = _fx(), phase = "walk", hearthLampT = i.hearthLampT, sanct = i.sanct.duplicate(true)}
	if i.stats0 != null: G.stats0 = i.stats0.duplicate()
	var saved = D.stations.hearth.endless
	D.stations.hearth.endless = i.endless
	var list := func() -> Array:
		return Stations.station_list(G).map(func(s):
			var o: Dictionary = s.duplicate()
			o.erase("obj")
			return o)
	var out: Array = []
	var d0: Array = Stations.doorstep(hs[0])
	var kind_of := func(s): return s.kind if s != null else null
	out.append({list = list.call(), ds = d0, at = [kind_of.call(Stations.station_at(G, H.x, H.z)), kind_of.call(Stations.station_at(G, d0[0], d0[1])),
		kind_of.call(Stations.station_at(G, G.sanct[0].x, G.sanct[0].z, P0)), Stations.station_at(G, -50, -50)]})
	for k in 24:
		G.time += 0.1
		if k == 12:
			P0.x = H.x + 50; P1.oil = 99.9995
		if k == 16:
			var ds: Array = Stations.doorstep(hs[3])
			P2.x = ds[0]; P2.z = ds[1]
		var takes: Array = players.map(func(P): return Stations.draw_station(G, P, 0.1, 100))
		Stations.update_stations(G, 0.1)
		Stations.draw_stations(G)
		if k % 4 == 3:
			out.append({i = k, takes = takes, ps = players.map(func(P): return {oil = P.oil, station = P.get("station"), dry = P.get("stationDry"), refilling = P.get("refilling"), refillT = P.get("refillT")}),
				info = Stations.station_info(G), stats = G.stats.duplicate(), fx = G.fx.rng.next()})
	out.append({list = list.call(), fx = G.fx.rng.next()})
	D.stations.hearth.endless = saved
	return out


func _case_nostations(_i: Dictionary) -> Variant:
	return {list = Stations.station_list({world = null})}


# ------------------------------------------------------------------ tutorial
func _case_tutstart(_i: Dictionary) -> Variant:
	var starts: Array = []
	for v in [{night = 0.0}, {night = 1.0}, {night = 0.0, coop = true}, {night = 0.0, testMode = true, tutorialInTest = true}, {night = 0.0, testMode = true, tutorialInTest = false}, {night = 0.0, done = true}]:
		var ui := LogUI.new()
		if v.get("done"): ui.hintShown["tutorialDone"] = true
		var G: Dictionary = v.duplicate()
		G.erase("done")
		G.ui = ui
		Tutorial.start_tutorial(G)
		starts.append({v = v, tut = G.tut.duplicate(true) if G.tut != null else null, holds = Tutorial.tutorial_holds(G)})
	return starts


func _case_tutrun(i: Dictionary) -> Variant:
	var touch: bool = i.touch
	var ui := LogUI.new()
	var lamp := func(id, kind, cut): return {id = float(id), kind = kind, lit = true, cutValue = float(cut)}
	var nodes: Array = [
		{kind = "street", connected = true, obj = lamp.call(1, "street", 2)}, {kind = "lamp", connected = true, obj = lamp.call(2, "planted", 5)},
		{kind = "street", connected = false, obj = lamp.call(3, "street", 9)}, {kind = "house", connected = true, obj = lamp.call(4, "house", 7)},
		{kind = "street", connected = true, obj = lamp.call(5, "street", 5)},
	]
	var cls := "keeper" if touch else "tinkerer"
	var P := {id = 0.0, cls = cls, cards = Cards.start_cards(cls), oil = 100.0, lamps = 2.0, offers = []}
	var inp := Sinks.InputState.new()
	inp.isTouch = touch
	var G := {night = 0.0, phase = "walk", input = inp, ui = ui, player = P, players = [P], stats0 = {maxOil = 100.0},
		stats = {kills = 0.0, lampsRelit = 0.0, lampsPlanted = 0.0, saved = 0.0}, world = {streetLamps = [{lit = false, connected = true}]}, lamps = [], enemies = [],
		chain = {nodes = [], looped = 0.0, cutCount = 2.0}, bar = {v = 3.6, need = 9.0}, barPicks = 0.0}
	var calls: Array = []
	var spawn_first := func(): calls.append("first")
	var spawn_cutter := func(o):
		calls.append("cutter " + JS.str(o.id))
		return {cutterFor = o.id}
	Tutorial.start_tutorial(G)
	var out: Array = []
	var snap := func(what):
		out.append({what = what, tut = G.tut.duplicate(true) if G.tut != null else null, sticky = G.ui.sticky, hints = ui.hintShown.keys(), log = ui.take(), calls = calls.duplicate(), holds = Tutorial.tutorial_holds(G)})
		calls.clear()
	var up := func(dt, what):
		Tutorial.update_tutorial(G, dt, spawn_first, spawn_cutter)
		snap.call(what)
	up.call(1.0, "leave")
	P.inMurk = true; up.call(1.0, "oil")
	P.oil = 50.0; G.world.streetLamps.append({lit = true, connected = true}); up.call(1.0, "beam")
	up.call(5.0, "beam again")
	G.stats.kills = 1.0; G.stats.lampsRelit = 1.0; G.stats.lampsPlanted = 1.0; up.call(1.0, "ability")
	P.abUsed = 1.0; G.lamps.append({connected = true}); G.chain.nodes = nodes; nodes.append({kind = "lamp", connected = true, obj = lamp.call(6, "planted", 0)}); up.call(1.0, "embers")
	up.call(1.0, "embers again"); P.offers = [{id = 1.0, cards = ["flare"]}]; G.barPicks = 1.0; up.call(1.0, "cards")
	P.offers = []; G.stats.stationRefills = 1.0; up.call(1.0, "cut")
	nodes[1].obj.lit = false; up.call(1.0, "cut done")
	G.chain.cutCount = 0.0; up.call(4.0, "loop")
	G.chain.looped = 5.0; up.call(1.0, "house")
	up.call(200.0, "house later")
	Tutorial.end_tutorial(G); snap.call("end")
	Tutorial.end_tutorial(G); snap.call("end again")
	return out


func _case_tutcut(_i: Dictionary) -> Variant:
	var ui := LogUI.new()
	var P := {id = 0.0, cls = "arcwright", cards = Cards.start_cards("arcwright"), oil = 100.0, lamps = 0.0, offers = []}
	var inp := Sinks.InputState.new()
	var G := {night = 0.0, phase = "walk", input = inp, ui = ui, player = P, players = [P], stats0 = {maxOil = 100.0},
		stats = {kills = 1.0, lampsRelit = 1.0, lampsPlanted = 1.0, saved = 0.0, stationRefills = 0.0}, world = {streetLamps = [{lit = true, connected = true}]}, lamps = [], enemies = [{dead = false}],
		chain = {nodes = [{kind = "street", connected = true, obj = {id = 1.0}}], looped = 0.0}, barPicks = 2.0,
		tut = {i = 9.0, stepT = 0.0, t = 500.0, pressure = false, foeT = 0.0, surgeOk = false, surgeDone = false, cur = "station"}}
	var noop := func(): pass
	var out: Array = []
	G.stats.stationRefills = 1.0
	Tutorial.update_tutorial(G, 1.0, noop, null)
	out.append({tut = G.tut.duplicate(true), sticky = G.ui.sticky, log = ui.take()})
	var pl := {id = 9.0, kind = "planted", lit = true, cutValue = 3.0}
	G.tut = {i = 10.0, stepT = 0.0, t = 0.0, pressure = true, foeT = 0.0, surgeOk = true, surgeDone = false, cur = "cut", cutLamp = pl}
	Tutorial.update_tutorial(G, 1.0, noop, null)
	out.append({tut = G.tut.duplicate(true), sticky = G.ui.sticky, log = ui.take()})
	G.tut.cutLamp = pl; G.lamps.append(pl); G.tut.cutDone = false; G.tut.cutCaptioned = false
	Tutorial.update_tutorial(G, 1.0, noop, null)
	out.append({tut = G.tut.duplicate(true), sticky = G.ui.sticky, log = ui.take()})
	G.night = 1.0; Tutorial.update_tutorial(G, 1.0, noop, null)
	out.append({tut = G.tut.duplicate(true)})
	return out


# ------------------------------------------------------------------ meta (module state: same order as the trace)
func _probes() -> Dictionary:
	var g: Dictionary = D.enemies.gloam
	return {maxCharges = D.lamps.maxCharges, drain = D.player.oilDrainDark, third = D.dawn.thirdChoiceAtSavedShare, hold = D.houses.holdTime,
		rare = D.dawn.rareWeightBase, size = D.nights.map(func(n): return n.surges.size), every = D.nights.map(func(n): return n.surges.every.duplicate(true)),
		pack = g.pack.duplicate(true) if g.has("pack") else "undef", hasPack = g.has("pack"), refill = D.stations.refillRate, trickle = D.player.oilTrickleLit}


static func _mids(a: Array) -> Array:
	return a.map(func(m): return m.id)


static func _fin(o: Dictionary) -> Dictionary:
	return JS.spread(o, {newMilestones = _mids(o.newMilestones)})


func _case_meta(_i: Dictionary) -> Variant:
	var out: Array = []
	out.append({step = "blank", L = Meta.ledger().duplicate(true), ok = Meta.storageOk, unlocked = Meta.pacts_unlocked(), active = _mids(Meta.active_pacts()), level = Meta.pact_level(),
		levelAll = Meta.pact_level(D.pacts), earned = [0.0, 10.0, 60.0, 1000.0].map(func(t): return _mids(Meta.earned_milestones(t))), earnedNow = _mids(Meta.earned_milestones()), probes = _probes()})
	out.append({step = "test", r = Meta.apply_meta({testMode = true}), coop = Meta.apply_meta({coop = true}), solo = Meta.apply_meta({}), probes = _probes()})
	out.append({step = "finish test", r = _fin(Meta.finish_run({testMode = true, night = 1.0, seed = 2.0, stats = {time = 5.0}, runLog = {saved = ["X"], lost = []}}, true)), L = Meta.ledger().duplicate(true)})
	out.append({step = "finish nolog", r = _fin(Meta.finish_run({night = 0.0, seed = 4.0, stats = {time = 9.5}}, false)), L = Meta.ledger().duplicate(true)})
	var G1 := {night = 2.0, seed = 9.0, stats = {time = 123.4}, meta = {level = 3.0}, runLog = {saved = ["Ashby", "Brand"], lost = ["Cole"]},
		world = {tallied = false, houses = [{state = "saved", name = "Dunn"}, {state = "lost", name = "Eade"}, {state = "dark", name = "Ford"}]}}
	var r1 := _fin(Meta.finish_run(G1, true))
	var L1: Dictionary = Meta.ledger().duplicate(true)
	out.append({step = "finish win", r = r1, L = L1, runLog = G1.runLog.duplicate(true), again = _fin(Meta.finish_run(G1, true))})
	var saved: Array = []
	for k in 12: saved.append("H" + str(k % 5))
	var G2 := {night = 1.0, seed = 11.0, stats = {time = 60.5}, runLog = {saved = saved, lost = []}}
	out.append({step = "finish loss", r = _fin(Meta.finish_run(G2, false)), L = Meta.ledger().duplicate(true)})
	Meta.tally_night({world = {tallied = false, houses = []}})
	Meta.toggle_pact("surge_fast", true); Meta.toggle_pact("long_dark", true); Meta.toggle_pact("gloam_pairs", true); Meta.toggle_pact("surge_fast", false)
	out.append({step = "pacts", L = Meta.ledger().duplicate(true), active = _mids(Meta.active_pacts()), level = Meta.pact_level(), unlocked = Meta.pacts_unlocked()})
	out.append({step = "apply", r = Meta.apply_meta({}), probes = _probes()})
	Meta.toggle_pact("thin_lamps", true); Meta.toggle_pact("surge_fast", true)
	out.append({step = "apply2", r = Meta.apply_meta({}), probes = _probes()})
	out.append({step = "apply3", r = Meta.apply_meta({}), probes = _probes()})
	out.append({step = "restore", r = Meta.apply_meta({testMode = true}), probes = _probes()})
	Meta.forget()
	out.append({step = "forget", L = Meta.ledger().duplicate(true), daily = [Meta.daily_seed({year = 2026, month = 12, day = 21}), Meta.daily_seed({year = 2027, month = 1, day = 5})]})
	return out
