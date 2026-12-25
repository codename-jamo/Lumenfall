class_name FirstRound
extends RefCounted
## rules/firstRound.js (v8.10, flag firstRound): the scripted tutorial. One small hand-built street (an authored district
## fed to the normal world / chain / lamp / house / station / surge systems), taught ONE thing at a time: a short caption
## (G.ui.sticky), a marker on the target (drawn here through G.fx; the screen-edge arrow is play/ui) and a beat that waits
## until the player has done it. The player cannot die here (oil floors at OIL_FLOOR).
## State: G.fr (null outside the tutorial). Driven by rules/run.gd (new_first_round, update_run) and the screens.
## Line for line with the web build. Step callables take (G, T).

const OIL_FLOOR := 10.0        # the tutorial can't snuff you
const RELIGHT_COST := 8.0      # relights are cheaper here and always affordable (the floor is above it)
const LOW_OIL := 20.0          # beat 9 brings oil down to this (below DATA.player.lowOil: the heartbeat plays)
const FIXED_OFFER := ["wide_glass", "fleet_boots", "oilskin"]   # beat 8: always the same three cards
# v8.14 (feedback #24, #26: "the dialog goes by too fast"): a caption stays up at least long enough to read it, even when
# the player has already done what it asks (a done step shows a tick until then)
const READ_MIN := 2.5
const READ_BASE := 1.2
const READ_PER_WORD := 0.3
# v8.14 (#26: "the snuffer snuffs around the corner, I need to see it"): the scripted Snuffers only rise, and only snuff,
# while the player can see the lamp: within SEE_RANGE m, within SEE_DEG of where they face, no building in between
const SEE_RANGE := 30.0
static var SEE_COS := cos(40 * PI / 180)


static func read_time(txt) -> float:
	var words := 0
	var rx := RegEx.create_from_string("\\S+")
	words = rx.search_all(str(txt if txt != null else "")).size()
	return maxf(READ_MIN, READ_BASE + READ_PER_WORD * words)

# ------------------------------------------------------------------ the street
# A 3 x 3 grid (blocks 19 m, streets 7 m, district 85 m). The Hearth square is the south-west block, the beacon square
# the north-east one. The dark house faces the east street. Lamp letters as in the beats below.
const LP := {
	A = [17.5, 26.7], B = [30.7, 30.7], C = [32.3, 42.5], E = [43.5, 58.3], F = [56.7, 54.3],
	G = [58.3, 42.5], H = [56.7, 30.7], I = [43.5, 32.3], J = [58.3, 67.5], K = [68.5, 58.3],
}
const ORDER := ["A", "B", "C", "E", "F", "G", "H", "I", "J", "K"]
const LETTERS := ORDER
const SPOT := {x = 32.0, z = 55.0}      # the broken post's gap: plant here (the amber spot)
const WISP_AT := [31.0, 51.0]           # beat 3: the first Wisp comes down the street from here
const SURGE_FROM := [81.5, 57.0]        # beat 10: the surge rolls in from the east street
const BEATS := 11

# the tutorial's night: no roaming Murk, no surge of its own, a short stand with a couple of Wisps
const NIGHT := {
	name = "First Round", title = "The tutorial street", brokenLamps = 0.0, plaza = false, canal = false,
	spawn = {interval = [1e9, 1e9], maxAlive = [0.0, 0.0], firstDelay = 1e9, weights = [{wisp = 1.0}, {wisp = 1.0}]},
	surges = {first = 1e9, every = [1e9, 1e9], size = 4.0, grow = 0.0, weights = {wisp = 1.0}},
	stand = {duration = 15.0, interval = 4.5, maxAlive = 2.0, weights = {wisp = 1.0}},
	snuffers = {from = 1e9, ramp = 1.0, max = 0.0},
	boss = false,
}

static var _steps = null


static func level() -> Dictionary:
	var lamps := []
	for k in ORDER: lamps.append([LP[k][0], LP[k][1], "mid"])
	return {name = "firstRound", seed = "firstRound", N = 3,
		special = {"0,0": "hearth", "2,2": "beacon"},
		custom = {
			# the dark house (the Wren household) faces the east street; the rest of its block as usual
			"2,1": func(world: Dictionary, rng: Rng, blk: Dictionary, api: Dictionary):
				var xm := 68.5
				var h: Dictionary = api.makeBuilding.call(rng, 63.75, 37.5, "w", 9.0, 9.5, 7.0, "main", {block = blk.id, alley = false})
				world.buildings.append(h); api.house.call(h, "Wren")
				api.fillCol.call(world, rng, blk.x0, xm, 42.0, blk.z1, "w", blk)
				api.fillCol.call(world, rng, xm, blk.x1, blk.z0, blk.z1, "e", blk),
		},
		lamps = lamps}


static func first_round_world() -> Dictionary: return World.authored_district(level())


# ------------------------------------------------------------------ helpers
static func _touch(G: Dictionary) -> bool: return G.get("input") != null and JS.truthy(G.input.isTouch)
static func _key(G: Dictionary, desk: String, tch: String) -> String: return tch if _touch(G) else desk
static func _lamp(G: Dictionary, k: String) -> Dictionary: return G.world.streetLamps[ORDER.find(k)]
static func _on(G: Dictionary, k: String) -> bool:
	var l := _lamp(G, k)
	return JS.truthy(l.get("lit")) and JS.truthy(l.get("connected"))
static func _unlock(G: Dictionary, ks: Array) -> void:
	for k in ks: _lamp(G, k).locked = false
static func _house(G: Dictionary) -> Dictionary: return G.world.houses[0]
# v8.12.3 story lines: the Godot screens don't show them yet (game_ui.gd has no story())
static func _story(G: Dictionary, k: String) -> void:
	if G.ui.has_method("story"): G.ui.story(k)
static func _planted(G: Dictionary) -> Array:
	return G.lamps.filter(func(l): return JS.truthy(l.get("lit")) and GMath.hypot(l.x - SPOT.x, l.z - SPOT.z) < 4)
static func _lamp_mark(G: Dictionary, k: String, label: String) -> Dictionary:
	var l := _lamp(G, k)
	return {x = l.x, z = l.z, y = 3.4, label = label, kind = "lamp"}
static func _live_foe(_G: Dictionary, T: Dictionary) -> Variant:
	var f = T.get("foe")
	return f if f != null and not JS.truthy(f.get("dead")) else null
# the lights past the break: the planted lamp at the spot and lamp E
static func _beyond(G: Dictionary) -> Array: return [_lamp(G, "E")] + _planted(G)
static func _all_lit_connected(arr: Array) -> bool:
	return arr.all(func(l): return JS.truthy(l.get("lit")) and JS.truthy(l.get("connected")))
static func _scripted_snuffer(G: Dictionary, l: Dictionary) -> Dictionary:
	var e: Dictionary = Enemies.spawn_enemy(G, "snuffer", l.x + 1.0, l.z - 0.4)   # on the street side of the post
	e.scripted = l; e.rise = 0.6
	return e
# can the player see (x, z)? (the camera looks along the player's yaw; its half-width is ~52 degrees at 16:9)
static func player_sees(G: Dictionary, x: float, z: float) -> bool:
	var P: Dictionary = G.player
	var dx: float = x - P.x
	var dz: float = z - P.z
	var d := GMath.hypot(dx, dz)
	if d > SEE_RANGE: return false
	if d > 2 and (dx * -sin(P.yaw) + dz * -cos(P.yaw)) / d < SEE_COS: return false
	return not Light.segment_blocked(G.world, P.x, P.z, x, z)
# the Snuffer beats: it rises by lamp k only once the player is looking, and its snuff pauses whenever they look away
# (e.hold, read by rules/enemies/snuffer.gd)
static func _stage_snuffer(G: Dictionary, T: Dictionary, k: String) -> void:
	var l := _lamp(G, k)
	var sees := player_sees(G, l.x, l.z)
	if T.get("foe") == null and JS.truthy(l.get("lit")) and sees: T.foe = _scripted_snuffer(G, l)
	var e = _live_foe(G, T)
	if e != null: e.hold = not sees
static func _snuffer_cap(G: Dictionary, T: Dictionary, before: String, seen: String) -> String:
	var e = _live_foe(G, T)
	return before if T.get("foe") == null else ("Look back at the middle lamp: watch the Snuffer." if e != null and JS.truthy(e.get("hold")) else seen)
# "charging" (#26: "charging the lamp part was confusing"): the hold-E ring. While it fills the caption says so; let go
# half-way and it says to keep holding. T.fill: "filling" | "paused" | null (set in update_first_round)
static func _hold_cap(_G: Dictionary, T: Dictionary, base: String, filling: String, paused: String) -> String:
	return filling if T.get("fill") == "filling" else (paused if T.get("fill") == "paused" else base)
# beat 3: the first Wisp (#24: "the wisp died, I didn't even flash my light"): when the light burns it, say so
static func _burning(G: Dictionary, e) -> bool:
	return e != null and JS.num(e, "burnT") > G.time - 0.4


# ------------------------------------------------------------------ the beats
# beat: the number shown (1-11). cap: the caption. mark: the target (world x, z, y + label) or null.
# enter(G, T): once when the step starts. done(G, T): true when it is done. hold: an info step that moves on after
# `hold` s. gauge: flash the oil gauge.
static func steps() -> Array:
	if _steps != null: return _steps
	_steps = [
		{id = "leave", beat = 1.0, gauge = true,
			cap = func(G, _T): return _key(G, "WASD to walk. Walk out into the dark.", "Left thumb to walk. Walk out into the dark."),
			mark = func(_G, _T): return {x = 22.0, z = 31.0, y = 0.2, label = "Into the dark", kind = "spot"},
			done = func(G, T): return JS.flag(G.player, "inMurk") and T.stepT > 0.8},
		{id = "oil", beat = 1.0, gauge = true, hold = 3.2,
			cap = func(_G, _T): return "Out here your oil drains. Oil is your life."},
		{id = "relightA", beat = 2.0,
			cap = func(G, T): return _hold_cap(G, T, _key(G, "Lamps burn your oil. Stand at the marked lamp and hold E.", "Lamps burn your oil. Stand at the marked lamp and hold USE."),
				_key(G, "Keep holding E: your oil pours in as the ring fills.", "Keep holding USE: your oil pours in as the ring fills."),
				_key(G, "Not yet! Hold E until the ring is full.", "Not yet! Hold USE until the ring is full.")),
			mark = func(G, T): return _lamp_mark(G, "A", "Filling" if T.get("fill") != null else "Hold E here"), done = func(G, _T): return _on(G, "A")},
		{id = "linked", beat = 2.0, hold = 3.0, enter = func(G, _T): _story(G, "firstLamp"),
			cap = func(_G, _T): return "Linked to the chain. Its light stops the drain."},
		{id = "relightB", beat = 2.0, enter = func(G, _T): _unlock(G, ["B"]),
			cap = func(_G, _T): return "Relight the next lamp along the street.", mark = func(G, _T): return _lamp_mark(G, "B", "Relight"), done = func(G, _T): return _on(G, "B")},
		{id = "relightC", beat = 2.0, enter = func(G, _T): _unlock(G, ["C"]),
			cap = func(_G, _T): return "And the next one, round the corner.", mark = func(G, _T): return _lamp_mark(G, "C", "Relight"), done = func(G, _T): return _on(G, "C")},
		{id = "beam", beat = 3.0,
			enter = func(G, T): T.k0 = G.stats.kills; T.foe = Enemies.spawn_enemy(G, "wisp", WISP_AT[0], WISP_AT[1]),
			cap = func(G, T): return "It\u2019s burning in the lamp\u2019s light! Finish it off." if _burning(G, _live_foe(G, T)) else _key(G, "A Wisp! Hold left mouse to burn it.", "A Wisp! Hold BEAM to burn it."),
			mark = func(G, T):
				var e = _live_foe(G, T)
				return {x = e.x, z = e.z, y = JS.num(e, "y") + 1.2, label = "Burning in the light" if _burning(G, e) else "Burn it", kind = "foe"} if e != null else null,
			done = func(G, T): return G.stats.kills > T.k0 or _live_foe(G, T) == null},
		{id = "lightBurns", beat = 3.0, hold = 3.5,
			cap = func(_G, T): return "The lamp\u2019s light burned it! Where lamp and lantern glow meet, the Murk burns." if JS.truthy(T.get("burned")) else "Lamplight burns the Murk too, where it meets your lantern\u2019s glow."},
		{id = "ability", beat = 3.0, enter = func(G, T): T.a0 = JS.num(G.player, "abUsed"),
			cap = func(G, _T):
				var slots: Array = Cards.ability_slots(G.player)
				var a = Cards.CARD.get(slots[0]) if slots.size() > 0 and slots[0] != null else null
				var n: String = a.name if a != null else "your ability"
				return _key(G, "Press Q: %s, your class ability." % n, "Tap %s: your class ability." % n.to_upper()),
			done = func(G, T): return JS.num(G.player, "abUsed") > T.a0 or T.stepT > 25},
		{id = "plant", beat = 4.0,
			cap = func(G, _T): return _key(G, "A broken post. Right-click to plant a lamp on the amber spot.", "A broken post. Tap LAMP on the amber spot."),
			mark = func(_G, _T): return {x = SPOT.x, z = SPOT.z, y = 0.2, label = "Plant here", kind = "spot"},
			done = func(G, _T): return _planted(G).any(func(l): return JS.truthy(l.get("connected")))},
		{id = "bridge", beat = 4.0, enter = func(G, _T): _unlock(G, ["E"]),
			cap = func(_G, _T): return "It bridges the gap. Relight the lamp past it.", mark = func(G, _T): return _lamp_mark(G, "E", "Relight"), done = func(G, _T): return _on(G, "E")},
		{id = "snuffer", beat = 5.0, enter = func(G, T): T.foe = null; T.cutLamp = _lamp(G, "C"),
			update = func(G, T): _stage_snuffer(G, T, "C"),
			cap = func(G, T): return _snuffer_cap(G, T, "Something stirs by the middle lamp. Turn and watch it.", "A Snuffer! It creeps to a lamp and snuffs it out."),
			mark = func(G, _T): return _lamp_mark(G, "C", "Watch"),
			done = func(G, _T): return not JS.truthy(_lamp(G, "C").get("lit")),
			onDone = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e)},
		{id = "cut", beat = 5.0, enter = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e),
			cap = func(_G, _T): return "Cut off! The lamps past the gap will die. Relight it!",
			mark = func(G, _T): return _lamp_mark(G, "C", "Relight"),
			done = func(G, T): return JS.truthy(T.cutSeen) and _on(G, "C") and _all_lit_connected(_beyond(G))},
		{id = "loop", beat = 6.0, enter = func(G, _T): _unlock(G, ["F", "G", "H", "I"]),
			cap = func(_G, _T): return "Close a loop: relight the lamps round the block.",
			mark = func(G, _T):
				for q in ["F", "G", "H", "I"]:
					if not _on(G, q): return _lamp_mark(G, q, "Relight")
				return null,
			# closed: losing the middle lamp C would cut nothing off any more (its cutValue was 2: the planted lamp and E)
			done = func(G, _T): return ["F", "G", "H", "I"].all(func(k): return _on(G, k)) and _on(G, "C") and JS.num(_lamp(G, "C"), "cutValue") == 0},
		{id = "strike", beat = 6.0, enter = func(_G, T): T.foe = null,
			update = func(G, T): _stage_snuffer(G, T, "C"),
			cap = func(G, T): return _snuffer_cap(G, T, "Another Snuffer stirs. Go back and watch the middle lamp.", "Another Snuffer, same lamp. Watch the chain."),
			mark = func(G, _T): return _lamp_mark(G, "C", "Watch"),
			done = func(G, _T): return not JS.truthy(_lamp(G, "C").get("lit")),
			onDone = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e)},
		{id = "loopsProtect", beat = 6.0, hold = 4.0,
			enter = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e)
				T.loopHeld = true,
			cap = func(_G, _T): return "Loops protect. Nothing went dark."},
		{id = "house", beat = 7.0,
			cap = func(G, T): return _hold_cap(G, T, _key(G, "Dark windows: hold E at the door lantern to save them.", "Dark windows: hold USE at the door lantern to save them."),
				"Keep holding: the ring fills, then the house lights.", _key(G, "Not yet! Hold E until the ring is full.", "Not yet! Hold USE until the ring is full.")),
			mark = func(G, _T):
				var h := _house(G)
				return {x = h.lanternX, z = h.lanternZ, y = 2.4, label = "Save", kind = "house"},
			done = func(G, _T): return _house(G).state == "saved"},
		{id = "saved", beat = 7.0, hold = 3.5,
			cap = func(_G, _T): return "Saved: oil, a lamp, and an anchor for your chain."},
		{id = "embers", beat = 8.0,
			cap = func(_G, _T): return "Embers! Walk into them to fill the ember bar.",
			mark = func(G, _T):
				var P: Dictionary = G.player
				var b = null
				var bd := INF
				for e in JS.or_(G.get("barEmbers"), []):
					var d := GMath.hypot(e.x - P.x, e.z - P.z)
					if d < bd:
						bd = d; b = e
				return {x = b.x, z = b.z, y = 1.1, label = "Embers", kind = "ember"} if b != null else null,
			done = func(G, _T): return JS.or_(G.player.get("offers"), []).size() > 0 or JS.num(G, "barPicks") > 0},
		{id = "card", beat = 8.0, enter = func(G, T): T.p0 = JS.num(G.stats, "picks"),
			cap = func(G, _T): return _key(G, "A full bar deals cards. Press 1, 2 or 3 to take one.", "A full bar deals cards. Tap one to take it."),
			done = func(G, T): return JS.num(G.stats, "picks") > T.p0 or JS.or_(G.player.get("offers"), []).size() == 0},
		# v8.14 (#24: "there was no dying in the tutorial"): what 0 oil means, with the oil held low so the heartbeat plays
		{id = "lowOil", beat = 9.0, gauge = true, hold = 3.5, pinOil = true,
			enter = func(G, _T):
				var P: Dictionary = G.player
				if P.oil > LOW_OIL:
					P.oil = LOW_OIL; G.fx.puff(P.x, 1.2, P.z, 6, 0.8, false, 1.2),
			cap = func(_G, _T): return "Low oil: hear the heartbeat? At 0 oil your lantern gutters out."},
		{id = "down", beat = 9.0, gauge = true, hold = 4.0, pinOil = true,
			cap = func(_G, _T): return "Alone, that ends the run. In co-op you go down: crawl into lamplight, or a friend holds E."},
		{id = "station", beat = 9.0,
			cap = func(_G, _T): return "Refill in the warm ring by the saved house.",
			mark = func(G, _T):
				var s = _station(G)
				return {x = s.x, z = s.z, y = 0.2, label = "Refill", kind = "spot"} if s != null else null,
			done = func(G, _T): return G.player.oil >= 70},
		{id = "beaconLamp", beat = 10.0, enter = func(G, _T): _unlock(G, ["J", "K"]),
			cap = func(_G, _T): return "Relight the lamp by the beacon square.", mark = func(G, _T): return _lamp_mark(G, "J", "Relight"),
			done = func(G, _T): return _on(G, "J")},
		{id = "surge", beat = 10.0, enter = func(G, T): T.s0 = G.surge.count; _start_surge(G),
			cap = func(_G, _T): return "A surge! Burn the Wisps before they reach the teal lamp.",
			done = func(G, T): return G.surge.count > T.s0},
		{id = "beacon", beat = 11.0,
			cap = func(G, _T): return _key(G, "Light the beacon: hold E at its foot.", "Light the beacon: hold USE at its foot.") if _beacon_ready(G) else "Relight the lamp by the beacon first.",
			mark = func(G, _T):
				var b: Dictionary = G.world.beacon
				return {x = b.x, z = b.z, y = 3.2, label = "Light it", kind = "beacon"} if _beacon_ready(G) else _lamp_mark(G, "J", "Relight"),
			done = func(G, _T): return G.phase == "stand"},
		{id = "stand", beat = 11.0,
			cap = func(G, _T): return "Stay inside the ring until the beacon blazes." if JS.truthy(G.world.beacon.get("connected")) else "The beacon is cut off: relight the lamp beside it.",
			mark = func(G, _T): return null if JS.truthy(G.world.beacon.get("connected")) else _lamp_mark(G, "J", "Relight"),
			done = func(G, _T): return JS.truthy(G.world.beacon.get("lit"))},
	]
	return _steps


static func step_ids() -> Array: return steps().map(func(s): return s.id)


static func _beacon_ready(G: Dictionary) -> bool:
	return JS.truthy(G.world.beacon.get("connected")) or _on(G, "J") or _on(G, "K")


static func _station(G: Dictionary) -> Variant:
	var h := _house(G)
	if h.is_empty() or h.state != "saved": return null
	var ox: float = h.lightX - h.lanternX
	var oz: float = h.lightZ - h.lanternZ
	var ol := GMath.hypot(ox, oz)
	if ol == 0: ol = 1
	return {x = h.lanternX + ox / ol * 1.6, z = h.lanternZ + oz / ol * 1.6}


# a scripted Murk leaves: it dissolves (no kill, no embers)
static func _vanish(G: Dictionary, e: Dictionary) -> void:
	e.dead = true; e.deadT = 0.0; e.scripted = null; G.fx.sparks(e.x, 1, e.z, 8, true, 2)


# beat 10: a fixed surge (from the east street at lamp J), through the normal surge machinery
static func _start_surge(G: Dictionary) -> void:
	var J := _lamp(G, "J")
	G.surge.announce_at(G, {obj = J, x = J.x, z = J.z, kind = "street", y = 3.4}, SURGE_FROM[0], SURGE_FROM[1], 4.0)


# ------------------------------------------------------------------ lifecycle
# then: where the player goes after it ("run" = night 1 of a fresh run, "title" = back to the title)
static func make_first_round(then := "run") -> Dictionary:
	return {i = 0.0, stepT = 0.0, t = 0.0, then = then, beat = 1.0, id = steps()[0].id, log = [], cutSeen = false, loopHeld = null, gauge = false, mark = null, done = false}


# after start_night built the authored street: lock every lamp but the first, no embers from relights until beat 8
static func setup_first_round(G: Dictionary) -> void:
	var T: Dictionary = G.fr
	var W: Dictionary = G.world
	W.steadyHearth = true   # the Hearth never burns lower here (rules/chain.gd)
	for l in W.streetLamps:
		l.locked = true; l.barDone = true
	_unlock(G, ["A"])
	G.player.lamps = maxf(G.player.lamps, 2)
	_enter(G, T)


static func _enter(G: Dictionary, T: Dictionary) -> void:
	var s: Dictionary = steps()[int(T.i)]
	T.stepT = 0.0; T.id = s.id; T.beat = s.beat; T.ready = false; T.fill = null; T.lastFill = 0.0
	T.log.append({id = s.id, beat = s.beat, t = JS.fixed(T.t, 2)})
	if s.has("enter"): s.enter.call(G, T)
	T.readT = read_time(s.cap.call(G, T))


static func update_first_round(G: Dictionary, dt: float) -> void:
	var T = G.get("fr")
	if T == null or JS.truthy(T.done): return
	T.t += dt; T.stepT += dt
	var P: Dictionary = G.player
	# the safety net: oil never goes below the floor; relights cost RELIGHT_COST
	if P.oil < OIL_FLOOR: P.oil = OIL_FLOOR
	if JS.truthy(G.get("stats0")): G.stats0.relightCost = minf(JS.nn(G.stats0.get("relightCost"), RELIGHT_COST), RELIGHT_COST)
	# cut-off lights flicker toward burning out (the real timer) but never quite go out here
	var C: Dictionary = GameData.DATA.chain
	for l in G.world.streetLamps:
		if JS.truthy(l.get("lit")) and JS.num(l, "gutterT") > C.gutterTime - 1.5: l.gutterT = C.gutterTime - 1.5
	for l in G.lamps:
		if JS.truthy(l.get("lit")) and JS.num(l, "gutterT") > C.gutterTime - 1.5: l.gutterT = C.gutterTime - 1.5
	# out of lamps before the plant beat is done: the tutorial hands one back
	if T.id == "plant" and P.lamps <= 0 and not _planted(G).any(func(l): return JS.truthy(l.get("connected"))):
		P.lamps = 1.0; G.ui.toast("Here is another lamp: plant it on the amber spot", "good")
	# beat 5: the lights past the break really were cut off
	if T.id == "cut" and not JS.truthy(T.cutSeen) and _beyond(G).any(func(l): return JS.truthy(l.get("lit")) and JS.same(l.get("connected"), false) and JS.num(l, "gutterT") > 0):
		T.cutSeen = true; T.cutAt = JS.fixed(T.t, 2)
	# beat 6: the loop has to hold through the whole caption
	if T.id == "loopsProtect" and T.stepT > 0.4 and not _all_lit_connected(_beyond(G)): T.loopHeld = false
	# beat 7 -> 8: the saved house's embers fill the bar exactly (and no sooner)
	if T.id == "saved" and not JS.truthy(T.get("barSet")):
		T.barSet = true; G.bar.v = 0.0; G.bar.need = maxf(1, JS.or_(G.get("barEmbers"), []).size())
	# the fixed card offer
	for of in JS.or_(P.get("offers"), []):
		if not JS.truthy(of.get("fixed")):
			of.fixed = true
			var ids := FIXED_OFFER.filter(func(id): return Cards.CARD.has(id))
			if ids.size(): of.cards = ids
			G.offersDirty = true

	# the hold-E ring (relight, save, beacon): filling, or let go half-way
	var I: Dictionary = P.interact
	var fp: float = I.progress if I.target != null and I.target.kind in ["street", "house", "beacon"] else 0.0
	T.fill = "filling" if fp > JS.num(T, "lastFill") + 1e-6 else ("paused" if fp > 0.02 else null)
	T.lastFill = fp
	# beat 3: did the light burn the Wisp?
	if T.id == "beam":
		var fe = T.get("foe")
		if fe != null and (JS.truthy(fe.get("burnT")) or fe.get("killedBy") == "burn" or fe.get("killedBy") == "burst"): T.burned = true

	var S := steps()
	var s = S[int(T.i)] if T.i < S.size() else null
	if s != null and s.has("update"): s.update.call(G, T)
	T.holdOil = s != null and JS.flag(s, "pinOil")   # (rules/player.gd and stations.gd: no refill while the low-oil lesson is up)
	if T.holdOil and P.oil > LOW_OIL: P.oil = LOW_OIL
	var guard := 0
	# a step is done once (T.ready latches: onDone runs then), and moves on only after its caption had time to be read
	while s != null and guard < 4:
		guard += 1
		if not JS.truthy(T.get("ready")) and ((T.stepT >= s.hold) if s.has("hold") else s.done.call(G, T)):
			T.ready = true
			if s.has("onDone"): s.onDone.call(G, T)
		if not JS.truthy(T.get("ready")) or T.stepT < T.readT: break
		T.i += 1
		s = S[int(T.i)] if T.i < S.size() else null
		if s != null:
			_enter(G, T)
			if s.has("update"): s.update.call(G, T)
			T.holdOil = JS.flag(s, "pinOil")
	if s == null: return
	T.gauge = JS.flag(s, "gauge")
	T.mark = s.mark.call(G, T) if s.has("mark") and not (JS.truthy(T.ready) and not s.has("hold")) else null
	T.cap = s.cap.call(G, T)
	if JS.truthy(T.ready) and not s.has("hold"): T.cap = "\u2714 " + T.cap
	G.ui.sticky = T.cap
	if T.mark != null: _draw_mark(G, T.mark)


# the target marker (visual only, through G.fx): an amber ring on the ground that breathes, a dashed pillar of light
# up to the target, a small chevron over it. Teal-free so it never reads as a surge or a cut.
static func _draw_mark(G: Dictionary, m: Dictionary) -> void:
	var fx = G.fx
	var t: float = G.time
	var p := 0.5 + 0.5 * sin(t * 5)
	var r := 1.6 if m.kind == "spot" else 0.9 if m.kind == "house" else 0.7 if m.kind == "ember" else 1.2
	fx.groundArc(m.x, m.z, r + 0.25 * p, t * 1.2, PI, 0.16, 1, 0.78, 0.35, 0.65 + 0.3 * p, 18, 0.07)
	fx.groundArc(m.x, m.z, r * 1.8 + 0.4 * (1 - p), -t * 0.8, PI, 0.08, 1, 0.85, 0.5, 0.35 + 0.2 * p, 22, 0.07)
	if m.kind == "spot": fx.groundArc(m.x, m.z, 0.5, 0, PI, 0.5, 1, 0.72, 0.3, 0.75, 12, 0.07)
	var top: float = JS.or_(m.get("y"), 0.2) + 1.6
	fx.dashLine(m.x, 0.1, m.z, m.x, top, m.z, 0.12, 1, 0.82, 0.45, 0.45 + 0.25 * p, 0.4, -t * 2.5, false)
	var cy := top + 0.35 + 0.15 * sin(t * 3)
	fx.dashLine(m.x - 0.35, cy + 0.3, m.z, m.x, cy, m.z, 0.1, 1, 0.9, 0.6, 0.9, 50, 0, false)
	fx.dashLine(m.x + 0.35, cy + 0.3, m.z, m.x, cy, m.z, 0.1, 1, 0.9, 0.6, 0.9, 50, 0, false)


# the beacon stand is done (rules/run.gd _finish_stand): "You're ready"
static func finish_first_round(G: Dictionary) -> void:
	var T = G.get("fr")
	if T == null: return
	T.done = true; T.mark = null; T.gauge = false
	T.log.append({id = "done", beat = float(BEATS), t = JS.fixed(T.t, 2)})
	T.id = "done"
	G.ui.sticky = null
	mark_tutorial_done(G)
	G.phase = "frDone"; G.phaseT = 0.0
	G.ui.banner("YOU\u2019RE READY", "The city is waiting", 1e9)


# skipped or finished: never auto-play again; the generic first-run hints it covers are marked as seen
const COVERS := ["move", "relight", "beam", "plant", "blazing", "house", "beaconNear", "tutorialDone", "firstRoundDone"]
static func mark_tutorial_done(G: Dictionary) -> void:
	for k in COVERS: G.ui.hintShown[k] = true
	G.ui.persist()


# QA: where the tutorial is
static func first_round_info(G: Dictionary) -> Variant:
	var T = G.get("fr")
	if T == null: return null
	var lamps := {}
	for k in ORDER:
		var l := _lamp(G, k)
		lamps[k] = {x = l.x, z = l.z, lit = JS.flag(l, "lit"), connected = JS.flag(l, "connected"), locked = JS.flag(l, "locked"), looped = JS.flag(l, "looped"), gutter = JS.fixed(JS.num(l, "gutterT"), 2)}
	var h := _house(G)
	return {beat = T.beat, id = T.id, step = T.i, steps = steps().size(), caption = T.get("cap"), t = JS.fixed(T.t, 2), stepT = JS.fixed(T.stepT, 2),
		mark = T.mark.duplicate() if T.mark != null else null, gauge = T.gauge, ready = JS.truthy(T.get("ready")), readT = JS.fixed(JS.num(T, "readT"), 2),
		burned = JS.truthy(T.get("burned")), fill = T.get("fill"), cutSeen = T.cutSeen, cutAt = T.get("cutAt"), loopHeld = T.loopHeld, done = T.done, then = T.then,
		log = T.log.map(func(e): return e.duplicate()), lamps = lamps, spot = SPOT.duplicate(), station = _station(G),
		house = {x = h.x, z = h.z, lanternX = h.lanternX, lanternZ = h.lanternZ, state = h.state, anchor = JS.flag(h, "anchor")}}
