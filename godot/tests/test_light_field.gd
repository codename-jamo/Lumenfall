extends SceneTree
## LightField rule tests (as the web game's light.js). Run: godot --headless --path godot -s res://tests/test_light_field.gd

var fails := 0

func check(name: String, got: int, want: int) -> void:
	if got != want:
		fails += 1
		print("FAIL ", name, ": got ", LightField.NAMES[got], ", want ", LightField.NAMES[want])
	else:
		print("ok   ", name)

func _init() -> void:
	var lamp_a := LightField.source(0, 0, 5.4, 7.0)
	var lamp_b := LightField.source(8, 0, 5.4, 7.0)
	var you := func(x): return LightField.source(x, 0, 3.8, 7.0, true)
	check("nothing is Dark", LightField.level_at([], 0, 0), LightField.DARK)
	check("inside one lamp's Lit core", LightField.level_at([lamp_a], 1, 0), LightField.LIT)
	check("between Lit and Dim edge", LightField.level_at([lamp_a], 6, 0), LightField.DIM)
	check("past the Dim edge", LightField.level_at([lamp_a], 7.5, 0), LightField.DARK)
	check("two lamps' Lit cores overlap", LightField.level_at([lamp_a, lamp_b], 4, 0), LightField.BLAZING)
	check("lantern + one lamp", LightField.level_at([lamp_a, you.call(2)], 2, 0), LightField.BLAZING)
	check("two lanterns alone stay Lit", LightField.level_at([you.call(0), LightField.source(1, 0, 3.8, 7.0, true)], 0.5, 0), LightField.LIT)
	check("lantern only in a lamp's Dim band", LightField.level_at([lamp_a, you.call(6)], 6, 0), LightField.LIT)
	print("LightField: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
