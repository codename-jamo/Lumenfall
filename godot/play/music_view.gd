class_name MusicView extends Node
## The adaptive score: probe/web/src/audio/music.js. The conductor (moods, chords, phrases, grids, stingers, the
## Ambient bed) is the web's, line for line, with its seeded mulberry32 so a seed plays its own score. The voices are
## the web's too, recorded by tools/render_audio.mjs: struck notes (music box, bells, thumps, plucks, creaks, breath)
## play as recorded notes pitched from the nearest recording; held notes (the harmonium pad, the bowed glass) and the
## drone and dread cluster are band-limited oscillator loops shaped here frame by frame (env / setTargetAtTime).
## Graph (web): layers -> mix -> highpass -> gate -> duck -> vol -> bus (+ room); keys, glass, bells and the Ambient
## layer through a dark street echo. Here each layer is a bus (its echo a delay on that bus) into MusGate.

const BANK := "res://audio/bank/mus/"
const AMB := {warmUp = 20.0, warmDown = 28.0, dread = 9.0}
const LOOK := 0.25
const MAX_VOICES := 44
const CHORDS := {
	Am7 = {r = 0, iv = [0, 3, 7, 10], dark = 3.0, warm = 2.0},
	Amb9 = {r = 0, iv = [0, 1, 7, 15], dark = 1.6, warm = 0.0},
	Bbmaj = {r = 1, iv = [0, 4, 7, 18], dark = 2.4, warm = 0.0},
	C = {r = 3, iv = [0, 4, 7, 14], dark = 0.2, warm = 3.0},
	Dm9 = {r = 5, iv = [0, 3, 7, 14], dark = 1.4, warm = 1.6},
	Em = {r = 7, iv = [0, 3, 7, 10], dark = 1.0, warm = 0.8},
	Fmaj7 = {r = 8, iv = [0, 4, 7, 11], dark = 1.2, warm = 2.6},
	G6 = {r = 10, iv = [0, 4, 7, 9], dark = 0.2, warm = 2.0},
	Gsus = {r = 10, iv = [0, 5, 7, 14], dark = 0.0, warm = 0.0},
	Cmaj9 = {r = 3, iv = [0, 4, 7, 11, 14], dark = 0.0, warm = 0.0},
}
const SCALES := {phrygian = [0, 1, 3, 5, 7, 8, 10], aeolian = [0, 2, 3, 5, 7, 8, 10], dorian = [0, 2, 3, 5, 7, 9, 10]}
const THEME := [[69, 1], [72, 1], [76, 1], [74, 1], [72, 1], [71, 1], [69, 2], [65, 1], [69, 1], [72, 1], [71, 1], [67, 1], [69, 1], [64, 2]]
const THEME_MAJ := [[72, 1], [76, 1], [79, 1], [77, 1], [76, 1], [74, 1], [72, 2], [69, 1], [72, 1], [76, 1], [74, 1], [71, 1], [72, 1], [67, 2]]
const TITLE_PROG := ["Am7", "Fmaj7", "C", "G6"]
const DAWN_PROG := ["Cmaj9", "Fmaj7", "Am7", "Gsus", "C"]
const STAND_PROG := ["Am7", "Fmaj7", "G6", "Am7", "Dm9", "G6"]
const OST := [45, 45, 46, 45, 45, 52, 46, 45, 45, 45, 46, 48, 45, 52, 51, 46]
const BOSS_RIFF := [33, 33, 34, 33, 31, 33, 29, 28]
const PHASE_MODE := {title = "title", walk = "walk", intro = "walk", stand = "stand", bossIntro = "boss", boss = "boss", dawnT = "dawn", dawn = "dawn", win = "dawn", snuffed = "lose", lose = "lose"}
const DUCK := {lowOil = [0.6, 1.4],   # v8.9.5: sent once a beat by the low-oil heartbeat under 10 oil
	telegraph = [0.35, 0.9], surgeWarn = [0.3, 3.2], snufferHiss = [0.45, 1.0], watcherCue = [0.5, 1.6],
	growl = [0.6, 0.8], hurt = [0.6, 0.35], overheat = [0.6, 0.9], partnerDown = [0.45, 1.0], watcherCommit = [0.55, 0.6]}
# recorded levels (tools/render_audio.mjs): keys and thumps and plucks at 0.5, bells at 0.35, creaks and breaths at 0.5
const REC := {key = 0.5, bell = 0.35, thump = 0.5, pluck = 0.5, creak = 0.5, breath = 0.5}

var audio: AudioView
var G: Dictionary
var mode_wanted := "ambient"     # music.js MUSIC_MODE_DEFAULT: testers asked for ambience over melody
var vol_wanted := 0.6
var streams := {}               # key -> AudioStream
var key_grid := {}              # dur code -> sorted recorded mids
var bus := {}
var layer_v := {}               # layer -> current gain (smoothed)
var layer_t := {}               # layer -> target
var lp_pad: AudioEffectLowPassFilter
var lp_drone: AudioEffectLowPassFilter
var bp_dread: AudioEffectBandPassFilter
var pool: Array[AudioStreamPlayer] = []
var _pi := 0
var notes: Array = []           # [time, key, gain, pitch, bus] waiting to start
var held: Array = []            # sustained voices: {ps, t, a, peak, hold, rel, end, f0, f1, g0, g1, base}
var ends: Array = []            # voice end times (MAX_VOICES)
var queue: Array = []           # phrase notes [time, Callable]
var drone: Array = []           # 4 loops {p, f, amp, base}
var dread_o: Array = []
var gate_v := 0.0
var duck_v := 1.0
var duck_depth := 1.0
var duck_until := 0.0
var loaded := false
# conductor state (music.js M)
var rng_a := 1
var seed_ := -1.0
var night_ := -1.0
var mode := ""
var prev_phase := ""
var mode_t := 0.0
var last_t := 0.0
var w := 0.5
var dread := 0.5
var bright := 0.3
var chord := "Am7"
var chord_end := 0.0
var chord_step := 0
var motif_t := 0.0
var phrase := 0
var mel := 69
var bell_t := 0.0
var pulse_t := 0.0
var grid_t := 0.0
var grid_step := 0
var theme_t := 0.0
var theme_n := 0
var tension := 0.0
var surge_was = null
var stand_stage := -1
var creak_t := 0.0
var knock_t := 0.0
var breath_t := 0.0
var amb_bell_t := 0.0
var victory := false
var drone_sunk := false
var spread := 3.0
var dread_trem := 0.0
var levels := {}
var drone_cut_v := 320.0
var dread_cut_v := 420.0


static func mtof(m: float) -> float:
	return 440.0 * pow(2.0, (m - 69.0) / 12.0)


func setup(g: Dictionary, a: AudioView) -> void:
	G = g; audio = a
	if not audio.loaded: return
	for k in ["drone", "pad", "keys", "glass", "bell", "perc", "pluck", "amb", "dread"]: layer_v[k] = 0.0; layer_t[k] = 0.0
	_buses()
	var dir := DirAccess.open(BANK)
	if dir == null: return
	for f in dir.get_files():
		var n := f.trim_suffix(".import").trim_suffix(".remap")
		if not n.ends_with(".wav") or streams.has(n.get_basename()): continue
		var s = load(BANK + n)
		if s == null: continue
		streams[n.get_basename()] = s
		var parts := n.get_basename().split("_")
		if parts[0] == "key":
			var dc := parts[2]
			if not key_grid.has(dc): key_grid[dc] = []
			key_grid[dc].append(int(parts[1]))
	for dc in key_grid: key_grid[dc].sort()
	for i in 48:
		var p := AudioStreamPlayer.new(); p.bus = "MusKeys"; add_child(p); pool.append(p)
	# drone: A1 pair (detune spreads in the dark) + a fifth, through a slow lowpass; the dread cluster through a drifting band
	for d in [["saw_55", 55.0, 0.09], ["saw_55", 55.0, 0.09], ["tri_110", 110.0, 0.13], ["sine_220", 82.41, 0.0]]:
		drone.append(_osc_loop(d[0], d[1], d[2], "MusDrone"))
	for d in [["saw_110", 110.0, 0.07], ["saw_110", 116.54, 0.055], ["tri_110", 155.56, 0.05], ["sine_220", 220.6, 0.03]]:
		dread_o.append(_osc_loop(d[0], d[1], d[2], "MusDread"))
	last_t = audio.now()
	loaded = true
	if audio.on_cue.is_valid():
		var prev := audio.on_cue
		audio.on_cue = func(n, ar): prev.call(n, ar); _on_cue(n, ar)
	else: audio.on_cue = _on_cue


func _bus(name: String, to: String, vol := 1.0) -> int:
	var i := AudioServer.get_bus_index(name)
	if i < 0: i = AudioServer.bus_count; AudioServer.add_bus(i); AudioServer.set_bus_name(i, name)
	AudioServer.set_bus_send(i, to); AudioServer.set_bus_volume_db(i, linear_to_db(maxf(vol, 1e-5)))
	bus[name] = i
	return i


## a dark street echo on a bus: the web's 0.43 s feedback delay (x0.32, lowpassed at 1900 Hz) heard at `level`
func _echo(b: int, level: float) -> void:
	var e := AudioEffectDelay.new()
	e.dry = 1.0
	e.tap1_active = true; e.tap1_delay_ms = 430; e.tap1_level_db = linear_to_db(level); e.tap1_pan = 0.0
	e.tap2_active = true; e.tap2_delay_ms = 860; e.tap2_level_db = linear_to_db(level * 0.32); e.tap2_pan = 0.0
	e.feedback_active = false
	AudioServer.add_bus_effect(b, e)


func _buses() -> void:
	var v := _bus("Music", "Master", 0.0001 if mode_wanted == "off" else vol_wanted)
	var rv := AudioEffectReverb.new()   # the shared smog room (the web sends the score into audio.js's convolver at 0.35)
	rv.room_size = 0.55; rv.damping = 0.85; rv.spread = 1.0; rv.dry = 1.0; rv.wet = 0.18; rv.predelay_msec = 12
	AudioServer.add_bus_effect(v, rv)
	_bus("MusDuck", "Music")
	var gt := _bus("MusGate", "MusDuck", 0.0001)
	var hp := AudioEffectHighPassFilter.new(); hp.cutoff_hz = 42; hp.resonance = 0.6
	AudioServer.add_bus_effect(gt, hp)
	_bus("MusSting", "MusDuck", 0.9)
	var d := _bus("MusDrone", "MusGate", 0.0001)
	lp_drone = AudioEffectLowPassFilter.new(); lp_drone.cutoff_hz = 320; lp_drone.resonance = 0.7
	AudioServer.add_bus_effect(d, lp_drone)
	var p := _bus("MusPad", "MusGate", 0.0001)
	lp_pad = AudioEffectLowPassFilter.new(); lp_pad.cutoff_hz = 900; lp_pad.resonance = 0.5
	AudioServer.add_bus_effect(p, lp_pad)
	_echo(_bus("MusKeys", "MusGate", 0.0001), 0.5)
	_echo(_bus("MusGlass", "MusGate", 0.0001), 0.25)
	var bl := _bus("MusBell", "MusGate", 0.0001)
	var blp := AudioEffectLowPassFilter.new(); blp.cutoff_hz = 1700; blp.resonance = 0.7
	AudioServer.add_bus_effect(bl, blp)
	_echo(bl, 0.3)
	_bus("MusPerc", "MusGate", 0.0001)
	_bus("MusPluck", "MusGate", 0.0001)
	_echo(_bus("MusAmb", "MusGate", 0.0001), 0.5)
	var dr := _bus("MusDread", "MusGate", 0.0001)
	bp_dread = AudioEffectBandPassFilter.new(); bp_dread.cutoff_hz = 420; bp_dread.resonance = 1.1
	AudioServer.add_bus_effect(dr, bp_dread)


func _osc_loop(key: String, f: float, amp: float, b: String) -> Dictionary:
	var s: AudioStreamWAV = load(BANK + key + ".wav")
	s.loop_mode = AudioStreamWAV.LOOP_FORWARD; s.loop_begin = 0; s.loop_end = int(round(s.get_length() * s.mix_rate))
	var p := AudioStreamPlayer.new(); p.stream = s; p.bus = b; add_child(p)
	var base := float(key.split("_")[1])
	p.pitch_scale = f / base; p.volume_db = linear_to_db(maxf(amp * 2.0, 1e-5)); p.play(randf())
	return {p = p, f = f, amp = amp, base = base, cents = 0.0, fk = 1.0}


func setMusicVolume(v: float) -> void:
	vol_wanted = clampf(v, 0, 1)
	if bus.has("Music"): AudioServer.set_bus_volume_db(bus.Music, linear_to_db(0.0001 if mode_wanted == "off" else maxf(vol_wanted, 1e-4)))
func setMusicMode(m: String) -> void:
	if not m in ["full", "ambient", "off"]: return
	mode_wanted = m; audio.music_mode = m; setMusicVolume(vol_wanted); mode = ""


# ---------------------------------------------------------------- ducking under gameplay cues
func _on_cue(name: String, args: Array) -> void:
	if not DUCK.has(name): return
	var depth: float = DUCK[name][0]
	var hold: float = DUCK[name][1]
	if name == "telegraph" and args.size() and args[0] == "lampEater": depth = 0.3; hold = 1.3
	if name == "growl" and not (args.size() and JS.truthy(args[0])): return
	duck(depth, hold)


func duck(depth := 0.5, hold := 0.8) -> void:
	var t := audio.now()
	duck_depth = minf(duck_depth, depth) if t < duck_until else depth
	duck_until = maxf(duck_until, t + hold)


# ---------------------------------------------------------------- voices
func _voice(end: float, prio := 0) -> bool:
	var t := audio.now()
	if ends.size() >= MAX_VOICES: ends = ends.filter(func(e): return e > t)
	if ends.size() >= MAX_VOICES + (8 if prio else 0): return false
	ends.append(end)
	return true


## a recorded note at time t: gain is the web's amp over the recorded level
func _note(key: String, t: float, gain: float, b: String, pitch := 1.0) -> void:
	if not streams.has(key) or gain <= 0: return
	notes.append([t, key, gain, pitch, b])


func _lay(dest) -> String:
	return "MusSting" if dest == "sting" else "Mus" + String(dest).capitalize()


func pad_note(mid: float, t: float, dur: float, amp: float, dest = "pad", det := 0.0) -> void:
	var a := 1.6
	var rel := 2.6
	var end := t + dur + rel + 0.2
	if not _voice(end, 1): return
	var f := mtof(mid)
	var key := "saw_55"
	for b in [880, 440, 220, 110, 55]:
		if f >= b * 0.999: key = "saw_%d" % b; break
	var base := float(key.split("_")[1])
	var ps: Array = []
	for c in [-5.0 + det, 5.0 + det]: ps.append([key, f / base * pow(2.0, c / 1200.0)])
	held.append({ps = ps, b = _lay(dest), t = t, a = a, peak = amp * 2.0, hold = maxf(0, dur - a), rel = rel, end = end})


func key_note(mid: float, t: float, amp: float, dest = "keys", det := 0.0, dur := 1.8) -> void:
	var end := t + dur + 0.1
	if not _voice(end): return
	var dc := str(int(round(dur * 100)))
	if not key_grid.has(dc): dc = "180"
	var best: int = key_grid[dc][0]
	for m in key_grid[dc]:
		if absf(m - mid) < absf(best - mid): best = m
	_note("key_%d_%s" % [best, dc], t, amp / REC.key, _lay(dest), pow(2.0, (mid - best) / 12.0 + det / 1200.0))


func glass_note(mid: float, t: float, dur: float, amp: float, dest = "glass", glide_to := 0.0) -> void:
	var a := minf(1.0, dur * 0.4)
	var rel := 1.4
	var end := t + dur + rel + 0.1
	if not _voice(end): return
	var f0 := mtof(mid) / 440.0
	held.append({ps = [["glass", f0]], b = _lay(dest), t = t, a = a, peak = amp * 2.0, hold = maxf(0, dur - a), rel = rel, end = end,
		g0 = t + a, g1 = t + dur, f1 = (mtof(glide_to) / 440.0) if glide_to > 0 else f0})


func bell_note(mid: int, t: float, amp: float, dest = "bell", dur := 6.0) -> void:
	var end := t + dur + 0.1
	if not _voice(end): return
	var key := "bell_%d_%d" % [mid, int(dur)]
	if not streams.has(key): key = "bell_%d_6" % mid
	if not streams.has(key): return
	_note(key, t, amp / REC.bell, _lay(dest))


func thump(t: float, amp: float, f0 := 68.0, f1 := 44.0, dur := 0.7, dest = "perc", _noise := 0.25) -> void:
	var end := t + dur + 0.1
	if not _voice(end): return
	_note("thump_%d_%d_%d" % [int(f0), int(f1), int(round(dur * 100))], t, amp / REC.thump, _lay(dest))


func pluck(mid: int, t: float, amp: float, dur := 0.32, dest = "pluck", br := 1.0) -> void:
	var end := t + dur + 0.15
	if not _voice(end): return
	var bq := br
	if absf(dur - 0.5) < 0.01:   # the stand's brightness follows the beacon: the nearest recorded step
		var best := 0.3
		for s in [0.3, 0.53, 0.77, 1.0]:
			if absf(s - br) < absf(best - br): best = s
		bq = best
	_note("pluck_%d_%d_%d" % [mid, int(round(dur * 100)), int(round(bq * 100))], t, amp / REC.pluck, _lay(dest))


## the web's creak and breath draw their shape from the score's rng (pan first, as the caller passes it): the same
## number of draws here keeps the seed's sequence; the shape itself is one of the recorded takes
func creak(t: float, amp: float) -> void:
	rnd()   # pan
	var dur := 0.7 + rnd() * 1.1
	rnd(); rnd(); rnd(); rnd()   # f0, its rise, the band, its drift
	if not _voice(t + dur + 0.3): return
	_note("creak_%d" % (randi() % 6), t, amp / REC.creak, "MusAmb")


func breath(t: float, amp: float) -> void:
	var dur := 3 + rnd() * 3
	rnd(); rnd()   # the band, the pan
	if not _voice(t + dur + 1.2): return
	_note("breath_%d" % (randi() % 6), t, amp / REC.breath, "MusAmb")


func q(t: float, fn: Callable) -> void:
	queue.append([t, fn])


func flush(horizon: float) -> void:
	if queue.is_empty(): return
	var keep: Array = []
	for e in queue:
		if e[0] < horizon: e[1].call()
		else: keep.append(e)
	queue = keep


# ---------------------------------------------------------------- the seeded PRNG (mulberry32, as music.js)
static func _imul(a: int, b: int) -> int:
	a &= 0xFFFFFFFF; b &= 0xFFFFFFFF
	return (((a & 0xFFFF) * b) + ((((a >> 16) * b) & 0xFFFF) << 16)) & 0xFFFFFFFF


func rnd() -> float:
	rng_a = (rng_a + 0x6D2B79F5) & 0xFFFFFFFF
	var t := rng_a
	t = _imul(t ^ (t >> 15), t | 1)
	t ^= (t + _imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
	return float((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296.0


# ---------------------------------------------------------------- harmony helpers
func pick_chord(b: float, avoid: String) -> String:
	var tot := 0.0
	var ws: Array = []
	for k in CHORDS:
		if k == avoid: ws.append(0.0); continue
		var c: Dictionary = CHORDS[k]
		var wv := maxf(0, lerpf(c.dark, c.warm, b)); ws.append(wv); tot += wv
	var x := rnd() * tot
	var i := 0
	for k in CHORDS:
		x -= ws[i]; i += 1
		if x <= 0 and ws[i - 1] > 0: return k
	return "Am7"


func voicing(name: String) -> Array:
	var c: Dictionary = CHORDS[name]
	var root: int = 45 + c.r
	if root > 51: root -= 12
	var out: Array = []
	for i in c.iv.size(): out.append(root + c.iv[i] + (12 if i > 0 else 0))
	return out


func scale_for(b: float) -> Array:
	return SCALES.phrygian if b < 0.3 else SCALES.dorian if b > 0.85 else SCALES.aeolian


func next_mel(cur: int, lo: int, hi: int, chord_name: String, b: float) -> int:
	var c: Dictionary = CHORDS[chord_name]
	var set := {}
	for s in scale_for(b): set[s % 12] = 1.0
	for iv in c.iv: set[(c.r + iv) % 12] = 3.5
	var cands: Array = []
	for m in range(maxi(lo, cur - 7), mini(hi, cur + 7) + 1):
		var wv: float = set.get((m - 57 + 120) % 12, 0.0)
		if wv == 0: continue
		var d := absi(m - cur)
		var st := 0.3 if d == 0 else 3.0 if d <= 2 else 1.6 if d <= 4 else 0.9 if d == 5 or d == 7 else 0.4
		cands.append([m, wv * st])
	var tot := 0.0
	for cd in cands: tot += cd[1]
	var x := rnd() * tot
	for cd in cands:
		x -= cd[1]
		if x <= 0: return cd[0]
	return cur


func sched_chord(name: String, t: float, dur: float, amp: float, det := 0.0) -> void:
	chord = name
	var vc := voicing(name)
	for i in vc.size(): pad_note(vc[i], t + i * 0.03, dur, amp * (0.7 if i == 0 else 0.8), "pad", ((rnd() * 2 - 1) * det) if det else 0.0)


# ---------------------------------------------------------------- state from the game (gameMusicState)
func state() -> Dictionary:
	var P: Dictionary = G.player
	var W = G.get("world")
	var S = G.get("surge")
	var max_oil := JS.num(G.stats0, "maxOil") if G.get("stats0") is Dictionary and JS.num(G.stats0, "maxOil") > 0 else 100.0
	var near := 0
	if G.get("enemies") != null:
		for e in G.enemies:
			if JS.truthy(e.get("dead")) or (e.get("rise") != null and e.rise < 1): continue
			if pow(e.x - P.x, 2) + pow(e.z - P.z, 2) < 144: near += 1
	var hearth_d := GMath.hypot(W.hearth.x - P.x, W.hearth.z - P.z) if W != null and W.get("hearth") != null else 99.0
	var grid = null
	if G.phase == "stand" and audio.beat_t > 0:
		var lost := minf(4, JS.num(G.get("nightStats", {}), "lost"))
		var prog: float = JS.num(W.beacon, "progress") if W != null and W.get("beacon") != null else 0.0
		grid = {t = audio.beat_t, step = audio.step, dur = 60.0 / (84 + lost * 9 + prog * 14) / 2}
	var cur = S.get("cur") if S != null else null
	return {
		phase = G.phase, paused = JS.truthy(G.get("paused")), alive = P.get("alive") != false,
		light = JS.num(P, "connLevel"), inCut = JS.truthy(P.get("inCut")), oil = clampf(JS.num(P, "oil") / max_oil, 0, 1),
		hush = S != null and JS.truthy(S.get("hush")), surge = cur.phase if cur is Dictionary else null, surgeK = float(JS.or_(S.get("intensity"), 0.0)) if S != null else 0.0,
		near = near, reclaimed = JS.num(G.chain, "reclaimed") if G.get("chain") is Dictionary else 0.0, night = JS.num(G, "night"),
		beacon = JS.num(W.beacon, "progress") if W != null and W.get("beacon") != null else 0.0, bossDying = JS.truthy(G.get("bossDeadT")), hearthD = hearth_d,
		seed = JS.or_(G.get("seed"), 1.0), grid = grid,
	}


# ---------------------------------------------------------------- the per-frame conductor (conduct)
func update(_dt: float) -> void:
	if not loaded: return
	var s := state()
	var now := audio.now()
	var gap := now - last_t
	var dt := gap
	last_t = now
	if not (dt >= 0) or dt > 0.5: dt = 0.016
	if s.seed != seed_ or s.night != night_:
		seed_ = s.seed; night_ = s.night
		rng_a = int(float(s.seed) * 7919 + float(s.night) * 104729 + 17) & 0xFFFFFFFF
	var md: String = "dawn" if s.bossDying else PHASE_MODE.get(s.phase, "walk")
	if s.phase != prev_phase:
		var p := prev_phase
		if p == "stand" and (s.phase == "bossIntro" or s.phase == "dawnT"): stinger("beacon")
		if s.phase == "snuffed" or (s.phase == "lose" and p != "snuffed"): stinger("lose")
		if s.phase == "walk" and p != "walk": chord = "Am7"; chord_end = now + 1.5; motif_t = now + 4; tension = 0.0
		prev_phase = s.phase
	if s.bossDying and not victory: victory = true; stinger("victory")
	if not s.bossDying: victory = false
	if md != mode:
		mode = md; mode_t = 0.0; queue.clear(); chord_end = minf(chord_end, now + 0.6); theme_n = 0
		theme_t = now + (2.2 if md == "dawn" else 1.0); grid_t = 0.0; stand_stage = -1
	mode_t += dt

	var wT := 1.0 if s.light >= 2 else 0.55 if s.light == 1 else 0.0
	if s.inCut: wT *= 0.5
	if s.hearthD < 12: wT = minf(1, wT + 0.35 * (1 - s.hearthD / 12.0))
	if not s.alive: wT = 0.0
	w += (wT - w) * minf(1, dt / (AMB.warmUp if wT > w else AMB.warmDown))
	var danger: float = clampf(s.near / 5.0, 0, 1) * 0.6 + (1 - s.oil) * 0.4
	var dT := clampf(0.3 + (1 - w) * 0.45 + danger * 0.35, 0, 1)
	dread += (dT - dread) * minf(1, dt / AMB.dread)
	var prog: float = clampf(s.reclaimed * 1.4, 0, 1) * 0.6 + minf(2, s.night) * 0.2
	bright = clampf(0.05 + 0.3 * w + 0.25 * prog - 0.2 * danger, 0, 1)
	var tempo := 1 + 0.08 * prog
	var d := dread
	var b := bright

	var tensT := (1.0 if s.surge == "roll" else 0.55) if md == "walk" and s.surge != null else 0.0
	tension += (tensT - tension) * minf(1, dt / (1.6 if tensT > tension else 4.0))
	if surge_was != null and s.surge == null and md == "walk": stinger("surgeEnd")
	surge_was = s.surge

	var L := {drone = 0.0, pad = 0.0, keys = 0.0, glass = 0.0, bell = 0.0, perc = 0.0, pluck = 0.0, amb = 0.0, dread = 0.0}
	var gateT := 1.0
	var pad_cut := 500 + 1700 * b
	var drone_cut := 260.0
	if md == "title": L.merge({drone = 0.2, pad = 0.75, keys = 1.0, glass = 0.6, bell = 0.7}, true); pad_cut = 1400
	elif md == "walk":
		var tn := tension
		L.drone = ((0.55 + 0.45 * d) * (1 - 0.3 * tn) + 0.3 * tn) * 0.75
		L.pad = (0.35 + 0.45 * w) * (1 - 0.5 * tn)
		L.keys = (0.15 + 0.35 * w) * (1 - 0.6 * tn)
		L.glass = 0.5 + 0.4 * d
		L.bell = 0.5
		L.perc = maxf(clampf(d * 1.3 - 0.25, 0, 1) * (0.5 + 0.5 * (1 - s.oil)) * (0.6 if s.oil < 0.3 else 1.0), tn)
		L.pluck = tn
		drone_cut = 260 + 520 * d + 300 * tn; pad_cut = 380 + 900 * b
		if s.hush: gateT = 0.0
		if not s.alive: gateT = 0.4
	elif md == "stand":
		var p: float = s.beacon
		L.merge({drone = 0.5, pad = 0.6 + 0.4 * p, keys = 0.6 + 0.4 * p, glass = 0.5 + 0.5 * p, bell = 0.4, perc = 0.3 + 0.5 * p, pluck = 0.25 + 0.6 * p}, true)
		pad_cut = 700 + 1800 * p; drone_cut = 250 + 500 * p
	elif md == "boss": L.merge({drone = 0.7, pad = 0.55, keys = 0.25, glass = 0.6, bell = 0.7, perc = 0.85, pluck = 0.8}, true); pad_cut = 700; drone_cut = 520
	elif md == "dawn": L.merge({drone = 0.15, pad = 1.1, keys = 1.2, glass = 0.7, bell = 0.8}, true); pad_cut = 1900
	elif md == "lose": L.merge({drone = 0.5, glass = 0.5, bell = 0.4}, true); gateT = 1.0 if mode_t < 6 else 0.5; drone_cut = 160
	var ambient := mode_wanted == "ambient"
	var swell := 0.0
	if ambient:
		swell = clampf(0.12 + 0.6 * d - 0.2 * w + 0.75 * tension + (0.0 if s.alive else 0.2), 0, 1) if md == "walk" \
			else 0.35 + 0.45 * s.beacon if md == "stand" else 0.9 if md == "boss" else 0.6 if md == "lose" else 0.18 if md == "title" else 0.06
		var tn := tension if md == "walk" else 0.0
		L.merge({drone = 0.2 if md == "dawn" else 0.45 + 0.4 * swell, pad = 0.0, keys = 0.0, glass = 0.0, bell = 0.7 if md == "dawn" else 0.6, pluck = 0.0,
			perc = maxf(tn, 0.5 if s.oil < 0.3 else 0.0) if md == "walk" else 0.8 if md == "boss" else (0.3 + 0.4 * s.beacon) if md == "stand" else 0.0,
			amb = 1.0, dread = 0.15 + 0.85 * swell}, true)
		drone_cut = 340 + 520 * swell
		if md == "lose": gateT = 1.0 if mode_t < 6 else 0.6
	if s.paused: gateT *= 0.45

	for k in L:
		layer_t[k] = L[k]; levels[k] = snappedf(L[k], 0.01)
		layer_v[k] = _toward(layer_v[k], L[k], dt, 0.6)
	gate_v = _toward(gate_v, gateT, dt, 0.25 if gateT < gate_v else 0.8)
	lp_pad.cutoff_hz = _toward(lp_pad.cutoff_hz, pad_cut, dt, 1.2)
	drone_cut_v = _toward(drone_cut_v, drone_cut, dt, 1.5)
	lp_drone.cutoff_hz = maxf(40, drone_cut_v + 120 * sin(TAU * 0.031 * now))   # + its slow LFO
	var spr := 3 + 16 * (d if md == "walk" else 0.8 if md == "boss" else 1.0 if md == "lose" else 0.1)
	spread = _toward(spread, spr, dt, 1.5)
	dread_trem = _toward(dread_trem, L.dread * 0.35 if ambient else 0.0, dt, 1.5)
	dread_cut_v = _toward(dread_cut_v, 360 + 420 * swell, dt, 2.0)
	bp_dread.cutoff_hz = maxf(40, dread_cut_v + 160 * sin(TAU * 0.023 * now))
	drone[3].amp = _toward(drone[3].amp, 0.12 * w if md == "walk" else 0.12 if md == "dawn" or md == "title" else 0.0, dt, 1.5)
	var sink_t := 0.944 if md == "lose" else 1.0
	for o in drone: o.fk = _toward(o.fk, sink_t, dt, 1.5 if md == "lose" else 1.0)
	_apply(now)

	var horizon := now + LOOK + clampf(gap, 0, 1.3)
	if chord_end < now - 1: chord_end = now
	if queue.size() and queue[0][0] < now - 1: queue = queue.filter(func(e): return e[0] >= now - 0.05)
	flush(horizon)
	if mode_wanted == "off": queue.clear(); return
	if ambient: _ambient_bed(now, horizon, s, md, swell)
	elif md == "title": _title(now, horizon)
	elif md == "walk": _walk(now, horizon, s, w, d, b, tempo)
	elif md == "stand": _stand(now, horizon, s)
	elif md == "boss": _boss(now, horizon)
	elif md == "dawn": _dawn(now, horizon)
	elif md == "lose": _lose(now, horizon)
	if not ambient and md == "walk" and tension > 0.02: _tension_grid(now, horizon, s)
	elif md == "walk": grid_t = 0.0


func _toward(v: float, target: float, dt: float, tc: float) -> float:
	return target + (v - target) * exp(-dt / maxf(1e-3, tc))


# the bus levels, the drone and cluster pitches (with their slow LFOs), the held voices' envelopes, the notes due now
func _apply(now: float) -> void:
	var trem := dread_trem * sin(TAU * 0.13 * now)
	for k in layer_v:
		var v: float = layer_v[k] + (trem if k == "dread" else 0.0)
		AudioServer.set_bus_volume_db(bus["Mus" + k.capitalize()], linear_to_db(maxf(1e-5, v)))
	AudioServer.set_bus_volume_db(bus.MusGate, linear_to_db(maxf(1e-5, gate_v)))
	var tgt_duck := duck_depth if now < duck_until else 1.0
	duck_v = _toward(duck_v, tgt_duck, get_process_delta_time(), 0.03 if tgt_duck < duck_v else 0.45)
	AudioServer.set_bus_volume_db(bus.MusDuck, linear_to_db(maxf(1e-5, duck_v)))
	var wob := 2 + spread * 0.5
	var cents := [-spread + wob * sin(TAU * 0.07 * now), spread + wob * sin(TAU * 0.053 * now + 1.0), 0.0, 0.0]
	for i in 4:
		var o: Dictionary = drone[i]
		o.p.pitch_scale = o.f * o.fk / o.base * pow(2.0, cents[i] / 1200.0)
		o.p.volume_db = linear_to_db(maxf(1e-5, o.amp * 2.0))
	var dc := [6 * sin(TAU * 0.09 * now), 9 * sin(TAU * 0.061 * now + 2.0), 0.0, 0.0]
	for i in 4:
		var o: Dictionary = dread_o[i]
		o.p.pitch_scale = o.f / o.base * pow(2.0, dc[i] / 1200.0)
	# held voices (env: linear attack, hold, then setTargetAtTime(0, rel / 4))
	var keep: Array = []
	for hv in held:
		if now >= hv.end:
			for p in hv.get("players", []): p.stop()
			continue
		if not hv.has("players"):
			if now < hv.t - 0.02: keep.append(hv); continue
			hv.players = []
			for e in hv.ps:
				var p := _take(); p.stream = _loop_stream(e[0]); p.bus = hv.b; p.pitch_scale = e[1]; p.volume_db = -80; p.play(randf() * 0.5)
				hv.players.append(p)
		var tt: float = now - hv.t
		var env: float
		if tt < hv.a: env = hv.peak * clampf(tt / hv.a, 0, 1)
		elif tt < hv.a + hv.hold: env = hv.peak
		else: env = hv.peak * exp(-(tt - hv.a - hv.hold) / (hv.rel / 4.0))
		for i in hv.players.size():
			var p: AudioStreamPlayer = hv.players[i]
			p.volume_db = linear_to_db(maxf(1e-5, env))
			if hv.has("g0") and now > hv.g0 and hv.f1 != hv.ps[i][1]:
				var k := clampf((now - hv.g0) / maxf(0.01, hv.g1 - hv.g0), 0, 1)
				p.pitch_scale = hv.ps[i][1] * pow(hv.f1 / hv.ps[i][1], k)
		keep.append(hv)
	held = keep
	var later: Array = []
	for n in notes:
		if n[0] <= now + 0.01:
			var p := _take(); p.stream = streams[n[1]]; p.bus = n[4]; p.pitch_scale = n[3]; p.volume_db = linear_to_db(n[2]); p.play()
		else: later.append(n)
	notes = later


var _loops := {}
func _loop_stream(key: String) -> AudioStream:
	if not _loops.has(key):
		var s: AudioStreamWAV = (load(BANK + key + ".wav") as AudioStreamWAV).duplicate()
		s.loop_mode = AudioStreamWAV.LOOP_FORWARD; s.loop_begin = 0; s.loop_end = int(round(s.get_length() * s.mix_rate))
		_loops[key] = s
	return _loops[key]


## a free player (held voices keep theirs until they end)
func _take() -> AudioStreamPlayer:
	for i in pool.size():
		var p := pool[(_pi + i) % pool.size()]
		if not p.playing:
			_pi = (_pi + i + 1) % pool.size(); return p
	var p := AudioStreamPlayer.new(); add_child(p); pool.append(p)
	return p


# ---------------------------------------------------------------- per-mode schedulers (music.js)
func _title(now: float, horizon: float) -> void:
	var bar := 2.6
	if chord_end <= horizon:
		var name: String = TITLE_PROG[chord_step % 4]; chord_step += 1
		var t := maxf(now, chord_end)
		sched_chord(name, t, bar * 2, 0.035); chord_end = t + bar * 2
	if theme_t <= horizon:
		var t := maxf(now, theme_t)
		var beat := 0.62 * (0.95 + 0.1 * rnd())
		var up := 12 if theme_n % 3 == 2 else 0
		var x := t
		for nl in THEME:
			var tt := x + (rnd() - 0.5) * 0.03
			var m: int = nl[0] + up
			q(tt, func(): key_note(m, tt, 0.085))
			x += nl[1] * beat
		if theme_n % 2 == 1:
			var y := t
			for nl in THEME:
				var yy := y
				var m: int = nl[0] - 12
				var ln: float = nl[1]
				if ln >= 2: q(yy, func(): glass_note(m, yy, ln * beat, 0.03))
				y += nl[1] * beat
		var m2 := 72
		var z := x + beat
		var i := 0
		while i < 4 + int(rnd() * 3):   # the web's loop bound draws again every pass
			m2 = next_mel(m2, 64, 81, TITLE_PROG[(chord_step + 1) % 4], 0.6)
			var zz := z
			var mm := m2
			q(zz, func(): key_note(mm, zz, 0.065))
			z += beat * (2.0 if rnd() < 0.3 else 1.0)
			i += 1
		theme_t = z + beat * (3 + rnd() * 3); theme_n += 1
		if theme_n % 2 == 0: bell_note(45, t, 0.05)


func _walk(now: float, horizon: float, s: Dictionary, wv: float, d: float, b: float, tempo: float) -> void:
	if chord_end <= horizon:
		var t := maxf(now, chord_end)
		var dur := (14 + rnd() * 8) / tempo
		var name: String = ("Bbmaj" if chord == "Am7" else "Am7") if tension > 0.3 else pick_chord(minf(b, 0.55), chord)
		sched_chord(name, t, dur, 0.033, 4 + 14 * d); chord_end = t + dur
	if motif_t <= horizon:
		var t := maxf(now, motif_t)
		if phrase <= 0:
			phrase = 2 + int(rnd() * (1 + 2 * wv))
			motif_t = t + lerpf(16, 9, wv) * (0.7 + 0.8 * rnd()) / tempo
			if wv > 0.75 and rnd() < 0.12:
				var beat := 0.6 / tempo
				var x := motif_t
				var up := 12 if b > 0.7 else 0
				for nl in THEME.slice(0, 4 + int(rnd() * 3)):
					var xx := x
					var m: int = nl[0] + up
					q(xx, func(): key_note(m, xx, 0.07))
					x += nl[1] * beat
				motif_t = x + 3 + rnd() * 4
		else:
			var dark := rnd() > wv * 0.6
			var lo := 57 if dark else 64
			var hi := 72 if dark else 84
			mel = clampi(next_mel(mel, lo, hi, chord, b), lo, hi)
			if dark:
				var dur := 2.2 + rnd() * 2.4
				glass_note(mel, t, dur, 0.05, "glass", (mel - 1) if rnd() < 0.45 * d else 0)
			else: key_note(mel, t, 0.07, "keys", (rnd() * 2 - 1) * 22 * d)
			phrase -= 1
			motif_t = t + ((2.2 + rnd() * 2.6) if dark else [0.9, 1.2, 1.6, 2.0][int(rnd() * 4)]) / tempo
	if bell_t <= horizon:
		var t := maxf(now, bell_t)
		if bell_t > 0:
			bell_note(41 if rnd() < 0.6 else 46, t, 0.04)
			if rnd() < 0.3: bell_note(41, t + 2.8, 0.025)
		bell_t = t + 10 + rnd() * 16
	if pulse_t <= horizon:
		var t := maxf(now, pulse_t)
		var gp: float = lerpf(0.85, 2.6, s.oil) / (1 + 0.15 * clampf(s.near / 4.0, 0, 1))
		var hb := 0.55 if s.oil < 0.3 else 1.0
		if tension < 0.2 and s.oil < 0.45:
			thump(t, 0.13 * hb, 112, 104, 0.9, "perc", 0.35)
			if s.oil < 0.45 and rnd() < 0.35: thump(t + gp * 0.5, 0.05 * hb, 112, 104, 0.6, "perc", 0.3)
		pulse_t = t + gp


func _tension_grid(now: float, horizon: float, s: Dictionary) -> void:
	var stp := 60.0 / 104 / 2
	if grid_t == 0 or grid_t < now - 0.2: grid_t = now + 0.05; grid_step = 0
	while grid_t < horizon:
		var t := grid_t
		var i := grid_step % 16
		grid_step += 1
		var roll: bool = s.surge == "roll"
		if roll or i % 2 == 0: pluck(OST[i] + (0 if i % 4 == 0 else 12), t, 0.11 if i % 4 == 0 else 0.075, 0.28, "pluck", 1.0 if roll else 0.5)
		if roll and (i == 0 or i == 6 or i == 10): thump(t, 0.2, 110, 58, 0.45, "perc", 0.5)
		if i % 4 == 2: key_note([81, 82, 88, 76][(grid_step >> 2) % 4], t, 0.02 if roll else 0.012, "keys", 0, 0.25)
		grid_t += stp


func _stand(now: float, horizon: float, s: Dictionary) -> void:
	var stage := mini(5, int(s.beacon * 6))
	if stage != stand_stage:
		stand_stage = stage
		sched_chord(STAND_PROG[stage], now + 0.05, 9, 0.05)
		glass_note(69 + [0, 3, 5, 7, 8, 10][stage], now + 0.1, 8, 0.03)
		if stage > 0: thump(now + 0.05, 0.12, 80, 50, 1.0)
		chord_end = now + 8
	elif chord_end <= horizon:
		sched_chord(chord, maxf(now, chord_end), 8, 0.05); chord_end = maxf(now, chord_end) + 8
	var g = s.grid
	var dur: float = g.dur if g != null else 60.0 / 84 / 2
	if grid_t == 0 or grid_t < now - 0.2:
		grid_t = g.t if g != null else now + 0.05
		while grid_t < now: grid_t += dur
		grid_step = g.step if g != null else 0
	elif g != null:
		var n: int = int(round((grid_t - g.t) / dur)); grid_t = g.t + n * dur; grid_step = g.step + n
	var every := 4 if s.beacon < 0.34 else 2 if s.beacon < 0.67 else 1
	var tones: Array = voicing(chord).slice(1).map(func(m): return m + 12)
	while grid_t < horizon:
		var i := grid_step
		grid_step += 1
		if i % every == 0:
			var k := i / every
			key_note(tones[k % tones.size()] + 12 * ((k / tones.size()) % 2), grid_t, 0.03 + 0.02 * s.beacon, "keys", 0, 0.9)
		if i % 8 == 0: pluck(voicing(chord)[0] - 12, grid_t, 0.08 + 0.05 * s.beacon, 0.5, "pluck", 0.3 + 0.7 * s.beacon)
		grid_t += dur


func _boss(now: float, horizon: float) -> void:
	var stp := 60.0 / 92 / 2
	if grid_t == 0 or grid_t < now - 0.2: grid_t = now + 0.1; grid_step = 0
	while grid_t < horizon:
		var t := grid_t
		var i := grid_step
		grid_step += 1
		var k := i % 32
		if i % 2 == 0:
			var m: int = BOSS_RIFF[(i >> 1) % 8]
			pluck(m + 12, t, 0.12, 0.42, "pluck", 0.6); pluck(m + 24, t, 0.05, 0.3, "pluck", 0.9)
		if k % 8 == 0 or k % 8 == 3 or k == 30: thump(t, 0.22, 120, 58, 0.55, "perc", 0.6)
		if k == 0:
			sched_chord("Bbmaj" if (i >> 5) % 2 else "Amb9", t, stp * 32, 0.04)
			if (i >> 5) % 2 == 0: bell_note(45, t, 0.06)
		if k == 16: glass_note(81 - ((i >> 5) % 4), t, stp * 12, 0.025, "glass", 77 - ((i >> 5) % 4))
		grid_t += stp


func _dawn(now: float, horizon: float) -> void:
	var bar := 3.2
	if chord_end <= horizon:
		var t := maxf(now, chord_end)
		var name: String = DAWN_PROG[chord_step % DAWN_PROG.size()]; chord_step += 1
		sched_chord(name, t, bar * 2, 0.034); chord_end = t + bar * 2
	if theme_t <= horizon:
		var t := maxf(now, theme_t)
		var beat := 0.72
		var x := t
		for nl in THEME_MAJ:
			var xx := x + (rnd() - 0.5) * 0.04
			var m: int = nl[0]
			var ln: float = nl[1]
			q(xx, func():
				key_note(m, xx, 0.07)
				if ln >= 2: glass_note(m - 12, xx, ln * beat * 1.2, 0.03))
			x += nl[1] * beat
		bell_note(48, t, 0.05)
		var bx := x - beat * 2
		q(bx, func(): bell_note(55, bx, 0.035))
		theme_t = x + beat * (6 + rnd() * 4); theme_n += 1


func _lose(now: float, horizon: float) -> void:
	if bell_t <= horizon or bell_t > now + 30:
		var t := maxf(now, bell_t)
		if mode_t > 4: bell_note(40, t, 0.04)
		bell_t = t + 11


func _ambient_bed(now: float, horizon: float, s: Dictionary, md: String, swell: float) -> void:
	if creak_t <= horizon:
		var t := maxf(now, creak_t)
		if creak_t > 0 and md != "dawn": creak(t, 0.05 + 0.06 * swell)
		creak_t = t + lerpf(15, 5, swell) * (0.6 + 0.8 * rnd())
	if knock_t <= horizon:
		var t := maxf(now, knock_t)
		if knock_t > 0 and swell > 0.4 and md in ["walk", "lose", "boss"]:
			var n := 2 + (1 if rnd() < 0.4 else 0)
			for i in n: thump(t + i * (0.3 + 0.1 * rnd()), 0.05 + 0.05 * swell, 170, 95, 0.3, "amb", 0.7)
		knock_t = t + 12 + rnd() * 20
	if breath_t <= horizon:
		var t := maxf(now, breath_t)
		if breath_t > 0 and swell > 0.22 and md != "dawn": breath(t, 0.035 + 0.05 * swell)
		breath_t = t + lerpf(18, 7, swell) * (0.7 + 0.6 * rnd())
	if amb_bell_t <= horizon:
		var t := maxf(now, amb_bell_t)
		if amb_bell_t > 0: bell_note(48 if md == "dawn" else (40 if rnd() < 0.5 else 41), t, 0.045 if md == "dawn" else 0.03)
		amb_bell_t = t + (9 if md == "dawn" else 26) + rnd() * 26
	var beat: float = 0.75 if md == "boss" else (1.1 - 0.4 * s.beacon) if md == "stand" else lerpf(1.6, 0.8, tension) if md == "walk" and tension > 0.05 else 0.0
	if beat == 0: pulse_t = 0.0
	else:
		if pulse_t == 0 or pulse_t < now - 0.2: pulse_t = now + 0.05
		while pulse_t < horizon:
			var t := pulse_t
			thump(t, 0.12, 80, 52, 0.5, "perc", 0.3); thump(t + 0.24, 0.07, 72, 48, 0.45, "perc", 0.2)
			pulse_t += beat


# ---------------------------------------------------------------- stingers (skip the hush gate; still ducked + Music volume)
func stinger(name: String) -> void:
	if not loaded or mode_wanted == "off": return
	var t := audio.now() + 0.03
	if mode_wanted == "ambient":
		if name == "beacon" or name == "victory":
			bell_note(36, t, 0.08, "sting", 7)
			if name == "victory": bell_note(43, t + 1.2, 0.05, "sting", 7)
		elif name == "lose": bell_note(33, t + 0.2, 0.07, "sting", 7); bell_note(34, t + 0.25, 0.035, "sting", 6)
		elif name == "dawn": bell_note(48, t, 0.05, "sting", 6)
		return
	if name == "beacon" or name == "victory":
		var arp := [60, 64, 67, 72, 76]
		for i in arp.size(): key_note(arp[i], t + 0.25 + i * 0.11, 0.05, "sting", 0, 2.4)
		var vc := voicing("Cmaj9")
		for i in vc.size(): pad_note(vc[i], t + i * 0.04, 3.2, 0.04, "sting")
		glass_note(79, t + 0.6, 3.5, 0.03, "sting"); glass_note(72, t + 0.6, 3.5, 0.025, "sting")
		bell_note(36, t, 0.08, "sting", 7)
		if name == "victory":
			bell_note(43, t + 1.2, 0.05, "sting", 7)
			var hi := [84, 88, 91]
			for i in 3: key_note(hi[i], t + 1.6 + i * 0.2, 0.035, "sting")
	elif name == "lose":
		glass_note(70, t, 3.2, 0.04, "sting", 64); glass_note(69, t + 0.12, 3.4, 0.035, "sting", 63)
		bell_note(33, t + 0.4, 0.07, "sting", 7); bell_note(34, t + 0.45, 0.035, "sting", 6)
		pluck(45, t, 0.1, 1.8, "sting", 0.4); pluck(33, t + 0.9, 0.12, 2.2, "sting", 0.3)
	elif name == "dawn":
		var arp := [72, 76, 79, 84]
		for i in arp.size(): key_note(arp[i], t + i * 0.18, 0.04, "sting")
		for m in voicing("Cmaj9"): pad_note(m, t, 3, 0.035, "sting")
	elif name == "surgeEnd":
		for m in voicing("Fmaj7"): pad_note(m + 12, t + 0.5, 2.5, 0.02, "sting")
