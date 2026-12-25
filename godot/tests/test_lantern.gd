extends SceneTree
## The Lamplighter's first-person lantern, checked in the running game: plays a real run (play.tscn), puts the player
## in states a night has (full, low, empty, snuffed, hot, locked, beaming, walking) and checks what the lantern shows.
## Run (needs a window for the pictures; without --out it also runs --headless):
##   godot --path godot -s res://tests/test_lantern.gd -- --shot=none --warm=-1 --music=off --seed=3 \
##     [--lantern=original] [--out=dir] [--tag=name] [--clean] [--quick]
## exit 0 = pass

var play: Node3D
var G: Dictionary
var vm: Viewmodel
var bad := 0
var out := ""
var tag := ""
var clean := false
var quick := false
var hold := {}             # what to keep P at while a state is shown


func _initialize() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--out="): out = a.substr(6)
		if a.begins_with("--tag="): tag = a.substr(6)
		if a == "--clean": clean = true
		if a == "--quick": quick = true      # stop before the two drain checks (for looking at pictures)
	_run.call_deferred()


func _check(ok: bool, what: String) -> void:
	print("PASS " if ok else "FAIL ", what)
	if not ok: bad += 1


func _wait(s: float) -> void:
	var t0 := Time.get_ticks_msec()
	while Time.get_ticks_msec() - t0 < s * 1000.0:
		await process_frame
		for k in hold: G.player[k] = hold[k]


func _shot(name: String) -> void:
	if out == "": return
	if clean:                        # without the HUD, for looking at the lantern
		play.hud.visible = false
		await process_frame
	await RenderingServer.frame_post_draw
	root.get_texture().get_image().save_png("%s/%s%s.png" % [out, tag, name])


func _angle(share: float) -> float:
	return lerpf(deg_to_rad(127.0), deg_to_rad(-127.0), clampf(share, 0, 1))


func _heat_angle() -> float:
	return vm.needle_pivot.get_node("needle").rotation.z


func _run() -> void:
	play = load("res://play/play.tscn").instantiate()
	root.add_child(play)
	await process_frame
	G = play.G
	vm = play.vm
	var P: Dictionary = G.player
	var mx: float = G.stats0.maxOil
	# a dark street by an unlit lamp, away from the Hearth
	var H: Dictionary = G.world.hearth
	var best = null
	for l in G.world.streetLamps:
		if JS.truthy(l.get("lit")) or Light.level_at(G, l.x, l.z) > 0: continue
		var d: float = absf(GMath.hypot(l.x - H.x, l.z - H.z) - 40.0)
		if best == null or d < best[0]: best = [d, l]
	var lamp: Dictionary = best[1]
	P.x = lamp.x + 1.5; P.z = lamp.z + 1.5
	P.yaw = atan2(-(H.x - P.x), -(H.z - P.z)); P.pitch = 0.0
	G.god = true
	G.forceInput = {moveX = 0.0, moveY = 0.0}
	await _wait(0.5)
	var R: RefinedLantern = vm.refined
	var want_refined: bool = vm.lantern == "refined"
	_check((R != null) == want_refined, "lantern in hand: %s" % ("refined" if R != null else "original"))
	_check(vm.arm.get_child_count() == 1, "the fist and sleeve are there")

	# ---- held states
	for s in [["full", 1.0], ["half", 0.5], ["low", 0.15], ["empty", 0.0]]:
		hold = {oil = mx * s[1], heat = 0.0, lock = 0.0}
		await _wait(1.2)
		if R != null:
			_check(R.needles.size() == 2 and R.needles.all(func(n): return absf(n.rotation.z - _angle(s[1])) < 0.05), "%s: both fuel needles at %.0f deg" % [s[0], rad_to_deg(_angle(s[1]))])
			_check(R.flame.visible == (s[1] > 0), "%s: flame %s" % [s[0], "lit" if s[1] > 0 else "out"])
			_check(vm.flame_light.visible == (s[1] > 0), "%s: lantern light %s" % [s[0], "on" if s[1] > 0 else "off"])
		await _shot(s[0])

	# ---- flicker: what the flame and its light do over 2 s
	for s in [["full", 1.0], ["low", 0.15]]:
		hold = {oil = mx * s[1], heat = 0.0, lock = 0.0}
		await _wait(0.4)
		var lo := 9.0; var hi := 0.0; var frames := {}
		var t0 := Time.get_ticks_msec()
		var f0 := Engine.get_process_frames()
		while Time.get_ticks_msec() - t0 < 2000:
			await _wait(0.01)
			lo = minf(lo, vm.flame_light.light_energy); hi = maxf(hi, vm.flame_light.light_energy)
			if R != null: frames[R.sprite.frame] = true
		print("     %s: light energy %.3f .. %.3f, %d flame frames seen, %d fps" % [s[0], lo, hi, frames.size(), (Engine.get_process_frames() - f0) / 2])
		if R != null and s[0] == "full": _check(frames.size() >= 12, "the flame animates")
		if s[0] == "low": _check(lo < hi * 0.75, "low oil: the light flickers")

	# ---- heat: the needle, and the glass going red
	hold = {oil = mx, heat = 0.0, lock = 0.0}
	await _wait(0.2)
	var cool := vm.glass_col
	_check(absf(_heat_angle() - 1.2) < 0.01, "cold: heat needle at rest")
	if R != null: _check(R.heat_mat.emission_energy_multiplier < 0.01, "cold: heat dial dark")
	hold.heat = 0.5
	await _wait(0.2)
	var warm: float = R.heat_mat.emission_energy_multiplier if R != null else 0.0
	await _shot("warm")
	hold.heat = 0.95
	await _wait(0.3)
	_check(absf(_heat_angle() - lerpf(1.2, -1.2, 0.95)) < 0.05, "hot: heat needle in the red")
	if R != null: _check(warm > 0.05 and R.heat_mat.emission_energy_multiplier > warm * 2, "the heat dial glows as it heats: %.2f half way, %.2f hot" % [warm, R.heat_mat.emission_energy_multiplier])
	_check(vm.glass_col.b < cool.b * 0.75, "hot: glass, flame and light turn red")
	await _shot("hot")
	hold.lock = 1.0
	await _wait(0.2)
	_check(absf(_heat_angle() + 1.2) < 0.09, "overheated: heat needle pinned, shaking")
	hold = {oil = mx, heat = 0.0, lock = 0.0}
	await _wait(0.2)

	# ---- the beam and the walk (the animations read the same state as before)
	G.forceInput = {moveX = 0.0, moveY = 0.0, beam = true}
	hold = {oil = mx, lock = 0.0}
	await _wait(1.0)
	_check(JS.truthy(P.beamOn) and vm.beam.visible and vm.raise > 0.95, "beam: on, the lantern raised")
	_check(P.heat > 0.0, "beam: heat builds (%.2f)" % P.heat)
	await _shot("beam")
	G.forceInput = {moveX = 0.0, moveY = 1.0}
	hold = {oil = mx, heat = 0.0, lock = 0.0}
	await _wait(0.6)
	_check(vm.raise < 0.05 and JS.num(P, "moving") > 0.5 and absf(vm.L.rotation.z) < 0.4, "walking: lowered, swinging")
	await _shot("walk")
	if quick: quit(1 if bad else 0); return

	# ---- the real thing: oil draining in the dark, then running out
	G.forceInput = {moveX = 0.0, moveY = 0.0}
	hold = {}
	G.god = false
	P.oil = mx * 0.6
	await _wait(0.8)
	var a: float = P.oil
	await _wait(1.5)
	_check(P.oil < a, "oil burns down in the dark: %.1f -> %.1f in 1.5 s" % [a, P.oil])
	if R != null: _check(absf(R.needles[1].rotation.z - _angle(P.oil / mx)) < 0.06, "the needle follows the oil as the game changes it")
	P.oil = 0.5                      # the dark burns the last of it
	for i in 40:
		if P.alive: await _wait(0.1)
	await _wait(0.15)
	_check(not P.alive and P.oil <= 0, "out of oil in the dark: snuffed")
	print("     alive=%s oil=%.2f phase=%s" % [P.alive, P.oil, G.phase])
	if R != null: _check(not R.flame.visible and not vm.flame_light.visible, "snuffed: flame and light out")
	await _shot("snuffed")
	print("Lantern: ", "FAILED %d" % bad if bad else "PASS")
	quit(1 if bad else 0)
