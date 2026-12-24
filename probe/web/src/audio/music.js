// Adaptive generative score for The Lamplighters. Everything is synthesised (no files, no requests) and scheduled
// with a short look-ahead from updateMusic(), which the main loop calls once a frame.
//
// API
//   initMusic(ctx, bus, { verb, audio })  idempotent; builds the graph into `bus` (a gain that feeds the master + limiter).
//                                          verb: optional ConvolverNode to share; audio: the Audio instance (ducking hook).
//   updateMusic(state, dt)                 state from gameMusicState(G, audio) (or any object with the same fields)
//   setMusicVolume(v)                      0..1, works before init (remembered)
//   setMusicMode(m)                        v8.8: 'full' (the score) | 'ambient' (no melody: harmonium chorale, low strings
//                                          that swell with danger, creaks, the Murk's breath, distant bells) | 'off'.
//   stinger(name)                          'beacon' | 'lose' | 'dawn' | 'victory' | 'surgeEnd'
//   duckMusic(depth, holdSeconds)          pull the score down under a gameplay cue (also driven by audio cue names)
//   musicInfo()                            QA: mode, section, layer levels, voices
//
// v8.18 "a Victorian street band" (feedback #32). The instruments are period ones, all synthesised:
//   drone   the harmonium's bass reeds (follow the bass in Full; a tonic pedal in Ambient)
//   pad     harmonium / reed organ chords: one reed wave per note, a little detuned, through a nasal formant pair and a
//           slow wheezing bellows swell (plus a breath of air leaking from the bellows)
//   organ   a street barrel organ (flute + octave pipes with a chiff, a cranked, slightly uneven tempo, a tremulant and a
//           few sour, wavering pipes); `far` is the same organ heard round a corner (ambient fragments)
//   church  church organ (principal + reed stop) for the Lamp-Eater's pedal tones and the dawn hymn
//   string  a lone fiddle / cello (bowed saw, soft attack, a scoop into the note, vibrato that fades in); low strings
//           play the surge's hurry figures
//   pizz    pizzicato basses (the creeping misterioso bass under tension)
//   bell    church bells and hand-bells (change-ringing rounds at dawn)
//   box     the music box, kept for small cues (stingers)
//   perc    muffled timpani; amb: creaks / knocks / breath (Ambient); dread: low string tremolando on the current chord
//
// Graph:  drone ─┐                                   (stingers skip the hush gate)
//         pad ─LP┴> reed (bellows) ─ formants ─┐                sting ──┐
//         organ ─ trem ─ LP ──────────────────┤                          │
//         far ─ LP ─ pan ─────────────────────┤                          │
//         church ─ LP ────────────────────────┼─> mix ─> HP ─> gate ─> duck ─> vol (Music slider) ─> bus
//         string ─ body ──────────────────────┤        └─ echo (foggy street delay)        └─> verb send (smog room)
//         pizz, bell ─LP, box, perc, amb, dread ┘
//
// Harmony: home is A minor, light and dawn are C major (the game's good-news cues are C/G major). Functional
// progressions in parlour / hymn / music-hall idiom: secondary dominants (A7, E7, C7, B7), diminished sevenths and
// the Neapolitan / German sixth for menace, plagal "Amen" cadences. One tempo, 72 BPM: calm night and title are a
// slow 3/4 waltz, tension / surge / boss / dawn are 4/4. Phrases come from small hand-written pools (melodies are
// original), chosen per seed so a run always plays its own score; chords are voice-led like a chorale.

const AMB = { warmUp: 20, warmDown: 28, dread: 9 }; // v8.4 ambient pacing (seconds)
const LOOK = 0.25;           // s scheduled ahead (at least: see lookAhead())
const LOOK_MAX = 1.6;        // v8.8: slow or stalled frames stretch the look-ahead up to this (no gaps between calls)
const MAX_VOICES = 44;
const VOL_DEFAULT = 0.6;
const BPM = 72, BEAT = 60 / BPM;
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a, b, k) => a + (b - a) * k;
const pc = (m) => ((m % 12) + 12) % 12;

// ---------------------------------------------------------------- harmony
// name: [bass pitch class, [root, third, fifth, (seventh)]] (pitch classes, C = 0)
const CH = {
  Am: [9, [9, 0, 4]], 'Am/C': [0, [9, 0, 4]], 'Am/E': [4, [9, 0, 4]],
  A7: [9, [9, 1, 4, 7]], 'A7/C#': [1, [9, 1, 4, 7]],
  Bb: [10, [10, 2, 5]], 'Bb/D': [2, [10, 2, 5]],          // the Neapolitan sixth
  B7: [11, [11, 3, 6, 9]],
  C: [0, [0, 4, 7]], 'C/E': [4, [0, 4, 7]], 'C/G': [7, [0, 4, 7]], C7: [0, [0, 4, 7, 10]],
  Dm: [2, [2, 5, 9]], 'Dm/F': [5, [2, 5, 9]], 'Dm/A': [9, [2, 5, 9]],
  E: [4, [4, 8, 11]], E7: [4, [4, 8, 11, 2]],
  F: [5, [5, 9, 0]], 'F/A': [9, [5, 9, 0]], 'Fm/Ab': [8, [5, 8, 0]],
  G7: [7, [7, 11, 2, 5]], 'G/B': [11, [7, 11, 2]],
  'G#dim7': [8, [8, 11, 2, 5]], 'D#dim7': [3, [3, 6, 9, 0]],
  Ger6: [5, [5, 9, 0, 3]],                                 // F A C D#: the German sixth, pulling hard to E
};
const SC_MINOR = [9, 11, 0, 2, 4, 5, 8];   // A harmonic minor (the G# is the period colour)
const SC_MAJOR = [0, 2, 4, 5, 7, 9, 11];   // C major

// phrase pools. bars: chord name (whole bar) or [[name, beats], ...]; mel: [[midi (0 = rest), beats], ...]
function P(name, meter, k, bars, mel, extra) {
  const b = bars.map((x) => (typeof x === 'string' ? [[x, meter]] : x));
  let melBars = null;
  if (mel) {
    melBars = b.map(() => []); let pos = 0;
    for (const [m, len] of mel) { const i = Math.floor(pos / meter + 1e-6); if (melBars[i]) melBars[i].push([m, len, pos - i * meter]); pos += len; }
  }
  return { name, meter, k, bars: b, mel: melBars, ...extra };
}
// the waltz (3/4): "the lamplighter's round" (A), its darker turn (A2), the C major strain (B) and the way home (B2)
const WALTZ = {
  A: P('A', 3, 'close', ['Am', 'Am', 'Dm/F', 'E7', 'Am', 'A7', [['Dm', 2], ['E7', 1]], 'Am'],
    [[69, 1], [72, 1], [76, 1], [74, 1.5], [72, 0.5], [71, 1], [69, 2], [74, 1], [71, 2], [68, 1],
      [69, 1], [72, 1], [76, 1], [79, 1.5], [76, 0.5], [73, 1], [74, 2], [71, 1], [69, 2], [0, 1]]),
  A2: P('A2', 3, 'close', ['Am', 'D#dim7', 'Am/E', 'E7', 'F', 'G#dim7', [['Am/E', 2], ['E7', 1]], 'Am'],
    [[76, 2], [72, 1], [75, 2], [72, 1], [76, 1], [81, 1], [76, 1], [74, 1.5], [71, 0.5], [68, 1],
      [72, 1], [77, 1], [81, 1], [77, 1.5], [74, 0.5], [71, 1], [72, 2], [71, 1], [69, 2], [0, 1]]),
  B: P('B', 3, 'close', ['C', 'Am', 'Dm', 'G7', 'C', 'C7', [['F', 2], ['Fm/Ab', 1]], 'C'],
    [[76, 2], [79, 1], [81, 2], [76, 1], [77, 1.5], [76, 0.5], [74, 1], [74, 2], [71, 1],
      [72, 1], [76, 1], [79, 1], [82, 2], [79, 1], [81, 2], [80, 1], [79, 2], [0, 1]]),
  B2: P('B2', 3, 'open', ['C', 'E7', 'Am', 'A7', 'Dm', 'G7', 'C', 'E7'],
    [[79, 1], [76, 1], [72, 1], [71, 2], [74, 1], [72, 1.5], [71, 0.5], [69, 1], [73, 2], [76, 1],
      [77, 2], [74, 1], [71, 1], [74, 1], [77, 1], [76, 2], [72, 1], [71, 2], [68, 1]]),
};
const TITLE_ORDER = ['A', 'B', 'A2', 'B2'];
// tension (4/4, misterioso): open phrases end on the dominant, close phrases on the tonic
const TENSE = [
  P('T1', 4, 'open', ['Am', 'G#dim7', 'Am', 'E7']),
  P('T2', 4, 'close', ['Dm', 'D#dim7', [['Am/E', 2], ['E7', 2]], 'Am']),
  P('T3', 4, 'close', ['Am', 'Bb/D', 'E7', 'Am']),
  P('T4', 4, 'open', ['F', 'Ger6', 'E', 'E7']),
  P('T5', 4, 'open', ['Am', 'Dm/F', 'B7', 'E7']),
];
// the surge (4/4 hurry: same tempo, running eighths / sixteenths)
const SURGE = [
  P('S1', 4, 'open', ['Am', 'G#dim7', 'Am', 'D#dim7']),
  P('S2', 4, 'open', ['Am', 'Bb/D', 'Ger6', 'E7']),
  P('S3', 4, 'close', ['Dm', 'G#dim7', [['Am/E', 2], ['E7', 2]], 'Am']),
];
// the Lamp-Eater (4/4, church organ over pedal tones); BT is the round in the low reeds, slowed and darkened
const BOSS = [
  P('B1', 4, 'close', ['Am', 'Bb/D', 'E7', 'Am'], null, { ped: 45 }),
  P('B2', 4, 'open', ['Am', 'G#dim7', 'Am/E', 'E7'], null, { ped: 45 }),
  P('BT', 4, 'close', ['Am', 'E7', 'Am', 'Am', 'F', [['Ger6', 2], ['E7', 2]], [['Am/E', 2], ['E7', 2]], 'Am'],
    [[57, 2], [60, 2], [64, 2], [62, 2], [60, 2], [59, 2], [57, 4], [53, 2], [57, 2], [60, 2], [59, 2], [57, 2], [56, 2], [57, 4]]),
  P('B3', 4, 'open', ['F', 'Ger6', 'E', 'E']),
  P('B4', 4, 'close', ['Dm', 'D#dim7', [['Am/E', 2], ['E7', 2]], 'Am']),
];
const BOSS_ORDER = ['B1', 'B2', 'BT', 'B3', 'B4', 'BT'];
// dawn: an original hymn tune in C major ("Lamplight"), two chords a bar, ending on a plagal Amen
const HYMN = [
  [['C', 2, 76], ['G/B', 2, 74]], [['Am', 2, 72], ['A7/C#', 2, 76]], [['Dm', 2, 77], ['C/G', 2, 76]], [['G7', 4, 74]],
  [['C', 2, 76], ['C7', 2, 79]], [['F', 2, 81], ['Fm/Ab', 2, 77]], [['C/G', 2, 76], ['G7', 2, 74]], [['C', 4, 72]],
  [['F', 2, 72], ['C', 2, 72]],
];
// hand-bell change ringing (traditional rows): rounds, Queens, Tittums on eight bells in C
const ROWS = {
  rounds: [84, 83, 81, 79, 77, 76, 74, 72], queens: [84, 81, 77, 74, 83, 79, 76, 72], tittums: [84, 77, 83, 76, 81, 74, 79, 72],
};
const PEAL = ['rounds', 'rounds', 'queens', 'tittums', 'queens', 'rounds'];
// beacon stand: one chord per beacon bell (A B C D E G), climbing to the dominant; the beacon stinger lands on C
const STAND_PROG = ['Am', 'E7', 'F', 'Dm', 'C/E', 'G7'];
const STAND_TONE = [69, 71, 72, 74, 76, 79];
// Ambient chorale: slow chords over the tonic pedal
const AMB_CALM = [['Am', 'Dm/A', 'E7', 'Am'], ['Am', 'F/A', 'Dm', 'E7'], ['F', 'C/E', 'Dm', 'E7'], ['Am', 'F', 'C/G', 'E7']];
const AMB_BRIGHT = [['C', 'F', 'G7', 'C'], ['C', 'Am', 'Dm', 'G7'], ['F', 'C/E', 'Dm', 'C']];
const AMB_DARK = [['Am', 'G#dim7', 'Am', 'E7'], ['Am', 'Bb/D', 'G#dim7', 'Am'], ['Am', 'D#dim7', 'E7', 'Am'], ['F', 'Ger6', 'E7', 'Am']];

let volWanted = VOL_DEFAULT;
export const MUSIC_MODES = ['full', 'ambient', 'off'];
export const MUSIC_MODE_DEFAULT = 'ambient';   // v8.8: testers asked for ambience over melody; Full is one click away
let modeWanted = MUSIC_MODE_DEFAULT;
let M = null;          // the live music state (null until initMusic)
let failed = false;

// seeded PRNG (mulberry32); the score's own, never the gameplay RNG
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

function plug(key, from, to, on) {
  if (on === M[key]) return;
  M[key] = on; if (on) from.connect(to); else from.disconnect(to);
}

// harmonic recipes (sine amplitudes) for the reed, pipe and organ voices
function wave(ctx, amps) {
  const re = new Float32Array(amps.length + 1), im = new Float32Array(amps.length + 1);
  amps.forEach((a, i) => { im[i + 1] = a; });
  return ctx.createPeriodicWave(re, im);
}

function build(ctx, bus, opts) {
  const g = (v, to) => { const n = ctx.createGain(); n.gain.value = v; if (to) n.connect(to); return n; };
  const filt = (type, f, Q, to) => { const n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = Q; if (to) n.connect(to); return n; };
  const lfo = (rate, depth, param) => { const o = ctx.createOscillator(); o.frequency.value = rate; const d = g(depth, param); o.connect(d); o.start(); return d; };
  const vol = g(modeWanted === 'off' ? 0 : volWanted, bus);
  if (opts.verb) { const s = g(0.35, opts.verb); vol.connect(s); }
  const duck = g(1, vol);
  const gate = g(0, duck);
  const sting = g(0.9, duck);
  const hp = filt('highpass', 42, 0.6, gate);   // keep sub-bass off the shared limiter (the A1 reed still passes)
  const mix = g(1.45, hp);   // v8.18: the reeds and pipes sit in the mids, so the score needs a little more gain than the old drones
  // the foggy street: a dark feedback delay for the organ, bells and music box
  const echo = ctx.createDelay(1.5); echo.delayTime.value = 0.43;
  const efb = g(0.32), elp = filt('lowpass', 1900, 0.7);
  echo.connect(elp); elp.connect(efb); efb.connect(echo); elp.connect(g(0.5, mix));
  const echoIn = g(1, echo);
  const lay = {
    drone: g(0), pad: g(0), organ: g(0), far: g(0), church: g(0), string: g(0), pizz: g(0), bell: g(0), box: g(0, mix), perc: g(0, mix),
    amb: g(0, mix), dread: g(0, mix),
  };
  lay.amb.connect(echoIn); lay.box.connect(echoIn);
  // harmonium: pad (LP) + bass reeds -> bellows -> a nasal formant pair
  const padLP = filt('lowpass', 900, 0.5);
  lay.pad.connect(padLP);
  const reed = g(1);
  padLP.connect(reed); lay.drone.connect(reed);
  reed.connect(g(0.55, mix));
  reed.connect(filt('bandpass', 680, 1.3, g(1.1, mix)));
  reed.connect(filt('bandpass', 1550, 2.2, g(0.5, mix)));
  lfo(0.23, 0.08, reed.gain);   // the bellows: a slow swell (the pumping itself is uneven: see the per-chord spread)
  // the bellows' breath: air through the reeds, following the pad level
  const nb = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 2), ctx.sampleRate);
  { const d = nb.getChannelData(0); const r = makeRng(7); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }
  const air = g(0); { const s = ctx.createBufferSource(); s.buffer = nb; s.loop = true; s.connect(filt('bandpass', 1900, 0.8, air)); s.start(); }
  air.connect(reed);
  // barrel organ: tremulant, a soft top, into the street echo
  const organTrem = g(1); lay.organ.connect(organTrem); lfo(5.6, 0.07, organTrem.gain);
  const organLP = filt('lowpass', 3600, 0.6, mix); organTrem.connect(organLP); organLP.connect(g(0.4, echoIn));
  // the same organ round a corner: muffled, off to one side, mostly echo
  const farLP = filt('lowpass', 1100, 0.7), farPan = ctx.createStereoPanner(); lay.far.connect(farLP); farLP.connect(farPan);
  const farOut = g(1); farPan.connect(farOut); farOut.connect(g(0.7, mix)); farOut.connect(g(0.9, echoIn));
  // church organ
  lay.church.connect(mix);
  // fiddle / cello body: three resonances and a little of the dry bow
  lay.string.connect(filt('bandpass', 560, 0.8, g(1.2, mix)));
  lay.string.connect(filt('peaking', 2700, 1.4, g(0.35, mix))); 
  const vib = ctx.createOscillator(); vib.frequency.value = 5.3; vib.start();   // one shared vibrato, depth per note
  // pizzicato body
  lay.pizz.connect(g(0.6, mix)); lay.pizz.connect(filt('bandpass', 260, 0.9, g(0.8, mix)));
  // bells: a soft top, into the echo
  const bellLP = filt('lowpass', 2600, 0.5, mix); lay.bell.connect(bellLP); bellLP.connect(g(0.6, echoIn));

  const W = {
    reed: wave(ctx, Array.from({ length: 28 }, (_, i) => (1 / (i + 1)) * (i % 2 ? 0.75 : 1))),
    pipe: wave(ctx, [1, 0.62, 0.3, 0.2, 0.1, 0.07, 0.035, 0.03]),
    principal: wave(ctx, [1, 0.5, 0.32, 0.18, 0.12, 0.08, 0.05, 0.04, 0.03, 0.02]),
  };

  // the bass reeds: an octave pair on the bass note (detune spreads in the dark) + a quiet fifth in the light
  const droneLP = filt('lowpass', 320, 0.7, lay.drone);
  const drone = [];
  for (const [w, k, amp] of [['reed', 0.5, 0.1], ['reed', 1, 0.08], ['sine', 1.5, 0]]) {
    const o = ctx.createOscillator(); if (w === 'reed') o.setPeriodicWave(W.reed); else o.type = w;
    o.frequency.value = 110 * k; const a = g(amp, droneLP); o.connect(a); o.start(); drone.push({ o, a, k });
  }
  const droneWob = [lfo(0.07, 3, drone[0].o.detune), lfo(0.053, 3, drone[1].o.detune)];
  lfo(0.031, 120, droneLP.frequency);

  // dread: low strings bowing tremolando on the current chord (retuned at each chord), through a drifting band
  const dreadBP = filt('bandpass', 420, 0.9, lay.dread);
  const dreadO = [];
  for (const [f, amp] of [[110, 0.06], [130.8, 0.05], [164.8, 0.045], [220, 0.03]]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; const a = g(amp, dreadBP); o.connect(a); o.start(); dreadO.push(o);
  }
  lfo(0.023, 140, dreadBP.frequency); lfo(0.09, 6, dreadO[0].detune); lfo(0.061, 7, dreadO[2].detune);
  const dreadTrem = g(0, lay.dread.gain);   // bowed tremolando (depth set per frame)
  { const o = ctx.createOscillator(); o.frequency.value = 7.5; o.connect(dreadTrem); o.start(); }

  const m = {
    ctx, bus, vol, duck, gate, sting, mix, lay, padLP, droneLP, drone, droneWob, noise: nb, dreadBP, dreadTrem, dreadO, air, farPan, farLP, farOut, dreadOn: true, farOn: true, organLP, vib, W,
    creakT: 0, knockT: 0, breathT: 0, ambBellT: 0,
    ends: [], queue: [], rng: makeRng(1), seed: -1, night: -1,
    mode: '', prevPhase: '', modeT: 0, lastT: ctx.currentTime,
    w: 0.5, dread: 0.5, bright: 0.3, chord: 'Am', voice: null, droneMid: 45, sink: 1,
    barT: 0, bar: 0, phr: null, sec: '', organOn: false, titleN: 0, bossN: 0, hymnN: 0, pealN: 0, fragWait: 1, lastOpen: false,
    bellT: 0, pulseT: 0, gridT: 0, gridStep: 0,
    tension: 0, surgeWas: null, standStage: -1, duckUntil: 0, levels: {}, notes: {},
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
function voice(end, prio = 0, tag = '') {
  const t = M.ctx.currentTime;
  if (tag) M.notes[tag] = (M.notes[tag] || 0) + 1;
  if (M.ends.length >= MAX_VOICES) M.ends = M.ends.filter((e) => e > t);
  // v8.8: a dropped chord note left the pad silent for a whole chord; chords get a little headroom over the cap
  if (M.ends.length >= MAX_VOICES + (prio ? 8 : 0)) return false;
  M.ends.push(end); if (!tag) M.notes.other = (M.notes.other || 0) + 1; return true;
}
function env(t, a, peak, hold, rel) {
  const n = M.ctx.createGain(), p = n.gain;
  p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a);
  if (hold > 0) p.setValueAtTime(peak, t + a + hold);
  p.setTargetAtTime(0, t + a + Math.max(0, hold), rel / 4);
  return n;
}
function osc(type, f, t, end, dest, det = 0) {
  const o = M.ctx.createOscillator();
  if (M.W[type]) o.setPeriodicWave(M.W[type]); else o.type = type;
  o.frequency.setValueAtTime(f, t); if (det) o.detune.value = det;
  o.connect(dest); o.start(t); o.stop(end); return o;
}
// harmonium reed: one reed wave, a soft speaking attack (the reed takes a moment to sound), short release
function reedNote(mid, t, dur, amp, dest = M.lay.pad, det = 0, a = 0.18, rel = 0.6) {
  const end = t + dur + rel + 0.1; if (!voice(end, 1, 'reed')) return;
  const e = env(t, a, amp, Math.max(0, dur - a), rel); e.connect(dest);
  osc('reed', mtof(mid), t, end, e, det);
}
// barrel-organ pipe: flute + octave in one wave, a breathy chiff on melody notes; every pipe is a little out of tune and a
// couple are sour enough to waver
function pipeTune(mid) {
  const h = ((Math.imul(mid + 11, 2654435761) >>> 0) % 1000) / 1000;
  const sour = pc(mid) === 5 || mid === 71 || mid === 83;
  return { det: (h - 0.5) * 12 + (sour ? (h < 0.5 ? -20 : 20) : 0), sour };
}
function pipeNote(mid, t, dur, amp, dest = M.lay.organ, chiff = true, det = 0) {
  const end = t + dur + 0.25; if (!voice(end, 0, 'pipe')) return;
  const f = mtof(mid), tu = pipeTune(mid), d0 = tu.det + det;
  const e = env(t, 0.03, amp, Math.max(0, dur - 0.03), 0.14); e.connect(dest);
  const o = osc('pipe', f, t, end, e, d0);
  if (tu.sour && dur > 0.4) { o.detune.setValueAtTime(d0, t); o.detune.linearRampToValueAtTime(d0 + 14, t + dur * 0.5); o.detune.linearRampToValueAtTime(d0 - 4, t + dur); }
  if (chiff) {
    const s = M.ctx.createBufferSource(); s.buffer = M.noise; const bp = M.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = Math.min(9000, f * 3); bp.Q.value = 2.5;
    const en = env(t, 0.004, amp * 0.5, 0, 0.07); s.connect(bp); bp.connect(en); en.connect(dest); s.start(t, M.rng() * 1.5); s.stop(t + 0.12);
  }
}
// church organ: principal, with the reed stop drawn for weight
function organNote(mid, t, dur, amp, reedAmt = 0, dest = M.lay.church) {
  const end = t + dur + 0.4; if (!voice(end, 1, 'organ')) return;
  const e = env(t, 0.07, amp, Math.max(0, dur - 0.07), 0.3); e.connect(dest);
  osc('principal', mtof(mid), t, end, e, (M.rng() - 0.5) * 4);
  if (reedAmt > 0) { const r = M.ctx.createGain(); r.gain.value = reedAmt; r.connect(e); osc('sawtooth', mtof(mid), t, end, r, 3); }
}
// bowed string: saw, scoops up into the note, soft bow attack that brightens, vibrato fading in after the attack
function bowNote(mid, t, dur, amp, o = {}) {
  const a = o.a ?? 0.22, rel = o.rel ?? 0.35, end = t + dur + rel + 0.1; if (!voice(end, 0, 'bow')) return;
  const dest = o.dest || M.lay.string;
  const lp = M.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 0.7;
  const top = (o.bright ?? 1) * 2600;
  lp.frequency.setValueAtTime(top * 0.35, t); lp.frequency.linearRampToValueAtTime(top, t + Math.max(0.03, a));
  const e = env(t, a, amp, Math.max(0, dur - a), rel); lp.connect(e); e.connect(dest);
  const os = osc('sawtooth', mtof(mid), t, end, lp);
  if (o.scoop !== false && a > 0.08) { os.detune.setValueAtTime(-22, t); os.detune.linearRampToValueAtTime(0, t + 0.14); }
  const vd = o.vib ?? 13;
  if (vd > 0 && dur > 0.5) { const v = M.ctx.createGain(); v.gain.setValueAtTime(0, t); v.gain.setValueAtTime(0, t + 0.3); v.gain.linearRampToValueAtTime(vd, t + Math.min(dur, 1.1)); M.vib.connect(v); v.connect(os.detune); os.onended = () => { try { M.vib.disconnect(v); } catch (e2) { /* gone */ } }; }
}
// pizzicato: a plucked saw through a quickly closing lowpass
function pizz(mid, t, amp, dur = 0.5, dest = M.lay.pizz, bright = 1) {
  const end = t + dur + 0.1; if (!voice(end, 0, 'pizz')) return;
  const f = M.ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 1.5;
  f.frequency.setValueAtTime(700 + 1500 * bright, t); f.frequency.exponentialRampToValueAtTime(160, t + dur * 0.6);
  const e = env(t, 0.003, amp, 0, dur); f.connect(e); e.connect(dest);
  osc('sawtooth', mtof(mid), t, end, f);
}
// music box / celesta: fundamental + struck partial
function keyNote(mid, t, amp, dest = M.lay.box, det = 0, dur = 1.8) {
  const end = t + dur + 0.1; if (!voice(end, 0, 'box')) return;
  const f = mtof(mid);
  const e = env(t, 0.003, amp, 0, dur); e.connect(dest); osc('sine', f, t, end, e, det);
  const e2 = env(t, 0.002, amp * 0.22, 0, dur * 0.22); e2.connect(dest); osc('sine', f * 4.01, t, t + dur * 0.4, e2, det);
}
// church bell (hum doublet, prime, minor tierce, quint, nominal) with a clang
function bellNote(mid, t, amp, dest = M.lay.bell, dur = 6) {
  const end = t + dur + 0.1; if (!voice(end, 0, 'bell')) return;
  const f = mtof(mid);
  for (const [k, a, d] of [[0.5, 0.8, 1], [0.503, 0.4, 0.9], [1, 0.6, 0.75], [1.19, 0.45, 0.55], [1.5, 0.22, 0.4], [2, 0.4, 0.35], [2.66, 0.1, 0.18]]) {
    const e = env(t, 0.004, amp * a, 0, dur * d); e.connect(dest); osc('sine', f * k, t, t + dur * d + 0.1, e);
  }
}
// hand-bell: fundamental with a slow beat and the bright twelfth (3x) that tuned hand-bells keep
function handbell(mid, t, amp, dest = M.lay.bell, dur = 3) {
  const end = t + dur + 0.1; if (!voice(end, 0, 'handbell')) return;
  const f = mtof(mid);
  for (const [k, a, d] of [[1, 1, 1], [1.0025, 0.45, 0.9], [3.0, 0.32, 0.35], [5.1, 0.08, 0.15]]) {
    const e = env(t, 0.003, amp * a, 0, dur * d); e.connect(dest); osc('sine', f * k, t, t + dur * d + 0.1, e);
  }
}
// muffled timpani / knock
function thump(t, amp, f0 = 68, f1 = 44, dur = 0.7, dest = M.lay.perc, noise = 0.25) {
  const end = t + dur + 0.1; if (!voice(end, 0, 'perc')) return;
  const e = env(t, 0.006, amp, 0, dur); e.connect(dest);
  const o = osc('sine', f0, t, end, e); o.frequency.exponentialRampToValueAtTime(f1, t + dur * 0.5);
  if (noise > 0) {
    const s = M.ctx.createBufferSource(); s.buffer = M.noise; const lp = M.ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
    const en = env(t, 0.002, amp * noise, 0, 0.12); s.connect(lp); lp.connect(en); en.connect(dest); s.start(t, M.rng() * 1.5); s.stop(t + 0.3);
  }
}
const timp = (mid, t, amp, dur = 0.9) => thump(t, amp, mtof(mid) * 1.04, mtof(mid), dur, M.lay.perc, 0.3);

// phrase notes go through a small queue (flushed LOOK s ahead) so a mode change can drop the rest of a phrase
function q(t, fn) { M.queue.push([t, fn]); }
function flush(horizon) {
  if (!M.queue.length) return;
  const keep = [];
  for (const e of M.queue) { if (e[0] < horizon) e[1](); else keep.push(e); }
  M.queue = keep;
}

// ---------------------------------------------------------------- voice leading (a small chorale voicer)
// bass in E2..Eb3; three upper voices in lo..hi (or two under a given top note), nearest to the last chord, with the
// third and seventh present, no doubled third / seventh, and no parallel fifths or octaves against the bass
function voiceChord(name, top = 0, lo = 55, hi = 76) {
  const c = CH[name] || CH.Am, bpc = c[0], pcs = c[1];
  const pv = M.voice || { bass: 45, up: [57, 64, 69] };
  const bass = 40 + ((bpc - 4 + 12) % 12);
  const cand = [], a = top ? top - 15 : lo, b = top ? top - 1 : hi;
  for (let m = a; m <= b; m++) if (pcs.includes(pc(m))) cand.push(m);
  const need = pcs.length > 3 ? [pcs[0], pcs[1], pcs[3]] : [pcs[0], pcs[1]];
  let best = null, bs = 1e9;
  const tryUp = (up) => {
    if (up[2] - up[0] > 15) return;
    const all = [bass, ...up], has = (p) => all.some((x) => pc(x) === p), cnt = (p) => all.filter((x) => pc(x) === p).length;
    if (!need.every(has)) return;
    let sc = 0;
    for (let i = 0; i < 3; i++) sc += Math.abs(up[i] - pv.up[i]);
    if (cnt(pcs[1]) > 1) sc += 4;
    if (pcs.length > 3 && cnt(pcs[3]) > 1) sc += 4;
    for (let i = 0; i < 3; i++) {
      const i0 = pc(pv.up[i] - pv.bass), i1 = pc(up[i] - bass);
      if (i0 === i1 && (i1 === 7 || i1 === 0) && up[i] !== pv.up[i] && Math.sign(up[i] - pv.up[i]) === Math.sign(bass - pv.bass)) sc += 5;
    }
    sc += Math.abs((up[0] + up[2]) / 2 - 65) * 0.2;
    if (sc < bs) { bs = sc; best = up; }
  };
  for (let i = 0; i < cand.length; i++) for (let j = i + 1; j < cand.length; j++) {
    if (top) tryUp([cand[i], cand[j], top]);
    else for (let k = j + 1; k < cand.length; k++) tryUp([cand[i], cand[j], cand[k]]);
  }
  if (!best) { const r = 57 + pc(pcs[0] - 9); best = [r, r + pc(pcs[1] - pcs[0]), r + pc(pcs[2] - pcs[0])]; if (top) best[2] = top; }
  M.voice = { bass, up: best }; M.chord = name;
  return M.voice;
}
function chordAt(segs, beat) { let x = 0; for (const s of segs) { if (beat < x + s[1] - 1e-6) return s[0]; x += s[1]; } return segs[segs.length - 1][0]; }
// a melodic step for the fiddle: chord tones on strong beats, the scale between, mostly steps
function nextMel(cur, lo, hi, chordName, scale, strong) {
  const pcs = (CH[chordName] || CH.Am)[1], r = M.rng, cands = [];
  for (let m = Math.max(lo, cur - 7); m <= Math.min(hi, cur + 7); m++) {
    const p = pc(m), ct = pcs.includes(p);
    if (!ct && (strong || !scale.includes(p))) continue;
    const d = Math.abs(m - cur); const step = d === 0 ? 0.25 : d <= 2 ? 3 : d <= 4 ? 1.6 : d === 5 || d === 7 ? 0.8 : 0.3;
    cands.push([m, (ct ? 2.5 : 1) * step]);
  }
  let tot = 0; for (const c of cands) tot += c[1];
  let x = r() * tot; for (const c of cands) { x -= c[1]; if (x <= 0) return c[0]; }
  return cur;
}
function setDrone(mid, t) {
  M.droneMid = mid;
  const f = mtof(mid) * M.sink;
  for (const d of M.drone) d.o.frequency.setTargetAtTime(f * d.k, t, 0.05);
}
function setDread(v, t) {   // low strings on the chord: bass, third / fifth / seventh above, the root an octave up
  const ns = [v.bass, ...v.up.map((m) => m - 12)].sort((x, y) => x - y);
  M.dreadO.forEach((o, i) => o.frequency.setTargetAtTime(mtof(ns[i % ns.length] + (i === 3 ? 12 : 0)), t, 0.08));
}
// sustained harmonium chord (the upper voices; the bass reeds take the bass)
function padChord(v, t, dur, amp, spread = 6) {
  v.up.forEach((m, i) => reedNote(m, t + i * 0.025, dur, amp * (i === 2 ? 0.85 : 1), M.lay.pad, (M.rng() * 2 - 1) * spread, 0.25, 0.7));
}

// ---------------------------------------------------------------- state from the game (defensive: every field optional)
export function gameMusicState(G, audio) {
  const P0 = (G && G.player) || {}, Wd = G && G.world, S = (G && G.surge) || {};
  const maxOil = (G && G.stats0 && G.stats0.maxOil) || 100;
  let near = 0;
  if (G && G.enemies && P0.x !== undefined) for (const e of G.enemies) {
    if (e.dead || (e.rise !== undefined && e.rise < 1)) continue;
    const dx = e.x - P0.x, dz = e.z - P0.z; if (dx * dx + dz * dz < 144) near++;
  }
  const hearthD = Wd && Wd.hearth && P0.x !== undefined ? Math.hypot(Wd.hearth.x - P0.x, Wd.hearth.z - P0.z) : 99;
  let grid = null;
  if (audio && G && G.phase === 'stand' && audio.beatT) {
    const lost = Math.min(4, (G.nightStats && G.nightStats.lost) || 0), prog = (Wd && Wd.beacon && Wd.beacon.progress) || 0;
    grid = { t: audio.beatT, step: audio.step || 0, dur: 60 / (84 + lost * 9 + prog * 14) / 2 }; // the stand pistons' 8th-note grid (audio.js)
  }
  return {
    phase: (G && G.phase) || 'title', paused: !!(G && G.paused), alive: P0.alive !== false,
    light: P0.connLevel || 0, inCut: !!P0.inCut, oil: clamp01((P0.oil ?? maxOil) / maxOil),
    hush: !!S.hush, surge: S.cur ? S.cur.phase : null, surgeK: S.intensity || 0,
    near, reclaimed: (G && G.chain && G.chain.reclaimed) || 0, night: (G && G.night) || 0,
    beacon: (Wd && Wd.beacon && Wd.beacon.progress) || 0, bossDying: !!(G && G.bossDeadT), hearthD,
    seed: (G && G.seed) || 1, grid,
  };
}

// ---------------------------------------------------------------- the per-frame conductor
const PHASE_MODE = { title: 'title', walk: 'walk', intro: 'walk', stand: 'stand', bossIntro: 'boss', boss: 'boss', dawnT: 'dawn', dawn: 'dawn', win: 'dawn', snuffed: 'lose', lose: 'lose' };

export function updateMusic(s, dtIn) {
  if (!M || !s) return;
  M.calls = (M.calls || 0) + 1; M.lastCall = M.ctx.currentTime;
  const pf = globalThis.performance, c0 = pf ? pf.now() : 0;
  try { conduct(s, dtIn); } catch (e) { if (!M.warned) { M.warned = true; console.warn('music:', e); } }
  if (pf) M.cpu = (M.cpu || 0) + pf.now() - c0;   // QA: main-thread ms spent conducting (musicInfo().cpuMs)
}

// v8.8 music gaps: the look-ahead follows the recent gap between calls (x1.5, up to LOOK_MAX), and main.js also calls
// updateMusic from a timer when frames stall, so there is always enough scheduled to reach the next call.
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
    if (s.phase === 'walk' && p !== 'walk') M.tension = 0;
    M.prevPhase = s.phase;
  }
  let stingWait = 0;
  if (s.bossDying && !M.victory) { M.victory = true; stinger('victory'); stingWait = 3.5; }
  if (!s.bossDying) M.victory = false;
  if (mode !== M.mode) {
    M.mode = mode; M.modeT = 0; M.queue.length = 0; M.phr = null; M.bar = 0; M.sec = ''; M.organOn = false; M.gridT = 0; M.standStage = -1;
    M.barT = now + (mode === 'dawn' ? Math.max(1.2, stingWait) : mode === 'lose' ? 5 : 0.15); M.fragWait = 1; M.hymnN = 0;
  }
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
  const w = M.w, d = M.dread, b = M.bright;

  // surge tension envelope (rises over the 5 s warning, full while rolling, ~5 s release)
  const tensT = mode === 'walk' && s.surge ? (s.surge === 'roll' ? 1 : 0.55) : 0;
  M.tension += (tensT - M.tension) * Math.min(1, dt / (tensT > M.tension ? 1.6 : 4));
  if (M.surgeWas && !s.surge && mode === 'walk') stinger('surgeEnd');
  M.surgeWas = s.surge;
  const tn = M.tension;

  // layer targets per mode
  const L = { drone: 0, pad: 0, organ: 0, far: 0, church: 0, string: 0, pizz: 0, bell: 0, box: 0, perc: 0, amb: 0, dread: 0 };
  let gateT = 1, padCut = 700 + 1500 * b, droneCut = 300;
  if (mode === 'title') { Object.assign(L, { drone: 0.3, pad: 0.65, organ: 0.75, bell: 0.7, pizz: 0.6, box: 0.8 }); padCut = 1500; }
  else if (mode === 'walk') {
    Object.assign(L, {
      drone: (0.5 + 0.3 * d) * (1 - 0.2 * tn), pad: (0.5 + 0.35 * w) * (1 - 0.25 * tn), organ: 0.9, string: 0.85 + 0.15 * tn, pizz: 0.8,
      bell: 0.5, box: 0.7, dread: M.sec === 'tense' ? 0.25 * d : tn * 0.55,
      perc: Math.max(clamp01(d * 1.3 - 0.25) * (0.5 + 0.5 * (1 - s.oil)) * (s.oil < 0.3 ? 0.6 : 1), tn),
    });
    droneCut = 300 + 450 * d + 250 * tn; padCut = 600 + 1000 * b - 250 * tn;
    if (s.hush) gateT = 0;
    if (!s.alive) gateT = 0.4;
  } else if (mode === 'stand') { const p = s.beacon; Object.assign(L, { drone: 0.5, pad: 0.6 + 0.4 * p, organ: 0.6 + 0.4 * p, string: 0.6 + 0.4 * p, bell: 0.5, perc: 0.3 + 0.5 * p, pizz: 0.4 + 0.5 * p, box: 0.7 }); padCut = 800 + 1600 * p; droneCut = 280 + 450 * p; }
  else if (mode === 'boss') { Object.assign(L, { drone: 0.5, pad: 0.45, church: 0.85, string: 0.9, pizz: 0.6, bell: 0.75, perc: 0.9, dread: 0.35 }); padCut = 750; droneCut = 480; }
  else if (mode === 'dawn') { Object.assign(L, { drone: 0.35, pad: 0.9, church: 0.8, organ: 0.6, bell: 0.85, box: 0.8 }); padCut = 2000; droneCut = 360; }
  else if (mode === 'lose') { Object.assign(L, { drone: 0.45, pad: 0.6, bell: 0.45, organ: 1 }); gateT = M.modeT < 7 ? 1 : 0.55; droneCut = 180; padCut = 520; }
  // Ambient: no melody. The bass reeds on a tonic pedal, a slow harmonium chorale, low strings bowing tremolando that
  // swell with danger and surges, creaks, knocks, the Murk's breath, distant bells, now and then a barrel organ far away
  const ambient = modeWanted === 'ambient';
  let swell = 0;
  if (ambient) {
    swell = mode === 'walk' ? clamp01(0.12 + 0.6 * d - 0.2 * w + 0.75 * tn + (s.alive ? 0 : 0.2))
      : mode === 'stand' ? 0.35 + 0.45 * s.beacon : mode === 'boss' ? 0.9 : mode === 'lose' ? 0.6 : mode === 'title' ? 0.18 : 0.06;
    Object.assign(L, { drone: mode === 'dawn' ? 0.3 : 0.45 + 0.35 * swell, pad: 0.6 + 0.25 * swell, organ: 0, far: M.frag || now < (M.fragUntil || 0) ? 1 : 0, church: 0, string: 0, pizz: 0, box: 0,
      bell: mode === 'dawn' ? 0.75 : 0.6,
      perc: mode === 'walk' ? Math.max(tn, s.oil < 0.3 ? 0.5 : 0) : mode === 'boss' ? 0.8 : mode === 'stand' ? 0.3 + 0.4 * s.beacon : 0,
      amb: 1, dread: 0.1 + 0.9 * swell });
    droneCut = 320 + 480 * swell; padCut = mode === 'dawn' ? 1500 : 650 + 500 * (1 - swell);
    gateT = mode === 'lose' ? (M.modeT < 6 ? 1 : 0.6) : mode === 'walk' && s.hush ? 0 : 1;
    if (mode === 'walk' && !s.alive) gateT = 0.5;
  }
  if (s.paused) gateT *= 0.45;

  const st = (p, v, tc) => p.setTargetAtTime(v, now, tc);
  for (const k in L) { st(M.lay[k].gain, L[k], k === 'far' ? 0.05 : 0.6); M.levels[k] = +L[k].toFixed(2); }
  // CPU: unplug the always-running low strings and the far-organ chain while they are silent (unpulled nodes cost nothing)
  plug('dreadOn', M.dreadBP, M.lay.dread, L.dread > 0 || M.lay.dread.gain.value > 0.002);
  plug('farOn', M.farPan, M.farOut, L.far > 0 || M.lay.far.gain.value > 0.002);
  // the hush: the score drops out with the ambience (fast), then comes back for the horn (ducked) and the tension layer
  st(M.gate.gain, gateT, gateT < M.gate.gain.value ? 0.25 : 0.8);
  st(M.padLP.frequency, padCut, 1.2);
  st(M.droneLP.frequency, droneCut, 1.5);
  st(M.air.gain, 0.012 * L.pad * (ambient ? 1.3 : 1), 1);
  // the bass reeds detune and wobble in the dark; their fifth is only there in the light
  const spread = 3 + 12 * (mode === 'walk' ? d : mode === 'boss' ? 0.8 : mode === 'lose' ? 1 : 0.1);
  st(M.drone[0].o.detune, -spread, 1.5); st(M.drone[1].o.detune, spread, 1.5);
  st(M.droneWob[0].gain, 2 + spread * 0.5, 1.5); st(M.droneWob[1].gain, 2 + spread * 0.5, 1.5);
  st(M.dreadTrem.gain, L.dread * (ambient ? 0.3 : 0.4), 1.5);
  st(M.dreadBP.frequency, 360 + 420 * swell, 2);
  st(M.drone[2].a.gain, mode === 'walk' ? 0.05 * w : mode === 'dawn' || mode === 'title' ? 0.04 : 0, 1.5);
  const sinkT = mode === 'lose' ? 0.944 : 1;   // lose: the reeds sink a semitone
  if (sinkT !== M.sink) { M.sink = sinkT; for (const dd of M.drone) dd.o.frequency.setTargetAtTime(mtof(M.droneMid) * sinkT * dd.k, now, sinkT < 1 ? 1.5 : 1.0); }

  const horizon = now + M.look;
  if (M.barT < now - 1) M.barT = now;   // tab was hidden: don't burst-schedule the backlog
  if (M.queue.length && M.queue[0][0] < now - 1) M.queue = M.queue.filter((e) => e[0] >= now - 0.05);
  flush(horizon);
  if (modeWanted === 'off') { M.queue.length = 0; return; }
  if (ambient) { ambientBed(now, horizon, s, mode, swell); return; }
  if (mode === 'stand') { stand(now, horizon, s); return; }
  while (M.barT <= horizon) {
    const t = Math.max(now, M.barT);
    let len = 0;
    if (mode === 'title') len = waltzBar(t, true, s);
    else if (mode === 'walk') len = walkBar(t, s, w, d, b);
    else if (mode === 'boss') len = bossBar(t);
    else if (mode === 'dawn') len = dawnBar(t);
    else if (mode === 'lose') len = loseBar(t);
    M.barT = t + (len || 4 * BEAT);
    flush(horizon);
  }
  if (mode === 'walk') walkExtras(now, horizon, s);
  if (mode === 'lose') loseBells(now, horizon);
}

// ---------------------------------------------------------------- the street-organ waltz (title, calm night)
function nextWaltz(title) {
  const r = M.rng, p = M.phr && M.phr.name;
  if (title) return WALTZ[TITLE_ORDER[M.titleN++ % TITLE_ORDER.length]];
  if (p === 'B') return WALTZ[r() < 0.6 ? 'B2' : 'A'];
  if (p === 'B2') return WALTZ[r() < 0.3 + 0.5 * M.dread ? 'A2' : 'A'];
  if (M.bright > 0.5 && r() < 0.3 + 0.5 * M.bright) return WALTZ[r() < 0.5 ? 'B' : 'B2'];
  return WALTZ[r() < 0.2 + 0.5 * M.dread ? 'A2' : 'A'];
}
// one bar of 3/4. organ: the barrel organ plays the tune and its own oom-pah-pah; otherwise the harmonium holds the
// chords over a soft pizzicato bass. Returns the bar length (the organ's crank makes it a touch uneven).
function waltzBar(t, organ, s, far = false) {
  const r = M.rng;
  if (!M.phr || M.phr.meter !== 3 || M.bar >= M.phr.bars.length) {
    M.phr = nextWaltz(M.mode === 'title'); M.bar = 0;
    if (!far) M.organOn = organ;
    if (M.mode === 'title' && M.titleN % 2 === 1) q(t, () => bellNote(45, t, 0.045));
  }
  const ph = M.phr, i = M.bar++, on = far || M.organOn;
  const crank = on ? 1 + 0.02 * Math.sin(t * 0.43) + (r() - 0.5) * 0.012 : 1;
  const beat = BEAT * crank, dest = far ? M.lay.far : M.lay.organ, fk = far ? 0.8 : 1;
  const segs = ph.bars[i];
  let x = t;
  const vs = [];
  for (const [name, n] of segs) {
    const v = voiceChord(name), xx = x, dd = n * beat; vs.push([x - t, n * beat, v]);
    q(xx, () => { if (!far) setDrone(v.bass, xx); setDread(v, xx); padChord(v, xx, dd, far ? 0.022 : on ? 0.024 : 0.03); });
    x += dd;
  }
  const vAt = (k) => { for (const e of vs) if (k * beat < e[0] + e[1] - 1e-6) return e[2]; return vs[vs.length - 1][2]; };
  // accompaniment: bass on 1, chord on 2 and 3
  const bass = vs[0][2].bass;
  if (on) {
    q(t, () => { pipeNote(bass + 12, t, beat * 0.9, 0.06 * fk, dest, true); pipeNote(bass, t, beat * 0.9, 0.04 * fk, dest, false); });
    for (let k = 1; k < 3; k++) {
      const tk = t + k * beat + (r() - 0.5) * 0.02, vk = vAt(k), amp = (k === 1 ? 0.02 : 0.016) * fk;
      q(tk, () => vk.up.forEach((m) => pipeNote(m > 69 ? m - 12 : m, tk, beat * 0.42, amp, dest, false)));
    }
  } else if (!far) q(t, () => pizz(bass, t, 0.07, 0.9, M.lay.pizz, 0.4));
  // the tune
  if (on && ph.mel) for (const [m, len, off] of ph.mel[i]) {
    if (!m) continue;
    const tt = t + off * beat + (r() - 0.5) * 0.025, amp = (0.05 + r() * 0.01) * fk * (off === 0 ? 1.1 : 1);
    q(tt, () => pipeNote(m, tt, len * beat * 0.9, amp, dest, true, far ? -10 : 0));
  }
  return 3 * beat;
}

// ---------------------------------------------------------------- walking the night: waltz / tension / surge
function walkBar(t, s, w, d, b) {
  // the section changes only at bar lines (the surge at once, tension at a phrase end or half-way through a waltz)
  const want = M.tension > 0.3 ? 'surge' : M.sec === 'tense' ? (d < 0.56 ? 'waltz' : 'tense') : d > 0.64 ? 'tense' : 'waltz';
  const atEnd = !M.phr || M.bar >= M.phr.bars.length || (M.sec === 'waltz' && M.bar === 4);
  if (want !== M.sec && (want === 'surge' || M.sec === 'surge' || atEnd || !M.sec)) { M.sec = want; M.phr = null; M.bar = 0; }
  if (M.sec === 'surge') return surgeBar(t, s);
  if (M.sec === 'tense') return tenseBar(t, d);
  // the organ comes round on some phrases, more often in the light; never two in a row
  if (!M.phr || M.bar >= M.phr.bars.length) { const was = M.organOn; M.phr = nextWaltz(false); M.bar = 0; M.organOn = !was && M.rng() < 0.15 + 0.55 * w; }
  return waltzBar(t, M.organOn, s);
}

// tension (4/4): the fiddle (or the cello, deeper in the dark) over a creeping pizzicato bass and a darker harmonium
function pickPhrase(pool) {
  const r = M.rng, last = M.phr && M.phr.name;
  const want = M.lastOpen ? 'close' : 'open';
  const c = pool.filter((p) => p.name !== last && p.k === want);
  const ph = (c.length ? c : pool)[Math.floor(r() * (c.length ? c.length : pool.length))];
  M.lastOpen = ph.k === 'open';
  return ph;
}
function nextBass(ph, i) { const nb = ph.bars[i + 1]; return nb ? voiceBassOf(nb[0][0]) : 45; }
function voiceBassOf(name) { return 40 + ((CH[name][0] - 4 + 12) % 12); }
const CELLS = [[2, 2], [3, 1], [1, 1, 2], [4], [2, 1, 1], [1.5, 0.5, 2], [0, 2, 2]];   // 0 = a rest of one beat
function tenseBar(t, d) {
  const r = M.rng;
  if (!M.phr || M.phr.meter !== 4 || M.bar >= M.phr.bars.length) {
    M.phr = pickPhrase(TENSE); M.bar = 0;
    M.cello = d > 0.8 ? r() < 0.6 : r() < 0.25;
    M.mel = M.cello ? 57 : 72;
  }
  const ph = M.phr, i = M.bar++, segs = ph.bars[i];
  let x = t;
  for (const [name, n] of segs) {
    const v = voiceChord(name, 0, 52, 72), xx = x, dd = n * BEAT;
    q(xx, () => { setDrone(v.bass, xx); setDread(v, xx); padChord(v, xx, dd, 0.026, 8); });
    x += dd;
  }
  // creeping bass: root on 1, the fifth on 3, a chromatic step into the next bar's bass on 4
  const b0 = voiceBassOf(segs[0][0]), b2 = voiceBassOf(chordAt(segs, 2)), nb = nextBass(ph, i);
  q(t, () => pizz(b0, t, 0.1, 0.8, M.lay.pizz, 0.5));
  const f3 = b2 + 7 > 52 ? b2 - 5 : b2 + 7, t2 = t + 2 * BEAT; q(t2, () => pizz(f3, t2, 0.075, 0.7, M.lay.pizz, 0.4));
  if (nb !== b0 || r() < 0.5) { const ap = nb + (r() < 0.6 ? -1 : 1), t3 = t + 3 * BEAT; q(t3, () => pizz(ap, t3, 0.07, 0.6, M.lay.pizz, 0.4)); }
  // the fiddle: a rhythmic cell per bar, sometimes a bar's breath
  if (!(i === 3 && r() < 0.35)) {
    const cell = CELLS[Math.floor(r() * (d > 0.75 ? CELLS.length : 5))];
    let pos = 0;
    const lo = M.cello ? 50 : 64, hi = M.cello ? 67 : 84;
    for (const len of cell) {
      if (len === 0) { pos += 1; continue; }
      const ch = chordAt(segs, pos);
      M.mel = nextMel(M.mel, lo, hi, ch, SC_MINOR, pos % 2 === 0);
      const tt = t + pos * BEAT, mm = M.mel, dd = len * BEAT * 0.96;
      q(tt, () => bowNote(mm, tt, dd, M.cello ? 0.05 : 0.04, { bright: M.cello ? 0.6 : 0.9, a: len >= 2 ? 0.3 : 0.15 }));
      pos += len;
    }
  }
  return 4 * BEAT;
}

// the surge (4/4 hurry): low strings in running eighths (warning) then sixteenths (rolling), the fiddle's high held note,
// then agitated diminished arpeggios, timpani
const OST8 = [0, 12, 0, 12, 1, 12, 0, 7];
const OST16 = [0, 0, 12, 0, 1, 0, 12, 0, 0, 0, 12, 0, 3, 2, 1, 0];
function surgeBar(t, s) {
  const r = M.rng, roll = s.surge === 'roll' || (!s.surge && M.tension > 0.6);
  if (!M.phr || M.phr.meter !== 4 || M.bar >= M.phr.bars.length) { M.phr = pickPhrase(SURGE); M.bar = 0; }
  const ph = M.phr, i = M.bar++, segs = ph.bars[i];
  let x = t, v = null;
  for (const [name, n] of segs) {
    const vv = voiceChord(name, 0, 52, 72), xx = x, dd = n * BEAT; v = vv;
    q(xx, () => { setDrone(vv.bass, xx); setDread(vv, xx); padChord(vv, xx, dd, roll ? 0.03 : 0.026, 10); });
    x += dd;
  }
  const n = roll ? 16 : 8, step = 4 * BEAT / n, pat = roll ? OST16 : OST8;
  for (let k = 0; k < n; k++) {
    const tk = t + k * step, bs = voiceBassOf(chordAt(segs, k * step / BEAT)), m = bs - 12 + pat[k] + (bs - 12 < 36 ? 12 : 0);
    const acc = k % (n / 4) === 0 ? 1 : 0.6;
    q(tk, () => bowNote(m, tk, step * 0.8, 0.05 * acc, { a: 0.012, rel: 0.06, vib: 0, scoop: false, bright: 0.55 }));
  }
  q(t, () => timp(45, t, 0.16));
  if (roll) { const t2 = t + 2 * BEAT; q(t2, () => timp(40, t2, 0.12)); }
  if (roll && i === ph.bars.length - 1) for (let k = 0; k < 6; k++) { const tk = t + 3 * BEAT + k * BEAT / 6; q(tk, () => timp(45, tk, 0.05 + 0.02 * k, 0.4)); }
  if (!roll) {   // the warning: one high fiddle note held across the bar
    if (i % 2 === 0) { const top = v.up[2] + 12; q(t, () => bowNote(top, t, 8 * BEAT * 0.95, 0.035, { a: 1.2, vib: 18 })); }
  } else if (i % 2 === 1 || r() < 0.3) {   // rolling: diminished / chord arpeggios in sixteenths on beats 3-4
    const tones = [...v.up.map((m) => m + 12), v.up[0] + 24, v.up[1] + 24];
    for (let k = 0; k < 8; k++) { const tk = t + 2 * BEAT + k * BEAT / 4, m = tones[k < 5 ? k : 8 - k]; q(tk, () => bowNote(m, tk, BEAT / 4 * 0.9, 0.028, { a: 0.01, rel: 0.05, vib: 0, scoop: false, bright: 0.8 })); }
  }
  return 4 * BEAT;
}

// distant church bells and the low-oil pulse under the walk
function walkExtras(now, horizon, s) {
  const r = M.rng;
  if (M.bellT <= horizon) {
    const t = Math.max(now, M.bellT);
    if (M.bellT > 0) { bellNote(r() < 0.6 ? 45 : 52, t, 0.035); if (r() < 0.3) bellNote(45, t + 2.8, 0.022); }
    M.bellT = t + 12 + r() * 16;
  }
  if (M.pulseT <= horizon) {
    const t = Math.max(now, M.pulseT), gap = lerp(0.85, 2.6, s.oil) / (1 + 0.15 * clamp01(s.near / 4));
    // a muffled timpani on A2, kept above the lantern's heartbeat (audio.js, 62->40 Hz) so it never masks it
    const hb = s.oil < 0.3 ? 0.55 : 1;
    if (M.tension < 0.2 && s.oil < 0.45) { thump(t, 0.13 * hb, 112, 104, 0.9, M.lay.perc, 0.35); if (r() < 0.35) thump(t + gap * 0.5, 0.05 * hb, 112, 104, 0.6, M.lay.perc, 0.3); }
    M.pulseT = t + gap;
  }
}

// ---------------------------------------------------------------- beacon stand: locked to the pistons' grid
function stand(now, horizon, s) {
  const stage = Math.min(5, Math.floor(s.beacon * 6));
  if (stage !== M.standStage) {
    M.standStage = stage;
    const v = voiceChord(STAND_PROG[stage]); setDrone(v.bass, now + 0.05); setDread(v, now + 0.05);
    padChord(v, now + 0.05, 8.5, 0.034);
    bowNote(STAND_TONE[stage], now + 0.1, 7.5, 0.035, { a: 1.0 });
    if (stage > 0) timp(45, now + 0.05, 0.13, 1.1);
    M.barT = now + 8;
  } else if (M.barT <= horizon) { const t = Math.max(now, M.barT), v = M.voice; padChord(v, t, 8, 0.034); M.barT = t + 8; }
  const g = s.grid, dur = g ? g.dur : 60 / 84 / 2;
  if (!M.gridT || M.gridT < now - 0.2) { M.gridT = g ? g.t : now + 0.05; while (M.gridT < now) M.gridT += dur; M.gridStep = g ? g.step : 0; }
  else if (g) { const n = Math.round((M.gridT - g.t) / dur); M.gridT = g.t + n * dur; M.gridStep = g.step + n; }  // stay locked to the pistons
  const every = s.beacon < 0.34 ? 4 : s.beacon < 0.67 ? 2 : 1;
  const v = M.voice || voiceChord('Am'), tones = v.up.map((m) => m + 12);
  while (M.gridT < horizon) {
    const i = M.gridStep++;
    if (i % every === 0) { const k = Math.floor(i / every); const m = tones[k % tones.length] - 12 * (Math.floor(k / tones.length) % 2); pipeNote(m, M.gridT, dur * Math.min(every, 2) * 0.8, 0.022 + 0.015 * s.beacon, M.lay.organ, false); }
    if (i % 8 === 0) pizz(v.bass, M.gridT, 0.08 + 0.04 * s.beacon, 0.6, M.lay.pizz, 0.3 + 0.7 * s.beacon);
    M.gridT += dur;
  }
}

// ---------------------------------------------------------------- the Lamp-Eater: church organ, pedal tones, the round in the reeds
function bossBar(t) {
  const r = M.rng;
  if (!M.phr || M.phr.meter !== 4 || M.bar >= M.phr.bars.length) {
    M.phr = BOSS.find((p) => p.name === (M.bossN < BOSS_ORDER.length ? BOSS_ORDER[M.bossN] : (r() < 0.4 ? 'BT' : BOSS_ORDER[Math.floor(r() * 5)])));
    M.bossN++; M.bar = 0;
  }
  const ph = M.phr, i = M.bar++, segs = ph.bars[i];
  if (i % 4 === 0) q(t, () => bellNote(45, t, 0.055));
  let x = t;
  for (const [name, n] of segs) {
    const v = voiceChord(name, 0, 55, 74), xx = x, ped = ph.ped || v.bass;
    q(xx, () => { setDrone(ped, xx); setDread(v, xx); organNote(ped - 12, xx, n * BEAT, 0.042, 0.15); organNote(ped, xx, n * BEAT, 0.024); });
    // the march: long-short-long on the manuals
    const rh = n === 4 ? [[0, 1.4], [1.5, 0.4], [2, 1.9]] : [[0, n - 0.1]];
    for (const [o, l] of rh) { const to = xx + o * BEAT; q(to, () => v.up.forEach((m, k) => organNote(m, to, l * BEAT, 0.02, k === 2 && !ph.mel ? 0.3 : 0))); }
    x += n * BEAT;
  }
  // low strings: the heavy eighths, with chromatic neighbours
  const B8 = [0, 0, 12, 0, 1, 0, -1, 0];
  for (let k = 0; k < 8; k++) { const tk = t + k * BEAT / 2, bs = voiceBassOf(chordAt(segs, k / 2)), m = bs + B8[k]; q(tk, () => bowNote(m, tk, BEAT / 2 * 0.8, 0.045 * (k % 2 ? 0.7 : 1), { a: 0.015, rel: 0.08, vib: 0, scoop: false, bright: 0.5 })); }
  q(t, () => timp(45, t, 0.2)); const t2 = t + 2 * BEAT; q(t2, () => timp(40, t2, 0.15));
  if (i % 4 === 3) for (let k = 0; k < 6; k++) { const tk = t + 3 * BEAT + k * BEAT / 6; q(tk, () => timp(40, tk, 0.06 + 0.02 * k, 0.4)); }
  // the round in the reed stop, doubled an octave down
  if (ph.mel) for (const [m, len, off] of ph.mel[i]) { const tt = t + off * BEAT; q(tt, () => { organNote(m, tt, len * BEAT * 0.95, 0.04, 0.6); organNote(m - 12, tt, len * BEAT * 0.95, 0.03, 0.5); }); }
  return 4 * BEAT;
}

// ---------------------------------------------------------------- dawn: the hymn, then hand-bells ringing changes
function dawnBar(t) {
  const r = M.rng;
  if (!M.phr || M.bar >= M.phr.bars.length) {
    const hymn = !M.phr || M.phr.name !== 'H';
    M.phr = hymn ? { name: 'H', bars: HYMN } : { name: 'peal', bars: PEAL.map((p) => [['C', 4, p]]) };
    M.bar = 0; if (hymn) M.hymnN++;
  }
  const ph = M.phr, i = M.bar++;
  if (ph.name === 'peal') {
    if (i === 0) { const v = voiceChord('C'); q(t, () => { setDrone(48, t); setDread(v, t); padChord(v, t, ph.bars.length * 4 * BEAT, 0.02); bellNote(48, t, 0.05); }); }
    const row = ROWS[ph.bars[i][0][2]];
    for (let k = 0; k < 8; k++) { const tk = t + k * BEAT / 2 + (r() - 0.5) * 0.03; q(tk, () => handbell(row[k], tk, 0.03 + (k === 7 ? 0.008 : 0), M.lay.bell, 2.4)); }
    return 4 * BEAT;
  }
  const full = M.hymnN > 1;
  let x = t;
  for (const [name, n, top] of ph.bars[i]) {
    const v = voiceChord(name, top, 55, 76), xx = x, dd = n * BEAT * 0.97;
    q(xx, () => {
      setDrone(v.bass, xx); setDread(v, xx);
      v.up.forEach((m, k) => reedNote(m, xx + k * 0.02, dd, k === 2 ? 0.03 : 0.024, M.lay.pad, (M.rng() - 0.5) * 6, 0.2, 0.5));
      organNote(v.bass, xx, dd, 0.03); if (full) organNote(v.bass - 12, xx, dd, 0.025);
      organNote(top, xx, dd, full ? 0.03 : 0.02); if (full) v.up.slice(0, 2).forEach((m) => organNote(m, xx, dd, 0.014));
      pipeNote(top + 12, xx, dd, 0.012, M.lay.organ, false);
    });
    x += n * BEAT;
  }
  if (i === 0 || i === 4) { const top = ph.bars[i][0][2]; q(t, () => { handbell(top, t, 0.035); bellNote(48, t, 0.04); }); }
  if (i === HYMN.length - 1) [72, 76, 79, 84].forEach((m, k) => { const tk = t + 2 * BEAT + k * 0.12; q(tk, () => handbell(m, tk, 0.025)); });
  return 4 * BEAT;
}

// ---------------------------------------------------------------- lose: after the organ winds down, a low chord and the toll
function loseBar(t) {
  const v = { bass: 45, up: [57, 60, 64] }; M.voice = v;
  q(t, () => { padChord(v, t, 12, 0.036, 14); setDread(v, t); });
  return 13;
}
function loseBells(now, horizon) {
  if (M.bellT <= horizon || M.bellT > now + 30) { const t = Math.max(now, M.bellT); if (M.modeT > 5) bellNote(40, t, 0.04); M.bellT = t + 11; }
}

// ---------------------------------------------------------------- Ambient (no melody)
function ambientBed(now, horizon, s, mode, swell) {
  const r = M.rng;
  // the chorale: slow chords over the pedal (C at dawn, A otherwise); now and then a barrel organ plays round a corner
  while (M.barT <= horizon) {
    const t = Math.max(now, M.barT);
    M.barT = t + ambientUnit(t, s, mode, swell);
    flush(horizon);
  }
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
  if (M.ambBellT <= horizon) { // a distant toll now and then (dawn: hand-bells ringing rounds far off)
    const t = Math.max(now, M.ambBellT);
    if (M.ambBellT > 0) {
      if (mode === 'dawn') { const row = ROWS[r() < 0.6 ? 'rounds' : 'queens']; row.forEach((m, k) => handbell(m, t + k * BEAT / 2 + (r() - 0.5) * 0.03, 0.02, M.lay.bell, 2.2)); }
      else { const n = r() < 0.5 ? 1 : 3; for (let k = 0; k < n; k++) bellNote(r() < 0.7 ? 45 : 40, t + k * 2.6, 0.03); }
    }
    M.ambBellT = t + (mode === 'dawn' ? 14 : 26) + r() * 26;
  }
  // a low heartbeat pulse under surges, the Lamp-Eater and the beacon stand (felt, not a tune). v8.9: not for low oil
  // (the lantern's own heartbeat carries that)
  const beat = mode === 'boss' ? 0.75 : mode === 'stand' ? 1.1 - 0.4 * s.beacon : mode === 'walk' && M.tension > 0.05 ? lerp(1.6, 0.8, M.tension) : 0;
  if (!beat) M.pulseT = 0;
  else {
    if (!M.pulseT || M.pulseT < now - 0.2) M.pulseT = now + 0.05;
    while (M.pulseT < horizon) { const t = M.pulseT; thump(t, 0.12, 80, 52, 0.5, M.lay.perc, 0.3); thump(t + 0.24, 0.07, 72, 48, 0.45, M.lay.perc, 0.2); M.pulseT += beat; }
  }
}
// one chorale chord (or one bar of a far-off organ fragment); returns its length
function ambientUnit(t, s, mode, swell) {
  const r = M.rng;
  if (M.frag) {   // a barrel organ somewhere down the street: 4 bars of the waltz, muffled and wavering
    const len = waltzBar(t, true, s, true);
    M.fragUntil = t + len + 2.5;
    if (M.bar >= 4) { M.frag = false; M.phr = null; M.bar = 0; M.voice = null; }
    return len;
  }
  if (!M.phr || M.bar >= M.phr.bars.length) {
    const calmish = (mode === 'walk' || mode === 'title') && swell < 0.42;
    if (calmish && M.phr && --M.fragWait <= 0) {
      M.fragWait = mode === 'title' ? 1 + Math.floor(r() * 2) : 2 + Math.floor(r() * 3);
      M.frag = true; M.phr = null; M.bar = 0;
      M.farPan.pan.setValueAtTime(r() < 0.5 ? -0.55 - 0.3 * r() : 0.55 + 0.3 * r(), t);
      M.farLP.frequency.setValueAtTime(mode === 'title' ? 1500 : 900 + 400 * r(), t);
      return ambientUnit(t, s, mode, swell);
    }
    const pool = mode === 'dawn' ? null : swell > 0.45 ? AMB_DARK : M.bright > 0.5 && r() < 0.6 ? AMB_BRIGHT : AMB_CALM;
    const bars = pool ? pool[Math.floor(r() * pool.length)] : HYMN.map((h) => h[0][0]);
    M.phr = { name: 'chorale', bars, meter: 4 }; M.bar = 0;
  }
  const name = M.phr.bars[M.bar++];
  const fast = mode === 'boss' || (mode === 'walk' && M.tension > 0.6) || mode === 'stand';
  const dur = (fast || mode === 'dawn' ? 4 : 8) * BEAT;
  const v = voiceChord(name, 0, 55, 72), ped = mode === 'dawn' ? 48 : 45;
  q(t, () => { setDrone(ped, t); setDread(v, t); padChord(v, t, dur, 0.034 * (mode === 'dawn' ? 1.1 : 1), 7); });
  return dur;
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
  n.connect(bp); bp.connect(e); e.connect(p); p.connect(M.lay.amb); n.start(t, r() * 1.5); n.stop(end);
}

// ---------------------------------------------------------------- stingers (skip the hush gate; still ducked + Music volume)
function amen(t, S, amp) {   // the plagal "Amen": F then C on the harmonium
  [[53, 57, 60, 65], [48, 55, 60, 64]].forEach((ch, k) => ch.forEach((m, i) => reedNote(m, t + k * 1.5 + i * 0.03, k ? 2.6 : 1.3, amp, S, (i - 1.5) * 4, 0.3, k ? 1.4 : 0.4)));
}
export function stinger(name) {
  if (!M || modeWanted === 'off') return;
  try {
    const t = M.ctx.currentTime + 0.03, S = M.sting;
    if (modeWanted === 'ambient') {   // no tunes: only bells
      if (name === 'beacon' || name === 'victory') { bellNote(36, t, 0.08, S, 7); [84, 79, 76, 72].forEach((m, i) => handbell(m, t + 0.6 + i * 0.32, 0.025, S, 2.6)); if (name === 'victory') bellNote(43, t + 1.2, 0.05, S, 7); }
      else if (name === 'lose') { bellNote(33, t + 0.2, 0.07, S, 7); bellNote(34, t + 0.25, 0.035, S, 6); }
      else if (name === 'dawn') bellNote(48, t, 0.05, S, 6);
      return;
    }
    if (name === 'beacon' || name === 'victory') {
      // resolving to C major: hand-bells ring down the scale (rounds) over a harmonium swell and a low C bell
      ROWS.rounds.forEach((m, i) => handbell(m, t + 0.15 + i * 0.16, 0.032, S, 2.6));
      [48, 55, 60, 64, 67].forEach((m, i) => reedNote(m, t + i * 0.04, 3.0, 0.03, S, (i - 2) * 4, 0.35, 1.4));
      keyNote(84, t + 1.5, 0.03, S, 0, 2.4);
      bellNote(36, t, 0.08, S, 7);
      if (name === 'victory') { bellNote(43, t + 1.2, 0.05, S, 7); amen(t + 2.2, S, 0.024); }
    } else if (name === 'lose') {
      // the barrel organ winds down: its round slows, sags out of tune and runs out of air; a cracked low bell
      const notes = [69, 72, 76, 79, 76, 73, 74, 71, 69];
      let x = t, beat = BEAT * 0.85;
      notes.forEach((m, i) => {
        const last = i === notes.length - 1, dur = last ? 3.2 : beat * 0.9, sag = -4 * Math.pow(i, 1.5), amp = 0.055 * Math.pow(0.92, i);
        pipeNote(m, x, dur, amp, S, i % 2 === 0, sag);
        if (i % 3 === 0) pipeNote([45, 45, 50, 45][i / 3] + 12, x, beat * 0.9, 0.03 * Math.pow(0.9, i), S, false, sag);
        x += beat; beat *= 1.13;
      });
      const tl = x - beat / 1.13;
      // the last note droops as the bellows empty
      const end = tl + 3.4; if (voice(end)) { const e = env(tl, 0.05, 0.03, 1.4, 1.6); e.connect(S); const o = osc('pipe', mtof(57), tl, end, e, -40); o.detune.linearRampToValueAtTime(-110, end); }
      bellNote(33, t + 0.4, 0.06, S, 7); bellNote(34, t + 0.45, 0.03, S, 6);
    } else if (name === 'dawn') {
      [72, 76, 79, 84].forEach((m, i) => handbell(m, t + i * 0.2, 0.03, S));
      [48, 55, 64, 67].forEach((m, i) => reedNote(m, t, 3, 0.026, S, (i - 1.5) * 4, 0.4, 1.2));
    } else if (name === 'surgeEnd') {
      amen(t + 0.4, S, 0.016);   // the release after a surge (audio.surgeSpent plays a C chord too)
    }
  } catch (e) { /* music is optional */ }
}

// seconds of audio-clock time since the conductor last ran (main.js's stall timer reads it)
export function musicIdle() { return M ? M.ctx.currentTime - (M.lastCall || 0) : 0; }
export function musicInfo() {
  if (!M) return { ready: false, vol: volWanted, setting: modeWanted };
  const t = M.ctx.currentTime;
  return { ready: true, setting: modeWanted, look: +(M.look || LOOK).toFixed(2), calls: M.calls || 0, mode: M.mode, section: M.frag ? 'far organ' : M.sec || (M.phr && M.phr.name) || '',
    phrase: M.phr ? M.phr.name : '', bar: M.bar, chord: M.chord, warmth: +M.w.toFixed(2), dread: +M.dread.toFixed(2), bright: +M.bright.toFixed(2), tension: +M.tension.toFixed(2),
    gate: +M.gate.gain.value.toFixed(2), duck: +M.duck.gain.value.toFixed(2), vol: volWanted, cpuMs: +((M.cpu || 0) / Math.max(1, M.calls || 1)).toFixed(3), voices: M.ends.filter((e) => e > t).length, levels: { ...M.levels }, notes: { ...M.notes } };
}
