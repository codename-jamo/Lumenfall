// The PTR's distance fog (three.js FogExp2: 1 - exp(-(density * distance)^2), in the fog colour, sky included), as a
// full-screen pass over the opaque scene, from the depth buffer. Godot's volumetric fog stays on for the lamp halos.
shader_type spatial;
render_mode unshaded, blend_mix, depth_draw_never, depth_test_disabled, cull_disabled, fog_disabled, shadows_disabled;

uniform sampler2D depth_tex : hint_depth_texture, filter_nearest;
uniform vec3 fog_color = vec3(0.0065, 0.0242, 0.0262);   // linear (#132b2d)
uniform float density = 0.026;

void vertex() {
	POSITION = vec4(VERTEX.xy, 1.0, 1.0);
}

void fragment() {
	float depth = texture(depth_tex, SCREEN_UV).r;
	vec4 view = INV_PROJECTION_MATRIX * vec4(SCREEN_UV * 2.0 - 1.0, depth, 1.0);
	float dist = depth <= 0.0 ? 1e4 : length(view.xyz / view.w);
	float d = density * dist;
	ALBEDO = fog_color;
	ALPHA = clamp(1.0 - exp(-d * d), 0.0, 1.0);
}
