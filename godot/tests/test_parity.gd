extends SceneTree
## Parity: the Godot rules against the web build's traces (tools/trace.mjs writes tests/traces/*.json).
## Run: godot --headless --path godot -s res://tests/test_parity.gd [-- suite...]    exit 0 = every case matches

var failed := 0
var passed := 0


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var want := OS.get_cmdline_user_args()
	for suite in ["world", "light"]:
		if want.size() > 0 and not (suite in want):
			continue
		var path := "res://tests/traces/%s.json" % suite
		if not FileAccess.file_exists(path):
			print("SKIP %s: no trace (run: node godot/tools/trace.mjs %s)" % [suite, suite])
			failed += 1
			continue
		var cases: Array = JSON.parse_string(FileAccess.get_file_as_string(path))
		call("_suite_" + suite, cases)
	_self_check()
	print("Parity: %d passed, %d failed" % [passed, failed])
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


## The comparer must catch a difference: a wrong number, a missing key, a wrong array length, a wrong string.
func _self_check() -> void:
	var bad := 0
	for pair in [[{a = 1.0}, {a = 1.001}], [{a = 1.0}, {}], [[1, 2], [1]], [{s = "x"}, {s = "y"}], [{b = true}, {b = false}]]:
		var p := Parity.new()
		if p.compare(pair[0], pair[1]):
			bad += 1
	var p := Parity.new()
	if not p.compare({a = 1.0, r = "<ref>", i = "<inf>"}, {a = 1.0 + 1e-9, r = 5, i = INF, extra = 1}):
		bad += 1
	if bad:
		failed += 1
		print("FAIL comparer self-check (%d)" % bad)
	else:
		passed += 1
		print("ok   comparer self-check")


static func fnv(arr: PackedByteArray) -> int:
	var h := 2166136261
	for v in arr:
		h ^= v
		h = GMath.imul(h, 16777619)
	return h


func _suite_world(cases: Array) -> void:
	var D: Dictionary = GameData.DATA
	for c in cases:
		var night := int(c.night)
		var world := World.generate_night(c.seed, night, D.nights[night])
		var nav := Nav.build_nav(world)
		var H: Dictionary = world.hearth
		var B: Dictionary = world.beacon
		var dist := Nav.bfs(nav, [Nav.nearest_walkable(nav, H.x, H.z - 4)])
		var sum := 0
		for v in dist:
			sum += v
		var probes: Array = []
		for k in 12:
			var x := 3 + fmod(k * 37.7, world.E - 6)
			var z := 3 + fmod(k * 53.3, world.E - 6)
			probes.append({step = Nav.step_along(nav, dist, x, z), line = Nav.clear_line(nav, x, z, B.x, B.z), near = Nav.nearest_walkable(nav, x, z)})
		var act := {world = world, nav = {n = nav.n, walkHash = fnv(nav.walk), distSum = sum, reach = Nav.check_reachable(world), probes = probes}}
		var p := Parity.new()
		p.compare({world = c.world, nav = c.nav}, act)
		_report("world seed %d night %d" % [c.seed, night + 1], p)


func _suite_light(cases: Array) -> void:
	var D: Dictionary = GameData.DATA
	for c in cases:
		var world := World.generate_night(c.seed, int(c.night), D.nights[int(c.night)])
		var players: Array = c.players
		var lights: Array = []
		for i in c.lights.size():
			var l: Dictionary = c.lights[i].duplicate()
			l.ref = players[int(l.pi)] if l.player else {id = 100 + i}
			lights.append(l)
		var G := {world = world, lights = lights, players = players, player = players[0], beam = players[0].beam}
		var act_s: Array = []
		for s in c.samples:
			var r := Light.sample(G, s[0], s[1], s[2])
			act_s.append([s[0], s[1], s[2], r.level, r.worldLit, r.playerLit, r.highest, Light.world_level_at(G, s[0], s[1]), Light.beams_reaching(G, s[0], s[1], s[2]).size()])
		var act_g: Array = []
		for g in c.segs:
			act_g.append([g[0], g[1], g[2], g[3], Light.segment_blocked(world, g[0], g[1], g[2], g[3]),
				Light.segment_blocked(world, g[0], g[1], g[2], g[3], true), Light.link_blocked(world, g[0], g[1], g[2], g[3])])
		var p := Parity.new()
		p.compare({samples = c.samples, segs = c.segs}, {samples = act_s, segs = act_g})
		_report("light seed %d %s" % [c.seed, "co-op" if c.coop else "solo"], p)
