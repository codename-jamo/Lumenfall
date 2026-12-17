// Enemies: Wisp, Gloam, Snuffer, Lamp-Eater. Flat soot-dark silhouettes with glowing weak points.
import * as THREE from 'three';
import { DATA } from './data.js';
import { enemyMaterial } from './shaders.js';
import { sample, beamReaches, BLAZING, DARK, DIM, LIT } from './light.js';
import { clampWalkable, routeS } from './world.js';
import { paint, merge, place, angleWrap } from './util.js';
import { removeLamp, snuffStreetLamp } from './lamps.js';
import { loseHouse } from './houses.js';

const BODY = [0.07, 0.11, 0.12];
const GLOW = { wisp: 0x8ff7e4, gloam: 0xffb347, snuffer: 0x9be9ff, lampEater: 0x7fffe0 };
const geos = {};

function part(g, col, glow) { g = paint(g, 'color', col); return paint(g, 'aGlow', [glow ? 1 : 0]); }

function buildGeo(type) {
  const P = [];
  const B = BODY;
  if (type === 'wisp') {
    P.push(part(place(new THREE.SphereGeometry(0.28, 8, 6), 0, 0.05, 0), B));
    P.push(part(place(new THREE.ConeGeometry(0.22, 0.9, 6), 0, -0.45, 0, 0, 1, 1, 1, Math.PI), B));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), -0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.075, 6, 4), 0.1, 0.1, 0.22), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.12, 6, 4), 0, -0.05, 0), [1, 1, 1], true));
  } else if (type === 'gloam') {
    P.push(part(place(new THREE.SphereGeometry(0.75, 9, 7), 0, 1.35, 0, 0, 1.0, 0.95, 0.8), B));          // hunched torso
    P.push(part(place(new THREE.SphereGeometry(0.55, 8, 6), 0, 1.75, 0.25, 0, 1.4, 0.7, 0.9), B));         // shoulders
    P.push(part(place(new THREE.SphereGeometry(0.28, 7, 5), 0, 1.75, 0.75), B));                            // head, low and forward
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), -0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, 0.2), B)); // arms
    P.push(part(place(new THREE.CylinderGeometry(0.17, 0.26, 1.5, 6), 0.85, 1.05, 0.3, 0, 1, 1, 1, 0.25, -0.2), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), -0.35, 0.45, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.2, 0.16, 0.9, 6), 0.35, 0.45, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), -0.11, 1.8, 0.99), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.06, 5, 4), 0.11, 1.8, 0.99), [1, 1, 1], true));
    for (let i = 0; i < 3; i++) P.push(part(place(new THREE.BoxGeometry(0.42, 0.06, 0.05), 0.05, 1.25 + i * 0.16, 0.74, 0, 1, 1, 1, 0, -0.35), [1, 1, 1], true)); // ember slashes
  } else if (type === 'snuffer') {
    P.push(part(place(new THREE.ConeGeometry(0.5, 2.1, 7), 0, 1.05, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.24, 7, 5), 0, 2.1, 0.04), B));
    P.push(part(place(new THREE.ConeGeometry(0.27, 0.5, 7), 0, 2.38, -0.04, 0, 1, 1, 1, -0.35), B)); // hood point
    P.push(part(place(new THREE.CylinderGeometry(0.025, 0.025, 2.9, 4), 0.42, 1.6, 0.15, 0, 1, 1, 1, 0.1, -0.12), B)); // pole
    P.push(part(place(new THREE.ConeGeometry(0.16, 0.32, 6), 0.6, 3.1, 0.3, 0, 1, 1, 1, Math.PI + 0.1), B));         // snuffer bell
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), -0.08, 2.12, 0.24), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.045, 5, 4), 0.08, 2.12, 0.24), [1, 1, 1], true));
  } else if (type === 'lampEater') {
    P.push(part(place(new THREE.SphereGeometry(1.0, 10, 8), 0, 2.4, 0, 0, 1.5, 1.3, 1.1), B));
    P.push(part(place(new THREE.SphereGeometry(0.8, 9, 7), 0, 3.3, 0.3, 0, 2.0, 0.8, 1.0), B));
    P.push(part(place(new THREE.SphereGeometry(0.45, 8, 6), 0, 3.6, 1.1), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), -1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, 0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.3, 0.5, 2.8, 7), 1.8, 2.0, 0.6, 0, 1, 1, 1, 0.3, -0.25), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), -0.7, 0.7, 0), B));
    P.push(part(place(new THREE.CylinderGeometry(0.4, 0.3, 1.4, 7), 0.7, 0.7, 0), B));
    P.push(part(place(new THREE.SphereGeometry(0.42, 8, 6), 0, 2.5, 1.18), [1, 1, 1], true)); // core
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), -0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.SphereGeometry(0.08, 5, 4), 0.18, 3.7, 1.5), [1, 1, 1], true));
    P.push(part(place(new THREE.BoxGeometry(0.5, 0.06, 0.05), 0, 3.42, 1.52), [1, 1, 1], true)); // maw
  }
  return merge(P).geometry;
}

export function spawnEnemy(G, type, x, z) {
  const D = DATA.enemies[type];
  if (!geos[type]) geos[type] = buildGeo(type);
  const mat = enemyMaterial(GLOW[type]);
  const mesh = new THREE.Mesh(geos[type], mat);
  mesh.position.set(x, -2, z);
  G.scene.add(mesh);
  const e = {
    type, D, x, z, y: 0, vx: 0, vz: 0, px: 0, pz: 0, hp: D.hp, maxHp: D.hp, mesh, mat, lvl: 0,
    flash: 0, rise: 0, dead: false, deadT: 0, state: 'approach', t: 0, cd: 0, critCd: 0, beamed: false, beamedT: 0,
    slowT: 0, yaw: 0, scale: 1, target: null, snuffT: 0, retarget: 0, seed: G.rng(), lastHitSnd: 0,
  };
  if (type === 'lampEater') { e.scale = 1; e.state = 'approach'; e.spawnT = D.spawnWispEvery; }
  G.enemies.push(e);
  G.fx.puff(x, 0.3, z, type === 'lampEater' ? 30 : 6, type === 'lampEater' ? 3 : 1.4, true, 1.2);
  return e;
}

export function damageEnemy(G, e, amount, source) {
  if (e.dead || e.rise < 0.5) return;
  const lvl = e.lvl;
  const st = G.stats0;
  let mult = 1;
  if (source === 'beam') mult = lvl === BLAZING ? st.critMult : DATA.light.enemyDamageTaken[lvl];
  else if (source === 'arc' || source === 'furnace') mult = DATA.light.enemyDamageTaken[lvl];
  let dmg = amount * mult;
  if (e.type === 'lampEater' && lvl < BLAZING) {
    dmg *= DATA.enemies.lampEater.nonBlazingDamage;
    if (G.time - e.lastHitSnd > 0.25) { G.fx.sparks(e.x, 2.5 * e.scale, e.z, 3, false, 2); e.lastHitSnd = G.time; }
    if (dmg <= 0) { G.ui.hint(DATA.hints.boss, 'bossImmune'); return; }
  }
  e.hp -= dmg;
  e.flash = source === 'beam' || source === 'burn' || source === 'furnace' ? Math.max(e.flash, 0.18) : Math.min(1, e.flash + 0.7);
  // Kill rule A/B: in "overlap only" the beam (and arc) can't finish an enemy outside Blazing.
  if (G.killRule === 'overlap' && lvl < BLAZING && (source === 'beam' || source === 'arc') && e.hp <= 1) {
    e.hp = 1;
    e.gutter = DATA.enemies.gutterTime; // seared to a gutter: slowed and can't attack until it recovers
  }
  if (e.hp <= 0) killEnemy(G, e, source, lvl);
}

function killEnemy(G, e, source, lvl) {
  e.dead = true; e.deadT = 0; e.hp = 0;
  G.stats.kills++;
  G.fx.sparks(e.x, e.y + 1, e.z, e.type === 'lampEater' ? 60 : 12, lvl >= LIT, 4);
  G.fx.puff(e.x, e.y + 0.6, e.z, e.type === 'lampEater' ? 30 : 5, e.type === 'lampEater' ? 3 : 1.2, true);
  G.audio.enemyDie(e.type);
  const blazingBurst = (source === 'beam' && lvl === BLAZING) || source === 'burst' || e.type === 'lampEater';
  if (blazingBurst) G.pendingBursts.push({ x: e.x, z: e.z, t: source === 'burst' ? DATA.beam.chainDelay : 0, from: e, big: e.type === 'lampEater' });
}

export function doBurst(G, b) {
  const st = G.stats0;
  const R = st.burstRadius * (b.big ? 2.5 : 1);
  G.fx.burst(b.x, b.z, R);
  G.fx.addShake(0.25);
  G.audio.burst();
  G.stats.bursts++;
  G.ui.flash(0.12);
  for (const o of G.enemies) {
    if (o.dead || o === b.from) continue;
    const d2 = (o.x - b.x) ** 2 + (o.z - b.z) ** 2;
    if (d2 < R * R) {
      const d = Math.sqrt(d2) || 1;
      o.px += (o.x - b.x) / d * 6 / o.D.mass; o.pz += (o.z - b.z) / d * 6 / o.D.mass;
      damageEnemy(G, o, st.burstDamage, 'burst');
    }
  }
}

export function clearEnemies(G, dissolve = true) {
  for (const e of G.enemies) {
    if (dissolve && !e.dead) { e.dead = true; e.deadT = 0; G.fx.sparks(e.x, 1, e.z, 6, true, 2); }
    if (!dissolve) { G.scene.remove(e.mesh); e.mat.dispose(); }
  }
  if (!dissolve) G.enemies.length = 0;
}

function findBell(G, e) {
  const T = DATA.lamps.types.bell;
  let best = null, bd = T.lureRange * T.lureRange;
  for (const l of G.lamps) {
    if (l.type !== 'bell' || !l.lit) continue;
    const d = (l.x - e.x) ** 2 + (l.z - e.z) ** 2;
    if (d < bd) { bd = d; best = l; }
  }
  return best;
}

function snufferTarget(G, e) {
  const D = e.D;
  let best = null, bd = D.seekRange * D.seekRange;
  const consider = (obj, x, z, kind) => {
    const d = (x - e.x) ** 2 + (z - e.z) ** 2;
    if (d < bd) { bd = d; best = { obj, x, z, kind }; }
  };
  for (const l of G.lamps) if (l.lit) consider(l, l.x, l.z, 'lamp');
  for (const l of G.world.streetLamps) if (l.lit) consider(l, l.x, l.z, 'street');
  for (const h of G.world.houses) if (h.state === 'dark') consider(h, h.x, h.z, 'house');
  return best;
}

export function updateEnemies(G, dt) {
  const P = G.player, st = G.stats0, beam = G.beam;
  const list = G.enemies;
  for (let i = list.length - 1; i >= 0; i--) {
    const e = list[i];
    e.t += dt;
    if (e.dead) {
      e.deadT += dt;
      const a = 1 - e.deadT / DATA.enemies.dissolveTime;
      e.mat.uniforms.uAlpha.value = Math.max(0, a);
      e.mat.uniforms.uFlashE.value = Math.max(0, a) * 0.8;
      e.mesh.position.y = e.y + e.deadT * 0.6;
      if (a <= 0) { G.scene.remove(e.mesh); e.mat.dispose(); list.splice(i, 1); }
      continue;
    }
    const D = e.D;
    e.rise = Math.min(1, e.rise + dt / 0.7);
    const smp = sample(G, e.x, e.z, D.radius);
    e.lvl = smp.level;
    e.beamed = e.rise >= 0.5 && beamReaches(G, e.x, e.z, D.radius * 0.8);
    e.critCd -= dt; e.cd -= dt;
    e.gutter = Math.max(0, (e.gutter || 0) - dt);
    const guttering = e.gutter > 0;

    // ---- light effects
    let slow = 1;
    if (e.beamed) {
      e.beamedT = 0.4;
      const pre = e.lvl;
      if (pre === BLAZING && e.critCd <= 0) {
        e.critCd = DATA.beam.critPopCooldown;
        G.fx.sparks(e.x, e.y + 1.2 * e.scale, e.z, 10, true, 5);
        G.audio.crit();
        G.stats.crits++;
        damageEnemy(G, e, DATA.beam.critPop, 'beam');
        if (e.dead) continue;
      }
      damageEnemy(G, e, st.beamDps * dt, 'beam');
      if (e.dead) continue;
      slow = e.type === 'lampEater' ? 0.8 : st.beamSlow;
      const dx = e.x - beam.ox, dz = e.z - beam.oz, d = Math.hypot(dx, dz) || 1;
      const push = st.beamPush / D.mass * (e.type === 'lampEater' ? 0.3 : 1);
      e.px += (dx / d) * push * dt * 4; e.pz += (dz / d) * push * dt * 4;
      if (G.fx.rng() < dt * 30) G.fx.ember(e.x + (G.fx.rng() - 0.5) * 0.5, e.y + 0.6 + G.fx.rng() * e.scale, e.z + (G.fx.rng() - 0.5) * 0.5, -dx / d * 1.5, 1.5, -dz / d * 1.5, 1.2, e.lvl === BLAZING);
      if (e.type === 'snuffer') e.snuffT = Math.max(0, e.snuffT - dt * 3);
    } else e.beamedT -= dt;
    if (e.lvl === BLAZING) damageEnemy(G, e, DATA.light.blazingBurnDps * dt, 'burn');
    if (e.dead) continue;
    if (e.lvl <= DIM && e.beamedT <= 0) {
      const inTide = routeS(G.world, e.x, e.z) < G.tide.s;
      const regen = (D.regenDark || 0) * (e.lvl === DARK ? 1 : 0.4) * (inTide ? 2 : 1);
      e.hp = Math.min(e.maxHp, e.hp + regen * dt);
    }

    // ---- behaviour: desired direction
    let tx = P.x, tz = P.z, speed = D.speed, want = true;
    const dpx = P.x - e.x, dpz = P.z - e.z, dP = Math.hypot(dpx, dpz);
    if (e.type === 'wisp') {
      const bell = dP > 3 ? findBell(G, e) : null;
      if (bell) { tx = bell.x + Math.cos(e.t * 2 + e.seed * 6) * 1.5; tz = bell.z + Math.sin(e.t * 2 + e.seed * 6) * 1.5; }
      if (e.state === 'retreat') {
        e.cd -= 0;
        tx = e.x - dpx; tz = e.z - dpz;
        if (e.t > e.retreatUntil) e.state = 'approach';
      } else if (!bell && !guttering && dP < D.radius + P.radius + 0.35 && e.rise >= 1 && e.cd <= 0) {
        G.hurtPlayer(D.touchDamage, e.x, e.z, 'wisp');
        e.cd = D.touchCooldown; e.state = 'retreat'; e.retreatUntil = e.t + D.retreatTime;
      } else if (!bell) {
        // spiral in
        const side = Math.sin(e.t * 1.7 + e.seed * 10) * 2.5;
        tx = P.x + (-dpz / (dP || 1)) * side; tz = P.z + (dpx / (dP || 1)) * side;
      }
      if (e.beamed) {
        // shy: dodge sideways out of the cone
        const bx = beam.dx, bz = beam.dz;
        const cross = (e.x - beam.ox) * bz - (e.z - beam.oz) * bx;
        const s = cross >= 0 ? 1 : -1;
        tx = e.x + bz * s * 4 * D.beamShy - bx * 1.5; tz = e.z - bx * s * 4 * D.beamShy - bz * 1.5;
      }
      e.y = 1.1 + Math.sin(e.t * 5 + e.seed * 9) * 0.25;
    } else if (e.type === 'gloam') {
      const bell = dP > 3.5 ? findBell(G, e) : null;
      if (bell) { tx = bell.x; tz = bell.z; if (Math.hypot(bell.x - e.x, bell.z - e.z) < 1.5) want = false; }
      if (e.state === 'windup') {
        want = false;
        if (e.t > e.windEnd) {
          e.state = 'approach'; e.cd = D.attackCooldown;
          if (dP < D.attackRange + 0.7) G.hurtPlayer(D.attackDamage, e.x, e.z, 'gloam');
          G.audio.slam(0.5);
        }
      } else if (!bell && !guttering && dP < D.attackRange && e.cd <= 0 && e.rise >= 1) {
        e.state = 'windup'; e.windEnd = e.t + D.windup; G.audio.growl();
      }
    } else if (e.type === 'snuffer') {
      e.retarget -= dt;
      if (e.retarget <= 0 || !e.target || (e.target.kind !== 'house' && !e.target.obj.lit) || (e.target.kind === 'house' && e.target.obj.state !== 'dark')) {
        e.target = snufferTarget(G, e); e.retarget = 1.2; e.snuffT = 0;
      }
      if (e.target) {
        tx = e.target.x; tz = e.target.z;
        const dT = Math.hypot(tx - e.x, tz - e.z);
        if (dT < 1.4) {
          want = false;
          e.snuffT += dt;
          if (e.snuffT > 0.3 && !e.announced) {
            e.announced = true;
            if (dP < 35) { G.ui.hint(DATA.hints.snuffer, 'snuffer', true); G.audio.snufferHiss(); }
          }
          if (G.fx.rng() < dt * 12) G.fx.puff(tx, 1 + G.fx.rng() * 2, tz, 1, 1, true, 1.4);
          const need = e.target.kind === 'house' ? D.snuffTimeHouse : D.snuffTimeLamp;
          if (e.snuffT >= need) {
            const t = e.target;
            if (t.kind === 'lamp') removeLamp(G, t.obj);
            else if (t.kind === 'street') snuffStreetLamp(G, t.obj);
            else loseHouse(G, t.obj, 'snuffer');
            e.target = null; e.snuffT = 0; e.announced = false;
          }
        } else { e.snuffT = 0; e.announced = false; }
      } else {
        // nothing to snuff: lurk near you
        const ang = e.seed * 6.28 + e.t * 0.3;
        tx = P.x + Math.cos(ang) * 7; tz = P.z + Math.sin(ang) * 7;
      }
    } else if (e.type === 'lampEater') {
      e.spawnT -= dt;
      if (e.spawnT <= 0) {
        e.spawnT = D.spawnWispEvery;
        for (let k = 0; k < 2; k++) G.spawnNear('wisp', e.x + (G.rng() - 0.5) * 4, e.z + (G.rng() - 0.5) * 4);
      }
      if (e.state === 'drink') {
        want = false;
        const l = e.drinkLamp;
        if (!l || !l.lit) e.state = 'approach';
        else {
          if (G.fx.rng() < dt * 30) G.fx.glow.emit(l.x, 2.4, l.z, (e.x - l.x) * 1.2, 0.8, (e.z - l.z) * 1.2, 0.6, 1, 0.75, 0.4, 1, 0.3, 0.05, 0);
          if (e.t > e.drinkEnd) {
            if (l.kind === 'planted') removeLamp(G, l); else snuffStreetLamp(G, l);
            e.hp = Math.min(e.maxHp, e.hp + D.drinkHeal); // heals, but never past its starting health
            e.scale = Math.min(1.6, e.scale + D.drinkGrow);
            G.audio.gulp(); G.ui.toast('The Lamp-Eater drinks a lamp and grows', 'bad');
            e.state = 'approach';
          }
        }
      } else if (e.state === 'windup') {
        want = false;
        if (e.t > e.windEnd) {
          e.state = 'approach'; e.cd = D.cooldown;
          G.fx.addShake(0.5); G.audio.slam(1);
          G.fx.puff(e.x, 0.2, e.z, 16, 2.5, true, 0.6);
          if (dP < D.slamRange * e.scale) {
            G.hurtPlayer(D.slamDamage, e.x, e.z, 'boss');
            P.kx += dpx / (dP || 1) * 9; P.kz += dpz / (dP || 1) * 9;
          }
        }
      } else {
        // find a lamp to drink
        let lamp = null, bd = D.drinkRange * D.drinkRange;
        for (const l of G.lamps) if (l.lit) { const d = (l.x - e.x) ** 2 + (l.z - e.z) ** 2; if (d < bd) { bd = d; lamp = l; } }
        if (lamp && dP > 3.5) {
          tx = lamp.x; tz = lamp.z;
          if (Math.sqrt(bd) < 1.6 * e.scale + 0.5) { e.state = 'drink'; e.drinkLamp = lamp; e.drinkEnd = e.t + D.drinkTime; G.audio.growl(true); }
        } else if (dP < D.slamRange * e.scale * 0.85 && e.cd <= 0) {
          e.state = 'windup'; e.windEnd = e.t + D.windup; G.audio.growl(true);
        }
      }
      // core: amber when it is in Blazing (vulnerable), teal otherwise
      e.mat.uniforms.uGlowCol.value.set(e.lvl === BLAZING ? 0xffd27a : 0x7fffe0);
    }

    // ---- move
    let ddx = tx - e.x, ddz = tz - e.z; const dl = Math.hypot(ddx, ddz) || 1;
    ddx /= dl; ddz /= dl;
    // separation
    for (const o of list) {
      if (o === e || o.dead) continue;
      const sx = e.x - o.x, sz = e.z - o.z, s2 = sx * sx + sz * sz, rr = (D.radius + o.D.radius) * 1.1;
      if (s2 < rr * rr && s2 > 1e-6) { const s = Math.sqrt(s2); ddx += sx / s * 0.8; ddz += sz / s * 0.8; }
    }
    // steer around round obstacles (the lighthouse / beacon) instead of pinning against them
    for (const o of G.world.obstacles) {
      const rx = e.x - o.x, rz = e.z - o.z, d = Math.hypot(rx, rz) || 1e-3;
      const clear = o.r + D.radius * e.scale + 0.6;
      if (d > clear + 3.5) continue;
      const inward = -(ddx * rx + ddz * rz) / d;           // >0: heading toward the obstacle
      const lateral = Math.abs(ddx * rz - ddz * rx);          // how far the straight path passes from its centre
      if (inward <= 0.1 || lateral > clear || Math.hypot(tx - e.x, tz - e.z) < d - o.r) continue;
      // tangent on the side the target is on
      let txn = -rz / d, tzn = rx / d;
      if ((tx - e.x) * txn + (tz - e.z) * tzn < 0) { txn = -txn; tzn = -tzn; }
      const w = Math.min(1, (clear + 3.5 - d) / 3.5) * inward;
      ddx = ddx * (1 - w) + txn * w + rx / d * w * 0.3; ddz = ddz * (1 - w) + tzn * w + rz / d * w * 0.3;
      const l2 = Math.hypot(ddx, ddz) || 1; ddx /= l2; ddz /= l2;
    }
    if (e.rise < 1) want = false;
    const sp = want ? speed * slow * (guttering ? DATA.enemies.gutterSlow : 1) : 0;
    const k = Math.min(1, dt * 6);
    e.vx += (ddx * sp - e.vx) * k; e.vz += (ddz * sp - e.vz) * k;
    e.px *= Math.max(0, 1 - dt * 4); e.pz *= Math.max(0, 1 - dt * 4);
    let nx = e.x + (e.vx + e.px) * dt, nz = e.z + (e.vz + e.pz) * dt;
    [nx, nz] = clampWalkable(G.world, nx, nz, D.radius * Math.min(e.scale, 1.2));
    e.x = nx; e.z = nz;
    // face movement / player
    const faceX = (e.type === 'snuffer' && e.target) ? e.target.x - e.x : dpx, faceZ = (e.type === 'snuffer' && e.target) ? e.target.z - e.z : dpz;
    const yawT = Math.atan2(faceX, faceZ);
    e.yaw += angleWrap(yawT - e.yaw) * Math.min(1, dt * 8);

    // ---- visuals
    e.flash = Math.max(0, e.flash - dt * 4);
    const m = e.mesh;
    const riseY = (1 - e.rise) * -2.2;
    let sy = 1, sxz = 1;
    if (e.state === 'windup') { const w = Math.min(1, (e.t - (e.windEnd - (e.type === 'lampEater' ? D.windup : D.windup))) / D.windup); sy = 1 + 0.18 * w; sxz = 1 - 0.06 * w; }
    m.position.set(e.x, (e.type === 'wisp' ? e.y : 0) + riseY, e.z);
    m.rotation.set(e.type === 'gloam' && e.state === 'windup' ? -0.25 : 0, e.yaw, 0);
    m.scale.set(sxz * e.scale, sy * e.scale, sxz * e.scale);
    e.mat.uniforms.uLvl.value = e.lvl;
    e.mat.uniforms.uFlashE.value = e.rise < 1 ? 0 : Math.min(0.85, e.flash + (e.beamed ? 0.08 + 0.06 * Math.sin(G.time * 40) : 0) + (guttering ? 0.2 * Math.max(0, Math.sin(G.time * 18)) : 0));
    e.mat.uniforms.uHot.value = e.state === 'windup' ? 1.5 : 0;
    if (e.beamed && G.time - e.lastHitSnd > 0.12) { e.lastHitSnd = G.time; G.audio.sizzle(e.lvl === BLAZING); }
  }
}
