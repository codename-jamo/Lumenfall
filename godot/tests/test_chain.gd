extends SceneTree
## Chain + lamps parity: replays tools/trace_chain.mjs's ops (tests/traces/chain.json) through Chain / Lamps on the
## same districts with the same hand-built G, and compares every snapshot with the web build's.
## Run: godot --headless --path godot -s res://tests/test_chain.gd     exit 0 = every case matches

var failed := 0
var passed := 0


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var path := "res://tests/traces/chain.json"
	if not FileAccess.file_exists(path):
		print("SKIP chain: no trace (run: node godot/tools/trace_chain.mjs)")
		quit(1)
		return
	var cases: Array = JSON.parse_string(FileAccess.get_file_as_string(path))
	for c in cases:
		_run_case(c)
	print("Chain parity: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


static func fnv(arr: PackedByteArray) -> int:
	var h := 2166136261
	for v in arr:
		h ^= v
		h = GMath.imul(h, 16777619)
	return h & 0xFFFFFFFF


# the same G as trace_chain.mjs makeG
func _make_g(seed: float, night: int, phase: String, stats0: Dictionary) -> Dictionary:
	var D: Dictionary = GameData.DATA
	var world := World.generate_night(seed, night, D.nights[night])
	Nav.build_nav(world)
	world.glass = Sinks.Glass.new()
	var H: Dictionary = world.hearth
	var player := {id = 0.0, x = H.x, z = H.z - 3, litR = 3.0, glowR = 5.0, state = "walk", alive = true, lamps = 1.0,
		beam = {on = false, ox = 0.0, oz = 0.0, dx = 0.0, dz = 1.0, range = 15.0, cos = 0.96}}
	var G := {
		time = 0.0, phase = phase, night = float(night), world = world, stats0 = stats0, player = player, players = [player], beam = player.beam,
		lamps = [], lights = [], pickups = [], enemies = [], chain = Chain.make_chain(),
		stats = {lampsRelit = 0.0, lampsPlanted = 0.0}, nightStats = {time = 0.0}, emitted = [],
		fx = Sinks.Fx.new(), ui = Sinks.UI.new(), audio = Sinks.Audio.new(), view = Sinks.View.new(),
	}
	G.withCtx = func(_P, fn): return fn.call()
	G.emit = func(name, data): G.emitted.append({name = name, data = data.duplicate()})
	return G


func _key_of(G: Dictionary, o) -> String:
	var W: Dictionary = G.world
	if is_same(o, W.hearth): return "H"
	if is_same(o, W.beacon): return "B"
	if JS.has(W.streetLamps, o): return "s" + JS.str(o.id)
	if JS.has(W.houses, o): return "h" + JS.str(o.id)
	if o is Dictionary and o.get("kind") == "planted": return "p" + JS.str(o.uid)
	return "?"


func _pick(o: Dictionary, keys: Array) -> Dictionary:
	var r := {}
	for k in keys:
		if o.get(k) != null: r[k] = o[k]
	return r


const LAMPF := ["lit", "gutterT", "joined", "connected", "ember", "dimOnly", "cutValue", "looped", "exposed", "waveAt", "flareAt", "dipAt", "emberHopN", "barDone"]


func _snapshot(G: Dictionary) -> Dictionary:
	var ch: Dictionary = G.chain
	var W: Dictionary = G.world
	var H: Dictionary = W.hearth
	var probes := {powered = [], reclaimed = [], flare = [], gscale = []}
	for i in 40:
		var x: float = H.x + fmod(i * 37.3, 90) - 45
		var z: float = H.z + fmod(i * 53.9, 110) - 10
		probes.powered.append(Chain.powered_at(G, x, z))
		probes.reclaimed.append(Chain.reclaimed_at(G, x, z))
	for l in W.streetLamps + G.lamps:
		probes.flare.append(Chain.flare_of(G, l))
		probes.gscale.append(Lamps.gutter_scale(G, l, l.x))
	var nodes: Array = []
	for n in ch.nodes:
		nodes.append(_pick(n, ["kind", "key", "r", "root", "connected", "parent", "depth", "exposed", "looped"]))
	var links: Array = []
	for L in ch.links:
		links.append([L[0].key, L[1].key, L[2], L[3], L[4]])
	var events: Array = []
	for e in ch.events:
		events.append({t = e.t, kind = e.kind, key = _key_of(G, e.obj), x = e.x, z = e.z, y = e.y, hop = e.hop})
	var street: Array = []
	for l in W.streetLamps:
		street.append(_pick(l, LAMPF))
	var lamps: Array = []
	for l in G.lamps:
		lamps.append(_pick(l, LAMPF + ["uid", "type", "x", "z", "t", "litR", "dimR", "gutter", "zapT", "ringT", "lit2", "spin", "beamLit"]))
	var houses: Array = []
	for h in W.houses:
		houses.append(_pick(h, ["state", "anchor", "connected", "looped", "exposed", "cutValue", "waveAt", "flareAt", "dipAt"]))
	var lights: Array = []
	for s in G.lights:
		var d := _pick(s, ["x", "z", "lit", "dim", "player", "kind", "connected", "down"])
		var k := _key_of(G, s.ref)
		d.ref = "P" if k == "?" else k
		lights.append(d)
	return {
		time = G.time,
		chain = {
			sig = ch.sig, reclaimT = ch.reclaimT, reclaimed = ch.reclaimed, blockFrac = ch.blockFrac, hearthScale = ch.hearthScale,
			connectedCount = ch.connectedCount, cutCount = ch.cutCount, changed = ch.changed, bridges = ch.bridges, looped = ch.looped,
			exposedCount = ch.exposedCount, lastRelink = ch.lastRelink, lastCut = ch.lastCut,
			nodes = nodes, edges = ch.edges, links = links,
			frontier = ch.frontier.map(func(n): return n.key), roots = ch.roots.map(func(n): return n.key),
			events = events, cellsHash = fnv(ch.reclaimedCells) if ch.reclaimedCells != null else 0,
		},
		street = street, lamps = lamps, houses = houses,
		hearth = _pick(H, ["connected", "looped", "exposed"]),
		beacon = _pick(W.beacon, ["connected", "looped", "exposed", "progress"]),
		lights = lights, pickups = G.pickups, stats = G.stats, nightStats = G.nightStats, emitted = G.emitted, lampUid = G.get("lampUid"),
		puffRings = JS.or_(G.get("puffRings"), []), player = _pick(G.player, ["x", "z", "lamps"]),
		probes = probes, fxProbe = G.fx.rng.next(),
	}


func _apply(G: Dictionary, op: Array, snaps: Array) -> void:
	var W: Dictionary = G.world
	match op[0]:
		"step":
			var dt: float = op[1]
			var view: bool = op.size() > 2 and JS.truthy(op[2])
			G.time += dt
			G.nightStats.time += dt
			Chain.update_chain(G, dt, view)
			Lamps.build_lights(G)
			Lamps.update_lamps(G, dt, view)
			Lamps.update_pickups(G, dt, view)
			Chain.update_cascade(G)
		"relight": Lamps.relight_street_lamp(G, W.streetLamps[int(op[1])])
		"snuff": Lamps.snuff_street_lamp(G, W.streetLamps[int(op[1])], op[2])
		"emberRelight": Lamps.ember_relight(G, W.streetLamps[int(op[1])], G.time + op[2])
		"restore": Lamps.restore_street_lamp(G, W.streetLamps[int(op[1])])
		"plant": Lamps.plant_lamp(G, op[1], op[2], op[3], JS.or_(op[4], 0.0))
		"remove": Lamps.remove_lamp(G, G.lamps[int(op[1])], op[2])
		"springFx": Lamps.spring_puff_fx(G, G.lamps[int(op[1])])
		"save": W.houses[int(op[1])].state = "saved"
		"beacon": W.beacon.progress = op[1]
		"ntime": G.nightStats.time = op[1]
		"player":
			G.player.x = op[1]
			G.player.z = op[2]
		"barDone":
			for l in W.streetLamps: l.barDone = true
		"snap": snaps.append(_snapshot(G))
		_: push_error("op " + str(op[0]))


func _run_case(c: Dictionary) -> void:
	var name := "chain seed %s %s %s" % [JS.str(c.seed), c.phase, c.pattern]
	var G := _make_g(c.seed, int(c.night), c.phase, c.stats0)
	var snaps: Array = []
	for op in c.ops:
		_apply(G, op, snaps)
	var p := Parity.new()
	if snaps.size() != c.snaps.size():
		p.errors.append("snapshots: want %d, got %d" % [c.snaps.size(), snaps.size()])
	else:
		for i in snaps.size():
			if not p.compare(c.snaps[i], snaps[i], "snap[%d]" % i):
				break
	if p.errors.is_empty():
		passed += 1
		print("ok   ", name, " (", snaps.size(), " snapshots, ", c.ops.size(), " ops)")
	else:
		failed += 1
		print("FAIL ", name)
		for e in p.errors:
			print("       ", e)
