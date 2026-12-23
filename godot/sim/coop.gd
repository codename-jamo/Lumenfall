class_name Coop
extends RefCounted
## main.js's online co-op glue (v7; "online co-op" section), over sim/net.gd: the host's player context, its sinks
## (a remote player's sounds and captions go to them), the GUTTERING down state's news, the lobby start, the dawn
## draft where everyone picks their own card, and the client's start / dawn / night / end. UI-free: the play layer
## passes callbacks in `view` (all optional, so tests/test_coop.gd runs two of these headless in one process):
##   render()                  the lobby / co-op screen changed
##   start_run(cls, seed)      begin a run on this machine (host and client); then enter_play()
##   enter_play()              close the screens, capture the mouse
##   dawn(choices)             show the dawn draft (each pick comes back through pick_dawn)
##   dawn_wait(text)           the line under the dawn cards
##   picked(card_id)           mark the card this player took
##   end(won)                  show the end screen
##   lost(msg)                 the host is gone: the disconnected screen

const ACT := ["walk", "stand", "boss", "bossIntro"]

var game: Game
var G: Dictionary
var net: Net
var view := {}
var realUI = null
var realAudio = null
var mode := "host"               # the co-op screen: host | join | lost


func _init(gm: Game, v := {}) -> void:
	game = gm
	G = gm.G
	view = v
	net = Net.new(G, {
		onStatus = func(): _view("render"), onLobby = func(): _view("render"), onFail = func(_m = null): _view("render"),
		onJoined = func(): net.send({k = "cls", c = _wanted_class()}); _view("render"),
		onStart = client_start, onDawn = client_dawn, onPicks = func(m): dawn_waiting(m.done), onNight = client_night,
		onEnd = client_end, onLost = client_lost, onCards = apply_cards,
		onEvent = func(ev, _own = false): play_event(ev), onInput = host_input, onPick = host_pick, onPeerLeft = host_peer_left,
		onIntent = func(id, m):
			var P = _player(id)
			if P != null and JS.flag(P, "remote"):
				if not JS.truthy(P.get("intents")): P.intents = []
				P.intents.append(m),
	})
	G.net = net
	G.netEvent = func(ev): net.event(ev)
	# main.js G.startStand: lighting the beacon happens inside one player's update: start the stand after the player loop
	G.startStand = func():
		if G.get("ctxP") != null and G.players.size() > 1: G.wantStand = true
		else: Run.start_stand(G)
	G.onPlayerOut = func(P):
		team_news("%s\u2019s light went out: back at dawn" % P.name, "bad", P)
		tell_player(P, ["u", "banner", "OUT UNTIL DAWN", "Your teammates carry the night", 1e9])
		check_team()
	G.onRevived = func(P):
		G.stats.revives = JS.num(G.stats, "revives") + 1
		team_news("%s is back on their feet" % P.name, "good", P)
		tell_player(P, ["u", "banner", "REVIVED", "Back to the light", 2.5])
		tell_player(P, ["a", "relight"])
	G.coopDown = func(P): down_player(P)
	G.coopDawn = func(): coop_dawn()
	var on_end: Callable = G.onEnd
	G.onEnd = func(won = null):
		if G.get("netRole") == "host": net.broadcast({k = "end", won = won, night = G.night, stats = G.stats, runLog = JS.or_(G.get("runLog"), [])})
		on_end.call(won)
	var on_taken: Callable = G.onCardTaken
	G.onCardTaken = func(P = null, c = null, r = null):
		if JS.truthy(G.get("coop")) and c is Dictionary and r is Dictionary:
			var nm := "%s%s" % [c.name, ["", "", " II", " III"][mini(3, int(JS.num(r, "level")))]]
			var sw = r.get("swapped")
			team_news("%s took %s%s" % ["You" if P == G.local else str(P.name), nm, (" (replacing %s)" % Cards.CARD[sw].name) if JS.truthy(sw) else ""], "good")
			if JS.truthy(G.get("pickPause")): G.pickPause = null
			return
		on_taken.call(P, c, r)


func _view(name: String, ...a: Array) -> void:
	var f = view.get(name)
	if f is Callable and f.is_valid(): f.callv(a)


func _player(id) -> Variant:
	for Q in G.players:
		if JS.same(Q.id, id) or int(Q.id) == int(id): return Q
	return null


func _wanted_class() -> String:
	return JS.or_(G.get("cls"), GameData.DATA.defaultClass)


func poll(dt: float) -> void:
	net.poll(dt)
	if G.get("netRole") == "host": net.tickHost(dt)
	elif G.get("netRole") == "client":
		net.tickClient(dt)
		if G.world != null: net.clientFrame(dt)


# ---------------------------------------------------------------- lobby (main.js host-coop / join-coop buttons)
func host_lobby(port := Net.PORT) -> void:
	mode = "host"
	if net.host(port) != null: net.setClass(0.0, _wanted_class())
	_view("render")


func join_lobby(address: String) -> void:
	mode = "join"
	net.join(address)
	_view("render")


func set_class(cls: String) -> void:
	G.cls = cls
	if net.role == "host": net.setClass(0.0, cls)
	elif net.role == "client": net.send({k = "cls", c = cls})


## Back to solo (Back / Main menu / leaving a co-op run): close the connection and put the real sinks back.
func leave() -> void:
	net.close("left")
	G.coop = false; G.netRole = null; G.roster = null; G.localId = 0.0
	if realUI != null: G.ui = realUI
	if realAudio != null: G.audio = realAudio; G.audioOut = realAudio
	G.erase("uiOut")


# ---------------------------------------------------------------- sinks (setupHostOutputs, makeSinks, playEvent)
func _setup_host_outputs() -> void:
	if realUI == null: realUI = G.ui
	if realAudio == null: realAudio = G.audioOut
	G.audioOut = NetSinks.HostAudio.new(realAudio, func(ev): net.event(ev))
	G.audio = G.audioOut
	G.uiOut = NetSinks.HostUI.new(realUI, func(ev): net.event(ev), G)
	G.ui = G.uiOut


func _make_sinks(P: Dictionary) -> void:
	P.outbox = []
	P.send = func(ev):
		P.outbox.append(ev)
		if P.outbox.size() > 60: P.outbox.pop_front()
	P.uiSink = NetSinks.RemoteUI.new(P.send)
	P.audioSink = NetSinks.RemoteAudio.new(realAudio, func(ev): net.event(ev), P.send)


const UI_EVENTS := ["toast", "hint", "caption", "hurt", "flash", "pulseOil", "oilSpent", "banner", "fade", "clearHints"]

func play_event(ev) -> void:
	if not (ev is Array) or ev.is_empty(): return
	var P: Dictionary = G.player
	var ui = realUI if realUI != null else G.ui
	var au = realAudio if realAudio != null else G.audio
	match ev[0]:
		"a":
			if ev.size() > 1 and au.has_method(ev[1]): au.callv(ev[1], ev.slice(2))
		"u":
			if ev.size() > 1 and ev[1] in UI_EVENTS and ui.has_method(ev[1]): ui.callv(ev[1], ev.slice(2))   # unwrapped: a private event is not re-broadcast
		"fx": Classes.play_fx(G, ev[1], ev.slice(2))
		"hurt":
			P.kx = JS.num(P, "kx") + float(ev[2]); P.kz = JS.num(P, "kz") + float(ev[3]); P.hurtT = 0.4
			G.fx.addShake(GameData.DATA.player.hurtShake + float(ev[1]) * 0.02)
			ui.hurt(minf(1, float(ev[1]) / 20))
			au.hurt(ev[1])


func tell_player(P: Dictionary, ev: Array) -> void:
	if JS.flag(P, "remote"):
		if P.get("send") is Callable: P.send.call(ev)
	else: play_event(ev)


func team_news(text: String, cls: String, except = null) -> void:
	if except == null:
		(realUI if realUI != null else G.ui).toast(text, cls)
		net.event(["u", "toast", text, cls])
		return
	for Q in G.players:
		if Q != except: tell_player(Q, ["u", "toast", text, cls])


# ---------------------------------------------------------------- GUTTERING (the co-op down state)
func down_player(P: Dictionary) -> void:
	if not P.alive or not (G.phase in ACT): return
	var C: Dictionary = GameData.DATA.coop
	P.alive = false; P.state = "down"; P.downT = float(C.downTime); P.reviveP = 0.0; P.oil = 0.0; P.glowR = float(C.downGlow); P.litR = 0.0
	P.beamOn = false; P.beam.on = false; P.downAt = G.time; P.interact = {target = null, progress = 0.0}; P.plantPreview = null
	G.stats.downs = JS.num(G.stats, "downs") + 1
	team_news("%s is guttering! Hold E on them to revive" % P.name, "bad", P)
	tell_player(P, ["u", "banner", "GUTTERING", "%s s \u00B7 a teammate can revive you, or crawl into connected light" % JS.str(C.downTime), 4])
	tell_player(P, ["a", "snuffedOut"])
	check_team()


func check_team() -> void:
	if not (G.phase in ACT): return
	for Q in G.players:
		if Q.alive: return
	G.phase = "snuffed"; G.phaseT = 0.0
	realAudio.snuffedOut(); net.event(["a", "snuffedOut"])
	realUI.banner("SNUFFED", "The Murk took every lantern", 1e9); net.event(["u", "banner", "SNUFFED", "The Murk took every lantern", 1e9])
	Net._later(0.9, func(): realUI.fade(true); net.event(["u", "fade", true]))


# ---------------------------------------------------------------- host
func host_start(seed: float) -> void:
	G.coop = true; G.netRole = "host"; G.localId = 0.0
	G.roster = net.roster().map(func(r): return JS.spread(r, {remote = not JS.same(r.id, 0.0)}))
	_setup_host_outputs()
	net.inGame = true; net.lastStrings = {}; net.events = []
	_view("start_run", JS.or_(net.hostCls, _wanted_class()), seed)
	if not view.has("start_run"): game.start_run(seed)
	for P in G.players:
		if JS.flag(P, "remote"):
			_make_sinks(P)
			P.net = {b = 0.0, u = 0.0, s = 0.0, my = 0.0, pl = 0, cy = 0}
	G.cardsDirty = true
	net.broadcast({k = "start", seed = seed, roster = G.roster.map(func(r): return {id = r.id, name = r.name, color = r.color, cls = r.cls})})
	_view("enter_play")


func host_input(id, m: Dictionary) -> void:
	var P = _player(id)
	if P == null or not JS.flag(P, "remote"): return
	var D: Dictionary = GameData.DATA
	if not JS.truthy(P.get("net")): P.net = {b = 0.0, u = 0.0, s = 0.0, my = 0.0, pl = 0, cy = 0}
	var n: Dictionary = P.net
	n.b = m.b; n.u = m.u; n.s = m.s; n.my = m.my; n.pl += int(m.pl); n.cy += int(m.cy)
	P.y = clampf(float(JS.or_(m.get("h"), 0.0)), 0, D.player.jumpHeight + 0.2)
	if G.world == null or not (G.phase in ACT) or P.get("state") == "out" or not JS.same(m.get("ni"), G.night): return
	# the client owns its movement; the host only clamps it to something a lamplighter could do
	var t := Net.now()
	var dtm := clampf(t - float(n.get("t", t - 0.05)), 0.02, 0.5)
	n.t = t
	var st: Dictionary = P.stats0
	var sp: float = (st.moveSpeed * D.coop.downCrawl if P.get("state") == "down" else st.sprintSpeed) * D.coop.maxClientSpeed
	var dx: float = float(m.x) - P.x
	var dz: float = float(m.z) - P.z
	var d := GMath.hypot(dx, dz)
	var maxD := sp * dtm + 0.6
	if d > maxD:
		dx *= maxD / d; dz *= maxD / d; n.clamped = JS.num(n, "clamped") + 1
	var xz: Array = World.clamp_walkable(G.world, P.x + dx, P.z + dz, JS.num(P, "radius", 0.4))
	P.x = xz[0]; P.z = xz[1]
	P.yaw = float(m.y); P.pitch = float(m.p)
	P.moving = minf(1.5, GMath.hypot(dx, dz) / dtm / st.moveSpeed)


func host_peer_left(id, _why = null) -> void:
	if not JS.truthy(G.get("coop")) or G.get("netRole") != "host":
		_view("render")
		return
	var P = _player(id)
	if P == null: return
	G.players.erase(P)
	Run.team_scales(G)
	team_news("%s left the game" % P.name, "bad")
	if G.phase == "dawn": dawn_advance()
	check_team()


func coop_dawn() -> void:
	for P in G.players:
		P.draft = Run.draft_choices(G, P); P.pick = null
	G.draft = G.local.draft
	var ns: Dictionary = G.nightStats
	for P in G.players:
		if JS.flag(P, "remote"):
			net.toPlayer(P, {k = "dawn", cards = P.draft.map(func(c): return c.id), night = G.night,
				ns = {saved = ns.saved, lost = ns.lost, houses = ns.houses, reclaimed = JS.num(ns, "reclaimed"), time = ns.time}})
	_view("dawn", G.local.draft)
	dawn_waiting(G.players.filter(func(P): return P.get("pick") != null).map(func(P): return P.id))


## the dawn screen's pick (host: our own; client: sent to the host)
func pick_dawn(i: int) -> void:
	if G.phase != "dawn" or G.get("draft") == null or i >= G.draft.size(): return
	var card: Dictionary = G.draft[i]
	if G.get("netRole") == "client":
		if JS.truthy(G.get("dawnPicked")): return
		G.dawnPicked = true
		realAudio_click()
		net.send({k = "pick", id = card.id})
		_view("picked", card.id)
		return
	if G.local.get("pick") != null: return
	G.local.pick = card
	realAudio_click()
	_view("picked", card.id)
	after_pick()


func realAudio_click() -> void:
	var a = realAudio if realAudio != null else G.audio
	a.click()


func host_pick(id, cid) -> void:
	var P = _player(id)
	if P == null or G.phase != "dawn" or P.get("draft") == null or P.get("pick") != null: return
	for c in P.draft:
		if c.id == cid:
			P.pick = c
			after_pick()
			return


func after_pick() -> void:
	var done: Array = G.players.filter(func(P): return P.get("pick") != null).map(func(P): return P.id)
	net.broadcast({k = "picks", done = done})
	dawn_waiting(done)
	dawn_advance()


func dawn_advance() -> void:
	if G.phase != "dawn": return
	for P in G.players:
		if P.get("pick") == null: return
	for P in G.players:
		Run.take_card(G, P.pick, P); P.pick = null; P.draft = null
	G.draft = null
	G.cardsDirty = true
	Run.start_night(G, G.night + 1)
	var cards := {}
	for P in G.players: cards[Net.k(P.id)] = P.cards
	net.broadcast({k = "night", idx = G.night, cards = cards})
	G.paused = false
	_view("enter_play")


func dawn_waiting(done: Array = []) -> void:
	if not JS.truthy(G.get("coop")) or G.phase != "dawn": return
	var wait: Array = []
	for P in G.players:
		if not done.any(func(d): return JS.same(d, P.id) or int(d) == int(P.id)): wait.append("you" if P == G.local else str(P.name))
	_view("dawn_wait", ("Each lamplighter picks their own card. Waiting for: %s." % ", ".join(wait)) if wait.size() else "Everyone has picked. The next night begins\u2026")


# ---------------------------------------------------------------- client
func client_start(m: Dictionary) -> void:
	G.coop = true; G.netRole = "client"; G.localId = net.localId
	if realUI == null: realUI = G.ui
	if realAudio == null: realAudio = G.audioOut
	G.roster = m.roster.map(func(r): return JS.spread(r, {replica = not JS.same(r.id, net.localId)}))
	var mine = null
	for r in m.roster:
		if JS.same(r.id, net.localId): mine = r.get("cls")
	_view("start_run", JS.or_(mine, _wanted_class()), float(m.seed))
	if not view.has("start_run"): game.start_run(float(m.seed))
	_view("enter_play")


func apply_cards(cards: Dictionary) -> void:
	for P in G.players:
		var list = cards.get(Net.k(P.id))
		if list == null: continue
		P.cards.clear(); P.cards.append_array(list)
	Run.compute_all_stats(G)


func client_dawn(m: Dictionary) -> void:
	G.phase = "dawn"
	G.dawnPicked = false
	G.nightStats.merge(m.get("ns", {}), true)
	var choices: Array = []
	for id in m.cards:
		var c = Cards.CARD.get(id)
		if c != null: choices.append(c)
	G.draft = choices
	_view("dawn", choices)
	dawn_waiting([])


func client_night(m: Dictionary) -> void:
	if m.has("cards"): apply_cards(m.cards)
	G.draft = null
	Run.start_night(G, m.idx)
	G.paused = false
	_view("enter_play")


func client_end(m: Dictionary) -> void:
	G.phase = "win" if JS.truthy(m.won) else "lose"
	G.stats = JS.or_(m.get("stats"), G.stats); G.runLog = JS.or_(m.get("runLog"), G.get("runLog")); G.night = float(m.night)
	_view("end", JS.truthy(m.won))


func client_lost(msg: String, _was_in_game := false) -> void:
	mode = "lost"
	_view("lost", msg)
	_view("render")


# ---------------------------------------------------------------- the host's simulation step (main.js simStep)
## co-op context: while the host simulates one player, G.player / G.beam / G.stats0 / G.cards / G.unlockedLamps are
## that player's, and (for a remote client) G.ui and G.audio are sinks that send their captions and sounds to them.
static func set_ctx(G: Dictionary, P: Dictionary) -> void:
	G.player = P; G.beam = P.beam
	G.stats0 = JS.or_(P.get("stats0"), G.stats0); G.cards = JS.or_(P.get("cards"), G.cards); G.unlockedLamps = JS.or_(P.get("unlocked"), G.unlockedLamps)
	if JS.flag(P, "remote"):
		G.ui = P.uiSink; G.audio = P.audioSink
	else:
		G.ui = JS.or_(G.get("uiOut"), G.ui); G.audio = G.audioOut


static func end_ctx(G: Dictionary) -> void:
	G.ctxP = null
	set_ctx(G, G.local)


## a remote client's latest intents, as one simulation step's input (the host applied its reported position on arrival)
static func net_input(P: Dictionary) -> Dictionary:
	if not JS.truthy(P.get("net")): P.net = {b = 0.0, u = 0.0, s = 0.0, my = 0.0, pl = 0, cy = 0}
	var n: Dictionary = P.net
	var plant: bool = n.pl > 0
	var cyc: bool = n.cy > 0
	if plant: n.pl -= 1
	if cyc: n.cy -= 1
	return {moveX = 0.0, moveY = float(n.my), sprint = JS.truthy(n.s), beam = JS.truthy(n.b), use = JS.truthy(n.u), plantPressed = plant,
		cyclePressed = cyc, lookX = 0.0, lookY = 0.0, jump = false, ab = [false, false], pick = -1.0}
