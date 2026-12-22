class_name GameData
extends RefCounted
## The tuning data (core/data.json, exported from the web build's data.js by tools/export_data.mjs).
## GameData.DATA is the web game's DATA, as dictionaries; numbers are floats, +-1e308 is INF again.

static var DATA: Dictionary
static var VERSION: String
static var CHANNEL: String


static func _static_init() -> void:
	var j: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://core/data.json"))
	VERSION = j.VERSION
	CHANNEL = j.CHANNEL
	DATA = _fix(j.DATA)


static func _fix(v: Variant) -> Variant:
	if v is Dictionary:
		for k in v:
			v[k] = _fix(v[k])
	elif v is Array:
		for i in v.size():
			v[i] = _fix(v[i])
	elif v is float:
		if v >= 1e307:
			return INF
		if v <= -1e307:
			return -INF
	return v
