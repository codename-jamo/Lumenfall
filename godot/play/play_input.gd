class_name PlayInput
extends "res://sim/sinks.gd".InputState
## ui/input.js for keyboard and mouse: the same keys, the same queued presses and the same consume() the simulation
## reads each step. Mouse look needs the cursor captured (the web's pointer lock): a click captures it, Esc frees it.

const KEY_TURN := 2.4           # rad/s for the arrow keys
const STEP := 1.0 / 60.0

var keys := {}                  # held keys by web code name ("KeyW", "ShiftLeft", ...)
var mouse_beam := false
var look_dx := 0.0
var look_dy := 0.0
var plant_q := false
var cycle_q := false
var ab_q := [false, false]
var jump_q := false
var pick_q := -1
var later_q := false
var sens := 1.0
var on_key: Callable           # (code) -> void, for Esc / H / Tab and the menus

const NAMES := {
	KEY_W: "KeyW", KEY_A: "KeyA", KEY_S: "KeyS", KEY_D: "KeyD", KEY_E: "KeyE", KEY_Q: "KeyQ", KEY_F: "KeyF",
	KEY_R: "KeyR", KEY_X: "KeyX", KEY_H: "KeyH", KEY_M: "KeyM", KEY_V: "KeyV", KEY_SPACE: "Space",
	KEY_UP: "ArrowUp", KEY_DOWN: "ArrowDown", KEY_LEFT: "ArrowLeft", KEY_RIGHT: "ArrowRight",
	KEY_1: "Digit1", KEY_2: "Digit2", KEY_3: "Digit3", KEY_KP_1: "Numpad1", KEY_KP_2: "Numpad2", KEY_KP_3: "Numpad3",
	KEY_ESCAPE: "Escape", KEY_TAB: "Tab", KEY_ENTER: "Enter",
}


func locked() -> bool:
	return Input.mouse_mode == Input.MOUSE_MODE_CAPTURED


func handle(e: InputEvent) -> void:
	if e is InputEventKey:
		var code: String = NAMES.get(e.physical_keycode, "")
		if e.physical_keycode == KEY_SHIFT:
			code = "ShiftRight" if e.location == KEY_LOCATION_RIGHT else "ShiftLeft"
		if code == "": return
		if not e.pressed:
			keys.erase(code)
			return
		if e.echo and code in ["KeyQ", "KeyF", "KeyR", "Space", "Digit1", "Digit2", "Digit3", "KeyX"]: return
		keys[code] = true
		if enabled:
			match code:
				"KeyQ": ab_q[0] = true
				"KeyF": ab_q[1] = true
				"Space": jump_q = true
				"Digit1", "Numpad1": pick_q = 0
				"Digit2", "Numpad2": pick_q = 1
				"Digit3", "Numpad3": pick_q = 2
				"KeyX": later_q = true
		if code == "KeyR" and not e.echo: cycle_q = true
		if on_key.is_valid(): on_key.call(code)
	elif e is InputEventMouseButton:
		if e.pressed:
			if not enabled: return
			if not locked():
				Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
			match e.button_index:
				MOUSE_BUTTON_LEFT: mouse_beam = true
				MOUSE_BUTTON_RIGHT: plant_q = true
				MOUSE_BUTTON_XBUTTON1: ab_q[0] = true
				MOUSE_BUTTON_XBUTTON2: ab_q[1] = true
		elif e.button_index == MOUSE_BUTTON_LEFT:
			mouse_beam = false
	elif e is InputEventMouseMotion:
		if enabled and locked():
			look_dx += e.relative.x
			look_dy += e.relative.y


func focus_lost() -> void:
	keys.clear(); mouse_beam = false


func consume(first: bool = true) -> Dictionary:
	var k := keys
	var mx := 0.0
	var my := 0.0
	if enabled:
		if k.has("KeyW") or k.has("ArrowUp"): my += 1
		if k.has("KeyS") or k.has("ArrowDown"): my -= 1
		if k.has("KeyD"): mx += 1
		if k.has("KeyA"): mx -= 1
	var mouse_scale := 0.0022 * sens
	var out := {
		moveX = mx, moveY = my,
		sprint = enabled and (k.has("ShiftLeft") or k.has("ShiftRight")),
		beam = enabled and mouse_beam,
		use = enabled and k.has("KeyE"),
		plantPressed = false, cyclePressed = false, ab = [false, false], jump = false, pick = -1.0, later = false,
		lookX = 0.0, lookY = 0.0,
	}
	if first:
		out.lookX = look_dx * mouse_scale if enabled else 0.0
		out.lookY = look_dy * mouse_scale if enabled else 0.0
		look_dx = 0.0; look_dy = 0.0
		out.plantPressed = enabled and plant_q; out.cyclePressed = enabled and cycle_q
		out.ab = [ab_q[0], ab_q[1]] if enabled else [false, false]; out.jump = enabled and jump_q
		out.pick = float(pick_q) if enabled else -1.0; out.later = enabled and later_q
		plant_q = false; cycle_q = false; ab_q = [false, false]; jump_q = false; pick_q = -1; later_q = false
	if enabled:
		var turn := 0.0
		if k.has("ArrowRight"): turn += KEY_TURN
		if k.has("ArrowLeft"): turn -= KEY_TURN
		out.lookX += turn * STEP * minf(1.6, sens)
	return out


func clear() -> void:
	look_dx = 0.0; look_dy = 0.0; plant_q = false; cycle_q = false; ab_q = [false, false]; jump_q = false
	pick_q = -1; later_q = false; mouse_beam = false
