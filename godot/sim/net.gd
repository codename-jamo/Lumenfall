class_name Net
extends RefCounted
## Online co-op (net.js): a host-authoritative listen server. The HOST runs the whole night and sends every client a
## snapshot DATA.coop.snapshotHz times a second; a CLIENT moves its own lamplighter, sends its position and intents
## DATA.coop.inputHz times a second, and draws the host's world (Murk and teammates DATA.coop.interpDelay s in the past,
## interpolated; lamps / houses / chain as sent). The messages, rows and encodings are net.js's, field for field.
##
## Transport: Godot's ENet (UDP, reliable channel) instead of PeerJS / WebRTC. A game is found by the host's address
## (ip[:port]) instead of a five-letter code: same machine, the LAN, or the internet with the port forwarded (or a LAN
## overlay such as Tailscale). Steam lobbies can replace this layer later (docs/GODOT_PORT.md, M5). Polled: call
## poll() every frame (play.gd, tests/test_coop.gd), so two of these can run in one process.

const PORT := 24565
const ETYPES := ["wisp", "gloam", "snuffer", "lampEater"]
const ESTATES := ["approach", "retreat", "tell", "lunge", "windup", "roar", "drink", "lampTell", "lampLunge", "watch", "scatter"]
const PSTATES := ["up", "down", "out"]
const IKINDS := [null, "street", "house", "beacon", "revive", "restore", "pickup", "trapPickup"]
const SKINDS := [null, "hearth", "house", "beacon", "sanctuary"]
const MSG := {
	notFound = "No game answered at that address. Check it, and that your friend is still on the Host screen (and, over the internet, that their port %d is forwarded)." % PORT,
	full = "That game is full (or already started).",
	hostLeft = "The host left the game.",
	hostGone = "Lost touch with the host (no word for a while). Their connection may have dropped.",
	bad = "That is not an address. Use the one on your friend's Host screen, like 192.168.1.20.",
	port = "Could not open a game: port %d is in use (another game open?)." % PORT,
}

var G: Dictionary
var hooks: Dictionary            # name -> Callable (main.js's net hooks)
var C: Dictionary
var LTYPES: Array
var role = null                  # null | "host" | "client"
var peer: ENetMultiplayerPeer
var code = null                  # host: the address to give friends; client: the address joined
var status := ""
var error := ""
var peers: Array = []            # host: [{pid, id, name, rtt, open, seen, cls}]
var conn := false                # client: connected to the host
var welcomed := false
var localId := 0.0
var rtt := 0.0
var lobby: Array = []
var hostCls = null
var inGame := false
var seen := 0.0
var lastDrop = null
var lostWhy := ""
# host: snapshot clock and change tracking; client: interpolation buffer and input clock
var snapT := 0.0
var seq := 0
var lastStrings := {}
var fullT := 0.0
var events: Array = []
var stat := {sent = 0, bytes = 0, recv = 0, recvBytes = 0, t0 = 0.0, rate = 0.0, avgBytes = 0.0, lastBytes = 0}
var buf: Array = []
var offset = null
var inT := 0.0
var inp := {beam = false, use = false, sprint = false, my = 0.0, plantN = 0, cycleN = 0}
var lastSnap = null
var lastPicks = null
var pingT := 0.0
var joinT := 0.0
var port := PORT


func _init(g: Dictionary, h: Dictionary) -> void:
	G = g
	hooks = h
	C = GameData.DATA.coop
	LTYPES = GameData.DATA.lamps.types.keys()
	stat.t0 = now()


static func now() -> float: return Time.get_ticks_usec() / 1e6
static func r1(x) -> float: return GMath.js_round(float(x) * 10) / 10.0
static func r2(x) -> float: return GMath.js_round(float(x) * 100) / 100.0
static func r3(x) -> float: return GMath.js_round(float(x) * 1000) / 1000.0
static func k(id) -> String: return str(int(id))     # a player id as a JSON object key
static func flag_bits(b: bool, v: int) -> int: return v if b else 0


func _hook(name: String, ...a: Array) -> void:
	var f = hooks.get(name)
	if f is Callable and f.is_valid(): f.callv(a)


func setStatus(s: String, err := "") -> void:
	status = s; error = err
	_hook("onStatus")


func info() -> Dictionary:
	return {role = role, code = code, status = status, error = error, localId = localId, rtt = roundi(rtt),
		peers = peers.map(func(p): return {id = p.id, name = p.name, rtt = roundi(p.rtt), open = p.open}),
		snapRate = r1(stat.rate), snapBytes = roundi(stat.avgBytes), lastBytes = stat.lastBytes, inGame = inGame}


## The addresses a friend can use to reach this machine: LAN IPv4 first (192.168 / 10 / 172.16-31), then the rest.
static func local_addresses() -> Array:
	var lan: Array = []
	var other: Array = []
	for a in IP.get_local_addresses():
		if a.contains(":") or a.begins_with("127.") or a.begins_with("169.254."): continue
		var p := a.split(".")
		var priv: bool = a.begins_with("192.168.") or a.begins_with("10.") or (a.begins_with("172.") and int(p[1]) >= 16 and int(p[1]) <= 31)
		(lan if priv else other).append(a)
	return lan + other


## "192.168.1.20", "host:24600", "[::1]:24565" -> [host, port]; [] if it is not an address.
static func parse_address(s: String) -> Array:
	s = s.strip_edges()
	if s == "": return []
	var host := s
	var p := PORT
	if s.begins_with("["):
		var e := s.find("]")
		if e < 0: return []
		host = s.substr(1, e - 1)
		if s.length() > e + 2 and s[e + 1] == ":": p = int(s.substr(e + 2))
	elif s.count(":") == 1:
		host = s.get_slice(":", 0); p = int(s.get_slice(":", 1))
	if host == "" or p <= 0 or p > 65535: return []
	if host.contains(" "): return []
	return [host, p]


# ---------------------------------------------------------------- hosting
func host(p := PORT) -> Variant:
	close("restart")
	role = "host"; inGame = false; port = p
	peer = ENetMultiplayerPeer.new()
	var err := peer.create_server(p, int(C.maxPlayers) + 2)
	if err != OK:
		peer = null
		fail(MSG.port)
		return null
	peer.host.compress(ENetConnection.COMPRESS_ZSTD)
	peer.peer_connected.connect(_accept)
	peer.peer_disconnected.connect(func(pid): var q = _peer(pid); if q != null: dropPeer(q, "left"))
	var addrs := local_addresses()
	code = (addrs[0] if addrs.size() else "127.0.0.1") + ("" if p == PORT else ":%d" % p)
	setStatus("Waiting for your friend to join\u2026")
	pushLobby()
	return code


func _peer(pid: int) -> Variant:
	for q in peers:
		if q.pid == pid: return q
	return null


func _accept(pid: int) -> void:
	if role != "host": return
	var used := {0: true}
	for q in peers: used[int(q.id)] = true
	var id := 1
	while used.has(id): id += 1
	var p := {pid = pid, id = float(id), name = C.names[id % C.names.size()], rtt = 0.0, open = false, seen = now(), cls = null}
	if inGame or id >= int(C.maxPlayers):
		_send_raw(pid, JSON.stringify({k = "full"}))
		var pr := peer
		_later(0.3, func(): if pr == peer and peer != null: peer.disconnect_peer(pid))
		return
	p.open = true
	peers.append(p)
	sendTo(p, {k = "welcome", id = p.id, code = code})
	setStatus("%d lamplighters ready" % (peers.size() + 1))
	pushLobby()


func dropPeer(p: Dictionary, why: String) -> void:
	if not peers.has(p): return
	lastDrop = {id = p.id, why = why, at = now()}
	peers.erase(p)
	if peer != null and why != "left": peer.disconnect_peer(p.pid)
	pushLobby()
	_hook("onPeerLeft", p.id, why)
	if not inGame: setStatus(("%d lamplighters ready" % (peers.size() + 1)) if peers.size() else "Waiting for your friend to join\u2026")


func pushLobby() -> void:
	lobby = [{id = 0.0, name = C.names[0], cls = hostCls}]
	for p in peers: lobby.append({id = p.id, name = p.name, cls = p.cls})
	broadcast({k = "lobby", players = lobby})
	_hook("onLobby")


func roster() -> Array:
	return lobby.map(func(r): return {id = r.id, name = r.name, cls = r.cls, color = C.colors[int(r.id) % C.colors.size()]})


## v8.2 class pick in the lobby: one lamplighter per class (null clears); the host decides
func setClass(id, cls) -> bool:
	if cls != null and not GameData.DATA.classes.has(cls): return false
	if cls != null:
		for r in lobby:
			if not JS.same(r.id, id) and r.cls == cls:
				pushLobby()
				return false
	if JS.same(id, 0.0): hostCls = cls
	else:
		var p = null
		for q in peers:
			if JS.same(q.id, id): p = q
		if p == null: return false
		p.cls = cls
	pushLobby()
	return true


func onHostData(p: Dictionary, m) -> void:
	if not (m is Dictionary) or not m.has("k"): return
	match m.k:
		"ping": sendTo(p, {k = "pong", t = m.t})
		"pong": p.rtt = (now() - float(m.t)) * 1000
		"in": _hook("onInput", p.id, m)
		"pick": _hook("onPick", p.id, m.id)
		"cls":
			if inGame: return
			# a class someone already has: a joiner with none yet gets the first free one (they can still change it)
			if not setClass(p.id, m.get("c")) and p.cls == null:
				for c in GameData.DATA.classOrder:
					if not lobby.any(func(r): return r.cls == c):
						setClass(p.id, c)
						break
		"cpick", "ab", "later": _hook("onIntent", p.id, m)
		"bye": dropPeer(p, "left")


# ---------------------------------------------------------------- joining
func join(address: String) -> bool:
	close("restart")
	role = "client"; inGame = false; welcomed = false; conn = false
	var hp := parse_address(address)
	code = address.strip_edges()
	if hp.is_empty():
		fail(MSG.bad)
		return false
	peer = ENetMultiplayerPeer.new()
	var err := peer.create_client(hp[0], hp[1])
	if err != OK:
		peer = null
		fail(MSG.bad)
		return false
	peer.host.compress(ENetConnection.COMPRESS_ZSTD)
	peer.peer_connected.connect(func(pid): if pid == 1: conn = true; seen = now(); setStatus("Connected to %s. Waiting for the host to start\u2026" % code))
	peer.peer_disconnected.connect(func(pid): if pid == 1: _client_closed())
	joinT = now()
	setStatus("Connecting to %s\u2026" % code)
	return true


func _client_closed() -> void:
	if role != "client": return
	if welcomed: lost(MSG.hostLeft)
	else: fail(MSG.notFound); _teardown()


func onClientData(m) -> void:
	if not (m is Dictionary) or not m.has("k"): return
	match m.k:
		"welcome":
			localId = float(m.id); welcomed = true
			_hook("onJoined")
		"full":
			fail(MSG.full); _teardown()
			return
		"ping": send({k = "pong", t = m.t})
		"pong": rtt = (now() - float(m.t)) * 1000
		"lobby":
			lobby = m.players
			_hook("onLobby")
		"start":
			inGame = true; buf.clear(); offset = null; lastStrings = {}
			_hook("onStart", m)
		"s": onSnapshot(m)
		"dawn": _hook("onDawn", m)
		"picks": _hook("onPicks", m)
		"night":
			buf.clear()
			_hook("onNight", m)
		"end": _hook("onEnd", m)
		"bye": lost(MSG.hostLeft)


func lost(msg: String) -> void:
	if role != "client": return
	lostWhy = msg
	var was := inGame
	inGame = false
	_teardown()
	setStatus("", msg)
	_hook("onLost", msg, was)


func fail(msg: String) -> void:
	setStatus("", msg)
	_hook("onFail", msg)


# ---------------------------------------------------------------- plumbing
func _send_raw(pid: int, s: String) -> void:
	if peer == null or peer.get_connection_status() == MultiplayerPeer.CONNECTION_DISCONNECTED: return
	peer.set_target_peer(pid)
	peer.set_transfer_mode(MultiplayerPeer.TRANSFER_MODE_RELIABLE)
	peer.put_packet(s.to_utf8_buffer())


func sendTo(p: Dictionary, m) -> void:
	if p.open or (m is Dictionary and (m.k == "full" or m.k == "welcome")):
		_send_raw(p.pid, m if m is String else JSON.stringify(m, "", false))


func broadcast(m) -> int:
	var s: String = JSON.stringify(m, "", false)
	for p in peers: sendTo(p, s)
	return s.length()


func send(m) -> void:
	if role == "client" and conn: _send_raw(1, JSON.stringify(m, "", false))


## Every frame: pump ENet, read what arrived, ping every second (a peer silent for C.silentDrop s is gone).
func poll(_dt := 0.0) -> void:
	if peer == null: return
	peer.poll()
	while peer != null and peer.get_available_packet_count() > 0:
		var pid := peer.get_packet_peer()
		var raw := peer.get_packet().get_string_from_utf8()
		var m = JSON.parse_string(raw)
		if role == "host":
			var p = _peer(pid)
			if p != null:
				p.seen = now()
				onHostData(p, m)
		elif role == "client":
			seen = now()
			if m is Dictionary and m.get("k") == "s":
				stat.recv += 1; stat.recvBytes += raw.length(); stat.lastBytes = raw.length()
			onClientData(m)
	if peer == null: return
	var t := now()
	if role == "client" and not welcomed and t - joinT > float(C.joinTimeout):
		fail(MSG.notFound); _teardown()
		return
	if t - pingT < 1.0: return
	pingT = t
	if role == "host":
		for p in peers: sendTo(p, {k = "ping", t = t})
		for p in peers.duplicate():
			if t - float(p.seen) > float(C.silentDrop): dropPeer(p, "timeout")
	elif role == "client" and conn:
		send({k = "ping", t = t})
		if welcomed and t - seen > float(C.silentDrop): lost(MSG.hostGone)


func _teardown() -> void:
	var pr := peer
	peer = null; conn = false
	if pr != null:
		pr.poll()
		pr.close()


func close(why := "left") -> void:
	if role == "host":
		for p in peers: sendTo(p, {k = "bye", reason = "host"})
	elif role == "client": send({k = "bye", reason = why})
	if peer != null:
		peer.poll()   # flush the goodbyes
		# give ENet a moment to deliver them before the socket closes
		var pr := peer
		peer = null
		_later(0.15, func(): pr.poll(); pr.close())
	peers = []; conn = false; inGame = false; welcomed = false
	role = null


## run fn after sec seconds of the scene tree (or at once when there is none: a headless test's _init)
static func _later(sec: float, fn: Callable) -> void:
	var tree := Engine.get_main_loop() as SceneTree
	if tree != null and tree.root != null and tree.root.is_inside_tree(): tree.create_timer(sec).timeout.connect(fn)
	else: fn.call()


func peerById(id) -> Variant:
	for p in peers:
		if JS.same(p.id, id): return p
	return null


func toPlayer(P: Dictionary, m) -> void:
	var p = peerById(P.id)
	if p != null: sendTo(p, m)


# ---------------------------------------------------------------- host: snapshots
## events for every client (sounds, toasts, banners): flushed with the next snapshot
func event(ev: Array) -> void:
	if role == "host" and inGame and peers.size():
		events.append(ev)
		if events.size() > 120: events.pop_front()


func tickHost(dt: float) -> void:
	if role != "host" or not inGame: return
	var hz: float = C.snapshotHz
	snapT = minf(snapT + dt, 2 / hz)
	if snapT < 1 / hz: return
	snapT -= 1 / hz
	sendSnapshot()


## v8.2 per-player ability state on the snapshot row: [28] slot-1 cooldown left, [29] slot-2 left, [30] flags
## (1 overcharged, 2 shuttered, 4 solo flask full), [31] [32] the slots' full cooldowns
func _ability_row(P: Dictionary) -> Array:
	var s: Array = Cards.ability_slots(P)
	var cd: Dictionary = JS.or_(P.get("cd"), {})
	var mx: Dictionary = JS.or_(P.get("cdMax"), {})
	var left := func(id): return r1(maxf(0, JS.num(cd, id) - G.time)) if JS.truthy(id) else 0.0
	return [left.call(s[0]), left.call(s[1]),
		flag_bits(JS.num(P, "overT") > G.time, 1) | flag_bits(JS.num(P, "shutT") > G.time, 2) | flag_bits(float(JS.nn(P.get("flask"), 1.0)) > 0, 4),
		r1(JS.num(mx, s[0]) if JS.truthy(s[0]) else 0.0), r1(JS.num(mx, s[1]) if JS.truthy(s[1]) else 0.0)]


func _apply_ability_row(P: Dictionary, r: Array) -> void:
	if r.size() < 33: return
	var s: Array = Cards.ability_slots(P)
	if not JS.truthy(P.get("cd")): P.cd = {}
	if not JS.truthy(P.get("cdMax")): P.cdMax = {}
	if JS.truthy(s[0]):
		P.cd[s[0]] = G.time + float(r[28])
		if float(r[31]) > 0: P.cdMax[s[0]] = float(r[31])
	if JS.truthy(s[1]):
		P.cd[s[1]] = G.time + float(r[29])
		if float(r[32]) > 0: P.cdMax[s[1]] = float(r[32])
	var f := int(r[30])
	P.overT = G.time + 1 if f & 1 else 0.0
	P.shutT = G.time + 1 if f & 2 else 0.0
	P.flask = 1.0 if f & 4 else 0.0


func sendSnapshot() -> void:
	var W = G.world
	if W == null: return
	var DATA: Dictionary = GameData.DATA
	var hz: float = C.snapshotHz
	fullT -= 1 / hz
	var full := fullT <= 0
	if full: fullT = float(C.fullStateEvery)
	seq += 1
	var m := {k = "s", q = seq, tm = r3(G.time), ph = G.phase, pt = r2(G.phaseT), ni = G.night, sd = G.seed}
	var Prows: Array = []
	for P in G.players:
		var I = P.get("interact")
		var t = I.get("target") if I is Dictionary else null
		var row := [P.id, r2(P.x), r2(P.z), r3(P.yaw), r3(P.pitch), r1(P.oil), r2(P.glowR), r2(P.litR), r2(JS.num(P, "heat")),
			1 if JS.num(P, "lock") > 0 else 0, 1 if JS.truthy(P.get("beamOn")) else 0,
			PSTATES.find(P.get("state", "up")), r1(JS.num(P, "downT")), P.lamps, LTYPES.find(P.lampType), JS.num(P, "connLevel"),
			r1(JS.num(P, "oilRate")), 1 if JS.truthy(P.get("inCut")) else 0, r2(JS.num(P, "reviveP")),
			IKINDS.find(t.kind) if t != null else 0, r2(I.progress) if t != null else 0.0, str(t.get("label", "")) if t != null else "",
			1 if t != null and JS.same(t.get("afford"), false) else 0,
			SKINDS.find(P.get("station")), 1 if JS.truthy(P.get("stationDry")) else 0, 1 if JS.truthy(P.get("refilling")) else 0,
			1 if JS.truthy(P.get("atCap")) else 0, r2(JS.num(P, "y"))]
		row.append_array(_ability_row(P))
		Prows.append(row)
	m.P = Prows
	var Erows: Array = []
	for e in G.enemies:
		var D: Dictionary = e.D
		var sp := 0.0
		if e.state == "windup": sp = 1 - maxf(0, JS.num(e, "windEnd") - e.t) / float(D.windup)
		elif e.state == "tell": sp = 1 - maxf(0, JS.num(e, "tellEnd") - e.t) / float(D.tellTime)
		elif e.state == "lampTell": sp = 1 - maxf(0, JS.num(e, "tellEnd") - e.t) / JS.num(e, "tellDur", 1.0)
		var fl := flag_bits(JS.truthy(e.get("beamed")), 1) | flag_bits(JS.truthy(e.get("surge")), 2) | flag_bits(JS.truthy(e.get("dead")), 4) \
			| flag_bits(JS.truthy(e.get("phase2")), 8) | flag_bits(JS.num(e, "gutter") > 0, 16) | flag_bits(JS.num(e, "strikeT") > 0, 32) \
			| flag_bits(JS.num(e, "pinUntil") > G.time, 64)
		var row := [e.id, ETYPES.find(e.type), r2(e.x), r2(e.z), r2(e.yaw), r2(maxf(0, e.hp) / e.maxHp), ESTATES.find(e.state), e.lvl,
			r2(e.rise), fl, r2(sp), r2(JS.num(e, "scale", 1.0))]
		if e.type == "gloam" and e.state == "windup": row.append(r2(e.windYaw))
		elif e.type == "snuffer" and JS.truthy(e.get("target")) and e.rise >= 1:
			var o: Dictionary = e.target.obj
			var kd: String = e.target.kind
			var need: float = (D.snuffTimeHouse if kd == "house" else D.snuffTimeLamp) * Cards.snuff_slow(G, "house" if kd == "house" else "lamp")
			row.append_array([r2(JS.nn(o.get("lanternX"), o.x) if kd == "house" else o.x), r2(JS.nn(o.get("lanternZ"), o.z) if kd == "house" else o.z),
				1 if kd == "street" else 0, r2(minf(1, JS.num(e, "snuffT") / need))])
		elif e.type == "lampEater" and e.state in ["lampTell", "lampLunge", "drink"]:
			var l = e.get("drinkLamp") if e.state == "drink" else e.get("lungeLamp")
			if l != null: row.append_array([r2(l.x), r2(l.z)])
		Erows.append(row)
	m.E = Erows
	# street lamps: one char each (0 dead, 1 connected, 2 cut off; 3 embers, 4/5 dim-only connected/cut) + gutter timers;
	# houses: one char each (a found dark house 'e', a found lost one 'm'; saved houses always show)
	var L := ""
	for l in W.streetLamps:
		L += ("3" if JS.truthy(l.get("ember")) else "0") if not JS.truthy(l.get("lit")) else \
			(("4" if JS.truthy(l.get("connected")) else "5") if JS.truthy(l.get("dimOnly")) else ("1" if JS.truthy(l.get("connected")) else "2"))
	var H := ""
	for h in W.houses:
		var sn := JS.truthy(h.get("seen"))
		if h.state == "dark": H += "e" if sn else "d"
		elif h.state == "lost": H += "m" if sn else "l"
		elif JS.truthy(h.get("anchor")): H += "a" if JS.truthy(h.get("connected")) else "A"
		else: H += "c" if JS.truthy(h.get("connected")) else "s"
	if full or L != lastStrings.get("L"): m.L = L; lastStrings.L = L
	if full or H != lastStrings.get("H"): m.H = H; lastStrings.H = H
	var g: Array = []
	for l in W.streetLamps:
		if JS.truthy(l.get("lit")) and JS.num(l, "gutterT") > 0.01: g.append_array([l.id, r1(l.gutterT)])
	m.g = g
	m.pl = G.lamps.map(func(l): return [l.uid, LTYPES.find(l.type), r2(l.x), r2(l.z), 1 if JS.truthy(l.get("connected")) else 0, r1(JS.num(l, "gutterT")), JS.or_(l.get("owner"), 0.0)])
	var b: Dictionary = W.beacon
	m.B = [r3(JS.num(b, "progress")), 1 if JS.truthy(b.get("lit")) else 0, 1 if JS.truthy(b.get("connected")) else 0, 1 if JS.truthy(b.get("lighthouse")) else 0]
	m.hs = r3(G.chain.hearthScale)
	var S = G.surge
	var s = S.cur
	if s != null:
		var o = s.target.obj
		var kind: String = s.target.kind
		var key = (o.id if kind == "street" else o.uid if kind == "lamp" else o.id if kind == "house" else 0) if o is Dictionary else 0
		m.sg = [r2(s.ox), r2(s.oz), r3(s.dx), r3(s.dz), r2(s.len), r2(s.front), r2(s.alpha), 0 if s.phase == "warn" else 1, r2(s.t), kind, key,
			r2(s.target.x), r2(s.target.z), r1(JS.or_(s.target.get("y"), 3.0)), r1(JS.or_(s.get("warn"), DATA.surge.warn))]
	m.sc = S.count
	# v8: station reservoirs (shared), surge staging (hush, quiet window left, drag step)
	m.st = [r1(JS.nn(W.hearth.get("res"), DATA.stations.hearth.capacity))]
	for h in W.houses:
		if h.state == "saved" and JS.truthy(h.get("anchor")) and h.get("res") != null: m.st.append_array([h.id, r1(h.res)])
	if b.get("res") != null: m.st.append_array([-1, r1(b.res)])
	m.sx = [1 if S.hush else 0, r1(maxf(0, S.quietUntil - G.time)), S.drag]
	m.pk = G.pickups.map(func(p): return [r2(p.x), r2(p.z), 1 if p.get("from") == "hearth" else 0])
	var ns: Dictionary = G.nightStats
	m.ns = [ns.saved, ns.lost, ns.houses, r3(JS.num(ns, "reclaimed"))]
	if JS.truthy(G.get("cardsDirty")) or full:
		m.cards = {}; m.cls = {}
		for P in G.players:
			m.cards[k(P.id)] = P.cards; m.cls[k(P.id)] = P.cls
		G.cardsDirty = false
	# v8.2: the ember bar, its embers, everyone's waiting offers (card ids), flares and sanctuaries
	if JS.truthy(G.get("bar")): m.bar = [G.bar.v, G.bar.need, JS.num(G, "barPicks"), r1(JS.or_(G.bar.get("full"), -1.0))]
	m.be = []
	for e in JS.or_(G.get("barEmbers"), []): m.be.append_array([e.id, r2(e.x), r2(e.z)])
	if JS.truthy(G.get("offersDirty")) or full:
		m.of = {}
		for P in G.players: m.of[k(P.id)] = [JS.or_(P.get("offers"), []).map(func(o): return o.cards), JS.num(P, "owed")]
		G.offersDirty = false
	m.fl = JS.or_(G.get("flares"), []).map(func(f): return [f.id, r2(f.x), r2(f.z), r1(f.until - G.time), 1 if JS.truthy(f.get("connected")) else 0])
	m.sa = JS.or_(G.get("sanct"), []).map(func(q): return [q.id, r2(q.x), r2(q.z), r1(q.res), r1(q.cap), q.owner, r1(q.until - G.time)])
	# v8.7 Tinkerer: traps [id, x, z, power, owner], the decoy [id, x, z, snuff fraction], splices [id, a xyz, b xyz, left, l3]
	m.tr = JS.or_(G.get("traps"), []).map(func(t): return [t.id, r2(t.x), r2(t.z), t.power, t.owner])
	m.dc = JS.or_(G.get("decoys"), []).map(func(d): return [d.id, r2(d.x), r2(d.z), r2(d.p / d.hold)])
	m.sp = JS.or_(G.get("splices"), []).map(func(q): return [q.id, r2(q.ax), r2(q.ay), r2(q.az), r2(q.bx), r2(q.by), r2(q.bz), r1(q.until - G.time), 1 if JS.truthy(q.get("l3")) else 0])
	if events.size():
		m.ev = events; events = []
	# per-player messages (their own captions, sounds, oil ticks) ride on their copy
	var base: String = JSON.stringify(m, "", false)
	var bytes := base.length()
	for p in peers:
		var P = null
		for Q in G.players:
			if JS.same(Q.id, p.id): P = Q
		if P != null and JS.truthy(P.get("outbox")):
			var s2 := base.substr(0, base.length() - 1) + ",\"pv\":" + JSON.stringify(P.outbox, "", false) + "}"
			P.outbox = []
			sendTo(p, s2); bytes = maxi(bytes, s2.length())
		else: sendTo(p, base)
	var t := now()
	stat.sent += 1; stat.bytes += bytes; stat.lastBytes = bytes
	if t - stat.t0 >= 2:
		stat.rate = stat.sent / (t - stat.t0); stat.avgBytes = stat.bytes / maxf(1, stat.sent); stat.sent = 0; stat.bytes = 0; stat.t0 = t


# ---------------------------------------------------------------- client: input and snapshots
func noteInput(i: Dictionary) -> void:
	inp.beam = JS.truthy(i.get("beam")); inp.use = JS.truthy(i.get("use")); inp.sprint = JS.truthy(i.get("sprint"))
	inp.my = JS.num(i, "moveY")
	if JS.truthy(i.get("plantPressed")): inp.plantN += 1
	if JS.truthy(i.get("cyclePressed")): inp.cycleN += 1


func tickClient(dt: float) -> void:
	if role != "client" or not inGame: return
	var t := now()
	if t - stat.t0 >= 2:
		stat.rate = stat.recv / (t - stat.t0); stat.avgBytes = stat.recvBytes / maxf(1, stat.recv); stat.recv = 0; stat.recvBytes = 0; stat.t0 = t
	inT += dt
	if inT < 1 / float(C.inputHz): return
	inT = 0.0
	var P: Dictionary = G.player
	send({k = "in", x = r2(P.x), z = r2(P.z), y = r3(P.yaw), p = r3(P.pitch), b = 1 if inp.beam else 0, u = 1 if inp.use else 0,
		s = 1 if inp.sprint else 0, my = r2(inp.my), pl = inp.plantN, cy = inp.cycleN, h = r2(JS.num(P, "y")), ni = G.night})
	inp.plantN = 0; inp.cycleN = 0


func onSnapshot(m: Dictionary) -> void:
	if G.world == null or not JS.same(m.sd, G.seed) or not JS.same(m.ni, G.night): return   # a new night is on its way
	var t := now()
	var off: float = float(m.tm) - t
	# host clock estimate: track the fastest-arriving snapshots, drift slowly upward
	offset = off if offset == null else maxf(off, offset + (off - offset) * 0.02)
	var E := {}
	var Pm := {}
	for r in m.E: E[int(r[0])] = r
	for r in m.P: Pm[int(r[0])] = r
	buf.append({tm = float(m.tm), E = E, P = Pm})
	while buf.size() > 30: buf.pop_front()
	lastSnap = m
	apply(m)


func _player(id) -> Variant:
	for Q in G.players:
		if JS.same(Q.id, id) or int(Q.id) == int(id): return Q
	return null


## everything that is not interpolated: applied as it arrives
func apply(m: Dictionary) -> void:
	var W: Dictionary = G.world
	var DATA: Dictionary = GameData.DATA
	G.phase = m.ph
	G.phaseT = float(m.pt)
	# a teammate who left (the host dropped them; m.P lists every player) leaves our team list and the world too
	if G.players.size() > m.P.size():
		var ids := {}
		for r in m.P: ids[int(r[0])] = true
		G.players = G.players.filter(func(P): return P == G.local or ids.has(int(P.id)))
	# the local lamplighter: the host owns oil, heat, lamps, state; we own position
	for r in m.P:
		var P = _player(r[0])
		if P == null: continue
		P.oil = float(r[5]); P.glowR = float(r[6]); P.litR = float(r[7]); P.heat = float(r[8]); P.lock = 1.0 if r[9] else 0.0; P.hostBeam = JS.truthy(r[10])
		var ps: String = PSTATES[int(r[11])] if int(r[11]) >= 0 and int(r[11]) < 3 else "up"
		if ps != P.get("state", "up"):
			if ps == "down": P.downAt = G.time
			P.state = ps
		P.alive = ps == "up"
		P.downT = float(r[12]); P.lamps = float(r[13]); P.lampType = LTYPES[int(r[14])] if int(r[14]) >= 0 else "lamp"
		P.connLevel = float(r[15]); P.oilRate = float(r[16]); P.inCut = JS.truthy(r[17]); P.reviveP = float(r[18])
		P.inMurk = P.connLevel == 0 and ps == "up"
		P.station = SKINDS[int(r[23])] if int(r[23]) > 0 else null
		P.stationDry = JS.truthy(r[24]); P.refilling = JS.truthy(r[25]); P.atCap = JS.truthy(r[26])
		_apply_ability_row(P, r)
		# (newModels: teammates' replicas get it too, so their avatars kneel / reach up while relighting or reviving)
		var kind = IKINDS[int(r[19])] if int(r[19]) > 0 else null
		P.interact = {target = {kind = kind, label = r[21], afford = not JS.truthy(r[22]), obj = null} if kind != null else null, progress = float(r[20])}
		if P == G.player:
			if GMath.hypot(float(r[1]) - P.x, float(r[2]) - P.z) > 6: P.x = float(r[1]); P.z = float(r[2])   # the host moved us (or refused a move)
		else: P.beamOn = JS.truthy(r[10])
	# street lamps
	if m.has("L"):
		var L: String = m.L
		for i in mini(L.length(), W.streetLamps.size()):
			var l: Dictionary = W.streetLamps[i]
			var c := L[i]
			var lit := c != "0" and c != "3"
			var ember := c == "3"
			var dim := c == "4" or c == "5"
			if lit != JS.truthy(l.get("lit")) or ember != JS.truthy(l.get("ember")) or dim != JS.truthy(l.get("dimOnly")):
				if lit and not JS.truthy(l.get("lit")) and JS.truthy(l.get("ember")):
					l.flareAt = G.time; G.fx.sparks(l.x, 3.4, l.z, 10, true, 2)   # embers caught from the chain
				l.lit = lit; l.ember = ember; l.dimOnly = lit and dim
				Lamps.street_glass(G, l)
				if not lit: l.gutterT = 0.0; l.cutValue = 0.0
			l.connected = (c == "1" or c == "4") if lit else null
	var gm := {}
	for i in range(0, m.g.size(), 2): gm[int(m.g[i])] = float(m.g[i + 1])
	for l in W.streetLamps:
		if JS.truthy(l.get("lit")): l.gutterT = gm.get(int(l.id), 0.0)
	if m.has("H"):
		var Hs: String = m.H
		for i in mini(Hs.length(), W.houses.size()):
			var h: Dictionary = W.houses[i]
			var c := Hs[i]
			var st := "dark" if (c == "d" or c == "e") else "lost" if (c == "l" or c == "m") else "saved"
			h.seen = c != "d" and c != "l"
			if st != h.state:
				h.state = st
				W.glass.setAttr("aState", h.get("part"), [1.0 if st == "saved" else 2.0 if st == "lost" else 0.0])
			h.anchor = c == "a" or c == "A"
			h.connected = (c == "a" or c == "c") if st == "saved" else null
	# planted lamps
	var have := {}
	for r in m.pl:
		have[int(r[0])] = true
		var l = null
		for q in G.lamps:
			if int(q.uid) == int(r[0]): l = q
		if l == null: l = Lamps.plant_lamp(G, float(r[2]), float(r[3]), LTYPES[int(r[1])] if int(r[1]) >= 0 else "lamp", float(r[6]), {uid = float(r[0]), quiet = true})
		l.connected = JS.truthy(r[4]); l.gutterT = float(r[5])
	for l in G.lamps.duplicate():
		if not have.has(int(l.uid)): Lamps.remove_lamp(G, l, "quiet")
	var b: Dictionary = W.beacon
	if float(m.B[0]) > 0 and not (JS.num(b, "progress") > 0): W.glass.setAttr("aState", b.get("part"), [4.0])
	b.progress = float(m.B[0]); b.lit = JS.truthy(m.B[1]); b.connected = JS.truthy(m.B[2]); b.lighthouse = JS.truthy(m.B[3])
	G.beaconLinked = b.connected
	G.chain.hearthScale = float(m.hs)
	# surge
	var S = G.surge
	if m.has("sg"):
		var a: Array = m.sg
		var kind: String = a[9]
		var key = a[10]
		var obj = W.hearth
		if kind == "street":
			for l in W.streetLamps:
				if JS.same(l.id, key): obj = l
		elif kind == "lamp":
			obj = {lit = false, kind = "planted"}
			for l in G.lamps:
				if JS.same(l.uid, key): obj = l
		elif kind == "house":
			for h in W.houses:
				if JS.same(h.id, key): obj = h
		var cur = S.cur if S.cur != null else {foes = []}
		cur.merge({ox = float(a[0]), oz = float(a[1]), dx = float(a[2]), dz = float(a[3]), len = float(a[4]), front = float(a[5]), alpha = float(a[6]),
			phase = "roll" if a[7] else "warn", t = float(a[8]), warn = float(JS.or_(a[14], DATA.surge.warn)),
			target = {obj = obj, x = float(a[11]), z = float(a[12]), kind = kind, y = float(a[13])}}, true)
		if S.cur == null:
			S.cur = cur
			if G.surgeView.has_method("show"): G.surgeView.show()
	else: S.cur = null
	S.count = float(m.sc)
	if m.has("st"):
		W.hearth.res = float(m.st[0])
		for i in range(1, m.st.size(), 2):
			var h = W.beacon if int(m.st[i]) == -1 else null
			if h == null:
				for q in W.houses:
					if int(q.id) == int(m.st[i]): h = q
			if h != null: h.res = float(m.st[i + 1])
	if m.has("sx"): S.hush = JS.truthy(m.sx[0]); S.quietUntil = G.time + float(m.sx[1]); S.drag = float(m.sx[2])
	G.pickups = m.pk.map(func(p): return {x = float(p[0]), z = float(p[1]), kind = "charge", t = 0.0, from = "hearth" if p[2] else "lamp"})
	var ns: Dictionary = G.nightStats
	ns.saved = float(m.ns[0]); ns.lost = float(m.ns[1]); ns.houses = float(m.ns[2]); ns.reclaimed = float(m.ns[3])
	if m.has("cls"):
		for P in G.players:
			if m.cls.has(k(P.id)) and m.cls[k(P.id)] != null: P.cls = m.cls[k(P.id)]
	if m.has("cards"): _hook("onCards", m.cards)
	# v8.2 bar / embers / offers / flares / sanctuaries
	if m.has("bar"):
		if not JS.truthy(G.get("bar")): G.bar = {v = 0.0, need = 9.0, full = 0.0}
		G.bar.v = float(m.bar[0]); G.bar.need = float(m.bar[1]); G.barPicks = float(m.bar[2])
		G.bar.full = G.time - maxf(0, float(m.tm) - float(m.bar[3])) if float(m.bar[3]) >= 0 else 0.0
		if lastPicks != null and float(m.bar[2]) > float(lastPicks): G.bar.full = G.time
		lastPicks = m.bar[2]
	if m.has("be"):
		var old := {}
		for e in JS.or_(G.get("barEmbers"), []): old[int(e.id)] = e
		var list: Array = []
		for i in range(0, m.be.size(), 3):
			var id := int(m.be[i])
			var e = old.get(id, {id = float(id), seed = fmod(id * 0.618, 10.0), x = float(m.be[i + 1]), z = float(m.be[i + 2])})
			e.tx = float(m.be[i + 1]); e.tz = float(m.be[i + 2])
			list.append(e)
		G.barEmbers = list
	if m.has("of"):
		for P in G.players:
			var o = m.of.get(k(P.id))
			if o == null: continue
			# [the offers' card lists, owed]
			var offs: Array = o[0]
			var arr: Array = []
			for i in offs.size(): arr.append({id = float(i), cards = offs[i]})
			P.offers = arr; P.owed = float(o[1])
	if m.has("fl"):
		var prev := {}
		for f in JS.or_(G.get("flares"), []): prev[int(f.id)] = f
		G.flares = m.fl.map(func(f): return {id = f[0], x = float(f[1]), z = float(f[2]), until = G.time + float(f[3]), connected = JS.truthy(f[4]), lit = true, kind = "flare",
			t0 = prev[int(f[0])].t0 if prev.has(int(f[0])) else G.time})
	if m.has("sa"): G.sanct = m.sa.map(func(q): return {id = q[0], x = float(q[1]), z = float(q[2]), res = float(q[3]), cap = float(q[4]), owner = q[5], until = G.time + float(q[6])})
	if m.has("tr"): G.traps = m.tr.map(func(t): return {id = t[0], x = float(t[1]), z = float(t[2]), power = t[3], owner = t[4]})
	if m.has("dc"): G.decoys = m.dc.map(func(d): return {id = d[0], x = float(d[1]), z = float(d[2]), f = float(d[3]), kind = "decoy", lit = true})
	if m.has("sp"): G.splices = m.sp.map(func(q): return {id = q[0], ax = float(q[1]), ay = float(q[2]), az = float(q[3]), bx = float(q[4]), by = float(q[5]), bz = float(q[6]), until = G.time + float(q[7]), l3 = JS.truthy(q[8])})
	for ev in m.get("ev", []): _hook("onEvent", ev, false)
	for ev in m.get("pv", []): _hook("onEvent", ev, true)


## per frame on the client: Murk and teammates at (host time - interpDelay), interpolated between snapshots
func clientFrame(dt: float) -> void:
	if buf.is_empty() or offset == null:
		for e in G.enemies.duplicate(): drawEnemy(e, dt, null)
		return
	var rt: float = now() + offset - float(C.interpDelay)
	var a: Dictionary = buf[0]
	var b: Dictionary = buf[0]
	if rt >= buf[-1].tm:
		a = buf[-1]; b = buf[-1]
	else:
		for i in range(buf.size() - 1, 0, -1):
			if buf[i - 1].tm <= rt:
				a = buf[i - 1]; b = buf[i]
				break
	var kk := clampf((rt - a.tm) / (b.tm - a.tm), 0, 1) if b.tm > a.tm else 1.0
	var lerp_ := func(x, y): return float(x) + (float(y) - float(x)) * kk
	var lerpA := func(x, y):
		var d := float(y) - float(x)
		d = atan2(sin(d), cos(d))
		return float(x) + d * kk
	# teammates
	for P in G.players:
		if P == G.player: continue
		var ra = a.P.get(int(P.id))
		var rb = b.P.get(int(P.id), ra)
		if ra == null or rb == null: continue
		var nx: float = lerp_.call(ra[1], rb[1])
		var nz: float = lerp_.call(ra[2], rb[2])
		P.moving = minf(1.5, GMath.hypot(nx - P.x, nz - P.z) / maxf(1e-3, dt) / 4.4)
		P.x = nx; P.z = nz; P.yaw = lerpA.call(ra[3], rb[3]); P.pitch = lerp_.call(ra[4], rb[4]); P.y = lerp_.call(ra[27], rb[27])
		var B2: Dictionary = P.beam
		var st: Dictionary = JS.or_(P.get("stats0"), G.stats0)
		B2.on = JS.truthy(rb[10]) and P.get("state", "up") == "up"; B2.ox = P.x; B2.oz = P.z; B2.dx = -sin(P.yaw); B2.dz = -cos(P.yaw)
		B2.range = st.beamRange; B2.cos = cos(st.beamHalfAngle)
	# Murk: create, move, retire
	var latest: Dictionary = buf[-1].E
	var byId := {}
	for e in G.enemies: byId[int(e.id)] = e
	for id in latest:
		if byId.has(id): continue
		var r: Array = latest[id]
		if int(r[9]) & 4: continue   # already dissolving when we first heard of it
		var e := Enemies.spawn_enemy(G, ETYPES[int(r[1])] if int(r[1]) >= 0 else "wisp", float(r[2]), float(r[3]))
		e.id = float(id); e.yaw = float(r[4]); e.rise = float(r[8])
		byId[id] = e
	for i in range(G.enemies.size() - 1, -1, -1):
		if i >= G.enemies.size(): continue
		var e: Dictionary = G.enemies[i]
		var rl = latest.get(int(e.id))
		if rl == null and not e.dead: e.dead = true; e.deadT = 0.0
		var ra = a.E.get(int(e.id), rl)
		var rb = b.E.get(int(e.id), ra)
		if ra != null and rb != null and not e.dead:
			e.x = lerp_.call(ra[2], rb[2]); e.z = lerp_.call(ra[3], rb[3]); e.yaw = lerpA.call(ra[4], rb[4])
		drawEnemy(e, dt, rl)


func drawEnemy(e: Dictionary, dt: float, r) -> void:
	var D: Dictionary = e.D
	e.t += dt
	if r != null and (int(r[9]) & 4) and not e.dead: e.dead = true; e.deadT = 0.0
	if e.dead:
		e.deadT += dt
		if e.deadT >= GameData.DATA.enemies.dissolveTime: G.enemies.erase(e)
		return
	e.flash = maxf(0, e.flash - dt * 4)
	if r == null:
		if e.get("guttering") == null: e.guttering = false
		return
	var hp: float = float(r[5]) * e.maxHp
	if hp < e.hp - 0.05: e.flash = maxf(e.flash, 0.18)
	e.hp = hp
	var st: String = ESTATES[int(r[6])] if int(r[6]) >= 0 else "approach"
	var sp := float(r[10])
	var f9 := int(r[9])
	e.state = st; e.lvl = float(r[7]); e.rise = minf(1, maxf(e.rise, float(r[8]))); e.beamed = bool(f9 & 1); e.surge = bool(f9 & 2); e.phase2 = bool(f9 & 8)
	e.scale = float(r[11])
	e.guttering = bool(f9 & 16)
	e.pinUntil = G.time + 0.25 if f9 & 64 else 0.0
	if f9 & 32: e.strikeT = maxf(JS.num(e, "strikeT"), 0.2)
	else: e.strikeT = maxf(0, JS.num(e, "strikeT") - dt)
	if st == "windup": e.windEnd = e.t + (1 - sp) * float(D.windup)
	if st == "tell": e.tellEnd = e.t + (1 - sp) * float(D.tellTime)
	if st == "lampTell":
		e.tellDur = float(D.lungeTell); e.tellEnd = e.t + (1 - sp) * e.tellDur
	if e.type == "wisp": e.y = 1.1 + sin(e.t * 5 + e.seed * 9) * 0.25 + (0.25 if st == "tell" else 0.0)
	# the tells you need to read: a Gloam's swipe arc, a Snuffer's tether and ring, the Lamp-Eater's lamp tether
	var fx = G.fx
	if e.type == "gloam" and st == "windup" and r.size() > 12:
		var yaw := float(r[12])
		var half: float = float(D.attackArcDeg) * PI / 360
		var R: float = D.attackReach
		var w := sp
		fx.groundArc(e.x, e.z, R, yaw, half, 0.34, 0.03, 0.01, 0.01, 0.55, 9)
		fx.groundArc(e.x, e.z, R, yaw, half, 0.16, 1, 0.3, 0.08, 0.6 + 0.4 * w, 9)
		fx.groundArc(e.x, e.z, 0.9 + (R - 0.9) * w, yaw, half, 0.09, 1, 0.55, 0.2, 0.35 + 0.4 * w, 1)
	elif e.type == "snuffer" and r.size() > 14:
		var ex := float(r[12])
		var ez := float(r[13])
		var ey := 3.4 if r[14] else 2.4
		var f := float(r[15])
		e.snuffTgt = {x = ex, z = ez}   # v8.7 Linesman's Map III marks it on the map
		if f > 0.02: Enemies.mark_snuff(G, e.id, ex, ez, f)
		var close_ := GMath.hypot(ex - e.x, ez - e.z) < 1.6
		var pulse := 0.5 + 0.5 * sin(G.time * 14) if close_ else 0.0
		var s := sin(e.yaw)
		var c := cos(e.yaw)
		fx.dashLine(e.x + c * 0.6 + s * 0.3, 3.0, e.z - s * 0.6 + c * 0.3, ex, ey, ez, 0.13 if close_ else 0.09, 0.55, 1, 0.95,
			0.65 + 0.35 * pulse if close_ else 0.7, 0.45, -G.time * 3, false)
		if f > 0.02: fx.groundArc(ex, ez, 1.1, 0, PI * f, 0.12, 0.4, 0.95, 0.9, 0.85, maxf(1, GMath.js_round(12 * f)))
	elif e.type == "lampEater" and r.size() > 13:
		fx.dashLine(e.x, 3.4 * e.scale, e.z, float(r[12]), 2.4, float(r[13]), 0.14, 0.5, 1, 0.88, 0.5 + 0.5 * sin(G.time * 20), 0.5, G.time * 6, false)
