class_name Settings
## The settings main.js remembers between visits (localStorage): Volume, Music and Music style. Kept in
## user://settings.cfg. Like the web's #test runs, shot runs (G.testMode) neither read nor write them.

const PATH := "user://settings.cfg"
const DEFAULTS := {vol = 0.8, music = 0.6, musicMode = "ambient"}   # index.html's slider values, MUSIC_MODE_DEFAULT


static func load_all() -> Dictionary:
	var out := DEFAULTS.duplicate()
	var c := ConfigFile.new()
	if c.load(PATH) == OK:
		for k in DEFAULTS: out[k] = c.get_value("audio", k, DEFAULTS[k])
	out.vol = clampf(float(out.vol), 0, 1)
	out.music = clampf(float(out.music), 0, 1)
	if not out.musicMode in ["full", "ambient", "off"]: out.musicMode = DEFAULTS.musicMode
	return out


static func save(key: String, value) -> void:
	var c := ConfigFile.new()
	c.load(PATH)
	c.set_value("audio", key, value)
	c.save(PATH)
