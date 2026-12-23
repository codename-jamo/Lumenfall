extends SceneTree
## Full-run parity: replays a recorded balance-bot run (tools/trace.mjs run: every QA call the bot made in the web
## build) on the Godot game, and compares G with the web build's snapshot of the rules state at each checkpoint.
## Stops at the first checkpoint that differs and prints the differing fields.
## Run: godot --headless --path godot -s res://tests/test_run.gd [-- run_keeper_3 ...]   (default: every run_*.json)

var tol := 1e-6          # --tol=1e-12: report where the run first drifts at all
var keep_going := false  # --keep-going: print every differing checkpoint (first 3 fields), not just the first


func _init() -> void:
	GameData.web_parity()   # these traces come from the web build: no GODOT_TUNING
	var names: Array = []
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--tol="): tol = float(a.substr(6))
		elif a == "--keep-going": keep_going = true
		else: names.append(a)
	if names.is_empty():
		for f in DirAccess.get_files_at("res://tests/traces"):
			if f.begins_with("run_") and f.ends_with(".json"): names.append(f.get_basename())
	if names.is_empty():
		print("no run traces: node godot/tools/trace.mjs run")
		quit(1)
		return
	var fails := 0
	for name in names:
		if not _run(name): fails += 1
	print("Runs: %d of %d match to the end" % [names.size() - fails, names.size()])
	quit(1 if fails else 0)


func _run(name: String) -> bool:
	var t0 := Time.get_ticks_msec()
	var tr: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/traces/%s.json" % name))
	var game := Game.new()
	game.boot(tr.seed)
	var calls: Array = tr.calls
	var at := 0
	var matched := 0
	var drifted := 0
	for snap in tr.snaps:
		while at < int(snap.call):
			game.replay(_f64(calls[at]))
			at += 1
		var p := Parity.new()
		p.max_errors = 3 if keep_going else 15
		p.rel = tol
		p.compare(_f64(snap.state) if tr.get("exact", false) else snap.state, game.G)
		if not p.errors.is_empty() and keep_going:
			print("  step %d (t %.1f s): %s" % [snap.step, snap.step * 0.1, " | ".join(p.errors)])
			drifted += 1
			continue
		if not p.errors.is_empty():
			print("FAIL %s: differs at step %d (t %.1f s) after %d matching checkpoints" % [name, snap.step, snap.step * 0.1, matched])
			for e in p.errors: print("       ", e)
			return false
		matched += 1
	if drifted:
		print("DRIFT %s: %d of %d checkpoints differ at tolerance %g" % [name, drifted, tr.snaps.size(), tol])
		return false
	print("ok   %s: %d checkpoints (%.0f s of play) match, %.1f s" % [name, matched, tr.snaps[-1].step * 0.1 if matched else 0.0, (Time.get_ticks_msec() - t0) / 1000.0])
	return true


## The recorded inputs carry non-integer numbers bit-exact as "#<16 hex digits>" (tools/trace.mjs): decode them.
static func _f64(v: Variant) -> Variant:
	if v is String and v.length() == 17 and v.begins_with("#"):
		var b: PackedByteArray = v.substr(1).hex_decode()
		b.reverse()
		return b.decode_double(0)
	if v is Array:
		var o: Array = []
		for x in v: o.append(_f64(x))
		return o
	if v is Dictionary:
		var d := {}
		for k in v: d[k] = _f64(v[k])
		return d
	return v
