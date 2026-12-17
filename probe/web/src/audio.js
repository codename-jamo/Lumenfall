// All sound is synthesised with WebAudio (no files). Created from a click handler (autoplay rules).
export class Audio {
  constructor() { this.ctx = null; this.vol = 0.8; this.muted = false; }

  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    this.master = ctx.createGain(); this.master.gain.value = this.vol;
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.ratio.value = 4;
    this.master.connect(comp); comp.connect(ctx.destination);
    // noise buffer
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = nb.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noiseBuf = nb;
    // ---- loops
    this.hiss = this.loopNoise('bandpass', 3200, 0.7, 0);
    this.wind = this.loopNoise('lowpass', 380, 0.5, 0.05);
    this.beamN = this.loopNoise('bandpass', 1400, 1.2, 0);
    this.beamO = this.loopOsc('sawtooth', 96, 'lowpass', 700, 0);
    this.whine = this.loopOsc('sine', 1100, null, 0, 0);
    this.whineLfo = ctx.createOscillator(); this.whineLfo.frequency.value = 5.5;
    const lg = ctx.createGain(); lg.gain.value = 40; this.whineLfo.connect(lg); lg.connect(this.whine.osc.frequency); this.whineLfo.start();
    // the Tide choir: detuned voices through vowel formants
    this.choir = ctx.createGain(); this.choir.gain.value = 0;
    const f1 = ctx.createBiquadFilter(); f1.type = 'bandpass'; f1.frequency.value = 650; f1.Q.value = 5;
    const f2 = ctx.createBiquadFilter(); f2.type = 'bandpass'; f2.frequency.value = 1080; f2.Q.value = 6;
    const pre = ctx.createGain(); pre.gain.value = 0.5;
    pre.connect(f1); pre.connect(f2); f1.connect(this.choir); f2.connect(this.choir);
    this.choir.connect(this.master);
    [110, 110.7, 130.8, 164.8, 98.0, 146.8].forEach((f, i) => {
      const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.1 + i * 0.07; const lg2 = ctx.createGain(); lg2.gain.value = 1.5;
      lfo.connect(lg2); lg2.connect(o.frequency); lfo.start();
      const g = ctx.createGain(); g.gain.value = 0.08; o.connect(g); g.connect(pre); o.start();
    });
  }
  setVolume(v) { this.vol = v; if (this.master) this.master.gain.value = v; }

  loopNoise(type, freq, q, gain) {
    const ctx = this.ctx; const src = ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain(); g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(this.master); src.start();
    return { src, f, g };
  }
  loopOsc(type, freq, ftype, ffreq, gain) {
    const ctx = this.ctx; const osc = ctx.createOscillator(); osc.type = type; osc.frequency.value = freq;
    const g = ctx.createGain(); g.gain.value = gain;
    if (ftype) { const f = ctx.createBiquadFilter(); f.type = ftype; f.frequency.value = ffreq; osc.connect(f); f.connect(g); } else osc.connect(g);
    g.connect(this.master); osc.start();
    return { osc, g };
  }
  set(param, v, tc = 0.08) { if (this.ctx) param.setTargetAtTime(v, this.ctx.currentTime, tc); }

  // per-frame loop levels
  update(G) {
    if (!this.ctx) return;
    const P = G.player, playing = ['walk', 'stand', 'boss', 'intro'].includes(G.phase) && !G.paused;
    const oilF = Math.max(0, Math.min(1, P.oil / 100));
    this.set(this.hiss.g.gain, playing && P.alive ? 0.02 + 0.03 * oilF : 0);
    this.set(this.wind.g.gain, playing ? 0.06 : 0.02, 0.5);
    this.set(this.beamN.g.gain, playing && P.beamOn ? 0.09 : 0, 0.03);
    this.set(this.beamO.g.gain, playing && P.beamOn ? 0.05 + P.heat * 0.05 : 0, 0.03);
    this.set(this.beamO.osc.frequency, 90 + P.heat * 70, 0.1);
    this.set(this.beamN.f.frequency, 1200 + P.heat * 1500, 0.1);
    const low = playing && P.alive && oilF < 0.3 ? (0.3 - oilF) / 0.3 : 0;
    this.set(this.whine.g.gain, low * 0.035, 0.2);
    this.set(this.whine.osc.frequency, 900 + low * 700, 0.2);
    let tide = 0;
    if (G.tide.active && playing) { const gap = P.s - G.tide.s; tide = Math.max(0, Math.min(1, 1 - gap / 35)); }
    if (G.phase === 'boss') tide = Math.max(tide, 0.6);
    this.set(this.choir.gain, tide * 0.5, 0.4);
  }

  // ---- one-shots
  env(node, t0, a, peak, dur) { const g = this.ctx.createGain(); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(peak, t0 + a); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); node.connect(g); g.connect(this.master); return g; }
  tone(freq, dur, type = 'sine', peak = 0.2, delay = 0, slideTo = null, a = 0.005) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay; const o = this.ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t0);
    if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    this.env(o, t0, a, peak, dur); o.start(t0); o.stop(t0 + dur + 0.05);
  }
  noise(dur, type, freq, peak = 0.2, delay = 0, freqTo = null, q = 1, a = 0.005) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay; const s = this.ctx.createBufferSource(); s.buffer = this.noiseBuf;
    const f = this.ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t0); f.Q.value = q;
    if (freqTo) f.frequency.exponentialRampToValueAtTime(freqTo, t0 + dur);
    s.connect(f); this.env(f, t0, a, peak, dur); s.start(t0, Math.random()); s.stop(t0 + dur + 0.05);
  }
  bell(freq, peak = 0.15, delay = 0, dur = 2.2) {
    if (!this.ctx) return;
    [1, 2.76, 5.4, 8.9].forEach((r, i) => this.tone(freq * r, dur / (1 + i * 0.8), 'sine', peak / (1 + i * 1.5), delay));
  }
  relight() { this.noise(0.5, 'lowpass', 300, 0.25, 0, 3000, 1, 0.05); this.tone(392, 0.9, 'triangle', 0.08, 0.12); this.tone(587, 1.2, 'sine', 0.06, 0.2); }
  plant() { this.tone(140, 0.12, 'square', 0.08); this.noise(0.08, 'highpass', 2000, 0.15); this.noise(0.6, 'lowpass', 400, 0.2, 0.1, 2500, 1, 0.08); this.tone(660, 0.5, 'sine', 0.05, 0.18); }
  snuff() { this.noise(0.7, 'bandpass', 3000, 0.18, 0, 400, 2); }
  houseSaved() { this.bell(523, 0.16); this.bell(659, 0.12, 0.15); this.bell(784, 0.12, 0.3); this.noise(0.8, 'lowpass', 300, 0.2, 0, 2000, 1, 0.1); }
  houseLost() { this.tone(220, 1.6, 'sawtooth', 0.04, 0, 110, 0.3); this.tone(233, 1.6, 'sawtooth', 0.03, 0.05, 116, 0.3); this.noise(1.5, 'lowpass', 600, 0.12, 0, 100, 1, 0.3); }
  burst() { this.tone(70, 0.35, 'sine', 0.5, 0, 35); this.noise(0.45, 'lowpass', 6000, 0.35, 0, 300); this.tone(1568, 0.6, 'sine', 0.08, 0.02); this.tone(2093, 0.5, 'sine', 0.05, 0.04); }
  crit() { this.tone(1200, 0.12, 'triangle', 0.12, 0, 2400); this.noise(0.1, 'highpass', 4000, 0.12); }
  sizzle(hot) { this.noise(0.12, 'bandpass', hot ? 5000 : 2600, hot ? 0.12 : 0.07, 0, null, 3); }
  hurt(a) { this.tone(90, 0.3, 'sine', 0.35, 0, 45); this.noise(0.25, 'bandpass', 1800, 0.2, 0, 500, 2); this.tone(2400, 0.2, 'triangle', 0.04, 0.02, 1800); }
  overheat() { this.noise(1.2, 'highpass', 3000, 0.22, 0, 1200, 1, 0.02); this.tone(300, 0.08, 'square', 0.08, 0); this.tone(250, 0.08, 'square', 0.06, 0.1); }
  zap() { this.tone(180, 0.12, 'sawtooth', 0.08, 0, 900); this.noise(0.1, 'highpass', 3000, 0.1); }
  bellLamp() { this.bell(880, 0.06, 0, 1.2); }
  enemyDie(type) { if (type === 'wisp') this.tone(1400, 0.18, 'sine', 0.08, 0, 300); else this.noise(0.4, 'lowpass', 1200, 0.18, 0, 150); if (type === 'lampEater') { this.tone(55, 2.5, 'sawtooth', 0.2, 0, 25); this.noise(2.5, 'lowpass', 2000, 0.3, 0, 60); } }
  growl(big) { this.noise(big ? 1.0 : 0.6, 'lowpass', big ? 220 : 400, big ? 0.35 : 0.18, 0, big ? 90 : 160, 4, 0.1); this.tone(big ? 50 : 75, big ? 1 : 0.5, 'sawtooth', big ? 0.12 : 0.06, 0, big ? 40 : 60, 0.1); }
  slam(a = 1) { this.tone(60, 0.4, 'sine', 0.4 * a, 0, 30); this.noise(0.3, 'lowpass', 800, 0.25 * a, 0, 100); }
  gulp() { this.tone(300, 0.5, 'sine', 0.2, 0, 80); this.tone(200, 0.6, 'sine', 0.15, 0.2, 60); }
  snufferHiss() { this.noise(0.9, 'bandpass', 5000, 0.08, 0, 2000, 4, 0.2); }
  denied() { this.tone(160, 0.15, 'square', 0.06); this.tone(120, 0.2, 'square', 0.05, 0.1); }
  click() { this.tone(900, 0.04, 'square', 0.04); }
  beaconStart() { this.bell(392, 0.2); this.noise(1.5, 'lowpass', 200, 0.25, 0, 3000, 1, 0.3); }
  beaconBell(i) { this.bell([392, 440, 494, 523, 587, 659, 784][i % 7], 0.1); }
  dawn() { [523, 659, 784, 1047, 784, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.7, 'triangle', 0.05, i * 0.22)); this.bell(262, 0.15, 0.1, 4); }
  snuffedOut() { this.noise(1.5, 'bandpass', 2500, 0.25, 0, 200, 2); this.tone(220, 2.5, 'sine', 0.1, 0.3, 55); }
  nightStart() { this.bell(196, 0.18, 0, 3.5); this.bell(147, 0.12, 0.6, 3.5); }
  win() { this.dawn(); this.bell(523, 0.2, 1.6, 4); this.bell(784, 0.15, 1.8, 4); }
}
