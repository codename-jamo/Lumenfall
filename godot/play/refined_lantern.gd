class_name RefinedLantern
extends Node3D
## The Lamplighter's refined lantern (the "Lamplighter refined pilot" asset), as a drop-in for the baked one in
## viewmodel.gd: same fist, same grip axis, same sway. It only draws; oil, heat and the beam stay in the rules.
## - Fuel: set_fuel() turns the dial's needle. The pilot's own dial faces across the handle, so in the fist you would
##   only see its edge; a copy of its bezel, face and needle sits on the base panel that faces you. Both are live.
## - Flame: the 24-frame atlas on the wick; burn() takes the game's brightness, colour and sputter.
## - Heat: the baked lantern's own heat dial, cut from its mesh and sized to match the fuel dial, on the next panel, with
##   a dark face of its own (tools/heat_dial.py: a flame and a red zone) so it isn't taken for a second fuel dial.
##   viewmodel.gd turns the needle as before; set_heat() lights the flame and the red zone.
## Made in the lantern group's frame: grip along x at y +0.005, the player on the -x side.

const DIR := "res://assets/lantern-refined/"
const SHELL := DIR + "lamplighter_shell.glb"
const PARTS := DIR + "lamplighter_inner_parts.glb"
const ATLAS := DIR + "oil_flame_atlas.png"
const HEAT_FACE := DIR + "heat_dial.png"
const HEAT_GLOW := DIR + "heat_dial_glow.png"

const SIZE := 0.805                        # its 2.6 cm leather grip becomes the 2.1 cm one the fist is closed on
const GRIP := Vector3(0.0, 0.387, -0.002)  # the grip's centre in the asset
const GRIP_AT := Vector3(0.0, 0.005, 0.0)  # and in the lantern group (viewmodel.py BAIL_TOP)
const TURN := deg_to_rad(-9.0)             # a little round in the fist, so a pane and not a bar is in front of the wick
const OWN_LIGHT := 0.13                    # the flame's light on the lantern itself, as a share of its light on the sleeve:
                                           # this close it would burn the brass and burner white and hide the flame
const GLOW := 0.3                          # and the additive glow in the panes, as a share of the baked lantern's
const HALO_BACK := 0.09                    # the halo behind the lantern: at the wick it washes out the far side and the dial
const LAYER := 2                           # render layer (bit value) of the lantern's own meshes
const DIAL := Vector3(0.005, 0.0545, 0.0697)
const BEZEL_R := 0.0290                    # what counts as the dial's bezel in the shell mesh
const BEZEL_Z := 0.0600
const EMPTY_ANGLE := deg_to_rad(127.0)     # the printed scale, from the asset
const FULL_ANGLE := deg_to_rad(-127.0)
const FRAMES := 24
const FPS := 24.0
const FLAME_PX := 0.000112
const FLAME_Y := 0.0185                    # the sprite's centre above the wick
const HEAT_AT := Vector3(-0.085, -0.255, 0.0)   # the baked lantern's heat dial (viewmodel.py GAUGE)
const HEAT_R := 0.0355
const HEAT_FACE_R := 0.0300                # its new face, just inside the bezel
const HEAT_FACE_X := -0.0911               # over the printed face, under the needle (at -0.0925)
const HEAT_SIZE := 0.64
const HEAT_TURN := deg_to_rad(45.0)        # the next panel round from the fuel dial, the one turned more toward you

var asset := Node3D.new()
var needles: Array[Node3D] = []
var flame: Node3D
var sprite: Sprite3D
var glass_mesh: ArrayMesh
var glass_mat: StandardMaterial3D
var glass: MeshInstance3D
var heat_mount := Node3D.new()             # holds the heat dial and viewmodel.gd's needle, in the baked lantern's frame
var heat_mat: StandardMaterial3D
var own_light: OmniLight3D
var fuel := -1.0
var clock := 0.0


static func available() -> bool:
	for p in [SHELL, PARTS, ATLAS, HEAT_FACE, HEAT_GLOW]:
		if not ResourceLoader.exists(p): return false
	return true


## False if the asset isn't what we expect (then viewmodel.gd builds the baked lantern).
func build(baked: ArrayMesh, baked_mat: Material) -> bool:
	var shell_ps := load(SHELL) as PackedScene
	var parts_ps := load(PARTS) as PackedScene
	var atlas := load(ATLAS) as Texture2D
	if shell_ps == null or parts_ps == null or atlas == null: return false
	var shell := shell_ps.instantiate()
	var parts := parts_ps.instantiate() as Node3D
	var src: MeshInstance3D = null
	for m in shell.find_children("*", "MeshInstance3D", true, false): src = m
	var dial := parts.find_child("GaugeAssembly", true, false) as Node3D
	flame = parts.find_child("FlamePivot", true, false) as Node3D
	if src == null or dial == null or flame == null or dial.find_child("GaugeNeedlePivot", true, false) == null:
		shell.free(); parts.free()
		return false
	add_child(asset)
	asset.scale = Vector3.ONE * SIZE
	asset.rotation.y = PI + TURN                  # the big reflector away from you, clear panes toward you
	asset.position = GRIP_AT - asset.basis * GRIP
	# ---- the shell: metal and panes as separate meshes, in the asset's own metres
	var xf := _to_root(src, shell)
	var metal_mat: StandardMaterial3D
	for i in src.mesh.get_surface_count():
		var mat := src.mesh.surface_get_material(i) as StandardMaterial3D
		if mat != null and mat.resource_name.contains("Transparent_Glass"):
			glass_mat = mat.duplicate()
			glass_mesh = _part(src.mesh, i, xf)
		else:
			metal_mat = mat
			_add(asset, _part(src.mesh, i, xf), mat)
			var bezel := _part(src.mesh, i, xf, func(p: Vector3) -> bool:
				return p.z > BEZEL_Z and Vector2(p.x - DIAL.x, p.y - DIAL.y).length() < BEZEL_R)
			if bezel != null: _front_dial(bezel, metal_mat, dial)
	shell.free()
	if glass_mesh == null or metal_mat == null:
		parts.free()
		return false
	# truly blended over the flame (glTF BLEND can import as a depth prepass, which would hide it)
	glass_mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	glass_mat.depth_draw_mode = BaseMaterial3D.DEPTH_DRAW_DISABLED
	glass_mat.render_priority = 2
	glass_mat.roughness = 0.075
	glass_mat.metallic_specular = 0.6
	glass = _add(asset, glass_mesh, glass_mat)
	glass.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	# ---- burner, wick, dial and flame
	asset.add_child(parts)
	needles.append(dial.find_child("GaugeNeedlePivot", true, false))
	for c in flame.get_children(): c.hide()     # the first pilot's solid flame
	for m in flame.find_children("*", "GeometryInstance3D", true, false):
		m.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	sprite = Sprite3D.new()
	sprite.texture = atlas
	sprite.hframes = 6
	sprite.vframes = 4
	sprite.pixel_size = FLAME_PX
	sprite.billboard = BaseMaterial3D.BILLBOARD_FIXED_Y
	sprite.shaded = false
	sprite.double_sided = true
	sprite.render_priority = 1
	sprite.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	flame.add_child(sprite)
	_heat_dial(baked, baked_mat)
	for m in find_children("*", "GeometryInstance3D", true, false): m.layers = LAYER
	return true


## The flame's light, split in two: the game's own one keeps lighting the fist and sleeve, a weaker twin the lantern.
func split_light(main: OmniLight3D) -> void:
	main.position = wick()
	own_light = main.duplicate()
	main.light_cull_mask &= ~LAYER
	own_light.light_cull_mask = LAYER
	main.get_parent().add_child(own_light)


func sync_light(main: OmniLight3D) -> void:
	own_light.visible = main.visible
	own_light.light_color = main.light_color
	own_light.light_energy = main.light_energy * OWN_LIGHT


## The wick, in the lantern group's frame (for the flame's light and the halo).
func wick() -> Vector3:
	return asset.transform * (flame.position + Vector3(0, FLAME_Y, 0))


## The dial: 0 empty .. 1 full. The needle eases to it as the asset's own does; snap skips that.
func set_fuel(f: float, dt: float, snap := false) -> void:
	if fuel < 0: snap = true
	fuel = clampf(f, 0, 1)
	var target := lerpf(EMPTY_ANGLE, FULL_ANGLE, fuel)
	for n in needles:
		n.rotation.z = target if snap else lerpf(n.rotation.z, target, 1.0 - exp(-8.5 * dt))


## The flame: b the game's lantern brightness (0.05 .. 1.2, flicker and sputter already in it), col its colour.
func burn(lit: bool, b: float, col: Color, sputter: bool, dt: float) -> void:
	flame.visible = lit
	if not lit: return
	clock += dt
	sprite.frame = int(clock * FPS) % FRAMES
	var h := lerpf(0.5, 1.08, clampf(b, 0, 1)) * (0.6 if sputter else 1.0)
	sprite.scale = Vector3(lerpf(0.72, 1.0, clampf(b, 0, 1)), h, 1)
	sprite.position.y = FLAME_Y * h             # grow from the wick, not from the middle
	sprite.modulate = Color(col.r, col.g, col.b, 1)


## The heat dial's glow: 0 cold .. 1 about to lock, faint at first and strong in the red; locked, it pulses.
func set_heat(h: float, locked: bool, t: float) -> void:
	h = clampf(h, 0, 1)
	heat_mat.emission_energy_multiplier = 0.9 + 0.5 * sin(t * 12) if locked else 0.25 * h + 0.75 * h * h * h


# ---------------------------------------------------------------- the dials
func _front_dial(bezel: ArrayMesh, mat: Material, dial: Node3D) -> void:
	var turn := Node3D.new()                    # +z (the asset's dial side) turned to the side facing you
	turn.rotation.y = PI / 2
	turn.position = Vector3(0, 0, DIAL.x)       # centred on its panel
	asset.add_child(turn)
	_add(turn, bezel, mat)
	var copy := dial.duplicate() as Node3D
	turn.add_child(copy)
	needles.append(copy.find_child("GaugeNeedlePivot", true, false))


func _heat_dial(baked: ArrayMesh, mat: Material) -> void:
	add_child(heat_mount)
	var b := Basis(Vector3.UP, HEAT_TURN).scaled(Vector3.ONE * HEAT_SIZE)
	# the dial's back on the panel: flats of the base are 0.0685 * SIZE from the middle
	heat_mount.transform = Transform3D(Basis(Vector3.UP, TURN)) * Transform3D(b, b.orthonormalized() * Vector3(-0.0685 * SIZE, 0, 0) \
		+ Vector3(0, GRIP_AT.y + (DIAL.y - GRIP.y) * SIZE, 0) - b * Vector3(-0.0745, HEAT_AT.y, 0))
	var m := _part(baked, 0, Transform3D.IDENTITY, func(p: Vector3) -> bool:
		return p.x < -0.0725 and Vector2(p.y - HEAT_AT.y, p.z).length() < HEAT_R)
	if m != null: _add(heat_mount, m, mat)
	heat_mat = StandardMaterial3D.new()
	heat_mat.albedo_texture = load(HEAT_FACE)
	heat_mat.roughness = 0.55
	heat_mat.emission_enabled = true
	heat_mat.emission = Color.BLACK             # added to the texture
	heat_mat.emission_texture = load(HEAT_GLOW)
	heat_mat.emission_energy_multiplier = 0.0
	var face := _add(heat_mount, _disc(HEAT_FACE_R), heat_mat)
	face.position = Vector3(HEAT_FACE_X, HEAT_AT.y, 0)
	face.rotation.y = -PI / 2                   # as the needle's pivot


## The needle viewmodel.gd made, dressed for the dark face.
func dress_needle(needle: MeshInstance3D) -> void:
	var m := StandardMaterial3D.new()
	m.albedo_color = Color(0.95, 0.89, 0.74)
	m.roughness = 0.5
	m.emission_enabled = true
	m.emission = Color(0.95, 0.80, 0.55)
	m.emission_energy_multiplier = 0.12
	needle.material_override = m
	needle.layers = LAYER


# ---------------------------------------------------------------- mesh helpers
## A flat disc facing +z, a texture's inscribed circle on it.
func _disc(r: float) -> ArrayMesh:
	var st := SurfaceTool.new()
	st.begin(Mesh.PRIMITIVE_TRIANGLES)
	st.set_normal(Vector3(0, 0, 1))
	for i in 48:
		for a in [-1.0, float(i + 1), float(i)]:
			var p := Vector2.ZERO if a < 0 else Vector2.from_angle(a * TAU / 48)
			st.set_uv(Vector2(0.5 + p.x * 0.5, 0.5 - p.y * 0.5))
			st.add_vertex(Vector3(p.x * r, p.y * r, 0))
	return st.commit()


func _add(to: Node3D, mesh: Mesh, mat: Material) -> MeshInstance3D:
	var mi := MeshInstance3D.new()
	mi.mesh = mesh
	mi.material_override = mat
	to.add_child(mi)
	return mi


func _to_root(n: Node3D, top: Node) -> Transform3D:
	var xf := n.transform
	var p := n.get_parent()
	while p != null and p != top and p is Node3D:
		xf = p.transform * xf
		p = p.get_parent()
	return xf


## One surface of a mesh, moved by xf; with keep, only the triangles whose three corners pass.
func _part(src: Mesh, surface: int, xf: Transform3D, keep := Callable()) -> ArrayMesh:
	var a := src.surface_get_arrays(surface)
	var pos: PackedVector3Array = a[Mesh.ARRAY_VERTEX]
	var nrm: PackedVector3Array = a[Mesh.ARRAY_NORMAL]
	var nb := xf.basis.orthonormalized()        # uniform scale only
	for i in pos.size():
		pos[i] = xf * pos[i]
		nrm[i] = nb * nrm[i]
	var tan = a[Mesh.ARRAY_TANGENT]
	if tan != null:
		for i in pos.size():
			var v := nb * Vector3(tan[i * 4], tan[i * 4 + 1], tan[i * 4 + 2])
			tan[i * 4] = v.x; tan[i * 4 + 1] = v.y; tan[i * 4 + 2] = v.z
	var idx: PackedInt32Array = a[Mesh.ARRAY_INDEX]
	if keep.is_valid():
		var ok := PackedByteArray(); ok.resize(pos.size())
		for i in pos.size(): ok[i] = 1 if keep.call(pos[i]) else 0
		var some := PackedInt32Array()
		for i in range(0, idx.size(), 3):
			if ok[idx[i]] and ok[idx[i + 1]] and ok[idx[i + 2]]:
				some.append_array([idx[i], idx[i + 1], idx[i + 2]])
		if some.is_empty(): return null
		idx = some
	var out := []
	out.resize(Mesh.ARRAY_MAX)
	out[Mesh.ARRAY_VERTEX] = pos
	out[Mesh.ARRAY_NORMAL] = nrm
	out[Mesh.ARRAY_TANGENT] = tan
	out[Mesh.ARRAY_TEX_UV] = a[Mesh.ARRAY_TEX_UV]
	out[Mesh.ARRAY_INDEX] = idx
	var mesh := ArrayMesh.new()
	mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, out)
	return mesh
