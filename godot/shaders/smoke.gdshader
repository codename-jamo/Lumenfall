shader_type spatial;
// Smog puffs (fx.js smoke pool): like points.gdshader but alpha-blended, so dark smoke darkens what is behind it.
render_mode unshaded, depth_draw_never, cull_disabled, blend_mix;

varying vec4 v_col;

void vertex() {
	v_col = COLOR;
	float s = INSTANCE_CUSTOM.x;
	vec3 centre = (MODEL_MATRIX * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
	vec3 world = centre + (INV_VIEW_MATRIX[0].xyz * VERTEX.x + INV_VIEW_MATRIX[1].xyz * VERTEX.y) * s;
	POSITION = PROJECTION_MATRIX * VIEW_MATRIX * vec4(world, 1.0);
}

void fragment() {
	float r = length(UV - 0.5) * 2.0;
	float a = pow(max(0.0, 1.0 - r), 1.6) * v_col.a;
	if (a <= 0.004) discard;
	ALBEDO = v_col.rgb;
	ALPHA = a;
}
