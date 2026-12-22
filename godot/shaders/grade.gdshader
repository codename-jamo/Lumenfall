// The PTR's grade (probe/web/src/view/post.js, COMPOSE after the bloom add and sRGB encode), as a screen pass.
// Runs on the tonemapped, sRGB-encoded frame, as the PTR's 'srgb' display does. Glow is Godot's own (before this).
shader_type canvas_item;

uniform sampler2D screen_tex : hint_screen_texture, filter_nearest;
uniform vec3 shadow_tint = vec3(0.035, 0.075, 0.08);   // added in the shadows (teal)
uniform vec3 light_tint = vec3(1.06, 0.97, 0.82);      // multiplied into the highlights (amber)
uniform float contrast = 0.2;
uniform float saturation = 0.84;
uniform float vignette = 0.4;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + TIME) * 43758.5453); }

void fragment() {
	vec3 c = texture(screen_tex, SCREEN_UV).rgb;
	c = c / (1.0 + max(vec3(0.0), c - 0.85) * 0.6);
	float l = dot(c, vec3(0.299, 0.587, 0.114));
	float sh = 1.0 - smoothstep(0.0, 0.35, l), hi = smoothstep(0.25, 0.9, l);
	c += shadow_tint * sh;
	c *= mix(vec3(1.0), light_tint, hi);
	c = mix(c, c * c * (3.0 - 2.0 * c), contrast);
	l = dot(c, vec3(0.299, 0.587, 0.114));
	c = mix(vec3(l), c, mix(saturation, 1.0, hi * 0.35));
	vec2 res = 1.0 / SCREEN_PIXEL_SIZE;
	vec2 q = (SCREEN_UV - 0.5) * vec2(res.x / res.y, 1.0) * 0.9;
	c *= 1.0 - vignette * smoothstep(0.35, 1.05, dot(q, q) * 1.6);
	c += (hash(SCREEN_UV * res) - 0.5) / 255.0;
	COLOR = vec4(clamp(c, 0.0, 1.0), 1.0);
}
