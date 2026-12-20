// v8.2 THE EMBER BAR (shared by the team). Taking ground back for the first time shakes loose embers: the first relight of
// each street lamp tonight, every house saved, every bell of the beacon's stand. Embers drift a few metres out into the
// DARK side (a little risk), glow, and any lamplighter collects them by walking into them. Kills and re-relights give
// nothing. A full bar deals every player cards (cards.js dealCards) into their tray; the bar then needs a little more.
// Host-owned (embers, bar, offers); a client draws the snapshot copy (net.js m.be / m.bar / m.of).
import * as THREE from 'three';
import { DATA } from '../core/data.js';
import { makeRng, hashSeed } from '../core/math.js';
import { walkableAt } from './world.js';
import { poweredAt } from './chain.js';
import { pointsMaterial } from '../view/shaders.js';
import { CARD, dealCards, applyCard, barNeed, pnum } from './cards.js';

// ---- state
export function initBar(G) {
  G.bar = { v: 0, need: 0, full: 0 };
  G.barPicks = 0; G.dealN = 0; G.barEmbers = []; G.barSeq = 0; G.offerSeq = 0;
  G.bar.need = barNeed(G);
  for (const P of G.players) { P.offers = []; P.owed = 0; }
}
export function nightBar(G) {
  G.barEmbers = [];
  G.barRng = makeRng(hashSeed(G.seed, 'embers', G.night));
  if (G.bar) G.bar.need = barNeed(G);
}

// ---- spawning (host)
// n embers from (x, z): each drifts 2-5 m toward the darkest walkable spot nearby
export function spawnBarEmbers(G, x, z, n, why = '') {
  if (!G.bar || G.netRole === 'client' || !G.world || n <= 0) return;
  const B = DATA.bar, rng = G.barRng || (G.barRng = makeRng(hashSeed(G.seed, 'embers', G.night))), W = G.world;
  for (let i = 0; i < n; i++) {
    let best = null;
    const a0 = rng() * Math.PI * 2;
    for (let k = 0; k < 12; k++) {
      const a = a0 + k * Math.PI / 6, d = B.drift[0] + rng() * (B.drift[1] - B.drift[0]);
      const tx = x + Math.cos(a) * d, tz = z + Math.sin(a) * d;
      if (!walkableAt(W, tx, tz, 0.5)) continue;
      const lit = poweredAt(G, tx, tz);
      const score = lit * 10 + rng();
      if (!best || score < best.score) best = { tx, tz, score };
    }
    if (!best) best = { tx: x, tz: z };
    G.barEmbers.push({ id: ++G.barSeq, sx: x, sz: z, tx: best.tx, tz: best.tz, x, z, t: 0, why, seed: rng() * 10 });
  }
  if (G.audio.emberSpawn) G.audio.emberSpawn(x, z);
  G.stats.embersSpawned = (G.stats.embersSpawned || 0) + n;
}

// ---- per step (host)
export function updateBar(G, dt) {
  if (!G.bar) return;
  const B = DATA.bar;
  for (let i = G.barEmbers.length - 1; i >= 0; i--) {
    const e = G.barEmbers[i];
    e.t += dt;
    if (!e.grab) {
      const k = Math.min(1, e.t / B.driftTime), ease = 1 - (1 - k) * (1 - k);
      e.x = e.sx + (e.tx - e.sx) * ease; e.z = e.sz + (e.tz - e.sz) * ease;
    }
    // collected by walking into it (pulled in from magnet range once it has landed a moment)
    let who = null, bd = Infinity;
    for (const P of G.players) {
      if (P.state !== 'up' || !P.alive) continue;
      const d = Math.hypot(P.x - e.x, P.z - e.z);
      if (d < bd) { bd = d; who = P; }
    }
    if (who && bd < B.magnet && e.t > 0.5) {
      e.grab = who;
      const s = Math.min(1, dt * 9);
      e.x += (who.x - e.x) * s; e.z += (who.z - e.z) * s;
    } else e.grab = null;
    if (who && bd < B.grabRadius && e.t > 0.35) { collect(G, e, who); G.barEmbers.splice(i, 1); }
  }
}

function collect(G, e, P) {
  G.bar.v += 1;
  G.stats.embers = (G.stats.embers || 0) + 1;
  G.fx.sparks(e.x, 1.1, e.z, 6, true, 2);
  const oil = pnum(P, 'ember_oil', 'oil');
  if (oil) { P.oil = Math.min(P.stats0.maxOil, P.oil + oil); }
  G.withCtx(P, () => { G.audio.emberGrab && G.audio.emberGrab(); if (oil) G.ui.pulseOil && G.ui.pulseOil(); });
  if (G.bar.v >= G.bar.need) barFull(G);
}

// a full bar: everyone is dealt a hand (into their tray; past maxPending it waits as 'owed')
export function barFull(G) {
  G.bar.v -= G.bar.need;
  G.barPicks++;
  G.bar.need = barNeed(G);
  G.bar.full = G.time;
  G.stats.barPicks = G.barPicks;
  for (const P of G.players) {
    if (P.offers.length >= DATA.bar.maxPending) P.owed++;
    else dealOffer(G, P);
  }
  G.audio.barFull && G.audio.barFull();
  G.offersDirty = true;
  if (G.onBarFull) G.onBarFull();
}
export function dealOffer(G, P) {
  const cards = dealCards(G, P, DATA.bar.dealSize).map((c) => c.id);
  if (!cards.length) return null;
  const of = { id: ++G.offerSeq, cards, at: G.time };
  P.offers.push(of);
  G.offersDirty = true;
  if (G.players.length < 2 && DATA.bar.soloPause) G.pickPauseWant = of.id;
  return of;
}

// can P pick right now? (only in connected light)
export const canPick = (P) => P.state === 'up' && (P.connLevel || 0) >= 1 && P.offers && P.offers.length > 0;

// take card i of P's oldest offer (host). Returns the card or null.
export function pickOffer(G, P, i, force = false) {
  if (!P.offers || !P.offers.length) return null;
  if (!force && !canPick(P)) return null;
  const of = P.offers[0], id = of.cards[i];
  if (!id) return null;
  const c = CARD[id];
  P.offers.shift();
  const r = applyCard(P, c);
  if (G.computeAllStats) G.computeAllStats(G);
  if (c.kind === 'passive' && id === 'lamp_crate') P.lamps = Math.min(P.stats0.maxLamps, P.lamps + 1);
  if (P.owed > 0 && P.offers.length < DATA.bar.maxPending) { P.owed--; dealOffer(G, P); }
  G.cardsDirty = true; G.offersDirty = true;
  G.stats.picks = (G.stats.picks || 0) + 1;
  const lvTxt = ['', '', ' II', ' III'][r.level] || '';
  G.withCtx(P, () => G.audio.cardTaken && G.audio.cardTaken());
  if (G.onCardTaken) G.onCardTaken(P, c, r);
  void lvTxt;
  return c;
}

// ---- drawing (host and client): a hot core and a soft halo per ember
let pts = null, halo = null;
function ensureDraw(G) {
  if (pts) return;
  const mk = (n) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(new Float32Array(n), 1).setUsage(THREE.DynamicDrawUsage));
    const m = pointsMaterial(true, true);
    m.uniforms.uScale = G.fx.glow.mat.uniforms.uScale;   // follows the renderer's point scale
    const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 6;
    G.scene.add(p); return p;
  };
  pts = mk(96); halo = mk(96);
}
export function drawBar(G) {
  if (!G.scene || !G.fx) return;
  ensureDraw(G);
  const list = G.world ? G.barEmbers || [] : [];
  const n = Math.min(96, list.length);
  for (const [P, core] of [[pts, true], [halo, false]]) {
    const a = P.geometry.attributes, pos = a.position.array, col = a.aColor.array, sz = a.aSize.array;
    for (let i = 0; i < 96; i++) {
      if (i >= n) { sz[i] = 0; continue; }
      const e = list[i];
      if (G.netRole === 'client' && e.tx !== undefined) { e.x += (e.tx - e.x) * 0.25; e.z += (e.tz - e.z) * 0.25; }
      const tw = 0.75 + 0.25 * Math.sin(G.time * 7 + (e.seed || i) * 3);
      pos[i * 3] = e.x; pos[i * 3 + 1] = 1.05 + Math.sin(G.time * 2.2 + (e.seed || i)) * 0.18; pos[i * 3 + 2] = e.z;
      if (core) { col.set([1, 0.82, 0.45, 0.95 * tw], i * 4); sz[i] = 0.32; } else { col.set([1, 0.5, 0.15, 0.35 * tw], i * 4); sz[i] = 1.5; }
    }
    a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true;
  }
  // a faint spark trail now and then (purely visual)
  for (const e of list) if (Math.random() < 0.04) G.fx.ember(e.x, 1.05, e.z, 0, 0.6, 0, 0.4, true);
}
