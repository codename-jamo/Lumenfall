class_name Meta
extends RefCounted
## rules/meta.js: the Ledger (between-run meta) + Murk Pacts + Today's street. Line for line with the web build.
## The web build keeps the ledger in localStorage under one key and falls back to an in-memory ledger when storage is
## blocked (plain Node, where the traces are made). This port is that in-memory ledger for now: it starts BLANK every
## session and save() writes nothing (storageOk = false, as in Node). Persisting it (user://) is for later.
## Perks and pacts are DATA overrides applied at run start (apply_meta), restored from a pristine snapshot first,
## so nothing stacks across runs. Test mode never reads, applies or writes any of it.

const KEY := "lamplighters.ledger"

static var L: Dictionary
static var storageOk := true
## [parent, key, pristine value (deep copy), was undefined]
static var SNAP: Array


static func _blank() -> Dictionary:
	return {v = 1.0, families = {}, total = 0.0, runs = 0.0, wins = 0.0, best = null, pacts = [], seen = []}


static func _static_init() -> void:
	L = _blank()
	storageOk = false   # no storage yet: the web build's "storage blocked" path (L stays BLANK)
	var all_ops := {}   # new Set(ALL_OPS), in order
	for x in GameData.DATA.meta.milestones + GameData.DATA.pacts:
		for p in JS.or_(x.get("ops"), {}):
			all_ops[p] = true
	SNAP = []
	for p in all_ops:
		for ok in _paths(p):
			var o = ok[0]
			var k = ok[1]
			var undef := not _has_at(o, k)
			SNAP.append([o, k, null if undef else _copy(_get_at(o, k)), undef])


static func _save() -> void:
	storageOk = false   # localStorage.setItem: not available in this port yet


static func ledger() -> Dictionary:
	return L


# ------------------------------------------------------------------ data overrides
static func _has_at(o, k) -> bool:
	if o is Dictionary: return o.has(k)
	if o is Array: return k is int and k >= 0 and k < o.size()
	return false


static func _get_at(o, k) -> Variant:
	if o is Dictionary: return o.get(k)
	if o is Array and _has_at(o, k): return o[k]
	return null


static func _copy(v) -> Variant:
	return v.duplicate(true) if v is Dictionary or v is Array else v


## Snapshot every path any milestone or pact touches, so apply_meta can restore before applying.
## expand 'nights.*.surges.size' into concrete [parentObj, key] pairs
static func _paths(path: String) -> Array:
	var cur: Array = [[GameData.DATA, null, null]]   # [value, key, parent]
	for p in path.split("."):
		var next: Array = []
		for e in cur:
			var obj = e[0]
			if not (obj is Dictionary or obj is Array): continue
			if p == "*":
				if obj is Array:
					for k in obj.size(): next.append([obj[k], k, obj])
			else: next.append([_get_at(obj, p), p, obj])
		cur = next
	return cur.map(func(e): return [e[2], e[1]])


static func _restore() -> void:
	for e in SNAP:
		var o = e[0]
		var k = e[1]
		if e[3]:
			if o is Dictionary: o.erase(k)
		else: o[k] = _copy(e[2])


static func _apply_ops(ops) -> void:
	for p in JS.or_(ops, {}):
		var op = ops[p][0]
		var v = ops[p][1]
		for ok in _paths(p):
			var o = ok[0]
			var k = ok[1]
			if op == "add": o[k] = JS.or_(_get_at(o, k), 0.0) + v
			elif op == "mul": o[k] = JS.or_(_get_at(o, k), 0.0) * v
			else: o[k] = _copy(v)


static func pacts_unlocked() -> bool:
	return L.wins > 0


static func active_pacts() -> Array:
	return GameData.DATA.pacts.filter(func(p): return JS.has(L.pacts, p.id)) if pacts_unlocked() else []


## JS default (list = activePacts()) when list is null
static func pact_level(list = null) -> float:
	if list == null: list = active_pacts()
	return list.reduce(func(a, p): return a + p.level, 0.0)


static func earned_milestones(total = null) -> Array:
	if total == null: total = L.total
	return GameData.DATA.meta.milestones.filter(func(m): return total >= m.at)


static func toggle_pact(id, on) -> void:
	L.pacts = L.pacts.filter(func(x): return not JS.same(x, id))
	if JS.truthy(on): L.pacts.append(id)
	_save()


## Called by newRun. Returns { flags, pacts, level } for the run.
static func apply_meta(G: Dictionary) -> Dictionary:
	_restore()
	if JS.truthy(G.get("testMode")) or JS.truthy(G.get("coop")):
		return {flags = {}, pacts = [], level = 0.0, perks = []}   # co-op: same rules on every screen
	var perks := earned_milestones()
	var pacts := active_pacts()
	var flags := {}
	for m in perks:
		_apply_ops(m.get("ops"))
		if JS.truthy(m.get("flag")): flags[m.flag] = true
	for p in pacts: _apply_ops(p.get("ops"))
	if GameData.DATA.lamps.maxCharges < 1: GameData.DATA.lamps.maxCharges = 1.0
	return {flags = flags, pacts = pacts.map(func(p): return p.id), level = pact_level(pacts), perks = perks.map(func(m): return m.id)}


# ------------------------------------------------------------------ Today's street
## d: a Time datetime dictionary {year, month, day}; null = now (local date), as JS new Date()
static func daily_seed(d = null) -> float:
	if d == null: d = Time.get_datetime_dict_from_system()
	return float(d.year * 10000 + d.month * 100 + d.day)   # local date, YYYYMMDD


## JS toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }); the web text follows the
## browser locale, this is the en-US form ("December 21, 2026").
static func daily_label(d = null) -> String:
	if d == null: d = Time.get_datetime_dict_from_system()
	var months := ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
	return "%s %d, %d" % [months[int(d.month) - 1], int(d.day), int(d.year)]


# ------------------------------------------------------------------ recording
## Tally the current street's households into the run record once (end of each night, end of run).
static func tally_night(G: Dictionary) -> void:
	var W = G.get("world")
	if not JS.truthy(W) or JS.flag(W, "tallied") or not JS.truthy(G.get("runLog")): return
	W.tallied = true
	# houses still dark when the run ends were never reached: neither saved nor lost
	for h in W.houses:
		if h.state == "saved": G.runLog.saved.append(h.name)
		elif h.state == "lost": G.runLog.lost.append(h.name)


## End of run: write the households into the Ledger. Returns what the end screen needs.
static func finish_run(G: Dictionary, won) -> Dictionary:
	tally_night(G)
	var rlog: Dictionary = JS.or_(G.get("runLog"), {saved = [], lost = []})
	var before: float = L.total
	var won_before: bool = L.wins > 0
	var out := {saved = rlog.saved, lost = rlog.lost, newMilestones = [], pactsJustUnlocked = false, best = false, recorded = false}
	if JS.truthy(G.get("testMode")) or JS.truthy(G.get("metaRecorded")): return out
	G.metaRecorded = true
	for n in rlog.saved: L.families[n] = JS.num(L.families, n) + 1
	L.total += rlog.saved.size()
	L.runs += 1
	if JS.truthy(won): L.wins += 1
	var level: float = JS.num(G.meta, "level") if JS.truthy(G.get("meta")) else 0.0
	var score: float = (1e6 if JS.truthy(won) else 0.0) + level * 1e4 + rlog.saved.size() * 10 + G.night
	if not JS.truthy(L.best) or score > L.best.score:
		L.best = {score = score, won = won, nights = 3.0 if JS.truthy(won) else G.night, saved = float(rlog.saved.size()), level = level, time = GMath.js_round(G.stats.time), seed = G.seed}
		out.best = true
	out.newMilestones = GameData.DATA.meta.milestones.filter(func(m): return before < m.at and L.total >= m.at)
	out.pactsJustUnlocked = JS.truthy(won) and not won_before
	_save()
	out.recorded = true
	return out


static func forget() -> void:
	L = _blank(); _save()
