extends SceneTree
## Parity for the enemies + surges group: rules/enemies/*.gd and rules/surge.gd against the web build on hand-built G
## states (tools/trace_enemies.mjs writes tests/traces/enemies.json; each case carries the input it was built from).
## Run: godot --headless --path godot -s res://tests/test_enemies.gd     exit 0 = every case matches

var failed := 0
var passed := 0


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var path := "res://tests/traces/enemies.json"
	if not FileAccess.file_exists(path):
		print("SKIP enemies: no trace (run: node godot/tools/trace_enemies.mjs)")
		quit(1)
		return
	var cases: Dictionary = JSON.parse_string(FileAccess.get_file_as_string(path))
	for c in cases.scenarios: _scenario(c)
	for c in cases.damage: _damage(c)
	for c in cases.surges: _surge(c)
	print("Enemies parity: %d passed, %d failed" % [passed, failed])
	quit(1 if failed else 0)


func _report(name: String, p: Parity) -> bool:
	if p.errors.is_empty():
		return true
	failed += 1
	print("FAIL ", name)
	for e in p.errors:
		print("       ", e)
	return false


func _ok(name: String) -> void:
	passed += 1
	print("ok   ", name)


# ---- the G every case starts from (trace_enemies.mjs buildG)
func _build_g(input: Dictionary) -> Dictionary:
	var DATA: Dictionary = GameData.DATA
	var night := int(input.night)
	var world := World.generate_night(input.seed, night, DATA.nights[night])
	Nav.build_nav(world)
	var lit: Array = input.litLamps
	for i in world.streetLamps.size():
		var on := false
		for v in lit:
			if int(v) == i: on = true
		world.streetLamps[i].lit = on
	for h in world.houses: h.state = "lit"
	var P := {id = 0.0, x = float(input.P0[0]), z = float(input.P0[1]), alive = true, radius = 0.4, oil = float(input.oil), inMurk = true, glowR = 4.0, kx = 0.0, kz = 0.0,
		stats0 = input.stats0, beam = {on = false, ox = float(input.P0[0]), oz = float(input.P0[1]), dx = 0.0, dz = 1.0, range = 15.0, cos = 0.96}}
	P.beam.P = P
	var lights: Array = [{x = P.x, z = P.z, lit = 2.5, dim = 6.0, player = true, ref = P, kind = "player"}]
	var li: Array = input.lights
	for i in li.size():
		var l: Array = li[i]
		lights.append({x = l[0], z = l[1], lit = l[2], dim = l[3], player = false, connected = l[4], kind = "lamp", ref = {id = 100.0 + i}})
	var G := {time = 0.0, world = world, lights = lights, players = [P], player = P, beam = P.beam, stats0 = input.stats0, lamps = [], enemies = [], pendingBursts = [],
		stats = {kills = 0.0, bursts = 0.0, crits = 0.0}, rng = Rng.new(int(input.rngSeed)), fx = Sinks.Fx.new(), ui = Sinks.UI.new(), audio = Sinks.Audio.new(), hurts = []}
	G.hurtPlayer = func(a, x = null, z = null, s = null, _P = null): G.hurts.append([a, x, z, s, G.time])
	G.spawnNear = func(t, x, z): return Enemies.spawn_enemy(G, t, x, z)
	G.damageEnemy = func(e, a, s = null): return Enemies.damage_enemy(G, e, a, s)
	return G


func _bursts(G: Dictionary) -> Array:
	var out: Array = []
	for b in G.pendingBursts:
		out.append({x = b.x, z = b.z, t = b.t, big = b.big, chain = b.chain, extra = JS.flag(b, "extra"), fromId = b.from.id if b.from != null else -1.0})
	return out


func _marks(G: Dictionary) -> Array:
	var out: Array = []
	var m = G.get("snuffMarks")
	if m != null:
		for id in m: out.append([id, m[id]])
	return out


func _snap_g(G: Dictionary) -> Dictionary:
	return {time = G.time, enemies = G.enemies, bursts = _bursts(G), stats = G.stats, hurts = G.hurts, marks = _marks(G),
		hitStop = JS.num(G, "hitStop"), kx = G.player.kx, kz = G.player.kz}


# ---- scenario: a pack around a moving lamplighter
func _scenario(c: Dictionary) -> void:
	var input: Dictionary = c.input
	var name := "scenario seed %d night %d" % [input.seed, int(input.night) + 1]
	var G := _build_g(input)
	for s in input.spawns:
		var e := Enemies.spawn_enemy(G, s.type, s.x, s.z)
		for k in s.set: e[k] = s.set[k]
		if JS.flag(s, "watch"): Enemies.start_watch(G, e, G.player)
		if s.get("goal") != null:
			e.goal = G.world.streetLamps[int(s.goal)]; e.surge = {t = 0.0}
	var snaps: Array = c.snaps
	var p := Parity.new()
	if not p.compare(snaps[0], _snap_g(G)):
		_report(name + " (spawn)", p)
		return
	var si := 1
	var dt: float = 1.0 / float(input.hz)
	for s in int(input.steps):
		var P: Dictionary = G.player
		var pp: Array = input.path[s]
		G.time += dt
		P.x = pp[0]; P.z = pp[1]
		P.beam.ox = P.x; P.beam.oz = P.z; P.beam.dx = pp[2]; P.beam.dz = pp[3]; P.beam.on = pp[4]
		G.lights[0].x = P.x; G.lights[0].z = P.z
		Enemies.update_enemies(G, dt)
		for b in G.pendingBursts: b.t -= dt
		var ready: Array = G.pendingBursts.filter(func(b): return b.t <= 0)
		G.pendingBursts = G.pendingBursts.filter(func(b): return b.t > 0)
		for b in ready: Enemies.do_burst(G, b)
		if (s + 1) % int(input.every) == 0:
			var act := _snap_g(G)
			act.watchers = Enemies.watcher_count(G)
			p = Parity.new()
			if not p.compare(snaps[si], act):
				_report("%s at step %d" % [name, s + 1], p)
				return
			si += 1
	p = Parity.new()
	if not p.compare(c.rngEnd, [G.rng.next(), G.fx.rng.next()]):
		_report(name + " (rng streams at the end)", p)
		return
	_ok("%s: %d snapshots, %d enemies at the end" % [name, si, G.enemies.size()])


# ---- damage / kill / burst / clear / marks ops
func _damage(c: Dictionary) -> void:
	var name := "damage seed %d" % c.input.seed
	var G := _build_g(c.input)
	var ops: Array = c.ops
	for i in ops.size():
		var act = _apply(G, ops[i])
		var p := Parity.new()
		if not p.compare(c.out[i], act):
			_report("%s op %d %s" % [name, i, JSON.stringify(ops[i])], p)
			return
	var p := Parity.new()
	if not p.compare(c.rngEnd, [G.rng.next(), G.fx.rng.next()]):
		_report(name + " (rng streams at the end)", p)
		return
	_ok("%s: %d ops" % [name, ops.size()])


func _apply(G: Dictionary, op: Array) -> Variant:
	var k: String = op[0]
	match k:
		"spawn": return Enemies.spawn_enemy(G, op[1], op[2], op[3])
		"time":
			G.time = float(op[1]); return null
		"set":
			var e: Dictionary = G.enemies[int(op[1])]
			for key in op[2]: e[key] = G.beam if (op[2][key] is String and op[2][key] == "$beam") else op[2][key]
			return null
		"dmg":
			Enemies.damage_enemy(G, G.enemies[int(op[1])], op[2], op[3]); return _snap_g(G)
		"bursts":
			var ready: Array = G.pendingBursts
			G.pendingBursts = []
			for b in ready: Enemies.do_burst(G, b)
			return _snap_g(G)
		"mark":
			Enemies.mark_snuff(G, op[1], op[2], op[3], op[4]); return _marks(G)
		"mul":
			var P: Dictionary = G.player
			var r: Array = [Enemies.beam_mul(G, null), Enemies.beam_mul(G, P)]
			P.overT = G.time + 1; r.append(Enemies.beam_mul(G, P)); P.overMul = 2.0; r.append(Enemies.beam_mul(G, P))
			P.shutBonusUntil = G.time + 1; r.append(Enemies.beam_mul(G, P))
			P.overT = 0.0; r.append(Enemies.beam_mul(G, P)); P.erase("overT"); P.erase("overMul"); P.erase("shutBonusUntil")
			return r
		"watch":
			Enemies.start_watch(G, G.enemies[int(op[1])], G.player); return G.enemies[int(op[1])]
		"count": return Enemies.watcher_count(G)
		"clear":
			Enemies.clear_enemies(G, op[1]); return _snap_g(G)
	push_error("op " + k)
	return null


# ---- surges
func _surge(c: Dictionary) -> void:
	var input: Dictionary = c.input
	var name := "surges seed %d night %d" % [input.seed, int(input.night) + 1]
	var G := _build_g(input)
	_build_chain(G, input)
	G.phase = "walk"; G.nightStats = {time = float(input.nightTime0)}; G.coopScale = 1.0
	var S := Surges.new()
	G.surge = S
	var drag: Array = []
	for t in [0, 100, 719, 720, 839, 840, 1000, 1500, 5000]: drag.append(S.drag_step(t))
	S.reset(input.surgeNight)
	var p := Parity.new()
	if not p.compare(c.r0, {drag = drag, reset = _snap_surge(S), quiet = S.quiet(G), warn = S.warn_time(G)}):
		_report(name + " (reset, dragStep, quiet, warnTime)", p)
		return
	S.force(G)
	var si := 0
	var dt: float = 1.0 / float(input.hz)
	for s in int(input.steps):
		G.time += dt; G.nightStats.time += dt
		S.update(G, dt)
		if (s + 1) % int(input.every) == 0:
			p = Parity.new()
			if not p.compare(c.snaps[si], _snap_surge_full(S, G)):
				_report("%s at step %d" % [name, s + 1], p)
				return
			si += 1
	p = Parity.new()
	if not p.compare(c.rngEnd, [G.rng.next(), G.fx.rng.next()]):
		_report(name + " (rng streams at the end)", p)
		return
	_ok("%s: %d snapshots, %d surges" % [name, si, S.count])


func _build_chain(G: Dictionary, input: Dictionary) -> void:
	var H: Dictionary = G.world.hearth
	var nodes: Array = [{obj = H, kind = "hearth", x = H.x, z = H.z, root = true, parent = -1.0}]
	var cl: Array = input.chainLamps
	for i in cl.size():
		var l: Dictionary = G.world.streetLamps[int(cl[i])]
		l.cutValue = input.cut[i]; l.connected = true
		nodes.append({obj = l, kind = "street", x = l.x, z = l.z, root = false, parent = float(i)})
	var links: Array = []
	for i in range(1, nodes.size()): links.append([nodes[i - 1], nodes[i], i % 3 != 0])
	var frontier: Array = nodes.slice(1)
	frontier.reverse()
	G.chain = {nodes = nodes, links = links, frontier = frontier}


func _snap_surge(S: Surges) -> Dictionary:
	return {nextT = S.nextT, count = S.count, intensity = S.intensity, hush = S.hush, quietUntil = S.quietUntil, drag = S.drag, flickT = S.flickT}


func _snap_surge_full(S: Surges, G: Dictionary) -> Dictionary:
	var o := _snap_surge(S)
	o.lastFlicker = S.lastFlicker
	o.marker = S.marker()
	var cs = S.cur
	o.cur = null
	if cs != null:
		o.cur = {phase = cs.phase, t = cs.t, warn = cs.warn, ox = cs.ox, oz = cs.oz, dx = cs.dx, dz = cs.dz, len = cs.len, front = cs.front, alpha = cs.alpha, n = cs.n,
			foes = cs.foes.size(), target = {x = cs.target.x, z = cs.target.z, kind = cs.target.kind, y = cs.target.get("y")}}
	var dips: Array = []
	for n in G.chain.nodes: dips.append(JS.nn(n.obj.get("dipAt"), -1.0))
	o.dips = dips
	o.enemies = G.enemies
	o.stats = G.stats
	return o
