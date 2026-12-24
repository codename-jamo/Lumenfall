class_name Wisp
extends RefCounted
## rules/enemies/wisp.js. The Wisp: small, quick, shy of the beam. Spirals in, stops dead and flares (the tell), then
## lunges where you stood; touches and retreats. Called from Enemies.update_enemies with the steering state `sv`
## ({tx, tz, speed, want} in/out).


static func update_wisp(G: Dictionary, e: Dictionary, sv: Dictionary):
	var P: Dictionary = sv.P
	var D: Dictionary = sv.D
	var dpx: float = sv.dpx
	var dpz: float = sv.dpz
	var dP: float = sv.dP
	var guttering: bool = sv.guttering
	var beam = sv.beam
	var bell = Enemies.find_bell(G, e) if dP > 3 else null
	if bell != null:
		sv.tx = bell.x + cos(e.t * 2 + e.seed * 6) * 1.5; sv.tz = bell.z + sin(e.t * 2 + e.seed * 6) * 1.5
	var touching: bool = dP < D.radius + P.radius + 0.35
	var dPn: float = dP if dP != 0 else 1.0   # (dP || 1)
	if e.state == "retreat":
		sv.tx = e.x - dpx; sv.tz = e.z - dpz
		if e.t > e.retreatUntil: e.state = "approach"
	elif e.state == "tell":
		# the tell: it stops dead and flares, locked on to where you stood
		sv.want = false
		if guttering: e.state = "approach"
		elif e.t > e.tellEnd:
			var lx: float = e.lockX - e.x
			var lz: float = e.lockZ - e.z
			var l := GMath.hypot(lx, lz)
			if l == 0: l = 1
			e.ldx = lx / l; e.ldz = lz / l; e.state = "lunge"; e.lungeEnd = e.t + D.lungeTime
	elif e.state == "lunge":
		sv.speed = D.lungeSpeed; sv.tx = e.x + e.ldx * 10; sv.tz = e.z + e.ldz * 10
		e.vx = e.ldx * sv.speed; e.vz = e.ldz * sv.speed   # committed: no steering, no easing in
		if touching:
			G.hurtPlayer.call(D.touchDamage, e.x, e.z, "wisp", P)
			e.cd = D.touchCooldown; e.state = "retreat"; e.retreatUntil = e.t + D.retreatTime
		elif e.t > e.lungeEnd:
			e.state = "retreat"; e.retreatUntil = e.t + D.retreatTime * 0.5; e.cd = D.touchCooldown * 0.6
	elif bell == null and not guttering and touching and e.rise >= 1 and e.cd <= 0:
		G.hurtPlayer.call(D.touchDamage, e.x, e.z, "wisp", P)
		e.cd = D.touchCooldown; e.state = "retreat"; e.retreatUntil = e.t + D.retreatTime
	elif bell == null and not guttering and dP < D.lungeRange and dP > 1.2 and e.rise >= 1 and e.cd <= 0:
		e.state = "tell"; e.tellEnd = e.t + D.tellTime
		# lock on a little past you, so a lunge you don't dodge connects
		e.lockX = P.x + dpx / dPn * 0.8; e.lockZ = P.z + dpz / dPn * 0.8
		G.audio.playAt("wispTell", e.x, e.z)   # Godot: from the creature (the web plays it centred)
	elif bell == null:
		# spiral in
		var side: float = sin(e.t * 1.7 + e.seed * 10) * 2.5
		sv.tx = P.x + (-dpz / dPn) * side; sv.tz = P.z + (dpx / dPn) * side
	if e.beamed and e.state != "lunge" and e.state != "tell":
		# shy: dodge sideways out of the cone
		var bx: float = beam.dx
		var bz: float = beam.dz
		var cross: float = (e.x - beam.ox) * bz - (e.z - beam.oz) * bx
		var s := 1.0 if cross >= 0 else -1.0
		sv.tx = e.x + bz * s * 4 * D.beamShy - bx * 1.5; sv.tz = e.z - bx * s * 4 * D.beamShy - bz * 1.5
	e.y = 1.1 + sin(e.t * 5 + e.seed * 9) * 0.25 + (0.25 if e.state == "tell" else 0.0)


# bobbing height while watching / surging (the other states set it in update_wisp)
static func wisp_watch_y(e: Dictionary):
	e.y = 0.95 + sin(e.t * 2 + e.seed * 9) * 0.12


static func wisp_surge_y(e: Dictionary):
	e.y = 1.1 + sin(e.t * 5 + e.seed * 9) * 0.25
