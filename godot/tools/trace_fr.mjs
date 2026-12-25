// First Round parity trace: plays the v8.10 First Round tutorial through the WEB rules in Node (sim.mjs), with the
// same driving logic as probe/tests/firstround.js (walk the nav grid, look, hold E / the beam, plant, pick a card),
// and records every QA call plus a rules-state snapshot every second -> godot/tests/traces/run_firstround.json.
// tests/test_run.gd replays it on the Godot sim (the first call, "firstRoundBoot", starts the tutorial street).
// Usage (repo root): node godot/tools/trace_fr.mjs
import { writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
import { makeGame, snapshot } from './sim.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const web = (p) => import(pathToFileURL(path.join(root, 'probe/web/src', p)).href);
const { newFirstRound } = await web('rules/run.js');
const { firstRoundInfo } = await web('rules/firstRound.js');
const { DATA } = await web('core/data.js');

const f64 = (v) => {
  if (typeof v === 'number' && !Number.isInteger(v)) { const b = Buffer.alloc(8); b.writeDoubleBE(v); return '#' + b.toString('hex'); }
  if (Array.isArray(v)) return v.map(f64);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, f64(x)]));
  return v;
};

const { G, qa, boot, simStep } = makeGame();
const STEP = 0.1 / Math.max(1, Math.round(0.1 / (1 / 60)));
const calls = [], snaps = [];
let steps = 0;
boot(1);
// #test-firstround: straight into the First Round tutorial (main.js), one frame as the boot plays
calls.push(['firstRoundBoot']);
G.testMode = true; G.tutorialInTest = false; newFirstRound(G, 'title');
const rec = (name) => { const f = qa[name]; qa[name] = function (...a) { calls.push([name, ...structuredClone(a)]); return f.apply(this, a); }; };
for (const m of ['look', 'hold', 'pick', 'ability', 'navNext', 'setPaused', 'frContinue']) rec(m);
const fstep = qa.step;
qa.step = function (dt) { calls.push(['step', dt]); const r = fstep.call(this, dt); steps++; if (steps % 10 === 0) snaps.push({ call: calls.length, step: steps, state: snapshot(G) }); return r; };
const g = qa;
g.lookAt = (x, z, pitch = -0.1) => g.look(Math.atan2(-(x - G.player.x), -(z - G.player.z)), pitch);
g.firstRound = () => firstRoundInfo(G);
g.setPaused(true);

// ---- the driver (probe/tests/firstround.js, same moves)
const st = () => g.firstRound();
const P = () => G.player;
const tick = (inp, dt = 0.1) => { g.hold(inp); g.step(dt); };
const walk = (x, z, r = 1.2, t = 20, extra = {}) => {
  for (let k = 0; k < t * 10; k++) {
    const p = P(); if (Math.hypot(x - p.x, z - p.z) <= r) return true;
    const n = g.navNext(x, z);
    const tx = Math.hypot(x - p.x, z - p.z) < 3 ? x : n.x, tz = Math.hypot(x - p.x, z - p.z) < 3 ? z : n.z;
    g.lookAt(tx, tz, -0.15);
    tick({ moveY: 1, ...extra });
  }
  return false;
};
const holdUse = (lx, lz, t = 4, y = -0.1) => { for (let k = 0; k < t * 10; k++) { g.lookAt(lx, lz, y); tick({ use: true }); } };
function drive(maxSec) {
  const id0 = st().id, t0 = G.time;
  while (G.time - t0 < maxSec) {
    const s = st();
    if (!s || s.done || G.phase === 'frDone' || G.phase === 'frEnd') break;
    if (s.id !== id0) break;
    if (s.ready) { tick({}, 0.25); continue; }   // done: the tick shows a moment (v8.17)
    // v8.17: an info card pauses the game until the player clicks on: read it for a moment, then continue
    if (s.card) { tick({}, 0.5); if (!g.frContinue(false)) throw new Error('continue refused on ' + s.id); continue; }
    const m = s.mark, L = s.lamps;
    const nearLamp = (k) => { const l = L[k]; const p = P(); const a = Math.atan2(p.x - l.x, p.z - l.z); return [l.x + Math.sin(a) * 1.4, l.z + Math.cos(a) * 1.4]; };
    const relight = (k) => { const [x, z] = nearLamp(k); walk(x, z, 0.9); holdUse(L[k].x, L[k].z, 2.5, 0.25); };
    switch (s.id) {
      case 'leave': walk(m.x, m.z, 1.0, 10); tick({}, 0.5); break;
      case 'relightA': relight('A'); break;
      case 'relightB': relight('B'); break;
      case 'relightC': relight('C'); break;
      case 'beam': { const e = G.enemies.find((q) => !q.dead && q.type === 'wisp'); if (!e) { tick({}); break; } g.lookAt(e.x, e.z, -0.05); tick({ beam: true }, 0.05); break; }
      case 'ability': g.hold({ ab: [true, false] }); g.step(0.05); tick({}, 0.3); break;
      case 'plant': {
        const d = DATA.lamps.plantDistance, p = P(), a = Math.atan2(p.x - m.x, p.z - m.z);
        walk(m.x + Math.sin(a) * d, m.z + Math.cos(a) * d, 0.4);
        g.lookAt(m.x, m.z, -0.3); tick({ plantPressed: true }); tick({}, 0.5);
        break;
      }
      case 'bridge': relight('E'); break;
      case 'snuffer': { const c = L.C; walk(c.x - 3, c.z - 4, 1); g.lookAt(c.x, c.z, 0.1); tick({}, 0.2); break; }
      case 'cut': relight('C'); break;
      case 'loop': { const k = ['F', 'G', 'H', 'I'].find((q) => !(L[q].lit && L[q].connected)); if (k) relight(k); else tick({}, 0.3); break; }
      case 'strike': { const c = L.C; walk(c.x - 3, c.z - 4, 1); g.lookAt(c.x, c.z, 0.1); tick({}, 0.2); break; }
      case 'house': { const h = s.house; walk(h.lanternX - 1.2, h.lanternZ - 0.6, 0.6); holdUse(h.lanternX, h.lanternZ, 3, 0); break; }
      case 'embers': { if (m) walk(m.x, m.z, 0.3, 4); else tick({}, 0.2); break; }
      case 'card': { const p = P(); if ((p.connLevel || 0) < 1 && s.station) walk(s.station.x, s.station.z, 0.6, 6); g.pick(0); tick({}, 0.2); break; }
      case 'station': walk(m.x, m.z, 0.4, 10); tick({}, 0.5); break;
      case 'beaconLamp': relight('J'); break;
      case 'surge': {
        const foes = G.enemies.filter((q) => !q.dead && q.frShield), J = L.J;
        if (Math.hypot(P().x - J.x, P().z - J.z) > 5) { walk(J.x - 2, J.z - 3, 1.5, 3); break; }
        if (!foes.length) { tick({}, 0.2); break; }
        const p = P(); foes.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
        g.lookAt(foes[0].x, foes[0].z, -0.05); tick({ beam: P().heat < 0.85 }, 0.05);
        break;
      }
      case 'beacon': {
        if (m && m.kind !== 'beacon') { relight('J'); break; }
        const b = G.world.beacon; walk(b.useX, b.useZ, 0.6); holdUse(b.x, b.z, 2, 0); break;
      }
      case 'stand': {
        const b = G.world.beacon, foes = G.enemies.filter((q) => !q.dead);
        if (Math.hypot(P().x - b.x, P().z - b.z) > 6) { walk(b.useX, b.useZ, 1); break; }
        if (foes.length) { const f = foes[0]; g.lookAt(f.x, f.z, -0.05); tick({ beam: P().heat < 0.85 }, 0.1); } else tick({}, 0.25);
        break;
      }
      default: tick({}, 0.25);
    }
  }
  g.hold(null);
  return st();
}
tick({});   // the browser test lets the game run before it drives (the first beat's mark appears on a frame)
let info = st();
for (let guard = 0; guard < 80; guard++) {
  if (!info || info.done) break;
  const after = drive(info.id === 'surge' || info.id === 'stand' ? 60 : 45);
  if (after && after.id === info.id && !after.done) { console.log(JSON.stringify({ p: [G.player.x, G.player.z, G.player.oil, G.player.inMurk, G.player.alive], phase: G.phase, t: G.time, fr: after.t, stepT: after.stepT, mark: after.mark, paused: G.paused })); throw new Error(`stuck on step ${info.id}: ${after.caption}`); }
  info = after;
  if (G.phase === 'frDone' || G.phase === 'frEnd') break;
}
for (let i = 0; i < 40 && G.phase !== 'frEnd'; i++) g.step(0.1);
const fr = firstRoundInfo(G);
const file = path.join(root, 'godot/tests/traces/run_firstround.json');
writeFileSync(file, JSON.stringify({ seed: 1, cls: G.player.cls, firstRound: true, end: { phase: G.phase, steps: fr.log.map((e) => e.id) }, calls: calls.map(f64), snaps }));
console.log(`trace firstround: ${calls.length} calls, ${snaps.length} snapshots, phase ${G.phase}, ${fr.log.length} steps (${fr.log.map((e) => e.id).join(' > ')}), ${fr.t.toFixed(0)} s -> ${path.relative(root, file)}`);
