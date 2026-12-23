class_name EnemyView
extends Node3D
## The enemies, drawn from G.enemies each frame (enemyView.js). First pass: stand-in capsules.

const ENEMY_COLORS := {wisp = Color(0.55, 0.85, 1.0), gloam = Color(0.25, 0.2, 0.35), snuffer = Color(0.1, 0.1, 0.12),
	lampEater = Color(0.35, 0.05, 0.05)}
const ENEMY_SIZE := {wisp = Vector2(0.35, 0.9), gloam = Vector2(0.7, 2.0), snuffer = Vector2(0.45, 1.5),
	lampEater = Vector2(1.5, 4.0)}

var G: Dictionary
var enemy_nodes := {}            # enemy id -> MeshInstance3D


func setup(g: Dictionary) -> void:
	G = g


## A new night: drop every enemy node.
func reset() -> void:
	for n in enemy_nodes.values(): n.queue_free()
	enemy_nodes.clear()


func sync() -> void:
	var seen := {}
	for e in G.enemies:
		var id: int = e.get_instance_id() if e is Object else hash(e.get("id", e.get("seed", 0)))
		seen[id] = true
		var n: MeshInstance3D = enemy_nodes.get(id)
		if n == null:
			n = MeshInstance3D.new()
			var sz: Vector2 = ENEMY_SIZE.get(e.type, Vector2(0.5, 1.6))
			var cap := CapsuleMesh.new()
			cap.radius = sz.x
			cap.height = sz.y
			n.mesh = cap
			var m := StandardMaterial3D.new()
			m.albedo_color = ENEMY_COLORS.get(e.type, Color(0.2, 0.2, 0.2))
			m.roughness = 0.6
			if e.type == "wisp":
				m.emission_enabled = true
				m.emission = Color(0.4, 0.8, 1.0)
				m.emission_energy_multiplier = 2.0
			n.material_override = m
			add_child(n)
			enemy_nodes[id] = n
		var sz2: Vector2 = ENEMY_SIZE.get(e.type, Vector2(0.5, 1.6))
		var sc := JS.num(e, "scale")
		if sc <= 0: sc = 1.0
		n.position = Vector3(e.x, JS.num(e, "y") + sz2.y * 0.5 * sc, e.z)
		n.rotation.y = JS.num(e, "yaw")
		n.scale = Vector3.ONE * sc
		n.visible = not JS.truthy(e.get("dead"))
	for id in enemy_nodes.keys():
		if not seen.has(id):
			enemy_nodes[id].queue_free()
			enemy_nodes.erase(id)
