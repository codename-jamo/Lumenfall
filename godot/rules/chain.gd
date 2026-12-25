class_name Chain
extends RefCounted
## rules/chain.js: the chain of light (Reclaim's big rule). Light sources form a network rooted at the Hearth:
## a source is CONNECTED when its ring (Dim radius) touches the Hearth's ring or another connected source's ring.
## Connected lamps burn steadily and refill your oil; a source that gets CUT OFF gutters (shrinks, flickers teal)
## and dies after DATA.chain.gutterTime s unless it is reconnected. Saved houses never die, they just shrink.
## Line for line with the web build (tests/test_chain.gd against tools/trace_chain.mjs).
##
## Node objects (node.obj) are the live street lamp / lamp / house / hearth / beacon Dictionaries: identity matters
## (is_same / JS.same), never compare them with ==.


static func make_chain() -> Dictionary:
	return {nodes = [], sig = "", t = 0.0, reclaimT = 0.0, reclaimed = 0.0, blockFrac = [], hearthScale = 1.0, links = [], frontier = [],
		reclaimedCells = null, connectedCount = 0.0, cutCount = 0.0, changed = 0.0, edges = [], roots = [], events = [], bridges = 0.0, looped = 0.0,
		exposedCount = 0.0, lastRelink = null, lastCut = null}


## nominal link radius of each kind (the Dim ring at full strength)
static func link_radius(G: Dictionary, kind: String, obj) -> float:
	var DATA: Dictionary = GameData.DATA
	var st: Dictionary = G.stats0
	var C: Dictionary = DATA.chain
	if kind == "hearth": return DATA.hearth.dimRadius * G.chain.hearthScale
	var tb := JS.num(st, "linkBonus")   # Long Thread (TEAM): every light links from further
	if kind == "street": return DATA.streetLamps.dimRadius * st.lampRadius + tb
	if kind == "lamp":
		var ring = JS.or_(Lamps.lamp_num(G, obj, "ring"), 1.0) if obj.type == "long" else 1.0
		var link = JS.or_(Lamps.lamp_num(G, obj, "link"), 0.0) if obj.type == "long" else 0.0
		return DATA.lamps.types[obj.type].dimRadius * st.lampRadius * ring + link + JS.num(obj, "linkBonus") + tb
	if kind == "house": return DATA.houses.lightDimRadius * st.houseRadius + tb
	if kind == "flare": return DATA.abilities.flareDim
	if kind == "beacon":
		var B: Dictionary = DATA.beacon
		var b: Dictionary = obj
		var r: float = B.litRadiusEnd if JS.truthy(b.get("lit")) else B.litRadiusStart + (B.litRadiusEnd - B.litRadiusStart) * b.progress
		return maxf(C.beaconLinkRadius, r * 1.3)
	return 0.0


## Roots: the Hearth, plus every saved house the chain has reached this night (an ANCHOR).
static func _collect(G: Dictionary) -> Array:
	var W: Dictionary = G.world
	var out: Array = []
	out.append({kind = "hearth", obj = W.hearth, x = W.hearth.x, z = W.hearth.z, key = "H", root = true})
	for l in W.streetLamps:
		if JS.truthy(l.get("lit")): out.append({kind = "street", obj = l, x = l.x, z = l.z, key = "s" + JS.str(l.id)})
	for l in G.lamps:
		if JS.truthy(l.get("lit")):
			if l.get("uid") == null:
				G.lampUid = JS.num(G, "lampUid") + 1
				l.uid = G.lampUid
			out.append({kind = "lamp", obj = l, x = l.x, z = l.z, key = "p" + JS.str(l.uid)})
	for f in JS.or_(G.get("flares"), []):
		out.append({kind = "flare", obj = f, x = f.x, z = f.z, key = "f" + JS.str(f.id)})
	for h in W.houses:
		if h.state == "saved": out.append({kind = "house", obj = h, x = h.lightX, z = h.lightZ, key = "h" + JS.str(h.id), root = JS.flag(h, "anchor")})
	out.append({kind = "beacon", obj = W.beacon, x = W.beacon.x, z = W.beacon.z, key = "B"})
	for n in out:
		n.r = link_radius(G, n.kind, n.obj)
	return out


## links need line of sight (v8.2): the beacon and the Hearth sit in open squares, test their centres too
static func _link_blocked_nodes(W, a: Dictionary, b: Dictionary) -> bool:
	return Light.link_blocked(W, a.x, a.z, b.x, b.z)


## BFS from every root. Returns hop counts (-1 = not reached) and the BFS parent.
static func _reach_roots(nodes: Array, adj: Array) -> Dictionary:
	var n := nodes.size()
	var hop := PackedInt32Array()
	hop.resize(n)
	hop.fill(-1)
	var parent := PackedInt32Array()
	parent.resize(n)
	parent.fill(-1)
	var q: Array = []
	for i in n:
		if JS.flag(nodes[i], "root"):
			hop[i] = 0
			q.append(i)
	var qi := 0
	while qi < q.size():
		var i: int = q[qi]
		for ed in adj[i]:
			var to: int = ed.to
			if hop[to] < 0:
				hop[to] = hop[i] + 1
				parent[to] = i
				q.append(to)
		qi += 1
	return {hop = hop, parent = parent}


static func _rep(nodes: Array, V: int, i: int) -> int:
	return V if JS.flag(nodes[i], "root") else i


## Tarjan on the chain with every root merged into one virtual root V (so two roots = two ways home).
## Finds BRIDGES (a link whose loss cuts something off), each light's cutValue (how many lights its loss would cut off:
## the articulation value Snuffers hunt for) and which lights are EXPOSED (some single lost link or lamp other than
## themselves would cut them off) vs LOOPED (two independent ways home).
static func _analyse(nodes: Array, adj: Array, edges: Array, connected: Array) -> Dictionary:
	var n := nodes.size()
	var V := n
	var disc := PackedInt32Array(); disc.resize(n + 1); disc.fill(-1)
	var low := PackedInt32Array(); low.resize(n + 1)
	var sz := PackedInt32Array(); sz.resize(n + 1)
	var par := PackedInt32Array(); par.resize(n + 1); par.fill(-1)
	var order: Array = []
	var sep := PackedByteArray(); sep.resize(n + 1)
	var cut_val := PackedInt32Array(); cut_val.resize(n + 1)
	var bridge := PackedByteArray(); bridge.resize(edges.size())
	# adjacency of the contracted graph: [to, edgeId]
	var cadj: Array = []
	for i in n + 1:
		cadj.append([])
	for e in edges.size():
		var a: int = edges[e][0]
		var b: int = edges[e][1]
		if not connected[a] or not connected[b]: continue
		var ra := _rep(nodes, V, a)
		var rb := _rep(nodes, V, b)
		if ra == rb: continue
		cadj[ra].append([rb, e])
		cadj[rb].append([ra, e])
	var T := 0
	# iterative DFS
	var stack: Array = [[V, -1, 0]]
	disc[V] = T; low[V] = T; T += 1
	order.append(V)
	sz[V] = 0
	while stack.size() > 0:
		var top: Array = stack[stack.size() - 1]
		var u: int = top[0]
		if top[2] < cadj[u].size():
			var ve: Array = cadj[u][top[2]]
			top[2] += 1
			var v: int = ve[0]
			var e: int = ve[1]
			if e == top[1]: continue
			if disc[v] < 0:
				disc[v] = T; low[v] = T; T += 1
				par[v] = u
				sz[v] = 0 if v == V else (0 if nodes[v].kind == "beacon" else 1)   # weight(v)
				order.append(v)
				stack.append([v, e, 0])
			else:
				low[u] = mini(low[u], disc[v])
		else:
			stack.pop_back()
			if stack.size() > 0:
				var p: int = stack[stack.size() - 1][0]
				var pe: int = top[1]
				low[p] = mini(low[p], low[u])
				sz[p] += sz[u]
				if low[u] > disc[p]:
					bridge[pe] = 1
					sep[u] = 1
				if low[u] >= disc[p] and p != V:
					cut_val[p] += sz[u]
					sep[u] = 1
	# exposed: inside any separable subtree (discovery order = parents first)
	var exposed := PackedByteArray(); exposed.resize(n + 1)
	for u in order:
		if u != V:
			exposed[u] = 1 if (sep[u] != 0 or (par[u] >= 0 and exposed[par[u]] != 0)) else 0
	return {bridge = bridge, exposed = exposed, cutVal = cut_val}


# new Map(nodes.map((nd, i) => [nd.obj, i])).get(o): the last node holding that object, -1 = undefined
static func _obj_idx(nodes: Array, o) -> int:
	var r := -1
	for i in nodes.size():
		if JS.same(nodes[i].obj, o): r = i
	return r


## view = a co-op client: who is connected, the anchors, gutter timers and the Hearth's size come from the host's
## snapshots (net.js); this only rebuilds the links, loops, cascade juice and reclaimed ground for drawing.
static func update_chain(G: Dictionary, dt: float, view := false) -> void:
	var W = G.world
	var DATA: Dictionary = GameData.DATA
	var C: Dictionary = DATA.chain
	var ch: Dictionary = G.chain
	if W == null: return
	# the Hearth burns lower each minute after hearth.lowStart (so waiting there never brings dawn)
	var Hd: Dictionary = DATA.hearth
	var t: float = G.nightStats.time
	if not view: ch.hearthScale = 1.0 if JS.flag(W, "steadyHearth") else maxf(Hd.minScale, 1 - Hd.shrinkPerMin * maxf(0, t - Hd.lowStart) / 60.0)   # steadyHearth: the First Round
	if ch.hearthScale < 1 and not JS.flag(ch, "lowNoted") and G.phase in ["walk", "stand"]:
		ch.lowNoted = true
		G.ui.caption(DATA.guide.captions.hearthLow, "cap:hearthLow")

	var nodes := _collect(G)
	var n := nodes.size()
	var slack: float = C.touchSlack
	var adj: Array = []
	for i in n:
		adj.append([])
	var edges: Array = []
	for i in n:
		for j in range(i + 1, n):
			var a: Dictionary = nodes[i]
			var b: Dictionary = nodes[j]
			var R: float = a.r + b.r + slack
			var dx: float = a.x - b.x
			var dz: float = a.z - b.z
			if dx * dx + dz * dz <= R * R and not _link_blocked_nodes(W, a, b):
				var e := edges.size()
				edges.append([i, j])
				adj[i].append({to = j, e = e})
				adj[j].append({to = i, e = e})
	# v8.7 Tinkerer wires (Splice, Tripwire Post III): extra links, drawn as wires by tinker.js, not as ground links
	var extra_from := edges.size()
	if not view:
		var ex = Tinkerer.extra_links(G)
		if ex != null and ex.size() > 0:   # (ex != null: only matters while tinkerer.gd is a stub)
			for pair in ex:
				var i := _obj_idx(nodes, pair[0])
				var j := _obj_idx(nodes, pair[1])
				if i < 0 or j < 0 or i == j: continue
				var e := edges.size()
				edges.append([i, j])
				adj[i].append({to = j, e = e})
				adj[j].append({to = i, e = e})
	var rr := _reach_roots(nodes, adj)
	var hop: PackedInt32Array = rr.hop
	var parent: PackedInt32Array = rr.parent
	var conn := 0
	var cut := 0
	var H: Dictionary = W.hearth
	var was_conn: Array = []
	for i in n:
		var nd: Dictionary = nodes[i]
		var o: Dictionary = nd.obj
		var was = o.get("_vc") if view else o.get("connected")
		was_conn.append(JS.same(was, true))
		if view:
			o.connected = true if nd.kind == "hearth" else JS.same(o.get("connected"), true)
			o._vc = o.connected
		else:
			o.connected = hop[i] >= 0
		nd.connected = o.connected
		nd.parent = float(parent[i])
		nd.depth = GMath.hypot(nd.x - H.x, nd.z - H.z)
		if nd.kind == "beacon": continue
		# a saved house the chain reaches becomes an anchor for the rest of the night
		if not view and nd.kind == "house" and o.connected and not JS.flag(o, "anchor"):
			o.anchor = true
			nd.root = true
			if G.phase in ["walk", "stand"]:
				G.ui.caption(DATA.guide.captions.anchor, "cap:anchor")
				G.ui.toast("The %s house anchors your chain" % str(o.name), "good")
		if o.connected: conn += 1
		else: cut += 1
		if not JS.same(was, o.connected): ch.changed = G.time
		if not o.connected and (nd.kind == "street" or nd.kind == "lamp") and JS.num(o, "gutterT") > 0.6:
			G.ui.caption(DATA.guide.captions.cutoff, "cap:cutoff")
			if not ch.get("cutNoted", false) and G.get("fr") == null:   # once a night at most: this runs on every chain update
				ch.cutNoted = true
				if G.ui.has_method("story"): G.ui.story("cut")
		if o.connected and nd.kind != "hearth" and nd.kind != "house" and JS.num(o, "gutterT") == 0 and not JS.flag(o, "joined"):
			o.joined = true
			if nd.kind == "street": G.ui.caption(DATA.guide.captions.connected, "cap:connected")
	ch.nodes = nodes
	ch.edges = edges
	ch.connectedCount = float(conn)
	ch.cutCount = float(cut)
	if not view: _relight_embers(G, nodes)
	ch.roots = nodes.filter(func(nd): return JS.flag(nd, "root"))

	# ---- relink cascade + blackout wave (juice; gameplay already happened above)
	_cascade(G, nodes, adj, was_conn)

	# guttering: cut-off lamps shrink and die; reconnecting resets them (when the relink wave reaches them).
	if not view:
		for nd in nodes:
			var o: Dictionary = nd.obj
			if nd.kind == "street" or nd.kind == "lamp":
				if o.connected:
					if not (o.get("waveAt") != null and o.waveAt > G.time): o.gutterT = maxf(0, JS.num(o, "gutterT") - dt * 3)
				else:
					o.gutterT = JS.num(o, "gutterT") + dt
					if G.fx.rng.next() < dt * (1 + 6 * o.gutterT / C.gutterTime): G.fx.puff(o.x, 3.4 if nd.kind == "street" else 2.4, o.z, 1, 0.7, true, 0.5)
					if o.gutterT >= C.gutterTime + JS.num(G.stats0, "gutterExtra"):
						o.gutterT = 0.0
						o.joined = false
						if nd.kind == "street":
							# EMBERS (v8): it keeps embers until dawn; reconnect the chain to it and it comes back dim-only
							Lamps.snuff_street_lamp(G, o, true)
							G.stats.embersMade = JS.num(G.stats, "embersMade") + 1
							G.ui.toast("A cut-off street lamp burned down to embers", "bad")
							G.ui.caption(DATA.guide.captions.ember, "cap:ember")
						else:
							Lamps.remove_lamp(G, o)
							var O = null
							for Q in JS.or_(G.get("players"), []):
								if JS.same(JS.num(Q, "id"), JS.num(o, "owner")):
									O = Q
									break
							if O != null and JS.truthy(Cards.lv(O, "salvage")):
								# Salvage (Tinkerer): the charge comes straight back to its owner
								O.lamps += 1
								G.withCtx.call(O, func(): G.ui.toast("Salvage: a lamp of yours burned out, its charge is back in your pack", "good"))
							else:
								# its charge drops where it stood: walk over it to pick it up
								var pp: Array = World.clamp_walkable(G.world, o.x, o.z, DATA.player.radius + 0.2)   # never inside a wall or a post
								G.pickups.append({x = pp[0], z = pp[1], kind = "charge", t = 0.0, from = "lamp"})
								G.ui.toast("A cut-off lamp burned out: its charge lies where it stood", "bad")
						G.stats.guttered = JS.num(G.stats, "guttered") + 1
						# the dark takes it back: Murk rise where it burned out
						if G.phase in ["walk", "stand"]:
							for k in int(C.burnoutMurk):
								var typ = G.rng.weighted(C.burnoutWeights)
								var sx: float = o.x + G.rng.range_(-1, 1)
								var sz: float = o.z + G.rng.range_(-1, 1)
								Enemies.spawn_enemy(G, typ, sx, sz)

	# bridges, loops and cut values: only recomputed when the network changes
	var parts := PackedStringArray()
	for nd in nodes:
		parts.append(nd.key + ("+" if nd.connected else "-") + ("r" if JS.flag(nd, "root") else ""))
	var sig: String = ",".join(parts) + "|" + JS.str(edges.size())
	if sig != ch.sig:
		ch.sig = sig
		var connected: Array = nodes.map(func(nd): return nd.connected)
		var A := _analyse(nodes, adj, edges, connected)
		ch.bridgeOf = A.bridge
		var a_exposed: PackedByteArray = A.exposed
		var a_cut: PackedInt32Array = A.cutVal
		var a_bridge: PackedByteArray = A.bridge
		var looped := 0
		var exposed_n := 0
		for i in n:
			var nd: Dictionary = nodes[i]
			nd.obj.cutValue = 0.0
			nd.exposed = nd.connected and not JS.flag(nd, "root") and a_exposed[i] != 0
			nd.looped = nd.connected and not JS.flag(nd, "root") and a_exposed[i] == 0
			nd.obj.looped = nd.looped
			nd.obj.exposed = nd.exposed
			if nd.kind == "beacon": continue
			if nd.looped: looped += 1
			if nd.exposed: exposed_n += 1
			if nd.connected and (nd.kind == "street" or nd.kind == "lamp"): nd.obj.cutValue = float(a_cut[i])
		# Loopwright (TEAM): closing a loop sends a pulse along it that burns Murk standing on it
		if not view and looped > JS.num(ch, "looped") and G.phase in ["walk", "stand", "boss"]:
			var dmg = Cards.tnum(G, "loopwright", "dmg")
			if JS.truthy(dmg):
				var lp: Array = nodes.filter(func(nd): return nd.looped)
				var hit := 0
				for e in G.enemies:
					if JS.truthy(e.get("dead")): continue
					if lp.any(func(nd): return (nd.x - e.x) ** 2 + (nd.z - e.z) ** 2 < (nd.r * 0.8) ** 2):
						G.damageEnemy.call(e, dmg, "loop")
						hit += 1
				for nd in lp:
					nd.obj.flareAt = G.time
					G.fx.sparks(nd.x, 2.6, nd.z, 6, true, 3)
				# v8.5: make it readable: a ring of fire on each light in the loop, a line of text, a sound
				for nd in lp.slice(0, 10):
					G.fx.burst(nd.x, nd.z, nd.r * 0.8)
				G.ui.toast("Loopwright: the loop pulses%s" % ((" \u00B7 %s Murk burned" % JS.str(hit)) if hit else ""), "good")
				if G.audio != null and G.audio.has_method("relinkChime"): G.audio.relinkChime(2)
				G.stats.loopPulses = JS.num(G.stats, "loopPulses") + 1
		ch.looped = float(looped)
		ch.exposedCount = float(exposed_n)
		if looped > 0 and G.phase in ["walk", "stand"] and not JS.truthy(G.get("tut")): G.ui.caption(DATA.guide.captions.loop, "cap:loop")
		# links for drawing: every link between connected lights (bridge or looped), and links among cut-off islands
		var links: Array = []
		var nb := 0
		for e in extra_from:
			var i: int = edges[e][0]
			var j: int = edges[e][1]
			var a: Dictionary = nodes[i]
			var b: Dictionary = nodes[j]
			if JS.flag(a, "root") and JS.flag(b, "root"): continue
			if a.connected and b.connected:
				var br: bool = a_bridge[e] != 0
				if br: nb += 1
				links.append([a, b, true, br, float(e)])
			elif not a.connected and not b.connected and a.kind != "beacon" and b.kind != "beacon":
				links.append([a, b, false, false, float(e)])
		ch.links = links
		ch.bridges = float(nb)
	else:
		# nodes were rebuilt: carry the flags over from the objects
		for nd in nodes:
			nd.looped = JS.flag(nd.obj, "looped") and nd.connected and not JS.flag(nd, "root")
			nd.exposed = JS.flag(nd.obj, "exposed") and nd.connected and not JS.flag(nd, "root")
		var by_key := {}
		for nd in nodes:
			by_key[nd.key] = nd
		for L in ch.links:
			L[0] = JS.or_(by_key.get(L[0].key), L[0])
			L[1] = JS.or_(by_key.get(L[1].key), L[1])
	# the frontier: connected lamps furthest from the Hearth
	ch.frontier = JS.sort(nodes.filter(func(nd): return nd.connected and (nd.kind == "street" or nd.kind == "lamp")),
		func(a, b): return b.depth - a.depth)

	# reclaimed ground (map + %), twice a second
	ch.reclaimT -= dt
	if ch.reclaimT <= 0:
		ch.reclaimT = 0.5
		_compute_reclaimed(G)


## EMBERS (v8): an ember lamp whose ring a connected light touches relights DIM-ONLY, one hop (streetLamps.emberHop s)
## after the light that touched it, so a burned-out line comes back as a rolling wave from the gap you mended.
static func _relight_embers(G: Dictionary, nodes: Array) -> void:
	var DATA: Dictionary = GameData.DATA
	var W: Dictionary = G.world
	var S: Dictionary = DATA.streetLamps
	var slack: float = DATA.chain.touchSlack
	var r: float = S.dimRadius * G.stats0.lampRadius
	if not (G.phase in ["walk", "stand", "boss", "bossIntro"]): return
	for l in W.streetLamps:
		if JS.truthy(l.get("lit")) or not JS.truthy(l.get("ember")): continue
		for nd in nodes:
			if not nd.connected or nd.kind == "beacon" or (nd.obj.get("waveAt") != null and nd.obj.waveAt > G.time): continue
			var R: float = r + nd.r + slack
			if (nd.x - l.x) ** 2 + (nd.z - l.z) ** 2 > R * R: continue
			if Light.link_blocked(W, nd.x, nd.z, l.x, l.z): continue
			var hop := JS.num(nd.obj, "emberHopN") + 1
			Lamps.ember_relight(G, l, G.time + S.emberHop)
			if Cards.tlv(G, "ember_keeper") >= 3: l.dimOnly = false   # Ember Keeper III: relinked embers come back full
			l.emberHopN = hop if JS.flag(nd.obj, "dimOnly") else 1.0
			if GMath.hypot(l.x - G.player.x, l.z - G.player.z) < 70:
				if G.audio.has_method("relinkChime"): G.audio.relinkChime(l.emberHopN - 1)
			G.ui.hint(DATA.hints.dimOnly, "dimOnly")
			break


static func _is_light(nd: Dictionary) -> bool:
	return nd.kind == "street" or nd.kind == "lamp" or nd.kind == "house"


static func _wave(nodes: Array, adj: Array, mask: PackedByteArray, starts: Array) -> PackedInt32Array:
	var n := nodes.size()
	var h := PackedInt32Array(); h.resize(n); h.fill(-1)
	var q: Array = []
	for s in starts:
		h[s] = 0
		q.append(s)
	var qi := 0
	while qi < q.size():
		var i: int = q[qi]
		for ed in adj[i]:
			var to: int = ed.to
			if mask[to] != 0 and h[to] < 0:
				h[to] = h[i] + 1
				q.append(to)
		qi += 1
	return h


## When a cut-off section reconnects, its lights re-ignite in a rolling wave outward from the link that joined it
## (cascadeHop s per hop), each with a rising chime and a flare. When a section is cut, a descending tone and the
## lights dim in a wave outward from the break.
static func _cascade(G: Dictionary, nodes: Array, adj: Array, was_conn: Array) -> void:
	var ch: Dictionary = G.chain
	var C: Dictionary = GameData.DATA.chain
	var n := nodes.size()
	var R := PackedByteArray(); R.resize(n)
	var X := PackedByteArray(); X.resize(n)
	var nR := 0
	var nX := 0
	for i in n:
		var nd: Dictionary = nodes[i]
		var o: Dictionary = nd.obj
		if not _is_light(nd): continue
		if nd.connected and not was_conn[i] and JS.num(o, "gutterT") > 0.05:
			R[i] = 1
			nR += 1
		if not nd.connected and was_conn[i]:
			X[i] = 1
			nX += 1
	if not nR and not nX: return
	var playing: bool = G.phase in ["walk", "stand", "boss"]
	if nR:
		# starts: reconnected lights touching a light that was already connected (or just relit / planted)
		var starts: Array = []
		for i in n:
			if R[i] != 0 and adj[i].any(func(ed): return nodes[ed.to].connected and R[ed.to] == 0): starts.append(i)
		var h := _wave(nodes, adj, R, starts)
		var max_h := 0
		var sx := 0.0
		var sz := 0.0
		for s in starts:
			sx += nodes[s].x
			sz += nodes[s].z
		if starts.size():
			sx /= starts.size()
			sz /= starts.size()
		for i in n:
			if R[i] != 0:
				var hh := maxi(0, h[i])
				max_h = maxi(max_h, hh)
				var o: Dictionary = nodes[i].obj
				var at: float = G.time + hh * C.cascadeHop
				o.waveAt = at
				o.flareAt = at
				o.dipAt = null
				ch.events.append({t = at, kind = "relink", obj = o, x = nodes[i].x, z = nodes[i].z, y = 3.4 if nodes[i].kind == "street" else 2.4, hop = float(hh)})
		ch.lastRelink = {t = G.time, count = float(nR), hops = float(max_h), x = sx, z = sz}
		G.stats.relinks = JS.num(G.stats, "relinks") + 1
		if playing and G.get("netRole") != "client": G.ui.toast(("Relinked: %s lights back in the chain" % JS.str(nR)) if nR > 1 else "Relinked a light", "good")
	if nX:
		# starts: the cut lights nearest a light that is still connected (the break); d is a Float32Array in JS
		var d := PackedFloat32Array(); d.resize(n); d.fill(1e9)
		var best := 1e9
		for i in n:
			if X[i] != 0:
				for j in n:
					if nodes[j].connected: d[i] = minf(d[i], GMath.hypot(nodes[i].x - nodes[j].x, nodes[i].z - nodes[j].z))
				best = minf(best, d[i])
		var starts: Array = []
		for i in n:
			if X[i] != 0 and d[i] <= best + 1: starts.append(i)
		var h := _wave(nodes, adj, X, starts)
		for i in n:
			if X[i] != 0:
				var hh := maxi(0, h[i])
				var o: Dictionary = nodes[i].obj
				var at: float = G.time + hh * C.cascadeHop
				o.dipAt = at
				o.flareAt = null
				ch.events.append({t = at, kind = "cut", obj = o, x = nodes[i].x, z = nodes[i].z, y = 3.4 if nodes[i].kind == "street" else 2.4, hop = float(hh)})
		ch.lastCut = {t = G.time, count = float(nX)}
		if playing and G.get("netRole") != "client": G.stats.cuts = JS.num(G.stats, "cuts") + 1
		if playing:
			if G.audio.has_method("cutTone"): G.audio.cutTone(nX)


## play due cascade events (sound + sparks); called every sim step
static func update_cascade(G: Dictionary) -> void:
	var ch: Dictionary = G.chain
	var P: Dictionary = G.player
	if ch.events.is_empty(): return
	var due: Array = ch.events.filter(func(e): return e.t <= G.time)
	if due.is_empty(): return
	ch.events = ch.events.filter(func(e): return e.t > G.time)
	var playing: bool = G.phase in ["walk", "stand", "boss"]
	for e in due:
		var near := GMath.hypot(e.x - P.x, e.z - P.z) < 70
		if e.kind == "relink":
			e.obj.gutterT = 0.0
			if near:
				G.fx.sparks(e.x, e.y, e.z, 10, true, 3.5)
				G.fx.burst(e.x, e.z, 1.4)
				if playing and G.audio.has_method("relinkChime"): G.audio.relinkChime(e.hop)
				if e.hop == 0: G.fx.addShake(0.12)
		elif near: G.fx.puff(e.x, e.y, e.z, 5, 1.1, true, 0.6)


## brightness multiplier for the relink flare / blackout dip (visual only: shader rings + halos)
static func flare_of(G: Dictionary, o: Dictionary) -> float:
	var C: Dictionary = GameData.DATA.chain
	var k := 1.0
	if o.get("flareAt") != null:
		var t: float = G.time - o.flareAt
		if t >= 0 and t < C.cascadeFlare: k *= 1 + 0.5 * (1 - t / C.cascadeFlare)
		elif t < 0: k *= 0.8
	if o.get("dipAt") != null:
		var t: float = G.time - o.dipAt
		if t >= 0 and t < C.cutDipTime: k *= 1 - 0.55 * sin(PI * t / C.cutDipTime)
	return k


static func _compute_reclaimed(G: Dictionary) -> void:
	var DATA: Dictionary = GameData.DATA
	var W: Dictionary = G.world
	var nav: Dictionary = W.nav
	var ch: Dictionary = G.chain
	var C: Dictionary = DATA.chain
	var n: int = nav.n
	if ch.reclaimedCells == null or ch.reclaimedCells.size() != n * n:
		var cells := PackedByteArray()
		cells.resize(n * n)
		ch.reclaimedCells = cells
	var R: PackedByteArray = ch.reclaimedCells
	R.fill(0)
	for nd in ch.nodes:
		if not nd.connected or (nd.kind == "beacon" and not (JS.num(nd.obj, "progress") > 0)): continue
		var r: float = nd.r * C.reclaimHalo
		var r2 := r * r
		var i0 := int(maxf(0, floor(nd.x - r)))
		var i1 := int(minf(n - 1, ceil(nd.x + r)))
		var j0 := int(maxf(0, floor(nd.z - r)))
		var j1 := int(minf(n - 1, ceil(nd.z + r)))
		for j in range(j0, j1 + 1):
			for i in range(i0, i1 + 1):
				var dx: float = i + 0.5 - nd.x
				var dz: float = j + 0.5 - nd.z
				if dx * dx + dz * dz <= r2: R[j * n + i] = 1
	ch.reclaimedCells = R   # Packed arrays are copy-on-write values in GDScript: store the filled one back
	if W.get("blockCells") == null:
		# each walkable cell belongs to the nearest block (for the map's teal -> amber blocks)
		var bc := PackedInt32Array(); bc.resize(n * n); bc.fill(-1)
		var bt := PackedFloat32Array(); bt.resize(W.blocks.size())
		if W.has("blockMap"):
			# v8.15 street districts: blocks are cell sets; each walkable cell goes to the nearest one (BFS out of them)
			var bm: PackedInt32Array = W.blockMap
			var q := PackedInt32Array()
			for c in n * n:
				if bm[c] >= 0:
					bc[c] = bm[c]
					q.append(c)
			while q.size() > 0:
				var nq := PackedInt32Array()
				for c in q:
					var i := c % n
					var j := c / n
					for k in [c - 1 if i > 0 else -1, c + 1 if i < n - 1 else -1, c - n if j > 0 else -1, c + n if j < n - 1 else -1]:
						if k >= 0 and bc[k] < 0:
							bc[k] = bc[c]
							nq.append(k)
				q = nq
			for c in n * n:
				if not nav.walk[c]: bc[c] = -1
				elif bc[c] >= 0: bt[bc[c]] += 1
		for c in (0 if W.has("blockMap") else n * n):
			if not nav.walk[c]: continue
			var x := Nav.cell_x(nav, c)
			var z := Nav.cell_z(nav, c)
			var best := -1
			var bd := INF
			for b in W.blocks:
				var dx: float = maxf(maxf(b.x0 - x, 0), x - b.x1)
				var dz: float = maxf(maxf(b.z0 - z, 0), z - b.z1)
				var d := dx * dx + dz * dz
				if d < bd:
					bd = d
					best = int(b.id)
			bc[c] = best
			if best >= 0: bt[best] += 1
		W.blockCells = bc
		W.blockTotals = bt
		var wt := 0.0
		for v in bt:
			wt += v
		W.walkTotal = wt
	var block_cells: PackedInt32Array = W.blockCells
	var block_totals: PackedFloat32Array = W.blockTotals
	var got := PackedFloat32Array(); got.resize(W.blocks.size())
	var total := 0
	for c in n * n:
		if R[c] and nav.walk[c]:
			total += 1
			var b := block_cells[c]
			if b >= 0: got[b] += 1
	var bf: Array = []
	for i in got.size():
		bf.append(got[i] / block_totals[i] if block_totals[i] else 0.0)
	ch.blockFrac = bf
	var was: float = ch.reclaimed
	ch.reclaimed = total / W.walkTotal if W.walkTotal else 0.0
	G.stats.reclaimedMax = maxf(JS.num(G.stats, "reclaimedMax"), ch.reclaimed)
	# v8 hook for later systems (an upgrade bar fed by new ground): 'reclaim' fires when this night's best reclaimed share grows
	var best := JS.num(G.nightStats, "reclaimed")
	if ch.reclaimed > best + 1e-6 and G.get("emit") != null and G.get("netRole") != "client":
		G.emit.call("reclaim", {gained = ch.reclaimed - best, reclaimed = ch.reclaimed, night = G.night})
	G.nightStats.reclaimed = maxf(best, ch.reclaimed)
	if ch.reclaimed > 0.06 and was <= 0.06: G.ui.caption(DATA.guide.captions.reclaimed, "cap:reclaimed")


## Is (x, z) inside connected light? (traps, later: "powered"). Returns 0 no, 1 Dim, 2 Lit.
static func powered_at(G: Dictionary, x: float, z: float) -> float:
	var best := 0.0
	for s in G.lights:
		if JS.flag(s, "player") or not JS.flag(s, "connected"): continue
		var d2: float = (x - s.x) ** 2 + (z - s.z) ** 2
		if d2 <= s.lit * s.lit: return 2.0
		if d2 <= s.dim * s.dim: best = 1.0
	return best


## Was this ground reclaimed (on the map)?
static func reclaimed_at(G: Dictionary, x: float, z: float) -> bool:
	var ch: Dictionary = G.chain
	var nav = G.world.get("nav") if G.get("world") != null else null
	if ch.get("reclaimedCells") == null or nav == null: return false   # a chain without the key reads as undefined in JS
	var i := int(floor(x))
	var j := int(floor(z))
	if i < 0 or j < 0 or i >= nav.n or j >= nav.n: return false
	return ch.reclaimedCells[j * nav.n + i] != 0
