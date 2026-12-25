shader_type spatial;
// view/shaders.js TIDE: the surge's smog wall (here the First Round's walls of Murk, play/murk_wall_view.gd). Flat
// graphic billows of near-black teal with a sickly rim, rare blinking eyes deep inside, a ragged top that rolls.
render_mode unshaded, blend_mix, depth_draw_never, cull_disabled, shadows_disabled, fog_disabled;
uniform float uLayer = 0.0;
uniform float uOpacity = 1.0;

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
	return mix(mix(hash12(i), hash12(i + vec2(1, 0)), f.x), mix(hash12(i + vec2(0, 1)), hash12(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { float s = 0.0; float a = 0.5; for (int i = 0; i < 4; i++) { s += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s; }

varying vec3 vW;
void vertex() { vW = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }

void fragment() {
	vec2 u = vec2(UV.x, 1.0 - UV.y);   // (three.js planes: v runs bottom to top)
	float t = TIME * (0.9 + uLayer * 0.25);
	vec2 q = vec2(u.x * 5.0 + uLayer * 3.1, u.y * 2.2 - t * 0.22);
	float w = fbm(q + vec2(t * 0.05, 0.0));
	float n = fbm(q * 1.3 + w * 2.2 + vec2(-t * 0.08, t * 0.1));
	float top = 0.55 + 0.4 * n - uLayer * 0.04;
	float a = smoothstep(top + 0.02, top - 0.12, u.y);
	a *= smoothstep(0.0, 0.08, u.x) * smoothstep(1.0, 0.92, u.x);
	float n2 = fbm(q * 2.7 - w * 1.4 + vec2(t * 0.12, -t * 0.05));
	float tone = floor((n * 0.75 + n2 * 0.5 + (1.0 - u.y) * 0.15) * 4.0) / 4.0;
	vec3 col = mix(vec3(0.006, 0.02, 0.024), vec3(0.05, 0.15, 0.15), clamp(tone - 0.25, 0.0, 1.0));
	float lobe = smoothstep(0.05, 0.0, abs(fract((n * 0.75 + n2 * 0.5) * 4.0) - 0.02));
	col = mix(col, vec3(0.12, 0.32, 0.3), lobe * 0.6 * (1.0 - u.y * 0.5));
	col = mix(col, vec3(0.22, 0.52, 0.47), smoothstep(0.06, 0.0, abs(u.y - top + 0.03)) * 0.75);
	if (uLayer < 2.5 && a > 0.8) {
		vec2 cell = vec2(u.x * 14.0, u.y * 6.0 + uLayer * 0.37);
		vec2 id = floor(cell);
		float h = hash12(id + uLayer * 17.0);
		if (h > 0.93) {
			vec2 p = (fract(cell) - 0.5) * vec2(4.0, 3.0) - vec2((h - 0.965) * 20.0, 0.0);
			float d = min(length(p - vec2(-0.26, 0.0)), length(p - vec2(0.26, 0.0)));
			float open = step(0.15, fract(TIME * 0.3 + h * 7.0));
			col = mix(col, vec3(0.56, 0.97, 0.89), step(d, 0.13) * open);
		}
	}
	float d = length(vW - CAMERA_POSITION_WORLD);
	col = mix(col, vec3(0.01, 0.03, 0.035), clamp(d * 0.006, 0.0, 0.4));
	ALBEDO = pow(col, vec3(2.2));   // the web writes the colour straight to the screen; Godot's is linear
	ALPHA = a * uOpacity;
}
