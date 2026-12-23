shader_type spatial;
// The Murk (shaders.js enemyMaterial): soot-dark cut-outs. The body sinks into the fog; a cold teal rim in Dark / Dim
// and an amber one in Lit / Blazing keeps the silhouette readable; the glowing parts (eyes, weak points, wind-up
// slashes) and the hit / tell flash are drawn over it, so telegraphs always read.
// Vertex COLOR: rgb body colour, a = 1 on glowing parts.
render_mode unshaded;   // a flat cut-out, as on the web: fog still applies

instance uniform vec3 glow_col = vec3(0.56, 0.97, 0.89);
instance uniform float lvl = 0.0;      // light level under the enemy (0 Dark .. 3 Blazing)
instance uniform float flash = 0.0;    // hit / tell flash
instance uniform float hot = 0.0;      // glow boost (wind-ups, roars)
instance uniform float eye = 0.0;      // watching: mostly eyes
instance uniform float alpha = 1.0;    // dissolve (dithered)

varying float v_glow;
varying vec3 v_col;

void vertex() {
	v_glow = COLOR.a;
	v_col = COLOR.rgb;
}

float hash12(vec2 p) {
	vec3 p3 = fract(vec3(p.xyx) * 0.1031);
	p3 += dot(p3, p3.yzx + 33.33);
	return fract((p3.x + p3.y) * p3.z);
}

void fragment() {
	if (alpha < 1.0 && hash12(FRAGCOORD.xy) > alpha) discard;
	float rim = 1.0 - abs(dot(NORMAL, VIEW));
	vec3 body = pow(v_col, vec3(2.2)) * (0.6 + 0.3 * lvl) * (1.0 - 0.75 * eye);
	vec3 rim_col = vec3(0.0);
	if (lvl < 1.5) rim_col = vec3(0.184, 0.431, 0.4) * step(0.7, rim) * 0.6 * (1.0 - eye);
	else if (lvl < 2.5) rim_col = vec3(0.6, 0.32, 0.1) * step(0.62, rim) * 0.6;
	else rim_col = vec3(1.0, 0.6, 0.2) * step(0.55, rim);
	vec3 glow = pow(glow_col, vec3(2.2)) * (1.0 + hot + eye * 0.6) * 1.8;
	vec3 fl = vec3(2.2, 2.0, 1.6) * flash * max(step(0.55, rim), v_glow);
	ALBEDO = mix(body + rim_col, glow, v_glow) + fl;
}
