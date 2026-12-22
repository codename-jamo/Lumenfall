class_name Classes
extends RefCounted
## STUB of rules/classes/index.js: not ported yet. The port replaces this whole file.

static func fx_event(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.fx_event")
	return null

static func play_fx(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.play_fx")
	return null

static func aim_point(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.aim_point")
	return null

static func cooldowns(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.cooldowns")
	return null

static func use_ability(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.use_ability")
	return null

static func update_abilities(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.update_abilities")
	return null

static func flare_lights(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	push_error("not ported: Classes.flare_lights")
	return null

# re-exports: doFlash, freeFlash
# re-exported from arcwright.js (keep these forwarding functions in the port)
static func do_flash(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	return Arcwright.do_flash(a, b, c, d, e, f, g, h)

static func free_flash(a = null, b = null, c = null, d = null, e = null, f = null, g = null, h = null) -> Variant:
	return Arcwright.free_flash(a, b, c, d, e, f, g, h)
