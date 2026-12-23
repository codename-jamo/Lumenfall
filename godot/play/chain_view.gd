class_name ChainView
extends RefCounted
## The chain of light on the ground (view/chainView.js drawLinks), drawn through G.fx each sim step where main.js
## simStep calls it. LOOPED links (two ways home): solid bright gold with a marching highlight. BRIDGE links (a single
## thread): thin flickering amber dashes. Cut-off links: teal. A link flares white-gold as the relink wave passes.
## Anchored households get a hearth-like doorstep ring with embers rising.


static func draw_links(G: Dictionary) -> void:
	var P: Dictionary = G.player
	var fx = G.fx
	var t: float = G.time
	for L in G.chain.links:
		var a: Dictionary = L[0]
		var b: Dictionary = L[1]
		var ok: bool = JS.truthy(L[2])
		var br: bool = JS.truthy(L[3])
		var e: float = float(L[4]) if L.size() > 4 else 0.0
		var mx: float = (a.x + b.x) / 2
		var mz: float = (a.z + b.z) / 2
		if (mx - P.x) ** 2 + (mz - P.z) ** 2 > 75 * 75: continue
		if ok:
			var fa := Chain.flare_of(G, a.obj) if a.get("obj") is Dictionary else 0.0
			var fb := Chain.flare_of(G, b.obj) if b.get("obj") is Dictionary else 0.0
			var fl := maxf(0, maxf(fa, fb) - 1)
			if not br:
				fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.42 + fl * 0.5, 0.3, 0.2, 0.08, 0.6, 50, 0, true)
				fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.24 + fl * 0.4, 1, 0.86 + 0.1 * fl, 0.5 + 0.5 * fl, 0.95, 50, 0, true)
				fx.dashLine(a.x, 0.055, a.z, b.x, 0.055, b.z, 0.1, 1, 0.97, 0.8, 0.9, 0.35, -t * 2.2, true)
			else:
				var fk := 0.5 + 0.3 * sin(t * 11 + e * 1.7) + 0.2 * sin(t * 23 + e)
				fx.dashLine(a.x, 0.045, a.z, b.x, 0.045, b.z, 0.24, 0.16, 0.07, 0.02, 0.7, 0.45, -t * 1.4, true)
				fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.11 + fl * 0.3, 1, 0.48 + 0.4 * fl, 0.08 + 0.6 * fl, minf(1, fk + 0.15 + fl), 0.45, -t * 1.4, true)
		else:
			fx.dashLine(a.x, 0.05, a.z, b.x, 0.05, b.z, 0.14, 0.37, 0.83, 0.77, 0.45 + 0.25 * sin(t * 9), 0.4, 0, true)
	for h in G.world.houses:
		if not JS.truthy(h.get("anchor")) or h.state != "saved": continue
		if (h.lanternX - P.x) ** 2 + (h.lanternZ - P.z) ** 2 > 70 * 70: continue
		var ox: float = h.lightX - h.lanternX
		var oz: float = h.lightZ - h.lanternZ
		var ol := Vector2(ox, oz).length()
		if ol == 0: ol = 1
		var cx: float = h.lanternX + ox / ol * 1.6
		var cz: float = h.lanternZ + oz / ol * 1.6
		var p := 0.5 + 0.5 * sin(t * 3 + float(h.id))
		fx.groundArc(cx, cz, 1.3 + 0.12 * p, 0, PI, 0.3, 0.75, 0.3, 0.05, 0.95, 12, 0.07)
		fx.groundArc(cx, cz, 0.7, -t * 0.7, PI, 0.22, 1, 0.62, 0.18, 0.95, 6, 0.075)
		fx.groundArc(cx, cz, 2.3, t * 0.4, PI, 0.14, 0.75, 0.3, 0.05, 0.7, 18, 0.07)
		if fx.rng.next() < 0.6:
			fx.ember(cx + (fx.rng.next() - 0.5) * 0.8, 0.3, cz + (fx.rng.next() - 0.5) * 0.8, 0, 2.2, 0, 0.35, true)
