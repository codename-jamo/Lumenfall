# Replacement sounds

`SOUND_BRIEF.md` is the list of the game's sounds with a prompt for each, for making real replacements. Replacements
go in `godot/audio/override/` (committed; listed in its `manifest.json`), which the game loads over the generated,
git-ignored `godot/audio/bank/`, so re-rendering the bank never drops them.

| Sounds | Source |
| --- | --- |
| `slam_hi`, `slam_lo`, `gulp` (3 takes each), `enemyDie_lampEater`, `telegraph_lampEater_1..20` | ChatGPT, 2026-12-23 (`Lumenfall_Lamp_Eater_SFX.zip`); the 1 s wind-up stretched to each wind-up length |
| `roar` (new: the Lamp-Eater's phase-2 roar, played over `phase`) | ChatGPT, 2026-12-23 (`Lamp_Eater_Roar_v2.wav`) |

| `growl_0` (3 takes), `growl_1` (the same takes slowed to 0.8: the big growl), `skitter_gloam`, `skitter_wisp`, `enemyDie_wisp`, `enemyDie_other`, `snufferHiss`, `watcherCue`, `watcherScatter`, `watcherCommit` (3 takes each), `snuff` (2), `telegraph_gloam_1..20`, `telegraph_snuffer_1..20` | ChatGPT, 2026-12-23 (`Lumenfall_Murk_Part_2.zip`; `Lumenfall_Murk_All_Cues.zip` is the same files plus the Lamp-Eater set above) |
| `beamOn`, `beamOff`, `burst`, `crit`, `hurt`, `jump`, `land`, `lampPickup`, `oilFlask`, `overheat`, `plant`, `relight` (3 takes each), `partnerDown` (1), `sizzle_0` (4), `sizzle_1` (the same 4 takes a little higher, for a hot beam) | ChatGPT, 2026-12-23 (`Lumenfall_Player_SFX.zip`) |
| `flare`, `throwWhoosh`, `flash`, `bellLamp`, `zap`, `springThunk`, `steamHiss`, `decoyBurst`, `mirror`, `shutter`, `unshutter`, `splice`, `tripZap` (3 takes each), `bellAbility`, `mend`, `sanctuary`, `overcharge` (1 each), `ratchet_2..4` (built from the 3 single clicks, 0.07 s apart as on the web) | ChatGPT, 2026-12-23 (`Lumenfall_Abilities_and_Traps_SFX.zip`) |
| `houseSaved`, `houseLost` (2 takes), `heart_lub`, `heart_dub`, `stand_bell`, `stand_metal`, `stand_piston`, `stand_steam`, `stand_tick` (3 each), `nightStart`, `dawn`, `win`, `surgeWarn`, `surgeSpent`, `snuffedOut`, `beaconStart`, `emberSpawn` (1 each), `beaconBell_0..6` (one bell pitched up the web's G A B C D E G), `emberGrab_0..4` (one chime pitched up in whole tones, as the web climbs) | ChatGPT, 2026-12-23 (`Lumenfall_District_and_Night_SFX.zip`) |
| Loops in `loop/` (one file per bed, no takes; `_loop` in `play/audio_view.gd` prefers them over the bank): `wind`, `howl`, `whisper`, `choir`, `lamp`, `pour`, `hum`, `whistle`, and `beam_0` / `beam_50` / `beam_100` (the three beam takes as the three heats). Each made seamless with a 0.3 s crossfade of its tail into its head. The `hiss` loop was not used (the lantern hiss is out of the PTR) | ChatGPT, 2026-12-23 (`Lumenfall_Ambient_Equipment_Loops.zip`, `..._Whispers_and_Choir.zip`, `..._Wind_and_Howls.zip`) |
| `click`, `denied`, `abilityDenied`, `abilityReady`, `barFull`, `cardTaken`, `ledger`, `cutTone` (3 takes each), `phase` (1), `relinkChime_0..14` (one chime taken as the middle note and pitched along the web's pentatonic climb) | ChatGPT, 2026-12-23 (`Lumenfall_Menu_and_Phase_SFX.zip`) |
| `step_player`, `step_hound` (6 takes), `step_snuffer`, `step_lampEater` (6): footsteps, Godot only (the web has none) | ChatGPT, 2026-12-23 (`Lumenfall_Footstep_Foley.zip`, 6 takes each), replacing Claude's synthesised placeholders |
| `murk_<wisp|hound|snuffer|lampEater>_<idle|attack|pain>` (3 takes), `_notice`, `_death` (2), and the presence loops `loop/murk_<name>.wav` (made seamless): each creature's own voice set, Godot only. Voices levelled per creature (Wisp 0.008, hound 0.0135, Snuffer 0.009, Lamp-Eater 0.0155, pain x0.8), deaths at the old death levels | ChatGPT, 2026-12-23 (`Lumenfall_Murk_Creature_Voices.zip`, from `MURK_VOICES_PROMPT.md`) |

All levelled to the RMS of the bank sound they replace (the roar to about a big growl's), mono, 44.1 kHz.
