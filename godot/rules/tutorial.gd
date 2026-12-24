class_name Tutorial
extends RefCounted
## rules/tutorial.js: the night 1 tutorial (G.tut): the taught steps in order, each with its hint text (shown through
## G.ui.sticky) and a done() check, plus what it holds back (spawns, the first surge) and the taught Snuffer cut.
## Driven by rules/run. Line for line with the web build. Step callables take (G, T) (JS ignores the extra argument).

## Steps run in order; each has a hint (repeats until done) and a done() check. Done steps are skipped instantly.
## Reclaim order: leave the Hearth -> oil drains in the dark -> relight a lamp that touches your light (the chain) ->
## burn the first Murk -> plant a lamp to bridge a gap -> save a house -> the first surge -> the beacon.
static var STEPS: Array
## generic first-run hints the tutorial replaces (marked shown when it finishes, so they never double up)
const TUT_COVERS := ["move", "relight", "beam", "plant", "blazing", "house", "beaconNear"]


static func _touch(G: Dictionary) -> bool:
	return JS.truthy(G.input.isTouch)


static func _key(G: Dictionary, desk: String, tch: String) -> String:
	return tch if _touch(G) else desk


static func _off(G: Dictionary) -> bool:
	return G.phase != "walk"


static func _linked_lights(G: Dictionary) -> int:
	return G.chain.nodes.filter(func(n): return JS.truthy(n.get("connected")) and (n.kind == "street" or n.kind == "lamp")).size()


static func _static_init() -> void:
	STEPS = [
		{id = "leave", text = func(G, T): return _key(G, "This is the HEARTH, the last light in the city. WASD to walk, mouse to look, Space to jump: walk out into the dark.", "This is the HEARTH, the last light. Left thumb to walk, drag right to look, JUMP hops: walk out into the dark."),
			done = func(G, T): return JS.flag(G.player, "inMurk") or _off(G)},
		{id = "oil", text = func(G, T): return "Out here your oil DRAINS: watch the gauge by your lantern and the ring round your feet shrink. Oil is your health. Light only HOLDS it: the Hearth\u2019s ring refills it.",
			done = func(G, T): return T.stepT > 6 or G.player.oil < G.stats0.maxOil * 0.85 or _off(G)},
		{id = "relight", text = func(G, T): return _key(G, "Hold E at a dead street lamp near the light. Relighting costs %s oil. If its ring touches the Hearth\u2019s ring it joins the CHAIN: it burns steady and stops your oil draining." % JS.str(Player.relight_cost(G)), "Hold USE at a dead street lamp near the light. Relighting costs %s oil. If its ring touches the Hearth\u2019s ring it joins the CHAIN: it burns steady and stops your oil draining." % JS.str(Player.relight_cost(G))),
			done = func(G, T): return G.world.streetLamps.any(func(l): return JS.truthy(l.get("lit")) and JS.truthy(l.get("connected"))) or _off(G)},
		{id = "beam", text = func(G, T): return _key(G, "Murk! Hold LEFT MOUSE to burn it with your lantern beam.", "Murk! Hold BEAM to burn it with your lantern beam."),
			done = func(G, T): return JS.num(G.stats, "kills") > 0 or _off(G)},
		{id = "ability", text = func(G, T):
			var a: Dictionary = Cards.CARD[Cards.ability_slots(G.player)[0]]
			return _key(G, "Your class ability: Q uses %s. %s A second ability goes on F once you pick one." % [a.name, a.text], "Your class ability: the %s button. %s" % [a.name.to_upper(), a.text]),
			done = func(G, T): return JS.num(G.player, "abUsed") > 0 or T.stepT > 25 or _off(G)},
		{id = "plant", text = func(G, T): return _key(G, "Some lamp posts are broken: gaps in the chain. RIGHT CLICK plants a lamp (you carry %s). Plant where the ring at your feet turns AMBER: it links to the chain." % JS.str(G.player.lamps), "Some lamp posts are broken: gaps in the chain. LAMP plants a lamp (you carry %s). Plant where the ring turns AMBER: it links to the chain." % JS.str(G.player.lamps)),
			done = func(G, T): return G.lamps.any(func(l): return JS.truthy(l.get("connected"))) or G.player.lamps <= 0 or _off(G)},
		{id = "grow", text = func(G, T): return "Push the chain out along a street: relight lamps one after another (%s of 4 linked). Each costs %s oil; lit chain only trickles oil back to half." % [JS.str(float(_linked_lights(G))), JS.str(Player.relight_cost(G))],
			done = func(G, T): return _linked_lights(G) >= 4 or _off(G)},
		{id = "embers", text = func(G, T): return "Taking ground back for the first time shakes loose EMBERS: little sparks that drift into the dark. Walk into them to fill the EMBER BAR (top). A full bar deals you cards (%s of %s)." % [JS.str(GMath.js_round(G.bar.v if JS.truthy(G.get("bar")) else 0.0)), JS.str(G.bar.need) if JS.truthy(G.get("bar")) else "?"],
			done = func(G, T): return JS.num(G, "barPicks") > 0 or (JS.truthy(G.player.get("offers")) and G.player.offers.size() > 0) or T.stepT > 60 or _off(G)},
		{id = "cards", text = func(G, T): return _key(G, "Cards! Stand in connected light and press 1, 2 or 3 to take one. It lasts the whole run. YOU cards change you; TEAM cards change the street.", "Cards! Stand in connected light and tap one to take it. It lasts the whole run."),
			done = func(G, T): return not (JS.truthy(G.player.get("offers")) and G.player.offers.size() > 0) or T.stepT > 45 or _off(G)},
		{id = "station", text = func(G, T): return "Light HOLDS your oil but only trickles it back to half. To refill, stand inside the ring round the HEARTH: a STATION. The ring shows how much its reservoir holds.",
			done = func(G, T): return JS.num(G.stats, "stationRefills") > 0 or T.stepT > 30 or _off(G)},
		{id = "cut", text = func(G, T): return GameData.DATA.guide.tutCut if JS.flag(T, "cutDone") else "A SNUFFER! It puts out the lamp whose loss cuts off the most of your chain (teal tether). Watch what happens.",
			done = func(G, T): return JS.flag(T, "cutSkip") or _off(G) or (JS.flag(T, "cutDone") and JS.same(G.chain.get("cutCount"), 0.0) and T.stepT > 3) or T.stepT > 45},
		{id = "loop", text = func(G, T): return "LOOPS PROTECT. A light with two ways home can\u2019t be cut off by one break: solid bright links are looped, thin flickering ones are a single thread. Close a loop round a block (%s lights looped)." % JS.str(G.chain.get("looped")),
			done = func(G, T): return JS.num(G.chain, "looped") >= 4 or T.stepT > 30 or _off(G)},
		{id = "house", text = func(G, T): return _key(G, "Dark windows (\u25C7 on the map): hold E at the door lantern. A saved house = +50 oil, +1 lamp, and once your chain reaches it, an ANCHOR: a second Hearth and a refill station tonight.", "Dark windows (\u25C7 on the map): hold USE at the door lantern. A saved house = +50 oil, +1 lamp, and once your chain reaches it, an ANCHOR: a second Hearth and a refill station."),
			done = func(G, T): return JS.num(G.stats, "saved") > 0 or _off(G)},
		{id = "surge", text = func(G, T): return "A SURGE is coming (teal marker at the screen edge). The lamp it will hit is ringed in teal: get there, burn them, or relight what they snuff.",
			done = func(G, T): return JS.flag(T, "surgeDone") or _off(G)},
		{id = "beacon", text = func(G, T): return _key(G, "Push your chain to the beacon (\u2737 on the map). It only fills while connected: hold E to light it, then hold its ring ~30 s. That ends the night.", "Push your chain to the beacon (\u2737 on the map). It only fills while connected: hold USE, then hold its ring ~30 s."),
			done = func(G, T): return _off(G)},
	]


static func start_tutorial(G: Dictionary) -> void:
	G.tut = null
	if G.night != 0 or JS.truthy(G.get("coop")): return   # co-op never plays the taught street
	if G.get("fr") != null or Flags.flag("firstRound"): return   # v8.10: the First Round tutorial replaces it (flag firstRound)
	var want = G.get("tutorialInTest") if JS.truthy(G.get("testMode")) else not G.ui.hintShown.has("tutorialDone")
	if not JS.truthy(want): return
	G.tut = {i = 0.0, stepT = 0.0, t = 0.0, pressure = false, foeT = 0.0, surgeOk = false, surgeDone = false, cur = "leave"}


## true while night 1's normal spawning is held back
static func tutorial_holds(G: Dictionary) -> bool:
	return JS.truthy(G.get("tut")) and not JS.truthy(G.tut.pressure)


static func _step(i: float) -> Variant:
	return STEPS[int(i)] if i < STEPS.size() else null


static func update_tutorial(G: Dictionary, dt: float, spawn_first = null, spawn_cutter = null) -> void:
	var T = G.get("tut")
	if not JS.truthy(T) or G.night != 0: return
	T.t += dt; T.stepT += dt
	var H: float = GameData.DATA.guide.tutorialMaxHold
	# roaming Murk wait until the player has relit, burned and planted (or tutorialMaxHold s pass)
	if not JS.truthy(T.pressure) and ((JS.num(G.stats, "lampsRelit") > 0 and JS.num(G.stats, "kills") > 0 and JS.num(G.stats, "lampsPlanted") > 0) or T.t > H): T.pressure = true
	var s = _step(T.i)
	while s != null and s.done.call(G, T):
		G.ui.hintShown["tut:" + s.id] = true
		T.i += 1; T.stepT = 0.0; s = _step(T.i)
		# the first surge comes when it is taught
		if s != null and s.id == "surge":
			T.surgeOk = true; G.surge.force(G)
		# the taught cut: a Snuffer rises beside a middle link (the lamp whose loss cuts off the most) and snuffs it
		if s != null and s.id == "cut":
			var cands: Array = G.chain.nodes.filter(func(n): return JS.truthy(n.get("connected")) and (n.kind == "street" or n.kind == "lamp") and JS.num(n.obj, "cutValue") > 0)
			JS.sort(cands, func(a, b): return JS.num(b.obj, "cutValue") - JS.num(a.obj, "cutValue"))
			var mid = cands[0] if cands.size() > 0 else null
			if mid != null and JS.truthy(spawn_cutter):
				T.cutter = spawn_cutter.call(mid.obj); T.cutLamp = mid.obj
			else: T.cutSkip = true
	if s == null:
		end_tutorial(G); return
	if s.id == "cut" and not JS.flag(T, "cutDone") and JS.truthy(T.get("cutLamp")) and (JS.same(T.cutLamp.get("lit"), false) or (JS.same(T.cutLamp.get("kind"), "planted") and not JS.has(G.lamps, T.cutLamp))): T.cutDone = true
	if s.id == "cut" and JS.flag(T, "cutDone") and not JS.flag(T, "cutCaptioned"):
		T.cutCaptioned = true; G.ui.caption(GameData.DATA.guide.tutCut, "tut:cutCaption")
	if not JS.truthy(T.surgeOk) and T.t > H + 90: T.surgeOk = true
	T.cur = s.id
	# the first enemy only appears after the first relight; keep one around until the player has burned one
	if s.id == "beam" and not JS.truthy(T.pressure):
		var alive: bool = G.enemies.any(func(e): return not JS.truthy(e.get("dead")))
		if not alive:
			T.foeT -= dt
			if T.foeT <= 0:
				T.foeT = 4.0; spawn_first.call()
	G.ui.sticky = s.text.call(G, T)


static func end_tutorial(G: Dictionary) -> void:
	if not JS.truthy(G.get("tut")): return
	G.tut = null; G.ui.sticky = null
	for k in TUT_COVERS: G.ui.hintShown[k] = true
	G.ui.hintShown["tutorialDone"] = true
	G.ui.persist()
