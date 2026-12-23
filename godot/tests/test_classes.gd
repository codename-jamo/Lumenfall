extends SceneTree
## Parity: the class abilities (rules/classes/*.gd) against the web build (tools/trace_classes.mjs writes
## tests/traces/classes.json). Every scenario is rebuilt from the case's spec, run, and compared with Parity.
## Cases of kind "cards" need rules/cards (another group's port); they are skipped while Cards is a stub.
## Run: godot --headless --path godot -s res://tests/test_classes.gd    exit 0 = every case run matches

var failed := 0
var passed := 0
var skipped := 0

const LISTS := ["lights", "lamps", "enemies", "players", "flares", "decoys", "traps", "splices", "sanct", "bells"]
const REFS := ["goal", "goalOrig", "pinOwner", "a", "b", "obj", "wireTo", "lastBeam"]


class RecAudio extends Sinks.Audio:
	var log: Array
	func playAt(...a: Array) -> void: log.append(["playAt"] + a)


class RecUI extends Sinks.UI:
	var log: Array
	func toast(...a: Array) -> void: log.append(["toast"] + a)
	func caption(...a: Array) -> void: log.append(["caption"] + a)
	func hint(...a: Array) -> void: log.append(["hint"] + a)
	func flash(...a: Array) -> void: log.append(["flash"] + a)


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var path := "res://tests/traces/classes.json"
	if not FileAccess.file_exists(path):
		print("SKIP classes: no trace (run: node godot/tools/trace_classes.mjs)")
		quit(1)
		return
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string(path))
	var cards_ported: bool = Cards.CARD != null
	for c in cases:
		if c.kind == "cards" and not cards_ported:
			skipped += 1
			print("skip cards seed %d (rules/cards not ported yet)" % c.seed)
			continue
		var before := passed + failed
		call("_case_" + c.kind, c)
		if passed + failed == before:   # a script error ended the case before it reported
			failed += 1
			print("FAIL %s seed %d: script error (see above)" % [c.kind, c.seed])
	print("Classes: %d passed, %d failed, %d skipped" % [passed, failed, skipped])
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


# ---- scenario (mirrors trace_classes.mjs makeG / refName / proj)
func _world_of(S: Dictionary) -> Dictionary:
	var night := int(S.night)
	return World.generate_night(S.seed, night, GameData.DATA.nights[night])


func _make_g(S: Dictionary) -> Dictionary:
	var world := _world_of(S)
	var log: Array = []
	var street: Array = S.get("street", [])
	for i in street.size():
		var l: Dictionary = world.streetLamps[i]
		l.lit = street[i][0]
		if street[i][1] == null: l.erase("connected")
		else: l.connected = street[i][1]
	var G := {world = world, time = S.time, phase = S.get("phase", "walk"), stats = {}, chain = {nodes = (S.get("nodes", []) as Array).duplicate(true)}}
	for k in LISTS:
		if S.has(k) and S[k] != null:
			G[k] = (S[k] as Array).duplicate(true)
	if G.has("players") and G.players.size():
		G.player = G.players[0]
	elif S.get("player") != null:
		G.player = (S.player as Dictionary).duplicate(true)
	var res := func(v: String):
		var parts := v.substr(1).split(":")
		return world.streetLamps[int(parts[1])] if parts[0] == "street" else G[parts[0]][int(parts[1])]
	for k in LISTS + ["nodes"]:
		var arr: Array = G.chain.nodes if k == "nodes" else G.get(k, [])
		for o in arr:
			for f in o.keys():
				if o[f] is String and o[f].begins_with("$"):
					o[f] = res.call(o[f])
	G.fx = Sinks.Fx.new()
	var au := RecAudio.new()
	au.log = log
	G.audio = au
	var ui := RecUI.new()
	ui.log = log
	G.ui = ui
	G.damageEnemy = func(e, a, s = null): log.append(["dmg", e.id, a, s])
	G.withCtx = func(_P, fn): return fn.call()
	G._log = log
	return G


func _ref_name(G: Dictionary, o) -> Variant:
	if o == null:
		return null
	for k in LISTS:
		var i := JS.idx(G.get(k, []), o)
		if i >= 0:
			return "%s:%d" % [k, i]
	var j := JS.idx(G.world.streetLamps, o)
	return "street:%d" % j if j >= 0 else "?"


func _flat(G: Dictionary, o: Dictionary) -> Dictionary:
	var r := {}
	for k in o:
		r[k] = _ref_name(G, o[k]) if k in REFS else o[k]
	return r


func _proj(G: Dictionary) -> Dictionary:
	var out := {time = G.time, stats = G.stats}
	for k in LISTS:
		if G.has(k) and G[k] != null:
			out[k] = (G[k] as Array).map(func(o): return _flat(G, o))
	return out


# ---- cases
func _case_pure(c: Dictionary) -> void:
	var p := Parity.new()
	var segs: Array = []
	for s in c.segs:
		segs.append([s[0], s[1], s[2], s[3], s[4], s[5], Tinkerer.seg_dist(s[0], s[1], s[2], s[3], s[4], s[5])])
	var world := _world_of(c)
	var G0 := {world = world}
	var aims: Array = []
	for a in c.aims:
		var P := {x = a[0], z = a[1], yaw = a[2], pitch = a[3]}
		aims.append([a[0], a[1], a[2], a[3], a[4]] + Classes.aim_point(G0, P, a[4]))
	var powers: Array = []
	for q in c.powers:
		powers.append([q[0], q[1], Tinkerer.trap_power({lights = c.lights}, q[0], q[1])])
	var near: Array = []
	for q in c.near:
		var d = Tinkerer.nearest_decoy({decoys = c.decoys}, q[0], q[1], q[2])
		near.append([q[0], q[1], q[2], d.id if d != null else null])
	var G := _make_g(c.S)
	var tq: Array = []
	for q in c.tq:
		var P: Dictionary = q.P
		var R: float = q.R
		var tg = Tinkerer.splice_target(G, P, R)
		var an = Tinkerer.splice_anchor(G, tg, R) if tg != null else null
		tq.append({P = P, R = R, target = {kind = tg.kind, obj = _ref_name(G, tg.obj), x = tg.x, z = tg.z} if tg != null else null, anchor = JS.idx(G.chain.nodes, an) if an != null else -1})
	var links: Array = Tinkerer.extra_links(G).map(func(ab): return [_ref_name(G, ab[0]), _ref_name(G, ab[1])])
	var partners: Array = G.lamps.map(func(l): return _ref_name(G, Tinkerer.wire_partner(G, l)))
	p.compare({segs = c.segs, aims = c.aims, powers = c.powers, near = c.near, tq = c.tq, links = c.links, partners = c.partners},
		{segs = segs, aims = aims, powers = powers, near = near, tq = tq, links = links, partners = partners})
	_report("pure seed %d (segDist, aimPoint, trapPower, nearestDecoy, spliceTarget/Anchor, extraLinks, wirePartner)" % c.seed, p)


func _case_tinker(c: Dictionary) -> void:
	var G := _make_g(c.S)
	var snaps: Array = []
	for e in G.enemies.slice(20, 30):
		if e.type != "snuffer":
			Tinkerer.pin_enemy(G, e, 3.0, G.players[0], int(e.id) % 2 == 0)
	Tinkerer.remove_trap(G, G.traps[4], "replaced")
	snaps.append(_proj(G))
	for step in range(1, 81):
		G.time += 0.25
		for d in G.decoys:
			d.snuffing = step % 3 == 0
		Tinkerer.update_tinker(G, 0.25)
		if step % 20 == 0:
			snaps.append(_proj(G))
	var nearest = Tinkerer.nearest_decoy(G, G.player.x, G.player.z, 200.0)
	var p := Parity.new()
	p.compare({snaps = c.snaps, nearest = c.nearest, log = c.log, rngNext = c.rngNext},
		{snaps = snaps, nearest = nearest.id if nearest != null else null, log = G._log, rngNext = G.fx.rng.next()})
	_report("tinker seed %d (updateTinker 80 steps, pinEnemy, removeTrap)" % c.seed, p)


func _case_abilities(c: Dictionary) -> void:
	var G := _make_g(c.S)
	var snaps: Array = []
	for step in range(1, 41):
		G.time += 0.1
		Classes.update_abilities(G, 0.1)
		if step % 10 == 0:
			var out: Array = []
			Classes.flare_lights(G, out)
			var s := _proj(G)
			s.lights = out.map(func(l):
				var m: Dictionary = l.duplicate()
				m.ref = _ref_name(G, l.ref)
				return m)
			snaps.append(s)
	var fxr: Array = []
	var P: Dictionary = G.player
	for ka in [["ring", [P.x + 3, P.z, 2.2, 1.0, 0.8, 0.4]], ["flashOut", [P.x + 1, P.z, 5.0]], ["flashOut", [P.x + 40, P.z, 5.0]], ["sparks", [1.0, 2.0, 3.0, 9.0, true, 2.0]],
			["sparks", [1.0, 2.0, 3.0, 5.0, false, 2.0]], ["puff", [1.0, 2.0, 3.0, 4.0, 0.6, true, 0.4]], ["puff", [1.0, 2.0, 3.0, 3.0, 1.0, false, 0.6]], ["burst", [1.0, 2.0, 4.0]],
			["addShake", [0.3]], ["nope", [1.0]], ["groundArc", [1.0, 2.0, 3.0]]]:
		Classes.fx_event.callv([G, ka[0]] + ka[1])
		fxr.append([ka[0], G.fx.rng.next()])
	Arcwright.open_shutter(G, P)
	var p := Parity.new()
	p.compare({snaps = c.snaps, fxr = c.fxr, P = c.P, log = c.log, rngNext = c.rngNext},
		{snaps = snaps, fxr = fxr, P = P, log = G._log, rngNext = G.fx.rng.next()})
	_report("abilities seed %d (updateAbilities, flareLights, fxEvent / playFx, openShutter)" % c.seed, p)


func _case_cards(c: Dictionary) -> void:
	var G := _make_g(c.S)
	var plan: Dictionary = c.plan
	var res: Array = []
	var PT: Dictionary = G.players[0]
	for k in 7:
		var t := Tinkerer.place_trap(G, PT, PT.x + plan.traps[k][0], PT.z + plan.traps[k][1], 1.0 + (k % 3))
		res.append(["trap", t.id, Tinkerer.trap_cap(PT, 1.0 + (k % 3)), G.traps.size()])
	var d1 := Tinkerer.throw_decoy(G, PT, PT.x + 3, PT.z, 2.0)
	var d2 := Tinkerer.throw_decoy(G, PT, PT.x - 3, PT.z, 3.0)
	res.append(["decoys", d1.id, d2.id, G.decoys.size(), Tinkerer.burst_decoy(G, d2, "boss")])
	res.append(["refund", Tinkerer.tinker_refund(G, PT, "trap"), Tinkerer.tinker_refund(G, PT, "decoy")])
	var ai := 0
	for round in 3:
		for P in G.players:
			G.player = P
			for slot in [0, 1]:
				P.yaw = plan.aims[ai][0]
				P.pitch = plan.aims[ai][1]
				ai += 1
				var r := Classes.use_ability(G, P, slot)
				res.append(["use", P.id, slot, r.ok, r.get("why"), Classes.cooldowns(G, P)])
				G.time += 0.5
		if round == 1:
			for P in G.players:
				P.station = true
		for s in 40:
			G.time += 0.5
			Classes.update_abilities(G, 0.5)
	for e in G.enemies:
		if e.id >= 900 and G.traps.size():
			var tr: Dictionary = G.traps[int(e.id - 900) % G.traps.size()]
			e.x = tr.x
			e.z = tr.z
	for s in 4:
		G.time += 0.25
		Tinkerer.update_tinker(G, 0.25)
	res.append(["pick", Tinkerer.pick_up_tinker(G, PT, G.traps[0], "trap") if G.traps.size() else null, Tinkerer.pick_up_tinker(G, PT, {x = 0.0, z = 0.0}, "decoy")])
	var p := Parity.new()
	p.compare({res = c.res, end = c.end, log = c.log, rngNext = c.rngNext}, {res = res, end = _proj(G), log = G._log, rngNext = G.fx.rng.next()})
	_report("cards seed %d (useAbility x every class, cooldowns, placeTrap caps, decoys, springTrap)" % c.seed, p)
