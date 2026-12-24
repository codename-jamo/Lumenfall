class_name AudioView extends Node
## G.audio for the playable game: probe/web/src/audio/audio.js. The web synthesises every sound live with WebAudio;
## tools/render_audio.mjs records those same sounds from the web's own code into audio/bank/, and this plays them:
## one-shots from a pool of players (positional ones as 3D players at the sound's spot, at the web's distance gain),
## the ambience and beam beds as loops whose levels, pitch and pan follow update() frame by frame as the web's do.
## Every method keeps the web's name and arguments (the rules call G.audio.<name>(...)), its rate gate and its gain.
## Random detail (Math.random in audio.js) comes from the few recorded takes and randf(): sound only, never the sim.

const BANK := "res://audio/bank/"
## replacement sounds (committed, unlike the generated bank): same key_take.wav names, loaded over the bank's
const OVERRIDE := "res://audio/override/"
const PLAY_PHASES := ["walk", "stand", "boss", "bossIntro", "intro"]
const SPATIAL_REF := {
	relight = 9, plant = 8, snuff = 9, zap = 10, mirror = 8, bellLamp = 10, steamHiss = 12, tripZap = 10, ratchet = 10,
	springThunk = 12, decoyBurst = 14, splice = 14, lampPickup = 7, emberSpawn = 10, mend = 12, sanctuary = 14, flare = 14,
	flash = 12, bellAbility = 22, enemyDie = 9, burst = 12, crit = 9, sizzle = 8, snufferHiss = 14, slam = 14, growl = 16, gulp = 14,
	watcherCue = 10, watcherScatter = 10, watcherCommit = 10, telegraph = 14, phase = 40, wispTell = 10,
}

var G: Dictionary
var vol := 0.8
var muted := false
var music_mode := "ambient"     # main.js musicMode: the wind leans in under Ambient
var on_cue: Callable            # music.js ducking hook: (name, args)
var sfx := {}                   # key -> Array of AudioStreamWAV takes
var last := {}                  # rate gates: name -> time
var _at = null                  # inside playAt: {g, pos}
var pool: Array[AudioStreamPlayer] = []
var pool3: Array[AudioStreamPlayer3D] = []
var _pi := 0
var _pi3 := 0
var queue: Array = []           # [time, key, gain, pos]: parts scheduled a little ahead (heartbeat, the stand's machine)
var loops := {}                 # name -> {p: player, v: current linear gain, t: target, tc: time constant, pitch...}
var bus := {}                   # name -> bus index
var lamp_pan: AudioEffectPanner
var t0 := 0.0
var prev_beam := false
var gust_t := 0.0
var beat_t := 0.0
var step := 0
var hb_t := 0.0
var hb_k := -1.0
var hb_n := 0
var ember_step := 0
var amb_k := 1.0                # the Amb bus level (the surge hush)
var wind_k := 1.0               # the wind bus level (gusts)
var loaded := false
## Godot only (not in the web): footsteps and Murk voices. MURK_K lifts every creature sound over the web's level
## (playtest: you could hardly hear the Murk); STEP gives each walker its stride (m per step sound), take key,
## gain and how far it carries (spatial ref, m). Wisps float: no steps.
const MURK_K := 2.0
const MURK_KEYS := ["skitter", "growl", "enemyDie", "snufferHiss", "telegraph_", "slam", "gulp", "roar", "watcher", "murk_", "step_hound", "step_snuffer", "step_lampEater"]
const STEP := {
	player = {key = "step_player", stride = 1.65, g = 0.5, ref = 7.0},
	gloam = {key = "step_hound", stride = 1.1, g = 0.8, ref = 7.0},
	snuffer = {key = "step_snuffer", stride = 0.95, g = 0.8, ref = 6.0},
	lampEater = {key = "step_lampEater", stride = 1.9, g = 1.0, ref = 14.0},
}
## Each Murk's own voice. Every event lists the keys to try in order: the first is the creature's own recording
## (murk_<name>_<event>, audio/override/), the rest what it falls back on until that recording exists.
## loop: a seamless bed (audio/override/loop/murk_<name>.wav) heard while it is near; idle: a sound now and then
## (every s: min, max); notice: when it first comes within NOTICE_R of you; pain: when your beam first catches it.
const MURK := {
	wisp = {name = "wisp", idle = ["murk_wisp_idle", "skitter_wisp"], every = [3.0, 7.0], notice = ["murk_wisp_notice"],
		pain = ["murk_wisp_pain"], attack = ["murk_wisp_attack", "skitter_wisp"], death = ["murk_wisp_death", "enemyDie_wisp"]},
	gloam = {name = "hound", idle = ["murk_hound_idle", "growl_0"], every = [4.0, 9.0], notice = ["murk_hound_notice", "growl_0"],
		pain = ["murk_hound_pain"], attack = ["murk_hound_attack", "growl_0"], death = ["murk_hound_death", "enemyDie_other"]},
	snuffer = {name = "snuffer", idle = ["murk_snuffer_idle", "snufferHiss"], every = [6.0, 12.0], notice = ["murk_snuffer_notice", "snufferHiss"],
		pain = ["murk_snuffer_pain"], attack = ["murk_snuffer_attack", "snufferHiss"], death = ["murk_snuffer_death", "enemyDie_other"]},
	lampEater = {name = "lampEater", idle = ["murk_lampEater_idle", "growl_1"], every = [5.0, 10.0], notice = ["murk_lampEater_notice", "roar"],
		pain = ["murk_lampEater_pain"], attack = ["murk_lampEater_attack", "growl_1"], death = ["murk_lampEater_death", "enemyDie_lampEater"]},
}
const MURK_G := {idle = 0.5, notice = 0.8, pain = 0.7, loop = 0.9}
const NOTICE_R := 14.0
var murk_loops := {}            # type -> AudioStreamWAV (the creature's loop, if it has one)
var murk_slots: Array = []      # [{p: AudioStreamPlayer3D, id: walker id or "", v: level}]
var walkers := {}               # walker id -> {p: last Vector2, d: distance since its last step, v: next voice time}
var pool_steps: Array[AudioStreamPlayer3D] = []
var _ps := 0


func now() -> float:
	return Time.get_ticks_usec() / 1e6 - t0


func setup(g: Dictionary) -> void:
	G = g
	t0 = Time.get_ticks_usec() / 1e6 - 10.0
	_buses()
	var man = JSON.parse_string(FileAccess.get_file_as_string(BANK + "manifest.json")) if FileAccess.file_exists(BANK + "manifest.json") else null
	if man == null:
		push_warning("audio: no audio/bank/ (run tools/render_audio.mjs): silent")
		return
	for k in man.sfx:
		var takes: Array = []
		for v in int(man.sfx[k].takes):
			var s = load(BANK + "sfx/%s_%d.wav" % [k, v])
			if s: takes.append(s)
		if takes.size(): sfx[k] = takes
	var ov = JSON.parse_string(FileAccess.get_file_as_string(OVERRIDE + "manifest.json")) if FileAccess.file_exists(OVERRIDE + "manifest.json") else null
	if ov != null:
		for k in ov.sfx:
			var takes: Array = []
			for v in int(ov.sfx[k].takes):
				var s = load(OVERRIDE + "%s_%d.wav" % [k, v])
				if s: takes.append(s)
			if takes.size(): sfx[k] = takes
	for i in 40:
		var p := AudioStreamPlayer.new(); p.bus = "SFX"; add_child(p); pool.append(p)
	for i in 24:
		var p := AudioStreamPlayer3D.new(); p.bus = "SFX"; add_child(p); pool3.append(p)
		p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_DISABLED; p.max_distance = 0.0; p.panning_strength = 1.0
	for type in MURK:
		var lp := OVERRIDE + "loop/murk_%s.wav" % MURK[type].name
		if ResourceLoader.exists(lp):
			var w: AudioStreamWAV = load(lp)
			w.loop_mode = AudioStreamWAV.LOOP_FORWARD; w.loop_begin = 0; w.loop_end = int(round(w.get_length() * w.mix_rate))
			murk_loops[type] = w
	for i in 6:    # the nearest Murk's loops
		var p := AudioStreamPlayer3D.new(); p.bus = "SFX"; add_child(p)
		p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_DISABLED; p.max_distance = 0.0; p.panning_strength = 1.0
		murk_slots.append({p = p, id = "", v = 0.0})
	for i in 16:   # footsteps get their own players, so a crowd's steps never cut off a growl or a death
		var p := AudioStreamPlayer3D.new(); p.bus = "SFX"; add_child(p); pool_steps.append(p)
		p.attenuation_model = AudioStreamPlayer3D.ATTENUATION_DISABLED; p.max_distance = 0.0; p.panning_strength = 1.0
		p.doppler_tracking = AudioStreamPlayer3D.DOPPLER_TRACKING_DISABLED
	# the beds (audio.js _build loops); every one starts silent
	_loop("wind", "Wind"); _loop("howl", "Wind"); _loop("lamp", "Lamp"); _loop("pour", "SFX")
	_loop("choir", "SFX"); _loop("whisper", "SFX"); _loop("beam_0", "SFX"); _loop("beam_50", "SFX"); _loop("beam_100", "SFX")
	_loop("hum", "SFX"); _loop("whistle", "SFX")
	loaded = true


# Master (the web's master gain, limiter and soft clip), SFX (one-shots: their bus gains are recorded in), Amb (the
# hush), Wind (gusts) and Lamp (the nearest street lamps' pan) under it. Music builds its own (music_view.gd).
func _buses() -> void:
	var m := AudioServer.get_bus_index("Master")
	while AudioServer.get_bus_effect_count(m) > 0: AudioServer.remove_bus_effect(m, 0)
	var comp := AudioEffectCompressor.new()
	comp.threshold = -10; comp.ratio = 12; comp.attack_us = 2000; comp.release_ms = 180
	comp.gain = 4.0   # WebAudio's DynamicsCompressor adds make-up gain on its own (measured against the web: about +4 dB)
	AudioServer.add_bus_effect(m, comp)
	var lim := AudioEffectHardLimiter.new(); lim.ceiling_db = -1.0
	AudioServer.add_bus_effect(m, lim)
	AudioServer.set_bus_volume_db(m, linear_to_db(0.0001 if muted else vol))
	for n in [["SFX", "Master"], ["Amb", "Master"], ["Wind", "Amb"], ["Lamp", "Amb"]]:
		var i := AudioServer.get_bus_index(n[0])
		if i < 0:
			i = AudioServer.bus_count; AudioServer.add_bus(i); AudioServer.set_bus_name(i, n[0])
		AudioServer.set_bus_send(i, n[1]); bus[n[0]] = i
	lamp_pan = AudioEffectPanner.new()
	AudioServer.add_bus_effect(bus.Lamp, lamp_pan)


func _loop(key: String, b: String) -> void:
	# a recorded replacement (audio/override/loop/, made seamless) wins over the rendered bed
	var path := OVERRIDE + "loop/%s.wav" % key
	var s = load(path if ResourceLoader.exists(path) else BANK + "loop/%s.wav" % key)
	if not s: return
	var w: AudioStreamWAV = s
	w.loop_mode = AudioStreamWAV.LOOP_FORWARD; w.loop_begin = 0; w.loop_end = int(round(w.get_length() * w.mix_rate))
	var p := AudioStreamPlayer.new(); p.stream = w; p.bus = b; p.volume_db = -80.0; add_child(p)
	p.play(randf() * w.get_length())
	loops[key] = {p = p, v = 0.0, t = 0.0, tc = 0.1}


func setVolume(v: float) -> void:
	vol = v; AudioServer.set_bus_volume_db(0, linear_to_db(0.0001 if muted else vol))
func setMuted(m: bool) -> void:
	muted = m; setVolume(vol)
func init(..._a: Array) -> void: pass
func resume(..._a: Array) -> void: pass


# ---------------------------------------------------------------- building blocks
## true if `name` may fire now (audio.js gate)
func gate(name: String, gap: float) -> bool:
	var t := now()
	if t - float(last.get(name, -1e9)) < gap: return false
	last[name] = t
	return true


## stereo gain for a world position, as audio.js spatial (the listener is always your own lamplighter)
func spatial(x, z, ref := 6.0) -> float:
	if _at != null: return 1.0
	var P = G.get("local") if JS.truthy(G.get("local")) else G.player
	if P == null or x == null: return 1.0
	var d := maxf(0.001, Vector2(float(x) - P.x, float(z) - P.z).length())
	return 1.0 / (1.0 + pow(d / ref, 2))


## play one take of `key` now (or `delay` s ahead), at linear gain g, at world spot pos (null: centred)
func _play(key: String, g := 1.0, pos = null, delay := 0.0) -> void:
	if not loaded or not sfx.has(key) or g <= 0.0: return
	if _at != null:
		g *= _at.g
		if pos == null: pos = _at.pos
	if delay > 0.005:
		queue.append([now() + delay, key, g, pos]); return
	var takes: Array = sfx[key]
	var s: AudioStream = takes[randi() % takes.size()]
	if key == "snuff": g *= MURK_K
	else:
		for m in MURK_KEYS:
			if key.begins_with(m): g *= MURK_K; break
	if key.begins_with("step_") and pos != null:
		var q := pool_steps[_ps]; _ps = (_ps + 1) % pool_steps.size()
		q.stream = s; q.volume_db = linear_to_db(g); q.position = pos; q.pitch_scale = randf_range(0.92, 1.08); q.play()
		return
	if pos == null:
		var p := pool[_pi]; _pi = (_pi + 1) % pool.size()
		p.stream = s; p.volume_db = linear_to_db(g); p.play()
	else:
		var p := pool3[_pi3]; _pi3 = (_pi3 + 1) % pool3.size()
		p.stream = s; p.volume_db = linear_to_db(g); p.position = pos; p.play()


## Footsteps (every player and walking Murk, one sound per stride of ground covered) and the Murk's voices.
func _steps(playing: bool, hush: bool, t: float) -> void:
	if not playing:
		walkers.clear(); return
	var me = G.get("local") if JS.truthy(G.get("local")) else G.player
	var seen := {}
	var Ps: Array = G.players if G.get("players") is Array and not G.players.is_empty() else [G.player]
	for P in Ps:
		if P == null or not JS.truthy(P.get("alive")): continue
		var id := "p%s" % str(P.get("id", 0))
		seen[id] = true
		if _walk(id, Vector2(P.x, P.z), STEP.player.stride) and JS.num(P, "y") <= 0.02:
			if P == me: _play("step_player", STEP.player.g * randf_range(0.85, 1.0))
			else:
				var g := spatial(P.x, P.z, STEP.player.ref) * STEP.player.g
				if g > 0.03: _play("step_player", g, Vector3(P.x, 0.1, P.z))
	if G.get("enemies") != null:
		var voiced := false
		for e in G.enemies:
			if JS.truthy(e.get("dead")) or JS.num(e, "rise") < 1: continue
			var id := "e%d" % hash(e.get("id", e.get("seed", 0)))
			seen[id] = true
			var S = STEP.get(e.type)
			var stepped := _walk(id, Vector2(e.x, e.z), S.stride if S != null else 1e9)
			if S != null and stepped:
				var g: float = spatial(e.x, e.z, S.ref) * S.g
				if g > 0.03: _play(S.key, g, Vector3(e.x, 0.1, e.z))
			var M = MURK.get(e.type)
			if M == null: continue
			var w: Dictionary = walkers[id]
			var d := Vector2(e.x - me.x, e.z - me.z).length() if me != null else 1e9
			var here = _pos(e.x, e.z)
			# notice: the first time it comes near you
			# (not during the surge hush, nor while another notice is playing: it waits and notices you after)
			if not w.has("seen") and d < NOTICE_R and not hush and gate("murkNotice", 0.8):
				w.seen = true
				var k := _pick(M.notice)
				if k != "": _play(k, spatial(e.x, e.z, 10.0) * MURK_G.notice, here); voiced = true
			# pain: your beam catches it (again after it has been free of the beam a moment)
			var beamed := JS.truthy(e.get("beamed"))
			if beamed and not w.get("beamed", false) and t - float(w.get("painT", -9.0)) > 1.5:
				w.painT = t
				var k := _pick(M.pain)
				if k != "" and gate("murkPain", 0.25): _play(k, spatial(e.x, e.z, 10.0) * MURK_G.pain, here)
			w.beamed = beamed
			# idle: now and then while it's near
			if not hush and not voiced:
				if w.v < 0: w.v = t + randf_range(1.0, M.every[1])
				elif t >= w.v:
					w.v = t + randf_range(M.every[0], M.every[1])
					var g: float = spatial(e.x, e.z, 8.0) * MURK_G.idle
					if g > 0.05 and gate("murkVoice", 1.2): _play(_pick(M.idle), g, here); voiced = true
	for id in walkers.keys():
		if not seen.has(id): walkers.erase(id)
	_murk_beds(me, hush)


## The nearest Murk that have a loop of their own keep it playing from where they stand, louder as they close in.
func _murk_beds(me, hush: bool) -> void:
	if murk_loops.is_empty() or me == null: return
	var near: Array = []
	if G.get("enemies") != null and not hush:
		for e in G.enemies:
			if JS.truthy(e.get("dead")) or JS.num(e, "rise") < 1 or not murk_loops.has(e.type): continue
			var d := Vector2(e.x - me.x, e.z - me.z).length()
			if d < 22.0: near.append([d, "e%d" % hash(e.get("id", e.get("seed", 0))), e])
	near.sort_custom(func(a, b): return a[0] < b[0])
	near = near.slice(0, murk_slots.size())
	var want := {}
	for n in near: want[n[1]] = n
	var dt := get_process_delta_time()
	for S in murk_slots:   # keep slots on creatures still near; free the rest (they fade out)
		if S.id != "" and not want.has(S.id): S.id = ""
	for n in near:
		var S = null
		for s2 in murk_slots:
			if s2.id == n[1]: S = s2
		if S == null:
			for s2 in murk_slots:
				if s2.id == "" and s2.v < 0.002: S = s2; break
			if S == null: continue
			S.id = n[1]; S.p.stream = murk_loops[n[2].type]; S.p.play(randf() * S.p.stream.get_length())
		S.p.position = Vector3(n[2].x, 1.0, n[2].z)
		S.t = spatial(n[2].x, n[2].z, 6.0) * MURK_G.loop * MURK_K
	for S in murk_slots:
		var target: float = S.get("t", 0.0) if S.id != "" else 0.0
		S.v = _toward(S.v, target, dt, 0.3)
		S.p.volume_db = linear_to_db(maxf(1e-5, S.v))
		if S.id == "" and S.v < 0.002 and S.p.playing: S.p.stop()


## the first of these keys that has a sound ("" if none)
func _pick(keys: Array) -> String:
	for k in keys:
		if sfx.has(k): return k
	return ""


## true when walker `id` has covered another `stride` metres since its last step
func _walk(id: String, p: Vector2, stride: float) -> bool:
	var w = walkers.get(id)
	if w == null:
		walkers[id] = {p = p, d = randf() * stride, v = -1.0}; return false
	var moved: float = w.p.distance_to(p)
	w.p = p
	if moved > 3.0: return false   # a respawn or a teleport, not a step
	w.d += moved
	if w.d < stride: return false
	w.d = fmod(w.d, stride)
	return true


func _pos(x, z):
	return null if x == null else Vector3(float(x), 1.2, float(z))


func _cue(name: String, args: Array) -> void:
	if on_cue.is_valid() and not (_at != null and _at.g < 0.3): on_cue.call(name, args)


## play sound `name` as heard from (x, z): volume from the distance to your own lamplighter, far-off sounds skipped
func playAt(name: String, x, z, ...args: Array) -> void:
	if not has_method(name): return
	var P = G.get("local") if JS.truthy(G.get("local")) else G.player
	var g := 1.0
	if P != null and x != null:
		var d := maxf(0.001, Vector2(float(x) - P.x, float(z) - P.z).length())
		g = 1.0 / (1.0 + pow(d / float(SPATIAL_REF.get(name, 8)), 2))
	if g < 0.03: return
	_at = {g = g, pos = _pos(x, z)}
	callv(name, args)
	_at = null


# ---------------------------------------------------------------- per frame (audio.js update)
func _target(key: String, v: float, tc := 0.08) -> void:
	if loops.has(key): loops[key].t = v; loops[key].tc = tc


func update(dt: float) -> void:
	if not loaded: return
	var P: Dictionary = G.player
	var playing: bool = G.phase in PLAY_PHASES and not JS.truthy(G.get("paused"))
	var t := now()
	var live: bool = playing and JS.truthy(P.alive)
	var S = G.get("surge")
	var hush: bool = playing and S != null and JS.truthy(S.get("hush"))
	# v8.9.5: very low oil (k > 0.6, i.e. under 10 oil) pulls the ambience down so the heartbeat cuts through (the score
	# ducks itself on the "lowOil" cue, sent from _heartbeat)
	var duck := 1 - 0.4 * clampf((maxf(hb_k, 0) - 0.6) / 0.4, 0, 1)
	amb_k = _toward(amb_k, 0.04 if hush else duck, dt, 0.35 if hush else 0.8)
	AudioServer.set_bus_volume_db(bus.Amb, linear_to_db(amb_k))
	var am_m := 1.0 if music_mode == "ambient" else 0.0
	var wk := (1.0 if playing else 0.45) * (1 + 0.45 * am_m)
	var surge_k: float = float(JS.or_(S.get("intensity"), 0.0)) if playing and S != null else 0.0   # G.surge is a Surges object
	var murk_k := 1.0 if playing and JS.truthy(P.get("inMurk")) else 0.0
	_target("wind", wk, 0.6)
	_target("howl", (0.012 + 0.02 * am_m + 0.012 * murk_k + 0.03 * surge_k) * (1.0 if playing else 0.6), 1.2)
	if t >= gust_t:   # gusts: the whole wind swells and falls on its own slow clock
		var big := randf() < 0.3
		loops["_gust"] = {t = (1.5 + randf() * 0.5) if big else (0.6 + randf() * 0.6), tc = 1.4 if big else 2.5}
		gust_t = t + (2.5 if big else 4.0) + randf() * 6
	if loops.has("_gust"): wind_k = _toward(wind_k, loops._gust.t, dt, loops._gust.tc)
	AudioServer.set_bus_volume_db(bus.Wind, linear_to_db(maxf(0.0001, wind_k)))
	# the web's lantern gas hiss (audio.js this.hiss) is left out of the PTR: playtest, it drowned the street and
	# only echoed the oil gauge

	# nearest lit lamps: gas hiss + flame, panned toward them
	var lamp_l := 0.0
	var lx := 0.0
	var lz := 0.0
	if live and G.get("lamps") != null:
		for l in G.lamps:
			if not JS.truthy(l.get("lit")): continue
			var k := pow(clampf(1 - Vector2(l.x - P.x, l.z - P.z).length() / 9.0, 0, 1), 2)
			if k > 0: lamp_l += k; lx += (l.x - P.x) * k; lz += (l.z - P.z) * k
	lamp_l = minf(1.3, lamp_l)
	_target("lamp", lamp_l, 0.25)
	if lamp_l > 0:
		var d := maxf(1e-3, Vector2(lx, lz).length())
		var yaw := JS.num(P, "yaw")
		lamp_pan.pan = lerpf(lamp_pan.pan, ((lx * cos(yaw) - lz * sin(yaw)) / d) * 0.6, minf(1, dt / 0.2))

	# beam
	var on: bool = live and JS.truthy(P.get("beamOn"))
	var h := clampf(JS.num(P, "heat"), 0, 1)
	if on and not prev_beam and gate("beamOn", 0.15): _play("beamOn")
	if not on and prev_beam and live and JS.num(P, "lock") <= 0 and gate("beamOff", 0.15): _play("beamOff")
	prev_beam = on
	_target("beam_0", (1 - h * 2) if on and h < 0.5 else 0.0, 0.035)
	_target("beam_50", (1 - absf(h - 0.5) * 2) if on else 0.0, 0.035)
	_target("beam_100", (h * 2 - 1) if on and h > 0.5 else 0.0, 0.035)
	_target("hum", (1 + h) if on else 0.0, 0.05)
	if loops.has("hum"): loops.hum.pitch = (68 + h * 62) / 68.0
	var warn := clampf((h - 0.72) / 0.28, 0, 1) if on else 0.0
	_target("whistle", warn * warn * 0.045, 0.06)
	if loops.has("whistle"): loops.whistle.pitch = (1700 + warn * 900) / 1700.0

	_heartbeat(t)
	_steps(playing, hush, t)

	# the Murk choir: a low murmur on the Murk's ground, swelling as a surge closes in
	var tide := 0.0
	if playing: tide = maxf(0.22 if JS.truthy(P.get("inMurk")) else 0.0, surge_k)
	if G.phase == "boss": tide = maxf(tide, 0.55)
	_target("choir", 0.0 if hush else pow(tide, 1.5) * 0.45, 0.3 if hush else 0.5)
	_target("whisper", 0.0 if hush else pow(clampf((tide - 0.35) / 0.65, 0, 1), 2) * 0.5, 0.6)

	# a station refilling you: a soft pouring hiss
	_target("pour", 0.045 if live and JS.num(P, "oilRate") > 3 and JS.truthy(P.get("station")) else 0.0, 0.15)

	# unseen Murk: skitters and breathing in the dark near you, rate-limited
	if live and not hush and G.get("enemies") != null and gate("ambCheck", 0.5):
		var A: Dictionary = GameData.DATA.get("ambience", {range = 15, every = 2.6})
		if t - float(last.get("skitter", -1e9)) > float(A.every) * randf_range(0.8, 1.6):
			var best = null
			var bd: float = A.range
			for e in G.enemies:
				if JS.truthy(e.get("dead")) or JS.num(e, "rise") < 1 or JS.num(e, "lvl") > 0: continue
				var d := Vector2(e.x - P.x, e.z - P.z).length()
				if d < bd and d > JS.num(P, "glowR") + 0.5: bd = d; best = e
			if best != null: last.skitter = t; skitter(best.type, best.x, best.z)

	# beacon stand: pistons and hammers; more lost households = faster, heavier, more parts
	if G.phase == "stand" and not JS.truthy(G.get("paused")):
		var lost := minf(4, JS.num(G.get("nightStats", {}), "lost"))
		var prog: float = JS.num(G.world.beacon, "progress") if G.get("world") != null and G.world.get("beacon") != null else 0.0
		var step_dur := 60.0 / (84 + lost * 9 + prog * 14) / 2
		if beat_t < t: beat_t = t + 0.05; step = 0
		while beat_t < t + 0.12:
			_stand_step(beat_t - t, step, lost, prog); step += 1; beat_t += step_dur

	# the loops follow their targets (setTargetAtTime) and the queued parts start on time
	for k in loops:
		if k.begins_with("_"): continue
		var L: Dictionary = loops[k]
		L.v = _toward(L.v, L.t, dt, L.tc)
		L.p.volume_db = linear_to_db(maxf(1e-5, L.v))
		if L.has("pitch"): L.p.pitch_scale = maxf(0.05, L.pitch)
	if queue.size():
		var keep: Array = []
		for q in queue:
			if q[0] <= t:
				var a = _at; _at = null; _play(q[1], q[2], q[3]); _at = a
			else: keep.append(q)
		queue = keep


func _toward(v: float, target: float, dt: float, tc: float) -> float:
	return target + (v - target) * exp(-dt / maxf(1e-3, tc))


func _stand_step(d: float, s: int, lost: float, prog: float) -> void:
	var k := 0.7 * (0.75 + 0.25 * prog + 0.1 * lost)
	if s % 4 == 0: _play("stand_piston", k, null, d)
	if s % 4 == 2: _play("stand_steam", k, null, d)
	if s % 8 == 4 or (lost >= 1 and s % 8 == 7): _play("stand_metal", k, null, d)
	if lost >= 2 and s % 2 == 1: _play("stand_tick", 1.0, null, d)
	if lost >= 3 and s % 16 == 0: _play("stand_bell", (0.05 + 0.01 * lost) / 0.1, null, d)


## the low-oil heartbeat: a soft lub-dub from below DATA.player.lowOil, quickening as oil runs out (your own lantern)
func _heartbeat(t: float) -> void:
	var P = G.get("local") if JS.truthy(G.get("local")) else G.player
	var low: float = JS.or_(GameData.DATA.player.get("lowOil"), 25.0)
	var live: bool = G.phase in PLAY_PHASES and not JS.truthy(G.get("paused")) and P != null and JS.truthy(P.alive)
	var k := clampf((low - JS.num(P, "oil")) / low, 0, 1) if live and JS.num(P, "oil") < low else -1.0
	hb_k = k
	if k < 0: hb_t = 0.0; return
	if hb_t < t: hb_t = t + 0.05
	while hb_t < t + 0.15:
		var d := hb_t - t
		var p := (0.075 + 0.055 * k) * 2.0   # recorded at half level
		_play("heart_lub", p, null, d)
		_play("heart_dub", p, null, d + minf(0.3, 0.2 + 0.08 * (1 - k)))
		# v8.9.5 under 10 oil: the score ducks once a beat, and the lantern gutters (a few dry crackles between beats)
		if k > 0.6:
			_cue("lowOil", [k])
			var gap := 1.25 - 0.68 * k
			for i in 2 + randi() % 3: _play("gutter", 0.06 + 0.1 * (k - 0.6), null, d + 0.35 + randf() * gap * 0.5)
		hb_n += 1
		hb_t += 1.25 - 0.68 * k


# ---------------------------------------------------------------- one-shots (audio.js names, gates and gains)
func relight(..._a: Array) -> void: _play("relight")
func relinkChime(hop = 0, ..._a: Array) -> void:
	if not gate("relinkChime", 0.035): return
	_play("relinkChime_%d" % clampi(int(JS.nn(hop, 0)), 0, 14))
func cutTone(n = 1, ..._a: Array) -> void:
	if not gate("cutTone", 0.4): return
	_play("cutTone", minf(1, 0.5 + float(JS.nn(n, 1)) * 0.08))
func plant(..._a: Array) -> void: _play("plant")
func snuff(..._a: Array) -> void: if gate("snuff", 0.1): _play("snuff")
func houseSaved(..._a: Array) -> void: if gate("houseSaved", 0.4): _play("houseSaved")
func houseLost(..._a: Array) -> void: if gate("houseLost", 0.5): _play("houseLost")
func burst(..._a: Array) -> void: if gate("burst", 0.05): _play("burst")
func crit(..._a: Array) -> void: if gate("crit", 0.04): _play("crit")
func sizzle(hot = false, ..._a: Array) -> void:
	if gate("sizzle", 0.06 if JS.truthy(hot) else 0.09): _play("sizzle_1" if JS.truthy(hot) else "sizzle_0")
func hurt(..._a: Array) -> void:
	_cue("hurt", []); if gate("hurt", 0.12): _play("hurt")
func overheat(..._a: Array) -> void:
	_cue("overheat", []); if gate("overheat", 0.5): _play("overheat")
func zap(..._a: Array) -> void: if gate("zap", 0.08): _play("zap")
func bellLamp(x = null, z = null, ..._a: Array) -> void:
	var g := spatial(x, z, 7)
	if g >= 0.03: _play("bellLamp", g, _pos(x, z))
func enemyDie(type = "", ..._a: Array) -> void:
	if not gate("die_" + str(type), 0.05): return
	var M = MURK.get(str(type))
	var k := _pick(M.death) if M != null else ""
	_play(k if k != "" else "enemyDie_" + ("wisp" if type == "wisp" else "lampEater" if type == "lampEater" else "other"))
func growl(big = false, ..._a: Array) -> void:
	_cue("growl", [big])
	if gate("growlB" if JS.truthy(big) else "growl", 0.4 if JS.truthy(big) else 0.18): _play(_pick(MURK.lampEater.attack if JS.truthy(big) else MURK.gloam.attack))
func telegraph(kind = "gloam", dur = null, ..._a: Array) -> void:
	_cue("telegraph", [kind])
	if not gate("tele_" + str(kind), 0.25): return
	var big: bool = kind == "lampEater"
	var D: float = float(dur) if dur != null and float(dur) > 0 else (1.0 if big else 0.6)
	var kk: String = kind if kind in ["lampEater", "snuffer"] else "gloam"
	_play("telegraph_%s_%d" % [kk, clampi(int(round(D / 0.25)), 1, 20)])
func mirror(..._a: Array) -> void: if gate("mirror", 0.15): _play("mirror")
func phase(..._a: Array) -> void:
	if not gate("phase", 1): return
	_play("roar")                     # the Lamp-Eater's own roar over the phase storm
	_play("phase", 0.6)
	if loops.has("choir"): loops.choir.t = 0.5; loops.choir.tc = 0.3
func ledger(..._a: Array) -> void: if gate("ledger", 0.3): _play("ledger")
func slam(a = 1.0, ..._a: Array) -> void:
	if not gate("slam", 0.1): return
	var k := float(JS.nn(a, 1.0))
	if k > 0.7: _play("slam_hi", k)
	else: _play("slam_lo", k / 0.5)
func gulp(..._a: Array) -> void: _play("gulp")
func wispTell(..._a: Array) -> void: if gate("wispTell", 0.2): _play(_pick(MURK.wisp.attack), 1.5)
func snufferHiss(..._a: Array) -> void:
	_cue("snufferHiss", []); if gate("snufferHiss", 1.0): _play("snufferHiss")
func denied(..._a: Array) -> void: if gate("denied", 0.2): _play("denied")
func click(..._a: Array) -> void: if gate("click", 0.03): _play("click")
func beaconStart(..._a: Array) -> void: _play("beaconStart")
func beaconBell(i = 0, ..._a: Array) -> void: _play("beaconBell_%d" % (int(JS.nn(i, 0)) % 7))
func dawn(..._a: Array) -> void: _play("dawn")
func snuffedOut(..._a: Array) -> void: _play("snuffedOut")
func surgeWarn(..._a: Array) -> void:
	_cue("surgeWarn", []); if gate("surgeWarn", 2): _play("surgeWarn")
func skitter(type = "", x = null, z = null, ..._a: Array) -> void:
	var g := spatial(x, z, 5)
	if g < 0.04: return
	_play("skitter_gloam" if type == "gloam" or type == "lampEater" else "skitter_wisp", g, _pos(x, z))
func watcherCue(x = null, z = null, ..._a: Array) -> void:
	_cue("watcherCue", [])
	if not gate("watcherCue", float(JS.or_(GameData.DATA.get("watchers", {}).get("cueEvery"), 9.0))): return
	_play("watcherCue", spatial(x, z, 7), _pos(x, z))
func watcherScatter(x = null, z = null, ..._a: Array) -> void:
	if gate("watcherScatter", 0.6): _play("watcherScatter", spatial(x, z, 6), _pos(x, z))
func watcherCommit(x = null, z = null, ..._a: Array) -> void:
	_cue("watcherCommit", [])
	if gate("watcherCommit", 1.5): _play("watcherCommit", spatial(x, z, 6), _pos(x, z))
func surgeSpent(..._a: Array) -> void: if gate("surgeSpent", 5): _play("surgeSpent")
func partnerDown(..._a: Array) -> void:
	_cue("partnerDown", []); if gate("partnerDown", 2): _play("partnerDown")
func jump(..._a: Array) -> void: if gate("jump", 0.2): _play("jump")
func land(..._a: Array) -> void: if gate("land", 0.2): _play("land")
func emberGrab(..._a: Array) -> void:
	if not gate("emberGrab", 0.05): return
	ember_step = (ember_step + 1) % 5
	_play("emberGrab_%d" % ember_step)
func emberSpawn(x = null, z = null, ..._a: Array) -> void:
	if gate("emberSpawn", 0.25): _play("emberSpawn", spatial(x, z, 10), _pos(x, z))
func barFull(..._a: Array) -> void: if gate("barFull", 1): _play("barFull")
func cardTaken(..._a: Array) -> void: if gate("cardTaken", 0.2): _play("cardTaken")
func abilityReady(..._a: Array) -> void: if gate("abilityReady", 0.3): _play("abilityReady")
func abilityDenied(..._a: Array) -> void: if gate("abilityDenied", 0.25): _play("abilityDenied")
func oilFlask(..._a: Array) -> void: if gate("oilFlask", 0.3): _play("oilFlask")
func mend(x = null, z = null, ..._a: Array) -> void:
	if gate("mend", 0.3): _play("mend", spatial(x, z, 12), _pos(x, z))
func sanctuary(x = null, z = null, ..._a: Array) -> void:
	if gate("sanctuary", 0.5): _play("sanctuary", spatial(x, z, 12), _pos(x, z))
func flare(x = null, z = null, ..._a: Array) -> void:
	if gate("flare", 0.3): _play("flare", spatial(x, z, 14), _pos(x, z))
func throwWhoosh(..._a: Array) -> void: if gate("throw", 0.15): _play("throwWhoosh")
func bellAbility(x = null, z = null, ..._a: Array) -> void:
	if gate("bellAbility", 0.5): _play("bellAbility", spatial(x, z, 20))
func flash(x = null, z = null, ..._a: Array) -> void:
	if gate("flash", 0.2): _play("flash", spatial(x, z, 10), _pos(x, z))
func overcharge(..._a: Array) -> void: if gate("overcharge", 0.4): _play("overcharge")
func shutter(..._a: Array) -> void: if gate("shutter", 0.4): _play("shutter")
func unshutter(..._a: Array) -> void: if gate("unshutter", 0.4): _play("unshutter")
func lampPickup(..._a: Array) -> void: if gate("lampPickup", 0.3): _play("lampPickup")
func ratchet(x = null, z = null, n = 3, ..._a: Array) -> void:
	if gate("ratchet", 0.2): _play("ratchet_%d" % clampi(int(JS.nn(n, 3)), 2, 4), spatial(x, z, 10), _pos(x, z))
func springThunk(x = null, z = null, ..._a: Array) -> void:
	if gate("springThunk", 0.12): _play("springThunk", spatial(x, z, 12), _pos(x, z))
func steamHiss(x = null, z = null, ..._a: Array) -> void:
	if gate("steamHiss", 0.25): _play("steamHiss", spatial(x, z, 12), _pos(x, z))
func splice(x = null, z = null, ..._a: Array) -> void:
	if gate("splice", 0.3): _play("splice", spatial(x, z, 16), _pos(x, z))
func decoyBurst(x = null, z = null, ..._a: Array) -> void:
	if gate("decoyBurst", 0.3): _play("decoyBurst", spatial(x, z, 14), _pos(x, z))
func tripZap(x = null, z = null, ..._a: Array) -> void:
	if gate("tripZap", 0.12): _play("tripZap", spatial(x, z, 10), _pos(x, z))
func nightStart(..._a: Array) -> void: _play("nightStart")
func win(..._a: Array) -> void: _play("win")
