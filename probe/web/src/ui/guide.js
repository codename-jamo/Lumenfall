// Onboarding and explanations (v4 "clarity" pass, from playtest feedback: "I had no idea what was going on").
//  - (the night 1 taught district, G.tut, is rules/tutorial.js)
//  - Captions the first time you stand in each band, step onto the Murk's ground, see a link cut, a surge, reclaimed ground; the live light chip
//  - One-off oil and overheat explanations
//  - Card "now -> after" lines from the real stats, the dawn "why this many cards" line
//  - Pause-screen field guide, and the "Send feedback" GitHub issue link
// All player-facing words live in DATA.guide (src/data.js).
import { DATA, VERSION } from '../core/data.js';
import { levelAt, DIM, LIT, BLAZING } from '../rules/light.js';
import { CARD, lv, abilitySlots } from '../rules/cards.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const touch = (G) => G.input.isTouch;

// ------------------------------------------------------------------ captions + chip
// the band under your feet (own glow + beam included; alone they are only Lit)
export function feetState(G) { const P = G.player; return levelAt(G, P.x, P.z); }

// The live chip answers two questions: is my oil refilling or draining (arrow + tint), and is this a burst zone
// (Blazing: beam x3, kills burst)? The Dim/Lit names live in the pause field guide.
// (v8.14 a co-op client has no P.atPost: the replicated oil rate tells the quick by-the-lamp refill apart)
export function chipInfo(G, st) {
  const C = DATA.guide.chip, P = G.player, cl = P.connLevel || 0, r = P.oilRate || 0;
  const burst = st === BLAZING || cl === BLAZING;
  if (G.phase === 'boss' || G.phase === 'bossIntro') {
    if (r <= 0.05) return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: C.boss, burst };
  }
  if (P.oil >= G.stats0.maxOil - 0.01 && r > -0.05) return { cls: 'full', arrow: '\u25CF', word: 'Full', line: P.station ? (P.station === 'hearth' ? C.hearth : C.station) : C.full, burst };
  if (r > 0.05) return { cls: 'up', arrow: '\u25B2', word: 'Refilling', line: P.station ? (P.station === 'hearth' ? C.hearth : C.station) : cl === BLAZING ? C.upFast : P.atPost || r > DATA.player.oilTricklePost - 0.1 ? C.upPost : C.up, burst };
  if (r < -0.05) return P.inCut ? { cls: 'cut', arrow: '\u25BC', word: 'Draining', line: C.cut, burst } : { cls: 'down', arrow: '\u25BC', word: 'Draining', line: C.down, burst };
  if (P.stationDry) return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: C.dry, burst };
  if (G.fr && G.fr.holdOil) return { cls: 'hold', arrow: '\u25A0', word: 'Holding', line: C.frHold, burst };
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
// v8.8 who a card helps: ONLY YOU (your lantern, your lamps, your abilities) or WHOLE TEAM (every player).
// c.who overrides c.tag for display (a YOU card whose effect goes to teammates). Rules read c.tag only.
export const TAG_LABEL = { you: 'ONLY YOU', team: 'WHOLE TEAM' };
export const TAG_TIP = { you: 'Changes only you: your lantern, your lamps, your abilities. Teammates are not affected.',
  team: 'Works for every player in co-op (street lamps, houses, stations, the chain, all Murk).' };
export const scopeOf = (c) => c.who || c.tag;
export const tagHTML = (c) => { const t = scopeOf(c); return `<span class="tag ${t}" title="${esc(TAG_TIP[t])}">${TAG_LABEL[t]}</span>`; };
// {name}: DATA.abilities.name; {a.b.c}: a path from DATA; {%...}: the number as a percent
const dataAt = (path) => (path.includes('.') ? path.split('.').reduce((o, k) => (o == null ? o : o[k]), DATA) : DATA.abilities[path]);
export function fillText(t) {
  return String(t || '').replace(/\{(%?)([\w.]+)\}/g, (m, pc, path) => { const v = dataAt(path); return typeof v !== 'number' ? m : pc ? `${Math.round(v * 100)}%` : r2(v); });
}
export const cardText = (c) => fillText(c.text);
export const cardTwist = (c) => (c.twist ? fillText(c.twist) : '');
// a card's stat lines: c.say[key] = 'Label {token}' (or words per level); see the comment on DATA.cards
const r2 = (x) => String(Math.round(x * 100) / 100);
const TOK = {
  n: r2, s: (v) => `${r2(v)} s`, m: (v) => `${r2(v)} m`, oil: (v) => `${r2(v)} oil`, ps: (v) => `${r2(v)}/s`, 'oil/s': (v) => `${r2(v)} oil/s`, '%': (v) => `${Math.round(v * 100)}%`,
  x: (v) => `\u00D7${r2(v)}`, '+n': (v) => `+${r2(v)}`, '+s': (v) => `+${r2(v)} s`, '+m': (v) => `+${r2(v)} m`,
  '+%': (v) => (Math.abs(v - 1) < 1e-6 ? 'normal' : `+${Math.round((v - 1) * 100)}%`), '-%': (v) => `\u2212${Math.round((1 - v) * 100)}%`,
};
const DEFAULT_SAY = { cd: 'Cooldown {s}' };
// { label, fmt(level 1-3) } for card c's key k
function sayOf(c, k) {
  const say = (c.say && c.say[k]) || DEFAULT_SAY[k] || `${k} {n}`;
  if (Array.isArray(say)) return { label: '', fmt: (l) => say[Math.min(3, l) - 1] };
  const m = say.match(/^(.*?)\s*\{([^}]+)\}\s*$/), f = TOK[m ? m[2] : 'n'] || TOK.n;
  return { label: m ? m[1] : say, fmt: (l) => f(c.L[k][Math.min(3, l) - 1]) };
}
// "now -> after" lines for taking card c (level l -> l+1). P: the player it is offered to. Unchanged numbers are left out.
export function cardDelta(G, c, P = G.player) {
  const l = lv(P, c.id), out = [];
  const sw = c.kind === 'ability' && !c.start && l === 0 ? abilitySlots(P)[1] : null;
  if (sw && sw !== c.id) out.push(`Replaces ${CARD[sw].name} (keeps its level)`);
  if (c.kind === 'lamp' && !c.base && l === 0) out.push(`New lamp: ${LT[c.lamp].name}. R switches lamps.`);
  const nl = sw ? Math.max(1, lv(P, sw)) : l + 1;
  for (const k of Object.keys(c.L || {})) {
    const S = sayOf(c, k), b = S.fmt(nl), a = l ? S.fmt(l) : null;
    if (a === b) continue;
    out.push(`${S.label}${S.label ? ' ' : ''}${a === null ? b : `${a} \u2192 ${b}`}`);
  }
  if (nl === 3 && c.twist) out.push(cardTwist(c));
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
    ? 'Left thumb walk \u00B7 drag right side look \u00B7 BEAM burn \u00B7 LAMP plant \u00B7 USE relight / save / pick up \u00B7 the two round buttons are your abilities \u00B7 JUMP hops \u00B7 tap a card to take it (tap the tray heading to read them big) \u00B7 TYPE switch lamp'
    : 'WASD walk \u00B7 mouse look \u00B7 Shift sprint \u00B7 Space jump \u00B7 LMB beam \u00B7 RMB plant lamp \u00B7 Q / F abilities (mouse side buttons too) \u00B7 hold E relight / save / pick up your lamp \u00B7 1 2 3 take a card (in light; hold C to read the hand) \u00B7 R/wheel switch lamp \u00B7 Tab team (co-op) \u00B7 M map \u00B7 H hide hints';
  const pct = G.chain ? Math.round(G.chain.reclaimed * 100) : 0;
  $('fieldguide').innerHTML =
    `<div class="fg-col fg-map"><div class="fg-h caps">The district \u00B7 ${pct}% reclaimed</div><canvas id="bigmap" width="360" height="360"></canvas>` +
    `<div class="fg-note">${esc(Gd.goal)}</div></div>` +
    `<div class="fg-col"><div class="fg-h caps">The chain of light</div>${chain}</div>` +
    // v8.16 (#36: the top of the pause screen was cut off): Light moved to the short third column, so the guide is less tall
    `<div class="fg-col"><div class="fg-note">${esc(Gd.houses)}</div><div class="fg-h caps">Light</div>${tiers}<div class="fg-note">${esc(Gd.blazingRule)}</div>` +
    `<div class="fg-h caps">Murk</div>${foes}<div class="fg-h caps">Your lamps (${G.player.lamps} left)</div>${lamps}</div>` +
    `<div class="fg-ctl">${esc(ctl)}</div>`;
  if (G.ui.drawMap) G.ui.drawMap($('bigmap'), true);
}

// ------------------------------------------------------------------ feedback link (mirrors Unity FeedbackLink.cs)
export const FEEDBACK_URL = 'https://github.com/codename-jamo/Lumenfall/issues/new';
// v8.8 questions for the current game (cards, classes, co-op). The free "What happened?" box comes first; run stats are added.
const GATES = [
  'Fun: was there a moment you grinned or yelled? What was it (or what stopped the fun)?',
  'Cards: was it clear what each card does, and whether it helps only you or the whole team? Any card you never pick, and why?',
  'Which class did you play, and how did it feel? Anything it was missing?',
  'Difficulty: solo or co-op (how many players)? Too easy, about right, or too hard, and where?',
  'Sound and music: anything you loved, missed, or that got on your nerves?',
];
export function runStats(G) {
  const S = G.stats || {}, P = G.player;
  const t = S.time || 0, mm = Math.floor(t / 60), ss = String(Math.floor(t % 60)).padStart(2, '0');
  const dmg = Object.entries(S.dmgBy || {}).map(([k, v]) => `${k} ${Math.round(v)}`).join(', ') || 'none';
  const cards = [...new Set(G.cards || [])].map((id) => `${(CARD[id] || { name: id }).name} ${['', 'I', 'II', 'III'][Math.min(3, lv(P, id))] || ''}`.trim()).join(', ') || 'none';
  const cls = P && DATA.classes[P.cls] ? DATA.classes[P.cls].name : '?';
  const lines = [
    `Version: ${VERSION}`,
    `Seed: ${G.seed}${G.daily ? ' (today\u2019s street)' : ''}`,
    `Class: ${cls}, ${G.coop ? `co-op, ${(G.players || []).length} players` : 'solo'}`,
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
  const title = `Lamplighters PTR feedback (seed ${G.seed})`;
  const build = (stats) => {
    const body = [
      '**What happened? Anything confusing, annoying, or really fun?**', '', '', '',
      ...GATES.flatMap((q, i) => [`**${i + 1}. ${q}**`, '', '', '']),
      '<details><summary>Run stats (added automatically)</summary>', '', '```', stats, '```', '</details>',
    ].join('\n');
    return `${FEEDBACK_URL}?labels=feedback,ptr&title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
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
  // v8.8 grouped by kind: abilities, lamps, passives (each with a small heading)
  const KORDER = ['ability', 'lamp', 'passive'], KHEAD = { ability: 'Abilities', lamp: 'Lamps', passive: 'Passives' };
  const list = DATA.cards.filter((c) => c.cls === cls).sort((a, b) => KORDER.indexOf(a.kind) - KORDER.indexOf(b.kind));
  const rows = list.map((c, i) => {
    const head = i === 0 || list[i - 1].kind !== c.kind ? `<div class="cx-kh caps">${KHEAD[c.kind]}</div>` : '';
    const own = P ? lv(P, c.id) : 0;
    const marks = [c.start ? 'starting ability' : '', c.base ? 'starting lamp' : '', c.rare ? 'rare' : ''].filter(Boolean).join(' \u00B7 ');
    const lvls = Object.keys(c.L || {}).map((k) => {
      const S = sayOf(c, k);
      return `<div class="cx-l"><span>${esc(S.label)}</span>${[1, 2, 3].map((i) => `<b class="${own >= i ? 'own' : ''}">${esc(S.fmt(i))}</b>`).join('')}</div>`;
    }).join('');
    const lampLine = c.kind === 'lamp' && LAMP_LINES[c.lamp] ? `<div class="cx-t">${esc(LAMP_LINES[c.lamp])}</div>` : '';
    return `${head}<div class="cx-card${c.rare ? ' rare' : ''}"><div class="cx-h"><b>${esc(c.name)}</b>${own ? ` <span class="cx-own">you have ${['', 'I', 'II', 'III'][own]}</span>` : ''}` +
      `<span class="cx-k caps">${tagHTML(c)} ${KIND_LABEL[c.kind]}${marks ? ' \u00B7 ' + marks : ''}</span></div>` +
      `<div class="cx-t">${esc(cardText(c))}</div>${lampLine}${lvls ? `<div class="cx-lv"><div class="cx-l hd"><span></span><b>I</b><b>II</b><b>III</b></div>${lvls}</div>` : ''}` +
      `${c.twist ? `<div class="cx-tw">${esc(cardTwist(c))}</div>` : ''}</div>`;
  }).join('');
  const blurb = (C ? `<p class="small">${esc(C.blurb)}</p>` : '<p class="small">Cards any class can be offered. In co-op only one player can hold each.</p>') +
    `<div class="small cx-legend"><div><span class="tag you">${TAG_LABEL.you}</span> ${esc(TAG_TIP.you)}</div><div><span class="tag team">${TAG_LABEL.team}</span> ${esc(TAG_TIP.team)}</div></div>`;
  $('codex-tabs').innerHTML = tabs;
  $('codex-list').innerHTML = blurb + rows;
}
