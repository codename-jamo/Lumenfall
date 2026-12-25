shader_type spatial;
// The curved oil gauge hugging the viewmodel lantern (shaders.js gaugeMaterial): UV.x along the arc (0 empty .. 1 full),
// UV.y across it. fill: oil share; tick: relight cost and the light-refill cap; mode: 0 steady, 1 refilling,
// 2 draining, 3 low; alpha: fade.
render_mode unshaded, depth_test_disabled, depth_draw_never, cull_disabled, fog_disabled;

uniform float fill = 1.0;
uniform vec2 tick = vec2(0.2, 0.5);
uniform float mode = 0.0;
uniform float alpha = 0.0;
uniform vec3 col : source_color = vec3(1.0, 0.765, 0.353);

void fragment() {
	float x = UV.x, y = UV.y, t = TIME;
	float edge = smoothstep(0.0, 0.04, y) * smoothstep(1.0, 0.96, y);   // v8.16: a crisper edge (it sits on a dark plate now)
	float rim = 1.0 - smoothstep(0.0, 0.22, min(y, 1.0 - y));
	vec3 track = vec3(0.05, 0.035, 0.02);
	float on = step(x, fill);
	// v8.16: a deeper, more saturated fill (col squared: amber -> orange amber) with a pale core line, so it doesn't match
	// pale Blazing ground
	vec3 c = mix(col * col * 1.05, mix(col, vec3(1.0), 0.55), smoothstep(0.32, 0.0, abs(y - 0.5)));
	if (mode > 2.5) c = mix(vec3(1.0, 0.25, 0.08), vec3(1.0, 0.7, 0.4), 0.5 + 0.5 * sin(t * 10.0));
	else if (mode > 1.5) c = mix(c, vec3(0.6, 0.95, 0.88), 0.2 + 0.12 * sin(t * 6.0));
	float band = mode > 0.5 && mode < 1.5 ? smoothstep(0.08, 0.0, abs(fract(x * 3.0 - t * 1.2) - 0.5) - 0.38) : 0.0;
	c += vec3(0.5, 0.4, 0.25) * band * on;
	float lead = smoothstep(0.025, 0.0, abs(x - fill)) * (mode > 1.5 ? 1.0 : 0.6);
	vec3 o = mix(track, c, on);
	o = mix(o, vec3(1.0, 0.97, 0.88), lead * 0.85);
	o = mix(o, vec3(0.02, 0.012, 0.0), rim * 0.85);
	float tk = max(smoothstep(0.014, 0.0, abs(x - tick.x)), smoothstep(0.014, 0.0, abs(x - tick.y)));
	o = mix(o, vec3(1.0, 0.96, 0.86), tk * 0.95);
	ALBEDO = o;
	ALPHA = (mix(0.9, 1.0, on) * edge + tk * 0.7 * (1.0 - edge)) * alpha;
}
