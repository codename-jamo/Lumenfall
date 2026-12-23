class_name Parity
extends RefCounted
## Compares a Godot value with a trace value written by tools/trace.mjs (the web build's result).
## Follows the trace's shape: keys the trace has must exist and match; extra Godot keys are ignored.
## "<ref>", "<map>", "<typed>" in the trace are skipped; "<inf>" matches INF. Numbers match to 1e-6 relative.

var errors: Array = []
var max_errors := 12
var rel := 1e-6   # relative tolerance for numbers


func compare(exp: Variant, act: Variant, path := "") -> bool:
	var before := errors.size()
	_cmp(exp, act, path)
	return errors.size() == before


func _err(path: String, msg: String) -> void:
	if errors.size() < max_errors:
		errors.append("%s: %s" % [path if path != "" else "<root>", msg])


func _cmp(exp: Variant, act: Variant, path: String) -> void:
	if errors.size() >= max_errors:
		return
	if exp is String and exp.begins_with("<") and exp.ends_with(">"):
		if exp == "<inf>" and not (_is_num(act) and act == INF): _err(path, "want INF, got %s" % [act])
		elif exp == "<-inf>" and not (_is_num(act) and act == -INF): _err(path, "want -INF, got %s" % [act])
		return
	if exp == null:
		if act != null and not (act is float and (is_nan(act) or is_inf(act))):   # JSON writes NaN and Infinity as null
			_err(path, "want null, got %s" % _short(act))
		return
	if _is_num(exp):
		if not _is_num(act):
			_err(path, "want %s, got %s" % [exp, _short(act)])
		elif not _num_eq(float(exp), float(act)):
			_err(path, "want %s, got %s" % [GMath.js_str(float(exp)), GMath.js_str(float(act))])
		return
	if exp is bool:
		if not (act is bool) or act != exp: _err(path, "want %s, got %s" % [exp, _short(act)])
		return
	if exp is String:
		if not (act is String or act is StringName) or String(act) != exp: _err(path, "want \"%s\", got %s" % [exp, _short(act)])
		return
	if exp is Array:
		var arr = act
		if act is PackedInt32Array or act is PackedFloat64Array or act is PackedFloat32Array or act is PackedByteArray:
			arr = Array(act)
		if not (arr is Array):
			_err(path, "want array[%d], got %s" % [exp.size(), _short(act)])
			return
		if arr.size() != exp.size():
			_err(path, "want array[%d], got array[%d]" % [exp.size(), arr.size()])
			return
		for i in exp.size():
			_cmp(exp[i], arr[i], "%s[%d]" % [path, i])
		return
	if exp is Dictionary:
		if act is Object and act != null:   # a ported JS class (Surges): its properties
			for k in exp:
				if not (k in act):
					if exp[k] != null: _err(path + "." + k, "missing property")
					continue
				_cmp(exp[k], act.get(k), path + "." + k)
			return
		if not (act is Dictionary):
			_err(path, "want object, got %s" % _short(act))
			return
		for k in exp:
			if not act.has(k):
				if exp[k] != null: _err(path + "." + k, "missing")   # JS null and a missing key read the same
				continue
			_cmp(exp[k], act[k], path + "." + k)
		return
	_err(path, "unhandled trace value %s" % [exp])


func _is_num(v: Variant) -> bool:
	return v is int or v is float


func _num_eq(a: float, b: float) -> bool:
	if a == b:
		return true
	return absf(a - b) <= rel * 1e-3 + rel * maxf(absf(a), absf(b))


func _short(v: Variant) -> String:
	var s := str(v)
	return s if s.length() < 60 else s.substr(0, 57) + "..."
