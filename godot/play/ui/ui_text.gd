class_name UiText
extends RefCounted
## ui/guide.js for the Godot HUD: the live light chip, the first-time captions (updateGuide), card text ("now -> after"
## lines from the real numbers), the dawn "why this many cards" line and the field guide words. All the words come
## from DATA (guide, hints, cards); this file only fills them in, as the web does.

const KIND_LABEL := {ability = "Ability", passive = "Passive", lamp = "Lamp"}
const TAG_LABEL := {you = "ONLY YOU", team = "WHOLE TEAM"}
const TAG_TIP := {you = "Changes only you: your lantern, your lamps, your abilities. Teammates are not affected.",
	team = "Works for every player in co-op (street lamps, houses, stations, the chain, all Murk)."}
const ICONS := {ability = "\u2726", passive = "\u2742", lamp = "\u2735"}
const ROMAN := ["", "I", "II", "III"]

static var _re_fill: RegEx
static var _re_say: RegEx


static func _static_init() -> void:
	_re_fill = RegEx.create_from_string("\\{(%?)([\\w.]+)\\}")
	_re_say = RegEx.create_from_string("^(.*?)\\s*\\{([^}]+)\\}\\s*$")


static func D() -> Dictionary: return GameData.DATA


# ------------------------------------------------------------------ captions + chip
static func feet_state(G: Dictionary) -> int:
	var P: Dictionary = G.player
	return Light.level_at(G, P.x, P.z)


## The live chip: is my oil refilling or draining (arrow + tint), and is this a burst zone?
static func chip_info(G: Dictionary, st: int) -> Dictionary:
	var C: Dictionary = D().guide.chip
	var P: Dictionary = G.player
	var cl := int(JS.num(P, "connLevel"))
	var r := JS.num(P, "oilRate")
	var burst := st == Light.BLAZING or cl == Light.BLAZING
	var station = P.get("station")
	var st_line = (C.hearth if station == "hearth" else C.station) if JS.truthy(station) else null
	if G.phase == "boss" or G.phase == "bossIntro":
		if r <= 0.05: return {cls = "hold", arrow = "\u25A0", word = "Holding", line = C.boss, burst = burst}
	if P.oil >= G.stats0.maxOil - 0.01 and r > -0.05:
		return {cls = "full", arrow = "\u25CF", word = "Full", line = st_line if st_line != null else C.full, burst = burst}
	if r > 0.05:
		return {cls = "up", arrow = "\u25B2", word = "Refilling", line = st_line if st_line != null else (C.upFast if cl == Light.BLAZING else C.up), burst = burst}
	if r < -0.05:
		if JS.truthy(P.get("inCut")): return {cls = "cut", arrow = "\u25BC", word = "Draining", line = C.cut, burst = burst}
		return {cls = "down", arrow = "\u25BC", word = "Draining", line = C.down, burst = burst}
	if JS.truthy(P.get("stationDry")): return {cls = "hold", arrow = "\u25A0", word = "Holding", line = C.dry, burst = burst}
	return {cls = "hold", arrow = "\u25A0", word = "Holding", line = C.cap if cl >= Light.LIT and JS.truthy(P.get("atCap")) else C.hold, burst = burst}


## guide.js updateGuide (main.js calls it every sim step while playing; here once per frame with the frame's sim time)
static func update_guide(G: Dictionary, dt: float) -> void:
	var P: Dictionary = G.player
	var ui = G.ui
	var Gd: Dictionary = D().guide
	if G.world == null or not P.alive: return
	var st := feet_state(G)
	G.feet = st
	var cl := int(JS.num(P, "connLevel"))
	var cap_key = "blazing" if cl == Light.BLAZING or st == Light.BLAZING else "lit" if cl == Light.LIT else "murk" if JS.truthy(P.get("inMurk")) and not JS.truthy(P.get("inCut")) else null
	G.capT = (JS.num(G, "capT") + dt) if G.get("capKey") == cap_key else 0.0
	G.capKey = cap_key
	var tut = G.get("tut")
	var wait: bool = JS.truthy(tut) and ((cap_key == "lit" and tut.i < 3) or (cap_key == "murk" and tut.i < 2))
	if cap_key != null and G.capT > (1.2 if cap_key == "lit" else 0.5) and not wait:
		ui.caption(Gd.captions[cap_key], "cap:" + cap_key)
	var dim_foe := false
	for e in G.enemies:
		if not JS.truthy(e.get("dead")) and JS.num(e, "lvl") == Light.DIM and JS.num(e, "rise") > 0.5 and GMath.hypot(e.x - P.x, e.z - P.z) < P.glowR + 0.2:
			dim_foe = true; break
	if (dim_foe or (cl == Light.DIM and not JS.truthy(tut))) and not ui.hintShown.has("cap:dim"): ui.caption(Gd.captions.dim, "cap:dim")
	if P.oil < G.stats0.maxOil * 0.6 and not (JS.truthy(tut) and tut.i < 3): ui.caption(D().hints.hurt, "hurt")
	if JS.truthy(P.get("station")) and not (JS.truthy(tut) and tut.get("cur") != "station" and tut.i < 4): ui.caption(Gd.captions.station, "cap:station")
	if JS.truthy(P.get("stationDry")): ui.caption(D().hints.stationDry, "cap:stationDry")
	for e in G.enemies:
		if JS.truthy(e.get("dead")) or JS.num(e, "rise") < 0.5: continue
		var k: String = "met:" + str(e.type)
		if not ui.hintShown.has(k) and GMath.hypot(e.x - P.x, e.z - P.z) < 16:
			ui.hintShown[k] = true; ui.persist()


# ------------------------------------------------------------------ cards
static func r2(x: float) -> String:
	return JS.str(GMath.js_round(x * 100) / 100.0)


static func _data_at(path: String) -> Variant:
	if path.contains("."):
		var o: Variant = D()
		for k in path.split("."):
			if o is Dictionary: o = o.get(k)
			elif o is Array and k.is_valid_int() and int(k) < o.size(): o = o[int(k)]
			else: return null
		return o
	return D().abilities.get(path)


## {name}: DATA.abilities.name; {a.b.c}: a path from DATA; {%...}: the number as a percent
static func fill_text(t) -> String:
	var s := str(t) if t != null else ""
	var out := ""
	var at := 0
	for m in _re_fill.search_all(s):
		out += s.substr(at, m.get_start() - at)
		var v = _data_at(m.get_string(2))
		if not (v is float or v is int): out += m.get_string()
		elif m.get_string(1) != "": out += "%s%%" % JS.str(GMath.js_round(float(v) * 100))
		else: out += r2(float(v))
		at = m.get_end()
	return out + s.substr(at)


static func card_text(c: Dictionary) -> String: return fill_text(c.get("text"))
static func card_twist(c: Dictionary) -> String: return fill_text(c.twist) if JS.truthy(c.get("twist")) else ""
static func scope_of(c: Dictionary) -> String: return str(JS.or_(c.get("who"), c.get("tag")))


static func _tok(t: String, v: float) -> String:
	match t:
		"s": return "%s s" % r2(v)
		"m": return "%s m" % r2(v)
		"oil": return "%s oil" % r2(v)
		"ps": return "%s/s" % r2(v)
		"oil/s": return "%s oil/s" % r2(v)
		"%": return "%s%%" % JS.str(GMath.js_round(v * 100))
		"x": return "\u00D7%s" % r2(v)
		"+n": return "+%s" % r2(v)
		"+s": return "+%s s" % r2(v)
		"+m": return "+%s m" % r2(v)
		"+%": return "normal" if absf(v - 1) < 1e-6 else "+%s%%" % JS.str(GMath.js_round((v - 1) * 100))
		"-%": return "\u2212%s%%" % JS.str(GMath.js_round((1 - v) * 100))
	return r2(v)


## { label, fmt(level 1-3) } for card c's key k
static func say_of(c: Dictionary, k: String) -> Dictionary:
	var say = null
	if JS.truthy(c.get("say")) and c.say.has(k): say = c.say[k]
	elif k == "cd": say = "Cooldown {s}"
	else: say = "%s {n}" % k
	if say is Array:
		return {label = "", fmt = func(l): return str(say[mini(3, int(l)) - 1])}
	var m := _re_say.search(str(say))
	var tok := m.get_string(2) if m else "n"
	var L: Array = c.L[k]
	return {label = m.get_string(1) if m else str(say), fmt = func(l): return _tok(tok, float(L[mini(3, int(l)) - 1]))}


## "now -> after" lines for taking card c (level l -> l+1). Unchanged numbers are left out.
static func card_delta(G: Dictionary, c: Dictionary, P: Dictionary) -> Array:
	var l := int(Cards.lv(P, c.id))
	var out := []
	var sw = Cards.ability_slots(P)[1] if c.kind == "ability" and not JS.truthy(c.get("start")) and l == 0 else null
	if sw != null and not JS.same(sw, c.id): out.append("Replaces %s (keeps its level)" % Cards.CARD[sw].name)
	if c.kind == "lamp" and not JS.truthy(c.get("base")) and l == 0: out.append("New lamp: %s. R switches lamps." % D().lamps.types[c.lamp].name)
	var nl: int = maxi(1, int(Cards.lv(P, sw))) if sw != null else l + 1
	for k in JS.or_(c.get("L"), {}):
		var S := say_of(c, k)
		var b: String = S.fmt.call(nl)
		var a = S.fmt.call(l) if l else null
		if a == b: continue
		out.append("%s%s%s" % [S.label, " " if S.label != "" else "", b if a == null else "%s \u2192 %s" % [a, b]])
	if nl == 3 and JS.truthy(c.get("twist")): out.append(card_twist(c))
	return out


static func draft_why(G: Dictionary, n: int) -> String:
	var Dd: Dictionary = D().dawn
	var ns: Dictionary = G.nightStats
	var H := int(ns.houses)
	var saved := int(ns.saved)
	var need := func(share: float) -> int: return maxi(1, int(ceil(share * H - 1e-9)))
	var line := "You saved %d of %d household%s: %d card%s to choose from." % [saved, H, "" if H == 1 else "s", n, "" if n == 1 else "s"]
	var n3: int = need.call(Dd.thirdChoiceAtSavedShare)
	var n4: int = need.call(Dd.fourthChoiceAtSavedShare)
	if saved < n3: line += " Save %d for a 3rd card, %d for a 4th." % [n3, n4]
	elif saved < n4: line += " Save %d for a 4th." % n4
	elif saved < H: line += " Save every house for a guaranteed rare card."
	else: line += " Every house saved: a rare card is guaranteed."
	return line + " Cards last the whole run."


# ------------------------------------------------------------------ field guide (pause)
static func lamp_line(k: String) -> String:
	var LT: Dictionary = D().lamps.types
	match k:
		"hearth": return "Keeper lamp: its Lit core trickles oil back into you past half."
		"long": return "Lamplighter lamp: a wider ring that links from further away."
		"lamp": return "Plain lamp: a pool of light. Murk in it take +25% damage."
		"arc": return "Zaps the nearest Murk within %s m every %s s (%s damage)." % [JS.str(LT.arc.zapRange), JS.str(LT.arc.zapEvery), JS.str(LT.arc.zapDamage)]
		"bell": return "Rings every %s s and pulls Murk within %s m into its light." % [JS.str(LT.bell.ringEvery), JS.str(LT.bell.lureRange)]
		"furnace": return "Burns the ground: Murk in its ring take %s fire damage per second." % JS.str(LT.furnace.burnDps)
		"mirror": return "Beam it and it splits your beam onto the %s nearest Murk within %s m." % [JS.str(LT.mirror.reflectTargets), JS.str(LT.mirror.reflectRange)]
		"spring": return "%s lamp: when Murk step into its Lit ring, a steam puff shoves them out (no damage)." % D().classes.tinkerer.name
		"tripwire": return "A wire runs to your nearest lamp within %s m: Murk that cross it are stunned for %s s and hurt." % [JS.str(LT.tripwire.wireRange), JS.str(LT.tripwire.stun)]
	return ""


const CONTROLS := "WASD walk \u00B7 mouse look \u00B7 Shift sprint \u00B7 Space jump \u00B7 LMB beam \u00B7 RMB plant lamp \u00B7 Q / F abilities (mouse side buttons too) \u00B7 hold E relight / save / pick up your lamp \u00B7 1 2 3 take a card (in light; hold C to read the hand) \u00B7 R/wheel switch lamp \u00B7 M map \u00B7 H hide hints"


static func esc(t) -> String:
	return str(t).replace("[", "[lb]")
