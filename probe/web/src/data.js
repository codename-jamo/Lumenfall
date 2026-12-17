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
    oilRegenLit: 2.2,             // oil/s while standing in a world light's Lit ring
    oilRegenBlazing: 4.5,           // oil/s while standing in Blazing
    hurtShake: 0.35,
    invulnAfterHit: 0.6,
    interactRange: 2.6,
  },

  beam: {
    range: 12,
    halfAngleDeg: 16,
    dps: 32,                      // sear damage per second
    heatPerSecond: 0.25,          // 4 s from cold to overheat (LanternMath.cs)
    coolPerSecond: 0.4,           // 2.5 s from hot to cold
    overheatLock: 1.5,            // seconds the beam is locked after overheating
    slow: 0.45,                   // enemy speed multiplier while seared
    push: 3.2,                    // m/s shove away from you (divided by enemy mass)
    critMult: 3.0,                // beam damage multiplier on an enemy in Blazing (BlazingRule.cs)
    critPop: 18,                  // extra instant damage the first time an enemy is beamed in Blazing
    critPopCooldown: 0.6,
    burstRadius: 4.5,             // Blazing burst: white flash when a beam kill happens in Blazing
    burstDamage: 45,
    chainDelay: 0.09,             // delay between chained flashes (juice)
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
    },
  },

  streetLamps: { litRadius: 4.6, dimRadius: 6.6, holdTime: 1.0, tideSlow: 0.55, tideSlowRange: 7 },

  houses: {
    holdTime: 1.8,
    oilRefill: 100,               // instant oil on save (100 = full)
    lampCharges: 1,               // +lamp charges on save
    windowLitRadius: 3.0,         // saved houses keep a small Lit ring at the door for the rest of the night
    windowDimRadius: 4.4,
    lostMargin: 1.5,              // Tide must pass the house by this many metres to swallow it
  },

  beacon: {
    startHold: 1.0,
    standRadius: 11,              // stand progress only advances while you are inside this ring
    litRadiusStart: 1.6,
    litRadiusEnd: 9,
    lighthouseLitRadius: 6,     // night 3, after the stand
  },

  // Enemies ------------------------------------------------------------------------------
  enemies: {
    wisp:    { hp: 20, speed: 5.4, radius: 0.35, touchDamage: 8, pack: [1, 3], touchCooldown: 1.1, retreatTime: 1.0,
               regenDark: 2, mass: 0.6, beamShy: 1.0 },
    gloam:   { hp: 95, speed: 2.2, radius: 0.7, attackDamage: 15, attackRange: 1.9, windup: 0.7,
               attackCooldown: 1.6, regenDark: 10, mass: 2.5 },
    snuffer: { hp: 34, speed: 2.8, radius: 0.45, snuffTimeLamp: 2.4, snuffTimeHouse: 4.0, seekRange: 40,
               regenDark: 2, mass: 1.0 },
    lampEater: { hp: 1500, speed: 1.7, radius: 1.5, slamDamage: 22, slamRange: 4.0, windup: 1.0, cooldown: 2.4,
               drinkRange: 16, drinkTime: 2.0, drinkHeal: 120, drinkGrow: 0.1, spawnWispEvery: 8, mass: 14,
               // only Blazing light hurts its core: damage from anything while it is NOT in Blazing is multiplied by this
               nonBlazingDamage: 0.0 },
    dissolveTime: 0.6,
    // "Overlap only" kill rule: an enemy seared down to 1 hp gutters (slowed, can't attack) for this long
    gutterTime: 1.6,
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
      tide: { start: -22, speed: 0.65, accel: 0.005, max: 1.5, catchUpGap: 45, catchUpMult: 2.6 },
      spawn: { interval: 2.6, maxAlive: 9, firstDelay: 9, weights: { wisp: 0.6, gloam: 0.3, snuffer: 0.1 } },
      stand: { duration: 30, interval: 1.6, maxAlive: 12, weights: { wisp: 0.55, gloam: 0.35, snuffer: 0.1 } },
      boss: false,
    },
    {
      name: 'Night 2', title: 'Cinder Row', routeLength: 250, alleys: 3,
      mainHouses: 7, alleyHouses: 2, streetLampSpacing: 15,
      tide: { start: -20, speed: 0.75, accel: 0.006, max: 1.65, catchUpGap: 42, catchUpMult: 2.6 },
      spawn: { interval: 2.1, maxAlive: 12, firstDelay: 5, weights: { wisp: 0.45, gloam: 0.35, snuffer: 0.2 } },
      stand: { duration: 34, interval: 1.3, maxAlive: 15, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: false,
    },
    {
      name: 'Night 3', title: 'The Harbour Light', routeLength: 260, alleys: 3,
      mainHouses: 7, alleyHouses: 2, streetLampSpacing: 15,
      tide: { start: -20, speed: 0.85, accel: 0.006, max: 1.75, catchUpGap: 40, catchUpMult: 2.6 },
      spawn: { interval: 1.8, maxAlive: 14, firstDelay: 4, weights: { wisp: 0.4, gloam: 0.35, snuffer: 0.25 } },
      stand: { duration: 30, interval: 1.2, maxAlive: 16, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: true,
      bossAdds: { interval: 4.0, maxAlive: 6, weights: { wisp: 0.7, gloam: 0.3, snuffer: 0 } },
    },
  ],

  // Dawn draft ----------------------------------------------------------------------------
  dawn: {
    choices: 3,
    fourthChoiceAtSavedShare: 0.6,   // save this share of the night's houses for a 4th card
    rareWeightBase: 0.35,             // weight of rare cards at 0 houses saved...
    rareWeightPerSavedShare: 1.4,     // ...plus this times the share saved
  },

  // Cards. kind: 'lantern' | 'lamp' | 'household'. max = how many times it can be taken.
  // mul: multiply a stat; add: add to a stat; unlock: lamp type. Stat names = keys of baseStats() in run.js
  cards: [
    { id: 'wide_glass',   kind: 'lantern', name: 'Wide Glass',      text: 'Glow ring +20% radius.', max: 2, mul: { glowMaxRadius: 1.2, glowMinRadius: 1.2 } },
    { id: 'searing',      kind: 'lantern', name: 'Searing Mantle',  text: 'Beam sears 35% harder.', max: 3, mul: { beamDps: 1.35 } },
    { id: 'cold_brass',   kind: 'lantern', name: 'Cold Brass',      text: 'Beam builds 30% less heat.', max: 2, mul: { beamHeat: 0.7 } },
    { id: 'long_lens',    kind: 'lantern', name: 'Long Lens',       text: 'Beam reaches 30% further.', max: 2, mul: { beamRange: 1.3 } },
    { id: 'bellows',      kind: 'lantern', name: 'Bellows Valve',   text: 'Beam shoves 70% harder and slows more.', max: 2, mul: { beamPush: 1.7, beamSlow: 0.75 } },
    { id: 'chain_flash',  kind: 'lantern', name: 'Chain Flash',     text: 'Blazing bursts are 50% bigger and hit 50% harder.', max: 2, rare: true, mul: { burstRadius: 1.5, burstDamage: 1.5 } },
    { id: 'reservoir',    kind: 'lantern', name: 'Deep Reservoir',  text: '+30 max oil (a bigger ring when full).', max: 2, rare: true, add: { maxOil: 30 } },
    { id: 'arc_lamp',     kind: 'lamp',    name: 'Arc Lamp',        text: 'New lamp: zaps the nearest enemy every second.', max: 1, unlock: 'arc' },
    { id: 'bell_lamp',    kind: 'lamp',    name: 'Bell Lamp',       text: 'New lamp: rings and lures enemies into its light.', max: 1, unlock: 'bell' },
    { id: 'furnace_lamp', kind: 'lamp',    name: 'Furnace Lamp',    text: 'New lamp: burns the ground. Enemies in its ring take fire damage.', max: 1, rare: true, unlock: 'furnace' },
    { id: 'lamp_crate',   kind: 'lamp',    name: 'Lamp Crate',      text: '+1 lamp charge carried.', max: 2, add: { maxLamps: 1 } },
    { id: 'big_wicks',    kind: 'lamp',    name: 'Big Wicks',       text: 'Planted lamps and street lamps shine 25% wider.', max: 2, mul: { lampRadius: 1.25 } },
    { id: 'grateful',     kind: 'household', name: 'Grateful Households', text: 'Each saved house gives +1 extra lamp charge.', max: 2, add: { houseLamps: 1 } },
    { id: 'wardens',      kind: 'household', name: 'Window Wardens', text: 'Saved houses shine twice as wide.', max: 1, rare: true, mul: { houseRadius: 2.0 } },
    { id: 'quick_hands',  kind: 'household', name: 'Quick Hands',    text: 'Relight and save 45% faster. Sprint +8%.', max: 2, mul: { interactSpeed: 1.45, sprintSpeed: 1.08 } },
  ],

  // First-run hints (one line at a time). Keys are referenced by code; edit the text freely.
  hints: {
    move: 'WASD to walk, mouse to look. Follow the street.',
    moveTouch: 'Left thumb to walk, drag right side to look.',
    relight: 'Hold E at the dead street lamp to relight it.',
    relightTouch: 'Hold USE at the dead street lamp to relight it.',
    tide: 'The Tide is coming. Keep moving.',
    tideClose: 'The Tide is on you: your oil drains in its dark!',
    beam: 'Hold left mouse to burn them with your beam.',
    beamTouch: 'Hold BEAM to burn them.',
    hurt: 'Your ring is your oil. Every hit shrinks it.',
    house: 'Dark windows: hold E at the door lantern to save the household.',
    houseTouch: 'Dark windows: hold USE at the door lantern to save them.',
    houseSaved: 'Saved! Full oil and +1 lamp. Their windows will burn all run.',
    plant: 'Right click or Q plants a lamp. Light overlapping light is BLAZING.',
    plantTouch: 'LAMP plants a lamp. Light overlapping light is BLAZING.',
    blazing: 'Beam an enemy standing in Blazing light: it bursts.',
    overheat: 'Overheated! Let the lantern breathe.',
    lost: 'A household was lost to the Tide.',
    snuffer: 'A Snuffer is putting out a light! Burn it.',
    beaconNear: 'The beacon. Hold E to light it, then hold the ring.',
    beaconNearTouch: 'The beacon. Hold USE to light it, then hold the ring.',
    stand: 'Stay inside the beacon ring until it is lit. They come from every side.',
    alley: 'An alley with dark windows. Worth the detour?',
    boss: 'The Lamp-Eater! Only BLAZING light hurts its core.',
  },

  // Palette (shared by ground, walls and UI). Hex colours.
  palette: {
    dark0: '#0c1d20', dark1: '#13292a', deep: '#040a0c',
    dim: '#4a3a22', lit: '#b47a2e', blazing: '#f6dc98',
    ring: '#e6a64a', ringBlaze: '#fff3cf',
    wall: '#0f1c20', roof: '#16282b', wallDim: '#26211a', wallLit: '#4f3820', wallBlazing: '#806032',
    fog: '#132b2d', fogTide: '#030809',
    windowLit: '#ffc35a',
  },
  fog: { density: 0.028, tideDensity: 0.16 },
};
