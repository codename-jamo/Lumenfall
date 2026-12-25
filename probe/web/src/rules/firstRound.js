// FIRST ROUND (v8.10, flag firstRound): the scripted tutorial. One small hand-built street (an authored district fed to
// the normal world / chain / lamp / house / station / surge systems), taught ONE thing at a time: a short caption
// (G.ui.sticky), a marker on the target (drawn here through G.fx; the screen-edge arrow is ui/firstRound.js) and a
// beat that waits until the player has done it. The player cannot die here (oil floors at OIL_FLOOR).
// State: G.fr (null outside the tutorial). Driven by rules/run.js (newFirstRound, updateRun) and main.js (screens).
import { DATA } from '../core/data.js';
import { authoredDistrict, clampWalkable } from './world.js';
import { spawnEnemy } from './enemies/index.js';
import { CARD, abilitySlots } from './cards.js';
import { segmentBlocked } from './light.js';
import { spawnBarEmbers } from './bar.js';

const OIL_FLOOR = 10;        // the tutorial can't snuff you
const RELIGHT_COST = 8;      // relights are cheaper here and always affordable (the floor is above it): nobody waits for the trickle
const LOW_OIL = 20;          // beat 9 brings oil down to this (below DATA.player.lowOil: the heartbeat plays)
const FIXED_OFFER = ['wide_glass', 'fleet_boots', 'oilskin'];   // beat 8: always the same three cards
// v8.17 (feedback #37: "the writing goes too fast, maybe the player needs to click through"): no read timers. An info
// card waits for a click / tap / Space / Enter (CARD_MIN s at least, so the click that finished an action can't also
// dismiss the next card); an action waits for the real action, and after HINT_AFTER s its caption turns into a hint.
const CARD_MIN = 0.35, HINT_AFTER = 15, DONE_TICK = 0.8;
// v8.14 (#26: "the snuffer snuffs around the corner, I need to see it"): the scripted Snuffers only rise, and only snuff,
// while the player can see the lamp: within SEE_RANGE m, within SEE_DEG of where they face, no building in between
const SEE_RANGE = 30, SEE_COS = Math.cos(40 * Math.PI / 180);

const touch = (G) => !!(G.input && G.input.isTouch);
const key = (G, desk, tch) => (touch(G) ? tch : desk);

// ------------------------------------------------------------------ the street
// A 3 x 3 grid (blocks 19 m, streets 7 m, district 85 m). The Hearth square is the south-west block, the beacon square
// the north-east one. The route: out of the Hearth square, round the corner, north up the west side of the middle block
// (the block you loop round), a broken post at its north-west corner, east along its north side to the beacon.
// The dark house faces the east street. Lamp letters as in the beats below.
const L = {
  A: [17.5, 26.7], B: [30.7, 30.7], C: [32.3, 42.5], E: [43.5, 58.3], F: [56.7, 54.3],
  G: [58.3, 42.5], H: [56.7, 30.7], I: [43.5, 32.3], J: [58.3, 67.5], K: [68.5, 58.3],
};
const ORDER = ['A', 'B', 'C', 'E', 'F', 'G', 'H', 'I', 'J', 'K'];
export const LETTERS = ORDER;
const SPOT = { x: 32, z: 55 };          // the broken post's gap: plant here (the amber spot)
const WISP_AT = [31, 51];               // beat 3: the first Wisp comes down the street from here
const SURGE_FROM = [81.5, 57];          // beat 10: the surge rolls in from the east street
// v8.16 (feedback #36: "nothing stopped them from skipping steps, maybe put up a wall of Murk"): walls of Murk across the
// streets. Each runs from building face to building face (x0, z0)-(x1, z1); (nx, nz) points to the side you may be on.
// A wall stands until its `lift` step starts (null: until the tutorial ends: the side streets off the route). They only
// stop the player (rules/firstRound.js keepBehindWalls); the Murk walks through, and view/murkWall.js draws them.
const WALLS = [
  { id: 'toC', x0: 25.5, z0: 33.5, x1: 33.5, z1: 33.5, nx: 0, nz: -1, lift: 'relightC' },      // north of lamp B
  { id: 'toCorner', x0: 25.5, z0: 50.5, x1: 33.5, z1: 50.5, nx: 0, nz: -1, lift: 'plant' },   // past lamp C, to the broken post
  { id: 'toE', x0: 36.5, z0: 51.5, x1: 36.5, z1: 59.5, nx: -1, nz: 0, lift: 'bridge' },       // past the broken post, to lamp E
  { id: 'toF', x0: 50.5, z0: 51.5, x1: 50.5, z1: 59.5, nx: -1, nz: 0, lift: 'loop' },         // past lamp E, round the block
  { id: 'toI', x0: 34, z0: 25.5, x1: 34, z1: 33.5, nx: -1, nz: 0, lift: 'loop' },             // east of lamp B, round the block
  { id: 'beaconE', x0: 58.5, z0: 51.5, x1: 58.5, z1: 60.5, nx: -1, nz: 0, lift: 'beaconLamp' }, // the beacon square
  { id: 'beaconN', x0: 51.5, z0: 59.5, x1: 59.5, z1: 59.5, nx: 0, nz: -1, lift: 'beaconLamp' },
  { id: 'hearthE', x0: 34, z0: -0.5, x1: 34, z1: 7.5, nx: -1, nz: 0, lift: null },            // the side streets
  { id: 'hearthN', x0: -0.5, z0: 34, x1: 7.5, z1: 34, nx: 0, nz: -1, lift: null },
  { id: 'cornerW', x0: 25.5, z0: 51.5, x1: 25.5, z1: 59.5, nx: 1, nz: 0, lift: null },
  { id: 'cornerN', x0: 25.5, z0: 59.5, x1: 33.5, z1: 59.5, nx: 0, nz: -1, lift: null },
  { id: 'southS', x0: 51.5, z0: 25.5, x1: 59.5, z1: 25.5, nx: 0, nz: 1, lift: null },
  { id: 'southE', x0: 59.5, z0: 25.5, x1: 59.5, z1: 33.5, nx: -1, nz: 0, lift: null },
  { id: 'beaconS', x0: 77.5, z0: 51.5, x1: 85.5, z1: 51.5, nx: 0, nz: 1, lift: null },
  { id: 'beaconW', x0: 51.5, z0: 78.5, x1: 51.5, z1: 85.5, nx: 1, nz: 0, lift: null },
];
const WALL_KEEP = 0.55, WALL_BAND = 3;   // m the player keeps from a wall; how far past it a step can be pushed back
const WALL_LINE = 'The Murk is too thick. Finish here first.';
export const LEVEL = {
  name: 'firstRound', seed: 'firstRound', N: 3,
  special: { '0,0': 'hearth', '2,2': 'beacon' },
  custom: {
    // the dark house (the Wren household) faces the east street; the rest of its block as usual
    '2,1': (world, rng, blk, api) => {
      const xm = 68.5;
      const h = api.makeBuilding(rng, 63.75, 37.5, 'w', 9, 9.5, 7, 'main', { block: blk.id, alley: false });
      world.buildings.push(h); api.house(h, 'Wren');
      api.fillCol(world, rng, blk.x0, xm, 42, blk.z1, 'w', blk);
      api.fillCol(world, rng, xm, blk.x1, blk.z0, blk.z1, 'e', blk);
    },
  },
  lamps: ORDER.map((k) => [L[k][0], L[k][1], 'mid']),
};
// the tutorial's night: no roaming Murk, no surge of its own, a short stand with a couple of Wisps
export const NIGHT = {
  name: 'First Round', title: 'The tutorial street', brokenLamps: 0, plaza: false, canal: false,
  spawn: { interval: [1e9, 1e9], maxAlive: [0, 0], firstDelay: 1e9, weights: [{ wisp: 1 }, { wisp: 1 }] },
  surges: { first: 1e9, every: [1e9, 1e9], size: 4, grow: 0, weights: { wisp: 1 } },
  stand: { duration: 15, interval: 4.5, maxAlive: 2, weights: { wisp: 1 } },
  snuffers: { from: 1e9, ramp: 1, max: 0 },
  boss: false,
};
export const firstRoundWorld = () => authoredDistrict(LEVEL);

// ------------------------------------------------------------------ helpers
const lamp = (G, k) => G.world.streetLamps[ORDER.indexOf(k)];
const on = (G, k) => { const l = lamp(G, k); return !!(l.lit && l.connected); };
const unlock = (G, ...ks) => { for (const k of ks) lamp(G, k).locked = false; };
const house = (G) => G.world.houses[0];
const planted = (G) => G.lamps.filter((l) => l.lit && Math.hypot(l.x - SPOT.x, l.z - SPOT.z) < 4);
const lampMark = (G, k, label) => { const l = lamp(G, k); return { x: l.x, z: l.z, y: 3.4, label, kind: 'lamp' }; };
const liveFoe = (G, T) => (T.foe && !T.foe.dead ? T.foe : null);
// the lights past the break: the planted lamp at the spot and lamp E
const beyond = (G) => [lamp(G, 'E'), ...planted(G)];
function scriptedSnuffer(G, l) {
  const e = spawnEnemy(G, 'snuffer', l.x + 1.0, l.z - 0.4);   // on the street side of the post
  e.scripted = l; e.rise = 0.6;
  return e;
}
// can the player see (x, z)? (the camera looks along the player's yaw; its half-width is ~52 degrees at 16:9)
export function playerSees(G, x, z) {
  const P = G.player, dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz);
  if (d > SEE_RANGE) return false;
  if (d > 2 && (dx * -Math.sin(P.yaw) + dz * -Math.cos(P.yaw)) / d < SEE_COS) return false;
  return !segmentBlocked(G.world, P.x, P.z, x, z);
}
// the Snuffer beats: it rises by lamp k only once the player is looking, and its snuff pauses whenever they look away
// (e.hold, read by rules/enemies/snuffer.js)
function stageSnuffer(G, T, k) {
  const l = lamp(G, k), sees = playerSees(G, l.x, l.z);
  if (!T.foe && l.lit && sees) T.foe = scriptedSnuffer(G, l);
  const e = liveFoe(G, T);
  if (e) e.hold = !sees;
}
const snufferCap = (G, T, before, seen) => { const e = liveFoe(G, T); return !T.foe ? before : e && e.hold ? 'Look back at the middle lamp: watch the Snuffer.' : seen; };
// "charging" (#26: "charging the lamp part was confusing"): the hold-E ring. While it fills the caption says so; let go
// half-way and it says to keep holding. T.fill: 'filling' | 'paused' | null (set in updateFirstRound)
function holdCap(G, T, base, filling, paused) { return T.fill === 'filling' ? filling : T.fill === 'paused' ? paused : base; }

// ------------------------------------------------------------------ the beats
// v8.17 (feedback #37: "the writing goes too fast, the player should click through"; "I never had to press Q"; "I didn't
// have to left click to kill the first wisp"): every step waits for the player. Two kinds:
//  - a CARD (card: true): an info card. The game pauses behind it (main.js simStep: frPaused) until the player clicks,
//    taps or presses Space / Enter (continueFirstRound). title, cap: the text. spot: a HUD element the paused overlay
//    spotlights with an arrow and `label` (ui/firstRound.js). diagram: 'levels' draws the light-levels rings.
//  - an ACTION: done(G, T) is the real thing (relit, planted, beamed, pressed Q...). Never a timeout: after `hintAfter` s
//    (default HINT_AFTER) the caption turns into its `hint`. A done action shows a tick for DONE_TICK s, then moves on.
// beat: the number shown (1-11). mark: the target (world x, z, y + label) or null. enter(G, T): once when the step starts.
// hud: outline a HUD element while the step is up. gauge: flash the oil gauge (view/viewmodel.js reads G.fr.gauge).
const LEVEL_ROWS = () => {
  const Pd = DATA.player, Lt = DATA.light;
  return [
    { k: 'dark', name: 'Dark', where: 'no light', murk: 'The Murk heal.', oil: `Your oil drains (${Pd.oilDrainDark}/s).` },
    { k: 'dim', name: 'Dim', where: 'the faint edge of a ring', murk: 'The Murk barely heal.', oil: 'Linked Dim holds your oil.' },
    { k: 'lit', name: 'Lit', where: 'inside the ring', murk: `Your beam burns \u00D7${Lt.enemyDamageTaken[2]}; they stop healing.`, oil: `Linked Lit refills oil to ${frac(Pd.oilTrickleCap)}.` },
    { k: 'blazing', name: 'Blazing', where: 'where two cores overlap', murk: `Beam \u00D7${DATA.beam.critMult}, kills burst, the Murk burn.`, oil: `Two lamps\u2019 cores refill oil to ${frac(Pd.oilTrickleCapBlazing)}.` },
  ];
};
const frac = (v) => (Math.abs(v - 0.5) < 1e-6 ? 'half' : Math.abs(v - 0.75) < 1e-6 ? '\u00BE' : `${Math.round(v * 100)}%`);
const abilityName = (G) => { const a = CARD[abilitySlots(G.player)[0]]; return a ? a.name : 'your ability'; };
const STEPS = [
  // ---- beat 1: into the dark
  { id: 'goal', beat: 1, card: true, title: 'Tonight\u2019s work',
    cap: () => 'Link lamps from the Hearth to the beacon \u2737 on your map, then light it. Its blaze brings dawn.' },
  { id: 'leave', beat: 1, gauge: true,
    cap: (G) => key(G, 'WASD to walk. Walk out into the dark.', 'Left thumb to walk. Walk out into the dark.'),
    hint: (G) => key(G, 'Hold W and walk to the gold marker, out of the Hearth\u2019s glow.', 'Push the left thumb up and walk to the gold marker.'),
    mark: () => ({ x: 22, z: 31, y: 0.2, label: 'Into the dark', kind: 'spot' }),
    done: (G) => G.player.inMurk },
  { id: 'oil', beat: 1, card: true, gauge: true, title: 'Your oil',
    cap: () => 'Out here in the dark your oil drains. Oil is your life: when it runs out, your lantern dies.' },
  // ---- beat 2: relight, the first link, the HUD tour
  { id: 'relightA', beat: 2,
    cap: (G, T) => holdCap(G, T, key(G, 'Lamps burn your oil. Stand at the marked lamp and hold E.', 'Lamps burn your oil. Stand at the marked lamp and hold USE.'),
      key(G, 'Keep holding E: your oil pours in as the ring fills.', 'Keep holding USE: your oil pours in as the ring fills.'),
      key(G, 'Not yet! Hold E until the ring is full.', 'Not yet! Hold USE until the ring is full.')),
    hint: (G) => key(G, 'Walk right up to the post under the gold marker, look at it, and hold E until the ring fills.', 'Walk right up to the post under the gold marker and hold USE until the ring fills.'),
    mark: (G, T) => lampMark(G, 'A', T.fill ? 'Filling' : 'Hold E here'), done: (G) => on(G, 'A') },
  // #37 "the first link you make, the tutorial needs to point at the link and explain that it is linking to the hearth"
  { id: 'linked', beat: 2, card: true, title: 'Linked to the Hearth', hud: 'minimap', link: true,
    enter: (G) => G.ui.story('firstLamp'),
    cap: () => 'See the gold line on the ground? That is a link: this lamp now draws on the Hearth. A linked lamp burns steady and its light stops your drain. Cut off from the Hearth, a lamp dies.',
    mark: (G) => { const k = firstLink(G); return { x: k.x, z: k.z, y: 0.3, label: 'Link to the Hearth', kind: 'spot' }; } },
  // v8.17 (#37: "there still isn't anything explaining the HUD"): the HUD tour, paused, one element at a time
  { id: 'tourOil', beat: 2, card: true, spot: 'gauge', label: 'Your oil', gauge: true, title: 'The HUD: oil',
    cap: () => 'The gauge on your lantern is your oil: full at the top, empty at the bottom. It pulses red when you run low.' },
  { id: 'tourMap', beat: 2, card: true, spot: 'minimap', label: 'Map', title: 'The HUD: map',
    cap: (G) => key(G, 'The map: you, your lamps and the beacon \u2737. Press M to open the big map.', 'The map: you, your lamps and the beacon \u2737. Make it bigger from the pause menu.') },
  { id: 'tourDistrict', beat: 2, card: true, spot: 'houses', label: 'Reclaimed', title: 'The HUD: the district',
    cap: () => 'How much of the district your light has reclaimed, and how many houses you have saved.' },
  { id: 'tourEmbers', beat: 2, card: true, spot: 'emberbar', label: 'Ember bar', title: 'The HUD: embers',
    cap: () => 'The ember bar. Embers fall from relit lamps and saved houses; a full bar deals you cards.' },
  { id: 'tourLamps', beat: 2, card: true, spot: 'lamps', label: 'Your lamps', title: 'The HUD: your lamps',
    cap: (G) => key(G, `Bottom right: the lamps you carry. Each \u25C6 is one you can plant. You have ${G.player.lamps}.`, `The lamps you carry. Each \u25C6 is one you can plant. You have ${G.player.lamps}.`) },
  { id: 'tourAbil', beat: 2, card: true, spot: 'abil', label: 'Abilities \u00B7 Q / F', title: 'The HUD: abilities',
    cap: (G) => key(G, `Bottom right: your ability slots. Q is ${abilityName(G)}, your class ability. F fills from cards.`, `Your ability buttons. The first is ${abilityName(G)}, your class ability.`) },
  { id: 'tourChip', beat: 2, card: true, spot: 'chip', label: 'Light here', title: 'The HUD: the light chip',
    cap: () => 'The light chip says what the light where you stand does to your oil: refilling, holding or draining.' },
  { id: 'relightB', beat: 2, enter: (G) => unlock(G, 'B'),
    cap: () => 'Relight the next lamp along the street.', hint: () => 'Follow the gold marker north and hold E at the lamp.',
    mark: (G) => lampMark(G, 'B', 'Relight'), done: (G) => on(G, 'B') },
  { id: 'relightC', beat: 2, enter: (G) => unlock(G, 'C'),
    cap: () => 'And the next one, round the corner.', hint: () => 'The marker is round the corner to the north: hold E at that lamp.',
    mark: (G) => lampMark(G, 'C', 'Relight'), done: (G) => on(G, 'C') },
  { id: 'rings', beat: 2, card: true, rings: ['A', 'B', 'C'], title: 'Rings of light',
    cap: () => 'Every light has a ring, traced on the ground. Where two rings touch, the lamps link: the gold lines. Links carry the Hearth\u2019s light lamp to lamp.' },
  // ---- beat 3: light levels (their own card, #37), the first Wisp (beam only), the ability
  { id: 'levels', beat: 3, card: true, diagram: 'levels', rings: ['C'], title: 'Light levels',
    cap: () => 'Light comes in levels. Where you stand decides what happens to the Murk and to your oil.' },
  { id: 'wisp', beat: 3, card: true, title: 'A Wisp!',
    enter: (G, T) => { T.foe = firstWisp(G); },
    cap: (G) => key(G, 'Murk, come for your light. Look at it and hold left mouse: your lantern\u2019s beam burns it.', 'Murk, come for your light. Turn to face it and hold BEAM: your lantern\u2019s beam burns it.'),
    mark: (G, T) => foeMark(G, T, 'Burn it') },
  { id: 'beam', beat: 3,
    enter: (G, T) => { T.k0 = G.stats.kills; if (!liveFoe(G, T)) T.foe = firstWisp(G); },
    update: (G, T) => { if (!liveFoe(G, T) && !beamKilled(T.foe)) T.foe = firstWisp(G); },   // (gone some other way: it comes back)
    cap: (G) => key(G, 'Hold left mouse on the Wisp to burn it.', 'Hold BEAM on the Wisp to burn it.'), hintAfter: 10,
    hint: (G) => key(G, 'Turn until the Wisp is in the middle of the screen, then hold left mouse. Only your beam hurts it.', 'Turn until the Wisp is in the middle of the screen, then hold BEAM.'),
    mark: (G, T) => foeMark(G, T, 'Burn it'),
    done: (G, T) => beamKilled(T.foe) },
  { id: 'beamDone', beat: 3, card: true, title: 'Burned',
    cap: () => 'Your beam burns the Murk, best in Lit and Blazing light. Hold it too long and the lantern overheats: the ring round your crosshair shows the heat.' },
  // #37 "while explaining the ability ... bring better attention to the bottom right"; "I never had to press Q"
  { id: 'abilityCard', beat: 3, card: true, spot: 'abil', label: 'Q \u00B7 your ability', title: 'Your class ability',
    cap: (G) => key(G, `Bottom right: your ability. Q fires ${abilityName(G)}: a patch of Lit light that links the chain while it burns.`, `Your ability button fires ${abilityName(G)}: a patch of Lit light that links the chain while it burns.`) },
  { id: 'ability', beat: 3, hud: 'abil', enter: (G, T) => { T.a0 = G.player.abUsed || 0; },
    cap: (G) => key(G, `Press Q: ${abilityName(G)}.`, `Tap ${abilityName(G).toUpperCase()}.`),
    hint: (G) => key(G, `Press the Q key on your keyboard to use ${abilityName(G)}.`, `Tap the ${abilityName(G).toUpperCase()} button, bottom right.`),
    done: (G, T) => (G.player.abUsed || 0) > T.a0 },
  // ---- beat 4: plant (the real lamp count: no free lamps, #37 "I was able to spam an infinite amount of lamps")
  { id: 'plantCard', beat: 4, card: true, spot: 'lamps', label: 'Your lamps', title: 'Planting lamps',
    cap: (G) => key(G, `Bottom right: your lamps (${G.player.lamps}). Right-click plants one where you look. A broken post ahead leaves a gap: bridge it.`, `Your lamps (${G.player.lamps}): tap LAMP to plant one where you look. A broken post ahead leaves a gap: bridge it.`) },
  { id: 'plant', beat: 4, hud: 'lamps',
    cap: (G) => (outOfLamps(G) ? key(G, 'Out of lamps! Hold E on one you planted to take it back.', 'Out of lamps! Hold USE on one you planted to take it back.')
      : key(G, 'A broken post. Right-click to plant a lamp on the amber spot.', 'A broken post. Tap LAMP on the amber spot.')),
    hint: (G) => (outOfLamps(G) ? key(G, 'Walk to a lamp you planted and hold E: it comes back to you.', 'Walk to a lamp you planted and hold USE: it comes back to you.')
      : key(G, 'Stand a couple of steps from the amber spot, look at it and right-click.', 'Stand a couple of steps from the amber spot, look at it and tap LAMP.')),
    mark: (G) => (outOfLamps(G) && nearestOwn(G) ? { x: nearestOwn(G).x, z: nearestOwn(G).z, y: 3.0, label: 'Take it back', kind: 'lamp' } : { x: SPOT.x, z: SPOT.z, y: 0.2, label: 'Plant here', kind: 'spot' }),
    done: (G) => planted(G).some((l) => l.connected), onDone: (G) => { for (const l of planted(G)) l.frKeep = true; } },
  { id: 'bridge', beat: 4, enter: (G) => unlock(G, 'E'),
    cap: () => 'Its ring bridges the gap. Relight the lamp past it.', hint: () => 'Walk past your lamp to the marked post and hold E.',
    mark: (G) => lampMark(G, 'E', 'Relight'), done: (G) => on(G, 'E') },
  // v8.16 (#35: "how to get more lamps"); v8.17: the bridging lamp stays put (picking it up stranded the lesson)
  { id: 'lampsMore', beat: 4, card: true, spot: 'lamps', label: 'Your lamps', title: 'More lamps',
    cap: (G) => key(G, 'More lamps: hold E on one of yours to take it back, and saved houses give one. Leave this one: it holds the gap.', 'More lamps: hold USE on one of yours to take it back, and saved houses give one. Leave this one: it holds the gap.') },
  // ---- beat 5: the Snuffer cuts the chain
  { id: 'snuffer', beat: 5, enter: (G, T) => { T.foe = null; T.cutLamp = lamp(G, 'C'); },
    update: (G, T) => stageSnuffer(G, T, 'C'),
    cap: (G, T) => snufferCap(G, T, 'Something stirs by the middle lamp. Turn and watch it.', 'A Snuffer! It creeps to a lamp and snuffs it out.'),
    hint: () => 'Turn toward the gold marker on the middle lamp and keep it in view.',
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit, onDone: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); } },
  // #37 "I relit it and it didn't count, and I was stuck": the relight counts however and whenever it happens once the
  // lamp has been snuffed (T.cSnuffed latches in updateFirstRound), even during the Snuffer step
  { id: 'cut', beat: 5, enter: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); },
    cap: () => 'Cut off! The lamps past the gap flicker teal: they will die. Relight the middle lamp!',
    hint: () => 'Go back to the dark middle lamp under the marker and hold E.',
    mark: (G) => lampMark(G, 'C', 'Relight'),
    done: (G, T) => T.cSnuffed && on(G, 'C') },
  // ---- beat 6: loops
  { id: 'loop', beat: 6, enter: (G) => unlock(G, 'F', 'G', 'H', 'I'),
    cap: () => 'Close a loop: relight the lamps round the block.', hintAfter: 30,
    hint: () => 'Follow the marker: relight each lamp round the block until the chain comes back to the middle lamp.',
    mark: (G) => { const k = ['F', 'G', 'H', 'I', 'C'].find((q) => !on(G, q)); return k ? lampMark(G, k, 'Relight') : null; },
    // closed: losing the middle lamp C would cut nothing off any more
    done: (G) => ['F', 'G', 'H', 'I'].every((k) => on(G, k)) && on(G, 'C') && (lamp(G, 'C').cutValue || 0) === 0 },
  { id: 'strike', beat: 6, enter: (G, T) => { T.foe = null; },
    update: (G, T) => stageSnuffer(G, T, 'C'),
    cap: (G, T) => snufferCap(G, T, 'Another Snuffer stirs. Go back and watch the middle lamp.', 'Another Snuffer, same lamp. Watch the chain.'),
    hint: () => 'Walk back to the middle lamp under the marker and look at it.',
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit,
    onDone: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); T.loopHeld = beyond(G).every((l) => l.lit && l.connected); } },
  { id: 'loopsProtect', beat: 6, card: true, title: 'Loops protect',
    cap: () => 'The middle lamp went out, and nothing went dark: every lamp past it has a second way home round the loop.' },
  // ---- beat 7: the house (locked until now, #37 "I can save the Wren house before closing the loop")
  { id: 'house', beat: 7, enter: (G) => { house(G).locked = false; },
    cap: (G, T) => holdCap(G, T, key(G, 'Dark windows: hold E at the door lantern to save them.', 'Dark windows: hold USE at the door lantern to save them.'),
      'Keep holding: the ring fills, then the house lights.', key(G, 'Not yet! Hold E until the ring is full.', 'Not yet! Hold USE until the ring is full.')),
    hint: () => 'Follow the marker to the house with dark windows and hold E at its door lantern.',
    mark: (G) => { const h = house(G); return { x: h.lanternX, z: h.lanternZ, y: 2.4, label: 'Save', kind: 'house' }; },
    done: (G) => house(G).state === 'saved' },
  // beat 7 -> 8: the saved house's embers fill the bar exactly (and no sooner)
  // (v8.16: if they were all picked up already, keepEmbers lays fresh ones in the ember step)
  { id: 'saved', beat: 7, card: true, title: 'Saved',
    enter: (G, T) => { T.barSet = true; G.bar.v = 0; G.bar.need = Math.max(DATA.bar.embers.house, (G.barEmbers || []).length); },
    cap: () => 'A saved house gives oil, a lamp, and anchors your chain: its doorstep is a refill station.' },
  // ---- beat 8: embers and cards
  { id: 'embers', beat: 8, hud: 'emberbar',
    cap: () => 'Embers! Walk into them to fill the ember bar.', hint: () => 'Walk over the glowing embers by the house.',
    mark: (G) => { const P = G.player; let b = null, bd = Infinity; for (const e of G.barEmbers || []) { const d = Math.hypot(e.x - P.x, e.z - P.z); if (d < bd) { bd = d; b = e; } } return b ? { x: b.x, z: b.z, y: 1.1, label: 'Embers', kind: 'ember' } : null; },
    done: (G) => (G.player.offers || []).length > 0 || (G.barPicks || 0) > 0 },
  { id: 'card', beat: 8, enter: (G, T) => { T.p0 = G.stats.picks || 0; },
    cap: (G) => key(G, 'A full bar deals cards. Press 1, 2 or 3 to take one.', 'A full bar deals cards. Tap one to take it.'),
    hint: (G) => key(G, 'Stand in the light by the house, then press 1, 2 or 3.', 'Stand in the light by the house, then tap a card.'),
    done: (G, T) => (G.stats.picks || 0) > T.p0 || !(G.player.offers || []).length },
  // ---- beat 9: low oil, and refilling
  { id: 'lowOil', beat: 9, card: true, gauge: true, pinOil: true, title: 'Low oil',
    enter: (G) => { const P = G.player; if (P.oil > LOW_OIL) { P.oil = LOW_OIL; G.fx.puff(P.x, 1.2, P.z, 6, 0.8, false, 1.2); } },
    cap: () => 'Hear the heartbeat? Your oil is low. At 0 oil your lantern gutters out.' },
  { id: 'down', beat: 9, card: true, gauge: true, pinOil: true, title: 'Going down',
    cap: () => 'Alone, that ends the run. In co-op you go down: crawl into lamplight, or a friend holds E on you.' },
  { id: 'station', beat: 9,
    cap: () => 'Refill in the warm ring by the saved house.', hint: () => 'Stand inside the warm ring at the saved house\u2019s door until the gauge fills.',
    mark: (G) => { const s = station(G); return s ? { x: s.x, z: s.z, y: 0.2, label: 'Refill', kind: 'spot' } : null; },
    done: (G) => G.player.oil >= 70 },
  // ---- beat 10: the surge (its Murk only die to the beam here, #37 "they died after hitting me a couple times")
  { id: 'beaconLamp', beat: 10, enter: (G) => unlock(G, 'J', 'K'),
    cap: () => 'Relight the lamp by the beacon square.', hint: () => 'Follow the marker east to the beacon square and hold E at the lamp.',
    mark: (G) => lampMark(G, 'J', 'Relight'), done: (G) => on(G, 'J') },
  { id: 'surgeCard', beat: 10, card: true, title: 'A surge!',
    enter: (G, T) => { T.s0 = G.surge.count; T.surgeFoes = null; startSurge(G); },
    cap: (G) => key(G, 'A wave of Murk rolls in at your furthest lamp (the teal marker). Hold left mouse on each one: only your beam burns them.', 'A wave of Murk rolls in at your furthest lamp (the teal marker). Hold BEAM on each one: only your beam burns them.'),
    mark: (G) => lampMark(G, 'J', 'Defend') },
  { id: 'surge', beat: 10,
    update: (G, T) => { const s = G.surge.cur; if (!T.surgeFoes && s && s.foes.length) { T.surgeFoes = s.foes.slice(); for (const e of T.surgeFoes) e.frShield = true; } },
    cap: (G, T) => { const n = surgeLeft(T); return n == null ? 'A surge! Stand by the teal lamp and get ready.' : `Burn the surge with your beam: ${n} left.`; },
    hint: (G) => key(G, 'Face a Murk, keep it in the middle of the screen and hold left mouse. Lamplight alone won\u2019t burn these.', 'Face a Murk and hold BEAM. Lamplight alone won\u2019t burn these.'),
    mark: (G, T) => { const e = (T.surgeFoes || []).find((q) => !q.dead); return e ? { x: e.x, z: e.z, y: (e.y || 0) + 1.2, label: 'Burn it', kind: 'foe' } : lampMark(G, 'J', 'Defend'); },
    done: (G, T) => surgeLeft(T) === 0 },
  // ---- beat 11: the beacon (#37 "stay near the lit beacon to finish lighting it and protect it isn't very clear")
  { id: 'beaconCard', beat: 11, card: true, title: 'The beacon', hud: 'standbar',
    enter: (G) => { G.world.beacon.locked = false; },
    cap: () => `Light the beacon, then stay inside its ring while it fills: ${NIGHT.stand.duration} s here, ${DATA.nights[0].stand.duration} s on a real night. Step out and it stops. Murk will come for it: burn them.`,
    mark: (G) => { const b = G.world.beacon; return { x: b.x, z: b.z, y: 3.2, label: 'The beacon', kind: 'beacon' }; } },
  { id: 'beacon', beat: 11,
    cap: (G) => (G.world.beacon.connected || on(G, 'J') || on(G, 'K') ? key(G, 'Light the beacon: hold E at its foot.', 'Light the beacon: hold USE at its foot.') : 'Relight the lamp by the beacon first.'),
    hint: () => 'Walk right up to the beacon\u2019s foot under the marker and hold E.',
    mark: (G) => { const b = G.world.beacon; return (b.connected || on(G, 'J') || on(G, 'K')) ? { x: b.x, z: b.z, y: 3.2, label: 'Light it', kind: 'beacon' } : lampMark(G, 'J', 'Relight'); },
    done: (G) => G.phase === 'stand' },
  { id: 'stand', beat: 11, hud: 'standbar',
    cap: (G) => { const b = G.world.beacon, pc = Math.round((b.progress || 0) * 100); return !b.connected ? 'The beacon is cut off: relight the lamp beside it.' : !G.inStandRing ? `Back inside the ring! The beacon only fills while you stand in it (${pc}%).` : `Stay inside the ring and burn the Murk: the beacon is ${pc}% lit.`; },
    hint: () => 'Stay close to the beacon, inside the glowing ring on the ground, until the bar at the top is full.',
    mark: (G) => { const b = G.world.beacon; return !b.connected ? lampMark(G, 'J', 'Relight') : !G.inStandRing ? { x: b.x, z: b.z, y: 3.2, label: 'Into the ring', kind: 'beacon' } : null; },
    done: (G) => G.world.beacon.lit },
];

export const BEATS = 11;
export const STEP_IDS = STEPS.map((s) => s.id);

function station(G) {
  const h = house(G);
  if (!h || h.state !== 'saved') return null;
  const ox = h.lightX - h.lanternX, oz = h.lightZ - h.lanternZ, ol = Math.hypot(ox, oz) || 1;
  return { x: h.lanternX + ox / ol * 1.6, z: h.lanternZ + oz / ol * 1.6 };
}
// a scripted Murk leaves: it dissolves (no kill, no embers)
function vanish(G, e) { e.dead = true; e.deadT = 0; e.scripted = null; G.fx.sparks(e.x, 1, e.z, 8, true, 2); }

// beat 10: a fixed surge (from the east street at lamp J), through the normal surge machinery
function startSurge(G) {
  const J = lamp(G, 'J');
  G.surge.announceAt(G, { obj: J, x: J.x, z: J.z, kind: 'street', y: 3.4 }, SURGE_FROM[0], SURGE_FROM[1], 4);
}
const surgeLeft = (T) => (T.surgeFoes ? T.surgeFoes.filter((e) => !e.dead).length : null);

// beat 3 (#37: "I didn't have to left click to kill the first wisp"): the first Wisp rises where the player can see it,
// ~6 m ahead, in your lantern's glow (else down the street at WISP_AT), already risen so the paused card shows it, and only the beam hurts it
// (e.frShield, read by rules/enemies/index.js damageEnemy; never set outside the tutorial)
function firstWisp(G) {
  const P = G.player, W = G.world, fx = -Math.sin(P.yaw), fz = -Math.cos(P.yaw);
  let at = null;
  for (const d of [6, 7.5, 9]) {
    const [x, z] = clampWalkable(W, P.x + fx * d, P.z + fz * d, 0.5);
    if (Math.hypot(x - P.x, z - P.z) > 5 && !segmentBlocked(W, P.x, P.z, x, z)) { at = [x, z]; break; }
  }
  const [x, z] = at || WISP_AT;
  const e = spawnEnemy(G, 'wisp', x, z);
  // (y, guttering, mirrored: set by its first update otherwise; the paused card has to show it now)
  e.rise = 1; e.frShield = true; e.y = 1.1; e.guttering = false; e.mirrored = false;
  return e;
}
const beamKilled = (e) => !!(e && e.dead && (e.killedBy === 'beam' || e.killedBy === 'burst'));
const foeMark = (G, T, label) => { const e = liveFoe(G, T); return e ? { x: e.x, z: e.z, y: (e.y || 0) + 1.2, label, kind: 'foe' } : null; };
// the first link (lamp A to the Hearth): its midpoint, for the callout (from the chain's own links; else straight)
function firstLink(G) {
  const A = lamp(G, 'A'), Hh = G.world.hearth;
  for (const Lk of (G.chain && G.chain.links) || []) {
    if (!Lk[2]) continue;
    const [a, b] = Lk, other = a.obj === A ? b : b.obj === A ? a : null;
    if (other && (other.kind === 'hearth' || other.root)) return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, x0: a.x, z0: a.z, x1: b.x, z1: b.z };
  }
  return { x: (A.x + Hh.x) / 2, z: (A.z + Hh.z) / 2, x0: A.x, z0: A.z, x1: Hh.x, z1: Hh.z };
}
// the plant step: the real lamp count (no lamps handed out). Out of lamps with none on the spot: take one back.
const outOfLamps = (G) => G.player.lamps <= 0 && !planted(G).some((l) => l.connected);
function nearestOwn(G) {
  const P = G.player; let b = null, bd = Infinity;
  for (const l of G.lamps) { if (!l.lit || l.frKeep || (l.owner || 0) !== (P.id || 0)) continue; const d = Math.hypot(l.x - P.x, l.z - P.z); if (d < bd) { bd = d; b = l; } }
  return b;
}

// ------------------------------------------------------------------ lifecycle
// then: where the player goes after it ('run' = night 1 of a fresh run, 'title' = back to the title)
export function makeFirstRound(then = 'run') {
  return { i: 0, stepT: 0, t: 0, then, beat: 1, id: STEPS[0].id, log: [], cutSeen: false, cSnuffed: false, loopHeld: null, gauge: false, mark: null, done: false,
    card: null, hintOn: false, continues: 0, lockHits: 0, lockT: -1e9,
    walls: WALLS.map((w) => ({ ...w, len: Math.hypot(w.x1 - w.x0, w.z1 - w.z0), active: true })), wallHits: 0, wallT: -1e9, emberRespawns: 0, hud: null };
}

// after startNight built the authored street: lock every lamp but the first, no embers from relights until beat 8
export function setupFirstRound(G) {
  const T = G.fr, W = G.world;
  W.steadyHearth = true;   // the Hearth never burns lower here (rules/chain.js)
  for (const l of W.streetLamps) { l.locked = true; l.barDone = true; }
  W.beacon.locked = true;   // v8.16 (#35: "was able to light the beacon before done with the tutorial"): until its step
  house(G).locked = true;   // v8.17 (#37: "I can save the Wren house before closing the loop"): until its step (rules/player.js)
  unlock(G, 'A');
  G.player.lamps = Math.max(G.player.lamps, 2);
  enter(G, T);
}

function enter(G, T) {
  const s = STEPS[T.i];
  T.stepT = 0; T.id = s.id; T.beat = s.beat; T.ready = false; T.readyAt = 0; T.fill = null; T.lastFill = 0; T.hintOn = false;
  T.log.push({ id: s.id, beat: s.beat, t: +T.t.toFixed(2) });
  if (s.enter) s.enter(G, T);
  liftWalls(T);
}

// is the game paused behind an info card? (main.js simStep: the world holds still, only the card is live)
export const frPaused = (G) => !!(G.fr && !G.fr.done && G.fr.card);
// the player clicked / tapped / pressed Space or Enter on an info card (ui/firstRound.js; QA __game.frContinue()).
// force (QA): skip the short guard that stops the click which finished an action from also dismissing the next card.
export function continueFirstRound(G, force = false) {
  const T = G.fr;
  if (!T || T.done) return false;
  const s = STEPS[T.i];
  if (!s || !s.card || T.ready) return false;
  if (!force && T.stepT < CARD_MIN) return false;
  T.ready = true; T.continues++;
  advance(G, T);
  present(G, T);
  return true;
}

// ------------------------------------------------------------------ the walls of Murk (v8.16)
// a wall stands until its lift step has started (lift null: until the end)
function liftWalls(T) {
  for (const w of T.walls || []) {
    const k = w.lift ? STEP_IDS.indexOf(w.lift) : -1;
    w.active = !T.done && (k < 0 || T.i < k);
  }
}
// where (x, z) sits against an active wall: the wall and the signed distance (negative = the wrong side), or null.
// Only within the wall's span (+ a little, so two walls meeting at a corner leave no gap) and WALL_BAND past it.
function wallAt(T, x, z, keep) {
  for (const w of T.walls || []) {
    if (!w.active) continue;
    const ux = (w.x1 - w.x0) / w.len, uz = (w.z1 - w.z0) / w.len, s = (x - w.x0) * ux + (z - w.z0) * uz;
    if (s < -0.6 || s > w.len + 0.6) continue;
    const d = (x - w.x0) * w.nx + (z - w.z0) * w.nz;
    if (d < keep && d > -WALL_BAND) return { w, d };
  }
  return null;
}
// is (x, z) on the open side of every wall? (embers that drift must stay where the player can reach them)
const openAt = (T, x, z) => !wallAt(T, x, z, 0);
// the player walked into a wall: back to WALL_KEEP m from it, a gentle shove away, and one short line now and then
function keepBehindWalls(G, T, dt) {
  const P = G.player;
  for (let k = 0; k < 2; k++) {   // twice: a corner where two walls meet
    const hit = wallAt(T, P.x, P.z, WALL_KEEP);
    if (!hit) break;
    const { w, d } = hit, push = WALL_KEEP - d + Math.min(0.25, dt * 2.5);
    P.x += w.nx * push; P.z += w.nz * push;
    if (T.t - T.wallT > 0.6) T.wallHits++;
    if (T.t - T.wallT > 3.5) { G.ui.toast(WALL_LINE, 'bad'); G.fx.puff(P.x - w.nx * 1.2, 1.1, P.z - w.nz * 1.2, 6, 1.6, true, 0.6); }
    T.wallT = T.t;
  }
}
// #35 ("the ember despawned and I wasn't able to continue"): the house's embers could all be picked up while the save
// caption was still being read, before beat 8 set the bar to them: nothing was left to fill it. While the ember step
// waits, there are always enough embers on the ground (near the saved house's warm ring, or the player) to fill the bar.
function keepEmbers(G, T) {
  if (T.id !== 'embers' || T.ready || (G.player.offers || []).length) return;
  const B = G.bar, left = Math.max(0, B.need - B.v);
  // an ember that drifted behind a wall of Murk comes back out
  for (const e of G.barEmbers) if (!openAt(T, e.tx, e.tz)) { e.tx = e.sx; e.tz = e.sz; }
  if (left <= 0 || G.barEmbers.length >= left) return;
  const at = station(G) || { x: G.player.x, z: G.player.z };
  spawnBarEmbers(G, at.x, at.z, left - G.barEmbers.length, 'tutorial');
  for (const e of G.barEmbers) if (!openAt(T, e.tx, e.tz)) { e.tx = e.sx; e.tz = e.sz; }
  T.emberRespawns++;
}

// dt: game time. frozen: an info card is up and the world holds still (main.js): only the clock, the card and the
// markers run
export function updateFirstRound(G, dt, frozen = false) {
  const T = G.fr;
  if (!T || T.done) return;
  T.t += dt; T.stepT += dt;
  if (!frozen) rules(G, T, dt);
  advance(G, T);
  present(G, T);
}

function rules(G, T, dt) {
  const P = G.player;
  // the safety net: oil never goes below the floor; relights cost RELIGHT_COST
  if (P.oil < OIL_FLOOR) P.oil = OIL_FLOOR;
  if (G.stats0) G.stats0.relightCost = Math.min(G.stats0.relightCost ?? RELIGHT_COST, RELIGHT_COST);
  // cut-off lights flicker toward burning out (the real timer) but never quite go out here
  const C = DATA.chain;
  for (const l of G.world.streetLamps) if (l.lit && l.gutterT > C.gutterTime - 1.5) l.gutterT = C.gutterTime - 1.5;
  for (const l of G.lamps) if (l.lit && l.gutterT > C.gutterTime - 1.5) l.gutterT = C.gutterTime - 1.5;
  // v8.17 (#37): once the Snuffer's beat has begun, the middle lamp going out is remembered, so relighting it counts
  // whenever it happens (even before the "cut" step starts)
  if (T.i >= STEP_IDS.indexOf('snuffer') && T.i <= STEP_IDS.indexOf('cut') && !lamp(G, 'C').lit) T.cSnuffed = true;
  // beat 5: the lights past the break really were cut off (shown, not required)
  if (T.id === 'cut' && !T.cutSeen && beyond(G).some((l) => l.lit && l.connected === false && (l.gutterT || 0) > 0)) { T.cutSeen = true; T.cutAt = +T.t.toFixed(2); }
  // the fixed card offer
  for (const of of P.offers || []) if (!of.fixed) { of.fixed = true; const ids = FIXED_OFFER.filter((id) => CARD[id]); if (ids.length) of.cards = ids; G.offersDirty = true; }

  // the hold-E ring (relight, save, beacon): filling, or let go half-way
  const I = P.interact, fp = I.target && ['street', 'house', 'beacon'].includes(I.target.kind) ? I.progress : 0;
  T.fill = fp > (T.lastFill || 0) + 1e-6 ? 'filling' : fp > 0.02 ? 'paused' : null; T.lastFill = fp;

  locks(G, T);
  keepBehindWalls(G, T, dt);
  keepEmbers(G, T);

  const s = STEPS[T.i];
  if (s && s.update) s.update(G, T);
  T.holdOil = !!(s && s.pinOil);   // (rules/player.js and stations.js: no refill while the low-oil lesson is up)
  if (T.holdOil && P.oil > LOW_OIL) P.oil = LOW_OIL;
}

// v8.17 (#37): the house, the beacon and the lamp that bridges the gap are locked until their step (rules/player.js offers
// no interaction for them). Holding E at one says why, now and then.
function locks(G, T) {
  const P = G.player, inp = G.lastInput;
  if (!inp || !inp.use) return;
  let line = null;
  const h = house(G), b = G.world.beacon;
  if (h.locked && h.state === 'dark' && Math.hypot(h.lanternX - P.x, h.lanternZ - P.z) < 3.2) line = T.i <= STEP_IDS.indexOf('loop') ? 'Not yet \u2014 close the loop first.' : 'Not yet \u2014 watch the middle lamp first.';
  else if (b.locked && Math.hypot(b.x - P.x, b.z - P.z) - (b.r || 0) < 3) line = 'Not yet \u2014 the beacon is the last lesson.';
  else if (G.lamps.some((l) => l.frKeep && l.lit && Math.hypot(l.x - P.x, l.z - P.z) < 2.4) && !P.interact.target) line = 'Leave this lamp: it holds the gap in your chain.';
  if (!line) return;
  if (T.t - T.lockT > 3 || line !== T.lockLine) { G.ui.toast(line, 'bad'); G.audio.denied && G.audio.denied(); T.lockHits++; }
  T.lockT = T.t; T.lockLine = line;
}

// a card moves on when continued; an action once done, after a short tick
function advance(G, T) {
  let s = STEPS[T.i], guard = 0;
  while (s && guard++ < 6) {
    if (!T.ready && !s.card && s.done(G, T)) { T.ready = true; T.readyAt = T.stepT; if (s.onDone) s.onDone(G, T); }
    if (!T.ready) break;
    if (!s.card && T.stepT - T.readyAt < DONE_TICK) break;
    T.i++;
    s = STEPS[T.i];
    if (s) { enter(G, T); if (s.update) s.update(G, T); T.holdOil = !!s.pinOil; }
  }
}

// what the player sees: the caption (G.ui.sticky) or the card (G.fr.card, drawn by ui/firstRound.js), markers, rings
function present(G, T) {
  const s = STEPS[T.i];
  if (!s) return;
  T.gauge = !!s.gauge;
  T.hud = s.hud || null;
  if (s.rings) drawRings(G, s.rings);
  if (s.link) drawLink(G);
  T.hintOn = !s.card && !T.ready && !!s.hint && T.stepT >= (s.hintAfter ?? HINT_AFTER);
  T.mark = s.mark && !(T.ready && !s.card) ? s.mark(G, T) : null;
  const cap = T.hintOn ? s.hint(G, T) : s.cap(G, T);
  if (s.card) {
    T.cap = cap;
    T.card = { id: s.id, title: s.title || '', text: cap, spot: s.spot || null, label: s.label || '', diagram: s.diagram || null, side: !s.spot && !s.diagram && !!(s.mark || s.rings), rows: s.diagram === 'levels' ? LEVEL_ROWS() : null };
    G.ui.sticky = null;
  } else {
    T.card = null;
    T.cap = T.ready ? '\u2714 ' + cap : cap;
    G.ui.sticky = T.cap;
  }
  if (T.mark) drawMark(G, T.mark);
}

// the target marker (visual only, through G.fx): an amber ring on the ground that breathes, a dashed pillar of light
// up to the target, a small chevron over it. Teal-free so it never reads as a surge or a cut.
function drawMark(G, m) {
  const fx = G.fx, t = G.time, p = 0.5 + 0.5 * Math.sin(t * 5);
  const r = m.kind === 'spot' ? 1.6 : m.kind === 'house' ? 0.9 : m.kind === 'ember' ? 0.7 : 1.2;
  fx.groundArc(m.x, m.z, r + 0.25 * p, t * 1.2, Math.PI, 0.16, 1, 0.78, 0.35, 0.65 + 0.3 * p, 18, 0.07);
  fx.groundArc(m.x, m.z, r * 1.8 + 0.4 * (1 - p), -t * 0.8, Math.PI, 0.08, 1, 0.85, 0.5, 0.35 + 0.2 * p, 22, 0.07);
  if (m.kind === 'spot') fx.groundArc(m.x, m.z, 0.5, 0, Math.PI, 0.5, 1, 0.72, 0.3, 0.75, 12, 0.07);
  const top = (m.y || 0.2) + 1.6;
  fx.dashLine(m.x, 0.1, m.z, m.x, top, m.z, 0.12, 1, 0.82, 0.45, 0.45 + 0.25 * p, 0.4, -t * 2.5, false);
  const cy = top + 0.35 + 0.15 * Math.sin(t * 3);
  fx.dashLine(m.x - 0.35, cy + 0.3, m.z, m.x, cy, m.z, 0.1, 1, 0.9, 0.6, 0.9, 50, 0, false);
  fx.dashLine(m.x + 0.35, cy + 0.3, m.z, m.x, cy, m.z, 0.1, 1, 0.9, 0.6, 0.9, 50, 0, false);
}

// v8.16 the rings step: each named lamp's ring of light traced on the ground, breathing (visual only, through G.fx)
function drawRings(G, ks) {
  const t = G.time, p = 0.5 + 0.5 * Math.sin(t * 3), R = DATA.streetLamps.dimRadius * (G.stats0 ? G.stats0.lampRadius || 1 : 1);
  for (const k of ks) {
    const l = lamp(G, k);
    if (!l.lit) continue;
    G.fx.groundArc(l.x, l.z, R, t * 0.3, Math.PI, 0.24, 1, 0.93, 0.7, 0.6 + 0.4 * p, 56, 0.1);
  }
}

// v8.17 the first link (#37): the link from lamp A to the Hearth, traced brighter with dashes running home (visual only)
function drawLink(G) {
  const k = firstLink(G), t = G.time;
  G.fx.dashLine(k.x0, 0.12, k.z0, k.x1, 0.12, k.z1, 0.3, 1, 0.86, 0.45, 0.95, 0.7, -t * 3, true);
}

// the beacon stand is done (rules/run.js finishStand): "You're ready"
export function finishFirstRound(G) {
  const T = G.fr;
  if (!T) return;
  T.done = true; T.mark = null; T.gauge = false; T.hud = null; T.card = null;
  liftWalls(T);
  T.log.push({ id: 'done', beat: BEATS, t: +T.t.toFixed(2) });
  T.id = 'done';
  G.ui.sticky = null;
  markTutorialDone(G);
  G.phase = 'frDone'; G.phaseT = 0;
  G.ui.banner('YOU\u2019RE READY', 'The city is waiting', 1e9);
}

// skipped or finished: never auto-play again; the generic first-run hints it covers are marked as seen
const COVERS = ['move', 'relight', 'beam', 'plant', 'blazing', 'house', 'beaconNear', 'tutorialDone', 'firstRoundDone'];
export function markTutorialDone(G) {
  for (const k of COVERS) G.ui.hintShown.add(k);
  G.ui.persist();
}

// QA: where the tutorial is
export function firstRoundInfo(G) {
  const T = G.fr;
  if (!T) return null;
  return { beat: T.beat, id: T.id, step: T.i, steps: STEPS.length, caption: T.cap || null, t: +T.t.toFixed(2), stepT: +T.stepT.toFixed(2),
    mark: T.mark ? { ...T.mark } : null, gauge: T.gauge, ready: !!T.ready, card: T.card ? { ...T.card } : null, paused: frPaused(G), hintOn: !!T.hintOn, continues: T.continues, cSnuffed: !!T.cSnuffed, lockHits: T.lockHits, surgeKills: T.surgeFoes ? T.surgeFoes.map((e) => (e.dead ? e.killedBy || 'gone' : null)) : null, houseLocked: !!house(G).locked, fill: T.fill || null, cutSeen: T.cutSeen, cutAt: T.cutAt ?? null, loopHeld: T.loopHeld, done: T.done, then: T.then,
    hud: T.hud || null, walls: T.walls.map((w) => ({ id: w.id, active: w.active, lift: w.lift })), wallHits: T.wallHits, emberRespawns: T.emberRespawns, beaconLocked: !!G.world.beacon.locked,
    log: T.log.map((e) => ({ ...e })),
    lamps: Object.fromEntries(ORDER.map((k) => { const l = lamp(G, k); return [k, { x: l.x, z: l.z, lit: !!l.lit, connected: !!l.connected, locked: !!l.locked, looped: !!l.looped, gutter: +(l.gutterT || 0).toFixed(2) }]; })),
    spot: { ...SPOT }, station: station(G), house: (() => { const h = house(G); return { x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, state: h.state, anchor: !!h.anchor }; })() };
}
// QA (v8.16 tests): jump straight to a step (its enter runs; the steps before it are not played)
export function firstRoundGoto(G, id) {
  const T = G.fr, k = STEP_IDS.indexOf(id);
  if (!T || T.done || k < 0) return false;
  T.i = k; T.ready = false;
  enter(G, T);
  present(G, T);
  return true;
}
