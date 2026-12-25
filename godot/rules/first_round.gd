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
# v8.17 (feedback #37: "the writing goes too fast, maybe the player needs to click through"): no read timers. An info
# card waits for a click / tap / Space / Enter (CARD_MIN s at least, so the click that finished an action can't also
# dismiss the next card); an action waits for the real action, and after HINT_AFTER s its caption turns into a hint.
const CARD_MIN := 0.35
const HINT_AFTER := 15.0
const DONE_TICK := 0.8
# v8.14 (#26: "the snuffer snuffs around the corner, I need to see it"): the scripted Snuffers only rise, and only snuff,
# while the player can see the lamp: within SEE_RANGE m, within SEE_DEG of where they face, no building in between
const SEE_RANGE := 30.0
static var SEE_COS := cos(40 * PI / 180)

# ------------------------------------------------------------------ the street
# A 3 x 3 grid (blocks 19 m, streets 7 m, district 85 m). The Hearth square is the south-west block, the beacon square
# the north-east one. The route: out of the Hearth square, round the corner, north up the west side of the middle block
# (the block you loop round), a broken post at its north-west corner, east along its north side to the beacon.
# The dark house faces the east street. Lamp letters as in the beats below.
const LP := {
	A = [17.5, 26.7], B = [30.7, 30.7], C = [32.3, 42.5], E = [43.5, 58.3], F = [56.7, 54.3],
	G = [58.3, 42.5], H = [56.7, 30.7], I = [43.5, 32.3], J = [58.3, 67.5], K = [68.5, 58.3],
}
const ORDER := ["A", "B", "C", "E", "F", "G", "H", "I", "J", "K"]
const LETTERS := ORDER
const SPOT := {x = 32.0, z = 55.0}      # the broken post's gap: plant here (the amber spot)
const WISP_AT := [31.0, 51.0]           # beat 3: the first Wisp comes down the street from here
const SURGE_FROM := [81.5, 57.0]        # beat 10: the surge rolls in from the east street
# v8.16 (feedback #36: "nothing stopped them from skipping steps, maybe put up a wall of Murk"): walls of Murk across the
# streets. Each runs from building face to building face (x0, z0)-(x1, z1); (nx, nz) points to the side you may be on.
# A wall stands until its `lift` step starts (null: until the tutorial ends: the side streets off the route). They only
# stop the player (_keep_behind_walls); the Murk walks through, and play/murk_wall_view.gd draws them.
const WALLS := [
	{id = "toC", x0 = 25.5, z0 = 33.5, x1 = 33.5, z1 = 33.5, nx = 0.0, nz = -1.0, lift = "relightC"},      # north of lamp B
	{id = "toCorner", x0 = 25.5, z0 = 50.5, x1 = 33.5, z1 = 50.5, nx = 0.0, nz = -1.0, lift = "plant"},   # past lamp C, to the broken post
	{id = "toE", x0 = 36.5, z0 = 51.5, x1 = 36.5, z1 = 59.5, nx = -1.0, nz = 0.0, lift = "bridge"},       # past the broken post, to lamp E
	{id = "toF", x0 = 50.5, z0 = 51.5, x1 = 50.5, z1 = 59.5, nx = -1.0, nz = 0.0, lift = "loop"},         # past lamp E, round the block
	{id = "toI", x0 = 34.0, z0 = 25.5, x1 = 34.0, z1 = 33.5, nx = -1.0, nz = 0.0, lift = "loop"},         # east of lamp B, round the block
	{id = "beaconE", x0 = 58.5, z0 = 51.5, x1 = 58.5, z1 = 60.5, nx = -1.0, nz = 0.0, lift = "beaconLamp"}, # the beacon square
	{id = "beaconN", x0 = 51.5, z0 = 59.5, x1 = 59.5, z1 = 59.5, nx = 0.0, nz = -1.0, lift = "beaconLamp"},
	{id = "hearthE", x0 = 34.0, z0 = -0.5, x1 = 34.0, z1 = 7.5, nx = -1.0, nz = 0.0, lift = null},        # the side streets
	{id = "hearthN", x0 = -0.5, z0 = 34.0, x1 = 7.5, z1 = 34.0, nx = 0.0, nz = -1.0, lift = null},
	{id = "cornerW", x0 = 25.5, z0 = 51.5, x1 = 25.5, z1 = 59.5, nx = 1.0, nz = 0.0, lift = null},
	{id = "cornerN", x0 = 25.5, z0 = 59.5, x1 = 33.5, z1 = 59.5, nx = 0.0, nz = -1.0, lift = null},
	{id = "southS", x0 = 51.5, z0 = 25.5, x1 = 59.5, z1 = 25.5, nx = 0.0, nz = 1.0, lift = null},
	{id = "southE", x0 = 59.5, z0 = 25.5, x1 = 59.5, z1 = 33.5, nx = -1.0, nz = 0.0, lift = null},
	{id = "beaconS", x0 = 77.5, z0 = 51.5, x1 = 85.5, z1 = 51.5, nx = 0.0, nz = 1.0, lift = null},
	{id = "beaconW", x0 = 51.5, z0 = 78.5, x1 = 51.5, z1 = 85.5, nx = 1.0, nz = 0.0, lift = null},
]
const WALL_KEEP := 0.55        # m the player keeps from a wall
const WALL_BAND := 3.0         # how far past it a step can be pushed back
const WALL_LINE := "The Murk is too thick. Finish here first."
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
static var _step_ids = null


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
# half-way and it says to keep holding. T.fill: "filling" | "paused" | null (set in _rules)
static func _hold_cap(_G: Dictionary, T: Dictionary, base: String, filling: String, paused: String) -> String:
	return filling if T.get("fill") == "filling" else (paused if T.get("fill") == "paused" else base)


# ------------------------------------------------------------------ the beats
# v8.17 (feedback #37): every step waits for the player. Two kinds:
#  - a CARD (card: true): an info card. The game pauses behind it (sim/game.gd sim_step: fr_paused) until the player
#    clicks, taps or presses Space / Enter (continue_first_round). title, cap: the text. spot: a HUD element the paused
#    overlay spotlights with an arrow and `label` (play/ui/first_round_ui.gd). diagram: "levels" draws the light levels.
#  - an ACTION: done(G, T) is the real thing (relit, planted, beamed, pressed Q...). Never a timeout: after `hintAfter` s
#    (default HINT_AFTER) the caption turns into its `hint`. A done action shows a tick for DONE_TICK s, then moves on.
# beat: the number shown (1-11). mark: the target (world x, z, y + label) or null. enter(G, T): once when the step starts.
# hud: outline a HUD element while the step is up. gauge: flash the oil gauge (viewmodel reads G.fr.gauge).
static func _level_rows() -> Array:
	var Pd: Dictionary = GameData.DATA.player
	var Lt: Dictionary = GameData.DATA.light
	return [
		{k = "dark", name = "Dark", where = "no light", murk = "The Murk heal.", oil = "Your oil drains (%s/s)." % JS.str(Pd.oilDrainDark)},
		{k = "dim", name = "Dim", where = "the faint edge of a ring", murk = "The Murk barely heal.", oil = "Linked Dim holds your oil."},
		{k = "lit", name = "Lit", where = "inside the ring", murk = "Your beam burns \u00D7%s; they stop healing." % JS.str(Lt.enemyDamageTaken[2]), oil = "Linked Lit refills oil to %s." % _frac(Pd.oilTrickleCap)},
		{k = "blazing", name = "Blazing", where = "where two cores overlap", murk = "Beam \u00D7%s, kills burst, the Murk burn." % JS.str(GameData.DATA.beam.critMult), oil = "Two lamps\u2019 cores refill oil to %s." % _frac(Pd.oilTrickleCapBlazing)},
	]
static func _frac(v: float) -> String:
	return "half" if absf(v - 0.5) < 1e-6 else ("\u00BE" if absf(v - 0.75) < 1e-6 else "%s%%" % JS.str(GMath.js_round(v * 100)))
static func _ability_name(G: Dictionary) -> String:
	var slots: Array = Cards.ability_slots(G.player)
	var a = Cards.CARD.get(slots[0]) if slots.size() > 0 and slots[0] != null else null
	return a.name if a != null else "your ability"
static func _foe_mark(G: Dictionary, T: Dictionary, label: String) -> Variant:
	var e = _live_foe(G, T)
	return {x = e.x, z = e.z, y = JS.num(e, "y") + 1.2, label = label, kind = "foe"} if e != null else null
static func _beam_killed(e) -> bool:
	return e != null and JS.truthy(e.get("dead")) and (e.get("killedBy") == "beam" or e.get("killedBy") == "burst")
static func _surge_left(T: Dictionary) -> Variant:
	var sf = T.get("surgeFoes")
	return float(sf.filter(func(e): return not JS.truthy(e.get("dead"))).size()) if sf != null else null
static func _beacon_ready(G: Dictionary) -> bool:
	return JS.truthy(G.world.beacon.get("connected")) or _on(G, "J") or _on(G, "K")


static func steps() -> Array:
	if _steps != null: return _steps
	_steps = [
		# ---- beat 1: into the dark
		{id = "goal", beat = 1.0, card = true, title = "Tonight\u2019s work",
			cap = func(_G, _T): return "Link lamps from the Hearth to the beacon \u2737 on your map, then light it. Its blaze brings dawn."},
		{id = "leave", beat = 1.0, gauge = true,
			cap = func(G, _T): return _key(G, "WASD to walk. Walk out into the dark.", "Left thumb to walk. Walk out into the dark."),
			hint = func(G, _T): return _key(G, "Hold W and walk to the gold marker, out of the Hearth\u2019s glow.", "Push the left thumb up and walk to the gold marker."),
			mark = func(_G, _T): return {x = 22.0, z = 31.0, y = 0.2, label = "Into the dark", kind = "spot"},
			done = func(G, _T): return JS.flag(G.player, "inMurk")},
		{id = "oil", beat = 1.0, card = true, gauge = true, title = "Your oil",
			cap = func(_G, _T): return "Out here in the dark your oil drains. Oil is your life: when it runs out, your lantern dies."},
		# ---- beat 2: relight, the first link, the HUD tour
		{id = "relightA", beat = 2.0,
			cap = func(G, T): return _hold_cap(G, T, _key(G, "Lamps burn your oil. Stand at the marked lamp and hold E.", "Lamps burn your oil. Stand at the marked lamp and hold USE."),
				_key(G, "Keep holding E: your oil pours in as the ring fills.", "Keep holding USE: your oil pours in as the ring fills."),
				_key(G, "Not yet! Hold E until the ring is full.", "Not yet! Hold USE until the ring is full.")),
			hint = func(G, _T): return _key(G, "Walk right up to the post under the gold marker, look at it, and hold E until the ring fills.", "Walk right up to the post under the gold marker and hold USE until the ring fills."),
			mark = func(G, T): return _lamp_mark(G, "A", "Filling" if T.get("fill") != null else "Hold E here"), done = func(G, _T): return _on(G, "A")},
		# #37 "the first link you make, the tutorial needs to point at the link and explain that it is linking to the hearth"
		{id = "linked", beat = 2.0, card = true, title = "Linked to the Hearth", hud = "minimap", link = true,
			enter = func(G, _T): _story(G, "firstLamp"),
			cap = func(_G, _T): return "See the gold line on the ground? That is a link: this lamp now draws on the Hearth. A linked lamp burns steady and its light stops your drain. Cut off from the Hearth, a lamp dies.",
			mark = func(G, _T):
				var k := _first_link(G)
				return {x = k.x, z = k.z, y = 0.3, label = "Link to the Hearth", kind = "spot"}},
		# v8.17 (#37: "there still isn't anything explaining the HUD"): the HUD tour, paused, one element at a time
		{id = "tourOil", beat = 2.0, card = true, spot = "gauge", label = "Your oil", gauge = true, title = "The HUD: oil",
			cap = func(_G, _T): return "The gauge on your lantern is your oil: full at the top, empty at the bottom. It pulses red when you run low."},
		{id = "tourMap", beat = 2.0, card = true, spot = "minimap", label = "Map", title = "The HUD: map",
			cap = func(G, _T): return _key(G, "The map: you, your lamps and the beacon \u2737. Press M to open the big map.", "The map: you, your lamps and the beacon \u2737. Make it bigger from the pause menu.")},
		{id = "tourDistrict", beat = 2.0, card = true, spot = "houses", label = "Reclaimed", title = "The HUD: the district",
			cap = func(_G, _T): return "How much of the district your light has reclaimed, and how many houses you have saved."},
		{id = "tourEmbers", beat = 2.0, card = true, spot = "emberbar", label = "Ember bar", title = "The HUD: embers",
			cap = func(_G, _T): return "The ember bar. Embers fall from relit lamps and saved houses; a full bar deals you cards."},
		{id = "tourLamps", beat = 2.0, card = true, spot = "lamps", label = "Your lamps", title = "The HUD: your lamps",
			cap = func(G, _T): return _key(G, "Bottom right: the lamps you carry. Each \u25C6 is one you can plant. You have %s." % JS.str(G.player.lamps), "The lamps you carry. Each \u25C6 is one you can plant. You have %s." % JS.str(G.player.lamps))},
		{id = "tourAbil", beat = 2.0, card = true, spot = "abil", label = "Abilities \u00B7 Q / F", title = "The HUD: abilities",
			cap = func(G, _T): return _key(G, "Bottom right: your ability slots. Q is %s, your class ability. F fills from cards." % _ability_name(G), "Your ability buttons. The first is %s, your class ability." % _ability_name(G))},
		{id = "tourChip", beat = 2.0, card = true, spot = "chip", label = "Light here", title = "The HUD: the light chip",
			cap = func(_G, _T): return "The light chip says what the light where you stand does to your oil: refilling, holding or draining."},
		{id = "relightB", beat = 2.0, enter = func(G, _T): _unlock(G, ["B"]),
			cap = func(_G, _T): return "Relight the next lamp along the street.", hint = func(_G, _T): return "Follow the gold marker north and hold E at the lamp.",
			mark = func(G, _T): return _lamp_mark(G, "B", "Relight"), done = func(G, _T): return _on(G, "B")},
		{id = "relightC", beat = 2.0, enter = func(G, _T): _unlock(G, ["C"]),
			cap = func(_G, _T): return "And the next one, round the corner.", hint = func(_G, _T): return "The marker is round the corner to the north: hold E at that lamp.",
			mark = func(G, _T): return _lamp_mark(G, "C", "Relight"), done = func(G, _T): return _on(G, "C")},
		{id = "rings", beat = 2.0, card = true, rings = ["A", "B", "C"], title = "Rings of light",
			cap = func(_G, _T): return "Every light has a ring, traced on the ground. Where two rings touch, the lamps link: the gold lines. Links carry the Hearth\u2019s light lamp to lamp."},
		# ---- beat 3: light levels (their own card, #37), the first Wisp (beam only), the ability
		{id = "levels", beat = 3.0, card = true, diagram = "levels", rings = ["C"], title = "Light levels",
			cap = func(_G, _T): return "Light comes in levels. Where you stand decides what happens to the Murk and to your oil."},
		{id = "wisp", beat = 3.0, card = true, title = "A Wisp!",
			enter = func(G, T): T.foe = _first_wisp(G),
			cap = func(G, _T): return _key(G, "Murk, come for your light. Look at it and hold left mouse: your lantern\u2019s beam burns it.", "Murk, come for your light. Turn to face it and hold BEAM: your lantern\u2019s beam burns it."),
			mark = func(G, T): return _foe_mark(G, T, "Burn it")},
		{id = "beam", beat = 3.0,
			enter = func(G, T):
				T.k0 = G.stats.kills
				if _live_foe(G, T) == null: T.foe = _first_wisp(G),
			update = func(G, T): if _live_foe(G, T) == null and not _beam_killed(T.get("foe")): T.foe = _first_wisp(G),   # (gone some other way: it comes back)
			cap = func(G, _T): return _key(G, "Hold left mouse on the Wisp to burn it.", "Hold BEAM on the Wisp to burn it."), hintAfter = 10.0,
			hint = func(G, _T): return _key(G, "Turn until the Wisp is in the middle of the screen, then hold left mouse. Only your beam hurts it.", "Turn until the Wisp is in the middle of the screen, then hold BEAM."),
			mark = func(G, T): return _foe_mark(G, T, "Burn it"),
			done = func(_G, T): return _beam_killed(T.get("foe"))},
		{id = "beamDone", beat = 3.0, card = true, title = "Burned",
			cap = func(_G, _T): return "Your beam burns the Murk, best in Lit and Blazing light. Hold it too long and the lantern overheats: the ring round your crosshair shows the heat."},
		# #37 "while explaining the ability ... bring better attention to the bottom right"; "I never had to press Q"
		{id = "abilityCard", beat = 3.0, card = true, spot = "abil", label = "Q \u00B7 your ability", title = "Your class ability",
			cap = func(G, _T): return _key(G, "Bottom right: your ability. Q fires %s: a patch of Lit light that links the chain while it burns." % _ability_name(G), "Your ability button fires %s: a patch of Lit light that links the chain while it burns." % _ability_name(G))},
		{id = "ability", beat = 3.0, hud = "abil", enter = func(G, T): T.a0 = JS.num(G.player, "abUsed"),
			cap = func(G, _T): return _key(G, "Press Q: %s." % _ability_name(G), "Tap %s." % _ability_name(G).to_upper()),
			hint = func(G, _T): return _key(G, "Press the Q key on your keyboard to use %s." % _ability_name(G), "Tap the %s button, bottom right." % _ability_name(G).to_upper()),
			done = func(G, T): return JS.num(G.player, "abUsed") > T.a0},
		# ---- beat 4: plant (the real lamp count: no free lamps, #37 "I was able to spam an infinite amount of lamps")
		{id = "plantCard", beat = 4.0, card = true, spot = "lamps", label = "Your lamps", title = "Planting lamps",
			cap = func(G, _T): return _key(G, "Bottom right: your lamps (%s). Right-click plants one where you look. A broken post ahead leaves a gap: bridge it." % JS.str(G.player.lamps), "Your lamps (%s): tap LAMP to plant one where you look. A broken post ahead leaves a gap: bridge it." % JS.str(G.player.lamps))},
		{id = "plant", beat = 4.0, hud = "lamps",
			cap = func(G, _T): return _key(G, "Out of lamps! Hold E on one you planted to take it back.", "Out of lamps! Hold USE on one you planted to take it back.") if _out_of_lamps(G) \
				else _key(G, "A broken post. Right-click to plant a lamp on the amber spot.", "A broken post. Tap LAMP on the amber spot."),
			hint = func(G, _T): return _key(G, "Walk to a lamp you planted and hold E: it comes back to you.", "Walk to a lamp you planted and hold USE: it comes back to you.") if _out_of_lamps(G) \
				else _key(G, "Stand a couple of steps from the amber spot, look at it and right-click.", "Stand a couple of steps from the amber spot, look at it and tap LAMP."),
			mark = func(G, _T):
				var n = _nearest_own(G)
				return {x = n.x, z = n.z, y = 3.0, label = "Take it back", kind = "lamp"} if _out_of_lamps(G) and n != null else {x = SPOT.x, z = SPOT.z, y = 0.2, label = "Plant here", kind = "spot"},
			done = func(G, _T): return _planted(G).any(func(l): return JS.truthy(l.get("connected"))),
			onDone = func(G, _T):
				for l in _planted(G): l.frKeep = true},
		{id = "bridge", beat = 4.0, enter = func(G, _T): _unlock(G, ["E"]),
			cap = func(_G, _T): return "Its ring bridges the gap. Relight the lamp past it.", hint = func(_G, _T): return "Walk past your lamp to the marked post and hold E.",
			mark = func(G, _T): return _lamp_mark(G, "E", "Relight"), done = func(G, _T): return _on(G, "E")},
		# v8.16 (#35: "how to get more lamps"); v8.17: the bridging lamp stays put (picking it up stranded the lesson)
		{id = "lampsMore", beat = 4.0, card = true, spot = "lamps", label = "Your lamps", title = "More lamps",
			cap = func(G, _T): return _key(G, "More lamps: hold E on one of yours to take it back, and saved houses give one. Leave this one: it holds the gap.", "More lamps: hold USE on one of yours to take it back, and saved houses give one. Leave this one: it holds the gap.")},
		# ---- beat 5: the Snuffer cuts the chain
		{id = "snuffer", beat = 5.0, enter = func(G, T): T.foe = null; T.cutLamp = _lamp(G, "C"),
			update = func(G, T): _stage_snuffer(G, T, "C"),
			cap = func(G, T): return _snuffer_cap(G, T, "Something stirs by the middle lamp. Turn and watch it.", "A Snuffer! It creeps to a lamp and snuffs it out."),
			hint = func(_G, _T): return "Turn toward the gold marker on the middle lamp and keep it in view.",
			mark = func(G, _T): return _lamp_mark(G, "C", "Watch"),
			done = func(G, _T): return not JS.truthy(_lamp(G, "C").get("lit")),
			onDone = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e)},
		# #37 "I relit it and it didn't count, and I was stuck": the relight counts however and whenever it happens once the
		# lamp has been snuffed (T.cSnuffed latches in _rules), even during the Snuffer step
		{id = "cut", beat = 5.0, enter = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e),
			cap = func(_G, _T): return "Cut off! The lamps past the gap flicker teal: they will die. Relight the middle lamp!",
			hint = func(_G, _T): return "Go back to the dark middle lamp under the marker and hold E.",
			mark = func(G, _T): return _lamp_mark(G, "C", "Relight"),
			done = func(G, T): return JS.truthy(T.cSnuffed) and _on(G, "C")},
		# ---- beat 6: loops
		{id = "loop", beat = 6.0, enter = func(G, _T): _unlock(G, ["F", "G", "H", "I"]),
			cap = func(_G, _T): return "Close a loop: relight the lamps round the block.", hintAfter = 30.0,
			hint = func(_G, _T): return "Follow the marker: relight each lamp round the block until the chain comes back to the middle lamp.",
			mark = func(G, _T):
				for q in ["F", "G", "H", "I", "C"]:
					if not _on(G, q): return _lamp_mark(G, q, "Relight")
				return null,
			# closed: losing the middle lamp C would cut nothing off any more
			done = func(G, _T): return ["F", "G", "H", "I"].all(func(k): return _on(G, k)) and _on(G, "C") and JS.num(_lamp(G, "C"), "cutValue") == 0},
		{id = "strike", beat = 6.0, enter = func(_G, T): T.foe = null,
			update = func(G, T): _stage_snuffer(G, T, "C"),
			cap = func(G, T): return _snuffer_cap(G, T, "Another Snuffer stirs. Go back and watch the middle lamp.", "Another Snuffer, same lamp. Watch the chain."),
			hint = func(_G, _T): return "Walk back to the middle lamp under the marker and look at it.",
			mark = func(G, _T): return _lamp_mark(G, "C", "Watch"),
			done = func(G, _T): return not JS.truthy(_lamp(G, "C").get("lit")),
			onDone = func(G, T):
				var e = _live_foe(G, T)
				if e != null: _vanish(G, e)
				T.loopHeld = _all_lit_connected(_beyond(G))},
		{id = "loopsProtect", beat = 6.0, card = true, title = "Loops protect",
			cap = func(_G, _T): return "The middle lamp went out, and nothing went dark: every lamp past it has a second way home round the loop."},
		# ---- beat 7: the house (locked until now, #37 "I can save the Wren house before closing the loop")
		{id = "house", beat = 7.0, enter = func(G, _T): _house(G).locked = false,
			cap = func(G, T): return _hold_cap(G, T, _key(G, "Dark windows: hold E at the door lantern to save them.", "Dark windows: hold USE at the door lantern to save them."),
				"Keep holding: the ring fills, then the house lights.", _key(G, "Not yet! Hold E until the ring is full.", "Not yet! Hold USE until the ring is full.")),
			hint = func(_G, _T): return "Follow the marker to the house with dark windows and hold E at its door lantern.",
			mark = func(G, _T):
				var h := _house(G)
				return {x = h.lanternX, z = h.lanternZ, y = 2.4, label = "Save", kind = "house"},
			done = func(G, _T): return _house(G).state == "saved"},
		# beat 7 -> 8: the saved house's embers fill the bar exactly (and no sooner)
		# (v8.16: if they were all picked up already, _keep_embers lays fresh ones in the ember step)
		{id = "saved", beat = 7.0, card = true, title = "Saved",
			enter = func(G, T):
				T.barSet = true; G.bar.v = 0.0
				G.bar.need = maxf(GameData.DATA.bar.embers.house, JS.or_(G.get("barEmbers"), []).size()),
			cap = func(_G, _T): return "A saved house gives oil, a lamp, and anchors your chain: its doorstep is a refill station."},
		# ---- beat 8: embers and cards
		{id = "embers", beat = 8.0, hud = "emberbar",
			cap = func(_G, _T): return "Embers! Walk into them to fill the ember bar.", hint = func(_G, _T): return "Walk over the glowing embers by the house.",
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
			hint = func(G, _T): return _key(G, "Stand in the light by the house, then press 1, 2 or 3.", "Stand in the light by the house, then tap a card."),
			done = func(G, T): return JS.num(G.stats, "picks") > T.p0 or JS.or_(G.player.get("offers"), []).size() == 0},
		# ---- beat 9: low oil, and refilling
		{id = "lowOil", beat = 9.0, card = true, gauge = true, pinOil = true, title = "Low oil",
			enter = func(G, _T):
				var P: Dictionary = G.player
				if P.oil > LOW_OIL:
					P.oil = LOW_OIL; G.fx.puff(P.x, 1.2, P.z, 6, 0.8, false, 1.2),
			cap = func(_G, _T): return "Hear the heartbeat? Your oil is low. At 0 oil your lantern gutters out."},
		{id = "down", beat = 9.0, card = true, gauge = true, pinOil = true, title = "Going down",
			cap = func(_G, _T): return "Alone, that ends the run. In co-op you go down: crawl into lamplight, or a friend holds E on you."},
		{id = "station", beat = 9.0,
			cap = func(_G, _T): return "Refill in the warm ring by the saved house.", hint = func(_G, _T): return "Stand inside the warm ring at the saved house\u2019s door until the gauge fills.",
			mark = func(G, _T):
				var s = _station(G)
				return {x = s.x, z = s.z, y = 0.2, label = "Refill", kind = "spot"} if s != null else null,
			done = func(G, _T): return G.player.oil >= 70},
		# ---- beat 10: the surge (its Murk only die to the beam here, #37 "they died after hitting me a couple times")
		{id = "beaconLamp", beat = 10.0, enter = func(G, _T): _unlock(G, ["J", "K"]),
			cap = func(_G, _T): return "Relight the lamp by the beacon square.", hint = func(_G, _T): return "Follow the marker east to the beacon square and hold E at the lamp.",
			mark = func(G, _T): return _lamp_mark(G, "J", "Relight"), done = func(G, _T): return _on(G, "J")},
		{id = "surgeCard", beat = 10.0, card = true, title = "A surge!",
			enter = func(G, T): T.s0 = G.surge.count; T.surgeFoes = null; _start_surge(G),
			cap = func(G, _T): return _key(G, "A wave of Murk rolls in at your furthest lamp (the teal marker). Hold left mouse on each one: only your beam burns them.", "A wave of Murk rolls in at your furthest lamp (the teal marker). Hold BEAM on each one: only your beam burns them."),
			mark = func(G, _T): return _lamp_mark(G, "J", "Defend")},
		{id = "surge", beat = 10.0,
			update = func(G, T):
				var s = G.surge.cur
				if T.get("surgeFoes") == null and s != null and s.foes.size() > 0:
					T.surgeFoes = s.foes.duplicate()
					for e in T.surgeFoes: e.frShield = true,
			cap = func(_G, T):
				var n = _surge_left(T)
				return "A surge! Stand by the teal lamp and get ready." if n == null else "Burn the surge with your beam: %s left." % JS.str(n),
			hint = func(G, _T): return _key(G, "Face a Murk, keep it in the middle of the screen and hold left mouse. Lamplight alone won\u2019t burn these.", "Face a Murk and hold BEAM. Lamplight alone won\u2019t burn these."),
			mark = func(G, T):
				for e in JS.or_(T.get("surgeFoes"), []):
					if not JS.truthy(e.get("dead")): return {x = e.x, z = e.z, y = JS.num(e, "y") + 1.2, label = "Burn it", kind = "foe"}
				return _lamp_mark(G, "J", "Defend"),
			done = func(_G, T): return JS.same(_surge_left(T), 0.0)},
		# ---- beat 11: the beacon (#37 "stay near the lit beacon to finish lighting it and protect it isn't very clear")
		{id = "beaconCard", beat = 11.0, card = true, title = "The beacon", hud = "standbar",
			enter = func(G, _T): G.world.beacon.locked = false,
			cap = func(_G, _T): return "Light the beacon, then stay inside its ring while it fills: %s s here, %s s on a real night. Step out and it stops. Murk will come for it: burn them." % [JS.str(NIGHT.stand.duration), JS.str(GameData.DATA.nights[0].stand.duration)],
			mark = func(G, _T):
				var b: Dictionary = G.world.beacon
				return {x = b.x, z = b.z, y = 3.2, label = "The beacon", kind = "beacon"}},
		{id = "beacon", beat = 11.0,
			cap = func(G, _T): return _key(G, "Light the beacon: hold E at its foot.", "Light the beacon: hold USE at its foot.") if _beacon_ready(G) else "Relight the lamp by the beacon first.",
			hint = func(_G, _T): return "Walk right up to the beacon\u2019s foot under the marker and hold E.",
			mark = func(G, _T):
				var b: Dictionary = G.world.beacon
				return {x = b.x, z = b.z, y = 3.2, label = "Light it", kind = "beacon"} if _beacon_ready(G) else _lamp_mark(G, "J", "Relight"),
			done = func(G, _T): return G.phase == "stand"},
		{id = "stand", beat = 11.0, hud = "standbar",
			cap = func(G, _T):
				var b: Dictionary = G.world.beacon
				var pc := JS.str(GMath.js_round(JS.num(b, "progress") * 100))
				if not JS.truthy(b.get("connected")): return "The beacon is cut off: relight the lamp beside it."
				if not JS.truthy(G.get("inStandRing")): return "Back inside the ring! The beacon only fills while you stand in it (%s%%)." % pc
				return "Stay inside the ring and burn the Murk: the beacon is %s%% lit." % pc,
			hint = func(_G, _T): return "Stay close to the beacon, inside the glowing ring on the ground, until the bar at the top is full.",
			mark = func(G, _T):
				var b: Dictionary = G.world.beacon
				if not JS.truthy(b.get("connected")): return _lamp_mark(G, "J", "Relight")
				if not JS.truthy(G.get("inStandRing")): return {x = b.x, z = b.z, y = 3.2, label = "Into the ring", kind = "beacon"}
				return null,
			done = func(G, _T): return JS.truthy(G.world.beacon.get("lit"))},
	]
	return _steps


static func step_ids() -> Array:
	if _step_ids == null: _step_ids = steps().map(func(s): return s.id)
	return _step_ids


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


# beat 3 (#37: "I didn't have to left click to kill the first wisp"): the first Wisp rises where the player can see it,
# ~6 m ahead, in your lantern's glow (else down the street at WISP_AT), already risen so the paused card shows it, and
# only the beam hurts it (e.frShield, read by rules/enemies/index.gd damage_enemy; never set outside the tutorial)
static func _first_wisp(G: Dictionary) -> Dictionary:
	var P: Dictionary = G.player
	var W: Dictionary = G.world
	var fx := -sin(P.yaw)
	var fz := -cos(P.yaw)
	var at = null
	for d in [6.0, 7.5, 9.0]:
		var c: Array = World.clamp_walkable(W, P.x + fx * d, P.z + fz * d, 0.5)
		if GMath.hypot(c[0] - P.x, c[1] - P.z) > 5 and not Light.segment_blocked(W, P.x, P.z, c[0], c[1]):
			at = c; break
	var xz: Array = at if at != null else WISP_AT
	var e: Dictionary = Enemies.spawn_enemy(G, "wisp", xz[0], xz[1])
	# (y, guttering, mirrored: set by its first update otherwise; the paused card has to show it now)
	e.rise = 1.0; e.frShield = true; e.y = 1.1; e.guttering = false; e.mirrored = false
	return e


# the first link (lamp A to the Hearth): its midpoint, for the callout (from the chain's own links; else straight)
static func _first_link(G: Dictionary) -> Dictionary:
	var A := _lamp(G, "A")
	var Hh: Dictionary = G.world.hearth
	var links = G.chain.get("links") if G.get("chain") != null else null
	for Lk in JS.or_(links, []):
		if not JS.truthy(Lk[2]): continue
		var a: Dictionary = Lk[0]
		var b: Dictionary = Lk[1]
		var other = b if JS.same(a.get("obj"), A) else (a if JS.same(b.get("obj"), A) else null)
		if other != null and (other.get("kind") == "hearth" or JS.truthy(other.get("root"))):
			return {x = (a.x + b.x) / 2, z = (a.z + b.z) / 2, x0 = a.x, z0 = a.z, x1 = b.x, z1 = b.z}
	return {x = (A.x + Hh.x) / 2, z = (A.z + Hh.z) / 2, x0 = A.x, z0 = A.z, x1 = Hh.x, z1 = Hh.z}


# the plant step: the real lamp count (no lamps handed out). Out of lamps with none on the spot: take one back.
static func _out_of_lamps(G: Dictionary) -> bool:
	return G.player.lamps <= 0 and not _planted(G).any(func(l): return JS.truthy(l.get("connected")))
static func _nearest_own(G: Dictionary) -> Variant:
	var P: Dictionary = G.player
	var b = null
	var bd := INF
	for l in G.lamps:
		if not JS.truthy(l.get("lit")) or JS.truthy(l.get("frKeep")) or JS.num(l, "owner") != JS.num(P, "id"): continue
		var d := GMath.hypot(l.x - P.x, l.z - P.z)
		if d < bd:
			bd = d; b = l
	return b


# ------------------------------------------------------------------ lifecycle
# then: where the player goes after it ("run" = night 1 of a fresh run, "title" = back to the title)
static func make_first_round(then := "run") -> Dictionary:
	var walls := []
	for w in WALLS:
		var c: Dictionary = w.duplicate()
		c.len = GMath.hypot(w.x1 - w.x0, w.z1 - w.z0); c.active = true
		walls.append(c)
	return {i = 0.0, stepT = 0.0, t = 0.0, then = then, beat = 1.0, id = steps()[0].id, log = [], cutSeen = false, cSnuffed = false, loopHeld = null, gauge = false, mark = null, done = false,
		card = null, hintOn = false, continues = 0.0, lockHits = 0.0, lockT = -1e9,
		walls = walls, wallHits = 0.0, wallT = -1e9, emberRespawns = 0.0, hud = null}


# after start_night built the authored street: lock every lamp but the first, no embers from relights until beat 8
static func setup_first_round(G: Dictionary) -> void:
	var T: Dictionary = G.fr
	var W: Dictionary = G.world
	W.steadyHearth = true   # the Hearth never burns lower here (rules/chain.gd)
	for l in W.streetLamps:
		l.locked = true; l.barDone = true
	W.beacon.locked = true   # v8.16 (#35: "was able to light the beacon before done with the tutorial"): until its step
	_house(G).locked = true   # v8.17 (#37: "I can save the Wren house before closing the loop"): until its step (rules/player.gd)
	_unlock(G, ["A"])
	G.player.lamps = maxf(G.player.lamps, 2)
	_enter(G, T)


static func _enter(G: Dictionary, T: Dictionary) -> void:
	var s: Dictionary = steps()[int(T.i)]
	T.stepT = 0.0; T.id = s.id; T.beat = s.beat; T.ready = false; T.readyAt = 0.0; T.fill = null; T.lastFill = 0.0; T.hintOn = false
	T.log.append({id = s.id, beat = s.beat, t = JS.fixed(T.t, 2)})
	if s.has("enter"): s.enter.call(G, T)
	_lift_walls(T)


# is the game paused behind an info card? (sim/game.gd sim_step: the world holds still, only the card is live)
static func fr_paused(G: Dictionary) -> bool:
	var T = G.get("fr")
	return T != null and not JS.truthy(T.done) and T.get("card") != null


# the player clicked / tapped / pressed Space or Enter on an info card (play/ui/first_round_ui.gd; QA frContinue).
# force (QA): skip the short guard that stops the click which finished an action from also dismissing the next card.
static func continue_first_round(G: Dictionary, force := false) -> bool:
	var T = G.get("fr")
	if T == null or JS.truthy(T.done): return false
	var S := steps()
	var s = S[int(T.i)] if T.i < S.size() else null
	if s == null or not JS.flag(s, "card") or JS.truthy(T.get("ready")): return false
	if not force and T.stepT < CARD_MIN: return false
	T.ready = true; T.continues += 1
	_advance(G, T)
	_present(G, T)
	return true


# ------------------------------------------------------------------ the walls of Murk (v8.16)
# a wall stands until its lift step has started (lift null: until the end)
static func _lift_walls(T: Dictionary) -> void:
	for w in JS.or_(T.get("walls"), []):
		var k: int = step_ids().find(w.lift) if w.lift != null else -1
		w.active = not JS.truthy(T.done) and (k < 0 or T.i < k)


# where (x, z) sits against an active wall: the wall and the signed distance (negative = the wrong side), or null.
# Only within the wall's span (+ a little, so two walls meeting at a corner leave no gap) and WALL_BAND past it.
static func _wall_at(T: Dictionary, x: float, z: float, keep: float) -> Variant:
	for w in JS.or_(T.get("walls"), []):
		if not w.active: continue
		var ux: float = (w.x1 - w.x0) / w.len
		var uz: float = (w.z1 - w.z0) / w.len
		var s: float = (x - w.x0) * ux + (z - w.z0) * uz
		if s < -0.6 or s > w.len + 0.6: continue
		var d: float = (x - w.x0) * w.nx + (z - w.z0) * w.nz
		if d < keep and d > -WALL_BAND: return {w = w, d = d}
	return null


# is (x, z) on the open side of every wall? (embers that drift must stay where the player can reach them)
static func _open_at(T: Dictionary, x: float, z: float) -> bool: return _wall_at(T, x, z, 0) == null


# the player walked into a wall: back to WALL_KEEP m from it, a gentle shove away, and one short line now and then
static func _keep_behind_walls(G: Dictionary, T: Dictionary, dt: float) -> void:
	var P: Dictionary = G.player
	for k in 2:   # twice: a corner where two walls meet
		var hit = _wall_at(T, P.x, P.z, WALL_KEEP)
		if hit == null: break
		var w: Dictionary = hit.w
		var push: float = WALL_KEEP - hit.d + minf(0.25, dt * 2.5)
		P.x += w.nx * push; P.z += w.nz * push
		if T.t - T.wallT > 0.6: T.wallHits += 1
		if T.t - T.wallT > 3.5:
			G.ui.toast(WALL_LINE, "bad"); G.fx.puff(P.x - w.nx * 1.2, 1.1, P.z - w.nz * 1.2, 6, 1.6, true, 0.6)
		T.wallT = T.t


# #35 ("the ember despawned and I wasn't able to continue"): while the ember step waits, there are always enough embers
# on the ground (near the saved house's warm ring, or the player) to fill the bar.
static func _keep_embers(G: Dictionary, T: Dictionary) -> void:
	if T.id != "embers" or JS.truthy(T.get("ready")) or JS.or_(G.player.get("offers"), []).size() > 0: return
	var B: Dictionary = G.bar
	var left := maxf(0, B.need - B.v)
	# an ember that drifted behind a wall of Murk comes back out
	for e in G.barEmbers:
		if not _open_at(T, e.tx, e.tz):
			e.tx = e.sx; e.tz = e.sz
	if left <= 0 or G.barEmbers.size() >= left: return
	var at = _station(G)
	if at == null: at = {x = G.player.x, z = G.player.z}
	Bar.spawn_bar_embers(G, at.x, at.z, left - G.barEmbers.size(), "tutorial")
	for e in G.barEmbers:
		if not _open_at(T, e.tx, e.tz):
			e.tx = e.sx; e.tz = e.sz
	T.emberRespawns += 1


# dt: game time. frozen: an info card is up and the world holds still (sim/game.gd): only the clock, the card and the
# markers run
static func update_first_round(G: Dictionary, dt: float, frozen := false) -> void:
	var T = G.get("fr")
	if T == null or JS.truthy(T.done): return
	T.t += dt; T.stepT += dt
	if not frozen: _rules(G, T, dt)
	_advance(G, T)
	_present(G, T)


static func _rules(G: Dictionary, T: Dictionary, dt: float) -> void:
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
	# v8.17 (#37): once the Snuffer's beat has begun, the middle lamp going out is remembered, so relighting it counts
	# whenever it happens (even before the "cut" step starts)
	if T.i >= step_ids().find("snuffer") and T.i <= step_ids().find("cut") and not JS.truthy(_lamp(G, "C").get("lit")): T.cSnuffed = true
	# beat 5: the lights past the break really were cut off (shown, not required)
	if T.id == "cut" and not JS.truthy(T.cutSeen) and _beyond(G).any(func(l): return JS.truthy(l.get("lit")) and JS.same(l.get("connected"), false) and JS.num(l, "gutterT") > 0):
		T.cutSeen = true; T.cutAt = JS.fixed(T.t, 2)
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

	_locks(G, T)
	_keep_behind_walls(G, T, dt)
	_keep_embers(G, T)

	var S := steps()
	var s = S[int(T.i)] if T.i < S.size() else null
	if s != null and s.has("update"): s.update.call(G, T)
	T.holdOil = s != null and JS.flag(s, "pinOil")   # (rules/player.gd and stations.gd: no refill while the low-oil lesson is up)
	if T.holdOil and P.oil > LOW_OIL: P.oil = LOW_OIL


# v8.17 (#37): the house, the beacon and the lamp that bridges the gap are locked until their step (rules/player.gd
# offers no interaction for them). Holding E at one says why, now and then.
static func _locks(G: Dictionary, T: Dictionary) -> void:
	var P: Dictionary = G.player
	var inp = G.get("lastInput")
	if inp == null or not JS.truthy(inp.get("use")): return
	var line = null
	var h := _house(G)
	var b: Dictionary = G.world.beacon
	if JS.truthy(h.get("locked")) and h.state == "dark" and GMath.hypot(h.lanternX - P.x, h.lanternZ - P.z) < 3.2:
		line = "Not yet \u2014 close the loop first." if T.i <= step_ids().find("loop") else "Not yet \u2014 watch the middle lamp first."
	elif JS.truthy(b.get("locked")) and GMath.hypot(b.x - P.x, b.z - P.z) - JS.num(b, "r") < 3:
		line = "Not yet \u2014 the beacon is the last lesson."
	elif G.lamps.any(func(l): return JS.truthy(l.get("frKeep")) and JS.truthy(l.get("lit")) and GMath.hypot(l.x - P.x, l.z - P.z) < 2.4) and P.interact.target == null:
		line = "Leave this lamp: it holds the gap in your chain."
	if line == null: return
	if T.t - T.lockT > 3 or line != T.get("lockLine"):
		G.ui.toast(line, "bad")
		if G.audio.has_method("denied"): G.audio.denied()
		T.lockHits += 1
	T.lockT = T.t; T.lockLine = line


# a card moves on when continued; an action once done, after a short tick
static func _advance(G: Dictionary, T: Dictionary) -> void:
	var S := steps()
	var s = S[int(T.i)] if T.i < S.size() else null
	var guard := 0
	while s != null and guard < 6:
		guard += 1
		if not JS.truthy(T.get("ready")) and not JS.flag(s, "card") and s.done.call(G, T):
			T.ready = true; T.readyAt = T.stepT
			if s.has("onDone"): s.onDone.call(G, T)
		if not JS.truthy(T.get("ready")): break
		if not JS.flag(s, "card") and T.stepT - T.readyAt < DONE_TICK: break
		T.i += 1
		s = S[int(T.i)] if T.i < S.size() else null
		if s != null:
			_enter(G, T)
			if s.has("update"): s.update.call(G, T)
			T.holdOil = JS.flag(s, "pinOil")


# what the player sees: the caption (G.ui.sticky) or the card (G.fr.card, drawn by play/ui/first_round_ui.gd), markers, rings
static func _present(G: Dictionary, T: Dictionary) -> void:
	var S := steps()
	var s = S[int(T.i)] if T.i < S.size() else null
	if s == null: return
	var card := JS.flag(s, "card")
	T.gauge = JS.flag(s, "gauge")
	T.hud = s.get("hud")
	if s.has("rings"): _draw_rings(G, s.rings)
	if JS.flag(s, "link"): _draw_link(G)
	T.hintOn = not card and not JS.truthy(T.ready) and s.has("hint") and T.stepT >= float(s.get("hintAfter", HINT_AFTER))
	T.mark = s.mark.call(G, T) if s.has("mark") and not (JS.truthy(T.ready) and not card) else null
	var cap: String = s.hint.call(G, T) if T.hintOn else s.cap.call(G, T)
	if card:
		T.cap = cap
		T.card = {id = s.id, title = s.get("title", ""), text = cap, spot = s.get("spot"), label = s.get("label", ""), diagram = s.get("diagram"),
			side = not s.has("spot") and not s.has("diagram") and (s.has("mark") or s.has("rings")), rows = _level_rows() if s.get("diagram") == "levels" else null}
		G.ui.sticky = null
	else:
		T.card = null
		T.cap = "\u2714 " + cap if JS.truthy(T.ready) else cap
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


# v8.16 the rings step: each named lamp's ring of light traced on the ground, breathing (visual only, through G.fx)
static func _draw_rings(G: Dictionary, ks: Array) -> void:
	var t: float = G.time
	var p := 0.5 + 0.5 * sin(t * 3)
	var lr := JS.num(G.stats0, "lampRadius") if JS.truthy(G.get("stats0")) else 0.0
	var R: float = GameData.DATA.streetLamps.dimRadius * (lr if lr != 0 else 1.0)
	for k in ks:
		var l := _lamp(G, k)
		if not JS.truthy(l.get("lit")): continue
		G.fx.groundArc(l.x, l.z, R, t * 0.3, PI, 0.24, 1, 0.93, 0.7, 0.6 + 0.4 * p, 56, 0.1)


# v8.17 the first link (#37): the link from lamp A to the Hearth, traced brighter with dashes running home (visual only)
static func _draw_link(G: Dictionary) -> void:
	var k := _first_link(G)
	var t: float = G.time
	G.fx.dashLine(k.x0, 0.12, k.z0, k.x1, 0.12, k.z1, 0.3, 1, 0.86, 0.45, 0.95, 0.7, -t * 3, true)


# the beacon stand is done (rules/run.gd _finish_stand): "You're ready"
static func finish_first_round(G: Dictionary) -> void:
	var T = G.get("fr")
	if T == null: return
	T.done = true; T.mark = null; T.gauge = false; T.hud = null; T.card = null
	_lift_walls(T)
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
	var sf = T.get("surgeFoes")
	return {beat = T.beat, id = T.id, step = T.i, steps = steps().size(), caption = T.get("cap"), t = JS.fixed(T.t, 2), stepT = JS.fixed(T.stepT, 2),
		mark = T.mark.duplicate() if T.mark != null else null, gauge = T.gauge, ready = JS.truthy(T.get("ready")), card = T.card.duplicate() if T.get("card") != null else null,
		paused = fr_paused(G), hintOn = JS.truthy(T.get("hintOn")), continues = T.continues, cSnuffed = JS.truthy(T.get("cSnuffed")), lockHits = T.lockHits,
		surgeKills = sf.map(func(e): return JS.or_(e.get("killedBy"), "gone") if JS.truthy(e.get("dead")) else null) if sf != null else null,
		houseLocked = JS.truthy(h.get("locked")), fill = T.get("fill"), cutSeen = T.cutSeen, cutAt = T.get("cutAt"), loopHeld = T.loopHeld, done = T.done, then = T.then,
		hud = T.get("hud"), walls = T.walls.map(func(w): return {id = w.id, active = w.active, lift = w.lift}), wallHits = T.wallHits, emberRespawns = T.emberRespawns,
		beaconLocked = JS.truthy(G.world.beacon.get("locked")),
		log = T.log.map(func(e): return e.duplicate()), lamps = lamps, spot = SPOT.duplicate(), station = _station(G),
		house = {x = h.x, z = h.z, lanternX = h.lanternX, lanternZ = h.lanternZ, state = h.state, anchor = JS.flag(h, "anchor")}}


# QA (v8.16 tests): jump straight to a step (its enter runs; the steps before it are not played)
static func first_round_goto(G: Dictionary, id: String) -> bool:
	var T = G.get("fr")
	var k: int = step_ids().find(id)
	if T == null or JS.truthy(T.done) or k < 0: return false
	T.i = float(k); T.ready = false
	_enter(G, T)
	_present(G, T)
	return true
