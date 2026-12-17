// Onboarding and explanations (v4 "clarity" pass, from playtest feedback: "I had no idea what was going on").
//  - Night 1 taught street: one step at a time, each step's hint stays up until it is done (G.tut)
//  - Light-tier captions the first time you stand in each band / enter the Tide, plus the live light chip
//  - One-off oil and overheat explanations
//  - Card "now -> after" lines from the real stats, the dawn "why this many cards" line
//  - Pause-screen field guide, and the "Send feedback" GitHub issue link
// All player-facing words live in DATA.guide (src/data.js).
import { DATA } from './data.js';
import { levelAt, DIM, LIT, BLAZING } from './light.js';
import { computeStats } from './run.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const touch = (G) => G.input.isTouch;
const key = (G, desk, tch) => (touch(G) ? tch : desk);

// ------------------------------------------------------------------ night 1 tutorial
// Steps run in order; each has a hint (repeats until done) and a done() check. Done steps are skipped instantly.
const STEPS = [
  { id: 'walk', text: (G) => key(G, 'WASD to walk, mouse to look. Follow the street toward the lighthouse.', 'Left thumb to walk, drag the right side to look. Follow the street.'),
    done: (G, T) => G.player.s > T.s0 + 6 },
  { id: 'relight', text: (G) => key(G, 'Hold E at the dead street lamp ahead to relight it. Street lamps slow the Tide and light your way.', 'Hold USE at the dead street lamp ahead to relight it. Street lamps slow the Tide and light your way.'),
    done: (G) => G.stats.lampsRelit > 0 || !G.world.streetLamps.some((l) => !l.lit && !l.swallowed && l.alley < 0) },
  { id: 'beam', text: (G) => key(G, 'Murk! Hold LEFT MOUSE (or Space) to burn it with your lantern beam.', 'Murk! Hold BEAM to burn it with your lantern beam.'),
    done: (G) => G.stats.kills > 0 },
  { id: 'plant', text: (G) => key(G, `RIGHT CLICK or Q plants a lamp (you carry ${G.player.lamps}). Lamps are your towers: Murk in their light take more damage.`, `LAMP plants a lamp (you carry ${G.player.lamps}). Lamps are your towers: Murk in their light take more damage.`),
    done: (G) => G.stats.lampsPlanted > 0 || G.player.lamps <= 0 },
  { id: 'blazing', text: () => 'Step into your lamp\u2019s light. Where two different lights overlap is BLAZING.',
    done: (G) => G.tutBlazed },
  { id: 'house', text: (G) => key(G, 'Dark windows (\u25C7 on the strip above): hold E at the door lantern. Saving a house = full oil, +1 lamp, more cards at dawn.', 'Dark windows (\u25C7 on the strip above): hold USE at the door lantern. Saving a house = full oil, +1 lamp, more cards at dawn.'),
    done: (G) => G.stats.saved > 0 || !G.world.houses.some((h) => h.state === 'dark' && h.s > G.tide.s + 6) },
  { id: 'tide', text: () => 'Behind you: THE TIDE. It eats every house you have not saved and drains your oil. Stay ahead of it.',
    done: (G, T) => T.stepT > 7 },
  { id: 'beacon', text: (G) => key(G, 'Follow the street to the beacon (\u2737 at the end of the strip). Hold E to light it, then stay in its ring ~30 s. That ends the night.', 'Follow the street to the beacon (\u2737 at the end of the strip). Hold USE to light it, then stay in its ring ~30 s. That ends the night.'),
    done: (G) => G.phase !== 'walk' },
];
// generic first-run hints the tutorial replaces (marked shown when it finishes, so they never double up)
const TUT_COVERS = ['move', 'relight', 'beam', 'plant', 'blazing', 'house', 'tide', 'beaconNear'];

export function startTutorial(G) {
  G.tut = null; G.tutBlazed = false;
  if (G.night !== 0) return;
  const want = G.testMode ? G.tutorialInTest : !G.ui.hintShown.has('tutorialDone');
  if (!want) return;
  G.tut = { i: 0, stepT: 0, t: 0, s0: G.player.s, pressure: false, foeT: 0 };
}

// true while night 1's normal spawning and Tide speed are held back
export const tutorialHolds = (G) => !!(G.tut && !G.tut.pressure);

export function updateTutorial(G, dt, spawnFirst) {
  const T = G.tut;
  if (!T || G.night !== 0) return;
  T.t += dt; T.stepT += dt;
  // pressure starts once the player has relit, beamed and planted (or after 90 s, whatever happened)
  if (!T.pressure && ((G.stats.lampsRelit > 0 && G.stats.kills > 0 && G.stats.lampsPlanted > 0) || T.t > DATA.guide.tutorialMaxHold)) {
    T.pressure = true; G.rampT0 = G.nightStats.time;
  }
  let s = STEPS[T.i];
  while (s && s.done(G, T)) {
    G.ui.hintShown.add('tut:' + s.id);
    T.i++; T.stepT = 0; s = STEPS[T.i];
  }
  if (!s) { endTutorial(G); return; }
  // the first enemy only appears after the first relight; keep one around until the player has burned one
  if (s.id === 'beam' && !T.pressure) {
    const alive = G.enemies.some((e) => !e.dead);
    if (!alive) { T.foeT -= dt; if (T.foeT <= 0) { T.foeT = 4; spawnFirst(); } }
  }
  G.ui.sticky = s.text(G);
}

export function endTutorial(G) {
  if (!G.tut) return;
  G.tut = null; G.ui.sticky = null;
  for (const k of TUT_COVERS) G.ui.hintShown.add(k);
  G.ui.hintShown.add('tutorialDone');
  G.ui.persist();
}

// ------------------------------------------------------------------ captions + chip
// state under your feet: 'tide' | 0..3. Your own glow + beam are one owner, so alone they are only Lit.
export function feetState(G) {
  const P = G.player;
  if (P.inTide) return 'tide';
  return levelAt(G, P.x, P.z);
}

export function chipInfo(G, st) {
  const C = DATA.guide.chip, P = G.player, regen = DATA.player.oilRegenLit > 0;
  if (st === 'tide') return { cls: 'tide', word: 'The Tide', line: C.tide };
  if (st === BLAZING) return { cls: 'blazing', word: 'Blazing', line: regen ? C.blazing : C.blazingNoRegen };
  if (st === LIT) return { cls: 'lit', word: 'Lit', line: (P.worldLevel || 0) >= LIT ? (regen ? C.litWorld : C.litWorldNoRegen) : C.litOwn };
  if (st === DIM) return { cls: 'dim', word: 'Dim', line: C.dim };
  return { cls: 'dark', word: 'Dark', line: C.dark };
}

export function updateGuide(G, dt) {
  const P = G.player, ui = G.ui, Gd = DATA.guide;
  if (!G.world || !P.alive) return;
  const st = feetState(G);
  G.feet = st;
  // first time in each band: one caption, shown for a moment while you stand in it
  const capKey = st === 'tide' ? 'tide' : st === BLAZING ? 'blazing' : st === LIT ? 'lit' : null;
  G.capT = G.capKey === capKey ? (G.capT || 0) + dt : 0; G.capKey = capKey;
  // in the taught street, Lit waits until the player has walked and relit (the first lessons come first)
  const litWait = capKey === 'lit' && G.tut && G.tut.i < 2;
  if (capKey && G.capT > (capKey === 'lit' ? 1.2 : 0.25) && !litWait) {
    ui.caption(Gd.captions[capKey], 'cap:' + capKey);
    if (capKey === 'blazing' && G.tut && G.tut.i >= 4) G.tutBlazed = true;
  }
  // Dim: the soft outer band of a light. Taught when you stand in one, or the first Murk you can see is in yours.
  const dimHere = (P.worldLevel || 0) === DIM;
  const dimFoe = G.enemies.some((e) => !e.dead && e.lvl === DIM && e.rise > 0.5 && Math.hypot(e.x - P.x, e.z - P.z) < P.glowR + 0.2);
  if ((dimFoe || (dimHere && !G.tut)) && !ui.hintShown.has('cap:dim')) ui.caption(Gd.captions.dim, 'cap:dim');
  // oil and heat, explained once
  if (P.oil < G.stats0.maxOil * 0.6) ui.caption(DATA.hints.hurt, 'hurt');
  // enemies met (for the field guide)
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
  houseLamps: ['Lamps per saved house', (s) => DATA.houses.lampCharges + s.houseLamps, fmt.n],
  houseRadius: ['Saved-house light', (s) => DATA.houses.windowLitRadius * s.houseRadius, fmt.m],
  interactSpeed: ['Saving a house takes', (s) => DATA.houses.holdTime / s.interactSpeed, fmt.s],
  sprintSpeed: ['Sprint speed', (s) => s.sprintSpeed, fmt.ms],
};
export const LAMP_LINES = {
  lamp: 'Plain lamp: a pool of light. Murk in it take +25% damage.',
  arc: `Zaps the nearest Murk within ${LT.arc.zapRange} m every ${LT.arc.zapEvery} s (${LT.arc.zapDamage} damage).`,
  bell: `Rings every ${LT.bell.ringEvery} s and pulls Murk within ${LT.bell.lureRange} m into its light.`,
  furnace: `Burns the ground: Murk in its ring take ${LT.furnace.burnDps} fire damage per second.`,
  mirror: `Beam it and it splits your beam onto the ${LT.mirror.reflectTargets} nearest Murk within ${LT.mirror.reflectRange} m.`,
};
export const KIND_LABEL = { lantern: 'Lantern \u00B7 your gear', lamp: 'Lamp \u00B7 your towers', household: 'Household \u00B7 house rewards' };

export function cardDelta(G, c) {
  if (c.unlock) return [`New lamp: ${LT[c.unlock].name}. ${LAMP_LINES[c.unlock]}`];
  const now = G.stats0, after = computeStats([...G.cards, c.id]);
  const out = [];
  for (const k of Object.keys({ ...(c.mul || {}), ...(c.add || {}) })) {
    const L = STAT_LINES[k];
    if (!L || k === 'glowMinRadius') continue;
    const a = L[1](now), b = L[1](after);
    out.push(`${L[0]} ${L[2](a)} \u2192 ${L[2](b)}`);
  }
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
const SW = { dark: DATA.palette.dark1, dim: DATA.palette.dim, lit: DATA.palette.lit, blazing: DATA.palette.blazing, tide: '#2f6e66' };
export function renderFieldGuide(G) {
  const Gd = DATA.guide, shown = G.ui.hintShown;
  const tiers = [['dark', 'Dark'], ['dim', 'Dim'], ['lit', 'Lit'], ['blazing', 'Blazing'], ['tide', 'The Tide']]
    .map(([k, n]) => `<div class="fg-row"><i class="sw" style="background:${SW[k]}"></i><b>${n}</b><span>${esc(Gd.tiers[k])}</span></div>`).join('');
  const foes = Object.entries(Gd.enemies).map(([k, [n, t]]) => {
    const met = shown.has('met:' + k);
    return `<div class="fg-row${met ? '' : ' unk'}"><b>${met ? n : '???'}</b><span>${met ? esc(t) : 'Not met yet.'}</span></div>`;
  }).join('');
  const lamps = G.unlockedLamps.map((k) => `<div class="fg-row"><b>${esc(LT[k].name)}${G.player.lampType === k && G.unlockedLamps.length > 1 ? ' \u25C0' : ''}</b><span>${esc(LAMP_LINES[k])}</span></div>`).join('');
  const ctl = touch(G)
    ? 'Left thumb walk \u00B7 drag right side look \u00B7 BEAM burn \u00B7 LAMP plant \u00B7 USE relight / save \u00B7 TYPE switch lamp'
    : 'WASD walk \u00B7 mouse look \u00B7 Shift sprint \u00B7 LMB/Space beam \u00B7 RMB/Q plant lamp \u00B7 hold E relight / save \u00B7 R/wheel switch lamp \u00B7 H hide hints';
  $('fieldguide').innerHTML =
    `<div class="fg-col"><div class="fg-h caps">Light</div>${tiers}<div class="fg-note">${esc(Gd.blazingRule)}</div></div>` +
    `<div class="fg-col"><div class="fg-h caps">The night</div><div class="fg-note">${esc(Gd.goal)}</div><div class="fg-note">${esc(Gd.houses)}</div>` +
    `<div class="fg-note">${esc(Gd.oil)}</div>` +
    `<div class="fg-h caps">Murk</div>${foes}<div class="fg-h caps">Your lamps (${G.player.lamps} left)</div>${lamps}</div>` +
    `<div class="fg-ctl">${esc(ctl)}</div>`;
}

// ------------------------------------------------------------------ feedback link (mirrors Unity FeedbackLink.cs)
export const FEEDBACK_URL = 'https://github.com/codename-jamo/Lumenfall/issues/new';
const GATES = [
  'Solo, 10 minutes: were you grinning? (what made you, or what stopped you)',
  'Could you tell how hurt you were without a health bar (ring + lantern only)?',
  'Did the beam feel active? Which kill rule felt better, and why?',
  'Did saving a house change what you did mid-run?',
  'Fun log: every moment you laughed, yelled, or were confused.',
];
export function runStats(G) {
  const S = G.stats || {}, P = G.player;
  const t = S.time || 0, mm = Math.floor(t / 60), ss = String(Math.floor(t % 60)).padStart(2, '0');
  const dmg = Object.entries(S.dmgBy || {}).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'none';
  const cards = (G.cards || []).map((id) => (DATA.cards.find((c) => c.id === id) || { name: id }).name).join(', ') || 'none';
  const lines = [
    `Seed: ${G.seed}${G.daily ? ' (today\u2019s street)' : ''}`,
    `Kill rule: ${G.killRule === 'beam' ? 'Beam sears' : 'Overlap only'}`,
    `Screen: ${G.phase}, night ${G.night + 1} of 3${G.phase === 'win' ? ' (won)' : G.phase === 'lose' ? ' (snuffed)' : ''}`,
    `Houses: ${S.saved || 0} saved, ${S.lost || 0} lost`,
    `Time: ${mm}:${ss}`,
    `Damage taken by source: ${dmg}`,
    `Cards: ${cards}`,
    `Pact level: ${(G.meta && G.meta.level) || 0}`,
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
