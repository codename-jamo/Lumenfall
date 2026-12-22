extends SceneTree
## Compile check: loads every script under core/, rules/, sim/ and reports the ones that fail to parse.
## Run: godot --headless --path godot -s res://tests/check_compile.gd     exit 0 = all compile

func _init() -> void:
	var bad := 0
	var n := 0
	for dir in ["res://core", "res://rules", "res://sim"]:
		for f in _scripts(dir):
			n += 1
			var s = ResourceLoader.load(f, "", ResourceLoader.CACHE_MODE_IGNORE)
			if s == null or not (s is GDScript) or not s.can_instantiate():
				bad += 1
				print("FAIL ", f)
	print("Compile: %d scripts, %d failed" % [n, bad])
	quit(1 if bad else 0)


func _scripts(dir: String) -> Array:
	var out: Array = []
	for f in DirAccess.get_files_at(dir):
		if f.ends_with(".gd"): out.append(dir + "/" + f)
	for d in DirAccess.get_directories_at(dir):
		out.append_array(_scripts(dir + "/" + d))
	return out
