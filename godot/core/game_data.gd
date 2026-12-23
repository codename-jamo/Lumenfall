class_name GameData
extends RefCounted
## The tuning data (core/data.json, exported from the web build's data.js by tools/export_data.mjs).
## GameData.DATA is the web game's DATA, as dictionaries; numbers are floats, +-1e308 is INF again.
## GODOT_TUNING is where the Godot game deliberately differs from the web (applied on top of data.json). The parity
## tests replay web traces, so they call GameData.web_parity() first to put the web values back.

## "path/to/key": value. Keep this short, and say why next to each entry.
const GODOT_TUNING := {
	"enemies/gloam/speed": 3.2,   # web 2.2: the rigged hound's gallop looked like slow motion at a brute's pace
}

static var DATA: Dictionary
static var VERSION: String
static var CHANNEL: String
static var _web := {}   # path -> the web value GODOT_TUNING replaced
## The Godot PTR's own version (release/changelog.json, top entry), shown on the title and pause screens.
## VERSION above stays the web rules version the port follows.
static var PTR_VERSION := "dev"


static func _static_init() -> void:
	var j: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://core/data.json"))
	VERSION = j.VERSION
	CHANNEL = j.CHANNEL
	DATA = _fix(j.DATA)
	var cl = JSON.parse_string(FileAccess.get_file_as_string("res://release/changelog.json")) if FileAccess.file_exists("res://release/changelog.json") else null
	if cl is Dictionary and not cl.releases.is_empty(): PTR_VERSION = cl.releases[0].v
	for path in GODOT_TUNING:
		var keys: PackedStringArray = path.split("/")
		var d: Dictionary = DATA
		for i in keys.size() - 1: d = d[keys[i]]
		assert(d.has(keys[-1]), "GODOT_TUNING: no such key " + path)
		_web[path] = d[keys[-1]]
		d[keys[-1]] = GODOT_TUNING[path]


## Undo GODOT_TUNING so DATA is exactly the web game's again (parity tests, before they build any state).
static func web_parity() -> void:
	for path in _web:
		var keys: PackedStringArray = path.split("/")
		var d: Dictionary = DATA
		for i in keys.size() - 1: d = d[keys[i]]
		d[keys[-1]] = _web[path]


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
