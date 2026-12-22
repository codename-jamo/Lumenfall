class_name Rng
extends RefCounted
## core/math.js makeRng (mulberry32): the same seed gives the same numbers as the web build, bit for bit.
## JS r() is next(); r.range / r.int / r.sign / r.pick / r.weighted keep their names (int_ and range_ clash with
## built-ins, so they carry an underscore).

var a: int


func _init(seed: int) -> void:
	a = seed & 0xFFFFFFFF
	if a == 0:
		a = 1


func next() -> float:
	a = (a + 0x6D2B79F5) & 0xFFFFFFFF
	var t := a
	t = GMath.imul(t ^ (t >> 15), t | 1)
	t = (t ^ ((t + GMath.imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF)) & 0xFFFFFFFF
	return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0


func range_(lo: float, hi: float) -> float:
	return lo + (hi - lo) * next()


func int_(lo: float, hi: float) -> int:
	return int(floor(lo + (hi - lo + 1.0) * next()))


func sign() -> float:
	return -1.0 if next() < 0.5 else 1.0


func pick(arr: Array) -> Variant:
	return arr[int(floor(next() * arr.size()))]


func weighted(weights: Dictionary) -> Variant:
	var total := 0.0
	for k in weights:
		total += weights[k]
	var x := next() * total
	for k in weights:
		x -= weights[k]
		if x <= 0.0:
			return k
	return weights.keys()[0]
