extends SceneTree
## Core helpers against values the web build gives (checked in Node): RNG stream, hashSeed, String(number), Math.round.
## Run: godot --headless --path godot -s res://tests/test_core.gd

var fails := 0

func eq(name: String, got: Variant, want: Variant) -> void:
	if typeof(got) == typeof(want) and got == want or (got is float or got is int) and (want is float or want is int) and absf(got - want) < 1e-12:
		print("ok   ", name)
	else:
		fails += 1
		print("FAIL ", name, ": got ", got, ", want ", want)

func _init() -> void:
	var r := Rng.new(7)
	eq("rng(7) first", r.next(), 0.011704753153026104)
	eq("rng(7) second", r.next(), 0.06195825757458806)
	eq("hashSeed(1, district, 0)", GMath.hash_seed([1, "district", 0]), 5676343)
	eq("hashSeed(2.5, x)", GMath.hash_seed([2.5, "x"]), 2560432788)
	eq("String(3.0)", GMath.js_str(3.0), "3")
	eq("String(0.1)", GMath.js_str(0.1), "0.1")
	eq("String(2.5)", GMath.js_str(2.5), "2.5")
	eq("String(-1.25)", GMath.js_str(-1.25), "-1.25")
	eq("Math.round(-2.5)", GMath.js_round(-2.5), -2.0)
	eq("Math.round(2.5)", GMath.js_round(2.5), 3.0)
	eq("DATA loads, INF restored", GameData.DATA.bar.soloPauseTime, INF)
	print("Core: ", "PASS" if fails == 0 else "%d FAILED" % fails)
	quit(1 if fails else 0)
