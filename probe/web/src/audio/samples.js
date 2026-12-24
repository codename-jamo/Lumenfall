// v8.12 recorded sound effects (flag `sfx`, off by default): plays the recordings made for the Godot build
// (probe/web/sfx/, converted by probe/tools/sfx/convert.mjs) in place of audio.js's synthesised sounds.
//
// - Loading never blocks: the manifest and the MP3s are fetched in the background a moment after boot, and decoded
//   once the AudioContext exists (a user gesture creates it). Until a key has decoded, or if it fails, audio.js plays
//   its synth sound: every handler below returns false when its recording isn't ready, and the synth call runs.
// - Levels follow the Godot build (godot/play/audio_view.gd), the reference: each recording was levelled to the RMS of
//   the web's own synth sound rendered with its bus gains and reverb send baked in, so it plays at gain 1 straight into
//   the master (past the sfx / ui / mus buses), times the same distance gain and pan audio.js uses (spatial / playAt).
// - Personal and UI sounds stay local because the calls do: audio.js methods run on the machine that should hear them
//   (main.js BROADCAST sends only world sounds to co-op clients). Footsteps, Murk voices and their presence loops are
//   worked out here from what every machine already has (G.players, G.enemies: replicated on clients), each machine
//   from its own listener, so nothing new crosses the network for them.
// Godot's level lift for the Murk (MURK_K, "you could hardly hear the Murk" in the playtest) is copied.
import { VERSION } from '../core/data.js';

const MURK_K = 3.5;   // v8.12.1: 2 (Godot) was still quiet on the web (playtest); about +5 dB
const MURK_KEYS = ['skitter', 'growl', 'enemyDie', 'snufferHiss', 'telegraph_', 'slam', 'gulp', 'roar', 'watcher', 'murk_', 'step_hound', 'step_snuffer', 'step_lampEater'];
// footsteps: m of ground per step, take key, gain, spatial ref (Godot STEP). Wisps float.
const STEP = {
  player: { key: 'step_player', stride: 1.65, g: 0.5, ref: 7 },
  gloam: { key: 'step_hound', stride: 1.1, g: 0.8, ref: 7 },
  snuffer: { key: 'step_snuffer', stride: 0.95, g: 0.8, ref: 6 },
  lampEater: { key: 'step_lampEater', stride: 1.9, g: 1, ref: 14 },
};
// each Murk's voice (Godot MURK): keys to try in order; idle every [min, max] s
const MURK = {
  wisp: { name: 'wisp', idle: ['murk_wisp_idle', 'skitter_wisp'], every: [3, 7], notice: ['murk_wisp_notice'], pain: ['murk_wisp_pain'], attack: ['murk_wisp_attack', 'skitter_wisp'], death: ['murk_wisp_death', 'enemyDie_wisp'] },
  gloam: { name: 'hound', idle: ['murk_hound_idle', 'growl_0'], every: [4, 9], notice: ['murk_hound_notice', 'growl_0'], pain: ['murk_hound_pain'], attack: ['murk_hound_attack', 'growl_0'], death: ['murk_hound_death', 'enemyDie_other'] },
  snuffer: { name: 'snuffer', idle: ['murk_snuffer_idle', 'snufferHiss'], every: [6, 12], notice: ['murk_snuffer_notice', 'snufferHiss'], pain: ['murk_snuffer_pain'], attack: ['murk_snuffer_attack'], death: ['murk_snuffer_death', 'enemyDie_other'] },
  lampEater: { name: 'lampEater', idle: ['murk_lampEater_idle', 'growl_1'], every: [5, 10], notice: ['murk_lampEater_notice', 'roar'], pain: ['murk_lampEater_pain'], attack: ['murk_lampEater_attack', 'growl_1'], death: ['murk_lampEater_death', 'enemyDie_lampEater'] },
};
const MURK_G = { idle: 0.5, notice: 0.8, pain: 0.7, loop: 0.9 };
const NOTICE_R = 14, LOOP_R = 22;
// v8.13 (#30: "the footsteps are louder than the heartbeat near death"): below the low-oil threshold (audio.js hbK, k 0..1)
// footsteps (yours and your teammates') and the Murk's footsteps, voices and presence loops duck so the heartbeat sits on top.
// Steps: x0.7 at the threshold down to x0.3 (-10.5 dB) with no oil; Murk: x0.9 down to x0.65 (-3.7 dB; testers also found
// the Murk quiet, and telegraphs and attack calls are not ducked).
export function lowOilDuck(k) {
  if (!(k >= 0)) return { step: 1, murk: 1 };
  const q = Math.min(1, k);
  return { step: 0.7 - 0.4 * q, murk: 0.9 - 0.25 * q };
}
const MAX_SHOTS = 40, MAX_STEPS = 16, MAX_VOICES = 8, MAX_LOOPS = 6;   // sources alive at once (the nearest Murk loops)
const NOT_HUNTING = ['watch', 'scatter', 'retreat'];   // a Murk in these states has not (yet) come for you

// The recordings the game never plays, and why (tests/sfx.js checks every manifest key is mapped or listed here).
export const UNUSED = {};

// ---- one-shot handlers: audio.js method name -> (S, a, ...args) => true if handled (played, or rate-gated like the
// synth would be), false to let the synth play. Names, gates and gains as audio.js and audio_view.gd.
const keyed = (f, key) => { f.keys = [key]; return f; };
const one = (key, gate, gap) => keyed(function (S, a) { if (!S.has(key)) return false; if (gate && !a.gate(gate, gap)) return true; S.play(key); return true; }, key);
const pos = (key, gate, gap, ref, pan = true) => keyed(function (S, a, x, z) {
  if (!S.has(key)) return false; if (gate && !a.gate(gate, gap)) return true;
  const [g, p] = a.spatial(x, z, ref); if (g < 0.03) return true;
  S.play(key, { g, pan: pan ? p : 0 }); return true;
}, key);
const H = {
  relight: one('relight'), plant: one('plant'), snuff: one('snuff', 'snuff', 0.1),
  houseSaved: one('houseSaved', 'houseSaved', 0.4), houseLost: one('houseLost', 'houseLost', 0.5),
  burst: one('burst', 'burst', 0.05), crit: one('crit', 'crit', 0.04), overheat: one('overheat', 'overheat', 0.5), zap: one('zap', 'zap', 0.08),
  mirror: one('mirror', 'mirror', 0.15), ledger: one('ledger', 'ledger', 0.3), gulp: one('gulp'),
  denied: one('denied', 'denied', 0.2), click: one('click', 'click', 0.03), beaconStart: one('beaconStart'), dawn: one('dawn'),
  snuffedOut: one('snuffedOut'), surgeWarn: one('surgeWarn', 'surgeWarn', 2), surgeSpent: one('surgeSpent', 'surgeSpent', 5),
  partnerDown: one('partnerDown', 'partnerDown', 2), jump: one('jump', 'jump', 0.2), land: one('land', 'land', 0.2),
  barFull: one('barFull', 'barFull', 1), cardTaken: one('cardTaken', 'cardTaken', 0.2), abilityReady: one('abilityReady', 'abilityReady', 0.3),
  abilityDenied: one('abilityDenied', 'abilityDenied', 0.25), oilFlask: one('oilFlask', 'oilFlask', 0.3), throwWhoosh: one('throwWhoosh', 'throw', 0.15),
  overcharge: one('overcharge', 'overcharge', 0.4), shutter: one('shutter', 'shutter', 0.4), unshutter: one('unshutter', 'unshutter', 0.4),
  lampPickup: one('lampPickup', 'lampPickup', 0.3), nightStart: one('nightStart'), win: one('win'),
  bellLamp: pos('bellLamp', null, 0, 7), emberSpawn: pos('emberSpawn', 'emberSpawn', 0.25, 10), mend: pos('mend', 'mend', 0.3, 12),
  sanctuary: pos('sanctuary', 'sanctuary', 0.5, 12), flare: pos('flare', 'flare', 0.3, 14), bellAbility: pos('bellAbility', 'bellAbility', 0.5, 20, false),
  flash: pos('flash', 'flash', 0.2, 10), springThunk: pos('springThunk', 'springThunk', 0.12, 12), steamHiss: pos('steamHiss', 'steamHiss', 0.25, 12),
  splice: pos('splice', 'splice', 0.3, 16), decoyBurst: pos('decoyBurst', 'decoyBurst', 0.3, 14), tripZap: pos('tripZap', 'tripZap', 0.12, 10),
  watcherScatter: pos('watcherScatter', 'watcherScatter', 0.6, 6), watcherCommit: pos('watcherCommit', 'watcherCommit', 1.5, 6),
  watcherCue(S, a, x, z) { if (!S.has('watcherCue')) return false; if (!a.gate('watcherCue', (a.G && a.G.data && a.G.data.watchers && a.G.data.watchers.cueEvery) || 9)) return true; const [g, p] = a.spatial(x, z, 7); S.play('watcherCue', { g, pan: p }); return true; },
  relinkChime(S, a, hop = 0) { const k = 'relinkChime_' + Math.min(14, Math.max(0, hop | 0)); if (!S.has(k)) return false; if (a.gate('relinkChime', 0.035)) S.play(k); return true; },
  cutTone(S, a, n = 1) { if (!S.has('cutTone')) return false; if (a.gate('cutTone', 0.4)) S.play('cutTone', { g: Math.min(1, 0.5 + n * 0.08) }); return true; },
  sizzle(S, a, hot) { const k = hot ? 'sizzle_1' : 'sizzle_0'; if (!S.has(k)) return false; if (a.gate('sizzle', hot ? 0.06 : 0.09)) S.play(k); return true; },
  // the recording was levelled to a 10-damage hit; bigger hits are louder, as the synth's are
  hurt(S, a, amount = 10) { if (!S.has('hurt')) return false; if (a.gate('hurt', 0.12)) S.play('hurt', { g: Math.min(1, 0.55 + amount / 40) / 0.8 }); return true; },
  enemyDie(S, a, type) {
    const M = MURK[type], k = (M && S.pick(M.death)) || (type === 'wisp' ? 'enemyDie_wisp' : type === 'lampEater' ? 'enemyDie_lampEater' : 'enemyDie_other');
    if (!S.has(k)) return false; if (a.gate('die_' + type, 0.05)) S.play(k); return true;
  },
  growl(S, a, big) { const k = S.pick(MURK[big ? 'lampEater' : 'gloam'].attack); if (!k) return false; if (a.gate(big ? 'growlB' : 'growl', big ? 0.4 : 0.18)) S.play(k); return true; },
  telegraph(S, a, kind = 'gloam', dur) {
    const big = kind === 'lampEater', D = dur > 0 ? dur : big ? 1 : 0.6;
    const k = `telegraph_${big || kind === 'snuffer' ? kind : 'gloam'}_${Math.min(20, Math.max(1, Math.round(D / 0.25)))}`;
    if (!S.has(k)) return false; if (a.gate('tele_' + kind, 0.25)) S.play(k); return true;
  },
  // boss phase 2: the Lamp-Eater's roar over the phase storm, and the choir swells (as audio.js phase)
  phase(S, a) { if (!S.has('phase')) return false; if (!a.gate('phase', 1)) return true; S.play('roar'); S.play('phase', { g: 0.6 }); S.bedNow('choir', 0.5, 0.3); return true; },
  slam(S, a, k = 1) { const hi = k > 0.7, key = hi ? 'slam_hi' : 'slam_lo'; if (!S.has(key)) return false; if (a.gate('slam', 0.1)) S.play(key, { g: hi ? k : k / 0.5 }); return true; },
  // the Snuffer starts on a lamp: its hiss, and (new on the web, Godot-only voice) its attack cry from the same spot
  snufferHiss(S, a) { if (!S.has('snufferHiss')) return false; if (!a.gate('snufferHiss', 1)) return true; S.play('snufferHiss'); if (S.has('murk_snuffer_attack')) S.play('murk_snuffer_attack', { voice: true }); return true; },
  // a Wisp's tell before it lunges (the rules always called this; the synth never had a sound for it)
  wispTell(S, a) { const k = S.pick(MURK.wisp.attack); if (!k) return false; if (a.gate('wispTell', 0.2)) S.play(k, { g: 1.5, voice: true }); return true; },
  beaconBell(S, a, i = 0) { const k = 'beaconBell_' + (((i | 0) % 7) + 7) % 7; if (!S.has(k)) return false; S.play(k); return true; },
  emberGrab(S, a) {
    const k = 'emberGrab_' + (((a.emberStep || 0) + 1) % 5); if (!S.has(k)) return false;
    if (!a.gate('emberGrab', 0.05)) return true; a.emberStep = ((a.emberStep || 0) + 1) % 5; S.play(k); return true;
  },
  ratchet(S, a, x, z, n = 3) {
    const k = 'ratchet_' + Math.min(4, Math.max(2, n | 0)); if (!S.has(k)) return false; if (!a.gate('ratchet', 0.2)) return true;
    const [g, p] = a.spatial(x, z, 10); S.play(k, { g, pan: p }); return true;
  },
  skitter(S, a, type, x, z) {
    const k = type === 'gloam' || type === 'lampEater' ? 'skitter_gloam' : 'skitter_wisp'; if (!S.has(k)) return false;
    const [g, p] = a.spatial(x, z, 5); if (g >= 0.04) S.play(k, { g, pan: p }); return true;
  },
};
// keys played outside the handlers (audio.js update: the beam's on / off, the stand's machine, the heartbeat; the beds;
// the walkers here), so the coverage test knows them
const range = (p, a, b) => Array.from({ length: b - a + 1 }, (_, i) => p + (a + i));
const MANUAL = {
  watcherCue: ['watcherCue'], relinkChime: range('relinkChime_', 0, 14), cutTone: ['cutTone'], sizzle: ['sizzle_0', 'sizzle_1'], hurt: ['hurt'],
  enemyDie: ['enemyDie_wisp', 'enemyDie_other', 'enemyDie_lampEater', ...Object.values(MURK).flatMap((M) => M.death)],
  growl: [...MURK.gloam.attack, ...MURK.lampEater.attack],
  telegraph: ['gloam', 'snuffer', 'lampEater'].flatMap((k) => range(`telegraph_${k}_`, 1, 20)),
  phase: ['phase', 'roar'], slam: ['slam_hi', 'slam_lo'], snufferHiss: ['snufferHiss', 'murk_snuffer_attack'], wispTell: MURK.wisp.attack,
  beaconBell: range('beaconBell_', 0, 6), emberGrab: range('emberGrab_', 0, 4), ratchet: range('ratchet_', 2, 4), skitter: ['skitter_gloam', 'skitter_wisp'],
};
for (const [k, keys] of Object.entries(MANUAL)) H[k].keys = keys;
export const HANDLED = Object.keys(H);
export const KEYS_ELSEWHERE = ['beamOn', 'beamOff', 'stand_piston', 'stand_steam', 'stand_metal', 'stand_tick', 'stand_bell', 'heart_lub', 'heart_dub', 'roar',
  'step_player', 'step_hound', 'step_snuffer', 'step_lampEater'];
export const BEDS = ['wind', 'howl', 'whisper', 'choir', 'lamp', 'pour', 'hum', 'whistle', 'beam_0', 'beam_50', 'beam_100'];

export class Samples {
  constructor(audio, base = 'sfx/') {
    this.a = audio; this.base = base;
    this.buf = Object.create(null);      // key -> [AudioBuffer per take] (a take is null until it decodes)
    this.meta = Object.create(null);     // key -> manifest takes
    this.loopBuf = Object.create(null);  // loop key -> { b: AudioBuffer, start, len }
    this.lastTake = Object.create(null);
    this.raw = [];                       // fetched, waiting for the AudioContext to decode
    this.live = [];                      // playing one-shots: { s: source, end, kind }
    this.beds = Object.create(null);     // bed key -> { src, g, out }
    this.walkers = new Map();
    this.murkSlots = [];
    this.stats = { files: 0, decoded: 0, errors: [], started: Object.create(null), total: 0, fallback: Object.create(null), fetched: 0, manifest: false };
    this.handlers = H;
  }

  // ---- loading (background; never awaited by the game)
  load() {
    if (this.loading || !globalThis.fetch) return; this.loading = true;
    const v = encodeURIComponent(VERSION);
    fetch(`${this.base}manifest.json?v=${v}`).then((r) => { if (!r.ok) throw new Error('manifest ' + r.status); return r.json(); }).then((m) => {
      this.stats.manifest = true; this.manifest = m;
      const jobs = [];
      for (const [k, S] of Object.entries(m.sfx || {})) { this.meta[k] = S.takes; this.buf[k] = S.takes.map(() => null); S.takes.forEach((t, i) => jobs.push({ k, i, t })); }
      // small one-shots first, the long beds last
      jobs.sort((p, q) => p.t.dur - q.t.dur);
      for (const [k, L] of Object.entries(m.loop || {})) jobs.push({ k, loop: true, t: L });
      this.stats.files = jobs.length;
      let next = 0;
      const worker = () => { if (next >= jobs.length) return Promise.resolve(); const j = jobs[next++];
        return fetch(`${this.base}${j.t.f}?h=${j.t.h}`).then((r) => { if (!r.ok) throw new Error(r.status + ''); return r.arrayBuffer(); })
          .then((ab) => { this.stats.fetched++; j.ab = ab; this.raw.push(j); this.tick(); }, (e) => this.fail(j, e)).then(worker); };
      for (let i = 0; i < 6; i++) worker();
    }).catch((e) => { this.stats.errors.push('manifest: ' + e.message); console.warn('sfx: no recorded sounds (' + e.message + '): the synthesised ones play'); });
  }
  fail(j, e) { this.stats.errors.push(`${j.t.f}: ${e && e.message ? e.message : e}`); if (!this._warned) { this._warned = true; console.warn('sfx: a recording failed to load, its synth sound plays instead:', j.t.f, e); } }
  // decode what has arrived, once the AudioContext exists (called from audio.js update and after each fetch)
  tick() {
    const ctx = this.a.ctx; if (!ctx || !this.raw.length) return;
    const list = this.raw; this.raw = [];
    for (const j of list) {
      new Promise((ok, no) => { const p = ctx.decodeAudioData(j.ab, ok, no); if (p && p.catch) p.catch(no); }).then((b) => {
        if (this.stats.done && this.stats.done.has(j)) return; (this.stats.done || (this.stats.done = new Set())).add(j);
        this.stats.decoded++;
        if (j.loop) this.loopBuf[j.k] = { b, start: j.t.start, len: j.t.len };
        else this.buf[j.k][j.i] = b;
      }, (e) => { if (!(this.stats.done && this.stats.done.has(j))) { (this.stats.done || (this.stats.done = new Set())).add(j); this.fail(j, e || 'decode error'); } });
      j.ab = null;
    }
  }
  get ready() { return this.stats.decoded > 0; }
  has(key) { const b = this.buf[key]; return !!(b && b.some(Boolean)); }
  pick(keys) { for (const k of keys) if (this.has(k)) return k; return ''; }
  murkK(key) { return MURK_KEYS.some((m) => key.startsWith(m)) || key === 'snuff' ? MURK_K : 1; }

  // ---- one-shots
  // o: { g, pan, delay, rate, kind: 'step' | 'voice' | (default) shot }; inside audio.js playAt the distance gain and pan apply
  play(key, o = {}) {
    const a = this.a, ctx = a.ctx, takes = this.buf[key]; if (!ctx || !takes) return false;
    let g = (o.g ?? 1) * this.murkK(key), pan = o.pan || 0;
    if (a._at) { g *= a._at.g; pan += a._at.pan; }
    if (!(g > 0.001)) return false;
    const now = ctx.currentTime, kind = o.kind || (o.voice ? 'voice' : 'shot');
    this.live = this.live.filter((v) => v.end > now);
    const cap = kind === 'step' ? MAX_STEPS : kind === 'voice' ? MAX_VOICES : MAX_SHOTS;
    if (this.live.reduce((n, v) => n + (v.kind === kind), 0) >= cap) return false;
    // a random take, never the one played last
    const ok = takes.map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
    let i = ok[Math.floor(Math.random() * ok.length)];
    if (ok.length > 1 && i === this.lastTake[key]) i = ok[(ok.indexOf(i) + 1 + Math.floor(Math.random() * (ok.length - 1))) % ok.length];
    this.lastTake[key] = i;
    const b = takes[i], lead = (this.meta[key] && this.meta[key][i] && this.meta[key][i].lead) || 0;
    const s = ctx.createBufferSource(); s.buffer = b; if (o.rate) s.playbackRate.value = o.rate;
    const gn = ctx.createGain(); gn.gain.value = g; s.connect(gn);
    if (pan) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); gn.connect(p); p.connect(a.master); } else gn.connect(a.master);
    const t0 = now + (o.delay || 0) + lead;
    s.start(t0);
    this.live.push({ s, end: t0 + b.duration / (o.rate || 1), kind });
    this.stats.started[key] = (this.stats.started[key] || 0) + 1; this.stats.total++;
    return true;
  }
  // audio.js method `name` was called: play its recording if there is one (true), or let the synth run (false)
  call(name, args) {
    const h = H[name]; if (!h || !this.a.ctx) return false;
    if (h(this, this.a, ...args)) return true;
    this.stats.fallback[name] = (this.stats.fallback[name] || 0) + 1;
    return false;
  }

  // ---- beds: a loop per key, started on first use, its level following audio.js update (setTargetAtTime).
  // out: where it plays into (default the master). Returns false (synth bed plays) until the loop has decoded.
  bed(key, v, tc = 0.08, out = null, rate = 0) {
    const L = this.loopBuf[key], ctx = this.a.ctx; if (!L || !ctx) return false;
    let B = this.beds[key];
    if (!B) {
      const src = ctx.createBufferSource(); src.buffer = L.b; src.loop = true; src.loopStart = L.start; src.loopEnd = L.start + L.len;
      const g = ctx.createGain(); g.gain.value = 0; src.connect(g); g.connect(out || this.a.master);
      src.start(0, L.start + Math.random() * L.len);
      B = this.beds[key] = { src, g };
      this.stats.started['loop/' + key] = 1;
    }
    B.g.gain.setTargetAtTime(Math.max(0, v), ctx.currentTime, tc);
    if (rate) B.src.playbackRate.setTargetAtTime(rate, ctx.currentTime, 0.12);
    return true;
  }
  bedNow(key, v, tc) { const B = this.beds[key]; if (B) { const t = this.a.ctx.currentTime; B.g.gain.cancelScheduledValues(t); B.g.gain.setTargetAtTime(v, t, tc); } }
  hasBed(key) { return !!this.loopBuf[key]; }

  // ---- Godot-only extras, new on the web: footsteps, Murk voices and the nearest Murk's presence loops. Read-only on G.
  update(G, playing, hush) {
    const a = this.a, ctx = a.ctx; if (!ctx) return;
    const t = ctx.currentTime, me = G.local || G.player;
    if (!playing || !me) { this.walkers.clear(); this.murkBeds(G, me, true); return; }
    const seen = new Set(), dk = lowOilDuck(a.hbK);
    const Ps = G.players && G.players.length ? G.players : [G.player];
    for (const P of Ps) {
      if (!P || P.alive === false || (P.state && P.state !== 'up')) continue;
      const id = 'p' + (P.id ?? 0); seen.add(id);
      if (this.walk(id, P.x, P.z, STEP.player.stride) && (P.y || 0) <= 0.02 && this.has(STEP.player.key)) {
        const S = STEP.player, rate = 0.92 + Math.random() * 0.16;
        if (P === me) this.play(S.key, { g: S.g * (0.85 + Math.random() * 0.15) * dk.step, kind: 'step', rate });
        else { const [g, pan] = a.spatial(P.x, P.z, S.ref); if (g * S.g > 0.03) this.play(S.key, { g: g * S.g * dk.step, pan, kind: 'step', rate }); }
      }
    }
    let voiced = false;
    for (const e of G.enemies || []) {
      if (e.dead || (e.rise ?? 1) < 1) continue;
      const id = 'e' + e.id; seen.add(id);
      const S = STEP[e.type];
      if (this.walk(id, e.x, e.z, S ? S.stride : 1e9) && S && this.has(S.key)) {
        const [g, pan] = a.spatial(e.x, e.z, S.ref);
        if (g * S.g > 0.03) this.play(S.key, { g: g * S.g * dk.murk, pan, kind: 'step', rate: 0.92 + Math.random() * 0.16 });
      }
      const M = MURK[e.type]; if (!M) continue;
      const w = this.walkers.get(id), d = Math.hypot(e.x - me.x, e.z - me.z);
      // notice: the first time it comes for you within NOTICE_R (not while it only watches; not in the surge hush)
      if (!w.seen && d < NOTICE_R && !hush && !NOT_HUNTING.includes(e.state) && a.gate('murkNotice', 0.8)) {
        w.seen = true; const k = this.pick(M.notice);
        if (k) { const [g, pan] = a.spatial(e.x, e.z, 10); this.play(k, { g: g * MURK_G.notice * dk.murk, pan, voice: true }); voiced = true; }
      }
      // pain: your beam catches it, or it loses health some other way (traps, bursts); again after 1.5 s free of hurt
      const hp = e.hp, hurt = (e.beamed && !w.beamed) || (w.hp !== undefined && hp < w.hp - 0.5 && !e.beamed);
      if (hurt && t - (w.painT ?? -9) > 1.5) {
        w.painT = t; const k = this.pick(M.pain);
        if (k && a.gate('murkPain', 0.25)) { const [g, pan] = a.spatial(e.x, e.z, 10); this.play(k, { g: g * MURK_G.pain * dk.murk, pan, voice: true }); }
      }
      w.beamed = !!e.beamed; w.hp = hp;
      // idle: now and then while it's near
      if (!hush && !voiced) {
        if (w.v < 0) w.v = t + 1 + Math.random() * (M.every[1] - 1);
        else if (t >= w.v) {
          w.v = t + M.every[0] + Math.random() * (M.every[1] - M.every[0]);
          const [g, pan] = a.spatial(e.x, e.z, 8), k = this.pick(M.idle);
          if (k && g * MURK_G.idle > 0.05 && a.gate('murkVoice', 1.2)) { this.play(k, { g: g * MURK_G.idle * dk.murk, pan, voice: true }); voiced = true; }
        }
      }
    }
    for (const id of this.walkers.keys()) if (!seen.has(id)) this.walkers.delete(id);
    this.murkBeds(G, me, hush);
  }
  // true when walker `id` has covered another `stride` metres since its last step
  walk(id, x, z, stride) {
    const w = this.walkers.get(id);
    if (!w) { this.walkers.set(id, { x, z, d: Math.random() * stride, v: -1 }); return false; }
    const moved = Math.hypot(x - w.x, z - w.z); w.x = x; w.z = z;
    if (moved > 3) return false;   // a respawn or a teleport, not a step
    w.d += moved; if (w.d < stride) return false;
    w.d %= stride; return true;
  }
  // the nearest MAX_LOOPS Murk within LOOP_R keep their presence loop playing from where they stand
  murkBeds(G, me, off) {
    const ctx = this.a.ctx, t = ctx.currentTime;
    const near = [];
    if (!off && me) for (const e of G.enemies || []) {
      if (e.dead || (e.rise ?? 1) < 1 || !MURK[e.type] || !this.loopBuf['murk_' + MURK[e.type].name]) continue;
      const d = Math.hypot(e.x - me.x, e.z - me.z); if (d < LOOP_R) near.push([d, e]);
    }
    near.sort((p, q) => p[0] - q[0]); near.length = Math.min(near.length, MAX_LOOPS);
    const want = new Map(near.map(([, e]) => [e.id, e]));
    for (const s of this.murkSlots) if (s.id !== null && !want.has(s.id)) { s.id = null; s.g.gain.setTargetAtTime(0, t, 0.3); s.stopAt = t + 2; }
    for (const s of this.murkSlots) if (s.id === null && s.stopAt && t > s.stopAt) { try { s.src.stop(); } catch (e) { /* ignore */ } s.dead = true; }
    this.murkSlots = this.murkSlots.filter((s) => !s.dead);
    for (const [id, e] of want) {
      let s = this.murkSlots.find((q) => q.id === id);
      if (!s) {
        if (this.murkSlots.filter((q) => q.id !== null).length >= MAX_LOOPS) continue;
        const L = this.loopBuf['murk_' + MURK[e.type].name];
        const src = ctx.createBufferSource(); src.buffer = L.b; src.loop = true; src.loopStart = L.start; src.loopEnd = L.start + L.len;
        const g = ctx.createGain(); g.gain.value = 0; const p = ctx.createStereoPanner();
        src.connect(g); g.connect(p); p.connect(this.a.master); src.start(0, L.start + Math.random() * L.len);
        s = { id, src, g, p }; this.murkSlots.push(s);
        this.stats.started['loop/murk_' + MURK[e.type].name] = (this.stats.started['loop/murk_' + MURK[e.type].name] || 0) + 1;
      }
      const [g, pan] = this.a.spatial(e.x, e.z, 6);
      s.g.gain.setTargetAtTime(g * MURK_G.loop * MURK_K * lowOilDuck(this.a.hbK).murk, t, 0.3); s.p.pan.setTargetAtTime(pan, t, 0.1);
    }
  }
  info() {
    return { manifest: this.stats.manifest, files: this.stats.files, fetched: this.stats.fetched, decoded: this.stats.decoded, errors: this.stats.errors.slice(),
      started: { ...this.stats.started }, total: this.stats.total, fallback: { ...this.stats.fallback }, beds: Object.keys(this.beds), murkLoops: this.murkSlots.filter((s) => s.id !== null).length,
      liveShots: this.live.length };
  }
  // every recording key the game can play ('loop/<key>' for beds and Murk loops)
  mappedKeys() {
    const k = new Set([...Object.values(H).flatMap((h) => h.keys || []), ...KEYS_ELSEWHERE, ...BEDS.map((b) => 'loop/' + b)]);
    for (const M of Object.values(MURK)) { for (const ev of ['idle', 'notice', 'pain', 'attack', 'death']) for (const x of M[ev]) k.add(x); k.add('loop/murk_' + M.name); }
    return [...k];
  }
  // QA / tests: every key's takes and every loop, decoded?
  coverage() { return { keys: Object.keys(this.meta), loops: Object.keys(this.manifest ? this.manifest.loop : {}), handled: HANDLED, elsewhere: KEYS_ELSEWHERE, beds: BEDS, unused: UNUSED, murk: MURK }; }
}
