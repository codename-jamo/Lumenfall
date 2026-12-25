extends Node3D
## M3: the game, playable solo. The ported simulation (sim/game.gd, proven against the browser game) runs at a fixed
## 1/60 s step exactly as main.js frame() runs it; this script only feeds it the keyboard and mouse and draws its state.
## First pass: the district from the generated world with the Drowned Coast textures, the rules' light list as real
## lights, stand-in enemies, the first-person camera and a text HUD. Art, effects, HUD and screens come in later passes.
##
## Keys as in the web game: click to capture the mouse, WASD, Shift sprint, left mouse = beam, E use, right mouse plant,
## Q / F abilities, Space jump, 1-3 pick a card, X later, Esc pause menu. Starts on the title screen (hud.gd).
## Command line (after --): --seed=N --class=keeper --shot=path.png --warm=N (frames before the shot)
##   --view=yaw,pitch (point the camera; for shots)  --skip=stand|boss|dawn|night2|night3
##   --music=full|ambient|off  --rec=path.wav (with --shot: record the mix until the shot)
##   --host[=port] / --join=address: straight to the co-op lobby (two windows on one machine: --join=127.0.0.1)
##   --murk=wisp[,n] (for shots): n Murk of that type rise just in front of you
##   --stay=s (with --shot): keep running s seconds after the shot (so a co-op partner can still see you)
##   --lantern=original|refined: the Lamplighter's first-person lantern (default: viewmodel.gd LANTERN)
##   --autostart (with --host): start the night as soon as a friend has joined and everyone has a class
##   --screen=title|pause|dawn|end|tray|pickpause (--won=0: a lost end screen): open a screen (for shots)

const STEP := 1.0 / 60.0
const TRACE := preload("res://tests/test_run.gd")   # its _f64 decodes the bit-exact recorded numbers

var game: Game
var G: Dictionary
var input: PlayInput
var acc := 0.0
var args := {}
var frame_n := 0

var camera: Camera3D
var lights: LightView
var district: DistrictView
var enemies: EnemyView
var murk_walls: MurkWallView   # v8.16 the First Round's walls of Murk
var hud: Hud
var fx: FxView
var vm: Viewmodel
var audio: AudioView
var music: MusicView
var rec: AudioEffectRecord
var coop: Coop
var avatars: AvatarsView


func _ready() -> void:
	_parse_args()
	game = Game.new()
	G = game.G
	fx = FxView.new(); add_child(fx)
	G.fx = fx
	G.viewStep = func(): ChainView.draw_links(G)
	audio = AudioView.new(); add_child(audio); audio.setup(G)
	G.audio = audio; G.audioOut = audio
	music = MusicView.new(); add_child(music); music.setup(G, audio)
	G.testMode = args.has("shot")
	if not G.testMode:   # the remembered Volume, Music and Music style (main.js reads them at boot, not in #test runs)
		var st := Settings.load_all()
		audio.setVolume(st.vol); music.setMusicVolume(st.music); music.setMusicMode(st.musicMode)
	if args.has("music"): music.setMusicMode(args.music)   # --music=full|ambient|off (the web's music setting)
	input = PlayInput.new()
	input.on_key = _on_key
	G.input = input
	lights = LightView.new(); add_child(lights); lights.setup(G)
	district = DistrictView.new(); add_child(district); district.setup(G)
	enemies = EnemyView.new(); add_child(enemies); enemies.setup(G)
	murk_walls = MurkWallView.new(); add_child(murk_walls)
	camera = Camera3D.new()
	camera.fov = 72.0
	camera.near = 0.05
	camera.far = 300.0
	add_child(camera)
	camera.make_current()
	vm = Viewmodel.new(); vm.lantern = str(args.get("lantern", vm.lantern)); add_child(vm); vm.setup(G, camera, self)
	hud = Hud.new(); add_child(hud); hud.setup(self)
	avatars = AvatarsView.new(); add_child(avatars); avatars.setup(G)
	coop = Coop.new(game, {   # after the HUD: it wraps the HUD's onEnd / onCardTaken (main.js order)
		render = func(): hud.screens.render_coop(),
		start_run = func(cls, seed): hud.start_run(cls, seed),
		enter_play = func(): hud.enter_play(),
		dawn = func(choices):
			input.enabled = false; input.clear()
			hud.ui.showDawn(G, choices); hud._free_mouse(),
		dawn_wait = func(text): hud.screens.set_dawn_wait(text),
		picked = func(id): hud.screens.mark_picked(id),
		end = func(won): G.onEnd.call(won),
		lost = func(_msg): input.enabled = false; input.clear(); hud._free_mouse(); hud.screens.show_coop("lost"),
	})
	G.cls = args.get("class", "lamplighter")
	new_run(G.cls, float(args.get("seed", randi() % 100000)))
	if args.has("skip"): game.qa_skip_to(args.skip)
	if args.has("firstround"): new_first_round(G.cls, "title")   # --firstround (for shots): the tutorial street
	if args.has("frstep") and G.get("fr") != null: FirstRound.first_round_goto(G, str(args.frstep))   # --frstep=id (shots): jump to a step (qa frGoto)
	if args.has("replay"): _fast_forward(args.replay, float(args.get("at", 60)))
	if args.has("house"): _face_house(int(args.house))
	if args.has("pos"):   # --pos=x,z (for shots): stand there, paused
		var xz: PackedStringArray = String(args.pos).split(",")
		G.player.x = float(xz[0]); G.player.z = float(xz[1]); G.paused = true
	if args.has("murk"):   # --murk=type[,n] (for shots): n Murk of that type rise 4-7 m in front of you
		var mk: PackedStringArray = String(args.murk).split(",")
		var fwd := Vector3(-sin(G.player.yaw), 0, -cos(G.player.yaw))
		var side := Vector3(fwd.z, 0, -fwd.x)
		var cnt := int(mk[1]) if mk.size() > 1 else 3
		for i in cnt:
			var at := Vector3(G.player.x, 0, G.player.z) + fwd * (7.0 + 1.5 * i) + side * (i - (cnt - 1) / 2.0) * 1.6
			Enemies.spawn_enemy(G, mk[0], at.x, at.z)
	if args.has("host"):   # --host[=port]: open a co-op game at once (for testing two windows)
		hud.screens.show_coop("host"); coop.host_lobby(int(args.host) if str(args.host).is_valid_int() else Net.PORT)
	elif args.has("join"):   # --join=address
		hud.screens.show_coop("join"); coop.join_lobby(str(args.join))
	if args.has("host") or args.has("join"): pass
	else: hud.boot()   # the title screen, unless a shot / skip / replay asked for the game (or --screen=...)
	if args.has("coopview"):   # --coopview=down|out|mate|up (for shots): a stand-in teammate ahead; you guttering / out, or them down
		var me: Dictionary = G.player
		var T: Dictionary = me.duplicate(true)
		T.id = 1.0; T.name = "Wren"; T.color = "#7fd6c8"; T.remote = true; T.net = {b = 0.0, u = 0.0, s = 0.0, my = 0.0, pl = 0, cy = 0}
		T.x = me.x + 1.5; T.z = me.z - 6.0; T.oil = 64.0
		me.id = 0.0; me.name = "You"
		T.uiSink = G.ui; T.audioSink = G.audio
		if G.get("audioOut") == null: G.audioOut = G.audio
		if G.get("uiOut") == null: G.uiOut = G.ui
		G.players = [me, T]; G.coop = true; G.netRole = "host"; G.local = me
		var cv := str(args.coopview)
		if cv == "up":   # them standing just ahead, facing you (the class model close up)
			T.cls = str(args.get("matecls", "lamplighter")); T.x = me.x - sin(me.yaw) * 3.2; T.z = me.z - cos(me.yaw) * 3.2; T.yaw = me.yaw + PI
			if args.has("matedown"):
				T.alive = false; T.state = "down"; T.downT = 17.0; T.downAt = G.time - 1.0; T.reviveP = 0.0; T.oil = 0.0
		elif cv == "mate":
			T.alive = false; T.state = "down"; T.downT = 17.0; T.downAt = G.time - 1.0; T.reviveP = 0.0; T.oil = 0.0
			T.x = me.x + 16.0; T.z = me.z - 3.0
		else:
			me.alive = false; me.state = cv; me.downT = 17.0 if cv == "down" else 0.0; me.downAt = G.time; me.reviveP = 0.35; me.oil = 0.0
	if args.has("resize"):   # --resize=WxH (for shots): the player maximizes the window after the game has started
		var wh: PackedStringArray = str(args.resize).split("x")
		get_tree().create_timer(0.4).timeout.connect(func(): get_window().size = Vector2i(int(wh[0]), int(wh[1])))
	if args.has("beam"): G.forceInput = {beam = true}   # --beam (for shots): hold the beam on
	if args.has("shot"):
		get_window().unfocusable = true
	if args.has("rec"):
		rec = AudioEffectRecord.new()
		AudioServer.add_bus_effect(0, rec)
		rec.set_recording_active(true)


# ---------------------------------------------------------------- settings (main.js setVolume / setMusicVol / setMusicStyle)
func set_volume(v: float) -> void:
	audio.setVolume(clampf(v, 0, 1))
	if not G.testMode: Settings.save("vol", audio.vol)


func set_music_volume(v: float) -> void:
	music.setMusicVolume(v)
	if not G.testMode: Settings.save("music", music.vol_wanted)


func set_music_style(m: String) -> void:
	music.setMusicMode(m)
	if not G.testMode: Settings.save("musicMode", music.mode_wanted)


# ---------------------------------------------------------------- flow calls (the HUD's screens use these)
func new_run(cls: String, seed: float) -> void:
	game.qa_class(cls)
	G.cls = cls
	game.start_run(seed)
	input.enabled = true


## v8.10 the First Round tutorial street (main.js startFirstRound)
func new_first_round(cls: String, then: String) -> void:
	game.qa_class(cls)
	G.cls = cls
	Run.new_first_round(G, then)
	G.phaseT = 0.0
	input.enabled = true


## Dawn: take draft card i and start the next night (main.js pickCard).
func take_dawn_card(i: int) -> void:
	if G.phase == "dawn" and G.get("draft") != null and i < G.draft.size():
		game._pick_card(G.draft[i])


## main.js titleBackdrop: the title screen over this seed's first street, the lamps near the Hearth relit.
func title_backdrop(seed: float) -> void:
	input.enabled = false
	game.qa_class(G.cls)
	game.start_run(seed)
	G.phase = "title"; G.phaseT = 0.0
	var H: Dictionary = G.world.hearth
	for l in G.world.streetLamps:
		if GMath.hypot(l.x - H.x, l.z - H.z) < 30: Lamps.relight_street_lamp(G, l)
	Chain.update_chain(G, 0.016)
	var P: Dictionary = G.player
	P.x = H.x - 3; P.z = H.z + 8; P.yaw = PI; P.pitch = 0.08


# ---------------------------------------------------------------- the frame (main.js frame())
func _process(delta: float) -> void:
	var dt := minf(0.1, delta)
	if G.get("pickPause") != null:
		var pp: Dictionary = G.pickPause
		pp.t -= dt
		var P: Dictionary = G.player
		if input.pick_q >= 0:
			var i := input.pick_q
			input.pick_q = -1
			Bar.pick_offer(G, P, i, true)
		if input.later_q or pp.t <= 0 or P.offers.is_empty() or not JS.same(P.offers[0].id, pp.id) or JS.truthy(G.paused):
			input.later_q = false
			G.pickPause = null
		input.look_dx = 0.0; input.look_dy = 0.0
		if G.get("pickPause") != null: dt = 0.0
	if args.has("autostart") and coop.net.role == "host" and not JS.truthy(G.get("coop")) and coop.net.lobby.size() >= 2 \
			and coop.net.lobby.all(func(p): return p.get("cls") != null):   # --autostart (testing): start once a friend is in
		coop.host_start(float(args.get("seed", 3)))
	coop.poll(dt)   # co-op: ENet in and out, snapshots, the client's interpolation (net.js tickHost / tickClient / clientFrame)
	if not JS.truthy(G.paused) and not JS.truthy(G.get("manualStep")) and G.get("pickPause") == null:
		if JS.num(G, "hitStop") > 0 and not JS.truthy(G.get("coop")):
			G.hitStop -= dt
			acc += dt * GameData.DATA.beam.hitStopScale
		else:
			acc += dt
		var n := 0
		var first := true
		while acc >= STEP and n < 6:
			game.sim_step(STEP, first)
			first = false
			acc -= STEP
			n += 1
		if n == 6: acc = 0.0
	else:
		dt = 0.0
	if G.world != district.world:
		district.build(G.world)
		enemies.reset()
	_sync(dt)
	hud.update()
	frame_n += 1
	if args.has("shot") and frame_n == int(args.get("warm", 90)):
		await RenderingServer.frame_post_draw
		get_viewport().get_texture().get_image().save_png(args.shot)
		if rec != null:   # --rec=<path.wav>: the game's own mix since boot (to check the sound without ears)
			var w := rec.get_recording(); rec.set_recording_active(false)
			if w: w.save_to_wav(args.rec)
		if args.has("stay"): await get_tree().create_timer(float(args.stay)).timeout   # --stay=s: keep running after the shot (co-op tests)
		get_tree().quit()




func _unhandled_input(e: InputEvent) -> void:
	input.handle(e)


func _notification(what: int) -> void:
	if what == NOTIFICATION_APPLICATION_FOCUS_OUT: input.focus_lost()

## spectator input edges for this frame (main.js specInput): click = next teammate, V = toggle, movement keys = back to
## your own view (while guttering)
var _spec_prev_b := false
var _spec_prev_v := false
func _spec_input() -> Dictionary:
	var on: bool = input.enabled
	var b: bool = on and input.mouse_beam
	var v: bool = on and input.keys.has("KeyV")
	var k: Dictionary = input.keys
	var moving: bool = on and (k.has("KeyW") or k.has("KeyA") or k.has("KeyS") or k.has("KeyD") or k.has("ArrowUp") or k.has("ArrowDown"))
	var q = G.get("specQ")   # (tests / shots: "next" / "toggle")
	var ev := {next = (b and not _spec_prev_b) or q == "next", toggle = (v and not _spec_prev_v) or q == "toggle", moving = moving}
	_spec_prev_b = b; _spec_prev_v = v; G.specQ = null
	return ev


func _on_key(code: String) -> void:
	hud.on_key(code)   # Esc pause menu, H, M, dawn keys (hud.gd)


# ---------------------------------------------------------------- per frame: camera, then each view (syncVisuals)
func _sync(dt: float) -> void:
	var P: Dictionary = G.player
	if G.world == null: return
	var D: Dictionary = GameData.DATA
	var bob_y := sin(JS.num(P, "bob") * 2) * 0.035 * minf(1.0, JS.num(P, "moving"))
	var coop_on := JS.truthy(G.get("coop"))
	var down_k := minf(1.0, (G.time - JS.num(P, "downAt")) * 1.5) if coop_on and not JS.truthy(P.alive) else 0.0
	var dead_drop := 0.0 if JS.truthy(P.alive) else ((1.2 if P.get("state") == "out" else 1.05) * down_k if coop_on else minf(1.1, G.phaseT * 0.6))
	var hurt := JS.num(P, "hurtT")
	camera.position = Vector3(P.x, D.player.eyeHeight + JS.num(P, "y") + bob_y - dead_drop, P.z)
	camera.rotation = Vector3(P.pitch + (hurt * 0.08 if hurt > 0 else 0.0), P.yaw,
		0.0 if JS.truthy(P.alive) else (0.25 * down_k if coop_on else minf(0.5, G.phaseT * 0.3)))
	# v8.8 co-op spectator view: guttering / out, the camera can follow a standing teammate (view only)
	var sp: Spectate = hud.ui.spectate
	var watch = sp.update(G, _spec_input())
	if watch != null: sp.pose(G, watch, dt, camera)
	G.watching = watch
	if vm.vm_box != null: vm.vm_box.visible = watch == null
	if args.has("view"):
		var v: PackedStringArray = String(args.view).split(",")
		camera.rotation = Vector3(float(v[1]), float(v[0]), 0)
	if watch == null: camera.position += fx.shake_offset()
	lights.sync(camera, dt)
	enemies.sync()
	murk_walls.sync(G, dt)
	avatars.sync(camera, dt)
	district.sync_lamps()
	fx.draw(camera.global_position)
	vm.update(dt)
	audio.update(get_process_delta_time())   # every frame, paused or not (main.js realAudio.update, updateMusic)
	music.update(get_process_delta_time())


## --replay=<trace> --at=<s>: play a recorded bot run (tests/traces) up to that moment, then hand over (for shots and
## checking the drawing mid-night). The recorded calls are the bot's, so the run is the one the browser played.
func _fast_forward(trace: String, at_s: float) -> void:
	var tr: Dictionary = JSON.parse_string(FileAccess.get_file_as_string("res://tests/traces/%s.json" % trace))
	game.boot(float(tr.seed))
	var steps := 0
	for c in tr.calls:
		game.replay(TRACE._f64(c))
		if c[0] == "step":
			steps += 1
			if steps >= int(at_s * 10): break
	G.forceInput = null
	G.testMode = true
	G.paused = false
	G.manualStep = false


## --house=i: stand in the street 7 m in front of household i, looking at its door (for shots). --saved: save it first.
func _face_house(i: int) -> void:
	var h: Dictionary = G.world.houses[i]
	var b: Dictionary = h.b if h.b is Dictionary else G.world.buildings[h.b]
	var fx := sin(b.rot)
	var fz := cos(b.rot)
	var dx: float = b.x + fx * (b.d / 2 + 7.0)
	var dz: float = b.z + fz * (b.d / 2 + 7.0)
	G.player.x = dx; G.player.z = dz
	G.player.yaw = atan2(-(b.x - dx), -(b.z - dz))
	G.player.pitch = 0.12
	G.paused = true
	if args.has("saved"):
		district.build(G.world)
		Houses.save_house(G, h)
	Lamps.build_lights(G)


func _parse_args() -> void:
	for a in OS.get_cmdline_user_args():
		if a.begins_with("--") and a.contains("="):
			var kv := a.substr(2).split("=", true, 1)
			args[kv[0]] = kv[1]
		elif a.begins_with("--"):
			args[a.substr(2)] = true

