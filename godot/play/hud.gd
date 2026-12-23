class_name Hud
extends CanvasLayer
## The HUD and screens over the game (ui/ui.js, ui/hud82.js, ui/guide.js, and main.js's screen flow).
## play.gd calls setup(play) once and update() every frame; play exposes game, G, input, args and the flow calls
## (new_run, take_dawn_card, title_backdrop).
##   ui/game_ui.gd   G.ui: banner, hints, captions, toasts, hurt / flash / fade and the ui.js HUD
##   ui/hud82.gd     ember bar, card tray, ability slots
##   ui/screens.gd   title + class pick, Esc pause menu, dawn draft, end screen
## The screen flow is main.js's: startRun -> enterPlay (mouse captured), onDawn -> showDawn -> pickCard -> enterPlay,
## onEnd -> showEnd (Meta.finishRun), Esc -> pause(), Main menu -> leaveToTitle(). Shots: --screen=title|pause|dawn|end|tray|pickpause.

var play: Node
var G: Dictionary
var input: PlayInput
var ui: GameUI
var hud82: Hud82
var screens: Screens
var _last_time := 0.0
var _fade_at := -1.0


func setup(p: Node) -> void:
	play = p
	G = p.G
	input = p.input
	ui = GameUI.new()
	add_child(ui)
	ui.setup(G, self)
	hud82 = Hud82.new()
	ui.hud_root.add_child(hud82)
	hud82.setup(G, ui)
	ui.add_child(ui.make_fade())
	screens = Screens.new()
	add_child(screens)
	screens.setup(self)
	if not p.args.has("shot"): ui.load_hints()
	G.ui = ui
	_hook_flow()
	get_window().focus_exited.connect(_on_focus_lost)


## main.js's G.onDawn / G.onEnd / G.onSnuffed / G.onCardTaken: the same sim calls, plus the screens, banners and
## toasts the browser shows with them.
func _hook_flow() -> void:
	var on_dawn: Callable = G.onDawn
	G.onDawn = func():
		input.enabled = false; input.clear()
		on_dawn.call()
		ui.showDawn(G, G.get("draft"))
		_free_mouse()
	G.onEnd = func(won = null):
		input.enabled = false; input.clear()
		ui.showEnd(G, won)   # ui.js showEnd calls Meta.finish_run, as game.gd's onEnd did
		_free_mouse()
	var on_snuffed: Callable = G.onSnuffed
	G.onSnuffed = func(P = null):
		var was: String = G.phase
		on_snuffed.call(P)
		if was != "snuffed" and G.phase == "snuffed":
			G.audio.snuffedOut()
			ui.banner("SNUFFED", "The Murk closes in", 1e9)
			_fade_at = Time.get_ticks_msec() / 1000.0 + 0.9
	var on_taken: Callable = G.onCardTaken
	G.onCardTaken = func(P = null, c = null, r = null):
		if c is Dictionary and r is Dictionary:
			var lvn := int(JS.num(r, "level"))
			var nm := "%s%s" % [c.name, ["", "", " II", " III"][mini(3, lvn)]]
			var sw = r.get("swapped")
			ui.toast("Took %s%s" % [nm, (" (replacing %s)" % Cards.CARD[sw].name) if JS.truthy(sw) else ""], "good")
		on_taken.call(P, c, r)


## after play.gd's first new_run: the title (normal start) or a given screen for a shot (--screen=...)
func boot() -> void:
	var sc: String = play.args.get("screen", "")
	if sc == "title" or (sc == "" and not (play.args.has("shot") or play.args.has("skip") or play.args.has("replay"))):
		to_title()
	elif sc == "pause": pause()
	elif sc == "dawn":
		if G.phase != "dawn": play.game.qa_skip_to("dawn")
	elif sc == "tray" or sc == "pickpause":   # a hand of cards in the tray (pickpause: the solo pause, hand large)
		Bar.deal_offer(G, G.player)
		G.qaPickPause = sc == "pickpause"
	elif sc == "end":
		G.phase = "win" if play.args.get("won", "1") == "1" else "lose"
		G.onEnd.call(G.phase == "win")


func update() -> void:
	var dt := minf(0.1, get_process_delta_time())
	if _fade_at > 0 and Time.get_ticks_msec() / 1000.0 >= _fade_at:
		_fade_at = -1.0
		ui.fade(true)
	# guide.js updateGuide runs in main.js simStep while playing: here once a frame over the sim time that passed
	var sim_dt: float = JS.num(G, "time") - _last_time
	_last_time = JS.num(G, "time")
	if sim_dt > 0 and G.world != null and G.phase in ["walk", "stand", "boss", "bossIntro"]:
		UiText.update_guide(G, sim_dt)
	ui.update(dt)
	hud82.update(dt, ui.screen_name == null)


# ---------------------------------------------------------------- flow (main.js)
func start_run(cls: String, seed: float) -> void:
	_fade_at = -1.0
	G.paused = false; G.pickPause = null; G.pickPauseWant = null; G.draft = null
	G.bossDeadT = 0.0
	play.new_run(cls, seed)
	enter_play()


func enter_play() -> void:
	G.paused = false
	ui.screen(null)
	input.enabled = true
	input.clear()
	if not play.args.has("shot"): Input.mouse_mode = Input.MOUSE_MODE_CAPTURED


func pause() -> void:
	if not (G.phase in ["walk", "stand", "boss", "bossIntro", "dawnT"]): return
	G.paused = true
	input.enabled = false
	input.clear()
	_free_mouse()
	ui.screen("pause")


func pick_dawn(i: int) -> void:
	if G.phase != "dawn": return
	play.take_dawn_card(i)
	enter_play()


## main.js leaveToTitle + titleBackdrop: the title over this seed's first street, a few lamps burning
func to_title() -> void:
	input.enabled = false
	input.clear()
	_fade_at = -1.0
	G.paused = false; G.pickPause = null; G.pickPauseWant = null; G.hitStop = 0.0; G.bossDeadT = 0.0; G.draft = null
	ui.mapBig = false
	for c in ui.toasts.get_children(): c.queue_free()
	var s := 1.0
	if screens.seed_edit != null and screens.seed_edit.text.is_valid_int(): s = float(screens.seed_edit.text)
	play.title_backdrop(s)
	ui.clearHints(); ui.hintShown.erase("move")
	ui.banner_want = 0.0; ui.banner_a = 0.0; ui.fade(false)
	_free_mouse()
	ui.screen("title")


func _free_mouse() -> void:
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE


func _on_focus_lost() -> void:
	if input.enabled and not JS.truthy(G.get("testMode")): pause()


## keys play.gd's input passes on (web code names): Esc pause / resume, H test HUD, M big map, 1-3 on the dawn screen
func on_key(code: String) -> void:
	match code:
		"Escape":
			if ui.screen_name == "pause": enter_play()
			elif input.enabled: pause()
		"KeyH": if ui.screen_name == null: ui.cycleHud()
		"KeyM": if ui.screen_name == null: ui.mapBig = not ui.mapBig
		"Digit1", "Digit2", "Digit3", "Numpad1", "Numpad2", "Numpad3":
			if ui.screen_name == "dawn":
				var i := int(code.right(1)) - 1
				if G.get("draft") != null and i < G.draft.size(): pick_dawn(i)
