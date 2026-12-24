// The night 1 tutorial (G.tut): the taught steps in order, each with its hint text (shown through G.ui.sticky) and a
// done() check, plus what it holds back (spawns, the first surge) and the taught Snuffer cut. Driven by rules/run.js.
import { DATA } from '../core/data.js';
import { CARD, abilitySlots } from './cards.js';
import { relightCost } from './player.js';
import { flag } from '../core/flags.js';

const touch = (G) => G.input.isTouch;
const key = (G, desk, tch) => (touch(G) ? tch : desk);

// ------------------------------------------------------------------ night 1 tutorial
// Steps run in order; each has a hint (repeats until done) and a done() check. Done steps are skipped instantly.
// Reclaim order: leave the Hearth -> oil drains in the dark -> relight a lamp that touches your light (the chain) ->
// burn the first Murk -> plant a lamp to bridge a gap -> save a house -> the first surge -> the beacon.
const off = (G) => G.phase !== 'walk';
const linkedLights = (G) => G.chain.nodes.filter((n) => n.connected && (n.kind === 'street' || n.kind === 'lamp')).length;
const STEPS = [
  { id: 'leave', text: (G) => key(G, 'This is the HEARTH, the last light in the city. WASD to walk, mouse to look, Space to jump: walk out into the dark.', 'This is the HEARTH, the last light. Left thumb to walk, drag right to look, JUMP hops: walk out into the dark.'),
    done: (G) => G.player.inMurk || off(G) },
  { id: 'oil', text: () => 'Out here your oil DRAINS: watch the gauge by your lantern and the ring round your feet shrink. Oil is your health. Light only HOLDS it: the Hearth\u2019s ring refills it.',
    done: (G, T) => T.stepT > 6 || G.player.oil < G.stats0.maxOil * 0.85 || off(G) },
  { id: 'relight', text: (G) => key(G, `Hold E at a dead street lamp near the light. Relighting costs ${relightCost(G)} oil. If its ring touches the Hearth\u2019s ring it joins the CHAIN: it burns steady and stops your oil draining.`, `Hold USE at a dead street lamp near the light. Relighting costs ${relightCost(G)} oil. If its ring touches the Hearth\u2019s ring it joins the CHAIN: it burns steady and stops your oil draining.`),
    done: (G) => G.world.streetLamps.some((l) => l.lit && l.connected) || off(G) },
  { id: 'beam', text: (G) => key(G, 'Murk! Hold LEFT MOUSE to burn it with your lantern beam.', 'Murk! Hold BEAM to burn it with your lantern beam.'),
    done: (G) => G.stats.kills > 0 || off(G) },
  { id: 'ability', text: (G) => { const a = CARD[abilitySlots(G.player)[0]]; return key(G, `Your class ability: Q uses ${a.name}. ${a.text} A second ability goes on F once you pick one.`, `Your class ability: the ${a.name.toUpperCase()} button. ${a.text}`); },
    done: (G, T) => (G.player.abUsed || 0) > 0 || T.stepT > 25 || off(G) },
  { id: 'plant', text: (G) => key(G, `Some lamp posts are broken: gaps in the chain. RIGHT CLICK plants a lamp (you carry ${G.player.lamps}). Plant where the ring at your feet turns AMBER: it links to the chain.`, `Some lamp posts are broken: gaps in the chain. LAMP plants a lamp (you carry ${G.player.lamps}). Plant where the ring turns AMBER: it links to the chain.`),
    done: (G) => G.lamps.some((l) => l.connected) || G.player.lamps <= 0 || off(G) },
  { id: 'grow', text: (G) => `Push the chain out along a street: relight lamps one after another (${linkedLights(G)} of 4 linked). Each costs ${relightCost(G)} oil; lit chain only trickles oil back to half.`,
    done: (G) => linkedLights(G) >= 4 || off(G) },
  { id: 'embers', text: (G) => `Taking ground back for the first time shakes loose EMBERS: little sparks that drift into the dark. Walk into them to fill the EMBER BAR (top). A full bar deals you cards (${Math.round((G.bar ? G.bar.v : 0))} of ${G.bar ? G.bar.need : '?'}).`,
    done: (G, T) => (G.barPicks || 0) > 0 || (G.player.offers && G.player.offers.length > 0) || T.stepT > 60 || off(G) },
  { id: 'cards', text: (G) => key(G, 'Cards! Stand in connected light and press 1, 2 or 3 to take one. It lasts the whole run. YOU cards change you; TEAM cards change the street.', 'Cards! Stand in connected light and tap one to take it. It lasts the whole run.'),
    done: (G, T) => !(G.player.offers && G.player.offers.length) || T.stepT > 45 || off(G) },
  { id: 'station', text: () => 'Light HOLDS your oil but only trickles it back to half. To refill, stand inside the ring round the HEARTH: a STATION. The ring shows how much its reservoir holds.',
    done: (G, T) => (G.stats.stationRefills || 0) > 0 || T.stepT > 30 || off(G) },
  { id: 'cut', text: (G, T) => (T.cutDone ? DATA.guide.tutCut : 'A SNUFFER! It puts out the lamp whose loss cuts off the most of your chain (teal tether). Watch what happens.'),
    done: (G, T) => T.cutSkip || off(G) || (T.cutDone && G.chain.cutCount === 0 && T.stepT > 3) || T.stepT > 45 },
  { id: 'loop', text: (G) => `LOOPS PROTECT. A light with two ways home can\u2019t be cut off by one break: solid bright links are looped, thin flickering ones are a single thread. Close a loop round a block (${G.chain.looped} lights looped).`,
    done: (G, T) => G.chain.looped >= 4 || T.stepT > 30 || off(G) },
  { id: 'house', text: (G) => key(G, 'Dark windows (\u25C7 on the map): hold E at the door lantern. A saved house = +50 oil, +1 lamp, and once your chain reaches it, an ANCHOR: a second Hearth and a refill station tonight.', 'Dark windows (\u25C7 on the map): hold USE at the door lantern. A saved house = +50 oil, +1 lamp, and once your chain reaches it, an ANCHOR: a second Hearth and a refill station.'),
    done: (G) => G.stats.saved > 0 || off(G) },
  { id: 'surge', text: () => 'A SURGE is coming (teal marker at the screen edge). The lamp it will hit is ringed in teal: get there, burn them, or relight what they snuff.',
    done: (G, T) => T.surgeDone || off(G) },
  { id: 'beacon', text: (G) => key(G, 'Push your chain to the beacon (\u2737 on the map). It only fills while connected: hold E to light it, then hold its ring ~30 s. That ends the night.', 'Push your chain to the beacon (\u2737 on the map). It only fills while connected: hold USE, then hold its ring ~30 s.'),
    done: (G) => off(G) },
];
// generic first-run hints the tutorial replaces (marked shown when it finishes, so they never double up)
const TUT_COVERS = ['move', 'relight', 'beam', 'plant', 'blazing', 'house', 'beaconNear'];

export function startTutorial(G) {
  G.tut = null;
  if (G.night !== 0 || G.coop) return; // co-op never plays the taught street
  if (G.fr || flag('firstRound')) return; // v8.10: the First Round tutorial replaces it (flag firstRound)
  const want = G.testMode ? G.tutorialInTest : !G.ui.hintShown.has('tutorialDone');
  if (!want) return;
  G.tut = { i: 0, stepT: 0, t: 0, pressure: false, foeT: 0, surgeOk: false, surgeDone: false, cur: 'leave' };
}

// true while night 1's normal spawning is held back
export const tutorialHolds = (G) => !!(G.tut && !G.tut.pressure);

export function updateTutorial(G, dt, spawnFirst, spawnCutter) {
  const T = G.tut;
  if (!T || G.night !== 0) return;
  T.t += dt; T.stepT += dt;
  const H = DATA.guide.tutorialMaxHold;
  // roaming Murk wait until the player has relit, burned and planted (or tutorialMaxHold s pass)
  if (!T.pressure && ((G.stats.lampsRelit > 0 && G.stats.kills > 0 && G.stats.lampsPlanted > 0) || T.t > H)) T.pressure = true;
  let s = STEPS[T.i];
  while (s && s.done(G, T)) {
    G.ui.hintShown.add('tut:' + s.id);
    T.i++; T.stepT = 0; s = STEPS[T.i];
    // the first surge comes when it is taught
    if (s && s.id === 'surge') { T.surgeOk = true; G.surge.force(G); }
    // the taught cut: a Snuffer rises beside a middle link (the lamp whose loss cuts off the most) and snuffs it
    if (s && s.id === 'cut') {
      const mid = G.chain.nodes.filter((n) => n.connected && (n.kind === 'street' || n.kind === 'lamp') && (n.obj.cutValue || 0) > 0)
        .sort((a, b) => (b.obj.cutValue || 0) - (a.obj.cutValue || 0))[0];
      if (mid && spawnCutter) { T.cutter = spawnCutter(mid.obj); T.cutLamp = mid.obj; } else T.cutSkip = true;
    }
  }
  if (!s) { endTutorial(G); return; }
  if (s.id === 'cut' && !T.cutDone && T.cutLamp && (T.cutLamp.lit === false || (T.cutLamp.kind === 'planted' && !G.lamps.includes(T.cutLamp)))) T.cutDone = true;
  if (s.id === 'cut' && T.cutDone && !T.cutCaptioned) { T.cutCaptioned = true; G.ui.caption(DATA.guide.tutCut, 'tut:cutCaption'); }
  if (!T.surgeOk && T.t > H + 90) T.surgeOk = true;
  T.cur = s.id;
  // the first enemy only appears after the first relight; keep one around until the player has burned one
  if (s.id === 'beam' && !T.pressure) {
    const alive = G.enemies.some((e) => !e.dead);
    if (!alive) { T.foeT -= dt; if (T.foeT <= 0) { T.foeT = 4; spawnFirst(); } }
  }
  G.ui.sticky = s.text(G, T);
}

export function endTutorial(G) {
  if (!G.tut) return;
  G.tut = null; G.ui.sticky = null;
  for (const k of TUT_COVERS) G.ui.hintShown.add(k);
  G.ui.hintShown.add('tutorialDone');
  G.ui.persist();
}
