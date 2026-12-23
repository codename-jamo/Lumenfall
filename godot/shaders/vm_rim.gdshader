shader_type spatial;
// The older viewmodel lanterns (avatarModels.js vmRimMaterial): baked vertex colours, unlit, plus a warm light from
// the lantern's flame: faces turned toward it catch it, edges turned toward it most (the rim that makes the dark fist
// and sleeve read as shapes). k: strength (the arm takes it fully, the brass half).
render_mode unshaded;

uniform vec3 lamp = vec3(0.0);
uniform vec3 rim = vec3(0.0);
uniform float k = 1.0;

varying vec3 v_world;

void vertex() {
	v_world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 n = normalize((INV_VIEW_MATRIX * vec4(NORMAL, 0.0)).xyz);
	vec3 v = normalize(CAMERA_POSITION_WORLD - v_world);
	vec3 to_l = lamp - v_world;
	float d = length(to_l);
	vec3 l = to_l / max(d, 1e-4);
	float face = max(dot(n, l), 0.0);
	float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.5);
	float att = 1.0 / (1.0 + d * d * 30.0);
	vec3 warm = pow(rim, vec3(2.2)) * vec3(1.0, 0.78, 0.5);
	ALBEDO = pow(COLOR.rgb, vec3(2.2)) + warm * k * att * (face * 0.45 + face * fres * 1.6);
}
