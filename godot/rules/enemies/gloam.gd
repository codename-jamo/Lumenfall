class_name Gloam
extends RefCounted
## rules/enemies/gloam.js. The Gloam: a hunched brute. Winds up a wide swipe (a telegraphed ground arc) and strikes the
## wedge in front of it. Called from Enemies.update_enemies with the steering state `sv` ({tx, tz, speed, want} in/out).


static func update_gloam(G: Dictionary, e: Dictionary, sv: Dictionary):
	var P: Dictionary = sv.P
	var D: Dictionary = sv.D
	var dpx: float = sv.dpx
	var dpz: float = sv.dpz
	var dP: float = sv.dP
	var guttering: bool = sv.guttering
	var bell = Enemies.find_bell(G, e) if dP > 3.5 else null
	e.shuffling = false
	if bell != null:
		sv.tx = bell.x; sv.tz = bell.z
		if GMath.hypot(bell.x - e.x, bell.z - e.z) < 1.5: sv.want = false
	if e.state == "windup":
		sv.want = false
		var w: float = 1 - maxf(0, e.windEnd - e.t) / D.windup
		var half: float = D.attackArcDeg * PI / 360
		var R: float = D.attackReach
		# the hit zone: a dashed arc at full reach + a solid front that sweeps out as the swipe winds up
		G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.34, 0.03, 0.01, 0.01, 0.55, 9)   # dark under-stroke: reads on lit cobbles too
		G.fx.groundArc(e.x, e.z, R, e.windYaw, half, 0.16, 1, 0.3, 0.08, 0.6 + 0.4 * w, 9)
		G.fx.groundArc(e.x, e.z, 0.9 + (R - 0.9) * w, e.windYaw, half, 0.09, 1, 0.55, 0.2, 0.35 + 0.4 * w, 1)
		for sg in [-1.0, 1.0]:
			var a: float = e.windYaw + sg * half
			G.fx.dashLine(e.x + sin(a) * 0.9, 0.06, e.z + cos(a) * 0.9, e.x + sin(a) * R, 0.06, e.z + cos(a) * R, 0.1, 1, 0.38, 0.1, 0.5 + 0.4 * w, 0.3, 0, true)
		if e.t > e.windEnd:
			e.state = "approach"; e.cd = D.attackCooldown; e.strikeT = 0.22
			var ang: float = atan2(dpx, dpz) - e.windYaw
			ang = atan2(sin(ang), cos(ang))
			var inWedge: bool = dP < R + P.radius and (absf(ang) < half + atan2(P.radius, maxf(0.3, dP)) or dP < 0.9)
			if inWedge: G.hurtPlayer.call(D.attackDamage, e.x, e.z, "gloam", P)
			G.audio.playAt("slam", e.x, e.z, 0.5)
			# the swipe itself: a spray of embers along the arc
			for i in 12:
				var a: float = e.windYaw - half + 2 * half * (i / 11.0)
				G.fx.ember(e.x + sin(a) * R * 0.85, 0.9, e.z + cos(a) * R * 0.85, sin(a) * 2, 0.5, cos(a) * 2, 0.6, true)
	elif bell == null and not guttering and dP < D.attackRange and e.cd <= 0 and e.rise >= 1:
		e.state = "windup"; e.windEnd = e.t + D.windup; e.windYaw = atan2(dpx, dpz); G.audio.playAt("growl", e.x, e.z)
		G.audio.playAt("telegraph", e.x, e.z, "gloam", D.windup)   # Godot: from the creature (the web plays it centred)
		e.shufN = JS.num(e, "shufN") + 1
	elif bell == null and dP < D.attackRange + 0.4 and e.rise >= 1 and (e.cd > 0 or guttering):
		# v8.11 between swings: a slow restless sidestep around you (one way per swing), keeping just inside its reach, rather
		# than standing still or shoving into you. The next swing still starts only when its cooldown is over, from where it is.
		var dir := 1.0 if int(JS.num(e, "shufN") + (0.0 if e.seed < 0.5 else 1.0)) % 2 else -1.0
		var ang: float = atan2(e.x - P.x, e.z - P.z) + dir * 0.7
		var keep: float = D.attackRange * D.shuffleKeep
		sv.tx = P.x + sin(ang) * keep; sv.tz = P.z + cos(ang) * keep; sv.speed = D.speed * D.shuffleSpeed
		e.shuffling = true
