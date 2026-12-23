class_name GMath
extends RefCounted
## core/math.js helpers, plus the JS behaviours GDScript does differently (Math.imul, Math.round, String(number)).


## Math.imul on unsigned 32-bit values: the low 32 bits of the product.
static func imul(x: int, y: int) -> int:
	return ((x & 0xFFFFFFFF) * (y & 0xFFFFFFFF)) & 0xFFFFFFFF


## core/math.js hashSeed(...parts): FNV-style, over String(part) for every part.
static func hash_seed(parts: Array) -> int:
	var h := 2166136261
	for p in parts:
		var s := js_str(p)
		for i in s.length():
			h ^= s.unicode_at(i)
			h = imul(h, 16777619)
		h ^= 0x9e3779b9
		h = imul(h, 16777619)
	return h & 0xFFFFFFFF


## JS String(v): integral numbers without ".0", others as the shortest string that reads back the same.
static func js_str(v: Variant) -> String:
	if v is float:
		if is_finite(v) and v == floor(v) and absf(v) < 1e21:
			return str(int(v))
		for decimals in range(1, 18):
			var s := String.num(v, decimals)
			if float(s) == v:
				return s
		return String.num(v, 17)
	if v is bool:
		return "true" if v else "false"
	return str(v)


## JS Math.round: halves round up (toward +infinity), unlike GDScript round().
static func js_round(x: float) -> float:
	return floor(x + 0.5)


static func clamp(v: float, lo: float, hi: float) -> float:
	return lo if v < lo else (hi if v > hi else v)


static func lerp(a: float, b: float, t: float) -> float:
	return a + (b - a) * t


static func smooth(t: float) -> float:
	return t * t * (3.0 - 2.0 * t)


static func dist2(ax: float, az: float, bx: float, bz: float) -> float:
	var dx := ax - bx
	var dz := az - bz
	return dx * dx + dz * dz


static func angle_wrap(a: float) -> float:
	while a > PI:
		a -= TAU
	while a < -PI:
		a += TAU
	return a


## Math.hypot for two values (sqrt of the sum of squares; parity is checked to 1e-6, not bit for bit).
## V8's Math.hypot, bit for bit (src/builtins/math.tq): normalise by the larger magnitude, Kahan-sum the squares,
## sqrt, scale back. sqrt(x*x + y*y) differs from it in the last bit often enough to drift long replays.
static func hypot(x: float, y: float) -> float:
	if is_nan(x) or is_nan(y):
		return INF if is_inf(x) or is_inf(y) else NAN
	var ax := absf(x)
	var ay := absf(y)
	var m := maxf(ax, ay)
	if m == INF: return INF
	if m == 0.0: return 0.0
	var sum := 0.0
	var comp := 0.0
	for v in [ax, ay]:
		var n: float = v / m
		var summand := n * n - comp
		var pre := sum + summand
		comp = (pre - sum) - summand
		sum = pre
	return sqrt(sum) * m
