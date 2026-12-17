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
    // OIL IS YOUR LEASH (Reclaim): it drains while you stand outside CONNECTED light (the Murk's ground),
    // and refills inside it. Your own glow never counts. 100 oil / 2.5 per s = 40 s in the dark with no fights.
    oilDrainDark: 2.25,            // oil/s outside connected light
    oilDrainCutOff: 1.2,          // oil/s inside the light of a cut-off (guttering) source: slower, but no refill
    oilRegenLit: 7,               // oil/s inside the Lit band of connected light
    oilRegenDim: 0,               // oil/s in the Dim band of connected light (0 = it just stops the drain)
    oilRegenBlazing: 10,          // oil/s in Blazing (two connected lights overlapping)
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

  // The district (src/world.js) ------------------------------------------------------------
  // A seeded grid of blocks and streets. Every number in metres.
  district: {
    blocks: 6,                    // blocks per side (6 x 6)
    blockSize: 19,                // block side
    streetWidth: 7,               // streets between blocks
    alleyWidth: 3.2,              // an alley splitting a block
    alleyChance: 0.22,            // share of blocks split by an alley
    lampSpacing: 12.6,            // dead street lamps: at every crossing and halfway along every street (~12.6 m apart)
  },

  // The chain of light (src/chain.js) -----------------------------------------------------------
  // A light source is CONNECTED when its ring touches the Hearth's ring or another connected source's ring
  // (distance <= ringA + ringB + touchSlack, using each source's Dim radius). Rebuilt from the Hearth every change.
  chain: {
    touchSlack: 0.4,
    gutterTime: 10,               // a cut-off lamp shrinks, flickers teal and dies after this many seconds
    houseCutOffScale: 0.55,       // a saved house never dies, but while cut off its light shrinks to this share
    reclaimHalo: 1.35,            // ground within this x a connected source's Dim radius counts as reclaimed (map + warm ground)
    beaconLinkRadius: 4.5,        // the beacon counts as a source of at least this radius for linking
  },

  // The Hearth: the root of your light, at the near edge of the district. It burns lower each minute (so you can't
  // just wait there: dawn only comes from the beacon), but never below minScale.
  hearth: { litRadius: 9, dimRadius: 13, lowStart: 150, shrinkPerMin: 0.1, minScale: 0.55,
    spareLampAfter: 15 },          // out of lamps? stand in the Hearth's light this long and it spares you one (no soft-lock)

  // Lamps (your towers) ---------------------------------------------------------------
  lamps: {
    startCharges: 3,
    maxCharges: 3,
    plantDistance: 1.8,
    plantCooldown: 0.4,
    types: {
      // litRadius/dimRadius: the lamp's rings. Everything is a Lit source for the Blazing rule.
      lamp:    { name: 'Lamp',         litRadius: 4.4, dimRadius: 6.2 },
      arc:     { name: 'Arc lamp',     litRadius: 3.8, dimRadius: 5.6, zapRange: 8, zapDamage: 20, zapEvery: 1.1 },
      bell:    { name: 'Bell lamp',    litRadius: 3.8, dimRadius: 5.6, lureRange: 16, ringEvery: 2.5 },
      furnace: { name: 'Furnace lamp', litRadius: 4.0, dimRadius: 5.8, burnDps: 9 },
      // beam the mirror: it splits your beam onto the nearest enemies (clear line of sight only)
      mirror:  { name: 'Mirror post',  litRadius: 2.8, dimRadius: 4.6, reflectRange: 10, reflectTargets: 2, reflectShare: 0.8 },
    },
  },

  streetLamps: { litRadius: 4.8, dimRadius: 7.0, holdTime: 1.0 },

  houses: {
    count: [11, 12, 13],          // saveable houses per night (nights 1-3)
    holdTime: 1.8,
    oilRefill: 100,               // instant oil on save (100 = full)
    lampCharges: 1,               // +lamp charges on save
    lightLitRadius: 5.0,          // a saved house is a strong light source in your chain
    lightDimRadius: 7.0,
    lostExtraEnemies: 1,          // each house a Snuffer took this night adds this many Murk to the beacon stand
  },

  beacon: {
    startHold: 1.0,
    standRadius: 11,              // stand progress only advances while you are inside this ring AND the beacon is connected
    litRadiusStart: 3,
    litRadiusEnd: 9,
    lighthouseLitRadius: 4,       // night 3, after the stand
    lighthouseLampEvery: 20,      // boss fight: the lighthouse refills your lamps at the start, then hands you one every this many s
  },

  // Murk ----------------------------------------------------------------------------------
  // Roaming Murk spawn in the dark around you. depth = your distance from the Hearth / the district's size (0..1):
  // deeper = more often, more at once, tougher mix. Inside connected light they spawn slower (darkMult only applies outside).
  murk: {
    spawnMin: 12, spawnMax: 26,   // path distance from you
    connectedSlow: 1.8,           // spawn interval x this while you stand in connected light
  },

  // Surges (src/surge.js): a wave of Murk rolls out of the dark toward your frontier (connected lamps furthest from
  // the Hearth), announced warn s early. Surge Murk that reach a lamp snuff it (snuffTime Murk-seconds, beamed ones don't count). Each surge goes for one lamp; once it is out they hunt you.
  surge: {
    warn: 5,
    speed: 3.2,                   // m/s the smog wall rolls
    snuffTime: 5.0,
    originMin: 34, originMax: 48, // path distance from the target lamp
  },

  enemies: {
    wisp:    { hp: 20, speed: 5.4, radius: 0.35, touchDamage: 8, pack: [1, 3], touchCooldown: 1.1, retreatTime: 1.0,
               regenDark: 2, mass: 0.6, beamShy: 1.0, aggro: 22,
               // lunge: within lungeRange it freezes and brightens for tellTime, then darts at where you were
               lungeRange: 2.8, tellTime: 0.35, lungeSpeed: 11, lungeTime: 0.3 },
    gloam:   { hp: 100, speed: 2.2, radius: 0.7, attackDamage: 15, attackRange: 1.9, windup: 0.6,
               attackCooldown: 1.6, regenDark: 4, mass: 2.5, aggro: 18,
               // the swipe hits a wedge in front of it (shown as a dashed arc during the wind-up); step out to dodge
               attackReach: 2.6, attackArcDeg: 110 },
    snuffer: { hp: 34, speed: 2.8, radius: 0.45, snuffTimeLamp: 2.4, snuffTimeHouse: 4.0, seekRange: 60,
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

  // Nights ------------------------------------------------------------------------------
  // brokenLamps: share of street-lamp posts that are missing (gaps you bridge with planted lamps).
  // spawn: roaming Murk. interval/maxAlive go from [near the Hearth, deepest]; weights likewise.
  // surges: first at `first` s, then every `every` [min,max] s; size = Murk per surge (+grow per surge).
  nights: [
    {
      name: 'Night 1', title: 'Wick Lane', brokenLamps: 0.14, plaza: true, canal: false,
      spawn: { interval: [5.5, 2.8], maxAlive: [3, 8], firstDelay: 14,
        weights: [{ wisp: 0.75, gloam: 0.2, snuffer: 0.05 }, { wisp: 0.5, gloam: 0.35, snuffer: 0.15 }] },
      surges: { first: 150, every: [100, 120], size: 4, grow: 2, weights: { wisp: 0.6, gloam: 0.3, snuffer: 0.1 } },
      stand: { duration: 30, interval: 1.7, maxAlive: 11, weights: { wisp: 0.55, gloam: 0.35, snuffer: 0.1 } },
      boss: false,
    },
    {
      name: 'Night 2', title: 'Cinder Row', brokenLamps: 0.2, plaza: true, canal: true,
      spawn: { interval: [4.5, 2.2], maxAlive: [5, 11], firstDelay: 8,
        weights: [{ wisp: 0.6, gloam: 0.3, snuffer: 0.1 }, { wisp: 0.42, gloam: 0.38, snuffer: 0.2 }] },
      surges: { first: 100, every: [95, 115], size: 7, grow: 2, weights: { wisp: 0.5, gloam: 0.35, snuffer: 0.15 } },
      stand: { duration: 32, interval: 1.35, maxAlive: 14, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: false,
    },
    {
      name: 'Night 3', title: 'The Harbour Light', brokenLamps: 0.2, plaza: false, canal: true, harbour: true,
      spawn: { interval: [4.0, 2.0], maxAlive: [6, 12], firstDelay: 6,
        weights: [{ wisp: 0.55, gloam: 0.3, snuffer: 0.15 }, { wisp: 0.4, gloam: 0.38, snuffer: 0.22 }] },
      surges: { first: 90, every: [90, 110], size: 8, grow: 3, weights: { wisp: 0.5, gloam: 0.35, snuffer: 0.15 } },
      stand: { duration: 30, interval: 1.2, maxAlive: 15, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      boss: true,
      bossAdds: { interval: 5.5, maxAlive: 4, weights: { wisp: 0.7, gloam: 0.3, snuffer: 0 } },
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
    move: 'WASD to walk, mouse to look. Leave the Hearth and push the light out.',
    moveTouch: 'Left thumb to walk, drag right side to look.',
    relight: 'Hold E at the dead street lamp to relight it. If its light touches the chain, it joins it.',
    relightTouch: 'Hold USE at the dead street lamp to relight it. If its light touches the chain, it joins it.',
    beam: 'Hold left mouse to burn them with your beam.',
    beamTouch: 'Hold BEAM to burn them.',
    hurt: 'Your ring is your oil. Hits shrink it; the dark drains it. Connected light refills it.',
    house: 'Dark windows: hold E at the door lantern to save the household.',
    houseTouch: 'Dark windows: hold USE at the door lantern to save them.',
    houseSaved: 'Saved! Full oil, +1 lamp, and the house is now a light in your chain.',
    plant: 'Right click or Q plants a lamp. Plant where its ring touches the chain to bridge a gap.',
    plantTouch: 'LAMP plants a lamp. Plant where its ring touches the chain to bridge a gap.',
    blazing: 'Beam an enemy standing in Blazing light: it bursts.',
    overheat: 'Overheated: let the beam cool for a moment (the ring round the crosshair is its heat).',
    lost: 'A Snuffer put out a household.',
    snuffer: 'A Snuffer is cutting your chain! Burn it.',
    beaconNear: 'The beacon. It only lights while your chain reaches it. Hold E, then hold its ring.',
    beaconNearTouch: 'The beacon. It only lights while your chain reaches it. Hold USE, then hold its ring.',
    stand: 'Stay inside the beacon ring and keep it connected. They come from every side.',
    boss: 'The Lamp-Eater! Only BLAZING light hurts its core.',
    noLamps: 'No lamps left: save a house, or wait by the Hearth for one',
  },

  // Onboarding words (src/guide.js). Plain language; numbers come from the stats above.
  guide: {
    tutorialMaxHold: 120,          // night 1: normal spawns wait for relight+beam+plant, or this many s
    captions: {
      lit: 'LIT \u2014 the bright inner part of a light. Murk here take +25% damage and stop healing.',
      dim: 'DIM \u2014 the faint outer edge of a light (past the dashed ring). Connected Dim holds your oil; Murk barely heal here.',
      blazing: 'BLAZING \u2014 two different lights overlap here. Your beam does triple damage and kills burst.',
      murk: 'THE MURK\u2019S GROUND \u2014 outside your chain of light your oil drains (watch your ring shrink). Get back to connected light to refill.',
      connected: 'CONNECTED \u2014 this light touches the chain back to the Hearth (amber dashes on the ground). It burns steady and refills your oil.',
      cutoff: 'CUT OFF \u2014 a light that no longer touches the chain flickers teal and dies in 10 s. Relight the gap or plant a lamp to reconnect it.',
      surge: 'SURGE \u2014 a wave of Murk rolls out of the dark at your furthest lamps (teal marker at the screen edge). Burn them before they snuff the light, or relight what they take.',
      reclaimed: 'RECLAIMED \u2014 ground inside your chain\u2019s light is yours again. Watch the map turn from teal to amber.',
      hearthLow: 'THE HEARTH BURNS LOW \u2014 it shrinks a little every minute. Waiting won\u2019t bring dawn: only the lit beacon does.',
    },
    chip: {
      murk: 'The Murk\u2019s ground: your oil drains.',
      blazing: 'Two lights overlap: beam x3, kills burst, refills oil fast.',
      litWorld: 'Connected light: refills your oil. Murk take +25%.',
      litCut: 'Cut-off light: no refill. Relink it to the chain.',
      litOwn: 'Only your own ring. Out here your oil drains.',
      dimWorld: 'Edge of connected light: your oil holds.',
      dim: 'Faint edge of a light. No bonus.',
      dark: 'No light. Murk heal here.',
    },
    tiers: {
      dark: 'No light. Murk heal. Outside your chain your oil drains.',
      dim: 'The faint outer edge of a light (past the dashed ring). Connected Dim holds your oil. Murk barely heal, no extra damage.',
      lit: 'The bright inner part. Murk take +25% and stop healing. Connected Lit light refills your oil.',
      blazing: 'Two different lights overlapping. Beam x3, beam kills burst, Murk burn, oil refills faster.',
    },
    chainRules: [
      ['The chain', 'A light is CONNECTED when its ring touches the Hearth\u2019s ring or another connected light. Amber dashes on the ground show the links.'],
      ['Cut off', 'A light that loses its link flickers teal and dies in 10 s. Relight the broken lamp or plant one to bridge the gap.'],
      ['Oil', 'Your oil drains outside connected light and refills inside it. Your own glow never counts. Hits cost oil.'],
      ['Surges', 'Every ~2 minutes a wave rolls out of the dark at one of your furthest lamps. Burn it before it snuffs the lamp, or relight it after.'],
      ['Snuffers', 'They go for the link that would cut off the most lights (a teal tether shows which).'],
      ['The Hearth', 'Safe, but it burns lower every minute. Only the beacon brings dawn. Out of lamps? Wait in its light and it spares you one.'],
    ],
    blazingRule: 'Your ring and your beam count as ONE light, so they never make Blazing alone. Add a lamp, a street lamp, a saved house or the beacon.',
    goal: 'Goal: push your chain of light from the Hearth to the beacon (\u2737 on the map, top right). Hold E/USE to light it: it fills only while connected, and you hold its ring ~30 s. Three nights, then the harbour.',
    houses: 'Houses (\u25C7 on the map): hold E/USE at the door lantern to save one: full oil, +1 lamp, and the house becomes a strong light in your chain. More saved = more cards at dawn. Snuffers can put out a dark house (\u2715): each one comes back as an extra Murk at the beacon.',
    oil: 'Oil is your health and the size of your ring.',
    enemies: {
      wisp: ['Wisp', 'Fast, in packs. It freezes and glows, then darts at you: sidestep or beam it first.'],
      gloam: ['Gloam', 'Big and slow. Its swipe hits the dashed arc in front of it: step out, then burn it.'],
      snuffer: ['Snuffer', 'Ignores you and puts out the lamp that would cut off the most of your chain. Burn it first.'],
      lampEater: ['Lamp-Eater', 'Night 3 boss. Drinks your lamps to heal. Only Blazing light hurts it.'],
    },
  },

  // The Ledger (between-run meta, src/meta.js). Every household saved in any run is written down by family name.
  // At these lifetime totals the saved come home as small permanent perks. ops: { 'data.path': ['add'|'mul'|'set', v] },
  // '*' walks every element of an array. flag: special-cased in run.js. Applied at run start (never in #test mode).
  meta: {
    milestones: [
      { at: 10,  id: 'spare_lamp', name: 'A Spare Lamp',      text: 'Carry +1 lamp charge every night.', ops: { 'lamps.maxCharges': ['add', 1] } },
      { at: 25,  id: 'first_lit',  name: 'The Corner Lamp',   text: 'The street lamps nearest the Hearth start each night lit.', flag: 'prelitFirst' },
      { at: 45,  id: 'slow_wick',  name: 'A Slow Wick',       text: 'Your lantern drains 20% slower in the dark.', ops: { 'player.oilDrainDark': ['mul', 0.8] } },
      { at: 70,  id: 'generous',   name: 'Generous Mornings', text: 'Dawn offers its 3rd and 4th cards at 30% and 70% saved.', ops: { 'dawn.thirdChoiceAtSavedShare': ['set', 0.3], 'dawn.fourthChoiceAtSavedShare': ['set', 0.7] } },
      { at: 100, id: 'neighbours', name: 'Neighbours\u2019 Hands', text: 'Saving a household takes 20% less time.', ops: { 'houses.holdTime': ['mul', 0.8] } },
      { at: 150, id: 'remembered', name: 'The City Remembers', text: 'Rare cards turn up more often at dawn.', ops: { 'dawn.rareWeightBase': ['add', 0.3] } },
    ],
  },

  // Murk Pacts (difficulty, unlocked after the first win). Each adds `level` to the run's Pact level. Same ops format.
  pacts: [
    { id: 'surge_fast',  level: 2, name: 'Surges come sooner',        text: 'Surges come 25% more often and bring 2 more Murk.', ops: { 'nights.*.surges.every.*': ['mul', 0.75], 'nights.*.surges.size': ['add', 2] } },
    { id: 'thin_lamps',  level: 2, name: 'Lamps hold 1 fewer charge', text: 'You carry one fewer lamp charge.', ops: { 'lamps.maxCharges': ['add', -1] } },
    { id: 'gloam_pairs', level: 1, name: 'Gloams come in pairs',      text: 'Every Gloam arrives with a twin.', ops: { 'enemies.gloam.pack': ['set', [2, 2]] } },
    { id: 'no_heal',     level: 2, name: 'Thin oil',                  text: 'Connected light refills oil at half speed.', ops: { 'player.oilRegenLit': ['mul', 0.5], 'player.oilRegenBlazing': ['mul', 0.5] } },
    { id: 'long_dark',   level: 1, name: 'The long dark',             text: 'Your oil drains 20% faster outside your chain.', ops: { 'player.oilDrainDark': ['mul', 1.2] } },
  ],

  // Palette (shared by ground, walls and UI). Hex colours.
  palette: {
    dark0: '#0c1d20', dark1: '#13292a', deep: '#040a0c',
    dim: '#5e4527', lit: '#c07f2c', blazing: '#ffe6a6',
    ring: '#ffbf5c', ringBlaze: '#7a3d0c',
    wall: '#0f1c20', roof: '#16282b', wallDim: '#2a2419', wallLit: '#6a4823', wallBlazing: '#9a7038',
    fog: '#132b2d', fogTide: '#030809', reclaimed: '#211a12', cutRing: '#5fd3c4',
    windowLit: '#ffc35a',
  },
  // fog: thinner on reclaimed ground, thicker on the Murk's ground and inside a surge's smog
  fog: { density: 0.026, murkDensity: 0.04, surgeDensity: 0.07 },
};
