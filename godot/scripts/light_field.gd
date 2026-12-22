class_name LightField
extends RefCounted
## The game's light rule (probe/web/src/rules/light.js, v8.8), ported to GDScript. Pure logic: no nodes, no
## rendering. Gameplay asks this, never a Light node; the harbour scene drives its OmniLights from the same list.
##
## Sources: [{x, z, lit, dim, player}]. Highest band wins. Blazing = the Lit cores of 2+ placed lights overlap, or a
## lantern's (player's) Lit core overlaps one placed light's Lit core. Lanterns alone never make Blazing.
## (The beam and its wall occlusion are left out of the spike.)

enum { DARK, DIM, LIT, BLAZING }
const NAMES := ["Dark", "Dim", "Lit", "Blazing"]


static func level_at(sources: Array, x: float, z: float) -> int:
	var highest := DARK
	var world_lit := 0
	var glow := false
	for s in sources:
		var dx: float = x - s.x
		var dz: float = z - s.z
		var d2 := dx * dx + dz * dz
		if s.lit > 0.0 and d2 <= s.lit * s.lit:
			highest = LIT
			if s.player:
				glow = true
			else:
				world_lit += 1
		elif d2 <= s.dim * s.dim and highest < DIM:
			highest = DIM
	if highest >= LIT and (world_lit >= 2 or (world_lit >= 1 and glow)):
		return BLAZING
	return highest


## A source as the rules see it.
static func source(x: float, z: float, lit: float, dim: float, player := false) -> Dictionary:
	return {x = x, z = z, lit = lit, dim = dim, player = player}
