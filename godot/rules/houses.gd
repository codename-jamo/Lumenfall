class_name Houses
extends RefCounted
## rules/houses.js: households. Save them (hold interact at the door lantern): full oil, +1 lamp, and the house
## becomes a strong light source in your chain (rules/chain). A Snuffer can put out a dark house (lost).
## Line for line with the web build (tests/test_econ.gd).


static func save_house(G: Dictionary, h: Dictionary) -> void:
	if h.state != "dark": return
	var D: Dictionary = GameData.DATA
	h.state = "saved"
	G.world.glass.setAttr("aState", h.get("part"), [1.0])
	var P: Dictionary = G.player
	P.oil = minf(G.stats0.maxOil, P.oil + D.houses.oilRefill)
	P.lamps = minf(G.stats0.maxLamps + 1 + G.stats0.houseLamps, P.lamps + D.houses.lampCharges + G.stats0.houseLamps)
	# Household Lamps (Keeper, TEAM): every lamplighter gets lamps for each house saved
	var tl := JS.num(G.stats0, "teamHouseLamps")
	if tl != 0:
		for Q in G.players: Q.lamps = minf(Q.stats0.maxLamps + 1 + tl, Q.lamps + tl)
	G.nightStats.saved += 1; G.stats.saved += 1
	G.fx.sparks(h.lanternX, 2.4, h.lanternZ, 26, true, 4)
	G.fx.burst(h.lanternX, h.lanternZ, 2.5)
	G.audio.houseSaved()
	G.ui.toast("The %s household is saved" % h.name, "good")
	G.ui.hint(D.hints.houseSaved, "houseSaved", true)
	G.ui.pulseOil()
	Bar.spawn_bar_embers(G, h.lanternX, h.lanternZ, D.bar.embers.house, "house")


static func lose_house(G: Dictionary, h: Dictionary, why) -> void:
	if h.state != "dark": return
	h.state = "lost"
	G.world.glass.setAttr("aState", h.get("part"), [2.0])
	G.nightStats.lost += 1; G.stats.lost += 1
	G.fx.puff(h.lanternX, 2.5, h.lanternZ, 14, 2.2, true, 1.5)
	var near: bool = pow(G.player.x - h.lanternX, 2) + pow(G.player.z - h.lanternZ, 2) < 60 * 60
	if near: G.audio.houseLost()
	G.ui.toast(("A Snuffer took the %s house" % h.name) if JS.same(why, "snuffer") else ("The %s household is lost" % h.name), "bad")
	G.ui.hint(GameData.DATA.hints.lost, "lost")


## v8.8 FOG OF WAR on the maps: a house shows on the minimap and the pause map only once it is FOUND: a standing
## lamplighter came within DATA.houses.discoverRange of its door with no building in the way, or the ground in front of
## it was reclaimed. Saved houses always show. Host-authoritative: h.seen lives on the house and rides the snapshot.
## Purely informational: nothing in the rules reads it.
static func discover_houses(G: Dictionary) -> void:
	var W = G.get("world")
	if not JS.truthy(W): return
	var R: float = GameData.DATA.houses.discoverRange
	var R2 := R * R
	var Ps: Array = G.players if JS.truthy(G.get("players")) and G.players.size() > 0 else [G.player]
	for h in W.houses:
		if JS.flag(h, "seen"): continue
		if h.state == "saved" or JS.truthy(Chain.reclaimed_at(G, h.x, h.z)):
			h.seen = true; continue
		for P in Ps:
			if not JS.truthy(P) or JS.same(P.get("state"), "out") or JS.flag(P, "gone"): continue
			if pow(P.x - h.x, 2) + pow(P.z - h.z, 2) > R2: continue
			if Light.segment_blocked(W, P.x, P.z, h.x, h.z): continue
			h.seen = true; break
