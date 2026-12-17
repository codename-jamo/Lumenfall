// =====================================================================================
// The Lamplighters design probe: ALL TUNING NUMBERS LIVE HERE.
// Designers: change values in this file only. Units: metres, seconds, oil points.
// Light levels: 0 Dark, 1 Dim, 2 Lit, 3 Blazing.
// Rule (mirrors Unity BlazingRule.cs): a point is Blazing where Lit light from 2+ different
// OWNERS overlaps. Your glow and your beam share one owner (you). Every lamp / street lamp /
// house / beacon is its own owner. So: glow+lamp, lamp+lamp, lamp ring+beam = Blazing;
// glow+beam alone = just Lit.
// =====================================================================================

export const DATA = {
  // Design A/B toggle (also on the title screen):
  //  'beam'    = Beam sears: the beam can kill on its own, Blazing crits and bursts (default)
  //  'overlap' = Overlap only: beam sears/slows/pushes but cannot kill; only Blazing light finishes enemies
  killRule: 'beam',

  // Light field ------------------------------------------------------------------------
  light: {
    maxShaderLights: 48,          // nearest-first cap for the GPU (gameplay always uses all)
    // damage enemies take, by light level they stand in [Dark, Dim, Lit, Blazing] (from LightLevel.cs)
    enemyDamageTaken: [1.0, 1.0, 1.25, 1.5],
    blazingBurnDps: 10,           // enemies standing in Blazing burn even without the beam
  },

  // Player / lantern ------------------------------------------------------------------
  player: {
    eyeHeight: 1.62,
    moveSpeed: 4.4,
    sprintSpeed: 6.8,
    accel: 14,                    // how snappy movement is
    radius: 0.4,
    maxOil: 100,
    glowMinRadius: 1.5,           // ring radius at a sliver of oil
    glowMaxRadius: 7.0,           // ring radius at full oil (outer, Dim edge)
    litShare: 0.55,               // inner share of the ring that is Lit
    oilDrain: 0.3,                // oil/s always (the wick burns)
    oilDrainTide: 9,              // oil/s while inside the Tide's dark (unless in a world light)
    oilRegenLit: 1.2,             // oil/s while standing in a world light's Lit ring
    oilRegenBlazing: 2.0,           // oil/s while standing in Blazing
    hurtShake: 0.35,
    invulnAfterHit: 0.6,
    interactRange: 2.6,
  },

  beam: {
    range: 12,
    halfAngleDeg: 16,
    dps: 28,                      // sear damage per second
    heatPerSecond: 0.3,           // ~3.3 s from cold to overheat
    coolPerSecond: 0.35,          // ~2.9 s from hot to cold
    overheatLock: 1.5,            // seconds the beam is locked after overheating
    slow: 0.45,                   // enemy speed multiplier while seared
    push: 3.2,                    // m/s shove away from you (divided by enemy mass)
    critMult: 3.0,                // beam damage multiplier on an enemy in Blazing (BlazingRule.cs)
    critPop: 18,                  // extra instant damage the first time an enemy is beamed in Blazing
    critPopCooldown: 0.6,
    burstRadius: 4.5,             // Blazing burst: white flash when a beam kill happens in Blazing
    burstDamage: 45,
    chainDelay: 0.09,             // delay between chained flashes (juice)
    hitStop: 0.045,               // real seconds of slow-motion on a Blazing burst kill (QA step() ignores it)
    hitStopScale: 0.12,           // time scale during hit-stop
    focusPushMin: 0.55,           // beam shove at the edge of the cone...
    focusPushMax: 1.7,            // ...and dead centre (focus = how centred the enemy is in your beam)
    killKnock: 7,                 // m/s fling on a beam kill (divided by mass)
  },

  // Lamps (your towers) ---------------------------------------------------------------
  lamps: {
    startCharges: 2,
    maxCharges: 2,
    plantDistance: 1.8,
    plantCooldown: 0.4,
    types: {
      // litRadius/dimRadius: the lamp's rings. Everything is a Lit source for the Blazing rule.
      lamp:    { name: 'Lamp',         litRadius: 4.2, dimRadius: 5.8 },
      arc:     { name: 'Arc lamp',     litRadius: 3.8, dimRadius: 5.2, zapRange: 8, zapDamage: 20, zapEvery: 1.1 },
      bell:    { name: 'Bell lamp',    litRadius: 3.8, dimRadius: 5.2, lureRange: 16, ringEvery: 2.5 },
      furnace: { name: 'Furnace lamp', litRadius: 4.0, dimRadius: 5.4, burnDps: 9 },
      // beam the mirror: it splits your beam onto the nearest enemies (clear line of sight only)
      mirror:  { name: 'Mirror post',  litRadius: 2.8, dimRadius: 4.0, reflectRange: 10, reflectTargets: 2, reflectShare: 0.8 },
    },
    tideBurnout: 12,              // a planted lamp inside the Tide gutters and dies after this long (Blazing or not)
  },

  streetLamps: { litRadius: 4.6, dimRadius: 6.6, holdTime: 1.0, tideSlow: 0.55, tideSlowRange: 7,
    tidePocketTime: 20 },         // a lit street lamp swallowed by the Tide keeps a shrinking pocket this long, then dies

  houses: {
    holdTime: 1.8,
    oilRefill: 100,               // instant oil on save (100 = full)
    lampCharges: 1,               // +lamp charges on save
    windowLitRadius: 3.0,         // saved houses keep a small Lit ring at the door for the rest of the night
    windowDimRadius: 4.4,
    lostMargin: 1.5,              // Tide must pass the house by this many metres to swallow it
    lostExtraEnemies: 1,          // each house lost this night adds this many Murk to the beacon stand
  },

  beacon: {
    startHold: 1.0,
    standRadius: 11,              // stand progress only advances while you are inside this ring
    litRadiusStart: 1.6,
    litRadiusEnd: 9,
    lighthouseLitRadius: 3.2,     // night 3, after the stand
  },

  // Enemies ------------------------------------------------------------------------------
  enemies: {
    wisp:    { hp: 20, speed: 5.4, radius: 0.35, touchDamage: 8, pack: [1, 3], touchCooldown: 1.1, retreatTime: 1.0,
               regenDark: 2, mass: 0.6, beamShy: 1.0,
               // lunge: within lungeRange it freezes and brightens for tellTime, then darts at where you were
               lungeRange: 2.8, tellTime: 0.35, lungeSpeed: 11, lungeTime: 0.3 },
    gloam:   { hp: 100, speed: 2.2, radius: 0.7, attackDamage: 15, attackRange: 1.9, windup: 0.6,
               attackCooldown: 1.6, regenDark: 4, mass: 2.5,
               // the swipe hits a wedge in front of it (shown as a dashed arc during the wind-up); step out to dodge
               attackReach: 2.6, attackArcDeg: 110 },
    snuffer: { hp: 34, speed: 2.8, radius: 0.45, snuffTimeLamp: 2.4, snuffTimeHouse: 4.0, seekRange: 40,
               regenDark: 2, mass: 1.0 },
    lampEater: { hp: 2000, speed: 2.0, radius: 1.5, slamDamage: 22, slamRange: 4.0, windup: 1.0, cooldown: 2.4,
               drinkRange: 16, drinkTime: 2.0, drinkHeal: 120, drinkGrow: 0.1, spawnWispEvery: 5, mass: 14,
               // only Blazing light hurts its core: damage from anything while it is NOT in Blazing is multiplied by this
               nonBlazingDamage: 0.0,
               // below phase2At of its health it roars: spawns a ring of wisps, drinks faster, walks faster
               phase2At: 0.5, phase2Wisps: 4, phase2DrinkMult: 0.65, phase2Speed: 1.15,
               // lamp lunge: rears up, tethered to the lamp, for lungeTell s, then charges it
               lungeRange: 8, lungeTell: 1.1, lungeSpeed: 8 },
    dissolveTime: 0.6,
    // "Overlap only" kill rule: an enemy seared down to 1 hp gutters (slowed, can't attack) for this long
    gutterTime: 3.0,
    gutterSlow: 0.5,
  },

  // The Tide ----------------------------------------------------------------------------
  // position is metres along the route; you start at ~4 m. speed in m/s.
  // catchUp: if you get more than catchUpGap metres ahead, it moves catchUpMult times faster.

  // Nights ------------------------------------------------------------------------------
  nights: [
    {
      name: 'Night 1', title: 'Wick Lane', routeLength: 220, alleys: 2,
      mainHouses: 6, alleyHouses: 2, streetLampSpacing: 15,
      tide: { start: -24, speed: 0.55, accel: 0.005, max: 1.5, catchUpGap: 28, catchUpMult: 2.6 },
      // first night onboarding: no Murk until you have walked 14 m (or 32 s pass), then a slow ramp
      spawn: { interval: 3.0, maxAlive: 9, firstDelay: 18, waitForMove: { s: 14, time: 32 }, ramp: { time: 60, mult: 2.2 }, weights: { wisp: 0.6, gloam: 0.3, snuffer: 0.1 } },
      stand: { duration: 30, interval: 1.6, maxAlive: 12, weights: { wisp: 0.55, gloam: 0.35, snuffer: 0.1 } },
      boss: false,
    },
    {
      name: 'Night 2', title: 'Cinder Row', routeLength: 250, alleys: 3,
      mainHouses: 7, alleyHouses: 2, streetLampSpacing: 15,
      tide: { start: -20, speed: 0.95, accel: 0.006, max: 1.65, catchUpGap: 28, catchUpMult: 2.6 },
      spawn: { interval: 2.4, maxAlive: 11, firstDelay: 5, weights: { wisp: 0.45, gloam: 0.35, snuffer: 0.2 } },
      stand: { duration: 34, interval: 1.25, maxAlive: 15, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: false,
    },
    {
      name: 'Night 3', title: 'The Harbour Light', routeLength: 260, alleys: 3,
      mainHouses: 7, alleyHouses: 2, streetLampSpacing: 15,
      tide: { start: -20, speed: 1.05, accel: 0.006, max: 1.75, catchUpGap: 28, catchUpMult: 2.6 },
      spawn: { interval: 2.0, maxAlive: 13, firstDelay: 4, weights: { wisp: 0.4, gloam: 0.35, snuffer: 0.25 } },
      stand: { duration: 30, interval: 1.1, maxAlive: 16, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: true,
      bossAdds: { interval: 4.0, maxAlive: 6, weights: { wisp: 0.7, gloam: 0.3, snuffer: 0 } },
    },
  ],

  // Dawn draft ----------------------------------------------------------------------------
  dawn: {
    choices: 2,                      // base cards offered at dawn
    thirdChoiceAtSavedShare: 0.4,    // save this share of the night's houses for a 3rd card...
    fourthChoiceAtSavedShare: 0.8,   // ...and this share for a 4th
    allSavedGuaranteesRare: true,    // every house saved = at least one rare card in the offer
    rareWeightBase: 0.35,             // weight of rare cards at 0 houses saved...
    rareWeightPerSavedShare: 1.4,     // ...plus this times the share saved
  },

  // Cards. kind: 'lantern' | 'lamp' | 'household'. max = how many times it can be taken.
  // mul: multiply a stat; add: add to a stat; unlock: lamp type. Stat names = keys of baseStats() in run.js
  cards: [
    { id: 'wide_glass',   kind: 'lantern', name: 'Wide Glass',      text: 'A bigger ring of light around you.', max: 2, mul: { glowMaxRadius: 1.2, glowMinRadius: 1.2 } },
    { id: 'searing',      kind: 'lantern', name: 'Searing Mantle',  text: 'Your beam does more damage.', max: 3, mul: { beamDps: 1.35 } },
    { id: 'cold_brass',   kind: 'lantern', name: 'Cold Brass',      text: 'Beam longer before it overheats.', max: 2, mul: { beamHeat: 0.7 } },
    { id: 'long_lens',    kind: 'lantern', name: 'Long Lens',       text: 'Your beam reaches further.', max: 2, mul: { beamRange: 1.3 } },
    { id: 'bellows',      kind: 'lantern', name: 'Bellows Valve',   text: 'Your beam pushes Murk back harder and slows them more.', max: 2, mul: { beamPush: 1.7, beamSlow: 0.75 } },
    { id: 'chain_flash',  kind: 'lantern', name: 'Chain Flash',     text: 'Beam kills in Blazing light explode bigger and harder.', max: 2, rare: true, mul: { burstRadius: 1.5, burstDamage: 1.5 } },
    { id: 'reservoir',    kind: 'lantern', name: 'Deep Reservoir',  text: 'More oil: more health and a bigger ring when full.', max: 2, rare: true, add: { maxOil: 30 } },
    { id: 'arc_lamp',     kind: 'lamp',    name: 'Arc Lamp',        text: 'A lamp that shoots: zaps nearby Murk on its own.', max: 1, unlock: 'arc' },
    { id: 'bell_lamp',    kind: 'lamp',    name: 'Bell Lamp',       text: 'A lamp that rings and pulls Murk into its light.', max: 1, unlock: 'bell' },
    { id: 'lamp_mirror',  kind: 'lamp',    name: 'Mirror Post',     text: 'Beam it and your beam splits onto nearby Murk.', max: 1, unlock: 'mirror' },
    { id: 'furnace_lamp', kind: 'lamp',    name: 'Furnace Lamp',    text: 'A lamp that sets its ring on fire.', max: 1, rare: true, unlock: 'furnace' },
    { id: 'lamp_crate',   kind: 'lamp',    name: 'Lamp Crate',      text: 'Carry one more lamp each night.', max: 2, add: { maxLamps: 1 } },
    { id: 'big_wicks',    kind: 'lamp',    name: 'Big Wicks',       text: 'Your lamps and street lamps light a wider area.', max: 2, mul: { lampRadius: 1.25 } },
    { id: 'grateful',     kind: 'household', name: 'Grateful Households', text: 'Each saved house gives you an extra lamp.', max: 2, add: { houseLamps: 1 } },
    { id: 'wardens',      kind: 'household', name: 'Window Wardens', text: 'Saved houses light much more of the street.', max: 1, rare: true, mul: { houseRadius: 2.0 } },
    { id: 'quick_hands',  kind: 'household', name: 'Quick Hands',    text: 'Relight and save faster, and sprint a little faster.', max: 2, mul: { interactSpeed: 1.45, sprintSpeed: 1.08 } },
  ],

  // First-run hints (one line at a time). Keys are referenced by code; edit the text freely.
  hints: {
    move: 'WASD to walk, mouse to look. Follow the street.',
    moveTouch: 'Left thumb to walk, drag right side to look.',
    relight: 'Hold E at the dead street lamp to relight it.',
    relightTouch: 'Hold USE at the dead street lamp to relight it.',
    tide: 'Look behind you: the Tide is coming. Keep moving.',
    tideBehind: 'The Tide is right behind you!',
    tideClose: 'The Tide is on you: your oil drains in its dark!',
    beam: 'Hold left mouse to burn them with your beam.',
    beamTouch: 'Hold BEAM to burn them.',
    hurt: 'Your ring is your oil. Getting hit shrinks it. Saved houses and lamplight refill it.',
    house: 'Dark windows: hold E at the door lantern to save the household.',
    houseTouch: 'Dark windows: hold USE at the door lantern to save them.',
    houseSaved: 'Saved! Full oil and +1 lamp. Their windows will burn all run.',
    plant: 'Right click or Q plants a lamp. Light overlapping light is BLAZING.',
    plantTouch: 'LAMP plants a lamp. Light overlapping light is BLAZING.',
    blazing: 'Beam an enemy standing in Blazing light: it bursts.',
    overheat: 'Overheated: let the beam cool for a moment (the ring round the crosshair is its heat).',
    lost: 'A household was lost to the Tide.',
    snuffer: 'A Snuffer is putting out a light! Burn it.',
    beaconNear: 'The beacon. Hold E to light it, then hold the ring.',
    beaconNearTouch: 'The beacon. Hold USE to light it, then hold the ring.',
    stand: 'Stay inside the beacon ring until it is lit. They come from every side.',
    alley: 'An alley with dark windows. Worth the detour?',
    boss: 'The Lamp-Eater! Only BLAZING light hurts its core.',
  },

  // Onboarding words (src/guide.js). Plain language; numbers come from the stats above.
  guide: {
    tutorialMaxHold: 90,           // night 1: normal spawns + Tide speed wait for relight+beam+plant, or this many s
    tutorialTideMult: 0.35,        // Tide speed while night 1 is still being taught
    captions: {
      lit: 'LIT \u2014 the bright inner part of a light. Murk here take +25% damage and stop healing.',
      dim: 'DIM \u2014 the faint outer edge of a light (past the dashed ring). Murk barely heal here, but take no extra damage.',
      blazing: 'BLAZING \u2014 two different lights overlap here. Your beam does triple damage and kills burst.',
      tide: 'THE TIDE \u2014 you are inside the dark. It drains your oil fast and no light refills it. Get out ahead!',
    },
    chip: {
      tide: 'Draining your oil. Get ahead of it.',
      blazing: 'Two lights overlap: beam x3, kills burst, refills oil.',
      blazingNoRegen: 'Two lights overlap: beam x3, kills burst.',
      litWorld: 'Lamplight: refills your oil. Murk take +25%.',
      litWorldNoRegen: 'Lamplight: Murk take +25%.',
      litOwn: 'Your own ring. Stand in a lamp\u2019s light for Blazing.',
      dim: 'Faint edge of a light. No bonus.',
      dark: 'No light. Murk heal here.',
    },
    tiers: {
      dark: 'No light. Murk heal. Your ring is the only safe ground.',
      dim: 'The faint outer edge of a light (past the dashed ring). Murk barely heal, no extra damage.',
      lit: 'The bright inner part. Murk take +25% and stop healing. A lamp\u2019s Lit light refills your oil.',
      blazing: 'Two different lights overlapping. Beam x3, beam kills burst, Murk burn, oil refills faster.',
      tide: 'The dark behind you. Drains oil; no light refills you inside it; eats unsaved houses and lamps.',
    },
    blazingRule: 'Your ring and your beam count as ONE light, so they never make Blazing alone. Add a lamp, a street lamp, a saved house or the beacon.',
    goal: 'Goal: walk to the beacon (\u2737 at the end of the top strip), hold E/USE to light it, then stay in its ring ~30 s. Three nights, then the harbour.',
    houses: 'Houses (\u25C7 on the strip): hold E/USE at the door lantern to save one: full oil, +1 lamp, a lit window, and more cards at dawn. If the Tide reaches a dark house it is lost (\u2715) and comes back as an extra Murk at the beacon.',
    oil: 'Oil is your health and the size of your ring. Hits shrink it; saved houses and lamplight refill it.',
    enemies: {
      wisp: ['Wisp', 'Fast, in packs. It freezes and glows, then darts at you: sidestep or beam it first.'],
      gloam: ['Gloam', 'Big and slow. Its swipe hits the dashed arc in front of it: step out, then burn it.'],
      snuffer: ['Snuffer', 'Ignores you and puts out lamps and houses. Burn it first.'],
      lampEater: ['Lamp-Eater', 'Night 3 boss. Drinks your lamps to heal. Only Blazing light hurts it.'],
    },
  },

  // The Ledger (between-run meta, src/meta.js). Every household saved in any run is written down by family name.
  // At these lifetime totals the saved come home as small permanent perks. ops: { 'data.path': ['add'|'mul'|'set', v] },
  // '*' walks every element of an array. flag: special-cased in run.js. Applied at run start (never in #test mode).
  meta: {
    milestones: [
      { at: 10,  id: 'spare_lamp', name: 'A Spare Lamp',      text: 'Carry +1 lamp charge every night.', ops: { 'lamps.maxCharges': ['add', 1] } },
      { at: 25,  id: 'first_lit',  name: 'The Corner Lamp',   text: 'The first street lamp of each night is already lit.', flag: 'prelitFirst' },
      { at: 45,  id: 'slow_wick',  name: 'A Slow Wick',       text: 'Your lantern burns 20% slower.', ops: { 'player.oilDrain': ['mul', 0.8] } },
      { at: 70,  id: 'generous',   name: 'Generous Mornings', text: 'Dawn offers its 3rd and 4th cards at 30% and 70% saved.', ops: { 'dawn.thirdChoiceAtSavedShare': ['set', 0.3], 'dawn.fourthChoiceAtSavedShare': ['set', 0.7] } },
      { at: 100, id: 'neighbours', name: 'Neighbours\u2019 Hands', text: 'Saving a household takes 20% less time.', ops: { 'houses.holdTime': ['mul', 0.8] } },
      { at: 150, id: 'remembered', name: 'The City Remembers', text: 'Rare cards turn up more often at dawn.', ops: { 'dawn.rareWeightBase': ['add', 0.3] } },
    ],
  },

  // Murk Pacts (difficulty, unlocked after the first win). Each adds `level` to the run's Pact level. Same ops format.
  pacts: [
    { id: 'tide_fast',   level: 2, name: 'The Tide runs faster',      text: 'The Tide starts 20% faster and tops out 15% faster.', ops: { 'nights.*.tide.speed': ['mul', 1.2], 'nights.*.tide.max': ['mul', 1.15] } },
    { id: 'thin_lamps',  level: 2, name: 'Lamps hold 1 fewer charge', text: 'You carry one fewer lamp charge.', ops: { 'lamps.maxCharges': ['add', -1] } },
    { id: 'gloam_pairs', level: 1, name: 'Gloams come in pairs',      text: 'Every Gloam arrives with a twin.', ops: { 'enemies.gloam.pack': ['set', [2, 2]] } },
    { id: 'no_heal',     level: 2, name: 'No light heals',            text: 'Lamps and Blazing no longer refill oil. Only saved households do.', ops: { 'player.oilRegenLit': ['set', 0], 'player.oilRegenBlazing': ['set', 0] } },
    { id: 'lost_twice',  level: 1, name: 'The lost return twice',     text: 'Each household lost brings 2 Murk to the beacon, not 1.', ops: { 'houses.lostExtraEnemies': ['set', 2] } },
  ],

  // Palette (shared by ground, walls and UI). Hex colours.
  palette: {
    dark0: '#0c1d20', dark1: '#13292a', deep: '#040a0c',
    dim: '#5e4527', lit: '#c07f2c', blazing: '#ffe6a6',
    ring: '#ffbf5c', ringBlaze: '#7a3d0c',
    wall: '#0f1c20', roof: '#16282b', wallDim: '#2a2419', wallLit: '#6a4823', wallBlazing: '#9a7038',
    fog: '#132b2d', fogTide: '#030809',
    windowLit: '#ffc35a',
  },
  fog: { density: 0.028, tideDensity: 0.08 },
};
