shader_type spatial;
// The lantern beam cone in the world (shaders.js beamMaterial): additive, brightest at the lantern, streaked; inner =
// the white-hot core. UV.y: 0 at the far end .. 1 at the lantern (set by viewmodel.gd's cone mesh).
render_mode unshaded, blend_add, depth_draw_never, cull_disabled, fog_disabled;

uniform float on_ = 0.0;
uniform float heat = 0.0;
uniform float inner = 0.0;

void fragment() {
	float along = UV.y;
	float face = abs(dot(normalize(NORMAL + 1e-6), normalize(VIEW + 1e-6)));
	float a = pow(clamp(along, 0.0, 1.0), 1.5) * mix(0.25, 1.0, face) * smoothstep(1.0, 0.85, along);
	float streak = 0.75 + 0.25 * sin(UV.x * 60.0 + TIME * 9.0);
	vec3 c = inner > 0.5 ? vec3(1.0, 0.957, 0.839) : mix(vec3(1.0, 0.62, 0.22), vec3(1.0, 0.95, 0.78), along);
	c = mix(c, vec3(1.0, 0.478, 0.227), heat * heat * 0.75);
	ALBEDO = pow(c, vec3(2.2)) * streak * a * (inner > 0.5 ? 0.6 : 0.4) * on_ * 1.6;
}
