class_name Spectate
extends RefCounted
## Co-op spectator view (view/spectate.js, v8.8). While your lamplighter is guttering or out, the camera can follow a
## standing teammate: a calm third-person chase view (smoothed, no bob, no shake), a label saying who you watch and how
## to switch. Guttering: it starts on its own a moment after you fall; moving (to crawl) takes you back to your own eyes.
## Out until dawn: it starts on its own. Click = next teammate, V = your own view / watch.
## View-only: it reads G and the input edges play.gd hands it; it never changes gameplay state or uses the gameplay RNG.

const PHASES := ["walk", "stand", "boss", "bossIntro"]
const DIST := 3.8
const HEIGHT := 2.3
const PITCH := -0.13
const MIN_BOOM := 0.9   # the teammate sits low in the frame, the street ahead above
const AUTO_DOWN := 2.5
const AUTO_OUT := 1.2   # s after you fall (guttering) / go out before the view switches on its own

var on := false
var id = null
var key := ""
var wait := 0.0
var chosen := false
var chosen_at := 0.0
var cam := {x = 0.0, y = 0.0, z = 0.0, yaw = 0.0, boom = DIST}
var snap := true
var wall := -1.0
var text_who := ""      # for the label (coop_hud.gd): "" = hidden
var text_keys := ""
var who_color := Color("#ffcf7a")
var watching := false


static func _ang(a: float) -> float: return atan2(sin(a), cos(a))


## the standing teammates you could watch, in id order
func mates(G: Dictionary) -> Array:
	var out: Array = (G.players if G.get("players") is Array else []).filter(func(P): return P != G.player and P.get("state", "up") == "up" and not JS.truthy(P.get("gone")))
	out.sort_custom(func(a, b): return float(a.id) < float(b.id))
	return out


## ev: {next, toggle, moving} input edges this frame. Returns the watched player (or null for your own view).
func update(G: Dictionary, ev := {}) -> Variant:
	# the auto-switch delays run on the wall clock (frame dt is capped, so a slow machine would stretch them)
	var w := Time.get_ticks_msec() / 1000.0
	var dt := clampf(w - (wall if wall >= 0 else w), 0, 1); wall = w
	var me = G.get("player")
	var can: bool = JS.truthy(G.get("coop")) and G.get("world") != null and G.phase in PHASES and me != null and me.get("state", "up") != "up"
	if not can:
		reset(); _label(G, null, false); return null
	var ms := mates(G)
	var k := "%s:%s" % [me.state, JS.num(me, "downAt")]
	if k != key:
		key = k; wait = AUTO_OUT if me.state == "out" else AUTO_DOWN; chosen = false
		if me.state == "down": on = false
	if wait > 0:
		wait -= dt
		if wait <= 0 and not chosen: on = true
	if ev.get("toggle", false):
		on = not on; chosen = true; wait = 0.0; snap = true
	if ev.get("next", false):
		chosen = true; wait = 0.0
		if not on: on = true; snap = true
		elif ms.size() > 1:
			var i := ms.find_custom(func(P): return JS.same(P.id, id))
			id = ms[(i + 1) % ms.size()].id; snap = true
	if ev.get("moving", false) and on and me.state == "down" and chosen_at > 0.4:
		on = false; chosen = true
	# a short grace after you switch it on so the key you were holding doesn't switch it straight back off
	chosen_at = chosen_at + dt if on else 0.0
	var T = null
	if on:
		for P in ms:
			if JS.same(P.id, id): T = P
	if on and T == null and ms.size():
		T = ms[0]; id = T.id; snap = true
	_label(G, T, ms.size() > 0)
	return T


func reset() -> void:
	on = false; id = null; key = ""; wait = 0.0; chosen = false; snap = true; chosen_at = 0.0


## the chase camera behind T: smoothed position and heading, pulled in where a building would block it
func pose(G: Dictionary, T: Dictionary, dt: float, camera: Camera3D) -> void:
	var C := cam
	var k := 1.0 if snap else 1.0 - exp(-dt * 3.5)
	var ty := JS.num(T, "y")
	if snap:
		C.yaw = JS.num(T, "yaw"); C.x = float(T.x); C.z = float(T.z); C.y = ty; C.boom = DIST
	C.yaw += _ang(JS.num(T, "yaw") - C.yaw) * (1.0 if snap else 1.0 - exp(-dt * 2.2))
	C.x += (T.x - C.x) * k; C.z += (T.z - C.z) * k; C.y += (ty - C.y) * k
	var bx := sin(C.yaw)
	var bz := cos(C.yaw)
	var want := DIST
	var d := 0.5
	while d <= DIST:
		if not World.walkable_at(G.world, C.x + bx * d, C.z + bz * d, 0.2):
			want = maxf(MIN_BOOM, d - 0.35); break
		d += 0.25
	C.boom += (want - C.boom) * (1.0 if want < C.boom or snap else 1.0 - exp(-dt * 1.5))   # pull in at once, ease back out
	snap = false
	var lift: float = HEIGHT * (0.55 + 0.45 * C.boom / DIST)
	camera.position = Vector3(C.x + bx * C.boom, C.y + lift, C.z + bz * C.boom)
	camera.rotation = Vector3(PITCH * (0.6 + 0.4 * C.boom / DIST), C.yaw, 0)


func _label(G: Dictionary, T, any: bool) -> void:
	var show: bool = JS.truthy(G.get("coop")) and G.get("world") != null and G.phase in PHASES and G.player.get("state", "up") != "up" and any
	text_who = ""; text_keys = ""; watching = show and T != null
	if show and T != null:
		var more := "Click: next teammate \u00B7 " if mates(G).size() > 1 else ""
		var back := "V or move: your view (crawl)" if G.player.state == "down" else "V: your view"
		text_who = str(T.name); text_keys = more + back
		who_color = Color(str(T.color)) if T.get("color") != null else Color("#ffcf7a")
	elif show: text_keys = "Click or V: watch a teammate"
