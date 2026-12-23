class_name Sinks
extends RefCounted
## The outside hooks the rules call (G.fx, G.audio, G.ui, G.view, G.worldView, G.surgeView, G.input) for the headless
## simulation: every method is a no-op, with the JS method names, so a rules line `G.audio.playAt(...)` translates as is.
## The one thing that matters for parity is G.fx.rng: view/fx.js draws particle jitter from a seeded stream (777) that
## the rules also read, so Fx keeps every draw ember / sparks / puff / burst make, in the same order.
## The real view (M3) replaces these with nodes that draw; it must keep Fx's draws.


class Emitter extends RefCounted:
	func emit(...a: Array) -> void: pass
	func seg(...a: Array) -> void: pass
	func clear(...a: Array) -> void: pass


class Fx extends RefCounted:
	var rng := Rng.new(777)
	var glow := Emitter.new()
	var smoke := Emitter.new()
	var halos := Emitter.new()
	var lines := Emitter.new()
	var rays := Emitter.new()
	var shake := 0.0

	func reset(...a: Array) -> void: pass
	func groundArc(...a: Array) -> void: pass
	func dashLine(...a: Array) -> void: pass
	func ray(...a: Array) -> void: pass
	func addShake(...a: Array) -> void: pass
	func update(...a: Array) -> void: pass

	func ember(x = 0.0, y = 0.0, z = 0.0, dirx = 0.0, diry = 0.0, dirz = 0.0, spread = 1.5, hot = false) -> void:
		rng.range_(-spread, spread); rng.range_(0, spread * 1.2); rng.range_(-spread, spread); rng.range_(0.35, 0.8)
		if not hot: rng.range_(0.45, 0.7)
		rng.range_(0.06, 0.12)

	func sparks(x = 0.0, y = 0.0, z = 0.0, n = 0, hot = false, speed = 4.0) -> void:
		for i in int(n):
			rng.next(); rng.range_(-0.3, 1); rng.range_(0.4, 1); rng.range_(0.4, 1)
			ember(0, 0, 0, 0, 0, 0, 0.4, hot)

	func puff(x = 0.0, y = 0.0, z = 0.0, n = 6, size = 1.4, dark = true, rise = 0.8) -> void:
		for i in int(n):
			if dark: rng.range_(0.01, 0.05)
			rng.range_(-0.5, 0.5); rng.range_(0, 0.6); rng.range_(-0.5, 0.5); rng.range_(-0.4, 0.4); rng.range_(0.2, rise + 0.4); rng.range_(-0.4, 0.4); rng.range_(0.9, 1.8)

	func burst(...a: Array) -> void:
		for i in 40:
			rng.next(); rng.range_(3, 9); rng.range_(-0.3, 0.6); rng.range_(1, 6); rng.range_(0.3, 0.7); rng.range_(0.12, 0.25)


class Audio extends RefCounted:
	func playAt(...a: Array) -> void: pass
	func abilityDenied(...a: Array) -> void: pass
	func abilityReady(...a: Array) -> void: pass
	func barFull(...a: Array) -> void: pass
	func beaconBell(...a: Array) -> void: pass
	func beaconStart(...a: Array) -> void: pass
	func bellAbility(...a: Array) -> void: pass
	func burst(...a: Array) -> void: pass
	func cardTaken(...a: Array) -> void: pass
	func click(...a: Array) -> void: pass
	func cutTone(...a: Array) -> void: pass
	func dawn(...a: Array) -> void: pass
	func decoyBurst(...a: Array) -> void: pass
	func denied(...a: Array) -> void: pass
	func emberGrab(...a: Array) -> void: pass
	func emberSpawn(...a: Array) -> void: pass
	func flare(...a: Array) -> void: pass
	func flash(...a: Array) -> void: pass
	func growl(...a: Array) -> void: pass
	func houseLost(...a: Array) -> void: pass
	func houseSaved(...a: Array) -> void: pass
	func hurt(...a: Array) -> void: pass
	func jump(...a: Array) -> void: pass
	func land(...a: Array) -> void: pass
	func mend(...a: Array) -> void: pass
	func nightStart(...a: Array) -> void: pass
	func oilFlask(...a: Array) -> void: pass
	func overcharge(...a: Array) -> void: pass
	func overheat(...a: Array) -> void: pass
	func plant(...a: Array) -> void: pass
	func ratchet(...a: Array) -> void: pass
	func relinkChime(...a: Array) -> void: pass
	func sanctuary(...a: Array) -> void: pass
	func shutter(...a: Array) -> void: pass
	func splice(...a: Array) -> void: pass
	func springThunk(...a: Array) -> void: pass
	func steamHiss(...a: Array) -> void: pass
	func surgeSpent(...a: Array) -> void: pass
	func surgeWarn(...a: Array) -> void: pass
	func throwWhoosh(...a: Array) -> void: pass
	func tripZap(...a: Array) -> void: pass
	func unshutter(...a: Array) -> void: pass
	func win(...a: Array) -> void: pass
	func snuffedOut(...a: Array) -> void: pass
	func init(...a: Array) -> void: pass


class UI extends RefCounted:
	var hintShown := {}    # a JS Set: has(k) -> hintShown.has(k), add(k) -> hintShown[k] = true
	var sticky = null
	var mapRotate := false
	func banner(...a: Array) -> void: pass
	func caption(...a: Array) -> void: pass
	func clearHints(...a: Array) -> void: pass
	func fade(...a: Array) -> void: pass
	func flash(...a: Array) -> void: pass
	func hint(...a: Array) -> void: pass
	func hurt(...a: Array) -> void: pass
	func oilSpent(...a: Array) -> void: pass
	func persist(...a: Array) -> void: pass
	func pulseOil(...a: Array) -> void: pass
	func toast(...a: Array) -> void: pass
	func showDawn(...a: Array) -> void: pass
	func showEnd(...a: Array) -> void: pass


class Glass extends RefCounted:
	func setAttr(...a: Array) -> void: pass


class View extends RefCounted:
	func addLamp(...a: Array) -> void: pass
	func removeLamp(...a: Array) -> void: pass
	func uploadLights(...a: Array) -> void: pass


## The view builds the district's meshes and hangs the lamp-glass instancer on the world; the rules only write to it.
class WorldView extends RefCounted:
	func show(w = null, ...a: Array) -> void:
		if w is Dictionary:
			w.glass = Glass.new()
	func hide(...a: Array) -> void: pass


class SurgeView extends RefCounted:
	func update(...a: Array) -> void: pass


class InputState extends RefCounted:
	var isTouch := false
	var enabled := false
	## ui/input.js consume(): this frame's intents. Headless nothing is pressed; play/play_input.gd reads the devices.
	func consume(_first: bool = true) -> Dictionary:
		return {moveX = 0.0, moveY = 0.0, sprint = false, beam = false, use = false, plantPressed = false, cyclePressed = false,
			ab = [false, false], jump = false, pick = -1.0, later = false, lookX = 0.0, lookY = 0.0}
	func clear() -> void: pass
