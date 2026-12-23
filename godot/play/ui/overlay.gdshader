// CSS radial-gradient(ellipse at <center>, c0 s0, c1 s1, c2 s2) (farthest-corner) for the HUD's full-screen overlays
// (hurt vignette, low oil, surge smog, screen scrims). Opacity comes from the node's modulate.
shader_type canvas_item;

uniform vec4 c0 : source_color = vec4(0.0);
uniform vec4 c1 : source_color = vec4(0.0);
uniform vec4 c2 : source_color = vec4(0.0);
uniform vec3 stops = vec3(0.0, 0.5, 1.0);
uniform vec2 center = vec2(0.5);

void fragment() {
	vec2 far = max(center, vec2(1.0) - center) * 1.41421356;
	float t = length((UV - center) / far);
	vec4 c;
	if (t <= stops.x) c = c0;
	else if (t <= stops.y) c = mix(c0, c1, (t - stops.x) / max(1e-4, stops.y - stops.x));
	else if (t <= stops.z) c = mix(c1, c2, (t - stops.y) / max(1e-4, stops.z - stops.y));
	else c = c2;
	COLOR = c;
}
