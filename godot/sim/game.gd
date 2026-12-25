class_name Game
extends RefCounted
## The headless game: main.js's G and simStep glue (solo host) over the rules, plus the QA calls the balance bot makes
## (qa.js: window.__game). Mirrors godot/tools/sim.mjs line for line; tests/test_run.gd replays a recorded bot run
## through replay() and compares G with the web build's snapshots.

const STEP := 1.0 / 60.0
const PLAYING := ["walk", "stand", "boss", "bossIntro", "dawnT", "snuffed", "frDone"]
const ACT := ["walk", "stand", "boss", "bossIntro"]

var G: Dictionary


func _init() -> void:
	var DATA: Dictionary = GameData.DATA
	G = {
		data = DATA,
		phase = "title", phaseT = 0.0, paused = false, time = 0.0, fps = 60.0, god = false,
		seed = 1.0, night = 0.0, testMode = false,
		lights = [], beam = {on = false, ox = 0.0, oz = 0.0, dx = 0.0, dz = 1.0, range = 15.0, cos = 0.96},
		lamps = [], enemies = [], pendingBursts = [], pickups = [], cards = [], unlockedLamps = ["lamp"],
		world = null, player = Player.make_player(), stats0 = Cards.compute_stats([]), chain = Chain.make_chain(),
		stats = {saved = 0.0, lost = 0.0, kills = 0.0, bursts = 0.0, crits = 0.0, overheats = 0.0, lampsRelit = 0.0, lampsPlanted = 0.0, damageTaken = 0.0, time = 0.0},
		nightStats = {saved = 0.0, lost = 0.0, houses = 0.0, time = 0.0},
		lightLevelAtPlayer = 0.0, forceInput = null,
	}
	G.listeners = {}
	G.on = func(name, fn):
		if not G.listeners.has(name): G.listeners[name] = []
		G.listeners[name].append(fn)
	G.emit = func(name, data):
		for fn in G.listeners.get(name, []): fn.call(data)
	G.players = [G.player]
	G.local = G.player
	G.player.beam.P = G.player
	G.beam = G.player.beam
	G.player.cards = G.cards
	G.player.unlocked = G.unlockedLamps
	G.player.stats0 = G.stats0
	G.fx = Sinks.Fx.new()
	G.worldView = Sinks.WorldView.new()
	G.surge = Surges.new()
	G.surgeView = Sinks.SurgeView.new()
	G.view = Sinks.View.new()
	G.input = Sinks.InputState.new()
	G.ui = Sinks.UI.new()
	G.audio = Sinks.Audio.new()
	G.audioOut = G.audio
	G.damageEnemy = func(e, a, s = null): return Enemies.damage_enemy(G, e, a, s)
	G.hurtPlayer = func(a, x = null, z = null, s = null, P = null): return Player.hurt_player(G, a, x, z, s, P)
	G.spawnNear = func(t, x, z): return Enemies.spawn_enemy(G, t, x, z)
	G.startStand = func(): Run.start_stand(G)
	G.onSnuffed = func(P = null):
		if P == null: P = G.player
		if JS.truthy(G.get("coop")):   # co-op: you go down (GUTTERING), the team plays on (sim/coop.gd)
			G.coopDown.call(P)
			return
		if G.get("fr") != null:   # the First Round tutorial can't snuff you (its oil floor)
			P.oil = maxf(P.oil, 10); return
		if not P.alive or not (G.phase in ["walk", "stand", "boss", "bossIntro"]): return
		G.stats.downs = JS.num(G.stats, "downs") + 1
		P.alive = false; P.oil = 0.0; P.glowR = 0.0; P.litR = 0.0; P.beamOn = false
		G.phase = "snuffed"; G.phaseT = 0.0
	G.onDawn = func():
		if JS.truthy(G.get("coop")): G.coopDawn.call()   # everyone drafts their own card (sim/coop.gd)
		else: G.draft = Run.draft_choices(G)
	G.onEnd = func(won = null): Meta.finish_run(G, won)   # main.js onEnd -> ui.showEnd -> Meta.finishRun (tallies the last night)
	G.withCtx = func(P, fn):
		if G.players.size() < 2 or P == G.local: return fn.call()
		var prev = G.get("ctxP")
		G.ctxP = P; Coop.set_ctx(G, P)
		var r = fn.call()
		if prev != null:
			G.ctxP = prev; Coop.set_ctx(G, prev)
		else: Coop.end_ctx(G)
		return r
	G.freeFlash = func(P): return Classes.free_flash(G, P)
	G.hudPick = func(i):
		if JS.truthy(G.get("pickPause")): Bar.pick_offer(G, G.player, i, true)
	G.onCardTaken = func(_P = null, _c = null, _r = null):
		if JS.truthy(G.get("pickPause")): G.pickPause = null


func _pick_card(card: Dictionary) -> void:
	if G.phase != "dawn": return
	Run.take_card(G, card)
	G.draft = null
	Run.start_night(G, G.night + 1)
	G.paused = false


## main.js simStep, solo host, without the view calls (drawLinks, drawTinker: view only; updateGuide: UI only)
func sim_step(dt: float, first: bool) -> void:
	var inp: Dictionary = G.input.consume(first)
	var F = G.get("forceInput")
	if F != null:
		inp = JS.spread(inp, F)
		inp.lookX = JS.or_(F.get("lookX"), 0.0) if first else 0.0
		inp.lookY = JS.or_(F.get("lookY"), 0.0) if first else 0.0
		inp.plantPressed = first and JS.truthy(F.get("plantPressed"))
		inp.cyclePressed = false
		if JS.truthy(F.get("plantPressed")) and first: F.plantPressed = false
		inp.jump = first and JS.truthy(F.get("jump"))
		inp.ab = F.ab.duplicate() if first and JS.truthy(F.get("ab")) else [false, false]
		inp.pick = F.pick if first and F.get("pick") != null else -1.0
		if first:
			F.jump = false; F.ab = null; F.erase("pick")
	G.lastInput = inp
	# v8.17 the First Round (solo only): an info card pauses the world until the player clicks on (rules/first_round.gd).
	# The input of this step is dropped (a click or key that continues never reaches the game: play/ui/first_round_ui.gd).
	if G.get("fr") != null and FirstRound.fr_paused(G) and G.get("netRole") != "client":
		FirstRound.update_first_round(G, dt, true)
		if G.get("viewStep") != null: G.viewStep.call()   # drawLinks (main.js), no-op headless
		Stations.draw_stations(G)
		return
	G.time += dt
	if G.world == null: return
	if G.get("netRole") == "client":
		_client_step(dt, inp)
		return
	if G.phase in PLAYING: Chain.update_chain(G, dt)
	Lamps.build_lights(G)
	if G.phase in PLAYING:
		if G.phase in ACT:
			if G.players.size() < 2:
				Player.update_player(G, dt, inp)
				_player_intents(G.player, inp)
			else:   # co-op host: each lamplighter in turn, in their own context (a remote one from their sent intents)
				for P in G.players:
					G.ctxP = P; Coop.set_ctx(G, P)
					var pi: Dictionary = inp if P == G.local else Coop.net_input(P)
					Player.update_player(G, dt, pi)
					_player_intents(P, pi)
				Coop.end_ctx(G)
				if JS.truthy(G.get("wantStand")):
					G.wantStand = false
					Run.start_stand(G)
		else:
			for P in G.players:
				P.beam.on = false; P.beamOn = false
		Enemies.update_enemies(G, dt)
		Lamps.update_lamps(G, dt)
		Lamps.update_pickups(G, dt)
		Bar.update_bar(G, dt)
		Chain.update_cascade(G)
		Stations.update_stations(G, dt)
		Classes.update_abilities(G, dt)
		if G.phase == "walk" or G.phase == "stand": G.surge.update(G, dt)
		Run.update_run(G, dt)
		if G.get("viewStep") != null: G.viewStep.call()   # the play scene: drawLinks (main.js simStep), no-op headless
		Stations.draw_stations(G)
		for b in G.pendingBursts: b.t -= dt
		var ready: Array = G.pendingBursts.filter(func(b): return b.t <= 0)
		G.pendingBursts = G.pendingBursts.filter(func(b): return b.t > 0)
		for b in ready: Enemies.do_burst(G, b)
		if JS.truthy(G.get("pickPauseWant")) and G.players.size() < 2:
			var P: Dictionary = G.player
			if P.offers.is_empty() or not JS.same(P.offers[0].id, G.pickPauseWant): G.pickPauseWant = null
			elif Bar.can_pick(P) and (not G.testMode or JS.truthy(G.get("qaPickPause"))):
				G.pickPause = {t = GameData.DATA.bar.soloPauseTime, id = G.pickPauseWant}
				G.pickPauseWant = null
	G.fx.update(dt)


func _player_intents(P: Dictionary, inp: Dictionary) -> void:
	var acts: Array = []
	if JS.truthy(inp.get("ab")):
		if inp.ab[0]: acts.append({k = "ab", s = 0})
		if inp.ab[1]: acts.append({k = "ab", s = 1})
	if inp.get("pick") != null and inp.pick >= 0: acts.append({k = "cpick", i = inp.pick})
	if JS.truthy(P.get("intents")):   # a remote client's queued abilities and picks (net.js 'ab' / 'cpick')
		acts.append_array(P.intents); P.intents.clear()
	for m in acts:
		if m.k == "ab": Classes.use_ability(G, P, int(m.s))
		elif m.k == "cpick":
			if not JS.truthy(P.get("offers")) or P.offers.is_empty(): continue
			if not Bar.can_pick(P):
				if not JS.truthy(P.get("pickDeniedT")) or G.time - P.pickDeniedT > 1.5: P.pickDeniedT = G.time
				continue
			Bar.pick_offer(G, P, int(m.i))


## main.js clientStep: a co-op client does not simulate. It moves itself, sends its intents, and draws the host's
## world (sim/net.gd applies the snapshots; the chain, lamps and pickups update in view mode).
func _client_step(dt: float, inp: Dictionary) -> void:
	var P: Dictionary = G.player
	var net = G.net
	if G.phase in ACT and P.get("state", "up") != "out":
		Player.move_player(G, P, dt, inp, GameData.DATA.coop.downCrawl if P.get("state") == "down" else 1.0)
		var st: Dictionary = P.stats0
		var B: Dictionary = P.beam
		P.beamOn = P.get("state", "up") == "up" and JS.truthy(inp.get("beam")) and not (JS.num(P, "lock") > 0) and not (JS.num(P, "shutT") > G.time)
		B.on = P.beamOn; B.ox = P.x; B.oz = P.z; B.dx = -sin(P.yaw); B.dz = -cos(P.yaw); B.range = st.beamRange; B.cos = cos(st.beamHalfAngle)
		Player.plant_preview(G, P)
		net.noteInput(inp)
		var ab = inp.get("ab")
		if JS.truthy(ab) and ab[0]: net.send({k = "ab", s = 0})
		if JS.truthy(ab) and ab[1]: net.send({k = "ab", s = 1})
		if inp.get("pick") != null and inp.pick >= 0:
			if not (JS.truthy(P.get("offers")) and P.offers.size()): pass
			elif not (JS.num(P, "connLevel") >= 1):
				if not JS.truthy(P.get("pickDeniedT")) or G.time - P.pickDeniedT > 1.5:
					P.pickDeniedT = G.time
					G.ui.toast("Step into the light to choose a card", "bad"); G.audio.denied()
			else: net.send({k = "cpick", i = inp.pick})
	else:
		P.beamOn = false; P.beam.on = false; net.noteInput({})
	if G.phase in PLAYING: Chain.update_chain(G, dt, true)
	Lamps.build_lights(G)
	if G.phase in PLAYING:
		Lamps.update_lamps(G, dt, true)
		Lamps.update_pickups(G, dt, true)
		Chain.update_cascade(G)
		G.surge.view_update(G, dt)
		if G.get("viewStep") != null: G.viewStep.call()
		Stations.draw_stations(G)
	G.fx.update(dt)


func start_run(seed: float) -> void:
	G.paused = false; G.bossDeadT = 0.0
	Run.new_run(G, seed)
	G.phaseT = 0.0


## Boot in test mode (main.js #test-seed-N). The browser plays live frames until the bot pauses; newRun keeps G.lights
## from the last of them, which the bot's first queries read. One frame reproduces it (see sim.mjs).
func boot(seed: float) -> void:
	G.testMode = true; G.tutorialInTest = false
	Run.new_run(G, seed)
	sim_step(STEP, true)


# ---- the QA calls the bot makes that change state (sim.mjs records exactly these)
func qa_start(seed = 1.0) -> void: start_run(seed)
func qa_look(yaw: float, pitch = null) -> void:
	G.player.yaw = yaw
	if pitch != null: G.player.pitch = pitch
func qa_set_paused(b) -> void:
	G.paused = JS.truthy(b); G.manualStep = JS.truthy(b)
func qa_step(dt = STEP) -> void:
	var n := maxi(1, int(GMath.js_round(dt / STEP)))
	for i in n: sim_step(STEP, i == 0)
func qa_hold(inputs) -> void:
	G.forceInput = JS.spread({moveX = 0.0, moveY = 0.0}, inputs) if inputs != null else null
func qa_pick_card(i = 0) -> void:
	var d = G.get("draft")
	if d != null and i < d.size() and d[i] != null: _pick_card(d[i])
func qa_pick(i = 0, force = false) -> void: Bar.pick_offer(G, G.local, i, force)
func qa_ability(slot = 0) -> void: Classes.use_ability(G, G.local, slot)
func qa_class(c) -> void:
	if not GameData.DATA.classes.has(c): return
	G.cls = c
	if G.world != null: Run.set_player_class(G, G.player, c)
func qa_nav_next(tx: float, tz: float, fx = null, fz = null) -> void:
	var nav: Dictionary = G.world.nav
	var f := Nav.field_to(nav, tx, tz, G.time, 1.0)
	Nav.step_along(nav, f, G.player.x if fx == null else fx, G.player.z if fz == null else fz)
func qa_path_dist(ax: float, az: float, bx: float, bz: float) -> void:
	Nav.field_to(G.world.nav, bx, bz, G.time, 1.0)


## qa.js skipTo (enterPlay only unpauses headless)
func qa_skip_to(phase: String) -> void:
	var W: Dictionary
	if phase == "night2" or phase == "night3":
		Run.start_night(G, 1 if phase == "night2" else 2); G.paused = false
	elif phase == "walk":
		Run.start_night(G, G.night); G.paused = false
	elif phase in ["stand", "boss", "dawn"]:
		if phase == "boss" and int(G.night) != 2:
			Run.start_night(G, 2); G.paused = false
		var b: Dictionary = G.world.beacon
		G.player.x = b.useX; G.player.z = b.useZ
		G.player.yaw = atan2(-(b.x - b.useX), -(b.z - b.useZ))
		Run.start_stand(G)
		if phase != "stand":
			G.world.beacon.progress = 1.0; Run.update_run(G, 0.0)
		if phase == "boss" or phase == "dawn":
			G.phaseT = 10.0; Run.update_run(G, 0.0)


## #test-firstround (main.js): straight into the First Round tutorial street (tools/trace_fr.mjs records this first)
func qa_first_round_boot() -> void:
	G.testMode = true; G.tutorialInTest = false
	Run.new_first_round(G, "title")


## One recorded call: ["step", 0.1], ["look", yaw, pitch], ["hold", {...}], ...
func replay(call: Array) -> void:
	var a := call.slice(1)
	match call[0]:
		"step": qa_step(a[0] if a.size() > 0 else STEP)
		"look": qa_look(a[0], a[1] if a.size() > 1 else null)
		"hold": qa_hold(a[0] if a.size() > 0 else null)
		"start": qa_start(a[0] if a.size() > 0 else 1.0)
		"class": qa_class(a[0])
		"setPaused": qa_set_paused(a[0])
		"pickCard": qa_pick_card(int(a[0]) if a.size() > 0 else 0)
		"pick": qa_pick(int(a[0]) if a.size() > 0 else 0, a[1] if a.size() > 1 else false)
		"ability": qa_ability(int(a[0]) if a.size() > 0 else 0)
		"navNext": qa_nav_next(a[0], a[1], a[2] if a.size() > 2 else null, a[3] if a.size() > 3 else null)
		"pathDist": qa_path_dist(a[0], a[1], a[2], a[3])
		"skipTo": qa_skip_to(a[0])
		"firstRoundBoot": qa_first_round_boot()
		"frContinue": FirstRound.continue_first_round(G, a[0] if a.size() > 0 else true)   # v8.17 (qa.js)
		"frGoto": FirstRound.first_round_goto(G, a[0])
		_: push_error("replay: unknown call %s" % call[0])
