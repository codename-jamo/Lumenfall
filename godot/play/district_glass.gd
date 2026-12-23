class_name DistrictGlass
extends RefCounted
## world.glass for the play scene (geom.js PartList): the rules call setAttr('aState', part, [state]) when a household
## is saved or lost, a lamp is lit or snuffed, the beacon catches. A part is a list of glass instances, each
## [batch key, index] in the district's MultiMeshes; the state goes into the instance colour's red channel, which
## shaders/glass.gdshader reads.

var parts: Array = []            # part index -> [[key, index], ...]
var batches := {}                # set by bind() once the MultiMeshes exist


func add(ids: Array) -> int:
	parts.append(ids.duplicate())
	return parts.size() - 1


func extend(part: int, ids: Array) -> void:
	parts[part].append_array(ids)


func bind(b: Dictionary) -> void:
	batches = b


func setAttr(name: String, part, values: Array) -> void:
	if name != "aState" or part == null or int(part) < 0 or int(part) >= parts.size(): return
	var state: float = values[0]
	for id in parts[int(part)]:
		var bt: Dictionary = batches.get(id[0], {})
		var mm: MultiMesh = bt.get("mm")
		if mm == null: continue
		var c := mm.get_instance_color(id[1])
		mm.set_instance_color(id[1], Color(state / 10.0, c.g, c.b, c.a))


func state(part) -> float:
	if part == null or parts[int(part)].is_empty(): return -1.0
	var id: Array = parts[int(part)][0]
	return round(batches[id[0]].mm.get_instance_color(id[1]).r * 10.0)
