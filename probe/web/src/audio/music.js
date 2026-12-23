// Adaptive generative score for The Lamplighters. Everything is synthesised (no files, no requests) and scheduled
// with a short look-ahead from updateMusic(), which the main loop calls once a frame.
//
// API
//   initMusic(ctx, bus, { verb, audio })  idempotent; builds the graph into `bus` (a gain that feeds the master + limiter).
//                                          verb: optional ConvolverNode to share; audio: the Audio instance (ducking hook).
//   updateMusic(state, dt)                 state from gameMusicState(G, audio) (or any object with the same fields)
//   setMusicVolume(v)                      0..1, works before init (remembered)
//   setMusicMode(m)                        v8.8: 'full' (the score) | 'ambient' (no melody: drones, creaks, the Murk's
//                                          breath, swelling with danger and surges) | 'off'. Works before init.
//   stinger(name)                          'beacon' | 'lose' | 'dawn' | 'victory' | 'surgeEnd'
//   duckMusic(depth, holdSeconds)          pull the score down under a gameplay cue (also driven by audio cue names)
//   musicInfo()                            QA: mode, layer levels, voices
//
// Graph:  drone ─┐
//         pad ─LP┤
//         keys ──┼─> mix ─> gate (hush / phase) ─┐
//         glass ─┤        └─> echo (street delay) ┘
//         bell ─LP┤                                ├─> duck ─> vol (Music slider) ─> bus (master, limiter)
//         perc ──┤                                 │                         └─> verb send (shared smog room)
//         pluck ─┘                     sting ──────┘   (stingers skip the hush gate)
//
// Harmony: home is A minor (the Murk choir sits on A/Bb). Light pulls it toward C major (the game's good-news cues:
// houseSaved, dawn, relink chimes are all C/G major); dark pulls it toward A phrygian (the Bb rub). Brightness also rises
// with reclaimed ground and the night number.

const AMB = { warmUp: 20, warmDown: 28, dread: 9 }; // v8.4 ambient pacing (seconds)
const LOOK = 0.25;           // s scheduled ahead (at least: see lookAhead())
const LOOK_MAX = 1.6;        // v8.8: slow or stalled frames stretch the look-ahead up to this (no gaps between calls)
const MAX_VOICES = 44;
const VOL_DEFAULT = 0.6;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;

// chords: r = root in semitones above A, iv = intervals from the root, dark/warm = weights at brightness 0 / 1
const CHORDS = {
  Am7:   { r: 0,  iv: [0, 3, 7, 10], dark: 3,   warm: 2 },
  Amb9:  { r: 0,  iv: [0, 1, 7, 15], dark: 1.6, warm: 0 },
  Bbmaj: { r: 1,  iv: [0, 4, 7, 18], dark: 2.4, warm: 0 },
  C:     { r: 3,  iv: [0, 4, 7, 14], dark: 0.2, warm: 3 },
  Dm9:   { r: 5,  iv: [0, 3, 7, 14], dark: 1.4, warm: 1.6 },
  Em:    { r: 7,  iv: [0, 3, 7, 10], dark: 1,   warm: 0.8 },
  Fmaj7: { r: 8,  iv: [0, 4, 7, 11], dark: 1.2, warm: 2.6 },
  G6:    { r: 10, iv: [0, 4, 7, 9],  dark: 0.2, warm: 2 },
  Gsus:  { r: 10, iv: [0, 5, 7, 14], dark: 0,   warm: 0 },
  Cmaj9: { r: 3,  iv: [0, 4, 7, 11, 14], dark: 0, warm: 0 },
};
const SCALES = { phrygian: [0, 1, 3, 5, 7, 8, 10], aeolian: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10] };
// the theme ("the lamplighter's round"): A minor, then answered; the dawn plays it in C major
const THEME = [[69, 1], [72, 1], [76, 1], [74, 1], [72, 1], [71, 1], [69, 2], [65, 1], [69, 1], [72, 1], [71, 1], [67, 1], [69, 1], [64, 2]];
const THEME_MAJ = [[72, 1], [76, 1], [79, 1], [77, 1], [76, 1], [74, 1], [72, 2], [69, 1], [72, 1], [76, 1], [74, 1], [71, 1], [72, 1], [67, 2]];
const TITLE_PROG = ['Am7', 'Fmaj7', 'C', 'G6'];
const DAWN_PROG = ['Cmaj9', 'Fmaj7', 'Am7', 'Gsus', 'C'];
const STAND_PROG = ['Am7', 'Fmaj7', 'G6', 'Am7', 'Dm9', 'G6'];   // one per beacon bell (A B C D E G)

let volWanted = VOL_DEFAULT;
export const MUSIC_MODES = ['full', 'ambient', 'off'];
export const MUSIC_MODE_DEFAULT = 'ambient';   // v8.8: testers asked for ambience over melody; Full is one click away
let modeWanted = MUSIC_MODE_DEFAULT;
let M = null;          // the live music state (null until initMusic)
let failed = false;

// seeded PRNG (mulberry32)
function makeRng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export function setMusicVolume(v) {
  v = Number(v); if (!Number.isFinite(v)) return;
  volWanted = clamp01(v);
  if (M) M.vol.gain.setTargetAtTime(modeWanted === 'off' ? 0 : volWanted, M.ctx.currentTime, 0.05);
}
export function getMusicVolume() { return volWanted; }
export function setMusicMode(m) {
  if (!MUSIC_MODES.includes(m)) return;
  modeWanted = m;
  if (M) { M.vol.gain.setTargetAtTime(m === 'off' ? 0 : volWanted, M.ctx.currentTime, 0.3); M.mode = ''; }   // re-enter the mode: drop queued phrases
}
export function getMusicMode() { return modeWanted; }

export function initMusic(ctx, bus, opts = {}) {
  if (failed || !ctx || !bus) return;
  if (M && M.ctx === ctx) return;
  try { M = build(ctx, bus, opts); } catch (e) { failed = true; M = null; console.warn('music unavailable', e); }
}

function build(ctx, bus, opts) {
  const g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
  const vol = g(modeWanted === 'off' ? 0 : volWanted, bus);
  if (opts.verb) { const s = g(0.35, opts.verb); vol.connect(s); }
  const duck = g(1, vol);
  const gate = g(0, duck);
  const sting = g(0.9, duck);
  // keep sub-bass off the shared limiter (the drone's A1 still passes)
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 42; hp.Q.value = 0.6; hp.connect(gate);
  const mix = g(1, hp);
  // street echo: a dark feedback delay for the music box and bells
  const echo = ctx.createDelay(1.5); echo.delayTime.value = 0.43;
  const efb = g(0.32), elp = ctx.createBiquadFilter(); elp.type = 'lowpass'; elp.frequency.value = 1900;
  echo.connect(elp); elp.connect(efb); efb.connect(echo); const eout = g(0.5, mix); elp.connect(eout);
  const echoIn = g(1, echo);
  const lay = {
    drone: g(0, mix), pad: g(0), keys: g(0, mix), glass: g(0, mix), bell: g(0), perc: g(0, mix), pluck: g(0, mix),
    amb: g(0, mix), dread: g(0, mix),   // v8.8 Ambient: one-shot creaks / knocks / breath, and the low dread cluster
  };
  lay.amb.connect(echoIn);
  lay.keys.connect(echoIn); const glassEcho = g(0.5, echoIn); lay.glass.connect(glassEcho);
  const padLP = ctx.createBiquadFilter(); padLP.type = 'lowpass'; padLP.frequency.value = 900; padLP.Q.value = 0.5;
  lay.pad.connect(padLP); padLP.connect(mix);
  const bellLP = ctx.createBiquadFilter(); bellLP.type = 'lowpass'; bellLP.frequency.value = 1700;
  lay.bell.connect(bellLP); bellLP.connect(mix); const bellEcho = g(0.6, echoIn); bellLP.connect(bellEcho);

  // drone: A1 pair (detune spreads in the dark) + a fifth, through a slow lowpass
  const droneLP = ctx.createBiquadFilter(); droneLP.type = 'lowpass'; droneLP.frequency.value = 320; droneLP.Q.value = 0.7;
  droneLP.connect(lay.drone);
  const drone = [];
  for (const [type, f, amp] of [['sawtooth', 55, 0.09], ['sawtooth', 55, 0.09], ['triangle', 110, 0.13], ['sine', 82.41, 0.0]]) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
    const a = g(amp, droneLP); o.connect(a); o.start(); drone.push({ o, a });
  }
  const lfo = (rate, depth, param) => { const o = ctx.createOscillator(); o.frequency.value = rate; const d = g(depth, param); o.connect(d); o.start(); return d; };
  const droneWob = [lfo(0.07, 3, drone[0].o.detune), lfo(0.053, 3, drone[1].o.detune)];
  lfo(0.031, 120, droneLP.frequency);

  // v8.8 Ambient: the dread cluster, A2 against Bb2 (a slow, sick beat) and a tritone, bowed through a drifting band so it
  // carries on small speakers; it swells with danger and surges
  const dreadBP = ctx.createBiquadFilter(); dreadBP.type = 'bandpass'; dreadBP.frequency.value = 420; dreadBP.Q.value = 1.1; dreadBP.connect(lay.dread);
  const dreadO = [];
  for (const [type, f, amp] of [['sawtooth', 110, 0.07], ['sawtooth', 116.54, 0.055], ['triangle', 155.56, 0.05], ['sine', 220.6, 0.03]]) {
    const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const a = g(amp, dreadBP); o.connect(a); o.start(); dreadO.push(o);
  }
  lfo(0.023, 160, dreadBP.frequency); lfo(0.09, 6, dreadO[0].detune); lfo(0.061, 9, dreadO[1].detune);
  const dreadTrem = g(0, lay.dread.gain); // a slow breathing tremolo on the cluster (depth set per frame)
  const tremSrc = ctx.createOscillator(); tremSrc.frequency.value = 0.13; tremSrc.connect(dreadTrem); tremSrc.start();

  // short noise for felt mallets / toms
  const nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
  { const d = nb.getChannelData(0); const r = makeRng(7); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }

  const m = {
    ctx, bus, vol, duck, gate, sting, mix, lay, padLP, bellLP, droneLP, drone, droneWob, noise: nb, dreadBP, dreadTrem,
    creakT: 0, knockT: 0, breathT: 0, ambBellT: 0,
    ends: [], queue: [], rng: makeRng(1), seed: -1, night: -1,
    mode: '', prevPhase: '', modeT: 0, lastT: ctx.currentTime,
    w: 0.5, dread: 0.5, bright: 0.3, chord: 'Am7', chordEnd: 0, chordStep: 0,
    motifT: 0, phrase: 0, mel: 69, bellT: 0, pulseT: 0, gridT: 0, gridStep: 0, themeT: 0, themeN: 0,
    tension: 0, surgeWas: null, standStage: -1, duckUntil: 0, levels: {},
  };
  if (opts.audio) {
    const prev = opts.audio.onCue;
    opts.audio.onCue = (name, args) => { if (prev) prev(name, args); onCue(name, args); };
  }
  return m;
}

// ---------------------------------------------------------------- ducking under gameplay cues
// depth = gain multiplier while ducked, hold = s before it recovers
const DUCK = {
  telegraph: [0.35, 0.9], surgeWarn: [0.3, 3.2], snufferHiss: [0.45, 1.0], watcherCue: [0.5, 1.6],
  growl: [0.6, 0.8], hurt: [0.6, 0.35], overheat: [0.6, 0.9], partnerDown: [0.45, 1.0], watcherCommit: [0.55, 0.6],
  lowOil: [0.6, 1.4],   // v8.9.5: sent once a beat by the low-oil heartbeat under 10 oil
};
function onCue(name, args) {
  const d = DUCK[name]; if (!d) return;
  let [depth, hold] = d;
  if (name === 'telegraph' && args && args[0] === 'lampEater') { depth = 0.3; hold = 1.3; }
  if (name === 'growl' && !(args && args[0])) return; // only the big growl
  duckMusic(depth, hold);
}
export function duckMusic(depth = 0.5, hold = 0.8) {
  if (!M) return;
  const t = M.ctx.currentTime, p = M.duck.gain;
  M.duckDepth = t < M.duckUntil ? Math.min(M.duckDepth, depth) : depth;   // overlapping cues: deepest wins, longest hold
  M.duckUntil = Math.max(M.duckUntil, t + hold);
  p.cancelScheduledValues(t);
  p.setTargetAtTime(M.duckDepth, t, 0.03);
  p.setTargetAtTime(1, M.duckUntil, 0.45);
}

// ---------------------------------------------------------------- voices
function voice(end, prio = 0) {
  const t = M.ctx.currentTime;
  if (M.ends.length >= MAX_VOICES) M.ends = M.ends.filter((e) => e > t);
  // v8.8: a dropped chord note left the pad silent for a whole 14-22 s chord; chords get a little headroom over the cap
  if (M.ends.length >= MAX_VOICES + (prio ? 8 : 0)) return false;
  M.ends.push(end); return true;
}
function env(t, a, peak, hold, rel) {
  const n = M.ctx.createGain(), p = n.gain;
  p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) p.setValueAtTime(peak, t + a + hold);
  p.setTargetAtTime(0, t + a + Math.max(0, hold), rel / 4);
  return n;
}
function osc(type, f, t, end, dest, det = 0) {
  const o = M.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); if (det) o.detune.value = det;
  o.connect(dest); o.start(t); o.stop(end); return o;
}
// harmonium reed: two detuned saws
function padNote(mid, t, dur, amp, dest = M.lay.pad, det = 0) {
  const a = 1.6, rel = 2.6, end = t + dur + rel + 0.2; if (!voice(end, 1)) return;
  const e = env(t, a, amp, Math.max(0, dur - a), rel); e.connect(dest);
  osc('sawtooth', mtof(mid), t, end, e, -5 + det); osc('sawtooth', mtof(mid), t, end, e, 5 + det);
}
// music box / celesta: fundamental + struck partial
function keyNote(mid, t, amp, dest = M.lay.keys, det = 0, dur = 1.8) {
  const end = t + dur + 0.1; if (!voice(end)) return;
  const f = mtof(mid);
  const e = env(t, 0.003, amp, 0, dur); e.connect(dest); osc('sine', f, t, end, e, det);
  const e2 = env(t, 0.002, amp * 0.22, 0, dur * 0.22); e2.connect(dest); osc('sine', f * 4.01, t, t + dur * 0.4, e2, det);
}
// bowed glass: two sines a fraction of a Hz apart (slow beating), soft attack
function glassNote(mid, t, dur, amp, dest = M.lay.glass, glideTo = 0) {
  const a = Math.min(1.0, dur * 0.4), rel = 1.4, end = t + dur + rel + 0.1; if (!voice(end)) return;
  const f = mtof(mid), e = env(t, a, amp, Math.max(0, dur - a), rel); e.connect(dest);
  const o1 = osc('sine', f, t, end, e), o2 = osc('sine', f * 2 + 0.9, t, end, e);
  const h = M.ctx.createGain(); h.gain.value = 0.18; o2.disconnect(); o2.connect(h); h.connect(e);
  if (glideTo) { const f2 = mtof(glideTo); o1.frequency.setValueAtTime(f, t + a); o1.frequency.exponentialRampToValueAtTime(f2, t + dur); o2.frequency.setValueAtTime(f * 2 + 0.9, t + a); o2.frequency.exponentialRampToValueAtTime(f2 * 2 + 0.9, t + dur); }
}
// distant church bell (hum, prime, minor tierce, quint, nominal)
function bellNote(mid, t, amp, dest = M.lay.bell, dur = 6) {
  const end = t + dur + 0.1; if (!voice(end)) return;
  const f = mtof(mid);
  for (const [k, a, d] of [[0.5, 1, 1], [1, 0.6, 0.75], [1.19, 0.45, 0.55], [1.5, 0.25, 0.4], [2, 0.4, 0.35], [2.98, 0.12, 0.2]]) {
    const e = env(t, 0.004, amp * a, 0, dur * d); e.connect(dest); osc('sine', f * k, t, t + dur * d + 0.1, e);
  }
}
// felt thump (dark pulse) / tom (tension, boss)
function thump(t, amp, f0 = 68, f1 = 44, dur = 0.7, dest = M.lay.perc, noise = 0.25) {
  const end = t + dur + 0.1; if (!voice(end)) return;
  const e = env(t, 0.006, amp, 0, dur); e.connect(dest);
  const o = osc('sine', f0, t, end, e); o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.5);
  if (noise > 0) {
    const s = M.ctx.createBufferSource(); s.buffer = M.noise; const lp = M.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    const en = env(t, 0.002, amp * noise, 0, 0.12); s.connect(lp); lp.connect(en); en.connect(dest); s.start(t); s.stop(t + 0.3);
  }
}
// low bowed/plucked string for ostinati
function pluck(mid, t, amp, dur = 0.32, dest = M.lay.pluck, bright = 1) {
  const end = t + dur + 0.15; if (!voice(end)) return;
  const f = M.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 2;
  f.frequency.setValueAtTime(600 + 1400 * bright, t); f.frequency.exponentialRampToValueAtTime(180, t + dur);
  const e = env(t, 0.005, amp, 0, dur); f.connect(e); e.connect(dest);
  osc('sawtooth', mtof(mid), t, end, f);
}

// phrase notes go through a small queue (flushed LOOK s ahead) so a mode change can drop the rest of a phrase
function q(t, fn) { M.queue.push([t, fn]); }
function flush(horizon) {
  if (!M.queue.length) return;
  const keep = [];
  for (const e of M.queue) { if (e[0] < horizon) e[1](); else keep.push(e); }
  M.queue = keep;
}

// ---------------------------------------------------------------- harmony helpers
function pickChord(b, avoid) {
  const r = M.rng; let tot = 0; const ws = [];
  for (const k in CHORDS) { if (k === avoid) { ws.push(0); continue; } const c = CHORDS[k]; const w = Math.max(0, lerp(c.dark, c.warm, b)); ws.push(w); tot += w; }
  let x = r() * tot, i = 0;
  for (const k in CHORDS) { x -= ws[i++]; if (x <= 0 && ws[i - 1] > 0) return k; }
  return 'Am7';
}
function voicing(name) {
  const c = CHORDS[name]; let root = 45 + c.r; if (root > 51) root -= 12;   // roots F2..C3
  return c.iv.map((iv, i) => root + iv + (i > 0 ? 12 : 0));
}
function scaleFor(b) { return b < 0.3 ? SCALES.phrygian : b > 0.85 ? SCALES.dorian : SCALES.aeolian; }
function allowed(chordName, b) {
  const c = CHORDS[chordName], sc = scaleFor(b), set = new Map();
  for (const s of sc) set.set(s % 12, 1);
  for (const iv of c.iv) set.set((c.r + iv) % 12, 3.5);
  return set;
}
function nextMel(cur, lo, hi, chordName, b) {
  const set = allowed(chordName, b), r = M.rng, cands = [];
  for (let m = Math.max(lo, cur - 7); m <= Math.min(hi, cur + 7); m++) {
    const w = set.get((m - 57 + 120) % 12); if (!w) continue;
    const d = Math.abs(m - cur); const step = d === 0 ? 0.3 : d <= 2 ? 3 : d <= 4 ? 1.6 : d === 5 || d === 7 ? 0.9 : 0.4;
    cands.push([m, w * step]);
  }
  let tot = 0; for (const c of cands) tot += c[1];
  let x = r() * tot; for (const c of cands) { x -= c[1]; if (x <= 0) return c[0]; }
  return cur;
}
function schedChord(name, t, dur, amp, det = 0) {
  M.chord = name;
  voicing(name).forEach((mid, i) => padNote(mid, t + i * 0.03, dur, amp * (i === 0 ? 0.7 : 0.8), M.lay.pad, det ? (M.rng() * 2 - 1) * det : 0));
}

// ---------------------------------------------------------------- state from the game (defensive: every field optional)
export function gameMusicState(G, audio) {
  const P = (G && G.player) || {}, W = G && G.world, S = (G && G.surge) || {};
  const maxOil = (G && G.stats0 && G.stats0.maxOil) || 100;
  let near = 0;
  if (G && G.enemies && P.x !== undefined) for (const e of G.enemies) {
    if (e.dead || (e.rise !== undefined && e.rise < 1)) continue;
    const dx = e.x - P.x, dz = e.z - P.z; if (dx * dx + dz * dz < 144) near++;
  }
  const hearthD = W && W.hearth && P.x !== undefined ? Math.hypot(W.hearth.x - P.x, W.hearth.z - P.z) : 99;
  let grid = null;
  if (audio && G && G.phase === 'stand' && audio.beatT) {
    const lost = Math.min(4, (G.nightStats && G.nightStats.lost) || 0), prog = (W && W.beacon && W.beacon.progress) || 0;
    grid = { t: audio.beatT, step: audio.step || 0, dur: 60 / (84 + lost * 9 + prog * 14) / 2 }; // the stand pistons' 8th-note grid (audio.js)
  }
  return {
    phase: (G && G.phase) || 'title', paused: !!(G && G.paused), alive: P.alive !== false,
    light: P.connLevel || 0, inCut: !!P.inCut, oil: clamp01((P.oil ?? maxOil) / maxOil),
    hush: !!S.hush, surge: S.cur ? S.cur.phase : null, surgeK: S.intensity || 0,
    near, reclaimed: (G && G.chain && G.chain.reclaimed) || 0, night: (G && G.night) || 0,
    beacon: (W && W.beacon && W.beacon.progress) || 0, bossDying: !!(G && G.bossDeadT), hearthD,
    seed: (G && G.seed) || 1, grid,
  };
}

// ---------------------------------------------------------------- the per-frame conductor
const PHASE_MODE = { title: 'title', walk: 'walk', intro: 'walk', stand: 'stand', bossIntro: 'boss', boss: 'boss', dawnT: 'dawn', dawn: 'dawn', win: 'dawn', snuffed: 'lose', lose: 'lose' };

export function updateMusic(s, dtIn) {
  if (!M || !s) return;
  M.calls = (M.calls || 0) + 1; M.lastCall = M.ctx.currentTime;
  try { conduct(s, dtIn); } catch (e) { if (!M.warned) { M.warned = true; console.warn('music:', e); } }
}

// v8.8 music gaps: the score was scheduled only 0.25 s ahead, once per animation frame. Any frame slower than that (a weak
// GPU at a few fps, a night being built, a GC pause) or no frames at all (a co-op host's hidden tab) left the score with
// nothing queued: notes went missing, grids reset and the music fell silent until frames came back. Now the look-ahead
// follows the recent gap between calls (x1.5, up to LOOK_MAX), and main.js also calls updateMusic from a timer when
// frames stall, so there is always enough scheduled to reach the next call.
function lookAhead(gap) {
  M.gapMax = Math.max(gap, (M.gapMax || 0) * 0.995);   // slowly forgets a past hitch
  return Math.min(LOOK_MAX, Math.max(LOOK, M.gapMax * 1.5 + 0.05));
}

function conduct(s) {
  const ctx = M.ctx, now = ctx.currentTime;
  const gap = now - M.lastT;
  let dt = gap; M.lastT = now; if (!(dt >= 0) || dt > 0.5) dt = 0.016;
  M.look = lookAhead(gap >= 0 && gap < 5 ? gap : 0);
  // reseed per run / night so a seed always plays its own score
  if (s.seed !== M.seed || s.night !== M.night) { M.seed = s.seed; M.night = s.night; M.rng = makeRng((s.seed * 7919 + s.night * 104729 + 17) >>> 0); }

  const mode = s.bossDying ? 'dawn' : (PHASE_MODE[s.phase] || 'walk');
  // phase transitions -> stingers
  if (s.phase !== M.prevPhase) {
    const p = M.prevPhase;
    if (p === 'stand' && (s.phase === 'bossIntro' || s.phase === 'dawnT')) stinger('beacon');
    if (s.phase === 'snuffed' || (s.phase === 'lose' && p !== 'snuffed')) stinger('lose');
    if (s.phase === 'walk' && p !== 'walk') { M.chord = 'Am7'; M.chordEnd = now + 1.5; M.motifT = now + 4; M.tension = 0; }
    M.prevPhase = s.phase;
  }
  if (s.bossDying && !M.victory) { M.victory = true; stinger('victory'); }
  if (!s.bossDying) M.victory = false;
  if (mode !== M.mode) { M.mode = mode; M.modeT = 0; M.queue.length = 0; M.chordEnd = Math.min(M.chordEnd, now + 0.6); M.themeN = 0; M.themeT = now + (mode === 'dawn' ? 2.2 : 1.0); M.gridT = 0; M.standStage = -1; }
  M.modeT += dt;

  // continuous drivers (smoothed)
  let wT = s.light >= 2 ? 1 : s.light === 1 ? 0.55 : 0;
  if (s.inCut) wT *= 0.5;
  if (s.hearthD < 12) wT = Math.min(1, wT + 0.35 * (1 - s.hearthD / 12));
  if (!s.alive) wT = 0;
  M.w += (wT - M.w) * Math.min(1, dt / (wT > M.w ? AMB.warmUp : AMB.warmDown)); // v8.4: slow ambient mood, not a light switch
  const danger = clamp01(s.near / 5) * 0.6 + (1 - s.oil) * 0.4;
  const dT = clamp01(0.3 + (1 - M.w) * 0.45 + danger * 0.35);
  M.dread += (dT - M.dread) * Math.min(1, dt / AMB.dread);
  const prog = clamp01(s.reclaimed * 1.4) * 0.6 + Math.min(2, s.night) * 0.2;          // a run brightens slowly
  M.bright = clamp01(0.05 + 0.3 * M.w + 0.25 * prog - 0.2 * danger);
  const tempo = 1 + 0.08 * prog;
  const w = M.w, d = M.dread, b = M.bright;

  // surge tension envelope (rises over the 5 s warning, full while rolling, ~5 s release)
  const tensT = mode === 'walk' && s.surge ? (s.surge === 'roll' ? 1 : 0.55) : 0;
  M.tension += (tensT - M.tension) * Math.min(1, dt / (tensT > M.tension ? 1.6 : 4));
  if (M.surgeWas && !s.surge && mode === 'walk') stinger('surgeEnd');
  M.surgeWas = s.surge;

  // layer targets per mode
  const L = { drone: 0, pad: 0, keys: 0, glass: 0, bell: 0, perc: 0, pluck: 0, amb: 0, dread: 0 };
  let gateT = 1, padCut = 500 + 1700 * b, droneCut = 260;
  if (mode === 'title') { Object.assign(L, { drone: 0.2, pad: 0.75, keys: 1, glass: 0.6, bell: 0.7 }); padCut = 1400; }
  else if (mode === 'walk') {
    const tn = M.tension;
    L.drone = ((0.55 + 0.45 * d) * (1 - 0.3 * tn) + 0.3 * tn) * 0.75;
    L.pad = (0.35 + 0.45 * w) * (1 - 0.5 * tn);
    L.keys = (0.15 + 0.35 * w) * (1 - 0.6 * tn);
    L.glass = 0.5 + 0.4 * d;
    L.bell = 0.5;
    L.perc = Math.max(clamp01(d * 1.3 - 0.25) * (0.5 + 0.5 * (1 - s.oil)) * (s.oil < 0.3 ? 0.6 : 1), tn);
    L.pluck = tn;
    droneCut = 260 + 520 * d + 300 * tn; padCut = 380 + 900 * b;  // open enough that the drone's reedy harmonics carry on small speakers
    if (s.hush) gateT = 0;
    if (!s.alive) gateT = 0.4;
  } else if (mode === 'stand') { const p = s.beacon; Object.assign(L, { drone: 0.5, pad: 0.6 + 0.4 * p, keys: 0.6 + 0.4 * p, glass: 0.5 + 0.5 * p, bell: 0.4, perc: 0.3 + 0.5 * p, pluck: 0.25 + 0.6 * p }); padCut = 700 + 1800 * p; droneCut = 250 + 500 * p; }
  else if (mode === 'boss') { Object.assign(L, { drone: 0.7, pad: 0.55, keys: 0.25, glass: 0.6, bell: 0.7, perc: 0.85, pluck: 0.8 }); padCut = 700; droneCut = 520; }
  else if (mode === 'dawn') { Object.assign(L, { drone: 0.15, pad: 1.1, keys: 1.2, glass: 0.7, bell: 0.8 }); padCut = 1900; }
  else if (mode === 'lose') { Object.assign(L, { drone: 0.5, glass: 0.5, bell: 0.4 }); gateT = M.modeT < 6 ? 1 : 0.5; droneCut = 160; }
  // v8.8 Ambient: no melody. The drone (opened up so it carries), the dread cluster swelling with danger and surges, creaks,
  // knocks, the Murk's breath and a rare distant toll; a heartbeat-like pulse under surges and the Lamp-Eater
  const ambient = modeWanted === 'ambient';
  let swell = 0;
  if (ambient) {
    swell = mode === 'walk' ? clamp01(0.12 + 0.6 * d - 0.2 * w + 0.75 * M.tension + (s.alive ? 0 : 0.2))
      : mode === 'stand' ? 0.35 + 0.45 * s.beacon : mode === 'boss' ? 0.9 : mode === 'lose' ? 0.6 : mode === 'title' ? 0.18 : 0.06;
    const tn = mode === 'walk' ? M.tension : 0;
    Object.assign(L, { drone: mode === 'dawn' ? 0.2 : 0.45 + 0.4 * swell, pad: 0, keys: 0, glass: 0, bell: mode === 'dawn' ? 0.7 : 0.6, pluck: 0,
      perc: mode === 'walk' ? Math.max(tn, s.oil < 0.3 ? 0.5 : 0) : mode === 'boss' ? 0.8 : mode === 'stand' ? 0.3 + 0.4 * s.beacon : 0,
      amb: 1, dread: 0.15 + 0.85 * swell });
    droneCut = 340 + 520 * swell;
    if (mode === 'lose') gateT = M.modeT < 6 ? 1 : 0.6;
  }
  if (s.paused) gateT *= 0.45;

  const st = (p, v, tc) => p.setTargetAtTime(v, now, tc);
  for (const k in L) { st(M.lay[k].gain, L[k], 0.6); M.levels[k] = +L[k].toFixed(2); }
  // the hush: the score drops out with the ambience (fast), then comes back for the horn (ducked) and the tension layer
  st(M.gate.gain, gateT, gateT < M.gate.gain.value ? 0.25 : 0.8);
  st(M.padLP.frequency, padCut, 1.2);
  st(M.droneLP.frequency, droneCut, 1.5);
  // the drone detunes and wobbles in the dark; the fifth is only there in the light
  const spread = 3 + 16 * (mode === 'walk' ? d : mode === 'boss' ? 0.8 : mode === 'lose' ? 1 : 0.1);
  st(M.drone[0].o.detune, -spread, 1.5); st(M.drone[1].o.detune, spread, 1.5);
  st(M.droneWob[0].gain, 2 + spread * 0.5, 1.5); st(M.droneWob[1].gain, 2 + spread * 0.5, 1.5);
  st(M.dreadTrem.gain, ambient ? L.dread * 0.35 : 0, 1.5);
  st(M.dreadBP.frequency, 360 + 420 * swell, 2);
  st(M.drone[3].a.gain, mode === 'walk' ? 0.12 * w : mode === 'dawn' || mode === 'title' ? 0.12 : 0, 1.5);
  if (mode === 'lose' && !M.droneSunk) { [55, 55, 110, 82.41].forEach((f, i) => M.drone[i].o.frequency.setTargetAtTime(f * 0.944, now, 1.5)); M.droneSunk = true; } // sinks a semitone
  if (mode !== 'lose' && M.droneSunk) { M.droneSunk = false; [55, 55, 110, 82.41].forEach((f, i) => M.drone[i].o.frequency.setTargetAtTime(f, now, 1.0)); }

  const horizon = now + M.look;
  if (M.chordEnd < now - 1) M.chordEnd = now;   // tab was hidden: don't burst-schedule the backlog
  if (M.queue.length && M.queue[0][0] < now - 1) M.queue = M.queue.filter((e) => e[0] >= now - 0.05);
  flush(horizon);
  if (modeWanted === 'off') { M.queue.length = 0; return; }
  if (ambient) { ambientBed(now, horizon, s, mode, swell); return; }
  if (mode === 'title') title(now, horizon);
  else if (mode === 'walk') walk(now, horizon, s, w, d, b, tempo);
  else if (mode === 'stand') stand(now, horizon, s);
  else if (mode === 'boss') boss(now, horizon);
  else if (mode === 'dawn') dawn(now, horizon);
  else if (mode === 'lose') lose(now, horizon);
  // tension grid runs under walk whenever it is audible
  if (mode === 'walk' && M.tension > 0.02) tensionGrid(now, horizon, s);
  else if (mode === 'walk') M.gridT = 0;
}

// ---------------------------------------------------------------- per-mode schedulers
function title(now, horizon) {
  const bar = 2.6;
  if (M.chordEnd <= horizon) {
    const name = TITLE_PROG[M.chordStep++ % 4], t = Math.max(now, M.chordEnd);
    schedChord(name, t, bar * 2, 0.035);
    M.chordEnd = t + bar * 2;
  }
  if (M.themeT <= horizon) {
    const t = Math.max(now, M.themeT), r = M.rng, beat = 0.62 * (0.95 + 0.1 * r());
    const up = M.themeN % 3 === 2 ? 12 : 0; let x = t;
    for (const [mid, len] of THEME) { const tt = x + (r() - 0.5) * 0.03; q(tt, () => keyNote(mid + up, tt, 0.085)); x += len * beat; }
    if (M.themeN % 2 === 1) { let y = t; for (const [mid, len] of THEME) { const yy = y; if (len >= 2) q(yy, () => glassNote(mid - 12, yy, len * beat, 0.03)); y += len * beat; } }
    // an answer phrase, generated, then breathe
    let mel = 72, z = x + beat;
    for (let i = 0; i < 4 + Math.floor(r() * 3); i++) { mel = nextMel(mel, 64, 81, TITLE_PROG[(M.chordStep + 1) % 4], 0.6); const zz = z, mm = mel; q(zz, () => keyNote(mm, zz, 0.065)); z += beat * (r() < 0.3 ? 2 : 1); }
    M.themeT = z + beat * (3 + r() * 3); M.themeN++;
    if (M.themeN % 2 === 0) bellNote(45, t, 0.05);
  }
}

function walk(now, horizon, s, w, d, b, tempo) {
  const r = M.rng;
  if (M.chordEnd <= horizon) {
    const t = Math.max(now, M.chordEnd), dur = (14 + r() * 8) / tempo;
    const name = M.tension > 0.3 ? (M.chord === 'Am7' ? 'Bbmaj' : 'Am7') : pickChord(Math.min(b, 0.55), M.chord);
    schedChord(name, t, dur, 0.033, 4 + 14 * d);
    M.chordEnd = t + dur;
  }
  // motif: phrases separated by rests; light = music box, dark = glass, sparser and lower
  if (M.motifT <= horizon) {
    const t = Math.max(now, M.motifT);
    if (M.phrase <= 0) {
      M.phrase = 2 + Math.floor(r() * (1 + 2 * w));
      M.motifT = t + lerp(16, 9, w) * (0.7 + 0.8 * r()) / tempo; // rest (v8.4: long, ambient)
      if (w > 0.75 && r() < 0.12) { // a fragment of the theme in reclaimed light
        const beat = 0.6 / tempo; let x = M.motifT;
        const up = b > 0.7 ? 12 : 0;
        for (const [mid, len] of THEME.slice(0, 4 + Math.floor(r() * 3))) { const xx = x; q(xx, () => keyNote(mid + up, xx, 0.07)); x += len * beat; }
        M.motifT = x + 3 + r() * 4;
      }
    } else {
      const dark = r() > w * 0.6;
      const lo = dark ? 57 : 64, hi = dark ? 72 : 84;
      M.mel = Math.max(lo, Math.min(hi, nextMel(M.mel, lo, hi, M.chord, b)));
      if (dark) glassNote(M.mel, t, 2.2 + r() * 2.4, 0.05, M.lay.glass, r() < 0.45 * d ? M.mel - 1 : 0); // the Bb rub: uneasy
      else keyNote(M.mel, t, 0.07, M.lay.keys, (r() * 2 - 1) * 22 * d);
      M.phrase--;
      M.motifT = t + (dark ? 2.2 + r() * 2.6 : [0.9, 1.2, 1.6, 2.0][Math.floor(r() * 4)]) / tempo;
    }
  }
  // distant bells: rarer in the dark, toll lower
  if (M.bellT <= horizon) {
    const t = Math.max(now, M.bellT);
    if (M.bellT > 0) { bellNote(r() < 0.6 ? 41 : 46, t, 0.04); if (r() < 0.3) bellNote(41, t + 2.8, 0.025); }
    M.bellT = t + 10 + r() * 16;
  }
  // the low pulse in the dark: tightens as oil falls
  if (M.pulseT <= horizon) {
    const t = Math.max(now, M.pulseT), gap = lerp(0.85, 2.6, s.oil) / (1 + 0.15 * clamp01(s.near / 4));
    // a muffled timpani on A2, kept above the lantern's heartbeat (audio.js, 62->40 Hz) so it never masks it
    const hb = s.oil < 0.3 ? 0.55 : 1;
    if (M.tension < 0.2 && s.oil < 0.45) { thump(t, 0.13 * hb, 112, 104, 0.9, M.lay.perc, 0.35); if (s.oil < 0.45 && r() < 0.35) thump(t + gap * 0.5, 0.05 * hb, 112, 104, 0.6, M.lay.perc, 0.3); }
    M.pulseT = t + gap;
  }
}

// surge: a rhythmic layer in A phrygian, 104 bpm 8ths; quarter notes during the warning, full 8ths + toms while it rolls
const OST = [45, 45, 46, 45, 45, 52, 46, 45, 45, 45, 46, 48, 45, 52, 51, 46];
function tensionGrid(now, horizon, s) {
  const step = 60 / 104 / 2;
  if (!M.gridT || M.gridT < now - 0.2) { M.gridT = now + 0.05; M.gridStep = 0; }
  while (M.gridT < horizon) {
    const t = M.gridT, i = M.gridStep++ % 16, roll = s.surge === 'roll';
    if (roll || i % 2 === 0) pluck(OST[i] + (i % 4 === 0 ? 0 : 12), t, i % 4 === 0 ? 0.11 : 0.075, 0.28, M.lay.pluck, roll ? 1 : 0.5);
    if (roll && (i === 0 || i === 6 || i === 10)) thump(t, 0.2, 110, 58, 0.45, M.lay.perc, 0.5);
    if (i % 4 === 2) keyNote([81, 82, 88, 76][(M.gridStep >> 2) % 4], t, roll ? 0.02 : 0.012, M.lay.keys, 0, 0.25);
    M.gridT += step;
  }
}

// beacon stand: one chord per beacon bell, a climbing music-box arpeggio on the pistons' grid, glass rising each stage
function stand(now, horizon, s) {
  const stage = Math.min(5, Math.floor(s.beacon * 6));
  if (stage !== M.standStage) {
    M.standStage = stage; const name = STAND_PROG[stage];
    schedChord(name, now + 0.05, 9, 0.05);
    glassNote(69 + [0, 3, 5, 7, 8, 10][stage], now + 0.1, 8, 0.03);
    if (stage > 0) thump(now + 0.05, 0.12, 80, 50, 1.0);
    M.chordEnd = now + 8;
  } else if (M.chordEnd <= horizon) { schedChord(M.chord, Math.max(now, M.chordEnd), 8, 0.05); M.chordEnd = Math.max(now, M.chordEnd) + 8; }
  const g = s.grid, dur = g ? g.dur : 60 / 84 / 2;
  if (!M.gridT || M.gridT < now - 0.2) { M.gridT = g ? g.t : now + 0.05; while (M.gridT < now) M.gridT += dur; M.gridStep = g ? g.step : 0; }
  else if (g) { const n = Math.round((M.gridT - g.t) / dur); M.gridT = g.t + n * dur; M.gridStep = g.step + n; }  // stay locked to the pistons
  const every = s.beacon < 0.34 ? 4 : s.beacon < 0.67 ? 2 : 1;
  const tones = voicing(M.chord).slice(1).map((m) => m + 12);
  while (M.gridT < horizon) {
    const i = M.gridStep++;
    if (i % every === 0) { const k = Math.floor(i / every); const m = tones[k % tones.length] + 12 * (Math.floor(k / tones.length) % 2); keyNote(m, M.gridT, 0.03 + 0.02 * s.beacon, M.lay.keys, 0, 0.9); }
    if (i % 8 === 0) pluck(voicing(M.chord)[0] - 12, M.gridT, 0.08 + 0.05 * s.beacon, 0.5, M.lay.pluck, 0.3 + 0.7 * s.beacon);
    M.gridT += dur;
  }
}

// the Lamp-Eater: 92 bpm, a heavy low unison riff in A phrygian, toms, a toll every 4 bars, falling glass
const BOSS_RIFF = [33, 33, 34, 33, 31, 33, 29, 28];
function boss(now, horizon) {
  const step = 60 / 92 / 2;
  if (!M.gridT || M.gridT < now - 0.2) { M.gridT = now + 0.1; M.gridStep = 0; }
  while (M.gridT < horizon) {
    const t = M.gridT, i = M.gridStep++, k = i % 32;
    if (i % 2 === 0) { const m = BOSS_RIFF[(i >> 1) % 8]; pluck(m + 12, t, 0.12, 0.42, M.lay.pluck, 0.6); pluck(m + 24, t, 0.05, 0.3, M.lay.pluck, 0.9); }
    if (k % 8 === 0 || k % 8 === 3 || k === 30) thump(t, 0.22, 120, 58, 0.55, M.lay.perc, 0.6);
    if (k === 0) { schedChord((i >> 5) % 2 ? 'Bbmaj' : 'Amb9', t, step * 32, 0.04); if ((i >> 5) % 2 === 0) bellNote(33 + 12, t, 0.06); }
    if (k === 16) glassNote(81 - ((i >> 5) % 4), t, step * 12, 0.025, M.lay.glass, 77 - ((i >> 5) % 4));
    M.gridT += step;
  }
}

function dawn(now, horizon) {
  const bar = 3.2;
  if (M.chordEnd <= horizon) {
    const t = Math.max(now, M.chordEnd), name = DAWN_PROG[M.chordStep++ % DAWN_PROG.length];
    schedChord(name, t, bar * 2, 0.034);
    M.chordEnd = t + bar * 2;
  }
  if (M.themeT <= horizon) {
    const t = Math.max(now, M.themeT), r = M.rng, beat = 0.72; let x = t;
    for (const [mid, len] of THEME_MAJ) { const xx = x + (r() - 0.5) * 0.04; q(xx, () => { keyNote(mid, xx, 0.07); if (len >= 2) glassNote(mid - 12, xx, len * beat * 1.2, 0.03); }); x += len * beat; }
    bellNote(48, t, 0.05); const bx = x - beat * 2; q(bx, () => bellNote(55, bx, 0.035));
    M.themeT = x + beat * (6 + r() * 4); M.themeN++;
  }
}

function lose(now, horizon) {
  if (M.bellT <= horizon || M.bellT > now + 30) { const t = Math.max(now, M.bellT); if (M.modeT > 4) bellNote(40, t, 0.04); M.bellT = t + 11; }
}

// v8.8 Ambient: the soundscape that replaces the melodic score (no notes in a key, nothing that loops audibly)
function ambientBed(now, horizon, s, mode, swell) {
  const r = M.rng;
  if (M.creakT <= horizon) {   // timber / rope creaks somewhere in the street, more often as dread rises
    const t = Math.max(now, M.creakT);
    if (M.creakT > 0 && mode !== 'dawn') creak(t, 0.05 + 0.06 * swell, r() * 1.6 - 0.8);
    M.creakT = t + lerp(15, 5, swell) * (0.6 + 0.8 * r());
  }
  if (M.knockT <= horizon) {   // two or three distant knocks when it is bad
    const t = Math.max(now, M.knockT);
    if (M.knockT > 0 && swell > 0.4 && (mode === 'walk' || mode === 'lose' || mode === 'boss')) {
      const n = 2 + (r() < 0.4 ? 1 : 0); for (let i = 0; i < n; i++) thump(t + i * (0.3 + 0.1 * r()), 0.05 + 0.05 * swell, 170, 95, 0.3, M.lay.amb, 0.7);
    }
    M.knockT = t + 12 + r() * 20;
  }
  if (M.breathT <= horizon) {  // the Murk's breath: a long airy whistle that sinks a little
    const t = Math.max(now, M.breathT);
    if (M.breathT > 0 && swell > 0.22 && mode !== 'dawn') breath(t, 0.035 + 0.05 * swell);
    M.breathT = t + lerp(18, 7, swell) * (0.7 + 0.6 * r());
  }
  if (M.ambBellT <= horizon) { // a distant toll now and then (dawn: a warmer one)
    const t = Math.max(now, M.ambBellT);
    if (M.ambBellT > 0) bellNote(mode === 'dawn' ? 48 : r() < 0.5 ? 40 : 41, t, mode === 'dawn' ? 0.045 : 0.03);
    M.ambBellT = t + (mode === 'dawn' ? 9 : 26) + r() * 26;
  }
  // a low heartbeat pulse under surges, the Lamp-Eater and the beacon stand (felt, not a tune). v8.9: not for low oil any
  // more: the lantern's own heartbeat (audio.js) carries that, and two pulses at different speeds would clash
  const beat = mode === 'boss' ? 0.75 : mode === 'stand' ? 1.1 - 0.4 * s.beacon : mode === 'walk' && M.tension > 0.05 ? lerp(1.6, 0.8, M.tension) : 0;
  if (!beat) M.pulseT = 0;
  else {
    if (!M.pulseT || M.pulseT < now - 0.2) M.pulseT = now + 0.05;
    while (M.pulseT < horizon) { const t = M.pulseT; thump(t, 0.12, 80, 52, 0.5, M.lay.perc, 0.3); thump(t + 0.24, 0.07, 72, 48, 0.45, M.lay.perc, 0.2); M.pulseT += beat; }
  }
}
// a creak: a slow sawtooth buzz (the "clicks" of wood on wood) through a narrow, drifting band
function creak(t, amp, pan) {
  const r = M.rng, dur = 0.7 + r() * 1.1, end = t + dur + 0.3; if (!voice(end)) return;
  const o = M.ctx.createOscillator(); o.type = 'sawtooth';
  const f0 = 13 + r() * 12; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (1.4 + r() * 0.8), t + dur * 0.45); o.frequency.linearRampToValueAtTime(f0 * 0.9, t + dur);
  const bp = M.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 6; const fc = 480 + r() * 600;
  bp.frequency.setValueAtTime(fc, t); bp.frequency.linearRampToValueAtTime(fc * (0.8 + r() * 0.5), t + dur);
  const e = env(t, 0.12, amp, dur * 0.45, dur * 0.5);
  const p = M.ctx.createStereoPanner(); p.pan.value = pan;
  o.connect(bp); bp.connect(e); e.connect(p); p.connect(M.lay.amb); o.start(t); o.stop(end);
}
// breath: filtered noise through a resonant band that glides down, slow in and out
function breath(t, amp) {
  const r = M.rng, dur = 3 + r() * 3, end = t + dur + 1.2; if (!voice(end)) return;
  const n = M.ctx.createBufferSource(); n.buffer = M.noise; n.loop = true;
  const bp = M.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 10; const f = 620 + r() * 380;
  bp.frequency.setValueAtTime(f, t); bp.frequency.exponentialRampToValueAtTime(f * 0.72, t + dur);
  const e = env(t, dur * 0.4, amp, dur * 0.2, dur * 0.5);
  const p = M.ctx.createStereoPanner(); p.pan.value = r() * 1.2 - 0.6;
  n.connect(bp); bp.connect(e); e.connect(p); p.connect(M.lay.amb); n.start(t); n.stop(end);
}

// ---------------------------------------------------------------- stingers (skip the hush gate; still ducked + Music volume)
export function stinger(name) {
  if (!M || modeWanted === 'off') return;
  try {
    const t = M.ctx.currentTime + 0.03, S = M.sting;
    if (modeWanted === 'ambient') {   // no tunes: only bells
      if (name === 'beacon' || name === 'victory') { bellNote(36, t, 0.08, S, 7); if (name === 'victory') bellNote(43, t + 1.2, 0.05, S, 7); }
      else if (name === 'lose') { bellNote(33, t + 0.2, 0.07, S, 7); bellNote(34, t + 0.25, 0.035, S, 6); }
      else if (name === 'dawn') bellNote(48, t, 0.05, S, 6);
      return;
    }
    if (name === 'beacon' || name === 'victory') {
      // resolving: a rising C major arpeggio over a Cmaj9 swell, a low C bell (houseSaved's C-E-G bells ring with it)
      [60, 64, 67, 72, 76].forEach((m, i) => keyNote(m, t + 0.25 + i * 0.11, 0.05, S, 0, 2.4));
      voicing('Cmaj9').forEach((m, i) => padNote(m, t + i * 0.04, 3.2, 0.04, S));
      glassNote(79, t + 0.6, 3.5, 0.03, S); glassNote(72, t + 0.6, 3.5, 0.025, S);
      bellNote(36, t, 0.08, S, 7);
      if (name === 'victory') { bellNote(43, t + 1.2, 0.05, S, 7); [84, 88, 91].forEach((m, i) => keyNote(m, t + 1.6 + i * 0.2, 0.035, S)); }
    } else if (name === 'lose') {
      // falling: two glass voices a semitone apart sliding down a fourth, a cracked low bell, a sinking string
      glassNote(70, t, 3.2, 0.04, S, 64); glassNote(69, t + 0.12, 3.4, 0.035, S, 63);
      bellNote(33, t + 0.4, 0.07, S, 7); bellNote(34, t + 0.45, 0.035, S, 6);
      pluck(45, t, 0.1, 1.8, S, 0.4); pluck(33, t + 0.9, 0.12, 2.2, S, 0.3);
    } else if (name === 'dawn') {
      [72, 76, 79, 84].forEach((m, i) => keyNote(m, t + i * 0.18, 0.04, S));
      voicing('Cmaj9').forEach((m) => padNote(m, t, 3, 0.035, S));
    } else if (name === 'surgeEnd') {
      // the release after a surge: one soft Fmaj7 -> C breath (audio.surgeSpent plays a C chord too)
      voicing('Fmaj7').forEach((m) => padNote(m + 12, t + 0.5, 2.5, 0.02, S));
    }
  } catch (e) { /* music is optional */ }
}

// seconds of audio-clock time since the conductor last ran (main.js's stall timer reads it)
export function musicIdle() { return M ? M.ctx.currentTime - (M.lastCall || 0) : 0; }
export function musicInfo() {
  if (!M) return { ready: false, vol: volWanted, setting: modeWanted };
  const t = M.ctx.currentTime;
  return { ready: true, setting: modeWanted, look: +(M.look || LOOK).toFixed(2), calls: M.calls || 0, mode: M.mode, chord: M.chord, warmth: +M.w.toFixed(2), dread: +M.dread.toFixed(2), bright: +M.bright.toFixed(2), tension: +M.tension.toFixed(2),
    gate: +M.gate.gain.value.toFixed(2), duck: +M.duck.gain.value.toFixed(2), vol: volWanted, voices: M.ends.filter((e) => e > t).length, levels: { ...M.levels } };
}
