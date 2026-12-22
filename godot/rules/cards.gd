class_name Cards
extends RefCounted
## rules/cards.js (v8.2): cards, classes, the Ember Bar's dealing. Every number lives in DATA.cards / DATA.classes /
## DATA.bar. Line for line with the web build (tests/test_econ.gd).
##  - A player's cards are a list of ids; an id listed n times is that card at level n (1-3).
##  - YOU cards change only their owner (their lantern, their lamps); TEAM cards change the world for everyone, so their
##    numbers are folded into every player's stats (computeAllStats in run.js) or read with tlv().
##  - Dealing (host): each player gets cards from their class pool + the 'any' pool, weighted toward cards they own,
##    never a card in another player's waiting offer, never an 'any' card another player owns.

## id -> card (the DATA.cards dictionaries themselves)
static var CARD: Dictionary
## lamp type -> the card behind it: 'hearth' -> 'hearth_lamp' ...
static var LAMP_CARD: Dictionary


static func _static_init() -> void:
	CARD = {}
	for c in GameData.DATA.cards:
		CARD[c.id] = c
	LAMP_CARD = {}
	for c in GameData.DATA.cards:
		if c.kind == "lamp":
			LAMP_CARD[c.lamp] = c.id


static func card(id) -> Variant:
	return CARD.get(id)


static func lv_in(list, id) -> float:
	var n := 0.0
	for x in JS.or_(list, []):
		if JS.same(x, id):
			n += 1
	return n


static func lv(P, id) -> float:
	return lv_in(P.get("cards"), id) if JS.truthy(P) else 0.0


static func _players(G: Dictionary) -> Array:
	return G.players if JS.truthy(G.get("players")) else [G.player]


## TEAM card level: the best level anyone holds (only one player can own a class card anyway)
static func tlv(G: Dictionary, id) -> float:
	var m := 0.0
	for P in _players(G):
		m = maxf(m, lv(P, id))
	return m


## a card's number at a level (level 0 = not owned -> null)
static func num(id, key, level) -> Variant:
	var c = CARD.get(id)
	if not JS.truthy(c) or not JS.truthy(level):
		return null
	var a = c.L.get(key)
	return a[int(minf(3, level)) - 1] if JS.truthy(a) else null


static func tnum(G: Dictionary, id, key) -> Variant:
	return num(id, key, tlv(G, id))


static func pnum(P, id, key) -> Variant:
	return num(id, key, lv(P, id))


static func class_of(P) -> Dictionary:
	var D: Dictionary = GameData.DATA
	var k = JS.or_(P.get("cls") if JS.truthy(P) else P, D.defaultClass)
	return JS.or_(D.classes.get(k), D.classes[D.defaultClass])


static func start_cards(cls) -> Array:
	var D: Dictionary = GameData.DATA
	var C: Dictionary = JS.or_(D.classes.get(cls), D.classes[D.defaultClass])
	var base = null
	for c in D.cards:
		if JS.flag(c, "base") and JS.same(c.cls, cls):
			base = c
			break
	return [C.start, base.id]


## lamp types a player can plant: their class's base lamp, plus the alt lamp once they hold its card
static func lamp_types(P) -> Array:
	var C := class_of(P)
	var out: Array = [C.lamp]
	var alt = null
	for c in GameData.DATA.cards:
		if c.kind == "lamp" and not JS.flag(c, "base") and JS.same(c.cls, P.get("cls")):
			alt = c
			break
	if alt != null and lv(P, alt.id) > 0:
		out.append(alt.lamp)
	return out


## the level of a planted lamp = its owner's level of that lamp card (1 if unknown, e.g. a QA-planted plain lamp)
static func lamp_lv(G: Dictionary, lamp: Dictionary) -> float:
	var id = LAMP_CARD.get(lamp.get("type"))
	if not JS.truthy(id):
		return 1.0
	var O = null
	var owner = JS.or_(lamp.get("owner"), 0.0)
	for Q in JS.or_(G.get("players"), []):
		if JS.same(Q.get("id"), owner):
			O = Q
			break
	O = JS.or_(O, G.player)
	return maxf(1, lv(O, id))


## ability slots: [slot 1 = the class's starting ability, slot 2 = the other ability held (or null)]
static func ability_slots(P) -> Array:
	var C := class_of(P)
	var other = null
	for c in GameData.DATA.cards:
		if c.kind == "ability" and JS.same(c.cls, P.get("cls")) and not JS.flag(c, "start") and lv(P, c.id) > 0:
			other = c
			break
	return [C.start, other.id if other != null else null]


# ------------------------------------------------------------------ stats
static func base_stats() -> Dictionary:
	var D: Dictionary = GameData.DATA
	var p: Dictionary = D.player
	var b: Dictionary = D.beam
	return {
		glowMinRadius = p.glowMinRadius, glowMaxRadius = p.glowMaxRadius, maxOil = p.maxOil,
		oilDrainDark = p.oilDrainDark, oilDrainCutOff = p.oilDrainCutOff,
		moveSpeed = p.moveSpeed, sprintSpeed = p.sprintSpeed, interactSpeed = 1.0, relightSpeed = 1.0, relightCost = D.streetLamps.relightCost,
		beamDps = b.dps, beamHeat = b.heatPerSecond, beamCool = b.coolPerSecond, beamRange = b.range,
		beamHalfAngle = b.halfAngleDeg * PI / 180.0, beamPush = b.push, beamSlow = b.slow, critMult = b.critMult,
		burstRadius = b.burstRadius, burstDamage = b.burstDamage, trickleCap = p.oilTrickleCap,
		maxLamps = D.lamps.maxCharges, lampRadius = 1.0, houseLamps = 0.0, houseRadius = 1.0,
		# v8.7 Tinkerer "Handy" (class bonus set): relitCost null = same as relightCost
		relitCost = null, relitSpeed = 1.0, restoreCost = D.streetLamps.restoreCost, pickupHold = D.lamps.pickup.hold, pickupMurk = D.lamps.pickup.murkRange,
		# TEAM numbers (the same for everyone)
		linkBonus = 0.0, gutterExtra = 0.0, stationHold = 1.0, stationRecover = 1.0, teamHouseLamps = 0.0,
	}


## cards: this player's list; cls: their class; team: { id: level } of TEAM cards held by anyone; solo: one player.
## cls null = the JS default (DATA.defaultClass): GDScript has no undefined.
static func compute_stats(cards = [], cls = null, team = null, solo = true) -> Dictionary:
	if cls == null:
		cls = GameData.DATA.defaultClass
	var s := base_stats()
	var C = GameData.DATA.classes.get(cls)
	if JS.truthy(C) and JS.truthy(C.get("bonus")):
		var add: Dictionary = JS.or_(C.bonus.get("add"), {})
		for k in add: s[k] += add[k]
		var mul: Dictionary = JS.or_(C.bonus.get("mul"), {})
		for k in mul: s[k] *= mul[k]
		var set_: Dictionary = JS.or_(C.bonus.get("set"), {})
		for k in set_: s[k] = set_[k]
	var L := func(id, k): return num(id, k, lv_in(cards, id))
	var T := func(id, k): return num(id, k, JS.num(team, id) if JS.truthy(team) else lv_in(cards, id))
	var v
	v = L.call("wide_glass", "ring")
	if JS.truthy(v): s.glowMaxRadius *= v; s.glowMinRadius *= v
	v = L.call("searing", "dmg")
	if JS.truthy(v): s.beamDps *= v
	v = L.call("searing", "range")
	if JS.truthy(v): s.beamRange *= v
	v = L.call("cold_brass", "longer")
	if JS.truthy(v): s.beamHeat /= v
	v = L.call("chain_flash", "size")
	if JS.truthy(v): s.burstRadius *= v; s.burstDamage *= v
	v = L.call("lamp_crate", "lamps")
	if JS.truthy(v): s.maxLamps += v
	v = L.call("tithe_wick", "cost")
	if v != null: s.relightCost = v
	v = L.call("tithe_wick", "speed")
	if JS.truthy(v): s.relightSpeed *= v
	# v8.7 'any' cards
	v = L.call("fleet_boots", "sprint")
	if JS.truthy(v): s.sprintSpeed *= v
	v = L.call("oilskin", "oilmax")
	if JS.truthy(v): s.maxOil += v
	v = L.call("wide_lens", "cone")
	if JS.truthy(v): s.beamHalfAngle *= v
	if JS.truthy(solo):
		v = L.call("lifeline", "soloCap")
		if JS.truthy(v): s.trickleCap = maxf(s.trickleCap, v)
	# TEAM
	v = T.call("household", "radius")
	if JS.truthy(v): s.houseRadius *= v
	v = T.call("household", "lamps")
	if JS.truthy(v): s.teamHouseLamps = v
	v = T.call("long_thread", "link")
	if JS.truthy(v): s.linkBonus = v
	v = T.call("ember_keeper", "extra")
	if JS.truthy(v): s.gutterExtra = v
	v = T.call("wellspring", "hold")
	if JS.truthy(v): s.stationHold = v
	v = T.call("wellspring", "recover")
	if JS.truthy(v): s.stationRecover = v
	return s


# ------------------------------------------------------------------ dealing (host)
## Is card c offerable to P right now? Returns false, or { swap: oldAbilityId|null }.
static func offerable(G: Dictionary, P: Dictionary, c: Dictionary) -> Variant:
	if not JS.same(c.cls, P.get("cls")) and c.cls != "any":
		return false
	var l := lv(P, c.id)
	if l >= 3:
		return false
	if c.cls == "any":
		for O in G.players:
			if not JS.same(O, P) and lv(O, c.id) > 0:
				return false   # claimed by a teammate
	if c.kind == "ability" and not JS.flag(c, "start") and l == 0:
		var s2 = ability_slots(P)[1]
		if JS.truthy(s2) and not JS.same(s2, c.id):
			return {swap = s2}
	return {swap = null}


## Deal n distinct cards to P (avoiding every card in anyone's waiting offers, and `avoid`). opts.dawn: rare weight by
## houses saved.
static func deal_cards(G: Dictionary, P: Dictionary, n, opts := {}) -> Array:
	var B: Dictionary = GameData.DATA.bar
	var D: Dictionary = GameData.DATA.dawn
	var blocked := {}
	for id in JS.or_(opts.get("avoid"), []):
		blocked[id] = true
	for O in G.players:
		for of in JS.or_(O.get("offers"), []):
			for id in of.cards:
				blocked[id] = true
	for O in G.players:
		if not JS.same(O, P) and JS.truthy(O.get("draft")):
			for c in O.draft:
				blocked[JS.or_(c.get("id") if c is Dictionary else null, c)] = true
	var pool: Array = []
	for c in GameData.DATA.cards:
		if blocked.has(c.id):
			continue
		var ok = offerable(G, P, c)
		if not JS.truthy(ok):
			continue
		var owned := lv(P, c.id) > 0
		var w: float = B.ownedWeight if owned else 1.0
		if JS.flag(c, "rare") and not owned:
			w *= (D.rareWeightBase + D.rareWeightPerSavedShare * JS.num(opts, "share")) if JS.truthy(opts.get("dawn")) else B.rareWeight
		if JS.truthy(ok.swap):
			w *= 0.6
		pool.append({c = c, w = w})
	G.dealN = JS.num(G, "dealN") + 1
	var rng := Rng.new(GMath.hash_seed([G.seed, "deal", G.night, G.dealN, JS.or_(P.get("id"), 0.0)]))
	var out: Array = []
	while out.size() < n and pool.size() > 0:
		var tot := 0.0
		for p in pool:
			tot += p.w
		var r := rng.next() * tot
		var i := 0
		while i < pool.size() - 1:
			r -= pool[i].w
			if r <= 0:
				break
			i += 1
		out.append(pool[i].c)
		pool.remove_at(i)
	if JS.truthy(opts.get("guaranteeRare")) and not out.any(func(c): return JS.flag(c, "rare")):
		var rares: Array = pool.filter(func(p): return JS.flag(p.c, "rare")).map(func(p): return p.c)
		if rares.size() > 0 and out.size() > 0:
			out[out.size() - 1] = rares[int(floor(rng.next() * rares.size()))]
	return out


## Take a card: level it up, unlock a lamp, or swap an ability (the new one takes the old one's level).
static func apply_card(P: Dictionary, c: Dictionary) -> Dictionary:
	var ok := {swap = null}
	if c.kind == "ability" and not JS.flag(c, "start") and lv(P, c.id) == 0:
		var s2 = ability_slots(P)[1]
		if JS.truthy(s2) and not JS.same(s2, c.id):
			ok.swap = s2
	if JS.truthy(ok.swap):
		var n := lv(P, ok.swap)
		var cards: Array = P.cards
		for i in range(cards.size() - 1, -1, -1):
			if JS.same(cards[i], ok.swap):
				cards.remove_at(i)   # in place: G.cards aliases it
		for i in int(maxf(1, n)):
			cards.append(c.id)
	else:
		P.cards.append(c.id)
	if c.kind == "lamp" and not JS.flag(c, "base") and lv(P, c.id) == 1:
		P.lampType = c.lamp
	return {level = lv(P, c.id), swapped = ok.swap}


## v8.7 every snuff slowdown together (Brass Collars; level 3 also houses), capped at DATA.abilities.snuffSlowCap
static func snuff_slow(G: Dictionary, kind = "lamp") -> float:
	var l := tlv(G, "brass_collars")
	var m := 1.0
	if l != 0 and (kind != "house" or l >= 3):
		m *= num("brass_collars", "slow", l)
	return minf(GameData.DATA.abilities.snuffSlowCap, m)


## the bar: embers needed for the next pick
static func bar_need(G: Dictionary) -> float:
	var B: Dictionary = GameData.DATA.bar
	var n := _players(G).size()
	return GMath.js_round((B.need + B.grow * JS.num(G, "barPicks")) * (1 + B.perPlayer * (n - 1)))
