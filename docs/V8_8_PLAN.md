# v8.8 plan (next update)

**Status: built and merged 2026-12-21** (see `docs/HANDOFF.md`). Gloam rework and Lamp-Eater polish moved to the Blender art work.

## In
- **New models** in the game, behind the `newModels` flag (`docs/MODELS_MERGE.md`), then default on once they look right in play.
- **Kill rule: decided.** Keep "Beam sears" (the beam can finish enemies anywhere). Remove the "Overlap only" option, its
  title/pause toggle and `DATA.killRule`. If players need more reason to build overlapping light, add bonuses inside Blazing
  instead of a hard rule.
- Feedback pass:
  - card wording and the co-op card tray; card list grouping
  - house oil; Hearth refill
  - fog of war
  - the stuck snuffer
  - co-op vs solo difficulty
  - spectator view while down
  - music setting: Full / Ambient / Off
  - HUD overlap

## Decided (user, 2026-12-21)
- **Lantern + lamp Blazing comes back:** your own lantern's Lit core overlapping one placed light's Lit core counts as
  Blazing again (today it takes two placed lights). Keep it from being trivial: the beam alone still doesn't count.
- **Blazing refills oil faster** than plain connected Lit.
- **The Tinkerer keeps its name for now.**

## Work split (one worktree and branch each, merged by the lead)
| Agent | Owns |
| --- | --- |
| `models` | The v9 models behind `newModels` (`docs/MODELS_MERGE.md`): `view/models/*`, `view/enemyView.js`, `view/avatars.js`, `view/viewmodel.js` hookups |
| `cards-ui` | Card wording and descriptions everywhere (co-op tray too), card list grouped by type and you/team, kill rule removal, HUD overlap at 1280 px, the Send feedback questions rewritten for the current game |
| `world` | Fog of war for houses on the minimap and big map, house oil shown, the stuck snuffer, faster Hearth refill, the two Blazing decisions |
| `coop-audio` | Spectator view while down, co-op slightly harder / solo slightly easier, music setting Full / Ambient / Off with more wind, music loop gaps |

The lead writes the changelog entry, bumps `VERSION` to v8.8 and re-records the golden baseline once, after merging.
