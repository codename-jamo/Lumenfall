class_name Surges
extends RefCounted
## rules/surge.js (class Surges): every ~90-120 s a wave of Murk rolls out of the dark toward your frontier (the
## connected lamps furthest from the Hearth). Announced DATA.surge.warn s early: a horn, a marker at the screen edge,
## and a teal swell of smog where it starts. Surge Murk that reach the lamp snuff it (enemies/index.gd).
## Rules only (timing, fronts, targets, the telegraph through G.fx). JS fields are properties with the same names.

var night = null
var nextT := 1e9
var cur = null            # the surge being announced / rolling
var count := 0.0
var intensity := 0.0      # 0..1 for sound + fog
var hush := false         # v8 staging: the silence before the horn (audio reads it)
var quietUntil := -1.0    # v8: no roaming spawns until G.time passes this (after a surge is spent)
var drag := 0.0           # v8 anti-drag step (0 = none): surges grow the longer the night runs
var flickT := 0.0
var G = null              # this.G (set by update / view_update; marker reads it)
var lastFlicker = null    # G.surge.lastFlicker (written by flicker)


func _init() -> void:
	reset(null)


func reset(night_ = null):
	night = night_
	nextT = night_.surges.first if JS.truthy(night_) else 1e9
	cur = null
	count = 0.0
	intensity = 0.0
	hush = false
	quietUntil = -1.0
	drag = 0.0
	flickT = 0.0


# v8 anti-drag: the step for a night time (0 before DATA.surge.dragAfter)
func drag_step(t: float) -> float:
	var SD: Dictionary = GameData.DATA.surge
	return 0.0 if t < SD.dragAfter else minf(SD.dragMax, 1 + floor((t - SD.dragAfter) / SD.dragEvery))


func quiet(G_: Dictionary) -> bool:
	return G_.time < quietUntil


# v8.7 Linesman's Map (TEAM): the warning comes a few seconds earlier
func warn_time(G_: Dictionary) -> float:
	return GameData.DATA.surge.warn + float(JS.or_(Cards.tnum(G_, "linesman", "warn"), 0.0))


# QA + tutorial: announce one now
func force(_G = null):
	if cur == null: nextT = minf(nextT, GameData.DATA.surge.warn)


func update(G_: Dictionary, dt: float):
	G = G_
	if not JS.truthy(night): return
	var DATA: Dictionary = GameData.DATA
	var SD: Dictionary = DATA.surge
	# anti-drag: a night that runs long grows its surges a step every dragEvery s (caption the first time)
	var dg := drag_step(JS.num(G_.nightStats, "time"))
	if dg > drag:
		if drag == 0 and G_.phase == "walk":
			G_.ui.caption(DATA.hints.drag, "cap:drag"); G_.ui.toast("The night drags on: the surges grow", "bad")
		drag = dg
		if cur == null and nextT < 1e8: nextT = minf(nextT, maxf(SD.warn + SD.hush + 1, gap(G_) * 0.5))
	hush = false
	var WT := warn_time(G_)
	if G_.phase == "walk" and cur == null:
		var held: bool = JS.truthy(G_.get("tut")) and not JS.flag(G_.tut, "surgeOk")
		if not held: nextT -= dt
		else: nextT = maxf(nextT, WT + 0.5)
		# the hush: ambience cuts out a few seconds before the horn
		hush = nextT <= WT + SD.hush and not held
		if nextT <= WT: announce(G_)
	var s = cur
	if s != null:
		s.t += dt
		if s.phase == "warn" and s.t >= float(JS.or_(s.get("warn"), SD.warn)): release(G_, s)
		if s.phase == "roll":
			s.front = minf(s.len, s.front + SD.speed * dt)
			var alive := 0
			for e in s.foes:
				if not e.dead: alive += 1
			if (alive == 0 and s.t > SD.warn + 3) or s.t > SD.warn + 45: finish(G_, s)
		# smog rolling off the front
		var fx: float = s.ox + s.dx * s.front
		var fz: float = s.oz + s.dz * s.front
		if G_.fx.rng.next() < dt * 24 and s.alpha > 0.2:
			var lat: float = (G_.fx.rng.next() - 0.5) * 16
			G_.fx.puff(fx - s.dz * lat, G_.fx.rng.next() * 3, fz + s.dx * lat, 1, 2.6, true, 0.6)
		var want: float = minf(1, s.t / 2) if s.phase == "warn" else (0.0 if (s.front >= s.len - 0.5 or s.t > SD.warn + 14) else 1.0)
		s.alpha += (want - s.alpha) * minf(1, dt * 1.5)
		draw_target(G_, s)
		if s.phase == "warn": flicker(G_, s, dt)
	# intensity: how close the current surge is to you (choir, fog)
	var k := 0.0
	if s != null:
		var fx: float = s.ox + s.dx * s.front
		var fz: float = s.oz + s.dz * s.front
		var d := GMath.hypot(fx - G_.player.x, fz - G_.player.z)
		k = maxf(0, 1 - d / 45) * s.alpha
		if s.phase == "warn": k = maxf(k, 0.35 * s.alpha)
	intensity += (k - intensity) * minf(1, dt * 2)


# the telegraph: which light (and its links) this surge will hit. A pulsing teal ring + pillar on the lamp, its links
# pulsing teal. Strong during the warning, faint while the wave rolls, gone once the lamp is out.
func draw_target(G_: Dictionary, s: Dictionary):
	var o: Dictionary = s.target.obj
	if s.target.kind == "hearth" or JS.same(o.get("lit"), false) or (o.get("kind") == "planted" and not JS.has(G_.lamps, o)): return
	var fx = G_.fx
	var warn: bool = s.phase == "warn"
	var p := 0.5 + 0.5 * sin(G_.time * (9 if warn else 5))
	var a := 0.6 + 0.4 * p if warn else 0.35 + 0.2 * p
	var x: float = s.target.x
	var z: float = s.target.z
	var y: float = float(JS.or_(s.target.get("y"), 3.0))
	fx.groundArc(x, z, 1.4 + 0.5 * p, G_.time * 1.5, PI, 0.3, 0.37, 0.95, 0.88, a, 10, 0.07)
	fx.groundArc(x, z, 2.6 + 0.6 * (1 - p), -G_.time, PI, 0.16, 0.37, 0.95, 0.88, a * 0.6, 16, 0.07)
	if warn: fx.dashLine(x, 0.1, z, x, y + 3.5, z, 0.24, 0.45, 1, 0.92, a, 0.5, -G_.time * 4, false)
	for L in G_.chain.links:
		if not JS.truthy(L[2]) or (not JS.same(L[0].obj, o) and not JS.same(L[1].obj, o)): continue
		fx.dashLine(L[0].x, 0.065, L[0].z, L[1].x, 0.065, L[1].z, 0.28, 0.37, 0.95, 0.88, a * 0.9, 0.3, G_.time * 3, true)


# v8 staging: during the warning the lights flicker in a wave along the chain from its root toward the target lamp
# (each light dips as the wave passes: chain.js flareOf reads dipAt).
func flicker(G_: Dictionary, s: Dictionary, dt: float):
	flickT -= dt
	if flickT > 0: return
	var SD: Dictionary = GameData.DATA.surge
	flickT = SD.flickerEvery
	var o = s.target.obj
	var nodes: Array = G_.chain.nodes
	var nd = null
	for n in nodes:
		if JS.same(n.obj, o):
			nd = n
			break
	if nd == null: return
	var path: Array = []
	var k := 0
	while nd != null and k < 200:
		path.append(nd)
		if JS.truthy(nd.get("root")) or nd.parent < 0: break
		var pi := int(nd.parent)
		nd = nodes[pi] if pi < nodes.size() else null
		k += 1
	path.reverse()
	for i in path.size():
		var n: Dictionary = path[i]
		if n.kind != "hearth" and n.kind != "beacon": n.obj.dipAt = G_.time + i * SD.flickerHop
	G_.surge.lastFlicker = {t = G_.time, n = float(path.size())}


# the gap until the next surge, shrunk by the anti-drag step
func gap(G_: Dictionary) -> float:
	var SD: Dictionary = GameData.DATA.surge
	var ev: Array = night.surges.every
	var base: float = ev[0] + G_.rng.next() * (ev[1] - ev[0])
	return maxf(SD.dragMinGap, base / (1 + SD.dragFreq * drag)) if drag else base


func pick_target(G_: Dictionary) -> Dictionary:
	var fr: Array = G_.chain.frontier
	if fr.is_empty(): return {obj = G_.world.hearth, x = G_.world.hearth.x, z = G_.world.hearth.z, kind = "hearth"}
	# one of the furthest few connected lamps, weighted toward the ones whose loss would cut off the most (thin lines pay)
	var SD: Dictionary = GameData.DATA.surge
	var k := mini(int(SD.targetPool), fr.size())
	var w := {}
	for i in k: w[i] = 1 + SD.cutWeight * JS.num(fr[i].obj, "cutValue")
	var nd: Dictionary = fr[int(G_.rng.weighted(w))]
	return {obj = nd.obj, x = nd.x, z = nd.z, kind = nd.kind, y = 3.4 if nd.kind == "street" else 2.4}


func announce(G_: Dictionary):
	var DATA: Dictionary = GameData.DATA
	var W: Dictionary = G_.world
	var nav: Dictionary = W.nav
	var SD: Dictionary = DATA.surge
	var H: Dictionary = W.hearth
	var tgt := pick_target(G_)
	var dist := Nav.field_to(nav, tgt.x, tgt.z, G_.time, 0)
	# origin: a dark, reachable spot originMin-originMax m (on foot) from the target, preferably deeper than it
	var best = null
	var bs := -INF
	var awayX: float = tgt.x - H.x
	var awayZ: float = tgt.z - H.z
	var al := GMath.hypot(awayX, awayZ)
	if al == 0: al = 1
	var Ps: Array = G_.players if JS.truthy(G_.get("players")) else [G_.player]
	for kk in 500:
		var c := int(floor(G_.rng.next() * dist.size()))
		var d := dist[c]
		if d == 65535 or d < SD.originMin or d > SD.originMax: continue
		var x := Nav.cell_x(nav, c)
		var z := Nav.cell_z(nav, c)
		if JS.truthy(Chain.reclaimed_at(G_, x, z)): continue
		var near := false
		for P in Ps:
			if GMath.hypot(x - P.x, z - P.z) < 14:
				near = true
				break
		if near: continue
		var score: float = ((x - tgt.x) * awayX + (z - tgt.z) * awayZ) / al / 40 + G_.rng.next() * 0.6
		if score > bs:
			bs = score; best = {x = x, z = z}
	if best == null:
		nextT = 20.0
		return
	var dx: float = tgt.x - best.x
	var dz: float = tgt.z - best.z
	var len := GMath.hypot(dx, dz)
	if len == 0: len = 1
	cur = {phase = "warn", t = 0.0, warn = warn_time(G_), ox = best.x, oz = best.z, dx = dx / len, dz = dz / len, len = maxf(0, len - 7), front = 0.0, alpha = 0.0,
		target = tgt, foes = [], n = GMath.js_round((night.surges.size + night.surges.grow * count) * float(JS.or_(G_.get("coopScale"), 1.0)) * (1 + SD.dragSize * drag))}
	flickT = 0.4
	nextT = 1e9
	if G_.audio.has_method("surgeWarn"): G_.audio.surgeWarn()
	G_.ui.caption(DATA.guide.captions.surge, "cap:surge")
	G_.ui.toast("A surge is coming!", "bad")
	G_.stats.surges = JS.num(G_.stats, "surges") + 1


# v8.10 the First Round tutorial: announce a surge of n Murk from (ox, oz) at a given light (no random draws)
func announce_at(G_: Dictionary, tgt: Dictionary, ox: float, oz: float, n: float):
	var dx: float = tgt.x - ox
	var dz: float = tgt.z - oz
	var len := GMath.hypot(dx, dz)
	if len == 0: len = 1
	cur = {phase = "warn", t = 0.0, warn = warn_time(G_), ox = ox, oz = oz, dx = dx / len, dz = dz / len, len = maxf(0, len - 7), front = 0.0, alpha = 0.0,
		target = tgt, foes = [], n = n}
	flickT = 0.4
	nextT = 1e9
	if G_.audio.has_method("surgeWarn"): G_.audio.surgeWarn()
	G_.ui.toast("A surge is coming!", "bad")
	G_.stats.surges = JS.num(G_.stats, "surges") + 1


func release(G_: Dictionary, s: Dictionary):
	s.phase = "roll"; s.t = GameData.DATA.surge.warn
	var N: Dictionary = night
	var nav: Dictionary = G_.world.nav
	var dist := Nav.field_to(nav, s.target.x, s.target.z, G_.time, 0)
	var i := 0
	while i < s.n:
		var sw: Dictionary = N.surges.weights.duplicate()
		if JS.truthy(sw.get("snuffer")): sw.snuffer *= float(Run.snuffer_scale(G_))   # v8.5 pacing
		var type: String = G_.rng.weighted(sw)
		var lat: float = (i - (s.n - 1) / 2.0) * 1.4
		var back: float = G_.rng.range_(0, 4)
		var x: float = s.ox - s.dz * lat - s.dx * back
		var z: float = s.oz + s.dx * lat - s.dz * back
		if not is_finite(Nav.path_dist(nav, dist, x, z)):
			x = s.ox; z = s.oz
		var e := Enemies.spawn_enemy(G_, type, x, z)
		e.surge = s; e.goal = s.target.obj; e.rise = 0.3 + 0.05 * i
		s.foes.append(e)
		i += 1
	if G_.audio.has_method("growl"): G_.audio.growl(true)


func finish(G_: Dictionary, s: Dictionary):
	var DATA: Dictionary = GameData.DATA
	cur = null; count += 1
	nextT = gap(G_)
	# the valley after the peak: no roaming spawns for a while
	quietUntil = G_.time + DATA.surge.quiet
	if G_.phase == "walk":
		G_.ui.caption(DATA.hints.surgeQuiet, "cap:surgeQuiet")
		if G_.audio.has_method("surgeSpent"): G_.audio.surgeSpent()
	if JS.truthy(G_.get("tut")): G_.tut.surgeDone = true
	for e in s.foes:
		if not e.dead:
			e.surge = null; e.goal = null


# co-op client: the host's surge (net.js fills this.cur from snapshots); only the telegraph, smog puffs and intensity
func view_update(G_: Dictionary, dt: float):
	G = G_
	var s = cur
	if s != null and s.phase == "warn": flicker(G_, s, dt)
	if s != null:
		var fx: float = s.ox + s.dx * s.front
		var fz: float = s.oz + s.dz * s.front
		if G_.fx.rng.next() < dt * 24 and s.alpha > 0.2:
			var lat: float = (G_.fx.rng.next() - 0.5) * 16
			G_.fx.puff(fx - s.dz * lat, G_.fx.rng.next() * 3, fz + s.dx * lat, 1, 2.6, true, 0.6)
		draw_target(G_, s)
	var k := 0.0
	if s != null:
		var fx: float = s.ox + s.dx * s.front
		var fz: float = s.oz + s.dz * s.front
		k = maxf(0, 1 - GMath.hypot(fx - G_.player.x, fz - G_.player.z) / 45) * s.alpha
		if s.phase == "warn": k = maxf(k, 0.35 * s.alpha)
	intensity += (k - intensity) * minf(1, dt * 2)


# marker for the UI: where it comes from, and whether it is still a warning
func marker() -> Variant:
	var s = cur
	if s == null: return null
	var o: Dictionary = s.target.obj
	var alive: bool = not (JS.same(o.get("lit"), false) or (o.get("kind") == "planted" and G != null and not JS.has(G.lamps, o)))
	return {x = s.ox + s.dx * s.front, z = s.oz + s.dz * s.front, warn = s.phase == "warn", t = maxf(0, float(JS.or_(s.get("warn"), GameData.DATA.surge.warn)) - s.t), tx = s.target.x, tz = s.target.z,
		targetKind = s.target.kind, targetAlive = alive, targetCut = JS.num(o, "cutValue")}
