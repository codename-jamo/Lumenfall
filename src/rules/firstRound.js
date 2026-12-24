// FIRST ROUND (v8.10, flag firstRound): the scripted tutorial. One small hand-built street (an authored district fed to
// the normal world / chain / lamp / house / station / surge systems), taught ONE thing at a time: a short caption
// (G.ui.sticky), a marker on the target (drawn here through G.fx; the screen-edge arrow is ui/firstRound.js) and a
// beat that waits until the player has done it. The player cannot die here (oil floors at OIL_FLOOR).
// State: G.fr (null outside the tutorial). Driven by rules/run.js (newFirstRound, updateRun) and main.js (screens).
import { DATA } from '../core/data.js';
import { authoredDistrict } from './world.js';
import { spawnEnemy } from './enemies/index.js';
import { CARD, abilitySlots } from './cards.js';

const OIL_FLOOR = 10;        // the tutorial can't snuff you
const RELIGHT_COST = 8;      // relights are cheaper here and always affordable (the floor is above it): nobody waits for the trickle
const LOW_OIL = 20;          // beat 9 brings oil down to this (below DATA.player.lowOil: the heartbeat plays)
const FIXED_OFFER = ['wide_glass', 'fleet_boots', 'oilskin'];   // beat 8: always the same three cards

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

// ------------------------------------------------------------------ the beats
// beat: the number shown (1-11). cap: the caption (aim <= 12 words). mark: the target (world x, z, y + label) or null.
// enter(G, T): once when the step starts. done(G, T): true when it is done. hold: an info step that moves on after
// `hold` s. gauge: flash the oil gauge (view/viewmodel.js reads G.fr.gauge).
const STEPS = [
  { id: 'leave', beat: 1, gauge: true,
    cap: (G) => key(G, 'WASD to walk. Walk out into the dark.', 'Left thumb to walk. Walk out into the dark.'),
    mark: () => ({ x: 22, z: 31, y: 0.2, label: 'Into the dark', kind: 'spot' }),
    done: (G, T) => G.player.inMurk && T.stepT > 0.8 },
  { id: 'oil', beat: 1, gauge: true, hold: 3.2,
    cap: () => 'Out here your oil drains. Oil is your life.' },
  { id: 'relightA', beat: 2,
    cap: (G) => key(G, 'Hold E at the marked lamp to relight it.', 'Hold USE at the marked lamp to relight it.'),
    mark: (G) => lampMark(G, 'A', 'Relight'), done: (G) => on(G, 'A') },
  { id: 'linked', beat: 2, hold: 3, enter: (G) => G.ui.story('firstLamp'),
    cap: () => 'Linked to the chain. Its light stops the drain.' },
  { id: 'relightB', beat: 2, enter: (G) => unlock(G, 'B'),
    cap: () => 'Relight the next lamp along the street.', mark: (G) => lampMark(G, 'B', 'Relight'), done: (G) => on(G, 'B') },
  { id: 'relightC', beat: 2, enter: (G) => unlock(G, 'C'),
    cap: () => 'And the next one, round the corner.', mark: (G) => lampMark(G, 'C', 'Relight'), done: (G) => on(G, 'C') },
  { id: 'beam', beat: 3,
    enter: (G, T) => { T.k0 = G.stats.kills; T.foe = spawnEnemy(G, 'wisp', WISP_AT[0], WISP_AT[1]); },
    cap: (G) => key(G, 'A Wisp! Hold left mouse to burn it.', 'A Wisp! Hold BEAM to burn it.'),
    mark: (G, T) => { const e = liveFoe(G, T); return e ? { x: e.x, z: e.z, y: (e.y || 0) + 1.2, label: 'Burn it', kind: 'foe' } : null; },
    done: (G, T) => G.stats.kills > T.k0 || !liveFoe(G, T) },
  { id: 'ability', beat: 3, enter: (G, T) => { T.a0 = G.player.abUsed || 0; },
    cap: (G) => { const a = CARD[abilitySlots(G.player)[0]]; const n = a ? a.name : 'your ability'; return key(G, `Press Q: ${n}, your class ability.`, `Tap ${n.toUpperCase()}: your class ability.`); },
    done: (G, T) => (G.player.abUsed || 0) > T.a0 || T.stepT > 25 },
  { id: 'plant', beat: 4,
    cap: (G) => key(G, 'A broken post. Right-click to plant a lamp on the amber spot.', 'A broken post. Tap LAMP on the amber spot.'),
    mark: () => ({ x: SPOT.x, z: SPOT.z, y: 0.2, label: 'Plant here', kind: 'spot' }),
    done: (G) => planted(G).some((l) => l.connected) },
  { id: 'bridge', beat: 4, enter: (G) => unlock(G, 'E'),
    cap: () => 'It bridges the gap. Relight the lamp past it.', mark: (G) => lampMark(G, 'E', 'Relight'), done: (G) => on(G, 'E') },
  { id: 'snuffer', beat: 5, enter: (G, T) => { T.foe = scriptedSnuffer(G, lamp(G, 'C')); T.cutLamp = lamp(G, 'C'); },
    cap: () => 'A Snuffer! Watch the middle lamp.',
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit },
  { id: 'cut', beat: 5, enter: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); },
    cap: () => 'Cut off! The lamps past the gap will die. Relight it!',
    mark: (G) => lampMark(G, 'C', 'Relight'),
    done: (G, T) => T.cutSeen && on(G, 'C') && beyond(G).every((l) => l.lit && l.connected) },
  { id: 'loop', beat: 6, enter: (G) => unlock(G, 'F', 'G', 'H', 'I'),
    cap: () => 'Close a loop: relight the lamps round the block.',
    mark: (G) => { const k = ['F', 'G', 'H', 'I'].find((q) => !on(G, q)); return k ? lampMark(G, k, 'Relight') : null; },
    // closed: losing the middle lamp C would cut nothing off any more (its cutValue was 2: the planted lamp and E)
    done: (G) => ['F', 'G', 'H', 'I'].every((k) => on(G, k)) && on(G, 'C') && (lamp(G, 'C').cutValue || 0) === 0 },
  { id: 'strike', beat: 6, enter: (G, T) => { T.foe = scriptedSnuffer(G, lamp(G, 'C')); },
    cap: () => 'Another Snuffer, same lamp. Watch the chain.',
    mark: (G) => lampMark(G, 'C', 'Watch'),
    done: (G) => !lamp(G, 'C').lit },
  { id: 'loopsProtect', beat: 6, hold: 4,
    enter: (G, T) => { const e = liveFoe(G, T); if (e) vanish(G, e); T.loopHeld = true; },
    cap: () => 'Loops protect. Nothing went dark.' },
  { id: 'house', beat: 7,
    cap: (G) => key(G, 'Dark windows: hold E at the door lantern to save them.', 'Dark windows: hold USE at the door lantern to save them.'),
    mark: (G) => { const h = house(G); return { x: h.lanternX, z: h.lanternZ, y: 2.4, label: 'Save', kind: 'house' }; },
    done: (G) => house(G).state === 'saved' },
  { id: 'saved', beat: 7, hold: 3.5,
    cap: () => 'Saved: oil, a lamp, and an anchor for your chain.' },
  { id: 'embers', beat: 8,
    cap: () => 'Embers! Walk into them to fill the ember bar.',
    mark: (G) => { const P = G.player; let b = null, bd = Infinity; for (const e of G.barEmbers || []) { const d = Math.hypot(e.x - P.x, e.z - P.z); if (d < bd) { bd = d; b = e; } } return b ? { x: b.x, z: b.z, y: 1.1, label: 'Embers', kind: 'ember' } : null; },
    done: (G) => (G.player.offers || []).length > 0 || (G.barPicks || 0) > 0 },
  { id: 'card', beat: 8, enter: (G, T) => { T.p0 = G.stats.picks || 0; },
    cap: (G) => key(G, 'A full bar deals cards. Press 1, 2 or 3 to take one.', 'A full bar deals cards. Tap one to take it.'),
    done: (G, T) => (G.stats.picks || 0) > T.p0 || !(G.player.offers || []).length },
  { id: 'station', beat: 9,
    enter: (G) => { const P = G.player; if (P.oil > LOW_OIL) { P.oil = LOW_OIL; G.fx.puff(P.x, 1.2, P.z, 6, 0.8, false, 1.2); } },
    cap: () => 'Low oil: hear the heartbeat? Refill in the warm ring.',
    mark: (G) => { const s = station(G); return s ? { x: s.x, z: s.z, y: 0.2, label: 'Refill', kind: 'spot' } : null; },
    done: (G) => G.player.oil >= 70 },
  { id: 'beaconLamp', beat: 10, enter: (G) => unlock(G, 'J', 'K'),
    cap: () => 'Relight the lamp by the beacon square.', mark: (G) => lampMark(G, 'J', 'Relight'),
    done: (G) => on(G, 'J') },
  { id: 'surge', beat: 10, enter: (G, T) => { T.s0 = G.surge.count; startSurge(G); },
    cap: () => 'A surge! Burn the Wisps before they reach the teal lamp.',
    done: (G, T) => G.surge.count > T.s0 },
  { id: 'beacon', beat: 11,
    cap: (G) => (G.world.beacon.connected || on(G, 'J') || on(G, 'K') ? key(G, 'Light the beacon: hold E at its foot.', 'Light the beacon: hold USE at its foot.') : 'Relight the lamp by the beacon first.'),
    mark: (G) => { const b = G.world.beacon; return (b.connected || on(G, 'J') || on(G, 'K')) ? { x: b.x, z: b.z, y: 3.2, label: 'Light it', kind: 'beacon' } : lampMark(G, 'J', 'Relight'); },
    done: (G) => G.phase === 'stand' },
  { id: 'stand', beat: 11,
    cap: (G) => (G.world.beacon.connected ? 'Stay inside the ring until the beacon blazes.' : 'The beacon is cut off: relight the lamp beside it.'),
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
  return { i: 0, stepT: 0, t: 0, then, beat: 1, id: STEPS[0].id, log: [], cutSeen: false, loopHeld: null, gauge: false, mark: null, done: false };
}

// after startNight built the authored street: lock every lamp but the first, no embers from relights until beat 8
export function setupFirstRound(G) {
  const T = G.fr, W = G.world;
  W.steadyHearth = true;   // the Hearth never burns lower here (rules/chain.js)
  for (const l of W.streetLamps) { l.locked = true; l.barDone = true; }
  unlock(G, 'A');
  G.player.lamps = Math.max(G.player.lamps, 2);
  enter(G, T);
}

function enter(G, T) {
  const s = STEPS[T.i];
  T.stepT = 0; T.id = s.id; T.beat = s.beat;
  T.log.push({ id: s.id, beat: s.beat, t: +T.t.toFixed(2) });
  if (s.enter) s.enter(G, T);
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
  if (T.id === 'saved' && !T.barSet) { T.barSet = true; G.bar.v = 0; G.bar.need = Math.max(1, (G.barEmbers || []).length); }
  // the fixed card offer
  for (const of of P.offers || []) if (!of.fixed) { of.fixed = true; const ids = FIXED_OFFER.filter((id) => CARD[id]); if (ids.length) of.cards = ids; G.offersDirty = true; }

  let s = STEPS[T.i];
  let guard = 0;
  while (s && guard++ < 4 && (s.hold ? T.stepT >= s.hold : s.done(G, T))) {
    T.i++;
    s = STEPS[T.i];
    if (s) enter(G, T);
  }
  if (!s) return;
  T.gauge = !!s.gauge;
  T.mark = s.mark ? s.mark(G, T) : null;
  T.cap = s.cap(G, T);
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

// the beacon stand is done (rules/run.js finishStand): "You're ready"
export function finishFirstRound(G) {
  const T = G.fr;
  if (!T) return;
  T.done = true; T.mark = null; T.gauge = false;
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
    mark: T.mark ? { ...T.mark } : null, gauge: T.gauge, cutSeen: T.cutSeen, cutAt: T.cutAt ?? null, loopHeld: T.loopHeld, done: T.done, then: T.then,
    log: T.log.map((e) => ({ ...e })),
    lamps: Object.fromEntries(ORDER.map((k) => { const l = lamp(G, k); return [k, { x: l.x, z: l.z, lit: !!l.lit, connected: !!l.connected, locked: !!l.locked, looped: !!l.looped, gutter: +(l.gutterT || 0).toFixed(2) }]; })),
    spot: { ...SPOT }, station: station(G), house: (() => { const h = house(G); return { x: h.x, z: h.z, lanternX: h.lanternX, lanternZ: h.lanternZ, state: h.state, anchor: !!h.anchor }; })() };
}
