// Onboarding and explanations (v4 "clarity" pass, from playtest feedback: "I had no idea what was going on").
//  - Night 1 taught district: one step at a time, each step's hint stays up until it is done (G.tut)
//  - Captions the first time you stand in each band, step onto the Murk's ground, see a link cut, a surge, reclaimed ground; the live light chip
//  - One-off oil and overheat explanations
//  - Card "now -> after" lines from the real stats, the dawn "why this many cards" line
//  - Pause-screen field guide, and the "Send feedback" GitHub issue link
// All player-facing words live in DATA.guide (src/data.js).
import { DATA, VERSION } from '../core/data.js';
import { levelAt, DIM, LIT, BLAZING } from '../rules/light.js';
import { CARD, lv, abilitySlots } from '../rules/cards.js';
import { relightCost } from '../rules/player.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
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

// ------------------------------------------------------------------ captions + chip
// the band under your feet (own glow + beam included; alone they are only Lit)
export function feetState(G) { const P = G.player; return levelAt(G, P.x, P.z); }

// The live chip answers two questions: is my oil refilling or draining (arrow + tint), and is this a burst zone
// (Blazing: beam x3, kills burst)? The Dim/Lit names live in the pause field guide.
export function chipInfo(G, st) {
  const C = DATA.guide.chip, P = G.player, cl = P.connLevel || 0, r = P.oilRate || 0;
  const burst = st === BLAZING || cl === BLAZING;
  if (G.phase === 'boss' || G.phase === 'bossIntro') {
    if (r <= 0.05) return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: C.boss, burst };
  }
  if (P.oil >= G.stats0.maxOil - 0.01 && r > -0.05) return { cls: 'full', arrow: '\u25CF', word: 'Full', line: P.station ? C.station : C.full, burst };
  if (r > 0.05) return { cls: 'up', arrow: '\u25B2', word: 'Refilling', line: P.station ? C.station : cl === BLAZING ? C.upFast : C.up, burst };
  if (r < -0.05) return P.inCut ? { cls: 'cut', arrow: '\u25BC', word: 'Draining', line: C.cut, burst } : { cls: 'down', arrow: '\u25BC', word: 'Draining', line: C.down, burst };
  if (P.stationDry) return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: C.dry, burst };
  return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: cl >= LIT && P.atCap ? C.cap : C.hold, burst };
}

export function updateGuide(G, dt) {
  const P = G.player, ui = G.ui, Gd = DATA.guide;
  if (!G.world || !P.alive) return;
  const st = feetState(G);
  G.feet = st;
  const cl = P.connLevel || 0;
  // first time in each state: one caption, shown for a moment while you stand in it
  const capKey = cl === BLAZING || st === BLAZING ? 'blazing' : cl === LIT ? 'lit' : P.inMurk && !P.inCut ? 'murk' : null;
  G.capT = G.capKey === capKey ? (G.capT || 0) + dt : 0; G.capKey = capKey;
  // in the taught night the first lessons come first
  const wait = G.tut && ((capKey === 'lit' && G.tut.i < 3) || (capKey === 'murk' && G.tut.i < 2));
  if (capKey && G.capT > (capKey === 'lit' ? 1.2 : 0.5) && !wait) {
    ui.caption(Gd.captions[capKey], 'cap:' + capKey);
  }
  const dimFoe = G.enemies.some((e) => !e.dead && e.lvl === DIM && e.rise > 0.5 && Math.hypot(e.x - P.x, e.z - P.z) < P.glowR + 0.2);
  if ((dimFoe || (cl === DIM && !G.tut)) && !ui.hintShown.has('cap:dim')) ui.caption(Gd.captions.dim, 'cap:dim');
  if (P.oil < G.stats0.maxOil * 0.6 && !(G.tut && G.tut.i < 3)) ui.caption(DATA.hints.hurt, 'hurt');
  if (P.station && !(G.tut && G.tut.cur !== 'station' && G.tut.i < 4)) ui.caption(Gd.captions.station, 'cap:station');
  if (P.stationDry) ui.caption(DATA.hints.stationDry, 'cap:stationDry');
  for (const e of G.enemies) {
    if (e.dead || e.rise < 0.5) continue;
    const k = 'met:' + e.type;
    if (!ui.hintShown.has(k) && Math.hypot(e.x - P.x, e.z - P.z) < 16) { ui.hintShown.add(k); ui.persist(); }
  }
}

// ------------------------------------------------------------------ cards
const r1 = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1));
const fmt = {
  m: (x) => `${r1(x)} m`, s: (x) => `${r1(x)} s`, n: (x) => r1(x), ps: (x) => `${r1(x)}/s`, pct: (x) => `${Math.round(x * 100)}%`, ms: (x) => `${r1(x)} m/s`,
};
// stat -> [label, value(stats), format]. value() turns raw multipliers into numbers a player can feel.
const LT = DATA.lamps.types;
const STAT_LINES = {
  glowMaxRadius: ['Ring at full oil', (s) => s.glowMaxRadius, fmt.m],
  beamDps: ['Beam damage', (s) => s.beamDps, fmt.ps],
  beamHeat: ['Beam time before overheat', (s) => 1 / s.beamHeat, fmt.s],
  beamRange: ['Beam reach', (s) => s.beamRange, fmt.m],
  beamPush: ['Beam shove', (s) => s.beamPush, fmt.ms],
  beamSlow: ['Seared Murk move at', (s) => s.beamSlow, fmt.pct],
  burstRadius: ['Blazing burst size', (s) => s.burstRadius, fmt.m],
  burstDamage: ['Blazing burst damage', (s) => s.burstDamage, fmt.n],
  maxOil: ['Max oil', (s) => s.maxOil, fmt.n],
  maxLamps: ['Lamp charges', (s) => s.maxLamps, fmt.n],
  lampRadius: ['Lamp light radius', (s) => LT.lamp.litRadius * s.lampRadius, fmt.m],
  oilDrainDark: ['Oil drain in the dark', (s) => s.oilDrainDark, fmt.ps],
  houseLamps: ['Lamps per saved house', (s) => DATA.houses.lampCharges + s.houseLamps, fmt.n],
  houseRadius: ['Saved-house light', (s) => DATA.houses.lightLitRadius * s.houseRadius, fmt.m],
  interactSpeed: ['Saving a house takes', (s) => DATA.houses.holdTime / s.interactSpeed, fmt.s],
  sprintSpeed: ['Sprint speed', (s) => s.sprintSpeed, fmt.ms],
};
export const LAMP_LINES = {
  hearth: 'Keeper lamp: its Lit core trickles oil back into you past half.',
  long: 'Lamplighter lamp: a wider ring that links from further away.',
  lamp: 'Plain lamp: a pool of light. Murk in it take +25% damage.',
  arc: `Zaps the nearest Murk within ${LT.arc.zapRange} m every ${LT.arc.zapEvery} s (${LT.arc.zapDamage} damage).`,
  bell: `Rings every ${LT.bell.ringEvery} s and pulls Murk within ${LT.bell.lureRange} m into its light.`,
  furnace: `Burns the ground: Murk in its ring take ${LT.furnace.burnDps} fire damage per second.`,
  mirror: `Beam it and it splits your beam onto the ${LT.mirror.reflectTargets} nearest Murk within ${LT.mirror.reflectRange} m.`,
  spring: `${DATA.classes.tinkerer.name} lamp: when Murk step into its Lit ring, a steam puff shoves them out (no damage).`,
  tripwire: `A wire runs to your nearest lamp within ${LT.tripwire.wireRange} m: Murk that cross it are stunned for ${LT.tripwire.stun} s and hurt.`,
};
export const KIND_LABEL = { ability: 'Ability', passive: 'Passive', lamp: 'Lamp' };
export const TAG_LABEL = { you: 'YOU', team: 'TEAM' };
const KEY_LABEL = {
  amount: ['Oil poured', ''], cd: ['Cooldown', ' s'], extra: ['Extra time', ' s'], pool: ['Ring holds', ' oil'], cost: ['Costs', ' oil'],
  rate: ['Refill', ' /s'], soloCap: ['Refills up to', '%'], hold: ['Stations hold', '\u00D7'], recover: ['Stations recover', '\u00D7'],
  oil: ['Oil', ''], revive: ['Revive cost', '\u00D7'], radius: ['Radius', ''], lamps: ['Lamps', ''], cap: ['Trickles up to', '%'],
  range: ['Range', ' m'], time: ['Lasts', ' s'], link: ['Links further', ' m'], dmg: ['Damage', ''], mult: ['Beam', '\u00D7'],
  speed: ['Relight speed', '\u00D7'], ring: ['Ring', '\u00D7'], size: ['Burst', '\u00D7'], longer: ['Beam runs', '\u00D7 longer'],
  dps: ['Burn', ' /s'], level: ['Sight level', ''], every: ['Zaps every', ' s'], targets: ['Targets', ''],
  pin: ['Pins for', ' s'], max: ['Traps out', ''], push: ['Shoves', ' m'], puff: ['Puffs every', ' s'], slow: ['Snuffing takes', '\u00D7 longer'],
  bonus: ['Damage taken', '\u00D7'], warn: ['Surge warning', ' s earlier'], traps: ['Traps out', ''], cdcut: ['Trap/decoy cooldown', '\u00D7'],
  holds: ['Holds out', ' s'], sprint: ['Sprint', '\u00D7'], oilmax: ['Max oil', ''], cone: ['Beam width', '\u00D7'],
};
const PCT = new Set(['soloCap', 'cap']), PLUS = new Set(['link', 'extra', 'oil', 'lamps', 'warn', 'traps', 'oilmax']);
const fmtK = (k, v) => { if (v === null || v === undefined) return '\u2014'; const L = KEY_LABEL[k] || [k, '']; return PCT.has(k) ? Math.round(v * 100) + L[1] : (PLUS.has(k) ? '+' : '') + (Math.round(v * 100) / 100) + L[1]; };
// "now -> after" lines for taking card c (level l -> l+1). P: the player it is offered to.
export function cardDelta(G, c, P = G.player) {
  const l = lv(P, c.id), out = [];
  const sw = c.kind === 'ability' && !c.start && l === 0 ? abilitySlots(P)[1] : null;
  if (sw && sw !== c.id) out.push(`Replaces ${CARD[sw].name} (keeps its level)`);
  if (c.kind === 'lamp' && !c.base && l === 0) out.push(`New lamp: ${LT[c.lamp].name}. R switches lamps.`);
  const nl = sw ? Math.max(1, lv(P, sw)) : l + 1;
  for (const k of Object.keys(c.L || {})) {
    const L = KEY_LABEL[k] || [k, ''];
    out.push(`${L[0]} ${fmtK(k, l ? c.L[k][l - 1] : null)} \u2192 ${fmtK(k, c.L[k][Math.min(3, nl) - 1])}`);
  }
  if (nl === 3 && c.twist) out.push(c.twist);
  return out;
}

export function draftWhy(G, n) {
  const D = DATA.dawn, ns = G.nightStats, H = ns.houses;
  const need = (share) => Math.max(1, Math.ceil(share * H - 1e-9));
  let line = `You saved ${ns.saved} of ${H} household${H === 1 ? '' : 's'}: ${n} card${n === 1 ? '' : 's'} to choose from.`;
  const n3 = need(D.thirdChoiceAtSavedShare), n4 = need(D.fourthChoiceAtSavedShare);
  if (ns.saved < n3) line += ` Save ${n3} for a 3rd card, ${n4} for a 4th.`;
  else if (ns.saved < n4) line += ` Save ${n4} for a 4th.`;
  else if (ns.saved < H) line += ' Save every house for a guaranteed rare card.';
  else line += ' Every house saved: a rare card is guaranteed.';
  return line + ' Cards last the whole run.';
}

// ------------------------------------------------------------------ pause field guide
const SW = { dark: DATA.palette.dark1, dim: DATA.palette.dim, lit: DATA.palette.lit, blazing: DATA.palette.blazing };
export function renderFieldGuide(G) {
  const Gd = DATA.guide, shown = G.ui.hintShown;
  const tiers = [['dark', 'Dark'], ['dim', 'Dim'], ['lit', 'Lit'], ['blazing', 'Blazing']]
    .map(([k, n]) => `<div class="fg-row"><i class="sw" style="background:${SW[k]}"></i><b>${n}</b><span>${esc(Gd.tiers[k])}</span></div>`).join('');
  const chain = Gd.chainRules.map(([n, t]) => `<div class="fg-row"><b>${esc(n)}</b><span>${esc(t)}</span></div>`).join('');
  const foes = Object.entries(Gd.enemies).map(([k, [n, t]]) => {
    const met = shown.has('met:' + k);
    return `<div class="fg-row${met ? '' : ' unk'}"><b>${met ? n : '???'}</b><span>${met ? esc(t) : 'Not met yet.'}</span></div>`;
  }).join('');
  const lamps = G.unlockedLamps.map((k) => `<div class="fg-row"><b>${esc(LT[k].name)}${G.player.lampType === k && G.unlockedLamps.length > 1 ? ' \u25C0' : ''}</b><span>${esc(LAMP_LINES[k])}</span></div>`).join('');
  const ctl = touch(G)
    ? 'Left thumb walk \u00B7 drag right side look \u00B7 BEAM burn \u00B7 LAMP plant \u00B7 USE relight / save / pick up \u00B7 the two round buttons are your abilities \u00B7 JUMP hops \u00B7 tap a card to take it \u00B7 TYPE switch lamp'
    : 'WASD walk \u00B7 mouse look \u00B7 Shift sprint \u00B7 Space jump \u00B7 LMB beam \u00B7 RMB plant lamp \u00B7 Q / F abilities (mouse side buttons too) \u00B7 hold E relight / save / pick up your lamp \u00B7 1 2 3 take a card (in light) \u00B7 R/wheel switch lamp \u00B7 Tab team (co-op) \u00B7 M map \u00B7 H hide hints';
  const pct = G.chain ? Math.round(G.chain.reclaimed * 100) : 0;
  $('fieldguide').innerHTML =
    `<div class="fg-col fg-map"><div class="fg-h caps">The district \u00B7 ${pct}% reclaimed</div><canvas id="bigmap" width="360" height="360"></canvas>` +
    `<div class="fg-note">${esc(Gd.goal)}</div></div>` +
    `<div class="fg-col"><div class="fg-h caps">The chain of light</div>${chain}<div class="fg-h caps">Light</div>${tiers}<div class="fg-note">${esc(Gd.blazingRule)}</div></div>` +
    `<div class="fg-col"><div class="fg-note">${esc(Gd.houses)}</div>` +
    `<div class="fg-h caps">Murk</div>${foes}<div class="fg-h caps">Your lamps (${G.player.lamps} left)</div>${lamps}</div>` +
    `<div class="fg-ctl">${esc(ctl)}</div>`;
  if (G.ui.drawMap) G.ui.drawMap($('bigmap'), true);
}

// ------------------------------------------------------------------ feedback link (mirrors Unity FeedbackLink.cs)
export const FEEDBACK_URL = 'https://github.com/codename-jamo/Lumenfall/issues/new';
const GATES = [
  'Solo, 10 minutes: were you grinning? (what made you, or what stopped you)',
  'Could you tell how hurt you were with no HUD (ring + lantern only)?',
  'Did pushing into the dark feel tense, and did taking ground back feel good (the map turning amber)?',
  'Did a surge or a cut chain make you change plans?',
  'Fun log: every moment you laughed, yelled, or were confused.',
];
export function runStats(G) {
  const S = G.stats || {}, P = G.player;
  const t = S.time || 0, mm = Math.floor(t / 60), ss = String(Math.floor(t % 60)).padStart(2, '0');
  const dmg = Object.entries(S.dmgBy || {}).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'none';
  const cards = (G.cards || []).map((id) => (CARD[id] || { name: id }).name).join(', ') || 'none';
  const lines = [
    `Version: ${VERSION}`,
    `Seed: ${G.seed}${G.daily ? ' (today\u2019s street)' : ''}`,
    `Kill rule: ${G.killRule === 'beam' ? 'Beam sears' : 'Overlap only'}`,
    `Screen: ${G.phase}, night ${G.night + 1} of 3${G.phase === 'win' ? ' (won)' : G.phase === 'lose' ? ' (snuffed)' : ''}`,
    `Houses: ${S.saved || 0} saved, ${S.lost || 0} lost`,
    `Reclaimed (best this run): ${Math.round((S.reclaimedMax || 0) * 100)}%, surges ${S.surges || 0}, lamps snuffed by surges ${S.surgeSnuffed || 0}, cut-off lamps burned out ${S.guttered || 0}`,
    `Time: ${mm}:${ss}`,
    `Damage taken by source: ${dmg}`,
    `Cards: ${cards}`,
    `Pact level: ${(G.meta && G.meta.level) || 0}`,
    `Danger: time below ${DATA.player.lowOil} oil ${S.playerT ? Math.round(100 * (S.lowOilT || 0) / S.playerT) : 0}% of the run, downs ${S.downs || 0}, revives ${S.revives || 0}`,
    `Oil: station refills ${S.stationRefills || 0} (${Math.round(S.stationOil || 0)} oil), cut-offs ${S.cuts || 0}, embers made ${S.embersMade || 0} / relit ${S.embersRelit || 0} / restored ${S.embersRestored || 0}, Blazing time ${Math.round(S.blazingT || 0)} s`,
    `Kills ${S.kills || 0}, bursts ${S.bursts || 0}, overheats ${S.overheats || 0}, lamps relit ${S.lampsRelit || 0}, planted ${S.lampsPlanted || 0}`,
    `Oil now: ${P ? Math.round(P.oil) : '?'}, tutorial: ${G.ui.hintShown.has('tutorialDone') ? 'done' : 'not finished'}`,
    `FPS: ${Math.round(G.fps || 0)}, input: ${G.input.isTouch ? 'touch' : 'mouse/keys'}, ${innerWidth}x${innerHeight}`,
    `User agent: ${navigator.userAgent}`,
  ];
  return lines.join('\n');
}
export function feedbackUrl(G, maxLen = 6000) {
  const title = `Lamplighters probe feedback (seed ${G.seed})`;
  const build = (stats) => {
    const body = [
      '**What happened? Anything confusing, annoying, or really fun?**', '', '', '',
      ...GATES.flatMap((q, i) => [`**${i + 1}. ${q}**`, '', '', '']),
      '<details><summary>Run stats (added automatically)</summary>', '', '```', stats, '```', '</details>',
    ].join('\n');
    return `${FEEDBACK_URL}?labels=feedback&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  };
  let stats = runStats(G), url = build(stats);
  // trim stats first (user agent, then the end of the block), never the questions
  if (url.length > maxLen) { stats = stats.replace(/\nUser agent: .*/, ''); url = build(stats); }
  while (url.length > maxLen && stats.length > 40) { stats = stats.slice(0, -40) + '\n(cut short)'; url = build(stats); }
  return url;
}
export function refreshFeedbackLinks(G) {
  const url = feedbackUrl(G);
  document.querySelectorAll('a.feedback').forEach((a) => { a.href = url; });
  return url;
}

// ------------------------------------------------------------------ v8.5 card list (title + pause): every card, all three levels
export function renderCodex(G, cls) {
  const Q = G.local || G.player, P = G.world && Q && Q.cards && G.ui.codexFrom === 'pause' ? Q : null;
  const tabs = [...Object.keys(DATA.classes), 'any'].map((k) => {
    const C = DATA.classes[k];
    return `<button data-cls="${k}" class="${k === cls ? 'on' : ''}" style="${C ? `color:${C.color}` : ''}">${C ? esc(C.name) : 'Any class'}</button>`;
  }).join('');
  const C = DATA.classes[cls];
  const rows = DATA.cards.filter((c) => c.cls === cls).map((c) => {
    const own = P ? lv(P, c.id) : 0;
    const marks = [c.start ? 'starting ability' : '', c.base ? 'starting lamp' : '', c.rare ? 'rare' : ''].filter(Boolean).join(' \u00B7 ');
    const lvls = Object.keys(c.L || {}).map((k) => {
      const L = KEY_LABEL[k] || [k, ''];
      return `<div class="cx-l"><span>${esc(L[0])}</span>${c.L[k].map((v, i) => `<b class="${own >= i + 1 ? 'own' : ''}">${esc(fmtK(k, v))}</b>`).join('')}</div>`;
    }).join('');
    const lampLine = c.kind === 'lamp' && LAMP_LINES[c.lamp] ? `<div class="cx-t">${esc(LAMP_LINES[c.lamp])}</div>` : '';
    return `<div class="cx-card${c.rare ? ' rare' : ''}"><div class="cx-h"><b>${esc(c.name)}</b>${own ? ` <span class="cx-own">you have ${['', 'I', 'II', 'III'][own]}</span>` : ''}` +
      `<span class="cx-k caps"><span class="tag ${c.tag}">${TAG_LABEL[c.tag]}</span> ${KIND_LABEL[c.kind]}${marks ? ' \u00B7 ' + marks : ''}</span></div>` +
      `<div class="cx-t">${esc(c.text)}</div>${lampLine}${lvls ? `<div class="cx-lv"><div class="cx-l hd"><span></span><b>I</b><b>II</b><b>III</b></div>${lvls}</div>` : ''}` +
      `${c.twist ? `<div class="cx-tw">${esc(c.twist)}</div>` : ''}</div>`;
  }).join('');
  const blurb = C ? `<p class="small">${esc(C.blurb)}</p>` : '<p class="small">Cards any class can be offered.</p>';
  $('codex-tabs').innerHTML = tabs;
  $('codex-list').innerHTML = blurb + rows;
}
