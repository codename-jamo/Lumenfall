# Godot spike: the PTR harbour in Godot 4 (Forward+)

A test port, not the game. It rebuilds the PTR harbour test (`probe/web/harbour.html`) in Godot 4.8 so the look and
cost can be compared with three.js before deciding on an engine switch. Desktop only.

What's the same as the PTR: the Drowned Coast kit geometry and baked textures, the street layout, the walking, the
camera and the lit windows.

What Godot adds:
- All 8 wall lamps and the carried lantern cast real shadows.
- SDFGI bounce light and SSIL.
- Volumetric fog that the lamps light up.
- SSR reflections on the water and the cobbles.

`LightField` (`scripts/light_field.gd`) ports the game's Dark/Dim/Lit/Blazing rule. The same lamp list drives the
OmniLights, so snuffing a lamp (E) changes both what you see and what the rules say. R shows the rule's Lit and Dim
rings on the ground.

## Run

```powershell
godot --path godot
```

The kit and its textures are committed. `node godot/tools/kit_to_json.mjs` re-converts them from `probe/web` when the
web kit changes (then commit the result).

Keys: click to look, WASD, Shift sprint, E snuff/relight the nearest lamp, N night/dusk, F fog, P glow, H shadows,
I GI, R rule rings, G fly, U hide UI.

## Tools

| Command | Does |
| --- | --- |
| `godot --headless --path godot -s res://tests/test_light_field.gd` | Light rule tests (exit 0 = pass) |
| `sh godot/tools/shot.sh <name> [--view=x,z,yaw,pitch[,y]] [--time=dusk] [--set=gi:0,fog:0,rings:1] [--snuff=2] [--bench]` | Screenshot to `godot-shots/<name>.png`. `--bench` also prints a `[Bench]` line (240 frames) |
| `python godot/tools/compare.py` | Side-by-side sheet, PTR vs Godot: `godot-shots/compare.jpg` |

## Look: matched to the PTR

The PTR's harbour look comes from three things, and this spike reproduces each one:
- **Linear lighting.** Godot uses the Linear tonemapper, as the PTR's 'srgb' display does. Light energies are the
  PTR's intensities divided by π, because Godot multiplies lights by π.
- **Distance fog.** `shaders/fog.gdshader` is a full-screen pass from the depth buffer with three.js's FogExp2 curve
  and colour (#132b2d at night, grey-blue at dusk). It covers the sky too, as the PTR's background does. Godot's
  volumetric fog stays on, lit by the lamps only (the moon's share is 0), so the lamps get halos.
- **The grade.** `shaders/grade.gdshader` ports `post.js`: shoulder, teal shadows and amber highlights, S-curve,
  0.84 saturation, vignette, dither. It runs on the encoded frame, as the PTR's does. Godot's additive glow (threshold
  0.85) stands in for the PTR's bloom.

The ambient energies (night 14, dusk 16) were set by eye against PTR shots from the same camera.
Differences that are left on purpose:
- The lamps cast shadows, so the awnings and the lamp housings block some light. The PTR lights pass through
  everything, which is why it shows more pools of light down the street.
- The PTR's bloom whitens the lantern cores more than Godot's glow does.

## Results (2026-12-21, RTX 5070 Ti, 1600×900)

- **Everything on** (8 shadowed lamps, shadowed lantern and moon, SDFGI, SSIL, SSAO, SSR, volumetric fog, glow, TAA):
  median frame 2.54 ms (about 390 fps), worst 2.8 ms, with the fog pass and grade included.
- **GI and fog off:** median 1.73 ms.
- Startup with the kit decoded in GDScript takes about 2 s. The first import of the 71 textures takes about 9 s.
- Comparison: `compare.jpg`.

Gotchas found:
- three.js flips textures vertically on load. The kit's V coordinate is flipped here, and the tangent sign with it.
- three.js fronts are counter-clockwise and Godot's are clockwise, so the index winding is reversed.
- Normal maps need `compress/normal_map=1` in their `.import` files.
