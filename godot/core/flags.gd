class_name Flags
extends RefCounted
## core/flags.js: feature flags. The web reads overrides from the address (#flags=-firstRound); Godot reads them from
## the command line after `--` (--flags=-firstRound,aidebug). Only the flags the ported rules read are listed.

const DEFAULTS := {
	firstRound = true,   # v8.10.2: on by default. The First Round tutorial (rules/first_round.gd) replaces the night 1 lesson
	streets = true,      # v8.15: street-network districts (rules/streets.gd); --flags=-streets for the old 6x6 grid
	aidebug = false,     # v8.11: AI debug labels (not drawn in Godot yet)
}

static var _flags = null


static func flag(name: String) -> bool:
	if _flags == null:
		_flags = DEFAULTS.duplicate()
		for a in OS.get_cmdline_user_args():
			if a.begins_with("--flags="):
				for f in a.substr(8).split(",", false):
					var on := not f.begins_with("-")
					_flags[f.trim_prefix("-").trim_prefix("+")] = on
	return bool(_flags.get(name, false))


## tests set a flag directly
static func set_flag(name: String, on: bool) -> void:
	flag(name)
	_flags[name] = on
