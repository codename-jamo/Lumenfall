shader_type spatial;
// v8.16 (#36: "the oil bar blends in with the Blazing light on the ground"): a dark plate behind the oil gauge, a little
// wider than it with soft ends, so the gauge reads on bright Blazing ground as well as in the dark (shaders.js
// gaugePlateMaterial). alpha follows the gauge's.
render_mode unshaded, depth_test_disabled, depth_draw_never, cull_disabled, fog_disabled;
uniform float alpha = 0.0;
void fragment() {
	float e = smoothstep(0.0, 0.14, UV.y) * smoothstep(1.0, 0.86, UV.y) * smoothstep(0.0, 0.04, UV.x) * smoothstep(1.0, 0.96, UV.x);
	ALBEDO = vec3(0.03, 0.018, 0.01);
	ALPHA = 0.9 * e * min(1.0, alpha * 1.25);
}
