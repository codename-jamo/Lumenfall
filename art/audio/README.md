# Replacement sounds

`SOUND_BRIEF.md` is the list of the game's sounds with a prompt for each, for making real replacements. Replacements
go in `godot/audio/override/` (committed; listed in its `manifest.json`), which the game loads over the generated,
git-ignored `godot/audio/bank/`, so re-rendering the bank never drops them.

| Sounds | Source |
| --- | --- |
| `slam_hi`, `slam_lo`, `gulp` (3 takes each), `enemyDie_lampEater`, `telegraph_lampEater_1..20` | ChatGPT, 2026-12-23 (`Lumenfall_Lamp_Eater_SFX.zip`); the 1 s wind-up stretched to each wind-up length |
| `roar` (new: the Lamp-Eater's phase-2 roar, played over `phase`) | ChatGPT, 2026-12-23 (`Lamp_Eater_Roar_v2.wav`) |

All levelled to the RMS of the bank sound they replace (the roar to about a big growl's), mono, 44.1 kHz.
