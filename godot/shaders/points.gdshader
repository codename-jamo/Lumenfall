shader_type spatial;
// Particles (shaders.js pointsMaterial): camera-facing quads, one MultiMesh instance each. Instance colour = rgba,
// INSTANCE_CUSTOM.x = size in metres (the web's aSize: a point sprite that size in the world). Soft round falloff.
// The glow pool is additive (the #define comes from the material's variant below).
render_mode unshaded, depth_draw_never, cull_disabled, fog_disabled, blend_add;

varying vec4 v_col;

void vertex() {
	v_col = COLOR;
	float s = INSTANCE_CUSTOM.x;
	vec3 centre = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	vec3 right = INV_VIEW_MATRIX[0].xyz;
	vec3 up = INV_VIEW_MATRIX[1].xyz;
	vec3 world = centre + (right * VERTEX.x + up * VERTEX.y) * s;
	POSITION = PROJECTION_MATRIX * VIEW_MATRIX * vec4(world, 1.0);
}

void fragment() {
	vec2 d = UV - 0.5;
	float r = length(d) * 2.0;
	float a = pow(max(0.0, 1.0 - r), 1.6);
	if (a * v_col.a <= 0.004) discard;
	ALBEDO = v_col.rgb * a * v_col.a;
}
