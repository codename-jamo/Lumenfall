// All sound is synthesised with WebAudio (no files). The AudioContext is created / resumed only from
// a user gesture (init() is called from click handlers). If WebAudio is missing or throws, every
// method is a silent no-op.
//
// Graph:  sfx ─┐
//         ui  ─┼─> master(volume) ─> limiter ─> soft clip (ceiling -1 dBFS) ─> out
//         amb ─┤                ▲
//         mus ─┘   reverb (send)┘   (bells, choir, growls get a send into a short "smog" room)
//
// Gaslamp horror palette: hissing gas, brass and iron clanks, clockwork, bells, a choir in the smog.
//
// v8.12 flag `sfx`: recorded sounds (samples.js) play in place of these wherever a recording has loaded; each method
// below stays the fallback (the wrapper at the end asks samples.js first, and update() hands it the beds).
import { flag } from '../core/flags.js';
import { Samples } from './samples.js';

const MAX_VOICES = 56; // one-shot oscillator/noise voices alive at once
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
const PLAY_PHASES = ['walk', 'stand', 'boss', 'bossIntro', 'intro'];
// tuning read lazily from the game (audio.js has no import of data.js: it stays a standalone module)
const DATA_AMB = (G) => (G && G.data && G.data.ambience) || { range: 15, every: 2.6 };
let _dataW = null;
const DATA_W = () => _dataW || {};

// How far each world sound carries with playAt: the distance in metres at which it is at half volume.
// (Silent past about 5.5x this.) Sounds not listed use 8 m.
const SPATIAL_REF = {
  relight: 9, plant: 8, snuff: 9, zap: 10, mirror: 8, bellLamp: 10, steamHiss: 12, tripZap: 10, ratchet: 10,
  springThunk: 12, decoyBurst: 14, splice: 14, lampPickup: 7, emberSpawn: 10, mend: 12, sanctuary: 14, flare: 14,
  flash: 12, bellAbility: 22, enemyDie: 9, burst: 12, crit: 9, sizzle: 8, snufferHiss: 14, slam: 14, growl: 16, gulp: 14,
  watcherCue: 10, watcherScatter: 10, watcherCommit: 10, wispTell: 10,
  telegraph: 14,   // v8.12.2: wind-ups come from the Murk winding up (loud up close, faint across the map)
};

export class Audio {
  constructor() {
    this.ctx = null; this.vol = 0.8; this.muted = false;
    this.ends = []; this.last = Object.create(null); this.G = null;
    this.prevBeam = false; this.beatT = 0; this.step = 0; this.hbT = 0;
    this.musicMode = 'ambient'; this.gustT = 0;   // v8.8: main.js sets the music setting; Ambient leans on the wind
    // v8.12: the recorded sounds, fetched in the background a moment after boot (never blocks the title)
    this.smp = flag('sfx') ? new Samples(this) : null;
    const smp = this.smp; if (smp && globalThis.setTimeout) setTimeout(() => smp.load(), 1200);
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    try { this._build(); } catch (e) {
      try { this.ctx && this.ctx.close && this.ctx.close(); } catch (e2) { /* ignore */ }
      this.ctx = null; console.warn('audio unavailable', e);
    }
  }

  resume() {
    try { if (this.ctx && (this.ctx.state === 'suspended' || this.ctx.state === 'interrupted') && this.ctx.resume) { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); } } catch (e) { /* ignore */ }
  }

  _build() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.resume();
    const sr = ctx.sampleRate;

    // ---- master chain
    this.master = ctx.createGain(); this.master.gain.value = this.muted ? 0 : this.vol;
    const lim = ctx.createDynamicsCompressor();
    lim.threshold.value = -10; lim.knee.value = 4; lim.ratio.value = 12; lim.attack.value = 0.002; lim.release.value = 0.18;
    const clip = ctx.createWaveShaper(); const N = 2048, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) { const x = (i / (N - 1)) * 2 - 1, a = Math.abs(x); curve[i] = Math.sign(x) * (a < 0.6 ? a : 0.6 + 0.29 * Math.tanh((a - 0.6) / 0.29)); }
    clip.curve = curve; clip.oversample = '2x';
    this.master.connect(lim); lim.connect(clip); clip.connect(ctx.destination);
    this.limiter = lim;
    const bus = (g) => { const n = ctx.createGain(); n.gain.value = g; n.connect(this.master); return n; };
    this.sfx = bus(0.9); this.ui = bus(0.55); this.amb = bus(0.75); this.mus = bus(0.8);
    this.musicBus = bus(1); // MUSIC HOOK: the adaptive score (src/music.js) plays into this; its own volume + ducking live there

    // ---- noise buffers (made once, reused by every voice)
    const mk = (fill) => { const b = ctx.createBuffer(1, sr * 2, sr); fill(b.getChannelData(0)); return b; };
    this.noiseBuf = mk((d) => { for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; });
    this.brownBuf = mk((d) => { let l = 0; for (let i = 0; i < d.length; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; } });

    // ---- reverb: a short, dark, smoggy room from decaying noise
    const ir = ctx.createBuffer(2, Math.floor(sr * 2.2), sr);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / sr; lp += 0.35 * ((Math.random() * 2 - 1) - lp); d[i] = lp * Math.pow(1 - t / 2.2, 2.5) * (t < 0.012 ? t / 0.012 : 1); } }
    this.verb = ctx.createConvolver(); this.verb.buffer = ir;
    const vret = ctx.createGain(); vret.gain.value = 0.55; this.verb.connect(vret); vret.connect(this.master);

    // ---- loops
    // wind through the streets: brown noise, slowly breathing lowpass, stereo pair
    // v8.8: a longer buffer (no 2 s loop), a gust gain the update loop drives, and a thin whistling howl through the gaps
    this.windBus = ctx.createGain(); this.windBus.gain.value = 1; this.windBus.connect(this.amb);
    { const len = sr * 9, b = ctx.createBuffer(1, len, sr), d = b.getChannelData(0); let l = 0;
      for (let i = 0; i < len; i++) { l = (l + 0.02 * (Math.random() * 2 - 1)) / 1.02; d[i] = l * 3.5; }
      const fade = Math.floor(sr * 0.25); for (let i = 0; i < fade; i++) { const k = i / fade; d[len - fade + i] = d[len - fade + i] * (1 - k) + d[i] * k; } // seamless loop
      this.windBuf = b; }
    this.wind = this.loopNoise('lowpass', 320, 0.6, 0, this.windBuf, -0.5, 0, this.windBus);
    this.wind2 = this.loopNoise('lowpass', 260, 0.6, 0, this.windBuf, 0.5, 4.3, this.windBus);
    this.lfo(0.07, 140, this.wind.f.frequency); this.lfo(0.05, 110, this.wind2.f.frequency);
    this.howl = this.loopNoise('bandpass', 760, 11, 0, this.noiseBuf, -0.35, 0, this.windBus);
    this.howl2 = this.loopNoise('bandpass', 1180, 14, 0, this.noiseBuf, 0.4, 0.7, this.windBus);
    this.lfo(0.041, 240, this.howl.f.frequency); this.lfo(0.13, 60, this.howl.f.frequency); this.lfo(0.029, 330, this.howl2.f.frequency);
    // your own lantern: a faint gas hiss
    this.hiss = this.loopNoise('bandpass', 4200, 0.9, 0);
    // street lamps near you: gas hiss + a soft flame "fwoo" with flicker
    this.lampHiss = this.loopNoise('bandpass', 2600, 1.4, 0);
    this.lampFlame = this.loopNoise('lowpass', 240, 0.9, 0, this.brownBuf);
    this.flick = ctx.createGain(); this.flick.gain.value = 1; this.lampHiss.g.disconnect(); this.lampFlame.g.disconnect();
    this.lampHiss.g.connect(this.flick); this.lampFlame.g.connect(this.flick); this.lampPan = ctx.createStereoPanner(); this.flick.connect(this.lampPan); this.lampPan.connect(this.amb);
    this.lfo(3.1, 0.12, this.flick.gain); this.lfo(7.7, 0.08, this.flick.gain); this.lfo(0.6, 0.15, this.flick.gain);
    // the beam: a pressurised gas torch (roar + jet + tonal hum) and a warning whistle
    this.beamRoar = this.loopNoise('lowpass', 900, 0.7, 0, this.noiseBuf, 0, 0, this.sfx);
    this.beamJet = this.loopNoise('bandpass', 1600, 1.6, 0, this.noiseBuf, 0, 0.7, this.sfx);
    this.beamHum = this.loopOsc('sawtooth', 72, 'lowpass', 420, 0, this.sfx);
    this.beamHum2 = this.loopOsc('sine', 144, null, 0, 0, this.sfx);
    this.whistle = this.loopOsc('sine', 1900, null, 0, 0, this.sfx);
    this.lfo(6.5, 22, this.whistle.osc.frequency);
    this.lfo(9, 0.25, this.beamJet.f.Q);
    // a station pouring oil into your lantern (v8)
    this.pour = this.loopNoise('bandpass', 900, 0.8, 0, this.noiseBuf, 0, 0.3, this.sfx);
    this.lfo(4.3, 180, this.pour.f.frequency);
    // low oil: a soft heartbeat, scheduled in update (v8.9: replaced the valve whine and the lantern's sputter pops)

    // ---- the Murk choir (louder in the Murk and when a surge rolls): a low dissonant cluster sung through drifting vowel formants, plus whispers
    this.choir = ctx.createGain(); this.choir.gain.value = 0;
    this.choir.connect(this.mus); const cs = ctx.createGain(); cs.gain.value = 0.6; this.choir.connect(cs); cs.connect(this.verb);
    const pre = ctx.createGain(); pre.gain.value = 0.5;
    [[400, 6, 1], [820, 7, 0.7], [2500, 9, 0.18]].forEach(([f, q, g], i) => {
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = f; bp.Q.value = q;
      const gg = ctx.createGain(); gg.gain.value = g * 2.2; pre.connect(bp); bp.connect(gg); gg.connect(this.choir);
      this.lfo(0.05 + i * 0.03, f * 0.25, bp.frequency); // vowel drift "oo" <-> "ah"
    });
    // A1, Bb1, E2 (tritone), F2, A2, Bb2: two semitone rubs and a tritone
    [55, 58.27, 82.41, 87.31, 110, 116.54].forEach((f, i) => {
      for (const det of [-6, 7]) {
        const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det;
        this.lfo(0.09 + i * 0.05 + (det > 0 ? 0.02 : 0), 9, o.detune);
        const g = ctx.createGain(); g.gain.value = 0.05; o.connect(g); g.connect(pre); o.start();
      }
    });
    this.whisper = ctx.createGain(); this.whisper.gain.value = 0;
    {
      const s = ctx.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1800;
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3400; bp.Q.value = 4;
      this.lfo(0.37, 1400, bp.frequency); this.lfo(1.3, 500, bp.frequency);
      const am = ctx.createGain(); am.gain.value = 0.4; this.lfo(0.83, 0.35, am.gain); this.lfo(2.9, 0.2, am.gain);
      const pan = ctx.createStereoPanner(); this.lfo(0.21, 0.8, pan.pan);
      s.connect(hp); hp.connect(bp); bp.connect(am); am.connect(this.whisper); this.whisper.connect(pan); pan.connect(this.mus);
      const ws = ctx.createGain(); ws.gain.value = 0.5; pan.connect(ws); ws.connect(this.verb);
      s.start();
    }
  }

  setVolume(v) { this.vol = v; if (this.master && !this.muted) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, 0.02); }
  setMuted(m) { this.muted = !!m; if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.vol, this.ctx.currentTime, 0.02); }

  // ---- building blocks
  lfo(rate, depth, param) {
    const o = this.ctx.createOscillator(); o.frequency.value = rate; const g = this.ctx.createGain(); g.gain.value = depth;
    o.connect(g); g.connect(param); o.start(this.ctx.currentTime + Math.random() * 0.5); return o;
  }
  loopNoise(type, freq, q, gain, buf = this.noiseBuf, pan = 0, offset = 0, out = this.amb) {
    const ctx = this.ctx; const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g);
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(out); } else g.connect(out);
    src.start(0, offset || Math.random() * 1.5);
    return { src, f, g };
  }
  loopOsc(type, freq, ftype, ffreq, gain, out = this.amb) {
    const ctx = this.ctx; const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain; let f = null;
    if (ftype) { f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = ffreq; osc.connect(f); f.connect(g); } else osc.connect(g);
    g.connect(out); osc.start();
    return { osc, f, g };
  }
  set(param, v, tc = 0.08) { if (this.ctx) param.setTargetAtTime(v, this.ctx.currentTime, tc); }
  r(a, b) { return a + Math.random() * (b - a); }
  // rate limit: true if `name` may fire now
  gate(name, gap) { const t = this.ctx.currentTime; if (t - (this.last[name] ?? -1e9) < gap) return false; this.last[name] = t; return true; }
  voice(dur) {
    const t = this.ctx.currentTime; if (this.ends.length >= MAX_VOICES) this.ends = this.ends.filter((e) => e > t); // v8.6.1: was ">" so a full list never emptied and all sound stopped
    if (this.ends.length >= MAX_VOICES) return false; this.ends.push(t + dur); return true;
  }
  route(g, bus, verb, pan) {
    let n = g;
    if (pan) { const p = this.ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); n = p; }
    n.connect(bus || this.sfx);
    if (verb) { const s = this.ctx.createGain(); s.gain.value = verb; n.connect(s); s.connect(this.verb); }
  }
  env(node, t0, a, peak, dur) {
    const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(dur, a + 0.01));
    node.connect(g); return g;
  }
  // o: { f, to, dur, type, peak, delay, a, bus, verb, pan }
  T(o) {
    if (this._at) o = { ...o, peak: (o.peak ?? 0.1) * this._at.g, pan: (o.pan || 0) + this._at.pan };
    const dur = o.dur ?? 0.3; if (!this.voice(dur)) return;
    const t0 = this.ctx.currentTime + (o.delay || 0); const osc = this.ctx.createOscillator(); osc.type = o.type || 'sine';
    osc.frequency.setValueAtTime(o.f, t0); if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t0 + (o.slide ?? dur));
    let src = osc;
    if (o.lp) { const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = o.lp; osc.connect(f); src = f; }
    this.route(this.env(src, t0, o.a ?? 0.004, o.peak ?? 0.1, dur), o.bus, o.verb, o.pan);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }
  // o: { type, f, to, q, dur, peak, delay, a, bus, verb, pan, buf }
  Nz(o) {
    if (this._at) o = { ...o, peak: (o.peak ?? 0.1) * this._at.g, pan: (o.pan || 0) + this._at.pan };
    const dur = o.dur ?? 0.3; if (!this.voice(dur)) return;
    const t0 = this.ctx.currentTime + (o.delay || 0); const s = this.ctx.createBufferSource(); s.buffer = o.buf || this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = o.type || 'bandpass'; f.frequency.setValueAtTime(o.f, t0); f.Q.value = o.q ?? 1;
    if (o.to) f.frequency.exponentialRampToValueAtTime(o.to, t0 + dur);
    s.connect(f); this.route(this.env(f, t0, o.a ?? 0.004, o.peak ?? 0.1, dur), o.bus, o.verb, o.pan);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.05);
  }
  // struck metal: inharmonic partials, higher ones die first
  metal(f, peak, dur, delay = 0, ratios = [1, 2.32, 4.25, 6.63], bus = this.sfx, verb = 0.15, pan = 0) {
    ratios.forEach((k, i) => this.T({ f: f * k, dur: dur / (1 + i * 0.7), peak: peak / (1 + i * 0.9), delay, a: 0.002, bus, verb, pan }));
  }
  // warm church bell: hum, prime, minor-third tierce, quint, nominal; soft clapper strike
  churchBell(f, peak, delay = 0, dur = 3.5, bus = this.mus, verb = 0.5) {
    [[0.5, 1, 1.0], [1, 0.55, 0.7], [1.19, 0.45, 0.5], [1.5, 0.25, 0.4], [2, 0.45, 0.35], [2.98, 0.15, 0.2]].forEach(([k, a, d]) =>
      this.T({ f: f * k * this.r(0.998, 1.002), dur: dur * d, peak: peak * a, delay, a: 0.003, bus, verb }));
    this.Nz({ type: 'bandpass', f: f * 4, q: 2, dur: 0.05, peak: peak * 0.4, delay, bus, verb });
  }
  // music-box tine: fundamental + a faint high partial, quick decay
  tine(f, peak, delay = 0, bus = this.mus, verb = 0.3) {
    this.T({ f, dur: 1.1, peak, delay, a: 0.002, bus, verb });
    this.T({ f: f * 4.1, dur: 0.25, peak: peak * 0.25, delay, a: 0.001, bus, verb });
  }
  // legacy helpers kept for compatibility
  tone(freq, dur, type = 'sine', peak = 0.2, delay = 0, slideTo = null, a = 0.005) { this.T({ f: freq, dur, type, peak, delay, to: slideTo, a }); }
  noise(dur, type, freq, peak = 0.2, delay = 0, freqTo = null, q = 1, a = 0.005) { this.Nz({ dur, type, f: freq, peak, delay, to: freqTo, q, a }); }
  bell(freq, peak = 0.15, delay = 0, dur = 2.2) { this.churchBell(freq, peak, delay, dur); }

  // stereo pan + distance gain for a world position (needs update(G) to have run)
  // The listener is always YOUR lamplighter (G.local): on a co-op host G.player is whoever is being simulated.
  spatial(x, z, ref = 6) {
    if (this._at) return [1, 0];   // inside playAt: the distance is already applied once, from outside
    const P = this.G && (this.G.local || this.G.player); if (!P || x === undefined) return [1, 0];
    const dx = x - P.x, dz = z - P.z, d = Math.hypot(dx, dz) || 0.001;
    const pan = (dx * Math.cos(P.yaw || 0) - dz * Math.sin(P.yaw || 0)) / d;
    return [1 / (1 + (d / ref) ** 2), pan * Math.min(1, d / 3) * 0.8];
  }
  // v8.8.1 world sounds: play sound `name` as heard from (x, z). Volume and pan come from the distance to your own
  // lamplighter, and far-off sounds are skipped, so a teammate's relight across the map is faint or silent. In co-op
  // every player's machine runs this with its own listener (playAt is a broadcast sound; see main.js BROADCAST).
  playAt(name, x, z, ...args) {
    const f = this[name]; if (typeof f !== 'function') return;
    const [g, pan] = this.spatial(x, z, SPATIAL_REF[name] || 8);
    if (g < 0.03) return;
    this._at = { g, pan };
    try { f.apply(this, args); } finally { this._at = null; }
  }

  // ---- per-frame loop levels
  update(G) {
    if (!this.ctx) return;
    this.G = G;
    if (!_dataW && G.data) _dataW = G.data.watchers;
    const P = G.player, playing = PLAY_PHASES.includes(G.phase) && !G.paused;
    const now = this.ctx.currentTime;
    const maxOil = (G.stats0 && G.stats0.maxOil) || 100;
    const oilF = clamp01(P.oil / maxOil);
    const live = playing && P.alive;
    // v8 surge staging: the hush before the horn (wind, lamps and the choir drop out for a few seconds)
    const hush = playing && G.surge && G.surge.hush;
    const amb = hush ? 0.04 : 1;
    // v8.9.5: very low oil (k > 0.6, i.e. under 10 oil) pulls the ambience down so the heartbeat cuts through (the score
    // ducks itself on the 'lowOil' cue, sent from heartbeat)
    const duck = 1 - 0.4 * clamp01(((this.hbK || 0) - 0.6) / 0.4);
    this.set(this.amb.gain, 0.75 * amb * duck, hush ? 0.35 : 0.8);
    // v8.12 recorded beds (flag sfx): a bed plays its recording at Godot's level once that has decoded, and its synth
    // parts go silent; until then (or without the flag) the synth bed plays as before. Recordings already hold their
    // bus gain, so beds routed through the amb bus (for the hush, the gusts and the lamp pan) are divided by its 0.75.
    const S = this.smp; if (S) S.tick();
    const bed = (key, v, tc, out, rate) => !!S && S.bed(key, v, tc, out, rate);
    // v8.8 wind: louder and gustier than before (most in the Ambient music setting, where it carries the mood), the howl
    // rising on the Murk's ground and with a surge
    const amM = this.musicMode === 'ambient' ? 1 : 0, wk = (playing ? 1 : 0.45) * (1 + 0.45 * amM);
    const surgeK = playing && G.surge ? G.surge.intensity || 0 : 0, murkK = playing && P.inMurk ? 1 : 0;
    const wR = bed('wind', wk / 0.75, 0.6, this.windBus) ? 0 : 1;
    this.set(this.wind.g.gain, 0.12 * wk * wR, 0.6); this.set(this.wind2.g.gain, 0.1 * wk * wR, 0.6);
    const howl = (0.012 + 0.02 * amM + 0.012 * murkK + 0.03 * surgeK) * (playing ? 1 : 0.6);
    const hR = bed('howl', howl / 0.75, 1.2, this.windBus) ? 0 : 1;
    this.set(this.howl.g.gain, howl * hR, 1.2); this.set(this.howl2.g.gain, howl * 0.6 * hR, 1.2);
    if (now >= this.gustT) {   // gusts: the whole wind swells and falls on its own slow clock (Math.random: sound only)
      const big = Math.random() < 0.3;
      this.set(this.windBus.gain, big ? 1.5 + Math.random() * 0.5 : 0.6 + Math.random() * 0.6, big ? 1.4 : 2.5);
      this.gustT = now + (big ? 2.5 : 4) + Math.random() * 6;
    }
    this.set(this.hiss.g.gain, live ? 0.006 + 0.01 * oilF : 0, 0.2);

    // nearest lit lamps: gas hiss + flame, panned toward them
    let lampL = 0, lx = 0, lz = 0;
    if (live && G.lamps) for (const l of G.lamps) {
      if (!l.lit) continue; const d = Math.hypot(l.x - P.x, l.z - P.z); const k = clamp01(1 - d / 9) ** 2;
      if (k > 0) { lampL += k; lx += (l.x - P.x) * k; lz += (l.z - P.z) * k; }
    }
    lampL = Math.min(1.3, lampL);
    const lR = bed('lamp', lampL / 0.75, 0.25, this.lampPan) ? 0 : 1;
    this.set(this.lampHiss.g.gain, lampL * 0.035 * lR, 0.25); this.set(this.lampFlame.g.gain, lampL * 0.16 * lR, 0.25);
    if (lampL > 0) { const d = Math.hypot(lx, lz) || 1; this.set(this.lampPan.pan, ((lx * Math.cos(P.yaw || 0) - lz * Math.sin(P.yaw || 0)) / d) * 0.6, 0.2); }

    // beam
    const on = live && P.beamOn, h = clamp01(P.heat || 0);
    if (on && !this.prevBeam && this.gate('beamOn', 0.15) && !(S && S.play('beamOn'))) { this.Nz({ type: 'highpass', f: 2500, dur: 0.12, peak: 0.05 }); this.T({ f: 1400, dur: 0.03, type: 'square', peak: 0.015, lp: 3000 }); }
    if (!on && this.prevBeam && live && P.lock <= 0 && this.gate('beamOff', 0.15) && !(S && S.play('beamOff'))) { this.Nz({ type: 'bandpass', f: 1800, to: 600, q: 1.2, dur: 0.18, peak: 0.04 }); }
    this.prevBeam = on;
    // the recorded beam: three heats (0 / 50 / 100) crossfaded by heat, as Godot; its hum and whistle pitched with heat
    const bR = (S && S.hasBed('beam_0') && S.hasBed('beam_50') && S.hasBed('beam_100')) ? 0 : 1;
    if (!bR) { bed('beam_0', on && h < 0.5 ? 1 - h * 2 : 0, 0.035); bed('beam_50', on ? 1 - Math.abs(h - 0.5) * 2 : 0, 0.035); bed('beam_100', on && h > 0.5 ? h * 2 - 1 : 0, 0.035); }
    const humR = bed('hum', on ? 1 + h : 0, 0.05, null, (68 + h * 62) / 68) ? 0 : 1;
    this.set(this.beamRoar.g.gain, on ? (0.11 + h * 0.05) * bR : 0, 0.035);
    this.set(this.beamRoar.f.frequency, 700 + h * 1100, 0.1);
    this.set(this.beamJet.g.gain, on ? (0.05 + h * 0.05) * bR : 0, 0.035);
    this.set(this.beamJet.f.frequency, 1500 + h * 1700, 0.1);
    this.set(this.beamHum.g.gain, on ? (0.05 + h * 0.05) * humR : 0, 0.05);
    this.set(this.beamHum.osc.frequency, 68 + h * 62, 0.12); this.set(this.beamHum.f.frequency, 380 + h * 700, 0.12);
    this.set(this.beamHum2.g.gain, on ? (0.02 + h * 0.03) * humR : 0, 0.05); this.set(this.beamHum2.osc.frequency, 136 + h * 124, 0.12);
    const warn = on ? clamp01((h - 0.72) / 0.28) : 0;
    const whR = bed('whistle', warn * warn * 0.072, 0.06, null, (1700 + warn * 900) / 1700) ? 0 : 1;
    this.set(this.whistle.g.gain, warn * warn * 0.045 * whR, 0.06); this.set(this.whistle.osc.frequency, 1700 + warn * 900, 0.08);

    // v8.9 low oil: a soft, low heartbeat (lub-dub) from below DATA.player.lowOil; it quickens (about 48 -> 105 a minute)
    // and grows a little louder as oil runs out, and stops once you are back above it. Always YOUR lantern (G.local):
    // on a co-op host G.player can be another player mid-update, and teammates' oil never makes a sound here.
    this.heartbeat(G, now);

    // the Murk choir: a low murmur on the Murk's ground, swelling as a surge closes in
    let tide = 0;
    if (playing) tide = Math.max(P.inMurk ? 0.22 : 0, (G.surge && G.surge.intensity) || 0);
    if (G.phase === 'boss') tide = Math.max(tide, 0.55);
    const choirV = hush ? 0 : Math.pow(tide, 1.5) * 0.45, whisperV = hush ? 0 : clamp01((tide - 0.35) / 0.65) ** 2 * 0.5;
    const cR = bed('choir', choirV * duck, hush ? 0.3 : 0.5) ? 0 : 1, wsR = bed('whisper', whisperV * duck, 0.6) ? 0 : 1;   // recorded beds skip amb: duck them here
    this.set(this.choir.gain, choirV * cR, hush ? 0.3 : 0.5);
    this.set(this.whisper.gain, whisperV * wsR, 0.6);

    // a station refilling you: a soft pouring hiss
    const pour = live && P.oilRate > 3 && P.station;
    const pR = bed('pour', pour ? 0.13 : 0, 0.15) ? 0 : 1;   // v8.12.1: recording was 9 dB under the synth
    this.set(this.pour.g.gain, pour ? 0.045 * pR : 0, 0.15);
    // v8.12 (flag sfx, Godot-only extras): footsteps, the Murk's voices and their presence loops
    if (S) S.update(G, playing, hush);

    // v8 positional ambience: skitters and breathing from Murk you can't see (in the dark, near you), rate-limited
    if (live && !hush && G.enemies && this.gate('ambCheck', 0.5)) {
      const A = DATA_AMB(G);
      if (now - (this.last.skitter ?? -1e9) > A.every * this.r(0.8, 1.6)) {
        let best = null, bd = A.range;
        for (const e of G.enemies) {
          if (e.dead || e.rise < 1 || e.lvl > 0) continue;
          const d = Math.hypot(e.x - P.x, e.z - P.z);
          if (d < bd && d > (P.glowR || 0) + 0.5) { bd = d; best = e; }
        }
        if (best) { this.last.skitter = now; this.skitter(best.type, best.x, best.z); }
      }
    }

    // beacon stand: pistons and hammers; more lost households = faster, heavier, more parts
    if (G.phase === 'stand' && !G.paused) {
      const lost = Math.min(4, (G.nightStats && G.nightStats.lost) || 0), prog = (G.world && G.world.beacon && G.world.beacon.progress) || 0;
      const stepDur = 60 / (84 + lost * 9 + prog * 14) / 2; // 8th notes
      if (this.beatT < now) { this.beatT = now + 0.05; this.step = 0; }
      while (this.beatT < now + 0.12) { this.standStep(this.beatT - now, this.step++, lost, prog); this.beatT += stepDur; }
    }
  }
  standStep(d, s, lost, prog) {
    const k = 0.7 * (0.75 + 0.25 * prog + 0.1 * lost);
    // v8.12 (flag sfx): each machine part plays its recording when it has one (recorded at k = 1, Godot's levels)
    const rec = (key, g = 1) => !!this.smp && this.smp.play(key, { g, delay: d });
    if (s % 4 === 0 && !rec('stand_piston', k)) { // piston chuff + thump
      this.T({ f: 74, to: 46, dur: 0.18, peak: 0.12 * k, delay: d, a: 0.004 });
      this.Nz({ type: 'lowpass', f: 900, to: 180, q: 0.8, dur: 0.22, peak: 0.09 * k, delay: d, buf: this.brownBuf });
    }
    if (s % 4 === 2 && !rec('stand_steam', k)) this.Nz({ type: 'highpass', f: 3500, to: 2000, dur: 0.12, peak: 0.035 * k, delay: d }); // steam release
    if ((s % 8 === 4 || (lost >= 1 && s % 8 === 7)) && !rec('stand_metal', k)) this.metal(this.r(318, 326), 0.07 * k, 0.35, d, [1, 2.71, 5.1], this.sfx, 0.12);
    if (lost >= 2 && s % 2 === 1 && !rec('stand_tick')) this.T({ f: 2400 * this.r(0.97, 1.03), dur: 0.02, type: 'square', peak: 0.012, delay: d, lp: 4000 }); // escapement tick
    if (lost >= 3 && s % 16 === 0 && !rec('stand_bell', (0.05 + 0.01 * lost) / 0.1)) this.churchBell(98, 0.05 + 0.01 * lost, d, 2.5, this.mus, 0.5); // low toll for the lost
  }

  // ---- one-shots
  relight() {
    this.T({ f: 2800, dur: 0.02, type: 'square', peak: 0.03, lp: 5000 }); // igniter click
    this.Nz({ type: 'lowpass', f: 250, to: 2400, q: 0.8, dur: 0.45, peak: 0.22, a: 0.06, buf: this.brownBuf }); // gas "fwump"
    this.Nz({ type: 'bandpass', f: 3000, q: 1, dur: 0.6, peak: 0.03, delay: 0.1, a: 0.1 });
    this.T({ f: 392, dur: 1.0, type: 'triangle', peak: 0.05, delay: 0.14, bus: this.mus, verb: 0.3 });
    this.T({ f: 587, dur: 1.2, peak: 0.035, delay: 0.22, bus: this.mus, verb: 0.3 });
  }
  // relink cascade: one rising chime per re-ignited light (pentatonic, climbing with the hop count from the joining link)
  relinkChime(hop = 0) {
    if (!this.ctx || !this.gate('relinkChime', 0.035)) return;
    const scale = [0, 2, 4, 7, 9], h = Math.min(14, Math.max(0, hop));
    const semi = scale[h % 5] + 12 * Math.floor(h / 5), f = 523.25 * Math.pow(2, semi / 12);
    this.tine(f, 0.04, 0, this.mus, 0.35);
    this.T({ f: f / 2, dur: 0.5, type: 'triangle', peak: 0.025, a: 0.01, bus: this.mus, verb: 0.3 });
    if (h === 0) this.Nz({ type: 'lowpass', f: 250, to: 2200, q: 0.8, dur: 0.5, peak: 0.12, a: 0.05, buf: this.brownBuf }); // the gas catching
  }
  // a section of the chain just went dark: one descending tone
  cutTone(n = 1) {
    if (!this.ctx || !this.gate('cutTone', 0.4)) return;
    const k = Math.min(1, 0.5 + n * 0.08);
    this.T({ f: 466, to: 116, slide: 1.1, dur: 1.2, type: 'sawtooth', peak: 0.04 * k, a: 0.02, lp: 1400, bus: this.mus, verb: 0.45 });
    this.T({ f: 440, to: 110, slide: 1.1, dur: 1.2, type: 'triangle', peak: 0.05 * k, a: 0.02, bus: this.mus, verb: 0.45 });
    this.Nz({ type: 'lowpass', f: 900, to: 120, dur: 0.9, peak: 0.08 * k, a: 0.05, buf: this.brownBuf });
  }
  plant() {
    this.metal(this.r(150, 165), 0.14, 0.35, 0, [1, 2.4, 3.9]); // iron post hits the cobbles
    this.Nz({ type: 'lowpass', f: 600, to: 120, dur: 0.15, peak: 0.12, buf: this.brownBuf });
    this.T({ f: 2800, dur: 0.02, type: 'square', peak: 0.03, delay: 0.14, lp: 5000 });
    this.Nz({ type: 'lowpass', f: 300, to: 2400, q: 0.8, dur: 0.5, peak: 0.2, delay: 0.14, a: 0.06, buf: this.brownBuf });
    this.T({ f: 660, dur: 0.6, peak: 0.035, delay: 0.25, bus: this.mus, verb: 0.3 });
  }
  snuff() {
    if (!this.gate('snuff', 0.1)) return;
    this.Nz({ type: 'bandpass', f: 2600, to: 500, q: 1.5, dur: 0.6, peak: 0.12 });
    this.T({ f: 180, to: 90, dur: 0.12, peak: 0.08 });
  }
  houseSaved() {
    if (!this.gate('houseSaved', 0.4)) return;
    this.churchBell(261.6, 0.14, 0, 3.6); this.churchBell(329.6, 0.1, 0.18, 3.2); this.churchBell(392, 0.1, 0.36, 3.2);
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.tine(f, 0.035, 0.5 + i * 0.12));
    this.Nz({ type: 'lowpass', f: 300, to: 1800, dur: 0.8, peak: 0.1, a: 0.1, buf: this.brownBuf });
  }
  houseLost() {
    if (!this.gate('houseLost', 0.5)) return;
    this.churchBell(110, 0.09, 0, 3.5); this.churchBell(116.5, 0.05, 0.04, 3.2); // cracked toll
    this.T({ f: 220, to: 110, dur: 1.6, type: 'sawtooth', peak: 0.035, a: 0.3, lp: 900, bus: this.mus, verb: 0.5 });
    this.T({ f: 233, to: 116, dur: 1.6, type: 'sawtooth', peak: 0.03, delay: 0.05, a: 0.3, lp: 900, bus: this.mus, verb: 0.5 });
    this.Nz({ type: 'lowpass', f: 700, to: 100, dur: 1.5, peak: 0.1, a: 0.3, buf: this.brownBuf });
  }
  // Blazing burst: a chunky low thump, a body "whump", bright crackle and a brass ring
  burst() {
    if (!this.gate('burst', 0.05)) return;
    const p = this.r(0.92, 1.08);
    this.T({ f: 110 * p, to: 34, dur: 0.45, peak: 0.8, a: 0.002, slide: 0.25 });
    this.T({ f: 220 * p, to: 70, dur: 0.12, type: 'triangle', peak: 0.18, a: 0.001 });
    this.Nz({ type: 'lowpass', f: 2500, to: 140, q: 0.9, dur: 0.5, peak: 0.6, a: 0.002, buf: this.brownBuf });
    this.Nz({ type: 'highpass', f: 2200, dur: 0.06, peak: 0.25, a: 0.001 });
    for (let i = 0; i < 9; i++) this.Nz({ type: 'bandpass', f: this.r(2500, 6000), q: 3, dur: this.r(0.02, 0.05), peak: this.r(0.08, 0.16), delay: 0.03 + Math.pow(Math.random(), 1.6) * 0.5 });
    this.metal(523 * p, 0.05, 0.9, 0.01, [1, 2.0, 3.01], this.sfx, 0.3);
  }
  crit() {
    if (!this.gate('crit', 0.04)) return;
    const p = this.r(0.9, 1.12);
    this.T({ f: 1500 * p, to: 2600 * p, dur: 0.1, type: 'triangle', peak: 0.14, slide: 0.05 });
    this.metal(1800 * p, 0.12, 0.25, 0, [1, 1.52, 2.4]);
    for (let i = 0; i < 3; i++) this.Nz({ type: 'bandpass', f: this.r(3000, 6000), q: 3, dur: 0.03, peak: 0.14, delay: i * this.r(0.02, 0.05) });
  }
  sizzle(hot) {
    if (!this.gate('sizzle', hot ? 0.06 : 0.09)) return; // many beamed enemies -> one shared frying sound
    this.Nz({ type: 'bandpass', f: (hot ? 4200 : 2400) * this.r(0.85, 1.15), q: 2.5, dur: this.r(0.08, 0.14), peak: hot ? 0.24 : 0.15 });
  }
  // v8.9.5 (#23): being hit must not sound like a kill. Kills are low and dull (a thud of Murk) or a falling wisp chirp;
  // a hit is close, harsh and rising: a slap of the coat, a strained breath through teeth, the lantern glass chinking
  hurt(amount = 10) {
    if (!this.gate('hurt', 0.12)) return;
    const s = Math.min(1, 0.55 + amount / 40);
    this.T({ f: this.r(95, 110), to: 42, dur: 0.22, peak: 0.3 * s, a: 0.002 });
    this.Nz({ type: 'highpass', f: 1800, dur: 0.05, peak: 0.28 * s, a: 0.001 });                        // the slap
    this.Nz({ type: 'bandpass', f: 1100, to: 1900, q: 3.5, dur: 0.22, peak: 0.16 * s, a: 0.02 });       // hissed breath, rising
    this.T({ f: 230, to: 300, dur: 0.16, type: 'sawtooth', peak: 0.05 * s, lp: 1400, a: 0.01 });        // a strained grunt
    this.metal(this.r(2300, 2600), 0.07 * s, 0.35, 0.02, [1, 1.73, 2.9]);                                // glass chinks
    this.metal(this.r(700, 780), 0.04, 0.3, 0.01, [1, 2.76]);                                            // lantern rattles
  }
  // overheat: a heavy brass clank, then the relief valve vents steam
  overheat() {
    if (!this.gate('overheat', 0.5)) return;
    this.metal(196, 0.2, 0.8, 0, [1, 2.32, 3.73, 5.18, 6.63], this.sfx, 0.2);
    this.metal(147, 0.14, 0.6, 0.11, [1, 2.32, 3.73]);
    this.T({ f: 80, to: 45, dur: 0.2, peak: 0.25 });
    this.Nz({ type: 'bandpass', f: 2400, to: 1100, q: 0.8, dur: 1.3, peak: 0.12, delay: 0.08, a: 0.03 });
    this.Nz({ type: 'bandpass', f: 1200, to: 500, q: 1, dur: 1.2, peak: 0.08, delay: 0.08, a: 0.05 });
  }
  zap() {
    if (!this.gate('zap', 0.08)) return;
    const p = this.r(0.85, 1.15);
    this.T({ f: 110 * p, dur: 0.16, type: 'sawtooth', peak: 0.14, lp: 2500 });
    this.T({ f: 1800 * p, to: 600, dur: 0.1, type: 'square', peak: 0.025, lp: 4000 });
    for (let i = 0; i < 4; i++) this.Nz({ type: 'bandpass', f: 3500, q: 1.5, dur: 0.02, peak: 0.1, delay: i * 0.03 + this.r(0, 0.015) });
  }
  bellLamp(x, z) {
    const [g, pan] = this.spatial(x, z, 7); if (g < 0.03) return;
    this.metal(880 * this.r(0.985, 1.015), 0.09 * g, 1.3, 0, [1, 2.0, 2.76, 4.07], this.sfx, 0.35, pan); // handbell
  }
  enemyDie(type) {
    if (!this.gate('die_' + type, 0.05)) return;
    const p = this.r(0.88, 1.12);
    if (type === 'wisp') { this.T({ f: 1300 * p, to: 250, dur: 0.22, peak: 0.13 }); this.Nz({ type: 'bandpass', f: 3000 * p, q: 2, dur: 0.2, peak: 0.1 }); }
    else if (type !== 'lampEater') { this.Nz({ type: 'lowpass', f: 1600 * p, to: 140, q: 1.2, dur: 0.4, peak: 0.22, buf: this.brownBuf }); this.T({ f: 140 * p, to: 50, dur: 0.25, peak: 0.16 }); }
    // v8.9.5 (#23): every kill ends on a short bright ping (the Murk burning away), falling where a hit rises
    if (type !== 'lampEater') this.metal((type === 'wisp' ? 1568 : 1175) * p, 0.045, 0.28, 0.05, [1, 2.0, 3.0]);
    if (type === 'lampEater') {
      this.T({ f: 55, to: 22, dur: 2.8, type: 'sawtooth', peak: 0.16, lp: 300 });
      this.Nz({ type: 'lowpass', f: 2200, to: 60, dur: 2.8, peak: 0.3, buf: this.brownBuf });
      this.churchBell(82.4, 0.15, 0.2, 4);
    }
  }
  growl(big) {
    if (!this.gate(big ? 'growlB' : 'growl', big ? 0.4 : 0.18)) return;
    const p = this.r(0.85, 1.15);
    this.Nz({ type: 'lowpass', f: (big ? 260 : 450) * p, to: big ? 90 : 160, q: 4, dur: big ? 1.0 : 0.55, peak: big ? 0.35 : 0.2, a: 0.08, buf: this.brownBuf, verb: big ? 0.3 : 0 });
    this.T({ f: (big ? 52 : 78) * p, to: big ? 38 : 58, dur: big ? 1 : 0.5, type: 'sawtooth', peak: big ? 0.12 : 0.07, a: 0.08, lp: 500 });
  }
  // enemy wind-up cue: clockwork ratchet accelerating into a rising whine. kind: 'gloam' | 'lampEater' | 'snuffer' | other
  telegraph(kind = 'gloam', dur) {
    if (!this.gate('tele_' + kind, 0.25)) return;
    const big = kind === 'lampEater', D = dur || (big ? 1.0 : 0.6);
    const base = big ? 900 : kind === 'snuffer' ? 3200 : 1800;
    let t = 0, gap = D / 5;
    while (t < D - 0.02) { this.T({ f: base * this.r(0.95, 1.05), dur: 0.025, type: 'square', peak: big ? 0.07 : 0.05, delay: t, lp: 5000 }); t += gap; gap = Math.max(0.03, gap * 0.72); }
    this.Nz({ type: 'bandpass', f: big ? 300 : 700, to: big ? 1400 : 2600, q: 3, dur: D, peak: big ? 0.18 : 0.11, a: D * 0.8 });
  }
  // mirror post reflection: glassy ping sweeping up with a shimmer
  mirror() {
    if (!this.gate('mirror', 0.15)) return;
    const p = this.r(0.95, 1.05);
    this.T({ f: 1760 * p, to: 2640 * p, dur: 0.5, peak: 0.05, slide: 0.08, verb: 0.4 });
    this.T({ f: 2637 * p, dur: 0.7, peak: 0.03, delay: 0.03, verb: 0.4 });
    this.Nz({ type: 'bandpass', f: 4500, q: 1.5, dur: 0.25, peak: 0.02, a: 0.02 });
  }
  // boss phase change: great bell, brass groan, choir swell
  phase() {
    if (!this.gate('phase', 1)) return;
    this.churchBell(73.4, 0.22, 0, 5); this.churchBell(77.8, 0.12, 0.06, 4.5);
    this.T({ f: 98, to: 73, dur: 2, type: 'sawtooth', peak: 0.1, a: 0.4, lp: 700, verb: 0.4 });
    this.T({ f: 138.6, to: 103, dur: 2, type: 'sawtooth', peak: 0.08, a: 0.4, lp: 700, verb: 0.4 });
    this.Nz({ type: 'lowpass', f: 150, to: 1200, dur: 1.4, peak: 0.25, a: 0.9, buf: this.brownBuf });
    if (this.choir) { const t = this.ctx.currentTime; this.choir.gain.cancelScheduledValues(t); this.choir.gain.setTargetAtTime(0.5, t, 0.3); }
  }
  // meta milestone / ledger entry: a music-box flourish (ui bus)
  ledger() {
    if (!this.gate('ledger', 0.3)) return;
    [784, 988, 1175, 1568].forEach((f, i) => this.tine(f, 0.05, i * 0.09, this.ui, 0.25));
    this.tine(1976, 0.035, 0.45, this.ui, 0.3);
  }
  slam(a = 1) {
    if (!this.gate('slam', 0.1)) return;
    this.T({ f: 70, to: 28, dur: 0.5, peak: 0.45 * a, a: 0.002 });
    this.Nz({ type: 'lowpass', f: 1000, to: 90, dur: 0.4, peak: 0.3 * a, buf: this.brownBuf });
    if (a > 0.7) this.metal(110, 0.08 * a, 0.6, 0, [1, 2.32, 3.73], this.sfx, 0.3);
  }
  gulp() {
    this.T({ f: 300, to: 80, dur: 0.5, peak: 0.18 }); this.T({ f: 200, to: 60, dur: 0.6, peak: 0.14, delay: 0.2 });
    this.Nz({ type: 'bandpass', f: 600, to: 150, q: 4, dur: 0.8, peak: 0.1, buf: this.brownBuf });
  }
  snufferHiss() {
    if (!this.gate('snufferHiss', 1.0)) return;
    this.Nz({ type: 'bandpass', f: 4500, to: 1800, q: 3, dur: 0.9, peak: 0.18, a: 0.2, verb: 0.3 });
  }
  denied() { if (!this.gate('denied', 0.2)) return; this.T({ f: 160, dur: 0.12, type: 'square', peak: 0.09, lp: 1200, bus: this.ui }); this.T({ f: 120, dur: 0.18, type: 'square', peak: 0.08, delay: 0.1, lp: 1200, bus: this.ui }); }
  click() { if (!this.gate('click', 0.03)) return; this.T({ f: 1300 * this.r(0.95, 1.05), dur: 0.03, type: 'square', peak: 0.08, lp: 4000, bus: this.ui }); this.T({ f: 2600, dur: 0.015, peak: 0.03, delay: 0.025, bus: this.ui }); }
  beaconStart() {
    this.churchBell(196, 0.16, 0, 4);
    this.Nz({ type: 'lowpass', f: 200, to: 2600, dur: 1.5, peak: 0.18, a: 0.3, buf: this.brownBuf });
    this.metal(98, 0.12, 1.0, 0.3, [1, 2.32, 3.73]);
  }
  beaconBell(i) { this.churchBell([392, 440, 494, 523, 587, 659, 784][i % 7], 0.09, 0, 2.4); }
  dawn() {
    [523, 659, 784, 1047, 784, 659, 784, 1047].forEach((f, i) => this.tine(f, 0.045, i * 0.22));
    this.churchBell(261.6, 0.14, 0.1, 4.5);
  }
  snuffedOut() {
    this.Nz({ type: 'bandpass', f: 2500, to: 200, q: 2, dur: 1.5, peak: 0.18 });
    this.T({ f: 220, to: 55, dur: 2.5, peak: 0.09, delay: 0.3, verb: 0.4 });
    this.churchBell(98, 0.1, 0.5, 4);
  }
  // a surge is coming: a low horn through the smog + a rising rush
  surgeWarn() {
    if (!this.gate('surgeWarn', 2)) return;
    this.T({ f: 73.4, to: 69, dur: 2.6, type: 'sawtooth', peak: 0.07, lp: 420, a: 0.5, verb: 0.5 });
    this.T({ f: 110, to: 104, dur: 2.4, type: 'sawtooth', peak: 0.05, lp: 520, a: 0.5, delay: 0.15, verb: 0.5 });
    this.Nz({ type: 'lowpass', f: 150, to: 1400, dur: 3.5, peak: 0.16, a: 2.2, buf: this.brownBuf, verb: 0.4 });
    this.churchBell(98, 0.08, 0.4, 3.5);
  }
  // the low-oil heartbeat (called from update): k 0..1 = how far below the threshold your oil is
  heartbeat(G, now) {
    const P = G.local || G.player, low = (G.data && G.data.player && G.data.player.lowOil) || 25;
    const live = PLAY_PHASES.includes(G.phase) && !G.paused && P && P.alive;
    const k = live && P.oil < low ? clamp01((low - P.oil) / low) : -1;
    this.hbK = k;
    if (k < 0) { this.hbT = 0; return; }
    if (this.hbT < now) this.hbT = now + 0.05;
    while (this.hbT < now + 0.15) {
      const d = this.hbT - now, gap = 1.25 - 0.68 * k, p = 0.075 + 0.055 * k;
      // lub: a felt sine thump with a lowpassed breath of brown noise for body; dub: softer, a little lower
      // (v8.12 flag sfx: the recorded lub and dub, recorded at half level as Godot plays them, replace these two thumps)
      const dub = d + Math.min(0.3, 0.2 + 0.08 * (1 - k));
      const S = this.smp, rec = !!S && S.has('heart_lub') && S.has('heart_dub');
      // v8.12.1: was p*2, too quiet (playtest); v8.13: x(4.5 + 1.5k), a little more as oil runs out (footsteps duck too, samples.js)
      const hg = p * (4.5 + 1.5 * k);
      if (rec) { S.play('heart_lub', { g: hg, delay: d }); S.play('heart_dub', { g: hg, delay: dub }); }
      else {
        this.T({ f: 58, to: 40, dur: 0.17, peak: p, delay: d, a: 0.012, lp: 180 });
        this.Nz({ type: 'lowpass', f: 150, to: 80, dur: 0.12, peak: p * 0.5, delay: d, a: 0.01, buf: this.brownBuf });
        this.T({ f: 52, to: 37, dur: 0.2, peak: p * 0.68, delay: dub, a: 0.014, lp: 160 });
        this.Nz({ type: 'lowpass', f: 130, to: 70, dur: 0.12, peak: p * 0.3, delay: dub, a: 0.012, buf: this.brownBuf });
      }
      // v8.9.5 (#22, #23): the thump above sits below what laptop speakers and most headsets play, so each beat also gets
      // an audible body (an octave or two up) and a soft knock on top; quiet at first, plain once oil is nearly gone
      const q = 0.05 + 0.09 * k;
      this.T({ f: 175, to: 110, dur: 0.13, type: 'triangle', peak: q, delay: d, a: 0.006, lp: 900 });
      this.Nz({ type: 'bandpass', f: 900, to: 500, q: 2.5, dur: 0.035, peak: q * 0.7, delay: d, a: 0.002 });
      this.T({ f: 150, to: 98, dur: 0.15, type: 'triangle', peak: q * 0.68, delay: dub, a: 0.008, lp: 800 });
      this.Nz({ type: 'bandpass', f: 760, to: 420, q: 2.5, dur: 0.03, peak: q * 0.45, delay: dub, a: 0.002 });
      // under 10 oil: the lantern gutters (a few dry crackles between beats)
      if (k > 0.6 && this.onCue) { try { this.onCue('lowOil', [k]); } catch (e) { /* music is optional */ } }
      if (k > 0.6) for (let i = 0, n = 2 + Math.floor(Math.random() * 3); i < n; i++)
        this.Nz({ type: 'bandpass', f: this.r(2600, 4800), q: 4, dur: this.r(0.015, 0.04), peak: 0.03 + 0.05 * (k - 0.6), delay: d + 0.35 + Math.random() * gap * 0.5 });
      this.hbN = (this.hbN || 0) + 1;   // QA: beats scheduled (tests count these)
      this.hbT += gap;
    }
  }
  // ---- v8 one-shots
  // unseen Murk: a wisp's skitter (dry clicks), a gloam's breath; panned and dulled by distance
  skitter(type, x, z) {
    const [g, pan] = this.spatial(x, z, 5); if (g < 0.04) return;
    if (type === 'gloam' || type === 'lampEater') {
      this.Nz({ type: 'lowpass', f: 420, to: 260, q: 0.9, dur: 1.1, peak: 0.09 * g + 0.02, a: 0.35, pan, buf: this.brownBuf, verb: 0.25 });
      this.Nz({ type: 'bandpass', f: 600, to: 380, q: 3, dur: 0.9, peak: 0.03 * g, a: 0.3, delay: 1.2, pan, verb: 0.2 });
    } else {
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i++) this.Nz({ type: 'bandpass', f: this.r(2400, 4200), q: 6, dur: 0.025, peak: 0.05 * g + 0.012, delay: i * this.r(0.05, 0.11), pan, verb: 0.15 });
    }
  }
  // a watcher takes its place at the edge of your light: a slow inhaled whisper from that side
  watcherCue(x, z) {
    if (!this.gate('watcherCue', (DATA_W().cueEvery) || 9)) return;
    const [g, pan] = this.spatial(x, z, 7);
    this.Nz({ type: 'bandpass', f: 2600, to: 1400, q: 5, dur: 1.4, peak: 0.05 + 0.05 * g, a: 0.6, pan, verb: 0.5 });
    this.T({ f: 98, to: 92, dur: 1.6, type: 'sawtooth', peak: 0.025, lp: 300, a: 0.5, pan, verb: 0.4 });
  }
  watcherScatter(x, z) {
    if (!this.gate('watcherScatter', 0.6)) return;
    const [g, pan] = this.spatial(x, z, 6);
    this.Nz({ type: 'bandpass', f: 3200, to: 900, q: 3, dur: 0.35, peak: 0.06 * g + 0.02, pan, verb: 0.3 });
  }
  watcherCommit(x, z) {
    if (!this.gate('watcherCommit', 1.5)) return;
    const [g, pan] = this.spatial(x, z, 6);
    this.Nz({ type: 'lowpass', f: 700, to: 200, q: 1.2, dur: 0.5, peak: 0.08 * g + 0.03, pan, buf: this.brownBuf, verb: 0.3 });
    this.T({ f: 140, to: 70, dur: 0.45, type: 'sawtooth', peak: 0.04 * g + 0.01, lp: 500, pan });
  }
  // a surge is spent: a warm, quiet chord (the valley after the peak)
  surgeSpent() {
    if (!this.gate('surgeSpent', 5)) return;
    [261.6, 329.6, 392].forEach((f, i) => this.T({ f, dur: 2.4, peak: 0.025, a: 0.6, delay: i * 0.12, bus: this.mus, verb: 0.5 }));
  }
  // a teammate went down: a sharp double bell everyone else hears
  partnerDown() {
    if (!this.gate('partnerDown', 2)) return;
    this.metal(880, 0.08, 0.6, 0, [1, 2.4, 3.9], this.ui, 0.3); this.metal(660, 0.07, 0.8, 0.22, [1, 2.4, 3.9], this.ui, 0.3);
  }
  // ---- v8.2: jump, embers, cards, abilities
  jump() { if (!this.gate('jump', 0.2)) return; this.Nz({ type: 'bandpass', f: 900, to: 1600, q: 0.8, dur: 0.12, peak: 0.03 }); }
  land() { if (!this.gate('land', 0.2)) return; this.Nz({ type: 'lowpass', f: 400, q: 0.7, dur: 0.12, peak: 0.06, buf: this.brownBuf }); this.T({ f: 90, to: 60, dur: 0.1, peak: 0.04 }); }
  emberGrab(n = 1) {
    if (!this.gate('emberGrab', 0.05)) return;
    const f = 880 * Math.pow(2, ((this.emberStep = ((this.emberStep || 0) + 1) % 5) * 2) / 12);
    this.tine(f, 0.05, 0, this.ui, 0.3); void n;
  }
  emberSpawn(x, z) { if (!this.gate('emberSpawn', 0.25)) return; const [g, pan] = this.spatial(x, z, 10); this.T({ f: 1320, to: 1760, dur: 0.25, peak: 0.02 * g + 0.006, pan, verb: 0.4 }); }
  // v8.6: the ember bar filled: louder, unmistakable. A rising music-box run, a warm bell under it, a soft whoosh of sparks
  barFull() {
    if (!this.ctx || !this.gate('barFull', 1)) return;
    [523, 659, 784, 1047, 1319].forEach((f, i) => this.tine(f, 0.13, i * 0.065, this.ui, 0.45));
    this.churchBell(262, 0.07, 0.05, 2.6, this.ui, 0.5);
    this.Nz({ type: 'bandpass', f: 1800, to: 5200, q: 1.2, dur: 0.55, peak: 0.05, a: 0.08, bus: this.ui, verb: 0.4 });
  }
  cardTaken() { if (!this.gate('cardTaken', 0.2)) return; this.metal(1047, 0.06, 0.7, 0, [1, 2.0, 3.0], this.ui, 0.3); this.tine(1568, 0.04, 0.08, this.ui); }
  abilityReady() { if (!this.gate('abilityReady', 0.3)) return; this.tine(1760, 0.025, 0, this.ui, 0.2); }
  abilityDenied() { if (!this.gate('abilityDenied', 0.25)) return; this.T({ f: 180, dur: 0.08, type: 'square', peak: 0.03, lp: 900, bus: this.ui }); }
  oilFlask() { if (!this.gate('oilFlask', 0.3)) return; for (let i = 0; i < 5; i++) this.T({ f: 400 + i * 90, to: 300 + i * 80, dur: 0.07, peak: 0.04, delay: i * 0.06, type: 'sine' }); this.Nz({ type: 'bandpass', f: 1800, q: 3, dur: 0.4, peak: 0.02, a: 0.05 }); }
  mend(x, z) { if (!this.gate('mend', 0.3)) return; const [g, pan] = this.spatial(x, z, 12); [660, 880, 990].forEach((f, i) => this.T({ f, dur: 0.6, peak: 0.03 * g + 0.01, a: 0.05, delay: i * 0.08, pan, verb: 0.4 })); }
  sanctuary(x, z) { if (!this.gate('sanctuary', 0.5)) return; const [g, pan] = this.spatial(x, z, 12); this.churchBell(392, 0.06 * g + 0.02, 0, 2.5, this.sfx, 0.5); this.Nz({ type: 'lowpass', f: 600, dur: 0.8, peak: 0.04 * g, pan, buf: this.brownBuf, a: 0.2 }); }
  flare(x, z) { if (!this.gate('flare', 0.3)) return; const [g, pan] = this.spatial(x, z, 14); this.Nz({ type: 'highpass', f: 2500, to: 1200, q: 0.7, dur: 1.2, peak: 0.05 * g + 0.015, pan, a: 0.02 }); this.T({ f: 220, to: 110, dur: 0.3, peak: 0.05 * g, pan }); }
  throwWhoosh() { if (!this.gate('throw', 0.15)) return; this.Nz({ type: 'bandpass', f: 600, to: 1800, q: 1.2, dur: 0.25, peak: 0.04 }); }
  bellAbility(x, z) { if (!this.gate('bellAbility', 0.5)) return; const [g] = this.spatial(x, z, 20); this.churchBell(330, 0.1 * g + 0.04, 0, 3, this.sfx, 0.6); this.churchBell(330, 0.06 * g + 0.02, 0.6, 2.5, this.sfx, 0.6); }
  flash(x, z) { if (!this.gate('flash', 0.2)) return; const [g, pan] = this.spatial(x, z, 10); this.Nz({ type: 'highpass', f: 3000, q: 0.5, dur: 0.18, peak: 0.12 * g + 0.04, pan }); this.T({ f: 1200, to: 200, dur: 0.35, type: 'sawtooth', peak: 0.05 * g + 0.02, lp: 3000, pan }); this.T({ f: 60, dur: 0.4, peak: 0.08 * g, pan }); }
  overcharge() { if (!this.gate('overcharge', 0.4)) return; this.T({ f: 110, to: 440, dur: 0.5, type: 'sawtooth', peak: 0.05, lp: 1800 }); this.T({ f: 220, to: 880, dur: 0.5, type: 'square', peak: 0.02, lp: 2500, delay: 0.05 }); }
  shutter() { if (!this.gate('shutter', 0.4)) return; this.Nz({ type: 'bandpass', f: 2400, q: 4, dur: 0.05, peak: 0.08 }); this.Nz({ type: 'bandpass', f: 1500, q: 4, dur: 0.05, peak: 0.07, delay: 0.06 }); this.T({ f: 300, to: 150, dur: 0.3, peak: 0.03 }); }
  unshutter() { if (!this.gate('unshutter', 0.4)) return; this.Nz({ type: 'bandpass', f: 1800, q: 4, dur: 0.05, peak: 0.07 }); this.T({ f: 150, to: 400, dur: 0.25, peak: 0.03 }); }
  lampPickup() { if (!this.gate('lampPickup', 0.3)) return; this.metal(740, 0.05, 0.3, 0, [1, 2.7], this.sfx, 0.1); this.T({ f: 500, to: 260, dur: 0.25, peak: 0.03 }); }
  // v8.7 the Tinkerer: ratchet clicks (a trap wound and set), a spring thunk (a trap snaps shut), a steam hiss (Spring Lamp)
  ratchet(x, z, n = 3) { if (!this.gate('ratchet', 0.2)) return; const [g, pan] = this.spatial(x, z, 10); for (let i = 0; i < n; i++) this.Nz({ type: 'bandpass', f: 3200 - i * 150, q: 6, dur: 0.025, peak: 0.07 * g + 0.02, delay: i * 0.07, pan }); }
  springThunk(x, z) { if (!this.gate('springThunk', 0.12)) return; const [g, pan] = this.spatial(x, z, 12); this.T({ f: 140, to: 55, dur: 0.22, peak: 0.12 * g + 0.03, pan }); this.metal(520, 0.05 * g + 0.015, 0.35, 0.01, [1, 1.9, 3.1], this.sfx, 0.15, pan); this.T({ f: 900, to: 300, dur: 0.18, type: 'triangle', peak: 0.03 * g, pan, delay: 0.02 }); }
  steamHiss(x, z) { if (!this.gate('steamHiss', 0.25)) return; const [g, pan] = this.spatial(x, z, 12); this.Nz({ type: 'highpass', f: 2600, to: 4200, q: 0.6, dur: 0.6, peak: 0.07 * g + 0.015, a: 0.02, pan }); this.T({ f: 90, to: 60, dur: 0.15, peak: 0.05 * g, pan }); }
  splice(x, z) { if (!this.gate('splice', 0.3)) return; const [g, pan] = this.spatial(x, z, 16); this.Nz({ type: 'bandpass', f: 900, to: 2600, q: 2, dur: 0.3, peak: 0.05 * g + 0.02, pan }); this.metal(880, 0.04 * g + 0.015, 0.8, 0.25, [1, 2.0, 3.0], this.sfx, 0.3, pan); }
  decoyBurst(x, z) { if (!this.gate('decoyBurst', 0.3)) return; const [g, pan] = this.spatial(x, z, 14); this.Nz({ type: 'lowpass', f: 1600, to: 300, dur: 0.5, peak: 0.12 * g + 0.03, pan, a: 0.005 }); this.T({ f: 80, to: 40, dur: 0.4, peak: 0.1 * g, pan }); this.metal(660, 0.04 * g, 0.6, 0.05, [1, 2.3, 3.7], this.sfx, 0.3, pan); }
  tripZap(x, z) { if (!this.gate('tripZap', 0.12)) return; const [g, pan] = this.spatial(x, z, 10); this.T({ f: 1400, to: 500, dur: 0.12, type: 'sawtooth', peak: 0.04 * g + 0.01, lp: 3500, pan }); this.Nz({ type: 'bandpass', f: 2600, q: 3, dur: 0.06, peak: 0.05 * g, pan }); }
  // v8.12: a Wisp's tell before it lunges (rules/enemies/wisp.js always called it): no synth sound (as before); the
  // recorded build plays the Wisp's attack cry (samples.js)
  wispTell() {}
  nightStart() { this.churchBell(196, 0.14, 0, 4); this.churchBell(146.8, 0.11, 0.7, 4); }
  win() { this.dawn(); this.churchBell(523, 0.12, 1.6, 4); this.churchBell(784, 0.08, 1.8, 4); }
}

// Every method is silent without a context and never throws into the game loop. With the sfx flag, a sound that has
// a decoded recording plays that instead (samples.js call(): its handler keeps the method's rate gate and gain).
for (const name of Object.getOwnPropertyNames(Audio.prototype)) {
  if (name === 'constructor' || name === 'init' || name === '_build') continue;
  const fn = Audio.prototype[name]; if (typeof fn !== 'function') continue;
  Audio.prototype[name] = function (...args) {
    if (!this.ctx && name !== 'setVolume' && name !== 'setMuted') return undefined;
    if (this.onCue && !(this._at && this._at.g < 0.3)) { try { this.onCue(name, args); } catch (e) { /* music is optional */ } } // MUSIC HOOK: duck the score under cues
    try {
      if (this.smp && this.smp.call(name, args)) return undefined;   // v8.12 flag sfx: its recording played instead
      return fn.apply(this, args);
    } catch (e) { if (!this._warned) { this._warned = true; console.warn('audio:', name, e); } return undefined; }
  };
}
