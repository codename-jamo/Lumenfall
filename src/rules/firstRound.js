// FIRST ROUND (v8.10, flag firstRound): the scripted tutorial. One small hand-built street (an authored district fed to
// the normal world / chain / lamp / house / station / surge systems), taught ONE thing at a time: a short caption
// (G.ui.sticky), a marker on the target (drawn here through G.fx; the screen-edge arrow is ui/firstRound.js) and a
// beat that waits until the player has done it. The player cannot die here (oil floors at OIL_FLOOR).
// State: G.fr (null outside the tutorial). Driven by rules/run.js (newFirstRound, updateRun) and main.js (screens).
import { DATA } from '../core/data.js';
import { authoredDistrict } from './world.js';
import { spawnEnemy } from './enemies/index.js';
import { CARD, abilitySlots } from './cards.js';
import { segmentBlocked } from './light.js';
import { spawnBarEmbers } from './bar.js';

const OIL_FLOOR = 10;        // the tutorial can't snuff you
const RELIGHT_COST = 8;      // relights are cheaper here and always affordable (the floor is above it): nobody waits for the trickle
const LOW_OIL = 20;          // beat 9 brings oil down to this (below DATA.player.lowOil: the heartbeat plays)
const FIXED_OFFER = ['wide_glass', 'fleet_boots', 'oilskin'];   // beat 8: always the same three cards
// v8.14 (feedback #24, #26: "the dialog goes by too fast"): a caption stays up at least long enough to read it, even when
// the player has already done what it asks (a done step shows a tick until then)
const READ_MIN = 2.5, READ_BASE = 1.2, READ_PER_WORD = 0.3;
export const readTime = (txt) => Math.max(READ_MIN, READ_BASE + READ_PER_WORD * String(txt || '').split(/\s+/).filter(Boolean).length);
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
// beat 3: the first Wisp (#24: "the wisp died, I didn't even flash my light"): when the light burns it, say so
const burning = (G, e) => !!(e && e.burnT > G.time - 0.4);

// ------------------------------------------------------------------ the beats
// beat: the number shown (1-11). cap: the caption (aim <= 12 words). mark: the target (world x, z, y + label) or null.
// enter(G, T): once when the step starts. done(G, T): true when it is done. hold: an info step that moves on after
// `hold` s. gauge: flash the oil gauge (view/viewmodel.js reads G.fr.gauge).
const STEPS = [
  // v8.16 (#35, #36: "explain the objective"): what a night is for, with the minimap lit up
  { id: 'goal', beat: 1, hold: 2.5, hud: 'minimap',
    cap: () => 'Your work tonight: link lamps from the Hearth to the beacon \u2737 on your map, then light it.' },
  { id: 'leave', beat: 1, gauge: true,
    cap: (G) => key(G, 'WASD to walk. Walk out into the dark.', 'Left thumb to walk. Walk out into the dark.'),
    mark: () => ({ x: 22, z: 31, y: 0.2, label: 'Into the dark', kind: 'spot' }),
    done: (G, T) => G.player.inMurk && T.stepT > 0.8 },
  { id: 'oil', beat: 1, gauge: true, hold: 3.2,
    cap: () => 'Out here your oil drains. Oil is your life.' },
  { id: 'relightA', beat: 2,
    cap: (G, T) => holdCap(G, T, key(G, 'Lamps burn your oil. Stand at the marked lamp and hold E.', 'Lamps burn your oil. Stand at the marked lamp and hold USE.'),
      key(G, 'Keep holding E: your oil pours in as the ring fills.', 'Keep holding USE: your oil pours in as the ring fills.'),
      key(G, 'Not yet! Hold E until the ring is full.', 'Not yet! Hold USE until the ring is full.')),
    mark: (G, T) => lampMark(G, 'A', T.fill ? 'Filling' : 'Hold E here'), done: (G) => on(G, 'A') },
  { id: 'linked', beat: 2, hold: 3, enter: (G) => G.ui.story('firstLamp'),
    cap: () => 'Linked to the chain. Its light stops the drain.' },
  { id: 'district', beat: 2, hold: 2.5, hud: 'houses',
    cap: () => 'Top right: how much of the district your light has reclaimed.' },
  { id: 'relightB', beat: 2, enter: (G) => unlock(G, 'B'),
    cap: () => 'Relight the next lamp along the street.', mark: (G) => lampMark(G, 'B', 'Relight'), done: (G) => on(G, 'B') },
  { id: 'relightC', beat: 2, enter: (G) => unlock(G, 'C'),
    cap: () => 'And the next one, round the corner.', mark: (G) => lampMark(G, 'C', 'Relight'), done: (G) => on(G, 'C') },
  // v8.16 (#35, #36: "explain how linking the posts works", "the rings of light"): the rings drawn on the ground
  { id: 'rings', beat: 2, hold: 2.5, rings: ['A', 'B', 'C'],
    cap: () => 'Every light has a ring. Where rings touch, lamps link: the gold lines.' },
  { id: 'beam', beat: 3,
    enter: (G, T) => { T.k0 = G.stats.kills; T.foe = spawnEnemy(G, 'wisp', WISP_AT[0], WISP_AT[1]); },
    cap: (G, T) => (burning(G, liveFoe(G, T)) ? 'It\u2019s burning in the lamp\u2019s light! Finish it off.' : key(G, 'A Wisp! Hold left mouse to burn it.', 'A Wisp! Hold BEAM to burn it.')),
    mark: (G, T) => { const e = liveFoe(G, T); return e ? { x: e.x, z: e.z, y: (e.y || 0) + 1.2, label: burning(G, e) ? 'Burning in the light' : 'Burn it', kind: 'foe' } : null; },
    done: (G, T) => G.stats.kills > T.k0 || !liveFoe(G, T) },
  { id: 'lightBurns', beat: 3, hold: 3.5,
    cap: (G, T) => (T.burned ? 'The lamp\u2019s light burned it! Where lamp and lantern cores meet it\u2019s Blazing: the Murk burns.'
      : 'Lamplight burns the Murk too: where it meets your lantern\u2019s core it\u2019s Blazing.') },
  // v8.16 (#36: "explain the different levels of light"): DATA.guide.tiers in two lines
  { id: 'levels', beat: 3, hold: 2.5, rings: ['C'],
    cap: () => 'Light has levels: Dim at a ring\u2019s faint edge, Lit inside it, Blazing where cores overlap.' },
  { id: 'levelsOil', beat: 3, hold: 2.5, hud: 'chip',
    cap: () => 'In the dark your oil drains. Dim holds it. Lit refills it to half.' },
  { id: 'ability', beat: 3, hud: 'abil', enter: (G, T) => { T.a0 = G.player.abUsed || 0; },
    cap: (G) => { const a = CARD[abilitySlots(G.player)[0]]; const n = a ? a.name : 'your ability'; return key(G, `Press Q: ${n}, your class ability.`, `Tap ${n.toUpperCase()}: your class ability.`); },
    done: (G, T) => (G.player.abUsed || 0) > T.a0 || T.stepT > 25 },
  { id: 'plant', beat: 4, hud: 'lamps',
    cap: (G) => key(G, 'A broken post. Right-click to plant a lamp on the amber spot.', 'A broken post. Tap LAMP on the amber spot.'),
    mark: () => ({ x: SPOT.x, z: SPOT.z, y: 0.2, label: 'Plant here', kind: 'spot' }),
    done: (G) => planted(G).some((l) => l.connected) },
  { id: 'bridge', beat: 4, enter: (G) => unlock(G, 'E'),
    cap: () => 'Its ring bridges the gap. Relight the lamp past it.', mark: (G) => lampMark(G, 'E', 'Relight'), done: (G) => on(G, 'E') },
  // v8.16 (#35: "it doesn't explain how to get more lamps to put down")
  { id: 'lampsMore', beat: 4, hold: 2.5, hud: 'lamps',
    cap: (G) => key(G, 'More lamps: hold E on one of yours to take it back. Saved houses give one too.', 'More lamps: hold USE on one of yours to take it back. Saved houses give one too.') },
  { id: 'snuffer', beat: 5, enter: (G, T) => { T.foe = null; T.cutLamp = lamp(G, 'C'); },
    update: (G, T) => stageSnuffer(G, T, 'C'),
    cap: (G, T) => snufferCap(G, T, 'Something stirs by the middle lamp. Turn and watch it.', 'A Snuffer! It creeps to a lamp and snuffs it out.'),
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit, onDone: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); } },
  { id: 'cut', beat: 5, enter: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); },
    cap: () => 'Cut off! The lamps past the gap will die. Relight it!',
    mark: (G) => lampMark(G, 'C', 'Relight'),
    done: (G, T) => T.cutSeen && on(G, 'C') && beyond(G).every((l) => l.lit && l.connected) },
  { id: 'loop', beat: 6, enter: (G) => unlock(G, 'F', 'G', 'H', 'I'),
    cap: () => 'Close a loop: relight the lamps round the block.',
    mark: (G) => { const k = ['F', 'G', 'H', 'I'].find((q) => !on(G, q)); return k ? lampMark(G, k, 'Relight') : null; },
    // closed: losing the middle lamp C would cut nothing off any more (its cutValue was 2: the planted lamp and E)
    done: (G) => ['F', 'G', 'H', 'I'].every((k) => on(G, k)) && on(G, 'C') && (lamp(G, 'C').cutValue || 0) === 0 },
  { id: 'strike', beat: 6, enter: (G, T) => { T.foe = null; },
    update: (G, T) => stageSnuffer(G, T, 'C'),
    cap: (G, T) => snufferCap(G, T, 'Another Snuffer stirs. Go back and watch the middle lamp.', 'Another Snuffer, same lamp. Watch the chain.'),
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit, onDone: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); } },
  { id: 'loopsProtect', beat: 6, hold: 4,
    enter: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); T.loopHeld = true; },
    cap: () => 'Loops protect. Nothing went dark.' },
  { id: 'house', beat: 7,
    cap: (G, T) => holdCap(G, T, key(G, 'Dark windows: hold E at the door lantern to save them.', 'Dark windows: hold USE at the door lantern to save them.'),
      'Keep holding: the ring fills, then the house lights.', key(G, 'Not yet! Hold E until the ring is full.', 'Not yet! Hold USE until the ring is full.')),
    mark: (G) => { const h = house(G); return { x: h.lanternX, z: h.lanternZ, y: 2.4, label: 'Save', kind: 'house' }; },
    done: (G) => house(G).state === 'saved' },
  { id: 'saved', beat: 7, hold: 3.5,
    cap: () => 'Saved: oil, a lamp, and an anchor for your chain.' },
  { id: 'embers', beat: 8, hud: 'emberbar',
    cap: () => 'Embers! Walk into them to fill the ember bar.',
    mark: (G) => { const P = G.player; let b = null, bd = Infinity; for (const e of G.barEmbers || []) { const d = Math.hypot(e.x - P.x, e.z - P.z); if (d < bd) { bd = d; b = e; } } return b ? { x: b.x, z: b.z, y: 1.1, label: 'Embers', kind: 'ember' } : null; },
    done: (G) => (G.player.offers || []).length > 0 || (G.barPicks || 0) > 0 },
  { id: 'card', beat: 8, enter: (G, T) => { T.p0 = G.stats.picks || 0; },
    cap: (G) => key(G, 'A full bar deals cards. Press 1, 2 or 3 to take one.', 'A full bar deals cards. Tap one to take it.'),
    done: (G, T) => (G.stats.picks || 0) > T.p0 || !(G.player.offers || []).length },
  // v8.14 (#24: "there was no dying in the tutorial"): what 0 oil means, with the oil held low so the heartbeat plays
  { id: 'lowOil', beat: 9, gauge: true, hold: 3.5, pinOil: true,
    enter: (G) => { const P = G.player; if (P.oil > LOW_OIL) { P.oil = LOW_OIL; G.fx.puff(P.x, 1.2, P.z, 6, 0.8, false, 1.2); } },
    cap: () => 'Low oil: hear the heartbeat? At 0 oil your lantern gutters out.' },
  { id: 'down', beat: 9, gauge: true, hold: 4, pinOil: true,
    cap: () => 'Alone, that ends the run. In co-op you go down: crawl into lamplight, or a friend holds E.' },
  { id: 'station', beat: 9,
    cap: () => 'Refill in the warm ring by the saved house.',
    mark: (G) => { const s = station(G); return s ? { x: s.x, z: s.z, y: 0.2, label: 'Refill', kind: 'spot' } : null; },
    done: (G) => G.player.oil >= 70 },
  { id: 'beaconLamp', beat: 10, enter: (G) => unlock(G, 'J', 'K'),
    cap: () => 'Relight the lamp by the beacon square.', mark: (G) => lampMark(G, 'J', 'Relight'),
    done: (G) => on(G, 'J') },
  { id: 'surge', beat: 10, enter: (G, T) => { T.s0 = G.surge.count; startSurge(G); },
    cap: () => 'A surge! Burn the Wisps before they reach the teal lamp.',
    done: (G, T) => G.surge.count > T.s0 },
  { id: 'beacon', beat: 11, enter: (G) => { G.world.beacon.locked = false; },
    cap: (G) => (G.world.beacon.connected || on(G, 'J') || on(G, 'K') ? key(G, 'Light the beacon: hold E at its foot.', 'Light the beacon: hold USE at its foot.') : 'Relight the lamp by the beacon first.'),
    mark: (G) => { const b = G.world.beacon; return (b.connected || on(G, 'J') || on(G, 'K')) ? { x: b.x, z: b.z, y: 3.2, label: 'Light it', kind: 'beacon' } : lampMark(G, 'J', 'Relight'); },
    done: (G) => G.phase === 'stand' },
  { id: 'stand', beat: 11,
    cap: (G) => (G.world.beacon.connected ? 'Stay inside the ring until the beacon blazes: that brings dawn.' : 'The beacon is cut off: relight the lamp beside it.'),
    mark: (G) => (G.world.beacon.connected ? null : lampMark(G, 'J', 'Relight')),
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

// ------------------------------------------------------------------ lifecycle
// then: where the player goes after it ('run' = night 1 of a fresh run, 'title' = back to the title)
export function makeFirstRound(then = 'run') {
  return { i: 0, stepT: 0, t: 0, then, beat: 1, id: STEPS[0].id, log: [], cutSeen: false, loopHeld: null, gauge: false, mark: null, done: false,
    walls: WALLS.map((w) => ({ ...w, len: Math.hypot(w.x1 - w.x0, w.z1 - w.z0), active: true })), wallHits: 0, wallT: -1e9, emberRespawns: 0, hud: null };
}

// after startNight built the authored street: lock every lamp but the first, no embers from relights until beat 8
export function setupFirstRound(G) {
  const T = G.fr, W = G.world;
  W.steadyHearth = true;   // the Hearth never burns lower here (rules/chain.js)
  for (const l of W.streetLamps) { l.locked = true; l.barDone = true; }
  W.beacon.locked = true;   // v8.16 (#35: "was able to light the beacon before done with the tutorial"): until its step
  unlock(G, 'A');
  G.player.lamps = Math.max(G.player.lamps, 2);
  enter(G, T);
}

function enter(G, T) {
  const s = STEPS[T.i];
  T.stepT = 0; T.id = s.id; T.beat = s.beat; T.ready = false; T.fill = null; T.lastFill = 0;
  T.log.push({ id: s.id, beat: s.beat, t: +T.t.toFixed(2) });
  if (s.enter) s.enter(G, T);
  liftWalls(T);
  T.readT = readTime(s.cap(G, T));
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

export function updateFirstRound(G, dt) {
  const T = G.fr;
  if (!T || T.done) return;
  T.t += dt; T.stepT += dt;
  const P = G.player;
  // the safety net: oil never goes below the floor; relights cost RELIGHT_COST
  if (P.oil < OIL_FLOOR) P.oil = OIL_FLOOR;
  if (G.stats0) G.stats0.relightCost = Math.min(G.stats0.relightCost ?? RELIGHT_COST, RELIGHT_COST);
  // cut-off lights flicker toward burning out (the real timer) but never quite go out here
  const C = DATA.chain;
  for (const l of G.world.streetLamps) if (l.lit && l.gutterT > C.gutterTime - 1.5) l.gutterT = C.gutterTime - 1.5;
  for (const l of G.lamps) if (l.lit && l.gutterT > C.gutterTime - 1.5) l.gutterT = C.gutterTime - 1.5;
  // out of lamps before the plant beat is done: the tutorial hands one back
  if (T.id === 'plant' && P.lamps <= 0 && !planted(G).some((l) => l.connected)) { P.lamps = 1; G.ui.toast('Here is another lamp: plant it on the amber spot', 'good'); }
  // beat 5: the lights past the break really were cut off
  if (T.id === 'cut' && !T.cutSeen && beyond(G).some((l) => l.lit && l.connected === false && (l.gutterT || 0) > 0)) { T.cutSeen = true; T.cutAt = +T.t.toFixed(2); }
  // beat 6: the loop has to hold through the whole caption
  if (T.id === 'loopsProtect' && T.stepT > 0.4 && !beyond(G).every((l) => l.lit && l.connected)) T.loopHeld = false;
  // beat 7 -> 8: the saved house's embers fill the bar exactly (and no sooner)
  // (v8.16: if they were all picked up already, keepEmbers lays fresh ones in the ember step)
  if (T.id === 'saved' && !T.barSet) { T.barSet = true; G.bar.v = 0; G.bar.need = Math.max(DATA.bar.embers.house, (G.barEmbers || []).length); }
  // the fixed card offer
  for (const of of P.offers || []) if (!of.fixed) { of.fixed = true; const ids = FIXED_OFFER.filter((id) => CARD[id]); if (ids.length) of.cards = ids; G.offersDirty = true; }

  // the hold-E ring (relight, save, beacon): filling, or let go half-way
  const I = P.interact, fp = I.target && ['street', 'house', 'beacon'].includes(I.target.kind) ? I.progress : 0;
  T.fill = fp > (T.lastFill || 0) + 1e-6 ? 'filling' : fp > 0.02 ? 'paused' : null; T.lastFill = fp;
  // beat 3: did the light burn the Wisp?
  if (T.id === 'beam') { const e = T.foe; if (e && (e.burnT || e.killedBy === 'burn' || e.killedBy === 'burst')) T.burned = true; }

  keepBehindWalls(G, T, dt);
  keepEmbers(G, T);

  let s = STEPS[T.i];
  if (s && s.update) s.update(G, T);
  T.holdOil = !!(s && s.pinOil);   // (rules/player.js and stations.js: no refill while the low-oil lesson is up)
  if (T.holdOil && P.oil > LOW_OIL) P.oil = LOW_OIL;
  let guard = 0;
  // a step is done once (T.ready latches: onDone runs then), and moves on only after its caption had time to be read
  while (s && guard++ < 4) {
    if (!T.ready && (s.hold ? T.stepT >= s.hold : s.done(G, T))) { T.ready = true; if (s.onDone) s.onDone(G, T); }
    if (!T.ready || T.stepT < T.readT) break;
    T.i++;
    s = STEPS[T.i];
    if (s) { enter(G, T); if (s.update) s.update(G, T); T.holdOil = !!s.pinOil; }
  }
  if (!s) return;
  T.gauge = !!s.gauge;
  T.hud = s.hud || null;
  if (s.rings) drawRings(G, s.rings);
  T.mark = s.mark && !(T.ready && !s.hold) ? s.mark(G, T) : null;
  T.cap = s.cap(G, T);
  if (T.ready && !s.hold) T.cap = '\u2714 ' + T.cap;
  G.ui.sticky = T.cap;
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

// the beacon stand is done (rules/run.js finishStand): "You're ready"
export function finishFirstRound(G) {
  const T = G.fr;
  if (!T) return;
  T.done = true; T.mark = null; T.gauge = false; T.hud = null;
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
    mark: T.mark ? { ...T.mark } : null, gauge: T.gauge, ready: !!T.ready, readT: +(T.readT || 0).toFixed(2), burned: !!T.burned, fill: T.fill || null, cutSeen: T.cutSeen, cutAt: T.cutAt ?? null, loopHeld: T.loopHeld, done: T.done, then: T.then,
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
  return true;
}
