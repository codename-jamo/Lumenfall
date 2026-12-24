# Murk concept art

ChatGPT concept turnarounds the user made (2026-12-23), the reference for the Godot port's Murk models.

| Sheet | Enemy | Model |
| --- | --- | --- |
| `soot_wisp_sheet.png` (+ `_front` / `_side` / `_back` crops) | Wisp | Meshy multi-image to 3D (Meshy 7.5, textured), task `01a2a45e-711a-77d6-89f9-87467d0b0857`; scaled to 1.3 m, eyes at the origin's height, +Z forward, exported to `godot/assets/murk/wisp.glb` |
| `gloam_hound_sheet.png` | Gloam | Meshy multi-image task `01a2a484-0827-7772-bbae-3ff8e37e7178`, quadruped rig `01a2a485-f64e-747b-b238-a73ccdb19325`; clips run (Wolf-Run), idle (Wolf-Idle02), attack (Leopard-Pounce01: 0-0.83 s crouch = wind-up, 0.83-1.67 s leap = strike), windup (Wolf-Alert, unused), death (Wolf-Death) -> `gloam.glb` |
| `snuffer_sheet.png` | Snuffer | task `01a2a484-1f96-74d0-9967-48a55f62c0a9`, biped (Mixamo) rig `01a2a485-f91a-77ca-9b7f-e08db45ffb76`; clips walk (Mummy Stagger), snuff (Charged Spell Cast), beamed (Electrocution Reaction), death (Strangled and Fall Forward) -> `snuffer.glb` |
| `lamp_eater_sheet.png` (+ `_detail`) | Lamp-Eater | task `01a2a484-3508-76d9-b622-9d9ceff51f0b` (45k tris), quadruped rig `01a2a485-fc97-739d-9745-0920aa928548`; clips walk (Cow-Walk), roar (Leopard-Roar-Loop), drink (Dog-Eat), lunge (Leopard-Pounce02), tell (Fox-Sniff), death (Cow-Death) -> `lampEater.glb` |

Rigged models: in Blender each clip glb's action was moved onto the rig, one NLA track per clip (the track name is the
Godot animation name), exported with WEBP textures and no scale applied; `RIGGED` in `godot/play/enemy_view.gd` holds
each one's game scale and the lift that puts its feet on the ground. Raw Meshy downloads are in `art/meshy/` (ignored).

The "Husk" brute from the first set has no enemy yet.
Share links: https://chatgpt.com/s/m_6b2c1ab8220c8191ac52eee28236f3a8 (Husk, Gloam Hound, Snuffer, Soot Wisp),
https://chatgpt.com/s/m_6b2c1e53721481919f451dccedb36459 (Lamp-Eater).

# Lamplighter class concept art

ChatGPT turnarounds (2026-12-23) from `CLASS_CONCEPT_PROMPTS.md`: `<class>_sheet.png` plus `_front` / `_side` / `_back`
crops for Meshy multi-image to 3D (A-pose, empty hands; the lantern and gear are drawn beside each figure).

| Sheet | Class | Model |
| --- | --- | --- |
| `keeper_sheet.png` | Keeper (peach-orange) | not made yet |
| `lamplighter_sheet.png` | Lamplighter (gold) | not made yet |
| `arcwright_sheet.png` | Arc-wright (ice blue) | not made yet |
| `tinkerer_sheet.png` | Tinkerer (burnt orange) | not made yet |
