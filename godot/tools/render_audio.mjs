// Records the web game's synthesised sound to WAV files for the Godot port (M4). The web makes every sound live with
// WebAudio (probe/web/src/audio/audio.js); GDScript is too slow to synthesise that much at 44.1 kHz, so this runs the
// web's own code in headless Chromium with an OfflineAudioContext and saves what it plays:
//   sfx/<key>_<v>.wav   every one-shot (a few takes of the ones with random detail), at full level and centred
//   loop/<key>.wav      the ambience and beam beds, made seamless (Godot drives their levels, pitch and pan per frame)
//   mus/<key>.wav       the score's instrument notes (music.js voices), dry (Godot adds the street echo and the room)
// plus manifest.json. Output: godot/audio/bank/ (git-ignored, like the kit: run this after a fresh checkout).
// Usage: NODE_PATH=<a probe/node_modules with playwright> node godot/tools/render_audio.mjs [filter]
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const lib = require(path.join(root, 'probe/tests/lib.js'));
const OUT = path.join(root, 'godot/audio/bank');
const filter = process.argv[2] || '';
const SR = 44100;

// ---------------------------------------------------------------- what to record
// [key, seconds, takes, call]: call(a) runs on a fresh Audio at time 0. Positional sounds are called without a
// position (full level, centred): Godot applies distance and pan, as playAt does.
const S = [];
const add = (key, secs, takes, call) => S.push({ key, secs, takes, call: call || `a.${key}()` });
add('relight', 1.8, 3); add('plant', 1.2, 3); add('snuff', 0.9, 3); add('houseSaved', 4.6, 2); add('houseLost', 4, 2);
add('burst', 1.3, 4); add('crit', 0.45, 3); add('sizzle_0', 0.25, 4, 'a.sizzle(false)'); add('sizzle_1', 0.25, 4, 'a.sizzle(true)');
add('hurt', 0.55, 3); add('overheat', 1.7, 2); add('zap', 0.35, 3); add('bellLamp', 1.6, 3);
add('enemyDie_wisp', 0.45, 3, "a.enemyDie('wisp')"); add('enemyDie_other', 0.55, 3, "a.enemyDie('gloam')"); add('enemyDie_lampEater', 4.6, 1, "a.enemyDie('lampEater')");
add('growl_0', 0.75, 3, 'a.growl(false)'); add('growl_1', 1.7, 3, 'a.growl(true)');
for (const kind of ['gloam', 'lampEater', 'snuffer']) for (let i = 1; i <= 20; i++) add(`telegraph_${kind}_${i}`, i * 0.25 + 0.4, 1, `a.telegraph('${kind}', ${i * 0.25})`);
add('mirror', 0.9, 2); add('phase', 5.6, 1); add('ledger', 1.9, 1); add('slam_hi', 0.9, 2, 'a.slam(1)'); add('slam_lo', 0.6, 2, 'a.slam(0.5)');
add('gulp', 1.0, 2); add('snufferHiss', 1.5, 2); add('denied', 0.4, 1); add('click', 0.12, 3); add('beaconStart', 4.6, 1);
for (let i = 0; i < 7; i++) add(`beaconBell_${i}`, 3, 1, `a.beaconBell(${i})`);
add('dawn', 5.2, 1); add('snuffedOut', 4.6, 1); add('surgeWarn', 4.6, 1);
// the low-oil heartbeat and the beacon stand's machine, one part each (audio.js schedules them in update); the heartbeat at half level
add('heart_lub', 0.3, 3, "a.T({ f: 58, to: 40, dur: 0.17, peak: 0.5, a: 0.012, lp: 180 }); a.Nz({ type: 'lowpass', f: 150, to: 80, dur: 0.12, peak: 0.25, a: 0.01, buf: a.brownBuf })");
add('heart_dub', 0.3, 3, "a.T({ f: 52, to: 37, dur: 0.2, peak: 0.34, a: 0.014, lp: 160 }); a.Nz({ type: 'lowpass', f: 130, to: 70, dur: 0.12, peak: 0.15, a: 0.012, buf: a.brownBuf })");
add('stand_piston', 0.35, 3, "a.T({ f: 74, to: 46, dur: 0.18, peak: 0.12, a: 0.004 }); a.Nz({ type: 'lowpass', f: 900, to: 180, q: 0.8, dur: 0.22, peak: 0.09, buf: a.brownBuf })");
add('stand_steam', 0.2, 3, "a.Nz({ type: 'highpass', f: 3500, to: 2000, dur: 0.12, peak: 0.035 })");
add('stand_metal', 0.6, 4, 'a.metal(a.r(318, 326), 0.07, 0.35, 0, [1, 2.71, 5.1], a.sfx, 0.12)');
add('stand_tick', 0.08, 3, "a.T({ f: 2400 * a.r(0.97, 1.03), dur: 0.02, type: 'square', peak: 0.012, lp: 4000 })");
add('stand_bell', 3, 1, 'a.churchBell(98, 0.1, 0, 2.5, a.mus, 0.5)');
add('skitter_gloam', 2.6, 3, "a.skitter('gloam')"); add('skitter_wisp', 0.9, 4, "a.skitter('wisp')");
add('watcherCue', 2.2, 2); add('watcherScatter', 0.6, 2); add('watcherCommit', 0.7, 2); add('surgeSpent', 3.6, 1); add('partnerDown', 1.3, 1);
add('jump', 0.2, 2); add('land', 0.2, 2);
for (let i = 0; i < 5; i++) add(`emberGrab_${i}`, 1.3, 1, `a.emberStep = ${(i + 4) % 5}; a.emberGrab()`);
add('emberSpawn', 0.4, 1); add('barFull', 3, 1); add('cardTaken', 1.3, 1); add('abilityReady', 1.2, 1); add('abilityDenied', 0.15, 1);
add('oilFlask', 0.5, 2); add('mend', 1.0, 1); add('sanctuary', 3, 1); add('flare', 1.3, 2); add('throwWhoosh', 0.3, 2);
add('bellAbility', 4, 1); add('flash', 0.5, 2); add('overcharge', 0.6, 1); add('shutter', 0.35, 2); add('unshutter', 0.3, 2); add('lampPickup', 0.45, 2);
for (const n of [2, 3, 4]) add(`ratchet_${n}`, 0.45, 2, `a.ratchet(undefined, undefined, ${n})`);
add('springThunk', 0.45, 2); add('steamHiss', 0.7, 2); add('splice', 1.2, 2); add('decoyBurst', 0.7, 2); add('tripZap', 0.2, 2);
add('nightStart', 5, 1); add('win', 6.2, 1);
for (let h = 0; h < 15; h++) add(`relinkChime_${h}`, 1.3, 1, `a.relinkChime(${h})`);
add('cutTone', 1.5, 2, 'a.cutTone(99)');
add('beamOn', 0.16, 2, "a.Nz({ type: 'highpass', f: 2500, dur: 0.12, peak: 0.05 }); a.T({ f: 1400, dur: 0.03, type: 'square', peak: 0.015, lp: 3000 })");
add('beamOff', 0.25, 2, "a.Nz({ type: 'bandpass', f: 1800, to: 600, q: 1.2, dur: 0.18, peak: 0.04 })");

// loops: [key, seconds, setup] where setup turns on the parts to record (everything starts silent)
const L = [
  ['wind', 30, 'a.wind.g.gain.value = 0.12; a.wind2.g.gain.value = 0.1'],
  ['howl', 30, 'a.howl.g.gain.value = 1; a.howl2.g.gain.value = 0.6'],
  ['hiss', 4, 'a.hiss.g.gain.value = 1'],
  ['lamp', 12, 'a.lampHiss.g.gain.value = 0.035; a.lampFlame.g.gain.value = 0.16'],
  ['pour', 6, 'a.pour.g.gain.value = 1'],
  ['choir', 40, 'a.choir.gain.value = 1'],
  ['whisper', 30, 'a.whisper.gain.value = 1'],
  // the beam's roar and jet at three heats (Godot crossfades); its hum and whistle are pitched per frame
  ...[0, 0.5, 1].map((h) => [`beam_${h * 100}`, 6, `a.beamRoar.g.gain.value = ${0.11 + h * 0.05}; a.beamRoar.f.frequency.value = ${700 + h * 1100}; a.beamJet.g.gain.value = ${0.05 + h * 0.05}; a.beamJet.f.frequency.value = ${1500 + h * 1700}`]),
  ['hum', 2, 'a.beamHum.g.gain.value = 0.05; a.beamHum.osc.frequency.value = 68; a.beamHum.f.frequency.value = 380; a.beamHum2.g.gain.value = 0.02; a.beamHum2.osc.frequency.value = 136'],
  ['whistle', 2, 'a.whistle.g.gain.value = 1; a.whistle.osc.frequency.value = 1700'],
];

// the score's voices (music.js), dry and at a fixed level (Godot scales them): [key, seconds, call, stereo].
// call runs with mu = music.js's voice functions and D = the output; notes are pitched from the nearest recorded one.
const MU = [];
const mu = (key, secs, call, stereo = false) => MU.push({ key, secs, call, stereo });
for (const [d, lo, hi] of [[1.8, 48, 105], [0.9, 48, 105], [0.25, 72, 93], [2.4, 54, 96]])
  for (let m = lo; m <= hi; m += 3) mu(`key_${m}_${Math.round(d * 100)}`, d + 0.3, `mu.keyNote(${m}, 0.02, 0.5, D, 0, ${d})`);
for (const [m, d] of [[41, 6], [46, 6], [45, 6], [48, 6], [55, 6], [40, 6], [36, 7], [43, 7], [33, 7], [34, 6]])
  mu(`bell_${m}_${d}`, d + 0.3, `mu.bellNote(${m}, 0.02, 0.35, D, ${d})`);
for (const [f0, f1, d, nz] of [[112, 104, 0.9, 0.35], [112, 104, 0.6, 0.3], [110, 58, 0.45, 0.5], [80, 50, 1.0, 0.25], [120, 58, 0.55, 0.6], [170, 95, 0.3, 0.7], [80, 52, 0.5, 0.3], [72, 48, 0.45, 0.2]])
  mu(`thump_${f0}_${f1}_${Math.round(d * 100)}`, d + 0.3, `mu.thump(0.02, 0.5, ${f0}, ${f1}, ${d}, D, ${nz})`);
const plucks = [];
for (const b of [1, 0.5]) for (const m of [45, 57, 58, 60, 63, 64]) plucks.push([m, 0.28, b]);
for (const b of [0.3, 0.53, 0.77, 1]) for (const m of [29, 31, 33, 38]) plucks.push([m, 0.5, b]);
for (const m of [40, 41, 43, 45, 46]) plucks.push([m, 0.42, 0.6]);
for (const m of [52, 53, 55, 57, 58]) plucks.push([m, 0.3, 0.9]);
plucks.push([45, 1.8, 0.4], [33, 2.2, 0.3]);
for (const [m, d, b] of plucks) mu(`pluck_${m}_${Math.round(d * 100)}_${Math.round(b * 100)}`, d + 0.3, `mu.pluck(${m}, 0.02, 0.5, ${d}, D, ${b})`);
for (let v = 0; v < 6; v++) mu(`creak_${v}`, 2.4, 'mu.creak(0.02, 0.5, Math.random() * 1.6 - 0.8)', true);
for (let v = 0; v < 6; v++) mu(`breath_${v}`, 7.5, 'mu.breath(0.02, 0.5)', true);
// the sustained voices are loops Godot pitches and shapes: band-limited oscillators (one cycle count per second) and the bowed glass
const MUL = [];
for (const f of [55, 110, 220, 440, 880]) MUL.push([`saw_${f}`, 1, `osc('sawtooth', ${f})`]);
MUL.push(['tri_110', 1, "osc('triangle', 110)"], ['sine_220', 1, "osc('sine', 220)"], ['glass', 10, "osc('sine', 440); osc('sine', 880.9, 0.18)"]);

// ---------------------------------------------------------------- the page side
const PAGE = `
const SR = ${SR};
const { Audio } = await import('/src/audio/audio.js');
function fresh(secs) {
  const ctx = new OfflineAudioContext(2, Math.ceil(secs * SR), SR);
  window.AudioContext = function () { return ctx; };
  const a = new Audio(); a._build();
  a.master.disconnect(); a.master.gain.value = 1; a.master.connect(ctx.destination);   // no limiter: Godot's master has one
  return a;
}
function wav(chs, n) {
  const C = chs.length, B = C * 2, b = new ArrayBuffer(44 + n * B), v = new DataView(b);
  const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * B, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, C, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * B, true); v.setUint16(32, B, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * B, true);
  let peak = 0;
  for (let i = 0; i < n; i++) for (let c = 0; c < C; c++) { const x = chs[c][i]; peak = Math.max(peak, Math.abs(x)); v.setInt16(44 + i * B + c * 2, Math.max(-32767, Math.min(32767, Math.round(x * 32767))), true); }
  let bin = ''; const u = new Uint8Array(b); for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return { b64: btoa(bin), peak, secs: n / SR };
}
window.renderSfx = async (secs, call) => {
  const a = fresh(secs + 2.3); a.G = null;   // + the room's 2.2 s tail
  new Function('a', call)(a);
  const buf = await a.ctx.startRendering(), chs = [buf.getChannelData(0), buf.getChannelData(1)];
  let n = buf.length; while (n > 1 && Math.abs(chs[0][n - 1]) < 1e-4 && Math.abs(chs[1][n - 1]) < 1e-4) n--;   // trim the silent tail
  const F = Math.min(n, 441); for (let c = 0; c < 2; c++) for (let i = 0; i < F; i++) chs[c][n - F + i] *= 1 - i / F;
  return wav(chs, n);
};
window.renderLoop = async (secs, setup) => {
  const X = Math.floor(SR * 0.5), N = Math.floor(secs * SR);
  const a = fresh(secs + 2.5);
  new Function('a', setup)(a);
  const buf = await a.ctx.startRendering(), off = Math.floor(SR * 1.5);   // skip the start (filters and LFOs settling)
  const out = [new Float32Array(N), new Float32Array(N)];
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c);
    for (let i = 0; i < N; i++) out[c][i] = d[off + i];
    for (let i = 0; i < X; i++) { const k = i / X; out[c][i] = d[off + i] * k + d[off + N + i] * (1 - k); } }   // seamless at N
  return wav(out, N);
};
// music.js with its voice functions opened up (they are private to the module)
const src = await (await fetch('/src/audio/music.js')).text();
const mod = src + '\\nexport function __init(ctx) { M = build(ctx, ctx.destination, {}); M.rng = Math.random; return M; }\\nexport { padNote, keyNote, glassNote, bellNote, thump, pluck, creak, breath };';
const mu = await import(URL.createObjectURL(new Blob([mod], { type: 'text/javascript' })));
const trim = (chs, n) => { while (n > 1 && chs.every((c) => Math.abs(c[n - 1]) < 1e-4)) n--; const F = Math.min(n, 441); for (const c of chs) for (let i = 0; i < F; i++) c[n - F + i] *= 1 - i / F; return n; };
window.renderMus = async (secs, call, stereo) => {
  const ctx = new OfflineAudioContext(stereo ? 2 : 1, Math.ceil(secs * SR), SR);
  const M = mu.__init(ctx), D = ctx.createGain(); D.connect(ctx.destination);
  M.lay.amb = D;   // creak and breath play into the ambience layer
  new Function('mu', 'D', call)(mu, D);
  const buf = await ctx.startRendering(), chs = stereo ? [buf.getChannelData(0), buf.getChannelData(1)] : [buf.getChannelData(0)];
  return wav(chs, trim(chs, buf.length));
};
window.renderOsc = async (secs, call) => {
  const N = Math.round(secs * SR), ctx = new OfflineAudioContext(1, N * 2, SR);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 9000; lp.Q.value = 0.5;   // headroom for pitching up to 2x
  const lp2 = ctx.createBiquadFilter(); lp2.type = 'lowpass'; lp2.frequency.value = 9000; lp2.Q.value = 0.5; lp.connect(lp2); lp2.connect(ctx.destination);
  const osc = (type, f, g = 1) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const a = ctx.createGain(); a.gain.value = g * 0.5; o.connect(a); a.connect(lp); o.start(0); };
  new Function('osc', call)(osc);
  // whole cycles in secs: render twice that and keep the second half (past the filters' settling), which loops exactly
  const buf = await ctx.startRendering();
  return wav([buf.getChannelData(0).subarray(N)], N);
};
`;

const srv = await lib.serve(), browser = await lib.launch();
const page = await lib.newPage(browser, { width: 200, height: 200 });
await page.goto(srv.base + 'index.html#test');
await page.evaluate(`(async () => { ${PAGE} })()`);
const manifest = fs.existsSync(path.join(OUT, 'manifest.json')) ? JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.json'), 'utf8')) : { sfx: {}, loop: {}, mus: {} };
for (const d of ['sfx', 'loop', 'mus']) fs.mkdirSync(path.join(OUT, d), { recursive: true });
let n = 0, bytes = 0;
const save = (rel, r) => { const buf = Buffer.from(r.b64, 'base64'); fs.writeFileSync(path.join(OUT, rel), buf); n++; bytes += buf.length; };
for (const s of S) {
  if (filter && !s.key.includes(filter)) continue;
  let peak = 0;
  for (let v = 0; v < s.takes; v++) { const r = await page.evaluate(([secs, call]) => renderSfx(secs, call), [s.secs, s.call]); save(`sfx/${s.key}_${v}.wav`, r); peak = Math.max(peak, r.peak); }
  manifest.sfx[s.key] = { takes: s.takes };
  if (peak >= 0.999) console.log('clipped:', s.key, peak.toFixed(2));
}
for (const [key, secs, setup] of L) {
  if (filter && !key.includes(filter)) continue;
  const r = await page.evaluate(([secs, setup]) => renderLoop(secs, setup), [secs, setup]); save(`loop/${key}.wav`, r);
  manifest.loop[key] = { secs };
}
for (const m of MU) {
  if (filter && !m.key.includes(filter)) continue;
  const r = await page.evaluate(([secs, call, st]) => renderMus(secs, call, st), [m.secs, m.call, m.stereo]); save(`mus/${m.key}.wav`, r);
  manifest.mus[m.key] = 1;
  if (r.peak >= 0.999) console.log('clipped:', m.key, r.peak.toFixed(2));
}
for (const [key, secs, call] of MUL) {
  if (filter && !key.includes(filter)) continue;
  const r = await page.evaluate(([secs, call]) => renderOsc(secs, call), [secs, call]); save(`mus/${key}.wav`, r);
  manifest.mus[key] = 1;
}
if (page.errs.length) console.log(page.errs.join('\n'));
fs.writeFileSync(path.join(OUT, 'manifest.json'), JSON.stringify(manifest, null, 1));
console.log(`wrote ${n} files, ${(bytes / 1e6).toFixed(1)} MB, to ${OUT}`);
await browser.close(); await srv.close();
