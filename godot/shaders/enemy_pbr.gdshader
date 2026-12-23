shader_type spatial;
// The Murk with a real model (Meshy-made, art/concepts): the textured soot body is lit by the lamps and lanterns like
// the world, and keeps enemy.gdshader's readability tricks on top: the light-level rim (cold teal in Dark / Dim, amber
// in Lit / Blazing), the glowing eyes (bright warm texels of the albedo), the wind-up / roar glow, the hit / tell
// flash on the silhouette, and the dithered dissolve on death. Same instance uniforms as enemy.gdshader. glass_gain > 0
// (the Lamp-Eater) lights the pale teal lamp glass in glow_col: teal in the dark, amber once it stands in Blazing.
render_mode cull_disabled;

uniform sampler2D albedo_tex : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D orm_tex : hint_default_white, filter_linear_mipmap_anisotropic;   // glTF: G roughness, B metallic
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap_anisotropic;
uniform float eye_gain = 6.0;
uniform float glass_gain = 0.0;   // lamp glass glow (pale teal texels); 0 = none
uniform float soot = 0.45;      // the Murk drinks light: the body stays darker than the street around it

instance uniform vec3 glow_col = vec3(0.56, 0.97, 0.89);
instance uniform float lvl = 0.0;      // light level under the enemy (0 Dark .. 3 Blazing)
instance uniform float flash = 0.0;    // hit / tell flash
instance uniform float hot = 0.0;      // glow boost (wind-ups, roars)
instance uniform float eye = 0.0;      // watching: the eyes burn brighter, the body sinks
instance uniform float alpha = 1.0;    // dissolve (dithered)

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

void fragment() {
	if (alpha < 1.0 && hash12(FRAGCOORD.xy) > alpha) discard;
	vec3 a = texture(albedo_tex, UV).rgb;
	vec4 orm = texture(orm_tex, UV);
	ALBEDO = a * soot * (1.0 - 0.6 * eye);
	SPECULAR = 0.2;
	ROUGHNESS = max(orm.g, 0.6);       // soot: never glossy
	METALLIC = 0.0;
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	float rim = 1.0 - abs(dot(NORMAL, VIEW));
	vec3 rim_col;
	// thin torn flaps graze the view everywhere, so the rim is kept faint and tight (the flat Murk's was a full step)
	if (lvl < 1.5) rim_col = vec3(0.184, 0.431, 0.4) * smoothstep(0.8, 0.97, rim) * 0.25 * (1.0 - eye);
	else if (lvl < 2.5) rim_col = vec3(0.6, 0.32, 0.1) * smoothstep(0.8, 0.97, rim) * 0.15;
	else rim_col = vec3(1.0, 0.6, 0.2) * smoothstep(0.75, 0.95, rim) * 0.3;
	// the eyes: the bright, warm texels (the rest of the soot is dark)
	float lum = dot(a, vec3(0.299, 0.587, 0.114));
	float warm = step(a.b * 1.15, a.r);
	float eyes = smoothstep(0.4, 0.6, lum) * warm;
	vec3 eye_col = a * eye_gain * (1.0 + hot + eye * 1.5) * eyes;
	vec3 hot_col = pow(glow_col, vec3(2.2)) * max(hot, 0.0) * 0.25 * smoothstep(0.3, 0.9, rim);
	vec3 fl = vec3(2.2, 2.0, 1.6) * flash * max(smoothstep(0.6, 0.9, rim) * 0.6, eyes);
	// lamp glass: pale teal texels (green and blue over red, not dark)
	float rr = max(a.r, 0.01);
	float glass = smoothstep(1.06, 1.2, a.g / rr) * smoothstep(0.98, 1.06, a.b / rr) * smoothstep(0.1, 0.2, lum);
	vec3 glass_col = mix(a * 3.0, pow(glow_col, vec3(2.2)), 0.6) * glass * glass_gain * (1.0 + 0.4 * max(hot, 0.0));
	EMISSION = rim_col + eye_col + hot_col + fl + glass_col;
}
