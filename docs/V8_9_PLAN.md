# v8.9 plan (from playtest issues #19–#21, played on v8.7)

**Status: built and merged 2026-12-21.**

## Rules (`agent/rules89`)
- **Hearth never runs dry**: unlimited oil at the Hearth (houses and the beacon keep their reservoirs). (#20)
- **Houses refill in about 60 s** from empty when nobody draws on them (today 100 s). (#21)
- **Boss scales with players**: Lamp-Eater health about +50% per extra player (today it only gets the general +10% per
  extra player since v8.8). A 3-player team killed it very fast on v8.7. (#21)
- **Pick up your own traps**: hold E on your Snap Trap (like lamps), returns it. (#19)

## Screen and sound (`agent/ui89`)
- **Main menu from the pause screen**, with a confirm (in co-op: leaves the game). (#19)
- **Cards in co-op without a cursor**: a key (hold C) shows the hand large in the middle, readable, while you keep
  playing; 1/2/3 still pick. (#20)
- **The big map doesn't cover teammates' health bars.** (#20)
- **Bigger minimap** (and a Small/Large setting if cheap). (#19)
- **Low-oil sound**: replace the current warning with a heartbeat that speeds up as oil drops. (#21)

## Later (design first)
- Keeper solo strength (#21), traps vs waves (#19), bridge lamp placed mid-gap (#20).
