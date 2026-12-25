// =====================================================================================
// The Lamplighters design probe: ALL TUNING NUMBERS LIVE HERE.
// Designers: change values in this file only. Units: metres, seconds, oil points.
// Light levels: 0 Dark, 1 Dim, 2 Lit, 3 Blazing.
// Rule (v8.8): a point is Blazing where the Lit cores of 2+ PLACED lights overlap (planted lamps, street lamps,
// saved houses, the beacon, the Hearth, flares), or where a lantern's Lit core (any player's glow, never the beam)
// overlaps ONE placed light's Lit core. Two lanterns without a placed light are only Lit.
// =====================================================================================

// Shown on the title screen, in the pause screen and in feedback reports. Bump on every deploy.
export const VERSION = 'v8.18';
// PTR (public test realm): a separate build at /ptr/ for testing the grounded-realism look. Own saves (index.html
// prefixes storage keys), own co-op rooms (idPrefix), feedback labelled 'ptr'. The live game is CHANNEL 'live'.
export const CHANNEL = 'ptr';

export const DATA = {
  // Light field ------------------------------------------------------------------------
  light: {
    maxShaderLights: 48,          // nearest-first cap for the GPU (gameplay always uses all)
    // damage enemies take, by light level they stand in [Dark, Dim, Lit, Blazing] (from LightLevel.cs)
    // v8.2: Lit 1.25 -> 2.0. Blazing (crits, bursts, burn) is rarer now (two placed Lit cores), so plain Lit carries the
    // fight; at 1.25 bots died on night 1-2 in surges they used to burst through (pilot: 0/12, 9 lost)
    enemyDamageTaken: [1.0, 1.0, 2.0, 1.5],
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
    // OIL IS YOUR LEASH (Reclaim): it drains while you stand outside CONNECTED light (the Murk's ground).
    // v8: LIGHT STOPS THE DRAIN, IT DOESN'T HEAL. Connected Dim holds your oil; connected Lit/Blazing trickles it back,
    // but only up to oilTrickleCap of max. Real refills come from STATIONS (the Hearth, anchored houses: DATA.stations).
    // Your own glow never counts.
    oilDrainDark: 2.25,            // oil/s outside connected light
    oilDrainCutOff: 1.2,          // oil/s inside the light of a cut-off (guttering) source: slower, no trickle
    oilTrickleLit: 1.5,           // oil/s in the Lit band of connected light, only while below the cap
    oilTrickleBlazing: 4.0,       // oil/s in connected Blazing: 2+ connected placed Lit cores at your feet (v8.8: 1.5 -> 4.0)
    oilTrickleCapBlazing: 0.75,   // v8.8: ...and Blazing trickles up to this share of max oil (Lit stops at oilTrickleCap)
    gaugeRestAlpha: 0.75,         // oil gauge opacity when full and steady (it never fades out while playing; v8.16: 0.45 -> 0.75, #36)
    oilTrickleCap: 0.5,           // share of max oil the light trickle stops at
    // v8.14 (feedback #32: "regaining oil standing next to a lit lamp is slow"): right by the post of a connected, lit
    // lamp (street or planted) the trickle runs at oilTricklePost instead of 1.5/s. Same cap (half; Blazing 3/4).
    oilTricklePost: 5.0, oilPostRadius: 2.5,
    lowOil: 25,                   // telemetry: "time below this much oil" (run stats + feedback report)
    // JUMP (v8.2, Space): a simple vertical hop. While higher than jumpClear m you clear low obstacles (the Hearth's
    // brazier rim, the fountain basin); buildings and the canal water stay solid.
    jumpHeight: 1.0, gravity: 22, jumpClear: 0.45,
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
    gutterTime: 20,               // a cut-off lamp shrinks, flickers teal and dies after this many seconds
    houseCutOffScale: 0.55,       // a saved house your chain has not reached yet never dies, but its light is this share
    // LOOPS PROTECT: a light with two independent paths back to a root (the Hearth or an anchored house) can't be cut
    // off by one lost link. Links on a loop are drawn solid and bright; bridge links (a single thread) thin, flickering amber.
    // RELINK CASCADE: a reconnected section re-ignites outward from the link that joined it, this many s per hop.
    cascadeHop: 0.08,
    cascadeFlare: 0.6,            // s each relit light flares brighter
    cutDipTime: 0.5,              // s each newly cut light dips dark (in a wave, cascadeHop per hop)
    // when a cut-off light burns out, the dark takes it back: this many Murk rise where it stood (weights by type)
    burnoutMurk: 0, burnoutWeights: { wisp: 0.6, gloam: 0.4 },   // off by default (bot: too punishing with working Snuffers)
    reclaimHalo: 1.35,            // ground within this x a connected source's Dim radius counts as reclaimed (map + warm ground)
    beaconLinkRadius: 4.5,        // the beacon counts as a source of at least this radius for linking
    linkNeedsLOS: true,           // v8.2: a building between two lights stops them linking (plant preview / relight say so)
    losCorner: 0.8,               // m: a link that only clips a building's corner by less than this still links
  },

  // REFILL STATIONS (v8): the Hearth and every anchored house (a saved house your chain reached). Stand inside a station's
  // inner ring to refill fast from that station's own reservoir; the reservoir recovers slowly. Shared in co-op.
  stations: {
    refillRate: 12,               // oil/s into you while you stand in the ring (from the reservoir)
    hearth: { ring: 6.0, capacity: 150, endless: true, rateMul: 2 },   // ring: m from the brazier's centre. v8.8: the Hearth refills at 2x refillRate (24/s, was 12).
                                  // v8.9: ENDLESS (never runs dry; was a 150 reservoir recovering 1.5/s). capacity only sizes its gauge
    house: { ring: 2.1, capacity: 100, recover: 1.67 },   // ring: m from the doorstep (where the anchor rings are drawn).
                                  // v8.9: recover 1.67/s = empty to full in ~60 s (was 1.0/s = 100 s); Wellspring multiplies it
    beacon: { ring: 2.6, capacity: 120, recover: 2.0 },   // the lit beacon during the stand (while connected), at its hold spot
    minToUse: 1,                  // a reservoir below this is "dry"
    gaugeCell: 20, gaugeRange: 40, // v8.8: the upright oil gauge at each station: one cell per this much oil, drawn within this many m
  },

  // The Hearth: the root of your light, at the near edge of the district. It burns lower each minute (so you can't
  // just wait there: dawn only comes from the beacon), but never below minScale.
  // No soft-lock: while you carry no lamp charges and none is waiting at the Hearth, the Hearth kindles a spare lamp
  // (a pickup on its square) every spareLampEvery s. You have to walk back for it. (Houses can all be saved or lost,
  // so only the Hearth, which is always there and always connected, can guarantee a charge.)
  hearth: { litRadius: 9, dimRadius: 13, lowStart: 150, shrinkPerMin: 0.1, minScale: 0.55,
    spareLampEvery: 40 },

  // Lamps (your towers) ---------------------------------------------------------------
  lamps: {
    startCharges: 3,
    maxCharges: 3,
    plantDistance: 1.8,
    plantCooldown: 0.4,
    pickup: { hold: 1.5, murkRange: 8 },   // v8.2 pick up your own planted lamp: hold E; not with Murk this close to it
    types: {
      // litRadius/dimRadius: the lamp's rings. Everything is a Lit source for the Blazing rule.
      lamp:    { name: 'Lamp',         litRadius: 5.0, dimRadius: 6.2 },   // v8.2 Lit cores +0.6 m (4.4): rarer Blazing needs overlaps
      // v8.2 class lamps (each class plants its own base lamp; level it with its card, numbers in DATA.cards)
      hearth:  { name: 'Hearth lamp',  litRadius: 5.0, dimRadius: 6.2 },   // Keeper: its Lit light refills you past half
      long:    { name: 'Long lamp',    litRadius: 5.4, dimRadius: 6.8 },   // Lamplighter: bigger ring, links from further
      arc:     { name: 'Arc lamp',     litRadius: 4.4, dimRadius: 5.6, zapRange: 8, zapDamage: 20, zapEvery: 1.1 },
      bell:    { name: 'Bell lamp',    litRadius: 3.8, dimRadius: 5.6, lureRange: 16, ringEvery: 2.5 },
      furnace: { name: 'Furnace lamp', litRadius: 4.0, dimRadius: 5.8, burnDps: 9 },
      // beam the mirror: it splits your beam onto the nearest enemies (clear line of sight only)
      mirror:  { name: 'Mirror post',  litRadius: 2.8, dimRadius: 4.6, reflectRange: 10, reflectTargets: 2, reflectShare: 0.8 },
      // v8.7 Tinkerer lamps. spring: a steam puff shoves Murk out of its Lit ring (push m / puff s per level: the card).
      // tripwire: a wire to your nearest lamp within wireRange m; Murk crossing it are stunned stun s (each at most every s)
      spring:  { name: 'Spring lamp',  litRadius: 4.8, dimRadius: 6.0 },
      tripwire: { name: 'Tripwire post', litRadius: 3.0, dimRadius: 4.4, wireRange: 10, stun: 1, every: 3, wireWidth: 0.7 },
    },
  },

  // RELIGHTING COSTS OIL: you pay relightCost oil when the relight completes (you need more than that to start).
  streetLamps: { litRadius: 5.4, dimRadius: 7.0, holdTime: 1.0, relightCost: 20,
    // EMBERS (v8): a cut-off street lamp that burns out keeps embers until dawn. When the chain touches it again, the
    // relink wave relights it DIM-ONLY: it links normally but has no Lit core (no trickle, no Lit/Blazing bonus) until a
    // player taps E on it (restoreHold s, restoreCost oil) to restore it fully.
    restoreHold: 0.3, restoreCost: 5, emberHop: 0.08 },

  // Pickups: a planted lamp that burns out (cut off too long) drops its charge where it stood; walk over it to collect.
  pickups: { radius: 1.3, bob: 0.25 },

  houses: {
    count: [11, 12, 13],          // saveable houses per night (nights 1-3)
    holdTime: 1.8,
    oilRefill: 50,                // instant oil on save (v8: +50, was a full refill; the house becomes a station once anchored)
    lampCharges: 1,               // +lamp charges on save
    lightLitRadius: 5.0,          // a saved house is a strong light source in your chain
    lightDimRadius: 7.0,
    // A saved house your chain reaches becomes an ANCHOR (a second root, like the Hearth) for the rest of the night:
    // everything linked to it stays connected even if the chain behind it breaks.
    lostExtraEnemies: 1,          // each house a Snuffer took this night adds this many Murk to the beacon stand
    discoverRange: 18,            // v8.8 fog of war: a house shows on the maps once a lamplighter came this close (m, clear line) or its ground is reclaimed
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
    // Snuffers rise near your weakest link (highest cutValue, at least snufferHuntMinCut lights behind it) within this range
    snufferHuntRange: 0, snufferHuntMinCut: 4,   // 0 = off (bot: 30 m / 4 made rush 0% but nights 13 min)
    maxSnuffers: 2,               // roaming Snuffers alive at once (surge and stand Snuffers don't count)
  },

  // Surges (src/surge.js): a wave of Murk rolls out of the dark toward your frontier (connected lamps furthest from
  // the Hearth), announced warn s early. Surge Murk that reach a lamp snuff it (snuffTime Murk-seconds, beamed ones don't count). Each surge goes for one lamp; once it is out they hunt you.
  surge: {
    warn: 5,
    speed: 3.2,                   // m/s the smog wall rolls
    snuffTime: 5.0,
    originMin: 34, originMax: 48, // path distance from the target lamp
    // target: one of the targetPool furthest connected lamps, weighted 1 + cutWeight x (lights its loss would cut off)
    targetPool: 4, cutWeight: 1.5,
    // STAGING (v8): hush s of silence before the horn (ambience cuts out); during the warning the lights flicker in a wave
    // along the chain toward the target (flickerEvery s per wave, flickerHop s per light); after a surge is spent, quiet s
    // with no roaming spawns.
    hush: 3.5, flickerEvery: 1.1, flickerHop: 0.09, quiet: 20,
    // ANTI-DRAG: a night that runs past dragAfter s grows its surges a step every dragEvery s: size x(1 + dragSize x step),
    // the gap between surges x 1/(1 + dragFreq x step) (never under dragMinGap s).
    dragAfter: 720, dragEvery: 120, dragSize: 0.35, dragFreq: 0.3, dragMinGap: 35, dragMax: 6,  // at most 6 steps (x3.1 surge size): keeps the Murk count sane
  },

  // WATCHERS (v8): some roaming Wisps and Gloams that spawn while you are on the Murk's ground don't attack at once. They
  // hang just outside your light ring (mostly glowing eyes), creep in as your ring shrinks, scatter when beamed, and some
  // commit to an attack after a while. Real enemies: they can be burned, and they count toward the Murk cap.
  watchers: {
    share: 0.5,                   // chance a roaming Wisp spawned while you are in the dark becomes a watcher (v8.11: Wisps only; Gloams always hunt)
    max: 3,                       // watchers at once
    gap: [3.2, 1.0],              // m outside your ring at full oil .. at empty oil
    commit: [11, 24],             // s of watching before it attacks (x(0.35 + 0.65 x oil share): sooner when you're low)
    scatterTime: 2.2,             // s it flees after being beamed
    speed: 0.7,                   // x its normal speed while watching
    // v8.11 watchers never freeze: they prowl a loop of `orbit` m just beyond your ring at speed x prowl, move along the
    // edge to the nearest dark spot when theirs is lit, and commit after noSpotCommit s with nowhere dark to stand
    orbit: 1.3, prowl: 0.6, noSpotCommit: 1.2,
    lightPatience: 0.85,          // patience counts at this rate while you stand in your chain's light (v8: 0.3)
    maxWait: 22,                  // s: a watcher never waits longer than this (scatters included) before it attacks
    cueEvery: 9,                  // s at least between spooky sound cues (eyes taking position, skitters)
  },
  // AMBIENCE (v8): skitters and breathing from Murk you can't see (in the dark, within range), panned; rate-limited
  ambience: { range: 15, every: 2.6 },

  enemies: {
    wisp:    { hp: 20, speed: 5.4, radius: 0.35, touchDamage: 8, pack: [1, 3], touchCooldown: 1.1, retreatTime: 1.0,
               regenDark: 2, mass: 0.6, beamShy: 1.0, aggro: 22,
               // lunge: within lungeRange it freezes and brightens for tellTime, then darts at where you were
               lungeRange: 2.8, tellTime: 0.35, lungeSpeed: 11, lungeTime: 0.3 },
    gloam:   { hp: 100, speed: 2.2, radius: 0.7, attackDamage: 15, attackRange: 1.9, windup: 0.6,
               attackCooldown: 1.6, regenDark: 4, mass: 2.5, aggro: 18,
               // the swipe hits a wedge in front of it (shown as a dashed arc during the wind-up); step out to dodge
               attackReach: 2.6, attackArcDeg: 110,
               // v8.11 between swings it sidesteps around you at this x speed, at this x attackRange from you
               shuffleSpeed: 0.5, shuffleKeep: 0.8 },
    snuffer: { hp: 34, speed: 2.8, radius: 0.45, snuffTimeLamp: 3.0, snuffTimeHouse: 4.0, seekRange: 60, keepTarget: 1.5,
               regenDark: 2, mass: 1.0 },
    // v8.9 hpPerExtraPlayer: co-op boss health x (1 + this x (players - 1)) INSTEAD of coop.hpPerExtraPlayer (solo x1)
    // v8.13 (#32/#33, 3 players won with 36/36 houses and "the boss needs to be harder to kill"): 0.5 -> 1.0, and in co-op
    // every extra player adds coopWisps to each wisp spawn and coopPhase2Wisps to the roar's ring; coopDrinkScale: a drunk
    // lamp heals drinkHeal x the team health factor (a flat 120 was nothing against a 3-player boss). Solo is unchanged.
    lampEater: { hp: 2000, hpPerExtraPlayer: 1.0, coopWisps: 1, coopPhase2Wisps: 3, coopDrinkScale: true, speed: 2.0, radius: 1.5, slamDamage: 22, slamRange: 4.0, windup: 1.0, cooldown: 2.4,
               drinkRange: 16, drinkTime: 2.0, drinkHeal: 120, drinkGrow: 0.1, spawnWispEvery: 5, mass: 14,
               // only Blazing light hurts its core: damage from anything while it is NOT in Blazing is multiplied by this
               // v8.2: 0 -> 0.35. Blazing is rarer (two placed Lit cores), and at 0 bots reached the boss and lost 14 of 15 fights
               nonBlazingDamage: 0.35,
               // below phase2At of its health it roars: spawns a ring of wisps, drinks faster, walks faster
               phase2At: 0.5, phase2Wisps: 4, phase2DrinkMult: 0.65, phase2Speed: 1.15,
               // lamp lunge: rears up, tethered to the lamp, for lungeTell s, then charges it
               lungeRange: 8, lungeTell: 1.1, lungeSpeed: 8 },
    dissolveTime: 0.6,
    // an enemy's 'gutter' state (slowed, can't attack) lasts this long. Nothing sets it since v8.8 removed the
    // "Overlap only" kill rule; the beam can finish enemies anywhere ("Beam sears")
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
      snuffers: { from: 180, ramp: 300, max: 1 },   // v8.5: none for the first 3 min, then the weight ramps up over 5 min; 1 roaming at once
      boss: false,
    },
    {
      name: 'Night 2', title: 'Cinder Row', brokenLamps: 0.2, plaza: true, canal: true,
      spawn: { interval: [4.5, 2.2], maxAlive: [5, 11], firstDelay: 8,
        weights: [{ wisp: 0.6, gloam: 0.3, snuffer: 0.1 }, { wisp: 0.42, gloam: 0.38, snuffer: 0.2 }] },
      surges: { first: 100, every: [95, 115], size: 7, grow: 2, weights: { wisp: 0.5, gloam: 0.35, snuffer: 0.15 } },
      stand: { duration: 32, interval: 1.35, maxAlive: 14, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      snuffers: { from: 90, ramp: 240, max: 2 },
      boss: false,
    },
    {
      name: 'Night 3', title: 'The Harbour Light', brokenLamps: 0.2, plaza: false, canal: true, harbour: true,
      spawn: { interval: [4.0, 2.0], maxAlive: [6, 12], firstDelay: 6,
        weights: [{ wisp: 0.55, gloam: 0.3, snuffer: 0.15 }, { wisp: 0.4, gloam: 0.38, snuffer: 0.22 }] },
      surges: { first: 90, every: [90, 110], size: 8, grow: 3, weights: { wisp: 0.5, gloam: 0.35, snuffer: 0.15 } },
      stand: { duration: 30, interval: 1.2, maxAlive: 15, weights: { wisp: 0.45, gloam: 0.4, snuffer: 0.15 } },
      snuffers: { from: 60, ramp: 200, max: 2 },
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

  // Online co-op (src/net.js, v7). Host-authoritative: the host's browser runs the whole night.
  coop: {
    maxPlayers: 4,
    // Murk caps (roaming, stand, boss adds) and surge sizes are multiplied by 1 + this x (players - 1)
    // (v8: two players' glows no longer make Blazing, so co-op is harder without touching this)
    // v8.8 (testers: solo "difficult", co-op "wasn't super difficult"): 0.6 -> 0.7, solo x0.85, and Murk health grows
    // with the team (every extra lamplighter brings another beam)
    // v8.13 (#32/#33 "co-op too easy"): 0.7 -> 0.8 (0.85 with the health below snowballed: a stalled bot team met
    // 100+ Murk surges, since surges also grow with the surge count and the night's drag)
    scalePerExtraPlayer: 0.8,
    soloScale: 0.85,             // solo: Murk caps and surge sizes x this
    hpPerExtraPlayer: 0.2,        // Murk health x (1 + this x (players - 1)); solo x1. The boss uses enemies.lampEater.hpPerExtraPlayer (v8.13: 0.1 -> 0.2)
    // GUTTERING (the co-op down state): at 0 oil you go down for downTime s as a dim cut-off light
    downTime: 30,
    downGlow: 2.2,                // Dim radius of a downed lamplighter's light (no Lit band: never a Blazing owner)
    downCrawl: 0.3,               // move speed x this while down (drag yourself toward the light)
    reviveHold: 3.0,              // s a teammate holds E on you (v8.13: 2 -> 3; 6 downs and 6 revives cost a team nothing)
    reviveRange: 2.6,
    reviveCost: 20,               // oil the reviver gives up...
    reviveOil: 25,                // ...and you wake with this much (v8.13: 35 -> 25: back up, but on the heartbeat)
    reviveInLight: 18,            // s lying inside CONNECTED Lit light revives you on your own (v8.13: 12 -> 18)
    colors: ['#ffcf7a', '#7ad8ff', '#ff94b8', '#a6ef8a'],
    names: ['Lamplighter 1', 'Lamplighter 2', 'Lamplighter 3', 'Lamplighter 4'],
    spawn: [[1.5, 4.2], [-1.5, 4.2], [3.2, 5.6], [-3.2, 5.6]], // offsets from the Hearth at night start
    snapshotHz: 20,               // host -> clients
    inputHz: 20,                  // client -> host
    interpDelay: 0.1,             // s: clients draw Murk and teammates this far in the past (smooth)
    fullStateEvery: 1.0,          // s: lamp / house strings are re-sent at least this often
    maxClientSpeed: 1.6,          // host accepts a client's movement up to sprint speed x this (sanity clamp)
    idPrefix: 'lamplighters-ptr-',   // PTR rooms never meet live rooms
    codeLength: 5,
    codeAlphabet: 'CDFGHJKMNPQRTVWXY', // no vowels (no words), no B/8, I/1/L, O/0, S/5, Z/2
    joinTimeout: 15,              // s before a join attempt gives up
    silentDrop: 12,               // s of silence before a peer (or the host) counts as gone
    // short captions at the start of a co-op night (night 1 is never the taught street in co-op)
    captions: [
      'CO-OP — you each carry your own lamps (tinted your colour). The chain is shared.',
      'BLAZING: a lantern\u2019s bright core over a lamp\u2019s, or two placed lights\u2019 cores; two lanterns alone don\u2019t count. Embers from new ground fill ONE shared bar: everyone gets cards. Tab shows the team.',
      'At 0 oil you GUTTER: a teammate holds E on you (it costs them 20 oil), or lie in connected Lit light. 30 s, then you are out until dawn.',
    ],
  },

  // CLASSES (v8.2, "kits"): pick one before the run (solo: title screen; co-op: lobby, one player per class).
  // bonus: base stat changes (keys of baseStats() in run.js: add / mul). start: the fixed slot-1 ability.
  // lamp: the base lamp you plant. alt: the one alternative lamp card your class can find. color: UI accent.
  classes: {
    keeper:      { name: 'Keeper', role: 'the medic', color: '#ff9f6b', start: 'oil_flask', lamp: 'hearth', alt: 'bell',
      bonus: { add: { maxOil: 30 } }, blurb: 'Oil tank 130 instead of 100. Starts with Oil Flask. Plants Hearth Lamps (their light refills you to 60%).' },
    lamplighter: { name: 'Lamplighter', role: 'the builder', color: '#ffd76b', start: 'flare', lamp: 'long', alt: 'furnace',
      bonus: { add: { maxLamps: 1 }, mul: { relightSpeed: 1.25 } }, blurb: '+1 lamp charge, relights 25% faster. Starts with Flare. Plants Long Lamps (bigger ring, link from further).' },
    arcwright:   { name: 'Arc-wright', role: 'the fighter', color: '#8fd8ff', start: 'flash', lamp: 'arc', alt: 'mirror',
      bonus: { mul: { beamDps: 1.2 } }, blurb: 'Beam +20% damage. Starts with Flash. Plants Arc Lamps (zap Murk, smaller ring).' },
    // v8.7 the 4th class (docs/TINKERER.md). `name` is the ONE place the display name lives (the class may be renamed).
    // bonus "Handy" (set): relitCost / relitSpeed: relighting a street lamp that was lit earlier tonight; restoreCost:
    // restoring an ember (dim-only) lamp; pickupHold / pickupMurk: picking up your own planted lamp.
    tinkerer:    { name: 'Tinkerer', role: 'the fixer', color: '#d9603b', start: 'snap_trap', lamp: 'spring', alt: 'tripwire',
      bonus: { set: { relitCost: 10, relitSpeed: 1.4, restoreCost: 0, pickupHold: 0.6, pickupMurk: 4 } },
      blurb: 'Cheap repairs: relighting a lamp lit earlier tonight costs 10 oil and is 40% faster; embers restore free; picks up its lamps fast. Starts with Snap Trap. Plants Spring Lamps (a steam puff shoves Murk out).' },
  },
  classOrder: ['keeper', 'lamplighter', 'arcwright', 'tinkerer'],
  defaultClass: 'lamplighter',      // #test and first visit

  // ABILITIES (v8.2): two slots on Q and F (mouse side buttons too). Slot 1 = your class's starting ability (fixed);
  // slot 2 = one of your class's other two. A card for the third offers a SWAP (it takes the old one's level).
  abilities: { aimRange: 12, globalCd: 0.4,
    flareLit: 3.5, flareDim: 6.0,          // a Flare: a patch of Lit light that links the chain (a temporary bridge)
    flaskRange: 6, flaskCone: 0.6,         // Oil Flask: a teammate within 6 m, roughly where you look (cos)
    mendRange: 10, mendCone: 25,           // Mend: a cut-off light within 10 m and 25 degrees of your aim
    sanctRadius: 3.2, sanctRate: 14, sanctTime: 20, sanctTimeL3: 30,
    bellPullSpeed: 3.2, bellStun: 1.6,
    flashPush: 9, overTime: 5, shutBonus: 2, shutBonusTime: 1.5,
    lifelineRadius: 4, lifelineCap: 0.75, wardWindow: 20,
    // v8.7 Tinkerer. Snap Trap: thrown trapRange m; springs on a Murk within its radius + trapReach m; only ARMED in
    // connected Lit light (or a flare's Lit), OVERCLOCKED in Blazing (pins x trapBlazing); Gloams pinned x trapGloam;
    // at most trapCapTotal traps out (all players), each gone after trapLife s. Pinned Murk can't move, attack or snuff.
    trapRange: 10, trapReach: 0.55, trapLife: 90, trapCapTotal: 4, trapBlazing: 1.5, trapGloam: 0.5,
    // Splice: aim at a cut-off light within the card's range (spliceCone degrees of your aim); the wire runs from the nearest
    // connected light within that range of it. Level 3 shock: spliceShock damage, each Murk at most every spliceShockEvery s
    spliceCone: 25, spliceShock: 20, spliceShockEvery: 2, wireReach: 0.7,
    // Decoy Lamp: thrown decoyRange m. Snuffers within decoySnuffers m and surges whose target is within decoySurge m go for
    // it first (so does the Lamp-Eater's lunge: wasted, no drink). After the card's time of being snuffed it bursts
    // (decoyRadius m); level 3 pins what it hits for decoyPin s. One decoy at a time (a new one replaces it).
    decoyRange: 12, decoySnuffers: 20, decoySurge: 25, decoyRadius: 5, decoyPin: 2,
    // v8.9 pick up your own Snap Trap / Decoy Lamp (hold E, same hold time and "no Murk this close" rule as a planted
    // lamp: DATA.lamps.pickup, the Tinkerer's pickupHold / pickupMurk). It folds up (a trap frees its slot) and takes
    // this share of that ability's full cooldown off what is left of it.
    pickupRefund: 0.5,
    // every snuff slowdown multiplied together (Brass Collars, ...) is capped here, so Snuffers can't be ignored
    snuffSlowCap: 2.5,
  },

  // THE EMBER BAR (v8.2): one shared team bar. First-time reclaim drops embers that drift into the dark; walk into one to
  // grab it (any player). Kills and relights give nothing. A full bar deals every player 3 cards.
  bar: {
    embers: { street: 1, house: 3, beaconStep: 1 },   // embers per source: a street lamp lit for the first time tonight,
                                                       // a house saved, each sixth of the beacon stand
    // the bar needs need[0] for the first pick, +grow per pick taken this run, x(1 + perPlayer x (players - 1))
    need: 9, grow: 2.5, perPlayer: 0.25,   // v8.7: 0.35 -> 0.25 so 4-player teams still get ~4+ hands a run
    drift: [2, 5],                // m the ember drifts away from connected light, into the dark
    driftTime: 1.4,               // s it takes to drift there
    grabRadius: 1.25,             // m: walk this close to grab it
    magnet: 4,                     // m: inside this it drifts toward the nearest player
    life: 0,                      // s before an ember fades (0 = until dawn)
    dealSize: 3, maxPending: 2,   // cards per bar offer, offers waiting at once (more are owed, dealt as you pick)
    soloPause: true, soloPauseTime: Infinity, // v8.5: solo waits for 1/2/3 or X              // solo: the game pauses while you choose (in connected light)
    ownedWeight: 3,               // dealing: cards you own (level-ups) this many times as likely
    rareWeight: 0.6,              // bar offers: weight of a rare card you don't own yet
  },

  // CARDS (v8.2). cls: 'keeper' | 'lamplighter' | 'arcwright' | 'tinkerer' | 'any'. kind: 'ability' | 'passive' | 'lamp'.
  // tag: 'you' (only you and the lamps you own) | 'team' (everyone: street lamps, houses, stations, the chain).
  //   The card face shows it as ONLY YOU / WHOLE TEAM. who: 'team' shows WHOLE TEAM on a 'you' card whose numbers are
  //   yours but whose effect goes to teammates (Oil Flask, Lifeline). Display only: the rules read `tag`.
  // text / twist: plain words. {name} is a number from DATA.abilities, {a.b.c} a path from DATA, {%name} as a percent,
  //   so the words can't drift from the numbers.
  // say: one line per L key, as shown on the card ("Flare burns 8 s -> 10 s"). The token at the end formats the value:
  //   {n} number, {s} seconds, {m} metres, {oil}, {ps} per second, {oil/s}, {%} percent, {x} times; {+n} {+s} {+m} add a plus;
  //   {+%} turns a multiplier into "+25%", {-%} into "-15%". An array gives words per level instead. cd defaults to
  //   'Cooldown {s}'. ui/guide.js renders it (cardText, cardLines).
  // 3 levels: taking a card again levels it. L: the numbers per level [1, 2, 3] (shown as "now -> after" on the card).
  // start: the class's starting ability (owned at level 1). base: the class's base lamp (owned at level 1).
  // twist: what level 3 adds. rare: dawn rare logic (rarer in offers; a full house guarantees one).
  cards: [
    // ---- Keeper
    { id: 'oil_flask', cls: 'keeper', kind: 'ability', tag: 'you', who: 'team', name: 'Oil Flask', start: true,
      text: 'Pour oil into the teammate you look at (up to {flaskRange} m away); it costs you half of what they get. Solo: a flask you drink, refilled at stations.',
      L: { amount: [25, 35, 45], cd: [30, 25, 20] }, twist: 'Level 3: also splashes half as much on every other teammate within 4 m of them.',
      say: { amount: 'Oil per flask {n}' } },
    { id: 'mend', cls: 'keeper', kind: 'ability', tag: 'team', name: 'Mend',
      text: 'Aim at a cut-off light within {mendRange} m: it burns longer before it goes out. Or aim at a dim-only lamp to restore it for free.',
      L: { extra: [10, 15, 20], cd: [25, 22, 18] }, twist: 'Level 3: also mends every cut-off light within 6 m of it.',
      say: { extra: 'Cut-off light burns longer {+s}' } },
    { id: 'sanctuary', cls: 'keeper', kind: 'ability', tag: 'team', name: 'Sanctuary',
      text: 'Set down a refill ring for {sanctTime} s. It costs you some oil but holds more. Teammates standing in it refill (solo: you do).',
      L: { pool: [40, 55, 70], cost: [16, 22, 28], cd: [45, 40, 35] }, twist: 'Level 3: the ring lasts {sanctTimeL3} s.',
      say: { pool: 'Ring holds {oil}', cost: 'Costs you {oil}' } },
    { id: 'lifeline', cls: 'keeper', kind: 'passive', tag: 'you', who: 'team', name: 'Lifeline',
      text: 'Teammates within {lifelineRadius} m of you refill from your light, up to {%lifelineCap} of their oil. Solo: connected Lit light refills you past half.',
      L: { rate: [1.5, 2.5, 3.5], soloCap: [0.6, 0.7, 0.8] },
      say: { rate: 'Teammates refill {oil/s}', soloCap: 'Solo: light refills you to {%}' } },
    { id: 'wellspring', cls: 'keeper', kind: 'passive', tag: 'team', name: 'Wellspring',
      text: 'Every anchored house\u2019s refill station (and the beacon\u2019s) holds more oil and refills its reservoir faster. (The Hearth never runs dry.)', L: { hold: [1.3, 1.6, 1.9], recover: [1.5, 2.0, 2.5] },
      say: { hold: 'Station reservoir size {+%}', recover: 'Reservoir refill speed {+%}' } },
    { id: 'ember_oil', cls: 'keeper', kind: 'passive', tag: 'you', name: 'Ember Oil',
      text: 'Each ember you grab also gives you oil.', L: { oil: [5, 8, 12] },
      say: { oil: 'Oil per ember {+n}' } },
    { id: 'second_wind', cls: 'keeper', kind: 'passive', tag: 'you', name: 'Second Wind', rare: true,
      text: 'Solo: once a night, when your oil hits 0 you get back up. Co-op: reviving a teammate costs you less oil.',
      L: { oil: [35, 50, 70], revive: [0.5, 0.35, 0.2] }, twist: 'Level 3: in co-op you also get the once-a-night save.',
      say: { oil: 'Get back up with {oil}', revive: 'Co-op revive cost {-%}' } },
    { id: 'household', cls: 'keeper', kind: 'passive', tag: 'team', name: 'Household Lamps',
      text: 'Saved houses light a bigger patch of street, and every house saved gives every player extra lamp charges.',
      L: { radius: [1.2, 1.4, 1.6], lamps: [1, 1, 2] },
      say: { radius: 'Saved-house light {+%}', lamps: 'Lamps per house, each player {+n}' } },
    { id: 'hearth_lamp', cls: 'keeper', kind: 'lamp', tag: 'you', name: 'Hearth Lamp', base: true, lamp: 'hearth',
      text: 'Standing in the Lit light of your own lamps refills your oil past the usual half. Refills only you.', L: { cap: [0.6, 0.7, 0.8], rate: [1.5, 2.2, 3.0] },
      say: { cap: 'Refills you up to {%}', rate: 'Refill speed {oil/s}' } },
    { id: 'bell_lamp', cls: 'keeper', kind: 'lamp', tag: 'you', name: 'Bell Lamp', lamp: 'bell', rare: true,
      text: 'A lamp that rings every {lamps.types.bell.ringEvery} s and pulls nearby Murk into its light.', L: { range: [16, 20, 24] },
      twist: 'Level 3: Murk inside its ring move at half speed.',
      say: { range: 'Pulls Murk from {m}' } },
    // ---- Lamplighter
    { id: 'flare', cls: 'lamplighter', kind: 'ability', tag: 'team', name: 'Flare', start: true,
      text: 'Throw a flare (up to {aimRange} m): a patch of Lit light that links the chain like a lamp until it burns out.',
      L: { time: [8, 10, 12], cd: [35, 30, 25] },
      say: { time: 'Flare burns {s}' } },
    { id: 'bridge_lamp', cls: 'lamplighter', kind: 'ability', tag: 'you', name: 'Bridge Lamp',
      text: 'Throw one of your lamps far out instead of planting it. A thrown lamp links from further than a planted one. Uses a lamp charge.',
      L: { range: [12, 16, 20], link: [2, 3, 4], cd: [8, 7, 6] },
      say: { range: 'Throw distance {m}', link: 'Thrown lamp links further {+m}' } },
    { id: 'bell', cls: 'lamplighter', kind: 'ability', tag: 'team', name: 'Bell',
      text: 'Ring a bell where you aim: Murk nearby are pulled toward it.',
      L: { radius: [15, 18, 20], time: [4, 5, 5], cd: [30, 26, 22] }, twist: 'Level 3: Murk pulled into Lit light are stunned.',
      say: { radius: 'Pulls Murk within {m}', time: 'Pull lasts {s}' } },
    { id: 'long_thread', cls: 'lamplighter', kind: 'passive', tag: 'team', name: 'Long Thread',
      text: 'Every light (lamps, street lamps, houses, anyone\u2019s) links to the chain from further away.', L: { link: [1, 2, 3] }, twist: 'Level 3: each lamp survives one Snuffer per night.',
      say: { link: 'Link reach {+m}' } },
    { id: 'ember_keeper', cls: 'lamplighter', kind: 'passive', tag: 'team', name: 'Ember Keeper',
      text: 'Cut-off lights burn longer before they go out (normally {chain.gutterTime} s).', L: { extra: [10, 20, 30] }, twist: 'Level 3: relinked embers come back full, not dim.',
      say: { extra: 'Cut-off lights last {+s}' } },
    { id: 'loopwright', cls: 'lamplighter', kind: 'passive', tag: 'team', name: 'Loopwright', rare: true,
      text: 'Closing a loop in the chain sends a pulse along it that burns Murk on it.', L: { dmg: [30, 50, 70] }, twist: 'Level 3: surges can\u2019t snuff lamps in a loop.',
      say: { dmg: 'Pulse damage {n}' } },
    { id: 'lamp_crate', cls: 'lamplighter', kind: 'passive', tag: 'you', name: 'Lamp Crate',
      text: 'You carry more lamp charges every night.', L: { lamps: [1, 2, 3] },
      say: { lamps: 'Your lamp charges {+n}' } },
    { id: 'tithe_wick', cls: 'lamplighter', kind: 'passive', tag: 'you', name: 'Tithe Wick',
      text: 'Relighting a street lamp costs you less oil (normally {streetLamps.relightCost}) and takes less time.', L: { cost: [15, 10, 5], speed: [1.25, 1.5, 1.75] },
      say: { cost: 'Relight cost {oil}', speed: 'Relight speed {+%}' } },
    { id: 'long_lamp', cls: 'lamplighter', kind: 'lamp', tag: 'you', name: 'Long Lamp', base: true, lamp: 'long',
      text: 'Your lamps have a bigger ring and link to the chain from further away.', L: { ring: [1, 1.1, 1.2], link: [1, 1.5, 2] },
      say: { ring: 'Lamp ring size {+%}', link: 'Lamp links further {+m}' } },
    { id: 'furnace_lamp', cls: 'lamplighter', kind: 'lamp', tag: 'you', name: 'Furnace Lamp', lamp: 'furnace', rare: true,
      text: 'A lamp whose Lit ring sets the ground on fire: Murk standing in it burn.', L: { dps: [9, 13, 18] }, twist: 'Level 3: its Dim edge burns too (half damage).',
      say: { dps: 'Burn damage {ps}' } },
    // ---- Arc-wright
    { id: 'flash', cls: 'arcwright', kind: 'ability', tag: 'you', name: 'Flash', start: true,
      text: 'A burst of light around you: Murk in it are knocked back and burned; watchers at the edge scatter.',
      L: { radius: [5, 6, 7], dmg: [30, 45, 60], cd: [20, 17, 14] },
      say: { radius: 'Burst size {m}', dmg: 'Burst damage {n}' } },
    { id: 'overcharge', cls: 'arcwright', kind: 'ability', tag: 'you', name: 'Overcharge',
      text: 'For {overTime} s your beam never overheats and hits harder.', L: { mult: [1.5, 1.75, 2], cd: [40, 35, 30] },
      say: { mult: 'Beam damage {x}' } },
    { id: 'shutter', cls: 'arcwright', kind: 'ability', tag: 'you', name: 'Shutter',
      text: 'Close your lantern: no oil drain, Murk lose track of you, and your next beam does \u00D7{shutBonus} damage. Press again to open it.',
      L: { time: [4, 5, 6], cd: [30, 30, 30] },
      say: { time: 'Lantern stays closed {s}' } },
    { id: 'searing', cls: 'arcwright', kind: 'passive', tag: 'you', name: 'Searing Mantle',
      text: 'Your beam does more damage and reaches further.', L: { dmg: [1.25, 1.5, 1.75], range: [1.15, 1.3, 1.45] },
      say: { dmg: 'Beam damage {+%}', range: 'Beam reach {+%}' } },
    { id: 'cold_brass', cls: 'arcwright', kind: 'passive', tag: 'you', name: 'Cold Brass',
      text: 'You can keep your beam on longer before it overheats.', L: { longer: [1.3, 1.6, 1.9] }, twist: 'Level 3: overheating sets off a free Flash.',
      say: { longer: 'Beam time before overheat {+%}' } },
    { id: 'chain_flash', cls: 'arcwright', kind: 'passive', tag: 'you', name: 'Chain Flash', rare: true,
      text: 'Murk you kill in Blazing light burst; your bursts are bigger and hit harder.', L: { size: [1.25, 1.5, 1.75] }, twist: 'Level 3: each burst sets off one more.',
      say: { size: 'Burst size and damage {+%}' } },
    { id: 'ward_coils', cls: 'arcwright', kind: 'passive', tag: 'team', name: 'Ward Coils',
      text: 'Any lamp you have beamed in the last {wardWindow} s shocks Snuffers trying to put it out.', L: { dps: [15, 25, 35] },
      twist: 'Level 3: surge Murk that snuff at them are shocked too.',
      say: { dps: 'Shock damage {ps}' } },
    { id: 'hunters_eye', cls: 'arcwright', kind: 'passive', tag: 'team', name: 'Hunter\u2019s Eye',
      text: 'Snuffers show on every player\u2019s minimap. Level 2: watchers do too.', L: { level: [1, 2, 3] },
      twist: 'Level 3: Snuffers are outlined through buildings.',
      say: { level: ['Snuffers on the map', 'Snuffers + watchers on the map', 'Snuffers + watchers on the map'] } },
    { id: 'arc_lamp', cls: 'arcwright', kind: 'lamp', tag: 'you', name: 'Arc Lamp', base: true, lamp: 'arc',
      text: 'Your lamps zap the nearest Murk on their own.', L: { dmg: [20, 26, 32], every: [1.1, 0.9, 0.75], range: [8, 9, 10] },
      twist: 'Level 3: each zap jumps to a second Murk.',
      say: { dmg: 'Zap damage {n}', every: 'Zaps every {s}', range: 'Zap reach {m}' } },
    { id: 'mirror_lamp', cls: 'arcwright', kind: 'lamp', tag: 'you', name: 'Mirror Post', lamp: 'mirror', rare: true,
      text: 'A post you beam: your beam splits from it onto Murk within {lamps.types.mirror.reflectRange} m.', L: { targets: [2, 3, 4] },
      say: { targets: 'Murk hit at once {n}' } },
    // ---- Tinkerer (v8.7, docs/TINKERER.md): pin, splice and trick. Traps are control, not damage.
    { id: 'snap_trap', cls: 'tinkerer', kind: 'ability', tag: 'you', name: 'Snap Trap', start: true,
      text: 'Throw a trap (up to {trapRange} m). The first Murk to step on it is pinned and hurt. Works only in connected Lit light; Blazing pins \u00D7{trapBlazing} longer, Gloams half as long. Lasts {trapLife} s.',
      L: { pin: [2, 2.5, 3], dmg: [25, 40, 55], max: [2, 3, 3], cd: [14, 12, 10] }, twist: 'Level 3: a Murk killed while pinned bursts like a Blazing kill.',
      say: { pin: 'Pins for {s}', dmg: 'Damage {n}', max: 'Your traps out at once {n}' } },
    { id: 'splice', cls: 'tinkerer', kind: 'ability', tag: 'team', name: 'Splice',
      text: 'Aim at a cut-off light: a brass wire from the nearest connected light reconnects it for a while. The wire gives no light.',
      L: { range: [18, 22, 26], time: [15, 20, 25], cd: [30, 25, 20] }, twist: 'Level 3: the wire shocks Murk that cross it ({spliceShock} damage).',
      say: { range: 'Reach {m}', time: 'Wire lasts {s}' } },
    { id: 'decoy_lamp', cls: 'tinkerer', kind: 'ability', tag: 'team', name: 'Decoy Lamp',
      text: 'Throw a clockwork fake lamp. Snuffers within {decoySnuffers} m, and surges headed within {decoySurge} m, go for it first. Once snuffed it bursts ({decoyRadius} m).',
      L: { holds: [4, 6, 8], dmg: [40, 60, 80], cd: [40, 35, 30] }, twist: 'Level 3: the burst also pins everything it hits for {decoyPin} s.',
      say: { holds: 'Holds out while snuffed {s}', dmg: 'Burst damage {n}' } },
    { id: 'brass_collars', cls: 'tinkerer', kind: 'passive', tag: 'team', name: 'Brass Collars',
      text: 'Murk take longer to snuff every lamp (all snuff slowdowns together stop at \u00D7{snuffSlowCap}).', L: { slow: [1.3, 1.6, 2.0] }, twist: 'Level 3: houses too.',
      say: { slow: 'Time to snuff a lamp {x}' } },
    { id: 'barbed_jaws', cls: 'tinkerer', kind: 'passive', tag: 'team', name: 'Barbed Jaws',
      text: 'Pinned, tripped or stunned Murk take more damage from everyone.', L: { bonus: [1.3, 1.5, 1.7] }, twist: 'Level 3: pins last twice as long on Snuffers.',
      say: { bonus: 'Extra damage {+%}' } },
    { id: 'linesman', cls: 'tinkerer', kind: 'passive', tag: 'team', name: 'Linesman\u2019s Map',
      text: 'Cut-off lamps show their burn-out timer on everyone\u2019s map, and surges are announced earlier.', L: { warn: [2, 3, 4] },
      twist: 'Level 3: the Snuffers\u2019 next target is marked on the map.',
      say: { warn: 'Surge warning earlier {+s}' } },
    { id: 'spare_springs', cls: 'tinkerer', kind: 'passive', tag: 'you', name: 'Spare Springs',
      text: 'You can have more traps out at once, and your Snap Trap and Decoy Lamp recharge faster.', L: { traps: [1, 1, 2], cdcut: [0.85, 0.75, 0.65] },
      say: { traps: 'Extra traps out {+n}', cdcut: 'Trap and decoy cooldown {-%}' } },
    { id: 'salvage', cls: 'tinkerer', kind: 'passive', tag: 'you', name: 'Salvage', rare: true,
      text: 'A lamp of yours that burns out comes straight back to you, and picking up your own lamp gives you oil.', L: { oil: [10, 15, 20] },
      twist: 'Level 3: a lamp you pick up leaves a free Snap Trap where it stood.',
      say: { oil: 'Oil per pickup {+n}' } },
    { id: 'spring_lamp', cls: 'tinkerer', kind: 'lamp', tag: 'you', name: 'Spring Lamp', base: true, lamp: 'spring',
      text: 'When Murk step into your lamp\u2019s Lit ring, a steam puff shoves them back out. No damage.', L: { push: [4, 5, 6], puff: [4, 3.2, 2.5] },
      twist: 'Level 3: a Snuffer it puffs loses its snuff progress.',
      say: { push: 'Shoves them {m}', puff: 'Puffs every {s}' } },
    { id: 'tripwire_lamp', cls: 'tinkerer', kind: 'lamp', tag: 'you', name: 'Tripwire Post', lamp: 'tripwire', rare: true,
      text: 'A small post with a wire to your nearest lamp within {lamps.types.tripwire.wireRange} m: Murk that cross it are stunned for {lamps.types.tripwire.stun} s and hurt.',
      L: { dmg: [20, 30, 40] }, twist: 'Level 3: the wire links the chain like light.',
      say: { dmg: 'Wire damage {n}' } },
    // ---- any class (v8.7: three more, so four players can each find one)
    { id: 'wide_glass', cls: 'any', kind: 'passive', tag: 'you', name: 'Wide Glass',
      text: 'The ring of light around you is bigger, at the same oil.', L: { ring: [1.15, 1.3, 1.45] },
      say: { ring: 'Your ring size {+%}' } },
    { id: 'fleet_boots', cls: 'any', kind: 'passive', tag: 'you', name: 'Fleet Boots',
      text: 'You sprint faster.', L: { sprint: [1.1, 1.2, 1.3] },
      say: { sprint: 'Your sprint speed {+%}' } },
    { id: 'oilskin', cls: 'any', kind: 'passive', tag: 'you', name: 'Oilskin Tank',
      text: 'Your lantern holds more oil, and your ring grows with it.', L: { oilmax: [10, 20, 30] },
      say: { oilmax: 'Your max oil {+n}' } },
    { id: 'wide_lens', cls: 'any', kind: 'passive', tag: 'you', name: 'Wide Lens',
      text: 'Your beam is wider, so it is easier to keep Murk in it.', L: { cone: [1.15, 1.3, 1.45] },
      say: { cone: 'Your beam width {+%}' } },
  ],

  // First-run hints (one line at a time). Keys are referenced by code; edit the text freely.
  hints: {
    move: 'WASD to walk, mouse to look. Leave the Hearth and push the light out.',
    moveTouch: 'Left thumb to walk, drag right side to look.',
    relight: 'Hold E at the dead street lamp to relight it (costs 20 oil). If its light touches the chain, it joins it.',
    relightTouch: 'Hold USE at the dead street lamp to relight it (costs 20 oil). If its light touches the chain, it joins it.',
    beam: 'Hold left mouse to burn them with your beam.',
    beamTouch: 'Hold BEAM to burn them.',
    hurt: 'Your ring is your oil (the gauge by your lantern). Hits shrink it; the dark drains it. Light only holds it: refill at the Hearth or an anchored house.',
    house: 'Dark windows: hold E at the door lantern to save the household.',
    houseTouch: 'Dark windows: hold USE at the door lantern to save them.',
    houseSaved: 'Saved! +50 oil, +1 lamp. Once your chain reaches it, the house ANCHORS the chain and becomes a refill STATION.',
    plant: 'Right click plants a lamp. Plant where its ring touches the chain to bridge a gap.',
    plantTouch: 'LAMP plants a lamp. Plant where its ring touches the chain to bridge a gap.',
    blazing: 'Where your lantern\u2019s bright core meets a lamp\u2019s (or two lamps\u2019 cores overlap) is BLAZING. Beam Murk there and they burst.',
    overheat: 'Overheated: let the beam cool for a moment (the ring round the crosshair is its heat).',
    lost: 'A Snuffer put out a household.',
    snuffer: 'A Snuffer is cutting your chain! Burn it.',
    beaconNear: 'The beacon. It only lights while your chain reaches it. Hold E, then hold its ring.',
    beaconNearTouch: 'The beacon. It only lights while your chain reaches it. Hold USE, then hold its ring.',
    stand: 'Stay inside the beacon ring and keep it connected. They come from every side. The beacon is a station now: refill at its foot.',
    boss: 'The Lamp-Eater! It shrugs off most harm outside BLAZING light: fight it inside the lighthouse\u2019s bright light (your lantern there makes Blazing) or plant a lamp beside it.',
    noLamps: 'No lamps left: save a house, pick up a burned-out lamp\u2019s charge, or fetch the Hearth\u2019s spare',
    station: 'A STATION: stand in the ring to refill your oil from its reservoir (the ring shows how much it holds). The Hearth\u2019s oil never runs out.',
    stationDry: 'This station is DRY: its reservoir refills while nobody draws on it. Try another station (rings on the map), come back, or go home to the Hearth: it never runs dry.',
    dimOnly: 'This lamp came back from embers DIM-ONLY: hold E for a moment (5 oil) to restore its full light.',
    dimOnlyTouch: 'This lamp came back from embers DIM-ONLY: hold USE for a moment (5 oil) to restore its full light.',
    drag: 'THE NIGHT DRAGS ON \u2014 the Murk grows restless: surges come bigger and more often until you light the beacon.',
    watcher: 'Eyes at the edge of your light. They wait for your ring to shrink. Burn them, or get back to the light.',
    surgeQuiet: 'The surge is spent. A short quiet before the dark stirs again.',
    trapCold: 'That trap is COLD (grey): traps only work in connected Lit light. A Flare arms one out in the dark. Hold E on your own trap to pick it up.',
  },

  // STORY LINES (docs/LORE.md): one short line under the night banner (G.ui.story(id)). They never teach a rule on their
  // own: the plain instruction still comes through hint / caption / toast. `once` = shown once per player.
  story: {
    hold: 7,                      // s a line stays up
    once: ['cut', 'saved', 'snuffer', 'taken'],
    // the opening scene's captions (flag intro): seconds on screen; the shots are timed in view/introScene.js
    opening: [
      { at: 1.0, to: 5.9, text: 'For forty years, Lumenport had no night.' },
      { at: 7.0, to: 10.8, text: 'We were proud of that.' },
      { at: 14.2, to: 18.2, text: 'Now every one of them has come back.' },
      { at: 20.6, to: 23.7, text: 'One fire never ran on their Engine.' },
      { at: 26.3, to: 1e9, text: 'Take your lantern. Bring them home.' },
    ],
    lines: {
      night1: 'The Guild\u2019s first route. Every apprentice learned it blindfold, for a joke.',
      night2: 'The stokers lived here. They hung blankets over the windows to sleep.',
      night3: 'This is where they put it. Under the water, where nobody would look.',
      firstLamp: 'That flame came from the Hearth. Keep it joined, and it will hold.',
      cut: 'It has lost its way home. Join it up again, quickly.',
      saved: 'They\u2019re awake. Write them in the Ledger.',
      taken: 'They\u2019ll be at the beacon tonight. Not as themselves.',
      snuffer: 'It knows which lamp to take. It used to light them.',
      beacon: 'Hold it. The night has to go through you to leave.',
      dawn: 'One night paid.',
      boss: 'It learned to eat from the Engine.',
      won: 'Three nights paid. The harbour can see the morning.',
      lost: 'The Hearth still burns. Another crew goes out tomorrow.',
    },
  },

  // Onboarding words (src/guide.js). Plain language; numbers come from the stats above.
  guide: {
    tutorialMaxHold: 120,          // night 1: normal spawns wait for relight+beam+plant, or this many s
    tutCut: 'Your chain broke \u2014 the lights past the break have 20 s. Relight the gap or build a loop. Burned-out street lamps keep embers: they come back dim when the chain touches them.',
    captions: {
      lit: 'LIT \u2014 the bright inner part of a light. Your beam does double damage to Murk here and they stop healing. Connected Lit light trickles your oil back, but only to half.',
      dim: 'DIM \u2014 the faint outer edge of a light (past the dashed ring). Connected Dim holds your oil; Murk barely heal here.',
      blazing: 'BLAZING \u2014 your lantern\u2019s bright core overlaps a lamp\u2019s here (or two placed lights\u2019 cores do). Your beam does triple damage and kills burst. Where two placed lights overlap, oil also refills faster (to 3/4).',
      murk: 'THE MURK\u2019S GROUND \u2014 outside your chain of light your oil drains (watch the gauge by your lantern). Light only stops the drain: refill at the Hearth or an anchored house.',
      connected: 'CONNECTED \u2014 this light touches the chain back to the Hearth (gold lines on the ground). It burns steady and holds your oil.',
      cutoff: 'CUT OFF \u2014 a light that no longer touches the chain flickers teal and dies in 20 s. Relight the gap or plant a lamp to reconnect it.',
      loop: 'LOOPS PROTECT \u2014 a light with two ways home can\u2019t be cut off by one break. Solid bright links are looped; thin flickering ones are a single thread.',
      anchor: 'ANCHOR \u2014 a saved house your chain reaches becomes a second Hearth for tonight: everything linked to it stays connected even if the chain behind it breaks. Its doorstep is a refill station.',
      station: 'STATION \u2014 stand in the ring to refill your oil fast. Each anchored house has its own reservoir (the ring around it); it refills when nobody draws on it. The Hearth never runs dry (\u221E above its brazier).',
      ember: 'EMBERS \u2014 a cut-off street lamp burned out but keeps embers until dawn. Reconnect the chain to it and it comes back dim; tap E on it to restore it.',
      surge: 'SURGE \u2014 a wave of Murk rolls out of the dark at your furthest lamps (teal marker at the screen edge). Burn them before they snuff the light, or relight what they take.',
      reclaimed: 'RECLAIMED \u2014 ground inside your chain\u2019s light is yours again. Watch the map turn from teal to amber.',
      pinned: 'PINNED \u2014 a Snap Trap holds this Murk: it can\u2019t move, strike or snuff. Burn it now.',
      decoy: 'DECOY LAMP \u2014 a clockwork fake: Snuffers and surges go for it first. Once snuffed, it bursts.',
      splice: 'SPLICE \u2014 a brass wire carries the chain to a cut-off light for a while. It gives no light of its own.',
      hearthLow: 'THE HEARTH BURNS LOW \u2014 it shrinks a little every minute. Waiting won\u2019t bring dawn: only the lit beacon does.',
    },
    // the live light chip answers two questions only: is my oil refilling or draining, and am I in a burst zone?
    chip: {
      up: 'Connected light: trickles back to half',
      upPost: 'By the lamp: refilling quickly, to half',
      frHold: 'Low on purpose: the tutorial holds your oil',
      upFast: 'Two lights overlap: refilling faster, to 3/4',
      station: 'Station: refilling from its reservoir',
      hearth: 'The Hearth: refilling \u00B7 it never runs dry',
      dry: 'Station reservoir is dry: wait or try another',
      cap: 'Light only refills to half: find a station',
      full: 'Light holds it \u00B7 stations refill it',
      hold: 'Edge of connected light',
      down: 'Outside your chain',
      cut: 'Cut-off light: relink it',
      boss: 'The lighthouse holds your oil',
    },
    tiers: {
      dark: 'No light. Murk heal. Outside your chain your oil drains.',
      dim: 'The faint outer edge of a light (past the dashed ring). Connected Dim holds your oil. Murk barely heal, no extra damage.',
      lit: 'The bright inner part. Your beam does double damage here and Murk stop healing. Connected Lit light trickles your oil back to half.',
      blazing: 'A lantern\u2019s Lit core over a placed light\u2019s (lamp, street lamp, house, beacon, flare), or two placed lights\u2019 cores. Beam x3, beam kills burst, Murk burn. The beam alone never counts; two lanterns alone don\u2019t. Two placed cores also refill oil faster, to 3/4.',
    },
    chainRules: [
      ['The chain', 'A light is CONNECTED when its ring touches a root (the Hearth or an anchored house) or another connected light.'],
      ['Relighting', 'Costs 20 oil, and light only gives oil back to half: spend it where the chain needs it.'],
      ['Stations', 'The Hearth and every anchored house refill your oil fast. The Hearth never runs dry; a house\u2019s reservoir (the ring around it, also on the map) refills from empty in about a minute while nobody draws on it. Saving a house gives +50.'],
      ['Embers', 'A cut-off street lamp that burns out keeps embers until dawn. Reconnect to it and it relights DIM (no Lit core); tap E (5 oil) to restore it.'],
      ['Loops', 'Two ways home: one break can\u2019t cut it off. Solid bright links are looped; thin flickering amber ones are bridges: lose one and all past it is cut off.'],
      ['Cut off', 'Flickers teal and dies in 20 s. Relight or plant across the gap and the section catches again in a wave.'],
      ['Anchors', 'A saved house your chain reaches becomes a second root tonight (warm ring at its door).'],
      ['Lamps', 'A planted lamp that burns out drops its charge where it stood. Out of lamps? The Hearth kindles a spare every 40 s.'],
      ['Surges', 'Every ~2 min a wave hits one of your furthest lamps (ringed in teal; the chain flickers toward it). Burn it, or relight after. A quiet spell follows. Nights that drag on get bigger surges.'],
      ['Snuffers', 'Go for the lamp whose loss cuts off the most (teal tether). Loops leave them little to cut.'],
      ['Traps', 'Snap Traps (copper rings) only work in connected Lit light; grey = cold. A pinned Murk can\u2019t move, strike or snuff.'],
      ['The Hearth', 'Safe, but burns lower every minute. Only the beacon brings dawn.'],
    ],
    blazingRule: 'BLAZING: your lantern\u2019s bright (Lit) core overlapping a placed light\u2019s core \u2014 stand in a lamp\u2019s bright light \u2014 or two placed lights\u2019 cores overlapping. Your beam alone, or two lanterns without a lamp, never count. Where two PLACED lights overlap, oil also trickles back faster and up to 3/4.',
    goal: 'Goal: push your chain of light from the Hearth to the beacon (\u2737 at the top of the map). Hold E/USE to light it: it fills only while connected, and you hold its ring ~30 s. Three nights, then the harbour.',
    houses: 'Houses (\u25C7 on the map once you have found them): hold E/USE at the door lantern to save one: +50 oil, +1 lamp, and once your chain reaches it the house ANCHORS the chain and becomes a refill station (warm disc on the map). More saved = more cards at dawn. Snuffers can put out a dark house (\u2715): each one comes back as an extra Murk at the beacon.',
    oil: 'Oil is your health and the size of your ring. The gauge by your lantern shows it (ticks: one relight, and half).',
    enemies: {
      wisp: ['Wisp', 'Fast, in packs. It freezes and glows, then darts at you: sidestep or beam it first. Some watch from the edge of your light first.'],
      gloam: ['Gloam', 'Big and slow. Its swipe hits the dashed arc in front of it: step out, then burn it.'],
      snuffer: ['Snuffer', 'Ignores you and puts out the lamp that would cut off the most of your chain. Burn it first, or build loops.'],
      lampEater: ['Lamp-Eater', 'Night 3 boss. Drinks your lamps to heal. Takes full damage only in Blazing (a third elsewhere).'],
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
    { id: 'no_heal',     level: 2, name: 'Thin oil',                  text: 'Stations refill at half speed and light trickles at half speed.', ops: { 'stations.refillRate': ['mul', 0.5], 'player.oilTrickleLit': ['mul', 0.5], 'player.oilTrickleBlazing': ['mul', 0.5] } },
    { id: 'long_dark',   level: 1, name: 'The long dark',             text: 'Your oil drains 20% faster outside your chain.', ops: { 'player.oilDrainDark': ['mul', 1.2] } },
  ],

  // Palette (shared by ground, walls and UI). Hex colours.
  palette: {
    dark0: '#0c1d20', dark1: '#13292a', deep: '#040a0c',
    dim: '#5e4527', lit: '#c07f2c', blazing: '#ffe6a6',
    litStone: '#7a5f42', dimStone: '#3e3226',   // v8.9.4: Lit / Dim ground away from a light's centre (lit is the pool's hot centre)
    ring: '#ffbf5c', ringBlaze: '#7a3d0c',
    wall: '#0f1c20', roof: '#16282b', wallDim: '#2a2419', wallLit: '#6a4823', wallBlazing: '#9a7038',
    fog: '#132b2d', fogTide: '#030809', reclaimed: '#211a12', cutRing: '#5fd3c4',
    fogDark: '#050e10',           // v8: the short-sight fog over Dark ground (cooler, darker)
    windowLit: '#ffc35a',
  },
  // fog: thinner on reclaimed ground, thicker on the Murk's ground and inside a surge's smog
  fog: { density: 0.026, murkDensity: 0.032, surgeDensity: 0.07,
    // v8 THE DARK IS DARK: per pixel, by that pixel's light level. Dark ground (not reclaimed): fog starts darkStart m from
    // the camera and closes in fast (darkDensity), up to darkMax opacity, in palette.fogDark. Dim ground (not reclaimed)
    // gets dimShare of that. Reclaimed / connected ground: only the light base fog above.
    darkStart: 3.5, darkDensity: 0.17, darkMax: 0.97, dimShare: 0.55 },
};
