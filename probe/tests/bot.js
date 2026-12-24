// Balance bot (moved from the v8.7 scratch bot). Plays a whole run through the __game QA hooks with fixed 0.1 s steps.
// careful: pays oil to relight, repairs cuts, builds a loop before pushing far, saves houses near the chain, defends surge
//          targets, collects dropped charges / the Hearth's spare.  rush: route only, no houses, no surges, no loops.
//          camp: stays at the Hearth.
// runBot(page, url, { seed, policy, cls, patch, trace }) -> { end, nights, log, trace, errors }
//   patch: { 'dotted.DATA.key': value, __maxT: sim seconds cap (default 2400), __loopAt, __ring }
//   trace: every N sim seconds record [t, phase, fingerprint of the rules state] (the golden test uses it)
async function runBot(page, url, { seed = 1, policy = 'careful', cls = 'lamplighter', patch = null, trace = 0, team = 1 } = {}) {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(`${url}#test-seed-${seed}`);
  await page.waitForFunction(() => window.__game && __game.state.phase === 'walk');
  const report = await page.evaluate(async ({ policy, patch, seed, cls, trace, team }) => {
    const g = __game; g.setPaused(true); g.noRender(true);
    const { DATA } = await import('./src/core/data.js');
    g.class(cls); g.start(seed); g.setPaused(true); g.noRender(true);
    if (patch) {
      for (const k in patch) { if (k.startsWith('__')) continue; const path = k.split('.'); let o = DATA; while (path.length > 1) o = o[path.shift()]; o[path[0]] = patch[k]; }
      g.start(seed); g.setPaused(true); g.noRender(true);
      // newRun restores every key a pact touches (meta.js): patch those again after the start
      for (const k in patch) { if (k.startsWith('__')) continue; const path = k.split('.'); let o = DATA; while (path.length > 1) o = o[path.shift()]; o[path[0]] = patch[k]; }
    }
    // v8.13 team: an n-player co-op run, players 2..n bot-driven teammates (qaTeam.js); solo runs never call it
    if (team > 1) { g.botTeam(team); g.setPaused(true); g.noRender(true); }
    let foeSum = 0, foeN = 0, bossHp0 = null;
    const LOOP_AT = patch && patch.__loopAt ? patch.__loopAt : 4;
    let rs = seed * 9301 + 49297; const rnd = () => { rs = (rs * 16807) % 2147483647; return rs / 2147483647; };
    const log = [], nights = [], ring = [], traceLog = [];
    // golden fingerprint: rules state only (no fps, no visuals), hashed
    const fp = (st) => { const s = JSON.stringify([st.phase, st.night, st.player.x, st.player.z, st.player.y, st.player.alive, st.oil, st.heat, st.lampCharges,
      st.lamps, st.enemies, st.chain.connected, st.chain.cut, st.chain.reclaimed, st.chain.looped, st.houses, st.surge.count, st.surge.active, st.cards, st.stats.kills, st.stats.downs, st.pickups]);
      let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
    let bossT = null, fiDbg = '', lastPlant = -9, route = null, lastGK = '', bestGD = 1e9, noProg = 0, refilling = false, t = 0, nightStart = 0, minOil = 100, lastX = 0, lastZ = 0, stuckT = 0, wander = 0, wYaw = 0, plantBad = 0, plantSkipT = -99;
    let dawnPicks = 0, jumps = 0, abT = -99, lastPickT = -99;
    let stTarget = null, whyT = {}, trickleWait = false, project = null, projT = -99, nightCuts = 0, loopsBuilt = 0, bossStart = null;
    const D = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const maxIter = (patch && patch.__maxT ? patch.__maxT : 2400) * 10;
    const cost = g.oilCost();
    const SR = 7.0, SLK = 0.4; // dead street lamp link radius
    for (let iter = 0; iter < maxIter; iter++) {
      const st = g.state;
      if (trace && iter % Math.round(trace * 10) === 0) traceLog.push([Math.round(t), st.phase, fp(st)]);
      if (st.phase === 'win' || st.phase === 'lose') { log.push({ ring: ring.slice(-30) }); log.push({ end: st.phase, night: st.night, t: Math.round(t), team, murkAvg: foeN ? +(foeSum / foeN).toFixed(1) : 0, downs: st.stats.downs || 0, revives: st.stats.revives || 0, kills: st.stats.kills, dmgBy: st.stats.dmgBy, nightT: Math.round(st.nightTime), bossT: bossStart === null ? null : Math.round(t - bossStart), guttered: st.stats.guttered, relinks: st.stats.relinks || 0, lowPct: st.stats.playerT ? +(100 * (st.stats.lowOilT || 0) / st.stats.playerT).toFixed(1) : 0, stRef: st.stats.stationRefills || 0, stOil: Math.round(st.stats.stationOil || 0), blazT: Math.round(st.stats.blazingT || 0), embers: [st.stats.embersMade || 0, st.stats.embersRelit || 0, st.stats.embersRestored || 0], cuts: st.stats.cuts || 0, drag: st.surgeStage.drag, cls, barPicks: st.stats.barPicks || 0, picks: (st.stats.picks || 0) + dawnPicks, playerT: Math.round(st.stats.playerT || 0), blazPct: st.stats.playerT ? +(100 * (st.stats.blazingT || 0) / st.stats.playerT).toFixed(1) : 0, embersGot: st.stats.embers || 0, embersSp: st.stats.embersSpawned || 0, abil: st.stats.abilities || {}, tk: { pins: st.stats.pins || 0, traps: st.stats.traps || 0, decoy: st.stats.decoyBursts || 0, splices: st.stats.splices || 0, puffs: st.stats.springPuffs || 0, trips: st.stats.trips || 0 }, jumps }); break; }
      if (st.phase === 'dawn') {
        nights.push({ night: st.night, dur: Math.round(t - nightStart), saved: st.houses.saved, total: st.houses.total, reclaimed: +st.chain.reclaimed.toFixed(2), minOil: Math.round(minOil), kills: st.stats.kills, surges: st.surge.count, guttered: st.stats.guttered, relinks: st.stats.relinks || 0, lowPct: st.stats.playerT ? +(100 * (st.stats.lowOilT || 0) / st.stats.playerT).toFixed(1) : 0, stRef: st.stats.stationRefills || 0, drag: st.surgeStage.drag, oilSpent: st.stats.oilSpent || 0, loops: loopsBuilt, whyT: Object.fromEntries(Object.entries(whyT).map(([k, v]) => [k, Math.round(v)])), looped: st.chain.looped, bridges: st.chain.bridges });
        g.pickCard(0); dawnPicks++; whyT = {}; nightStart = t; minOil = 100; project = null; loopsBuilt = 0; continue;
      }
      if (st.phase === 'dawnT' || st.phase === 'bossIntro' || st.phase === 'snuffed') { g.hold(null); g.step(0.1); t += 0.1; continue; }
      if (policy === 'camp' && t > 60 * 12) { log.push({ end: 'campTimeout', night: st.night, t: Math.round(t) }); break; }
      if (st.phase === 'boss' && bossStart === null) bossStart = t;
      minOil = Math.min(minOil, st.oil);
      if (iter % 10 === 0) { foeSum += st.enemyCount; foeN++; }
      const P = st.player;
      if (iter % 300 === 0) log.push({ t: Math.round(t), ph: st.phase, x: Math.round(P.x), z: Math.round(P.z), oil: Math.round(st.oil), rec: +st.chain.reclaimed.toFixed(2), foes: st.enemyCount, ch: st.lampCharges, surge: st.surge.phase, br: st.chain.bridges, lp: st.chain.looped });
      const inp = { moveX: 0, moveY: 0, beam: false, use: false, sprint: false };
      const lampsI = g.streetLampInfo();
      const ci = g.chainInfo();
      const conn = ci.nodes.filter((n) => n.connected && n.kind !== 'beacon');
      const B = st.beacon;
      let goal = null;
      const nearConn = (x, z, extra) => conn.some((n) => Math.hypot(n.x - x, n.z - z) <= n.r + extra && !g.losBlocked(n.x, n.z, x, z));
      const canPay = st.oil > cost + 8;
      // v8: refill stations (Hearth + anchored houses): the nearest with oil in it (else the nearest)
      const stations = g.stations();
      const goodSt = stations.filter((q) => q.res > 12);
      let nearSt = (goodSt.length ? goodSt : stations).slice().sort((a, b) => D(a, P) - D(b, P))[0];
      // commit to one station per refill (don't flip between two as their reservoirs change)
      if (refilling && stTarget) { const keep = stations.find((q) => q.kind === stTarget.kind && q.id === stTarget.id); if (keep && !(keep.res < 2 && nearSt && nearSt.res > 40 && D(nearSt, P) < D(keep, P) + 25)) nearSt = keep; }
      if (refilling && nearSt) stTarget = { kind: nearSt.kind, id: nearSt.id }; else if (!refilling) stTarget = null;
      // connected lights with a Lit core (not dim-only embers, not houses): where the trickle works
      const dimIds = new Set(g.embers().filter((l) => l.dimOnly).map((l) => l.id));
      const litNodes = conn.filter((n) => (n.kind === 'street' && !dimIds.has(n.id)) || n.kind === 'lamp' || n.kind === 'hearth');
      const stFarNow = (q) => !q || D(q, P) > (patch && patch.__farSt ? patch.__farSt : 40);
      const stationGoal = (why) => nearSt ? { x: nearSt.x, z: nearSt.z, r: Math.min(1.2, nearSt.r * 0.5), why } : null;
      if (st.phase === 'stand' || st.phase === 'boss') {
        if (st.phase === 'stand' && !B.connected) {
          // the beacon is cut off: go mend the chain (refill on the way if needed)
          const rng = policy === 'careful' ? 70 : 35;
          if (st.oil > cost + 4) {
            const cutN = ci.nodes.filter((n) => !n.connected && n.kind !== 'house');
            const cand = lampsI.filter((l) => !l.lit && nearConn(l.x, l.z, SR + SLK) && cutN.some((n) => Math.hypot(n.x - l.x, n.z - l.z) <= n.r + SR + SLK) && D(l, P) < rng)
              .sort((a, b) => D(a, P) - D(b, P))[0]
              || lampsI.filter((l) => !l.lit && nearConn(l.x, l.z, SR + SLK) && D(l, B) < 30).sort((a, b) => D(a, B) - D(b, B))[0];
            if (cand) goal = { x: cand.x, z: cand.z, r: 1.6, use: true, why: 'standlink' };
          } else {
            if (nearSt && D(nearSt, P) < rng + 30) goal = stationGoal('standrefill');
          }
        }
        if (!goal && st.oil < 55) { const bs = stations.find((q) => q.kind === 'beacon'); if (bs && bs.res > 5) goal = { x: bs.x, z: bs.z, r: 1.0, why: 'beaconrefill' }; }
        const boss = st.enemies.find((e) => e.type === 'lampEater');
        if (boss && !goal) {
          const a = Math.atan2(boss.z - B.z, boss.x - B.x) + Math.PI * 0.75;
          goal = { x: B.x + Math.cos(a) * 4.2, z: B.z + Math.sin(a) * 4.2, r: 1.2, face: boss, why: 'boss' };
          bossT = boss;
        }
        if (!goal) goal = { x: B.x + 3, z: B.z - 4, r: 2.5, why: 'ring' };
      } else if (policy === 'camp') {
        goal = { x: st.hearth.x + 2, z: st.hearth.z + 4, r: 2 };
      } else {
        const sm = st.surge.active && st.surge.marker;
        const nc = conn.slice().sort((a, b) => D(a, P) - D(b, P))[0]; const back = nc ? Math.max(0, D(nc, P) - nc.r) : 0;
        // v8: connected light holds oil, so in the Murk retreat to the chain; below one relight (+ margin) go to a station
        const margin = (policy === 'careful' ? 14 : 8);
        const retreat = P.inMurk && st.oil < margin + 6 + back * 1.5 / 4.5 * 2.6;
        // a far station: wait in connected Lit light for the trickle (back to half) instead of the long walk
        const stFar = !nearSt || D(nearSt, P) > (patch && patch.__farSt ? patch.__farSt : 40);
        const litNear = litNodes.some((n) => D(n, P) < 14);
        if (st.oil < cost + margin && !refilling) { if (stFar && litNear && st.oil > 10) trickleWait = true; else refilling = true; }
        if (trickleWait && !litNear && !(P.connLevel >= 2)) { trickleWait = false; refilling = true; }
        if (trickleWait && (st.oil >= st.oilCap - 1.5 || !stFar && st.oil < cost + margin)) { trickleWait = false; if (st.oil < cost + margin) refilling = true; }
        if (refilling && (st.oil > 90 || (st.station && st.station.dry && st.oil > cost + margin + 5))) refilling = false;
        const houseGoal = (h, why) => ({ x: h.x, z: h.z, r: 0.9, use: true, face: { x: h.lanternX, z: h.lanternZ }, why });
        if (refilling) {
          goal = stationGoal('refill');
        } else if (trickleWait) {
          const lit = litNodes.sort((a, b) => D(a, P) - D(b, P))[0];
          if (lit) goal = { x: lit.x, z: lit.z, r: 2.0, why: 'trickle' };
        } else if (retreat && nc) {
          goal = { x: nc.x, z: nc.z, r: Math.max(1.5, nc.r * 0.3), why: 'retreat' };
        } else if (B.connected || (conn.some((n) => Math.hypot(n.x - B.x, n.z - B.z) <= n.r + 4.9))) {
          goal = { x: B.useX, z: B.useZ, r: 1.2, use: true, face: B, why: 'beacon' };
        } else if (policy === 'careful' && sm && Math.hypot(sm.tx - P.x, sm.tz - P.z) < 45 && sm.targetAlive) {
          goal = { x: sm.tx, z: sm.tz, r: 3.5, why: 'defend' };
        }
        // pickups: dropped charges nearby (or the Hearth's spare when out of lamps)
        if (!goal && st.pickups.length && st.lampCharges < 3) {
          const pk = st.pickups.slice().sort((a, b) => D(a, P) - D(b, P))[0];
          if (D(pk, P) < 30 || st.lampCharges === 0) goal = { x: pk.x, z: pk.z, r: 0.6, why: 'pickup' };
        }
        // v8.2 embers for the bar: walk into nearby ones (careful: within 14 m, rush: 6 m)
        if (!goal && st.oil > 30) {
          const er = policy === 'careful' ? 14 : 6;
          const em = g.barEmbers().filter((e) => e.t > 0.5 && Math.hypot(e.x - P.x, e.z - P.z) < er).sort((a, b) => D(a, P) - D(b, P))[0];
          if (em) goal = { x: em.x, z: em.z, r: 0.6, why: 'ember' };
        }
        // repair: a dead lamp that would touch the chain and a cut-off light (careful and rush both mend their line)
        if (!goal && canPay && st.chain.cut > 0) {
          const cutN = ci.nodes.filter((n) => !n.connected && n.kind !== 'beacon' && n.kind !== 'house');
          const cand = lampsI.filter((l) => !l.lit && nearConn(l.x, l.z, SR + SLK) && cutN.some((n) => Math.hypot(n.x - l.x, n.z - l.z) <= n.r + SR + SLK) && D(l, P) < (policy === 'careful' ? 45 : 25));
          cand.sort((a, b) => D(a, P) - D(b, P));
          if (cand[0]) goal = { x: cand[0].x, z: cand[0].z, r: 1.6, use: true, why: 'repair' };
        }
        // the route: the nav path from the Hearth to the beacon, computed once per night
        if (!route || route.night !== st.night) {
          route = { night: st.night, pts: [] };
          let px = st.hearth.x + 1.5, pz = st.hearth.z + 4.2;
          for (let i = 0; i < 400; i++) { const w = g.navNext(B.useX, B.useZ, px, pz); px = w.x; pz = w.z; route.pts.push({ x: px, z: pz }); if (w.d < 2) break; }
        }
        let fi = route.pts.findIndex((q) => g.poweredAt(q.x, q.z) === 0);
        if (fi < 0) fi = route.pts.length - 1;
        const F = route.pts[fi]; fiDbg = fi + ':' + route.pts.length;
        if (!goal && policy === 'careful') {
          const hs = g.houseInfo().filter((h) => h.state === 'dark' && nearConn(h.lightX, h.lightZ, 12) && Math.hypot(h.x - P.x, h.z - P.z) < 30);
          hs.sort((a, b) => D(a, P) - D(b, P));
          if (hs[0]) goal = houseGoal(hs[0], 'house');
        }
        // loop project (careful): when too much of the chain hangs on single threads, close a loop before pushing on
        if (!goal && policy === 'careful') {
          if (project && (project.ids.every((id) => lampsI[id].lit) || t - project.t0 > 90)) { if (project.ids.every((id) => lampsI[id].lit)) loopsBuilt++; project = null; projT = t; }
          if (!project && ci.exposed >= LOOP_AT && t - projT > 4) {
            projT = t;
            // graph: connected chain nodes + dead street lamps
            const dead = lampsI.filter((l) => !l.lit);
            const N = ci.nodes.length;
            const safe = ci.nodes.map((n) => n.connected && (n.root || n.looped) && n.kind !== 'beacon');
            const expo = ci.nodes.map((n) => n.connected && n.exposed && n.kind !== 'beacon');
            // hops of each exposed node from the safe region, through connected links
            const hop = new Array(N).fill(-1), q = [];
            const cadj = Array.from({ length: N }, () => []);
            for (const [a, b] of ci.linkList) { cadj[a].push(b); cadj[b].push(a); }
            for (let i = 0; i < N; i++) if (safe[i]) { hop[i] = 0; q.push(i); }
            for (let qi = 0; qi < q.length; qi++) { const i = q[qi]; for (const j of cadj[i]) if (hop[j] < 0 && expo[j]) { hop[j] = hop[i] + 1; q.push(j); } }
            const touch = (l, n) => Math.hypot(l.x - n.x, l.z - n.z) <= SR + n.r + SLK;
            // BFS over dead lamps from those touching the safe region
            const dd = new Map(), prev = new Map(), dq = [];
            for (const l of dead) if (ci.nodes.some((n, i) => safe[i] && touch(l, n))) { dd.set(l.id, 1); prev.set(l.id, -1); dq.push(l); }
            let best = null, bs = 0;
            for (let qi = 0; qi < dq.length; qi++) {
              const l = dq[qi], dl = dd.get(l.id);
              if (dl > 6) continue;
              let gain = 0;
              for (let i = 0; i < N; i++) if (expo[i] && hop[i] > 0 && touch(l, ci.nodes[i])) gain = Math.max(gain, hop[i]);
              const sc = gain / dl;
              if (gain >= 3 && sc > bs && D(l, P) < 60) { bs = sc; best = l; }
              for (const m of dead) if (!dd.has(m.id) && Math.hypot(m.x - l.x, m.z - l.z) <= 2 * SR + SLK) { dd.set(m.id, dl + 1); prev.set(m.id, l.id); dq.push(m); }
            }
            if (best && bs >= 0.5) {
              const ids = []; let id = best.id; while (id !== -1) { ids.unshift(id); id = prev.get(id); }
              project = { ids, t0: t };
            }
          }
          if (project && canPay) {
            const nx = project.ids.find((id) => !lampsI[id].lit);
            const l = lampsI[nx];
            if (l && nearConn(l.x, l.z, SR + SLK)) goal = { x: l.x, z: l.z, r: 1.6, use: true, why: 'loop' };
            else if (l) { project = null; projT = t; }
          }
        }
        if (!goal && canPay) {
          const cand = lampsI.filter((l) => !l.lit && nearConn(l.x, l.z, SR + SLK) && D(l, F) < 30);
          cand.sort((a, b) => (D(a, F) + 0.3 * D(a, P)) - (D(b, F) + 0.3 * D(b, P)));
          if (cand[0]) goal = { x: cand[0].x, z: cand[0].z, r: 1.6, use: true, why: 'relight' };
        }
        // v8: restore dim-only lamps from embers when passing (careful)
        if (!goal && policy === 'careful' && st.oil > 35) {
          const em = g.embers().filter((l) => l.dimOnly && D(l, P) < 18).sort((a, b) => D(a, P) - D(b, P))[0];
          if (em) goal = { x: em.x, z: em.z, r: 1.6, use: true, why: 'restore' };
        }
        if (!goal && !canPay) {
          if (stFar && litNear && st.oil > 10) { trickleWait = true; const lit = litNodes.sort((a, b) => D(a, P) - D(b, P))[0]; if (lit) goal = { x: lit.x, z: lit.z, r: 2.0, why: 'trickle' }; }
          else { goal = stationGoal('topup'); refilling = true; }
        }
        if (!goal && st.lampCharges > 0 && t - plantSkipT > 12) {
          const k = Math.min(route.pts.length - 1, fi + 1), T = route.pts[k], N2 = route.pts[Math.min(route.pts.length - 1, fi + 10)];
          goal = { x: T.x, z: T.z, r: 1.5, plant: true, face: N2, why: 'plant' };
        }
        if (!goal) {
          const hs = g.houseInfo().filter((h) => h.state === 'dark').sort((a, b) => (D(a, P) + (nearConn(a.lightX, a.lightZ, 12) ? 0 : 25)) - (D(b, P) + (nearConn(b.lightX, b.lightZ, 12) ? 0 : 25)));
          const Hh = st.hearth, near = hs[0] && (nearConn(hs[0].lightX, hs[0].lightZ, 12) || D(hs[0], P) < 40);
          if (hs[0] && near && policy === 'careful') goal = houseGoal(hs[0], 'house2');
          else if (hs[0] && near && policy === 'rush' && D(hs[0], P) < 25) goal = houseGoal(hs[0], 'house2');
          else goal = { x: Hh.x + 1.5, z: Hh.z + 3.4, r: 0.6, why: 'hearthLamp' };
        }
      }
      if (st.phase === 'walk' && policy !== 'camp' && goal && !['refill', 'topup', 'trickle', 'retreat', 'budget'].includes(goal.why) && nearSt) {
        const dg = D(goal, P), back = D(goal, nearSt);
        const need = 10 + (goal.use ? cost : 0) + (dg + back) * 1.3 / 4.5 * 2.25 * 0.55;
        if (st.oil < need && st.oil < 85) {
          const litNow = P.connLevel >= 2;
          if (stFarNow(nearSt) && litNow && st.oil < 48) goal = { x: P.x, z: P.z, r: 3, why: 'trickle' };
          else { refilling = true; stTarget = { kind: nearSt.kind, id: nearSt.id }; goal = stationGoal('budget'); }
        }
      }
      if (iter % 30 === 0) { ring.push([Math.round(t), Math.round(st.oil), P.inMurk ? 'M' : 'c' + P.connLevel, Math.round(P.x), Math.round(P.z), goal.why || '?', Math.round(Math.hypot(goal.x - P.x, goal.z - P.z)), st.enemyCount, +st.chain.reclaimed.toFixed(2), st.lampCharges, fiDbg, st.chain.cut, st.chain.exposed, (st.enemies.find((e) => e.type === 'lampEater') || {}).hp]); if (ring.length > 400) ring.shift(); }
      whyT[goal.why || '?'] = (whyT[goal.why || '?'] || 0) + 0.1;
      const gk = goal.why + Math.round(goal.x) + ',' + Math.round(goal.z), gd = Math.hypot(goal.x - P.x, goal.z - P.z);
      if (gk !== lastGK || gd < bestGD - 0.5) { lastGK = gk; bestGD = gd; noProg = 0; } else noProg += 0.1;
      if (noProg > 6 && gd > goal.r) { noProg = 0; bestGD = gd; if (goal.plant && P.plantPreview && P.plantPreview.ok) { goal.r = 99; } else { wander = 2; wYaw = rnd() * Math.PI * 2; } }
      if (Math.hypot(P.x - lastX, P.z - lastZ) < 0.2) stuckT += 0.1; else { stuckT = 0; lastX = P.x; lastZ = P.z; }
      let yaw = P.yaw;
      const dGoal = Math.hypot(goal.x - P.x, goal.z - P.z);
      if (dGoal > goal.r) {
        const w = g.navNext(goal.x, goal.z);
        yaw = Math.atan2(-(w.x - P.x), -(w.z - P.z));
        inp.moveY = 1; inp.sprint = st.oil > 40 && P.inMurk;
      } else {
        const f = goal.face || goal;
        yaw = Math.atan2(-(f.x - P.x), -(f.z - P.z));
        if (goal.use) inp.use = true;
        if (goal.plant && t - lastPlant > 2.5 && P.plantPreview && P.plantPreview.ok) { inp.plantPressed = true; lastPlant = t; }
        if (goal.plant && !(P.plantPreview && P.plantPreview.ok)) { plantBad += 0.1; if (plantBad > 4) { plantBad = 0; plantSkipT = t; wander = 1.5; wYaw = rnd() * Math.PI * 2; } } else plantBad = 0;
      }
      if (stuckT > 2.5 && !inp.use) { wander = 1.2; wYaw = rnd() * Math.PI * 2; stuckT = 0; }
      if (wander > 0) { wander -= 0.1; yaw = wYaw; inp.moveY = 1; inp.use = false; }
      const foes = st.enemies.map((e) => ({ ...e, d: Math.hypot(e.x - P.x, e.z - P.z) })).sort((a, b) => a.d - b.d);
      bossT = st.phase === 'boss' ? foes.find((e) => e.type === 'lampEater') : null;
      const f = bossT && bossT.d < 12 ? bossT : foes.find((e) => e.d < 11);
      let lookYaw = yaw;
      if (f && !st.overheated && !(inp.use && f.d > 5)) {
        lookYaw = Math.atan2(-(f.x - P.x), -(f.z - P.z)) + (rnd() - 0.5) * 0.2;
        inp.beam = st.heat < 0.95; inp.use = false; inp.plantPressed = false;
        if (inp.moveY || dGoal > goal.r) {
          const w = dGoal > goal.r ? g.navNext(goal.x, goal.z) : goal;
          const gx = w.x - P.x, gz = w.z - P.z, gl = Math.hypot(gx, gz) || 1;
          const fx = -Math.sin(lookYaw), fz = -Math.cos(lookYaw), rx = Math.cos(lookYaw), rz = -Math.sin(lookYaw);
          inp.moveY = (gx * fx + gz * fz) / gl * 0.8; inp.moveX = (gx * rx + gz * rz) / gl * 0.8;
        }
        if (foes.filter((e) => e.d < 6).length >= 3 && st.lampCharges > 1 && t - lastPlant > 8 && P.plantPreview && P.plantPreview.ok && rnd() < 0.05) { inp.plantPressed = true; lastPlant = t; }
      }
      if (bossT && bossT.d < 9 && st.lampCharges > 0 && t - lastPlant > 6) { inp.plantPressed = true; lastPlant = t; }
      // v8.2 cards: take one when standing in connected light (prefer not swapping an ability away)
      const ofs = g.offers();
      if (ofs && ofs.offers.length && ofs.canPick && t - lastPickT > 1) {
        const hand = ofs.offers[0];
        const own = new Set(st.cards);
        let pi = hand.findIndex((id) => own.has(id) && !['flare', 'oil_flask', 'flash'].includes(id));
        if (pi < 0) pi = Math.floor(rnd() * hand.length);
        g.pick(pi); lastPickT = t;
      }
      // v8.2 abilities, sometimes (a simple use rule per ability)
      let pitch = -0.1;
      if (t - abT > 1) {
        const cds = g.cooldowns() || [];
        const near5 = foes.filter((e) => e.d < 5.5).length, near10 = foes.filter((e) => e.d < 10).length;
        for (const c of cds) {
          if (!c || !c.ready) continue;
          let use = false;
          if (c.id === 'oil_flask') use = st.oil < 45 && c.active;
          else if (c.id === 'sanctuary') use = st.oil > 70 && near10 >= 2;
          else if (c.id === 'mend') use = st.chain.cut > 0;
          else if (c.id === 'flare') use = (P.inMurk && near10 >= 2) || (st.chain.cut > 0 && rnd() < 0.3);
          else if (c.id === 'bridge_lamp') use = goal.why === 'plant' && st.lampCharges > 1 && rnd() < 0.3;
          else if (c.id === 'bell') use = near10 >= 3;
          else if (c.id === 'flash') use = near5 >= 1;
          else if (c.id === 'overcharge') use = near10 >= 2 && inp.beam;
          else if (c.id === 'shutter') use = st.oil < 25 && near10 >= 1;
          // v8.7 Tinkerer
          else if (c.id === 'snap_trap') use = near10 >= 1 || (st.player.connLevel >= 2 && rnd() < 0.05);
          else if (c.id === 'splice') use = st.chain.cut > 0 && rnd() < 0.4;
          else if (c.id === 'decoy_lamp') use = near10 >= 3 || foes.some((e) => e.type === 'snuffer' && e.d < 20);
          if (use) { if (c.id === 'flare' || c.id === 'bell' || c.id === 'snap_trap') pitch = -0.5; g.look(lookYaw, pitch); g.ability(c.slot); abT = t; break; }
        }
      }
      if (stuckT > 1.2 && inp.moveY > 0 && !inp.use && rnd() < 0.05) { inp.jump = true; jumps++; }
      g.look(lookYaw, -0.1);
      g.hold(inp);
      g.step(0.1);
      t += 0.1;
    }
    if (!log.some((l) => l.end)) log.push({ ring: ring.slice(-(patch && patch.__ring ? patch.__ring : 20)) });
    return { log: log.slice(-12), nights, trace: traceLog };
  }, { policy, patch, seed, cls, trace, team });
  const end = report.log.find((l) => l.end) || { end: 'cap' };
  return { seed, policy, cls, end, nights: report.nights, log: report.log, trace: report.trace, errors };
}
module.exports = { runBot };
