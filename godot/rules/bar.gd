class_name Bar
extends RefCounted
## rules/bar.js (v8.2): THE EMBER BAR (shared by the team). Line for line with the web build (tests/test_econ.gd).
## Taking ground back for the first time shakes loose embers: the first relight of each street lamp tonight, every
## house saved, every bell of the beacon's stand. Embers drift a few metres out into the DARK side (a little risk),
## glow, and any lamplighter collects them by walking into them. Kills and re-relights give nothing. A full bar deals
## every player cards (Cards.deal_cards) into their tray; the bar then needs a little more.
## Host-owned (embers, bar, offers). Rules only: the embers are drawn by the view.


# ---- state
static func init_bar(G: Dictionary) -> void:
	G.bar = {v = 0.0, need = 0.0, full = 0.0}
	G.barPicks = 0.0; G.dealN = 0.0; G.barEmbers = []; G.barSeq = 0.0; G.offerSeq = 0.0
	G.bar.need = Cards.bar_need(G)
	for P in G.players:
		P.offers = []; P.owed = 0.0


static func night_bar(G: Dictionary) -> void:
	G.barEmbers = []
	G.barRng = Rng.new(GMath.hash_seed([G.seed, "embers", G.night]))
	if JS.truthy(G.get("bar")): G.bar.need = Cards.bar_need(G)


# ---- spawning (host)
## n embers from (x, z): each drifts 2-5 m toward the darkest walkable spot nearby
static func spawn_bar_embers(G: Dictionary, x: float, z: float, n, why = "") -> void:
	if not JS.truthy(G.get("bar")) or JS.same(G.get("netRole"), "client") or not JS.truthy(G.get("world")) or n <= 0: return
	var B: Dictionary = GameData.DATA.bar
	if not JS.truthy(G.get("barRng")):
		G.barRng = Rng.new(GMath.hash_seed([G.seed, "embers", G.night]))
	var rng: Rng = G.barRng
	var W: Dictionary = G.world
	for i in int(ceil(n)):
		var best = null
		var a0 := rng.next() * PI * 2
		for k in 12:
			var a := a0 + k * PI / 6
			var d: float = B.drift[0] + rng.next() * (B.drift[1] - B.drift[0])
			var tx := x + cos(a) * d
			var tz := z + sin(a) * d
			if not World.walkable_at(W, tx, tz, 0.5): continue
			var lit = Chain.powered_at(G, tx, tz)
			var score: float = lit * 10 + rng.next()
			if best == null or score < best.score: best = {tx = tx, tz = tz, score = score}
		if best == null: best = {tx = x, tz = z}
		G.barSeq += 1
		G.barEmbers.append({id = G.barSeq, sx = x, sz = z, tx = best.tx, tz = best.tz, x = x, z = z, t = 0.0, why = why, seed = rng.next() * 10})
	if G.audio.has_method("emberSpawn"): G.audio.playAt("emberSpawn", x, z, x, z)
	G.stats.embersSpawned = JS.num(G.stats, "embersSpawned") + n


# ---- per step (host)
static func update_bar(G: Dictionary, dt: float) -> void:
	if not JS.truthy(G.get("bar")): return
	var B: Dictionary = GameData.DATA.bar
	for i in range(G.barEmbers.size() - 1, -1, -1):
		var e: Dictionary = G.barEmbers[i]
		e.t += dt
		if not JS.truthy(e.get("grab")):
			var k := minf(1, e.t / B.driftTime)
			var ease := 1 - (1 - k) * (1 - k)
			e.x = e.sx + (e.tx - e.sx) * ease; e.z = e.sz + (e.tz - e.sz) * ease
		# collected by walking into it (pulled in from magnet range once it has landed a moment)
		var who = null
		var bd := INF
		for P in G.players:
			if P.state != "up" or not JS.truthy(P.alive): continue
			var d := GMath.hypot(P.x - e.x, P.z - e.z)
			if d < bd: bd = d; who = P
		if who != null and bd < B.magnet and e.t > 0.5:
			e.grab = who
			var s := minf(1, dt * 9)
			e.x += (who.x - e.x) * s; e.z += (who.z - e.z) * s
		else: e.grab = null
		if who != null and bd < B.grabRadius and e.t > 0.35:
			_collect(G, e, who); G.barEmbers.remove_at(i)


static func _collect(G: Dictionary, e: Dictionary, P: Dictionary) -> void:
	G.bar.v += 1
	G.stats.embers = JS.num(G.stats, "embers") + 1
	G.fx.sparks(e.x, 1.1, e.z, 6, true, 2)
	var oil = Cards.pnum(P, "ember_oil", "oil")
	if JS.truthy(oil): P.oil = minf(P.stats0.maxOil, P.oil + oil)
	G.withCtx.call(P, func():
		if G.audio.has_method("emberGrab"): G.audio.emberGrab()
		if JS.truthy(oil) and G.ui.has_method("pulseOil"): G.ui.pulseOil())
	if G.bar.v >= G.bar.need: bar_full(G)


## a full bar: everyone is dealt a hand (into their tray; past maxPending it waits as 'owed')
static func bar_full(G: Dictionary) -> void:
	G.bar.v -= G.bar.need
	G.barPicks += 1
	G.bar.need = Cards.bar_need(G)
	G.bar.full = G.time
	G.stats.barPicks = G.barPicks
	for P in G.players:
		if P.offers.size() >= GameData.DATA.bar.maxPending: P.owed += 1
		else: deal_offer(G, P)
	if G.audio.has_method("barFull"): G.audio.barFull()
	G.offersDirty = true
	if JS.truthy(G.get("onBarFull")): G.onBarFull.call()


static func deal_offer(G: Dictionary, P: Dictionary) -> Variant:
	var cards: Array = Cards.deal_cards(G, P, GameData.DATA.bar.dealSize).map(func(c): return c.id)
	if cards.is_empty(): return null
	G.offerSeq += 1
	var of := {id = G.offerSeq, cards = cards, at = G.time}
	P.offers.append(of)
	G.offersDirty = true
	if G.players.size() < 2 and JS.truthy(GameData.DATA.bar.soloPause): G.pickPauseWant = of.id
	return of


## can P pick right now? (only in connected light)
static func can_pick(P: Dictionary) -> bool:
	return JS.same(P.get("state"), "up") and JS.num(P, "connLevel") >= 1 and JS.truthy(P.get("offers")) and P.offers.size() > 0


## take card i of P's oldest offer (host). Returns the card or null.
static func pick_offer(G: Dictionary, P: Dictionary, i, force = false) -> Variant:
	if not JS.truthy(P.get("offers")) or P.offers.is_empty(): return null
	if not JS.truthy(force) and not can_pick(P): return null
	var of: Dictionary = P.offers[0]
	var id = of.cards[int(i)] if i != null and i >= 0 and i < of.cards.size() and float(i) == floor(i) else null
	if not JS.truthy(id): return null
	var c: Dictionary = Cards.CARD[id]
	P.offers.pop_front()
	var r := Cards.apply_card(P, c)
	if JS.truthy(G.get("computeAllStats")): G.computeAllStats.call(G)
	if c.kind == "passive" and id == "lamp_crate": P.lamps = minf(P.stats0.maxLamps, P.lamps + 1)
	if P.owed > 0 and P.offers.size() < GameData.DATA.bar.maxPending:
		P.owed -= 1; deal_offer(G, P)
	G.cardsDirty = true; G.offersDirty = true
	G.stats.picks = JS.num(G.stats, "picks") + 1
	# (JS builds an unused level suffix here: const lvTxt = ['', '', ' II', ' III'][r.level] || '')
	G.withCtx.call(P, func():
		if G.audio.has_method("cardTaken"): G.audio.cardTaken())
	if JS.truthy(G.get("onCardTaken")): G.onCardTaken.call(P, c, r)
	return c
