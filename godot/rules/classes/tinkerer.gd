class_name Tinkerer
extends RefCounted
## rules/classes/tinkerer.js (v8.7 THE TINKERER, docs/TINKERER.md): pin, splice and trick. Traps are CONTROL, not
## damage: someone's beam still kills.
##  - Snap Traps (G.traps): thrown; ARMED only in connected Lit light (or a flare's Lit), OVERCLOCKED in Blazing; the
##    first Murk to step on one is PINNED (can't move, strike or snuff) and hurt. Never the Lamp-Eater. Cap, 90 s life.
##  - Decoy Lamps (G.decoys): a clockwork fake that Snuffers, nearby surges and the Lamp-Eater's lunge go for first;
##    once snuffed it bursts.
##  - Splices (G.splices): a brass wire that links a cut-off light to a connected one for a while (an extra chain
##    edge, Chain extraLinks). No light of its own.
##  - The Spring Lamp's puff and the Tripwire Post's wire run in lamps; the shared helpers (wire_partner, seg_dist)
##    live here.
## Host-authoritative: the host owns the lists. Every number: DATA.abilities (trap*, decoy*, splice*) and DATA.cards.
## Also the Tinkerer's three abilities (snap_trap, splice, decoy_lamp), assembled into the ability table by Classes.
## Line for line with the web build.


static func _A() -> Dictionary:
	return GameData.DATA.abilities


static var COPPER := [0.85, 0.38, 0.23]   # #d9603b, the Tinkerer's colour (never teal: teal is the Murk's)


static func _owner_of(G: Dictionary, id) -> Variant:
	var want = JS.or_(id, 0.0)
	for Q in JS.or_(G.get("players"), [G.player]):
		if JS.same(JS.or_(Q.get("id"), 0.0), want):
			return Q
	return null


## distance from (x, z) to the segment a-b
static func seg_dist(x: float, z: float, ax: float, az: float, bx: float, bz: float) -> float:
	var sx := bx - ax
	var sz := bz - az
	var l2 := sx * sx + sz * sz
	var t := ((x - ax) * sx + (z - az) * sz) / l2 if l2 > 1e-6 else 0.0
	t = 0.0 if t < 0 else (1.0 if t > 1 else t)
	return GMath.hypot(ax + sx * t - x, az + sz * t - z)


# ------------------------------------------------------------------ Snap Trap
## 0 cold (grey, does nothing), 1 armed (connected Lit, or a flare's Lit out in the dark), 2 overclocked (connected Blazing)
static func trap_power(G: Dictionary, x: float, z: float) -> float:
	var n := 0
	var flare := 0.0
	for s in G.lights:
		if JS.flag(s, "player") or not (s.get("lit") != null and float(s.lit) > 0):
			continue
		if (x - s.x) ** 2 + (z - s.z) ** 2 > s.lit * s.lit:
			continue
		if JS.flag(s, "connected"):
			n += 1
		elif JS.same(s.get("kind"), "flare"):
			flare = 1.0
	return 2.0 if n >= 2 else (1.0 if n >= 1 else flare)


static func trap_cap(P: Dictionary, l) -> float:
	return minf(_A().trapCapTotal, Cards.num("snap_trap", "max", l) + JS.or_(Cards.pnum(P, "spare_springs", "traps"), 0.0))


static func place_trap(G: Dictionary, P: Dictionary, x: float, z: float, l) -> Dictionary:
	G.traps = JS.or_(G.get("traps"), [])
	var xz := World.clamp_walkable(G.world, x, z, 0.3)
	x = xz[0]
	z = xz[1]
	var me = JS.or_(P.get("id"), 0.0)
	var mine: Array = G.traps.filter(func(t): return JS.same(t.owner, me))
	while mine.size() >= trap_cap(P, l):
		remove_trap(G, mine.pop_front(), "replaced")   # the oldest one folds up
	while G.traps.size() >= _A().trapCapTotal:
		remove_trap(G, G.traps[0], "replaced")
	G.trapSeq = JS.num(G, "trapSeq") + 1
	var t := {id = G.trapSeq, x = x, z = z, owner = me, l = l, until = G.time + _A().trapLife, power = trap_power(G, x, z), t0 = G.time}
	G.traps.append(t)
	G.stats.traps = JS.num(G.stats, "traps") + 1
	return t


static func remove_trap(G: Dictionary, t: Dictionary, why := "") -> void:
	G.traps = JS.or_(G.get("traps"), []).filter(func(q): return not JS.same(q, t))
	if why == "replaced" or why == "expired":
		Classes.fx_event(G, "puff", t.x, 0.2, t.z, 3.0, 0.6, true, 0.4)


## PINNED: can't move, strike or snuff for secs. burst: a kill while pinned bursts like a Blazing kill (Snap Trap III)
static func pin_enemy(G: Dictionary, e: Dictionary, secs: float, owner = null, burst = false) -> bool:
	if JS.truthy(e.dead) or JS.same(e.type, "lampEater"):
		return false
	if JS.same(e.type, "snuffer") and float(Cards.tlv(G, "barbed_jaws")) >= 3:
		secs *= 2   # Barbed Jaws III
	e.pinUntil = maxf(JS.num(e, "pinUntil"), G.time + secs)
	e.pinOwner = owner
	e.pinBurst = JS.truthy(burst)
	if e.state in ["tell", "lunge", "windup", "retreat"]:
		e.state = "approach"
	e.cd = maxf(JS.num(e, "cd"), 0.4)
	e.pz = 0.0
	e.px = 0.0
	e.vz = 0.0
	e.vx = 0.0
	G.stats.pins = JS.num(G.stats, "pins") + 1
	G.ui.caption(GameData.DATA.guide.captions.pinned, "cap:pinned")
	return true


static func _spring_trap(G: Dictionary, t: Dictionary, e: Dictionary) -> void:
	var O = _owner_of(G, t.owner)
	var secs: float = Cards.num("snap_trap", "pin", t.l) * (_A().trapGloam if JS.same(e.type, "gloam") else 1.0) * (_A().trapBlazing if t.power >= 2 else 1.0)
	pin_enemy(G, e, secs, O, t.l >= 3)
	G.damageEnemy.call(e, Cards.num("snap_trap", "dmg", t.l), "trap")
	remove_trap(G, t, "sprung")
	if G.audio.has_method("springThunk"): G.audio.playAt("springThunk", t.x, t.z, t.x, t.z)
	Classes.fx_event(G, "sparks", t.x, 0.4, t.z, 14.0, true, 3.0)
	Classes.fx_event(G, "ring", t.x, t.z, 0.9, COPPER[0], COPPER[1], COPPER[2])


## v8.9 pick up your own trap or decoy (hold E, rules/player): it folds up quietly and takes pickupRefund of that
## ability's full cooldown off what is left of it (a trap also frees its slot). Returns the seconds refunded.
static func tinker_refund(G: Dictionary, P: Dictionary, kind) -> float:
	var id := "decoy_lamp" if JS.same(kind, "decoy") else "snap_trap"
	var left := maxf(0.0, JS.num(JS.or_(P.get("cd"), {}), id) - G.time)
	var full = JS.or_(JS.or_(JS.or_(P.get("cdMax"), {}).get(id), Cards.num(id, "cd", maxf(1.0, float(Cards.lv(P, id))))), 0.0)
	return minf(left, full * _A().pickupRefund)


static func pick_up_tinker(G: Dictionary, P: Dictionary, obj: Dictionary, kind) -> float:
	if JS.same(kind, "decoy"):
		if not JS.has(JS.or_(G.get("decoys"), []), obj):
			return -1.0
		_end_decoy(G, obj)
	else:
		if not JS.has(JS.or_(G.get("traps"), []), obj):
			return -1.0
		remove_trap(G, obj, "picked")
	var back := tinker_refund(G, P, kind)
	if back > 0:
		var id := "decoy_lamp" if JS.same(kind, "decoy") else "snap_trap"
		P.cd[id] -= back
	Classes.fx_event(G, "sparks", obj.x, 0.4, obj.z, 10.0, true, 2.0)
	if G.audio.has_method("ratchet"): G.audio.playAt("ratchet", obj.x, obj.z, obj.x, obj.z, 2.0)
	G.stats.trapsPickedUp = JS.num(G.stats, "trapsPickedUp") + 1
	return back


# ------------------------------------------------------------------ Decoy Lamp
static func throw_decoy(G: Dictionary, P: Dictionary, x: float, z: float, l) -> Dictionary:
	G.decoys = JS.or_(G.get("decoys"), [])
	for d in G.decoys.duplicate():
		_end_decoy(G, d)   # one at a time: the old one folds up
	var xz := World.clamp_walkable(G.world, x, z, 0.4)
	x = xz[0]
	z = xz[1]
	G.decoySeq = JS.num(G, "decoySeq") + 1
	var d := {id = G.decoySeq, kind = "decoy", lit = true, x = x, z = z, owner = JS.or_(P.get("id"), 0.0), l = l, hold = Cards.num("decoy_lamp", "holds", l), p = 0.0, t0 = G.time}
	G.decoys.append(d)
	G.ui.caption(GameData.DATA.guide.captions.decoy, "cap:decoy")
	return d


static func nearest_decoy(G: Dictionary, x: float, z: float, R: float) -> Variant:
	var best = null
	var bd := R * R
	for d in JS.or_(G.get("decoys"), []):
		if not JS.flag(d, "lit"):
			continue
		var q: float = (d.x - x) ** 2 + (d.z - z) ** 2
		if q < bd:
			bd = q
			best = d
	return best


# surge Murk that were sent at the decoy go back to their lamp (if it still burns)
static func _end_decoy(G: Dictionary, d: Dictionary) -> void:
	d.lit = false
	G.decoys = JS.or_(G.get("decoys"), []).filter(func(q): return not JS.same(q, d))
	for e in G.enemies:
		if JS.same(e.get("goal"), d):
			var o = e.get("goalOrig")
			e.goal = o if JS.truthy(o) and not JS.same(o.get("lit"), false) and (not JS.same(o.get("kind"), "planted") or JS.has(G.lamps, o)) else null
			e.goalOrig = null


static func burst_decoy(G: Dictionary, d: Dictionary, why := "snuffed") -> float:
	_end_decoy(G, d)
	var R: float = _A().decoyRadius
	var dmg = Cards.num("decoy_lamp", "dmg", d.l)
	var n := 0.0
	for e in G.enemies:
		if JS.truthy(e.dead) or (e.x - d.x) ** 2 + (e.z - d.z) ** 2 > R * R:
			continue
		if d.l >= 3:
			pin_enemy(G, e, _A().decoyPin, _owner_of(G, d.owner), false)
		G.damageEnemy.call(e, dmg, "decoy")
		n += 1
	Classes.fx_event(G, "burst", d.x, d.z, R)
	Classes.fx_event(G, "sparks", d.x, 1.2, d.z, 30.0, true, 6.0)
	Classes.fx_event(G, "addShake", 0.2)
	if G.audio.has_method("decoyBurst"): G.audio.playAt("decoyBurst", d.x, d.z, d.x, d.z)
	G.stats.decoyBursts = JS.num(G.stats, "decoyBursts") + 1
	if why == "boss":
		G.ui.toast("The Lamp-Eater lunged at the decoy: no lamp to drink", "good")
	return n


# ------------------------------------------------------------------ Splice
const H_OF := {street = 3.4, lamp = 2.4, house = 2.4, hearth = 3.0, flare = 0.6, beacon = 3.0}


static func _cut_lights(G: Dictionary) -> Array:
	var out: Array = []
	for l in G.world.streetLamps:
		if JS.flag(l, "lit") and JS.same(l.get("connected"), false):
			out.append({obj = l, kind = "street", x = l.x, z = l.z})
	for l in G.lamps:
		if JS.flag(l, "lit") and JS.same(l.get("connected"), false):
			out.append({obj = l, kind = "lamp", x = l.x, z = l.z})
	return out


## the cut-off light you aim at, within R m (spliceCone degrees of your aim, or right beside you)
static func splice_target(G: Dictionary, P: Dictionary, R: float) -> Variant:
	var fx := -sin(float(P.yaw))
	var fz := -cos(float(P.yaw))
	var cos_max := cos(_A().spliceCone * PI / 180)
	var best = null
	var bs := INF
	for c in _cut_lights(G):
		var dx: float = c.x - P.x
		var dz: float = c.z - P.z
		var d := GMath.hypot(dx, dz)
		if d > R:
			continue
		var co := 1.0 if d < 0.5 else (dx * fx + dz * fz) / d
		if co < cos_max and d > 3:
			continue
		var s := d * (2 - co)
		if s < bs:
			bs = s
			best = c
	return best


## the nearest connected light within R m of the target, with no building in between
static func splice_anchor(G: Dictionary, tgt: Dictionary, R: float) -> Variant:
	var best = null
	var bd := R * R
	for nd in G.chain.nodes:
		if not JS.flag(nd, "connected") or JS.same(nd.get("obj"), tgt.obj) or JS.same(nd.get("kind"), "beacon"):
			continue
		var q: float = (nd.x - tgt.x) ** 2 + (nd.z - tgt.z) ** 2
		if q >= bd or Light.link_blocked(G.world, nd.x, nd.z, tgt.x, tgt.z):
			continue
		bd = q
		best = nd
	return best


static func make_splice(G: Dictionary, P: Dictionary, anchor: Dictionary, tgt: Dictionary, l) -> Dictionary:
	G.splices = JS.or_(G.get("splices"), [])
	G.spliceSeq = JS.num(G, "spliceSeq") + 1
	var s := {id = G.spliceSeq, a = anchor.obj, aKind = anchor.kind, b = tgt.obj, bKind = tgt.kind, owner = JS.or_(P.get("id"), 0.0), l3 = l >= 3,
		ax = anchor.x, az = anchor.z, ay = JS.or_(H_OF.get(anchor.kind), 2.4), bx = tgt.x, bz = tgt.z, by = JS.or_(H_OF.get(tgt.kind), 2.4), until = G.time + Cards.num("splice", "time", l), t0 = G.time}
	G.splices.append(s)
	G.ui.caption(GameData.DATA.guide.captions.splice, "cap:splice")
	G.stats.splices = JS.num(G.stats, "splices") + 1
	return s


static func _alive(G: Dictionary, o, kind) -> bool:
	if not JS.truthy(o):
		return false
	if JS.same(kind, "lamp"):
		return JS.flag(o, "lit") and JS.has(G.lamps, o)
	if JS.same(kind, "street"):
		return JS.flag(o, "lit")
	if JS.same(kind, "house"):
		return JS.same(o.get("state"), "saved")
	if JS.same(kind, "flare"):
		return JS.has(JS.or_(G.get("flares"), []), o)
	return true


## extra chain edges (Chain): live splices, and Tripwire Post III wires
static func extra_links(G: Dictionary) -> Array:
	var out: Array = []
	for s in JS.or_(G.get("splices"), []):
		out.append([s.a, s.b])
	for l in G.lamps:
		if JS.same(l.get("type"), "tripwire") and JS.flag(l, "lit") and JS.truthy(l.get("wireTo")) and JS.num(l, "wireLv") >= 3:
			out.append([l, l.wireTo])
	return out


# ------------------------------------------------------------------ Tripwire Post
## the nearest of the owner's other lit planted lamps within wireRange m (host and client both work it out)
static func wire_partner(G: Dictionary, lamp: Dictionary) -> Variant:
	var R: float = GameData.DATA.lamps.types.tripwire.wireRange
	var best = null
	var bd := R * R
	for o in G.lamps:
		if JS.same(o, lamp) or not JS.flag(o, "lit") or not JS.same(JS.or_(o.get("owner"), 0.0), JS.or_(lamp.get("owner"), 0.0)):
			continue
		var q: float = (o.x - lamp.x) ** 2 + (o.z - lamp.z) ** 2
		if q < bd:
			bd = q
			best = o
	return best


# ------------------------------------------------------------------ per step (host)
static func update_tinker(G: Dictionary, dt: float) -> void:
	var t: float = G.time
	if JS.truthy(G.get("traps")) and G.traps.size():
		for tr in G.traps.duplicate():
			if t > tr.until:
				remove_trap(G, tr, "expired")
				continue
			var was = tr.power
			tr.power = trap_power(G, tr.x, tr.z)
			if JS.truthy(tr.power) and not JS.truthy(was):
				if G.audio.has_method("ratchet"): G.audio.playAt("ratchet", tr.x, tr.z, tr.x, tr.z, 2.0)   # it just armed: a couple of clicks
			if not JS.truthy(tr.power):
				continue
			for e in G.enemies:
				if JS.truthy(e.dead) or e.rise < 1 or JS.same(e.type, "lampEater") or (e.get("pinUntil") != null and float(e.pinUntil) > t):
					continue
				var r: float = e.D.radius + _A().trapReach
				if (e.x - tr.x) ** 2 + (e.z - tr.z) ** 2 > r * r:
					continue
				_spring_trap(G, tr, e)
				break
	if JS.truthy(G.get("decoys")) and G.decoys.size():
		for d in G.decoys.duplicate():
			if JS.flag(d, "snuffing"):
				d.p += dt
			d.snuffing = false
			if d.p >= d.hold:
				burst_decoy(G, d, "snuffed")
				continue
			# a surge whose target is within decoySurge m goes for the decoy first
			var turned := 0
			for e in G.enemies:
				if JS.truthy(e.dead) or not JS.flag(e, "surge") or not JS.truthy(e.get("goal")) or JS.same(e.goal.get("kind"), "decoy") or JS.same(e.type, "snuffer") or JS.same(e.type, "lampEater"):
					continue
				if (e.goal.x - d.x) ** 2 + (e.goal.z - d.z) ** 2 > _A().decoySurge ** 2:
					continue
				e.goalOrig = e.goal
				e.goal = d
				turned += 1
			if turned and not JS.flag(d, "turnNoted"):
				d.turnNoted = true
				G.ui.toast("The surge turns toward the decoy", "good")
	if JS.truthy(G.get("splices")) and G.splices.size():
		for s in G.splices.duplicate():
			if t > s.until or not _alive(G, s.a, s.aKind) or not _alive(G, s.b, s.bKind):
				G.splices = G.splices.filter(func(q): return not JS.same(q, s))
				Classes.fx_event(G, "sparks", s.bx, s.by, s.bz, 8.0, true, 2.0)
				continue
			# Splice III: the wire shocks Murk that cross it
			if JS.truthy(s.l3):
				for e in G.enemies:
					if JS.truthy(e.dead) or e.rise < 1 or JS.num(e, "spliceT") > t:
						continue
					if seg_dist(e.x, e.z, s.ax, s.az, s.bx, s.bz) > _A().wireReach + e.D.radius * 0.5:
						continue
					e.spliceT = t + _A().spliceShockEvery
					G.damageEnemy.call(e, _A().spliceShock, "splice")
					Classes.fx_event(G, "sparks", e.x, 1.2, e.z, 8.0, true, 3.0)
					if G.audio.has_method("tripZap"): G.audio.playAt("tripZap", e.x, e.z, e.x, e.z)


# ------------------------------------------------------------------ the Tinkerer's abilities (FN entries, Classes)
# Each returns a reason string to refuse (no cooldown spent), or null.
static func snap_trap(G: Dictionary, P: Dictionary, l) -> Variant:
	var xz := Classes.aim_point(G, P, _A().trapRange)
	var x: float = xz[0]
	var z: float = xz[1]
	var t := place_trap(G, P, x, z, l)
	if G.audio.has_method("ratchet"): G.audio.playAt("ratchet", x, z, x, z, 3.0)
	if not JS.truthy(t.power):
		G.ui.hint(GameData.DATA.hints.trapCold, "trapCold")
	return null


static func splice(G: Dictionary, P: Dictionary, l) -> Variant:
	var R = Cards.num("splice", "range", l)
	var tgt = splice_target(G, P, R)
	if not JS.truthy(tgt):
		return "Aim at a cut-off lamp within %s m" % JS.str(R)
	var a = splice_anchor(G, tgt, R)
	if not JS.truthy(a):
		return "No connected light within %s m of that lamp" % JS.str(R)
	make_splice(G, P, a, tgt, l)
	if G.audio.has_method("splice"): G.audio.playAt("splice", tgt.x, tgt.z, tgt.x, tgt.z)
	Classes.fx_event(G, "sparks", tgt.x, 2.6, tgt.z, 14.0, true, 3.0)
	return null


static func decoy_lamp(G: Dictionary, P: Dictionary, l) -> Variant:
	var xz := Classes.aim_point(G, P, _A().decoyRange)
	var d := throw_decoy(G, P, xz[0], xz[1], l)
	if G.audio.has_method("ratchet"): G.audio.playAt("ratchet", d.x, d.z, d.x, d.z, 4.0)
	Classes.fx_event(G, "sparks", d.x, 1.2, d.z, 12.0, true, 3.0)
	return null


## a new night: everything the Tinkerer left out folds up
static func clear_tinker(G: Dictionary) -> void:
	G.traps = []
	G.decoys = []
	G.splices = []
	G.puffRings = []
