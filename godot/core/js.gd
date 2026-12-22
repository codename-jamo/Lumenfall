class_name JS
extends RefCounted
## JavaScript semantics the line-for-line port needs, where GDScript differs. Use these, not the built-ins, in rules/:
##  - identity: JS `===` on objects, `arr.includes(o)`, `arr.indexOf(o)`, `splice(indexOf(o), 1)`.
##    GDScript `==`, `Array.has`, `Array.find`, `Array.erase` compare Dictionaries and Arrays BY VALUE (deep):
##    wrong answers when two entities look alike, and slow. Use JS.same / JS.has / JS.idx / JS.remove.
##  - sort: JS Array.prototype.sort is stable; GDScript sort_custom is not (ties come out in any order, and the
##    RNG-driven code downstream diverges). Use JS.sort(arr, cmp) with the JS comparator (returns a number).
##  - truthiness: `if (x)`, `x || d`, `x && y`, `x ?? d`, `!!x`.


## JS truthiness: false for null, false, 0, NaN, "" (also an empty StringName); true for everything else
## (including empty arrays and objects, as in JS).
static func truthy(v: Variant) -> bool:
	match typeof(v):
		TYPE_NIL: return false
		TYPE_BOOL: return v
		TYPE_INT: return v != 0
		TYPE_FLOAT: return v != 0.0 and not is_nan(v)
		TYPE_STRING, TYPE_STRING_NAME: return String(v) != ""
	return true


## `a || b`: a when truthy, else b.
static func or_(a: Variant, b: Variant) -> Variant:
	return a if truthy(a) else b


## `a ?? b`: a unless null, else b.
static func nn(a: Variant, b: Variant) -> Variant:
	return b if a == null else a


## `d.k || 0` for a number field that may be missing: d.get(k) as a float, 0 when missing / null / false.
static func num(d: Dictionary, k: Variant, default := 0.0) -> float:
	var v = d.get(k)
	if not truthy(v):
		return default
	return float(v)


## `!!d.k`
static func flag(d: Dictionary, k: Variant) -> bool:
	return truthy(d.get(k))


## JS `a === b`: identity for Dictionaries / Arrays / Objects, value for numbers / strings / bools / null.
static func same(a: Variant, b: Variant) -> bool:
	var ta := typeof(a)
	if ta == TYPE_DICTIONARY or ta == TYPE_ARRAY or ta == TYPE_OBJECT:
		return is_same(a, b)
	if (ta == TYPE_INT or ta == TYPE_FLOAT) and (typeof(b) == TYPE_INT or typeof(b) == TYPE_FLOAT):
		return float(a) == float(b)
	if (ta == TYPE_STRING or ta == TYPE_STRING_NAME) and (typeof(b) == TYPE_STRING or typeof(b) == TYPE_STRING_NAME):
		return String(a) == String(b)
	return typeof(b) == ta and a == b


## `arr.indexOf(x)` (identity for objects)
static func idx(arr: Array, x: Variant) -> int:
	for i in arr.size():
		if same(arr[i], x):
			return i
	return -1


## `arr.includes(x)` (identity for objects)
static func has(arr: Array, x: Variant) -> bool:
	return idx(arr, x) >= 0


## `const i = arr.indexOf(x); if (i >= 0) arr.splice(i, 1)` -> true when removed
static func remove(arr: Array, x: Variant) -> bool:
	var i := idx(arr, x)
	if i < 0:
		return false
	arr.remove_at(i)
	return true


## Stable sort in place with a JS comparator `cmp(a, b) -> number` (< 0: a first). Returns arr, like JS.
static func sort(arr: Array, cmp: Callable) -> Array:
	var n := arr.size()
	if n < 2:
		return arr
	var src := arr.duplicate()
	var dst := arr.duplicate()
	var width := 1
	while width < n:
		var i := 0
		while i < n:
			var mid := mini(i + width, n)
			var hi := mini(i + 2 * width, n)
			var l := i
			var r := mid
			var k := i
			while l < mid and r < hi:
				if float(cmp.call(src[r], src[l])) < 0.0:   # strictly smaller on the right moves first: stable
					dst[k] = src[r]
					r += 1
				else:
					dst[k] = src[l]
					l += 1
				k += 1
			while l < mid:
				dst[k] = src[l]
				l += 1
				k += 1
			while r < hi:
				dst[k] = src[r]
				r += 1
				k += 1
			i += 2 * width
		var t := src
		src = dst
		dst = t
		width *= 2
	for i in n:
		arr[i] = src[i]
	return arr


## Default JS sort (no comparator) on numbers is by STRING; the rules only sort numbers with a comparator.
## `arr.sort((a, b) => a - b)`:
static func sort_num(arr: Array) -> Array:
	return sort(arr, func(a, b): return float(a) - float(b))


## `+x.toFixed(n)`
static func fixed(x: float, n: int) -> float:
	return float(String.num(x, n)) if is_finite(x) else x


## `Math.min(...arr)` / `Math.max(...arr)` (INF / -INF for an empty list, as in JS)
static func min_of(arr: Array) -> float:
	var m := INF
	for v in arr:
		m = minf(m, v)
	return m


static func max_of(arr: Array) -> float:
	var m := -INF
	for v in arr:
		m = maxf(m, v)
	return m


## `{ ...a, ...b }` (shallow; later wins)
static func spread(a: Dictionary, b := {}) -> Dictionary:
	var o := a.duplicate()
	o.merge(b, true)
	return o


## String(x) for numbers in keys and text
static func str(v: Variant) -> String:
	return GMath.js_str(v)
