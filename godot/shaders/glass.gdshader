shader_type spatial;
// Window glass and lamp flames, one material for the whole district (view/shaders.js GLASS_FRAG_PBR).
// Per instance (MultiMesh colour): r = state / 10, g = seed. The rules switch a part's state through
// world.glass.setAttr('aState', part, [state]) (play/district_glass.gd):
//   0 waiting (someone home: warm behind curtains, some panes dark)  1 saved (a warm lit room)  2 lost (murk behind)
//   3 boarded  4 a lit lamp  5 a dead lamp  6 a door  7 dim-only (a small cool flame)  8 embers in a dead lamp

varying flat float v_state;
varying flat float v_seed;
varying vec3 v_local;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void vertex() {
	v_state = floor(COLOR.r * 10.0 + 0.5);
	v_seed = COLOR.g;
	v_local = VERTEX;
}

void fragment() {
	float s = v_state;
	float t = TIME;
	vec3 alb = vec3(0.015, 0.02, 0.022);
	float rough = 0.08;
	vec3 emit = vec3(0.0);
	float hp = hash(vec2(v_seed * 97.0, floor(v_local.x * 0.9) + floor(v_local.y * 0.7)));
	if (s < 0.5) {
		if (hp < 0.75) {
			float fl = 0.88 + 0.12 * sin(t * (1.1 + hp * 3.0) + v_seed * 40.0);
			emit = vec3(0.62, 0.36, 0.12) * fl * 0.55;
		} else {
			emit = vec3(0.03, 0.07, 0.08) * 0.15;
		}
	} else if (s < 1.5) {
		float fl = (0.9 + 0.1 * sin(t * (3.0 + v_seed * 4.0) + v_seed * 40.0)) * (0.82 + 0.3 * hp);
		emit = vec3(1.0, 0.62, 0.28) * fl * 1.3;
	} else if (s < 2.5) {
		float sw = 0.5 + 0.5 * sin(t * 0.8 + v_local.x * 3.0 + v_local.y * 2.0 + v_seed * 20.0);
		emit = mix(vec3(0.0, 0.02, 0.025), vec3(0.03, 0.14, 0.12), sw) * 1.2;
	} else if (s < 3.5) {
		alb = vec3(0.10, 0.06, 0.035);
		rough = 0.85;
	} else if (s < 4.5) {
		float fl = 0.92 + 0.08 * sin(t * 17.0 + v_seed * 30.0);
		emit = vec3(1.0, 0.72, 0.38) * 9.0 * fl;
	} else if (s < 5.5) {
		alb = vec3(0.02, 0.02, 0.02);
	} else if (s > 7.5) {
		float br = 0.6 + 0.4 * sin(t * (1.6 + v_seed) + v_seed * 30.0);
		emit = vec3(0.85, 0.22, 0.05) * br * 2.0;
	} else if (s > 6.5) {
		float fl = 0.85 + 0.15 * sin(t * 9.0 + v_seed * 20.0);
		emit = vec3(0.62, 0.82, 0.92) * fl * 3.0;
	} else {
		alb = vec3(0.09, 0.055, 0.035);
		rough = 0.7;
	}
	ALBEDO = alb;
	ROUGHNESS = rough;
	METALLIC = 0.0;
	SPECULAR = 0.6;
	EMISSION = emit;
}
