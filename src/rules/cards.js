// v8.2 CARDS, CLASSES, THE EMBER BAR'S DEALING. Every number lives in DATA.cards / DATA.classes / DATA.bar.
//  - A player's cards are a list of ids; an id listed n times is that card at level n (1-3).
//  - YOU cards change only their owner (their lantern, their lamps); TEAM cards change the world for everyone, so their
//    numbers are folded into every player's stats (computeAllStats in run.js) or read with tlv().
//  - Dealing (host): each player gets cards from their class pool + the 'any' pool, weighted toward cards they own,
//    never a card in another player's waiting offer, never an 'any' card another player owns.
import { DATA } from '../core/data.js';
import { makeRng, hashSeed } from '../core/math.js';

export const CARD = Object.fromEntries(DATA.cards.map((c) => [c.id, c]));
export const card = (id) => CARD[id];
export const lvIn = (list, id) => { let n = 0; for (const x of list || []) if (x === id) n++; return n; };
export const lv = (P, id) => (P ? lvIn(P.cards, id) : 0);
// TEAM card level: the best level anyone holds (only one player can own a class card anyway)
export function tlv(G, id) { let m = 0; for (const P of G.players || [G.player]) m = Math.max(m, lv(P, id)); return m; }
// a card's number at a level (level 0 = not owned -> null)
export function num(id, key, level) { const c = CARD[id]; if (!c || !level) return null; const a = c.L[key]; return a ? a[Math.min(3, level) - 1] : null; }
export const tnum = (G, id, key) => num(id, key, tlv(G, id));
export const pnum = (P, id, key) => num(id, key, lv(P, id));

export const classOf = (P) => DATA.classes[(P && P.cls) || DATA.defaultClass] || DATA.classes[DATA.defaultClass];
export function startCards(cls) { const C = DATA.classes[cls] || DATA.classes[DATA.defaultClass]; return [C.start, DATA.cards.find((c) => c.base && c.cls === cls).id]; }
// lamp types a player can plant: their class's base lamp, plus the alt lamp once they hold its card
export function lampTypes(P) {
  const C = classOf(P), out = [C.lamp];
  const alt = DATA.cards.find((c) => c.kind === 'lamp' && !c.base && c.cls === P.cls);
  if (alt && lv(P, alt.id) > 0) out.push(alt.lamp);
  return out;
}
// the card behind a lamp type (for its level): 'hearth' -> hearth_lamp ...
export const LAMP_CARD = Object.fromEntries(DATA.cards.filter((c) => c.kind === 'lamp').map((c) => [c.lamp, c.id]));
// the level of a planted lamp = its owner's level of that lamp card (1 if unknown, e.g. a QA-planted plain lamp)
export function lampLv(G, lamp) {
  const id = LAMP_CARD[lamp.type]; if (!id) return 1;
  const O = (G.players || []).find((Q) => Q.id === (lamp.owner || 0)) || G.player;
  return Math.max(1, lv(O, id));
}
// ability slots: [slot 1 = the class's starting ability, slot 2 = the other ability held (or null)]
export function abilitySlots(P) {
  const C = classOf(P);
  const other = DATA.cards.find((c) => c.kind === 'ability' && c.cls === P.cls && !c.start && lv(P, c.id) > 0);
  return [C.start, other ? other.id : null];
}

// ------------------------------------------------------------------ stats
export function baseStats() {
  const p = DATA.player, b = DATA.beam;
  return {
    glowMinRadius: p.glowMinRadius, glowMaxRadius: p.glowMaxRadius, maxOil: p.maxOil,
    oilDrainDark: p.oilDrainDark, oilDrainCutOff: p.oilDrainCutOff,
    moveSpeed: p.moveSpeed, sprintSpeed: p.sprintSpeed, interactSpeed: 1, relightSpeed: 1, relightCost: DATA.streetLamps.relightCost,
    beamDps: b.dps, beamHeat: b.heatPerSecond, beamCool: b.coolPerSecond, beamRange: b.range,
    beamHalfAngle: b.halfAngleDeg * Math.PI / 180, beamPush: b.push, beamSlow: b.slow, critMult: b.critMult,
    burstRadius: b.burstRadius, burstDamage: b.burstDamage, trickleCap: p.oilTrickleCap,
    maxLamps: DATA.lamps.maxCharges, lampRadius: 1, houseLamps: 0, houseRadius: 1,
    // v8.7 Tinkerer "Handy" (class bonus set): relitCost null = same as relightCost
    relitCost: null, relitSpeed: 1, restoreCost: DATA.streetLamps.restoreCost, pickupHold: DATA.lamps.pickup.hold, pickupMurk: DATA.lamps.pickup.murkRange,
    // TEAM numbers (the same for everyone)
    linkBonus: 0, gutterExtra: 0, stationHold: 1, stationRecover: 1, teamHouseLamps: 0,
  };
}

// cards: this player's list; cls: their class; team: { id: level } of TEAM cards held by anyone; solo: one player
export function computeStats(cards = [], cls = DATA.defaultClass, team = null, solo = true) {
  const s = baseStats();
  const C = DATA.classes[cls];
  if (C && C.bonus) {
    for (const k in C.bonus.add || {}) s[k] += C.bonus.add[k];
    for (const k in C.bonus.mul || {}) s[k] *= C.bonus.mul[k];
    for (const k in C.bonus.set || {}) s[k] = C.bonus.set[k];
  }
  const L = (id, k) => num(id, k, lvIn(cards, id));
  const T = (id, k) => num(id, k, team ? team[id] || 0 : lvIn(cards, id));
  let v;
  if ((v = L('wide_glass', 'ring'))) { s.glowMaxRadius *= v; s.glowMinRadius *= v; }
  if ((v = L('searing', 'dmg'))) s.beamDps *= v;
  if ((v = L('searing', 'range'))) s.beamRange *= v;
  if ((v = L('cold_brass', 'longer'))) s.beamHeat /= v;
  if ((v = L('chain_flash', 'size'))) { s.burstRadius *= v; s.burstDamage *= v; }
  if ((v = L('lamp_crate', 'lamps'))) s.maxLamps += v;
  if ((v = L('tithe_wick', 'cost')) !== null) s.relightCost = v;
  if ((v = L('tithe_wick', 'speed'))) s.relightSpeed *= v;
  // v8.7 'any' cards
  if ((v = L('fleet_boots', 'sprint'))) s.sprintSpeed *= v;
  if ((v = L('oilskin', 'oilmax'))) s.maxOil += v;
  if ((v = L('wide_lens', 'cone'))) s.beamHalfAngle *= v;
  if (solo && (v = L('lifeline', 'soloCap'))) s.trickleCap = Math.max(s.trickleCap, v);
  // TEAM
  if ((v = T('household', 'radius'))) s.houseRadius *= v;
  if ((v = T('household', 'lamps'))) s.teamHouseLamps = v;
  if ((v = T('long_thread', 'link'))) s.linkBonus = v;
  if ((v = T('ember_keeper', 'extra'))) s.gutterExtra = v;
  if ((v = T('wellspring', 'hold'))) s.stationHold = v;
  if ((v = T('wellspring', 'recover'))) s.stationRecover = v;
  return s;
}

// ------------------------------------------------------------------ dealing (host)
// Is card c offerable to P right now? Returns false, or { swap: oldAbilityId|null }.
export function offerable(G, P, c) {
  if (c.cls !== P.cls && c.cls !== 'any') return false;
  const l = lv(P, c.id);
  if (l >= 3) return false;
  if (c.cls === 'any') for (const O of G.players) if (O !== P && lv(O, c.id) > 0) return false;   // claimed by a teammate
  if (c.kind === 'ability' && !c.start && l === 0) {
    const [, s2] = abilitySlots(P);
    if (s2 && s2 !== c.id) return { swap: s2 };
  }
  return { swap: null };
}

// Deal n distinct cards to P (avoiding every card in anyone's waiting offers, and `avoid`). opts.dawn: rare weight by houses saved.
export function dealCards(G, P, n, opts = {}) {
  const B = DATA.bar, D = DATA.dawn;
  const blocked = new Set(opts.avoid || []);
  for (const O of G.players) for (const of of O.offers || []) for (const id of of.cards) blocked.add(id);
  for (const O of G.players) if (O !== P && O.draft) for (const c of O.draft) blocked.add(c.id || c);
  const pool = [];
  for (const c of DATA.cards) {
    if (blocked.has(c.id)) continue;
    const ok = offerable(G, P, c);
    if (!ok) continue;
    const owned = lv(P, c.id) > 0;
    let w = owned ? B.ownedWeight : 1;
    if (c.rare && !owned) w *= opts.dawn ? D.rareWeightBase + D.rareWeightPerSavedShare * (opts.share || 0) : B.rareWeight;
    if (ok.swap) w *= 0.6;
    pool.push({ c, w });
  }
  G.dealN = (G.dealN || 0) + 1;
  const rng = makeRng(hashSeed(G.seed, 'deal', G.night, G.dealN, P.id || 0));
  const out = [];
  while (out.length < n && pool.length) {
    let tot = 0; for (const p of pool) tot += p.w;
    let r = rng() * tot, i = 0;
    for (; i < pool.length - 1; i++) { r -= pool[i].w; if (r <= 0) break; }
    out.push(pool.splice(i, 1)[0].c);
  }
  if (opts.guaranteeRare && !out.some((c) => c.rare)) {
    const rares = pool.filter((p) => p.c.rare).map((p) => p.c);
    if (rares.length && out.length) out[out.length - 1] = rares[Math.floor(rng() * rares.length)];
  }
  return out;
}

// Take a card: level it up, unlock a lamp, or swap an ability (the new one takes the old one's level).
export function applyCard(P, c) {
  const ok = { swap: null };
  if (c.kind === 'ability' && !c.start && lv(P, c.id) === 0) {
    const [, s2] = abilitySlots(P);
    if (s2 && s2 !== c.id) ok.swap = s2;
  }
  if (ok.swap) {
    const n = lv(P, ok.swap);
    for (let i = P.cards.length - 1; i >= 0; i--) if (P.cards[i] === ok.swap) P.cards.splice(i, 1);   // in place: G.cards aliases it
    for (let i = 0; i < Math.max(1, n); i++) P.cards.push(c.id);
  } else P.cards.push(c.id);
  if (c.kind === 'lamp' && !c.base && lv(P, c.id) === 1) P.lampType = c.lamp;
  return { level: lv(P, c.id), swapped: ok.swap };
}

// v8.7 every snuff slowdown together (Brass Collars; level 3 also houses), capped at DATA.abilities.snuffSlowCap
export function snuffSlow(G, kind = 'lamp') {
  const l = tlv(G, 'brass_collars');
  let m = 1;
  if (l && (kind !== 'house' || l >= 3)) m *= num('brass_collars', 'slow', l);
  return Math.min(DATA.abilities.snuffSlowCap, m);
}

// the bar: embers needed for the next pick
export function barNeed(G) {
  const B = DATA.bar, n = (G.players || [G.player]).length;
  return Math.round((B.need + B.grow * (G.barPicks || 0)) * (1 + B.perPlayer * (n - 1)));
}
