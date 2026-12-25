// v8.12 recorded sound effects (flag `sfx`, audio/samples.js, files in web/sfx/). Checks:
//   1. flag off: no sfx/ file is fetched;
//   2. flag on: the manifest and every file load (no 404s) and decode (no decode errors), and loops are seamless at
//      their loop points (the jump across the seam is no bigger than the signal's own sample-to-sample steps);
//   3. every manifest key is played somewhere (samples.js handlers, audio.js update, the walkers) or listed as UNUSED;
//   4. a short play (walk, beam, Murk near you, a few calls) starts buffer sources for a sampled set of calls, the beds,
//      footsteps (yours and a Murk's), Murk voices and a presence loop, with no fallbacks to synth once loaded;
//   5. the low-oil heartbeat keeps its energy above 150 Hz (v8.9.5) with the recorded lub-dub (OfflineAudioContext).
const { newPage, assert } = require('./lib');

const WAIT_DECODE = 60000;

// v8.13: render (OfflineAudioContext, full band RMS over 1.25 s) one low-oil heartbeat, then your own walking footsteps
// (3 steps, the stride cadence at walking speed) and a Gloam's footsteps 4 m away, each with the low-oil duck of that k.
// Runs in the page (needs G.audio.smp decoded). Old builds without lowOilDuck render undocked footsteps.
async function mixProbe() {
  const { Audio } = await import('./src/audio/audio.js');
  const SM = await import('./src/audio/samples.js');
  const duck = SM.lowOilDuck || (() => ({ step: 1, murk: 1 }));
  const live = G.audio.smp, SR = 44100, LEN = 1.25;
  const render = async (fn, hp = false) => {
    const ctx = new OfflineAudioContext(1, SR * LEN, SR);
    const Orig = window.AudioContext; window.AudioContext = function () { return ctx; };
    const a = new Audio(); a.smp = null; a._build(); window.AudioContext = Orig;
    a.master.disconnect(); a.master.gain.value = 1;
    if (hp) { const h1 = ctx.createBiquadFilter(), h2 = ctx.createBiquadFilter(); h1.type = h2.type = 'highpass'; h1.frequency.value = h2.frequency.value = 150; a.master.connect(h1); h1.connect(h2); h2.connect(ctx.destination); }
    else a.master.connect(ctx.destination);
    a.smp = Object.create(Object.getPrototypeOf(live)); Object.assign(a.smp, { a, buf: live.buf, meta: live.meta, lastTake: {}, live: [], stats: { started: {}, total: 0, fallback: {} } });
    fn(a);
    const d = (await ctx.startRendering()).getChannelData(0);
    let e = 0; for (let i = 0; i < d.length; i++) e += d[i] * d[i];
    return 20 * Math.log10(Math.sqrt(e / d.length) + 1e-9);
  };
  const avg = async (fn, hp = false, n = 4) => { let s = 0; for (let i = 0; i < n; i++) s += 10 ** ((await render(fn, hp)) / 10); return 10 * Math.log10(s / n); };
  const out = {};
  for (const k of [0.5, 1]) {
    const dk = duck(k), low = 25;
    const Gf = { phase: 'walk', paused: false, data: { player: { lowOil: low } }, local: { alive: true, oil: low * (1 - k) } };
    const hbF = (a) => a.heartbeat(Gf, 0), stepF = (a) => { for (const t of [0.05, 0.42, 0.8, 1.17]) a.smp.play('step_player', { g: 0.5 * 0.925 * dk.step, kind: 'step', delay: t }); };
    const hb = await avg(hbF), step = await avg(stepF), hbHp = await avg(hbF, true), stepHp = await avg(stepF, true);
    const murk = await avg((a) => { a._at = { g: 0.6, pan: 0 }; for (const t of [0.1, 0.55, 1.0]) a.smp.play('step_hound', { g: 0.8 * dk.murk, kind: 'step', delay: t }); });
    out[k] = { hb, step, hbHp, stepHp, murk, dk };
  }
  return out;
}

exports.name = 'sfx';
exports.mixProbe = mixProbe;
exports.run = async ({ browser, url, log }) => {
  // ---- 1. flag off: nothing from sfx/
  {
    const page = await newPage(browser, { width: 320, height: 200 });
    const hits = [];
    page.on('request', (r) => { if (/\/sfx\//.test(new URL(r.url()).pathname)) hits.push(r.url()); });
    await page.goto(url + '#test&flags=-sfx');   // v8.12.2: sfx is on by default; -sfx turns it off
    await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
    await page.evaluate(() => { __game.audioInit(); __game.start(); __game.noRender(true); });
    await page.waitForTimeout(2500);
    const info = await page.evaluate(() => __game.sfx());
    assert(info === null, 'flag off: samples exist: ' + JSON.stringify(info));
    assert(hits.length === 0, 'flag off: fetched ' + hits.slice(0, 3).join(', '));
    assert(page.errs.length === 0, 'flag off: ' + page.errs.join(' | '));
    log('flag off: no sfx/ requests');
    await page.close();
  }

  // ---- 2. flag on: load and decode everything
  const page = await newPage(browser, { width: 320, height: 200 });
  const bad = [];
  let manifestUrl = '';
  page.on('response', (r) => { const u = new URL(r.url()); if (/\/sfx\//.test(u.pathname)) { if (/manifest\.json$/.test(u.pathname)) manifestUrl = u.pathname + u.search; if (r.status() !== 200) bad.push(r.status() + ' ' + u.pathname); } });
  await page.goto(url + '#test&flags=sfx');
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  const t0 = Date.now();
  await page.evaluate(() => { __game.noRender(true); __game.audioInit(); });
  await page.waitForFunction(() => { const s = __game.sfx(); return s && s.files > 0 && s.decoded + s.errors.length >= s.files; }, null, { timeout: WAIT_DECODE, polling: 250 });
  const info0 = await page.evaluate(() => __game.sfx());
  log(`loaded and decoded ${info0.decoded}/${info0.files} files in ${((Date.now() - t0) / 1000).toFixed(1)} s (manifest ${manifestUrl})`);
  assert(bad.length === 0, 'sfx requests failed: ' + bad.join(', '));
  assert(info0.errors.length === 0, 'sfx errors: ' + info0.errors.join(' | '));
  assert(/[?&]v=v\d/.test(manifestUrl), 'manifest fetch has no version stamp: ' + manifestUrl);

  // loops: seamless at loopStart / loopEnd
  const seams = await page.evaluate(() => {
    const S = G.audio.smp, out = {};
    for (const [k, L] of Object.entries(S.loopBuf)) {
      const b = L.b, sr = b.sampleRate, s = Math.round(L.start * sr), e = Math.round((L.start + L.len) * sr);
      let worst = 0;
      for (let c = 0; c < b.numberOfChannels; c++) {
        const d = b.getChannelData(c), steps = [];
        for (let i = s + 1; i < e; i += 7) steps.push(Math.abs(d[i] - d[i - 1]));
        steps.sort((x, y) => x - y);
        const p999 = steps[Math.floor(steps.length * 0.999)] || 1e-6;
        // the seam's step against the 99.9th percentile step; a step under -54 dBFS can't click (the hum bed is so quiet
        // that MP3's own noise outweighs it there)
        const jump = Math.abs(d[s] - d[e - 1]);
        worst = Math.max(worst, jump < 0.002 ? 0 : jump / p999);
      }
      out[k] = +worst.toFixed(2);
    }
    return out;
  });
  const clicks = Object.entries(seams).filter(([, v]) => v > 1);
  log('loop seams (seam step / 99.9th pct step): ' + JSON.stringify(seams));
  assert(Object.keys(seams).length >= 15, 'loops missing: ' + Object.keys(seams).join(','));
  assert(!clicks.length, 'loop seams click: ' + JSON.stringify(clicks));

  // ---- 3. coverage: every key is played somewhere
  const cov = await page.evaluate(() => {
    const c = __game.sfxCoverage(), mapped = new Set(G.audio.smp.mappedKeys());
    return { missing: c.keys.filter((k) => !mapped.has(k) && !(k in c.unused)), loopsMissing: c.loops.filter((k) => !mapped.has('loop/' + k) && !(('loop/' + k) in c.unused)),
      stale: [...mapped].filter((k) => !(c.keys.includes(k) || c.loops.includes(k.replace(/^loop\//, '')))), n: c.keys.length + c.loops.length, unused: c.unused };
  });
  log(`coverage: ${cov.n} keys, unused ${JSON.stringify(cov.unused)}`);
  assert(!cov.missing.length && !cov.loopsMissing.length, 'manifest keys not mapped: ' + [...cov.missing, ...cov.loopsMissing].join(', '));
  assert(!cov.stale.length, 'mapped keys with no recording: ' + cov.stale.join(', '));

  // ---- 4. a short play: walk with the beam on, Murk around you, a sampled set of calls
  await page.evaluate(() => {
    __game.start(3); __game.noRender(true); __game.god(true);
    const P = G.player;
    __game.spawn('gloam', P.x + 6, P.z - 6); __game.spawn('wisp', P.x - 5, P.z - 5); __game.spawn('snuffer', P.x + 3, P.z + 9);
    __game.hold({ moveY: 1, beam: true });
    const a = G.audio;
    a.click(); a.cardTaken(); a.relinkChime(3); a.playAt('relight', P.x + 3, P.z); a.playAt('enemyDie', P.x + 2, P.z, 'gloam');
    a.playAt('burst', P.x + 1, P.z); a.hurt(12); a.telegraph('gloam', 0.6); a.growl(false); a.wispTell(); a.playAt('snufferHiss', P.x + 4, P.z);
  });
  await page.waitForTimeout(4000);
  await page.evaluate(() => { const P = G.player; for (const e of G.enemies) { e.x = P.x + (e.x > P.x ? 4 : -4); e.z = P.z - 3; } __game.hold({ moveY: -1, moveX: 1, beam: true }); });
  await page.waitForTimeout(5000);
  const info = await page.evaluate(() => { __game.hold(null); return __game.sfx(); });
  const S = info.started;
  log(`started ${info.total} one-shots; beds ${info.beds.join(',')}; murk loops now ${info.murkLoops}`);
  log('by key: ' + JSON.stringify(S));
  for (const k of ['click', 'cardTaken', 'relinkChime_3', 'relight', 'burst', 'hurt', 'telegraph_gloam_2', 'murk_hound_attack', 'murk_wisp_attack', 'snufferHiss', 'murk_snuffer_attack', 'beamOn'])
    assert(S[k] > 0, `call did not start its recording: ${k}`);
  assert(S.murk_hound_death > 0 || S.enemyDie_other > 0, 'enemyDie(gloam) did not start a recording');
  for (const k of ['loop/wind', 'loop/howl', 'loop/beam_0', 'loop/hum'])
    assert(S[k] > 0, `bed did not start: ${k}`);
  assert(S.step_player > 0, 'no footsteps of yours');
  assert((S.step_hound || 0) + (S.step_snuffer || 0) > 0, 'no Murk footsteps');
  const voices = Object.keys(S).filter((k) => /^murk_.*_(idle|notice|pain)$/.test(k));
  assert(voices.length > 0, 'no Murk voices (idle / notice / pain)');
  assert(Object.keys(S).some((k) => /^loop\/murk_/.test(k)), 'no Murk presence loop');
  assert(Object.keys(info.fallback).length === 0, 'fell back to synth after loading: ' + JSON.stringify(info.fallback));
  log('voices: ' + voices.join(', '));

  // ---- music ducking (onCue) still works when a cue plays its recording
  const duck = await page.evaluate(async () => {
    __game.music(0.6, true);
    for (let i = 0; i < 40 && !__game.music().ready; i++) await new Promise((r) => setTimeout(r, 100));
    const n0 = G.audio.smp.stats.started.surgeWarn || 0, before = __game.music().duck;
    G.audio.last.surgeWarn = -1e9; G.audio.surgeWarn();
    await new Promise((r) => setTimeout(r, 400));
    return { ready: __game.music().ready, before, after: __game.music().duck, recorded: (G.audio.smp.stats.started.surgeWarn || 0) > n0 };
  });
  log('music duck under the recorded surge horn: ' + JSON.stringify(duck));
  assert(duck.ready && duck.recorded && duck.after < 0.5, 'music did not duck under a recorded cue: ' + JSON.stringify(duck));

  // ---- 5. the heartbeat's energy above 150 Hz, synth vs recorded (OfflineAudioContext, one lub-dub at k = 0.5 and 1)
  const hb = await page.evaluate(async () => {
    const { Audio } = await import('./src/audio/audio.js');
    const live = G.audio.smp, SR = 44100;
    const render = async (mode, k, take = -1) => {
      const ctx = new OfflineAudioContext(1, SR * 1.2, SR);
      const Orig = window.AudioContext; window.AudioContext = function () { return ctx; };
      const a = new Audio(); a.smp = null; a._build(); window.AudioContext = Orig;
      a.master.disconnect(); a.master.gain.value = 1;
      const hp1 = ctx.createBiquadFilter(), hp2 = ctx.createBiquadFilter(); hp1.type = hp2.type = 'highpass'; hp1.frequency.value = hp2.frequency.value = 150;
      a.master.connect(hp1); hp1.connect(hp2); hp2.connect(ctx.destination);
      if (mode !== 'synth') { a.smp = Object.create(Object.getPrototypeOf(live)); Object.assign(a.smp, { a, buf: live.buf, meta: live.meta, lastTake: {}, live: [], stats: { started: {}, total: 0, fallback: {} } });
        if (take >= 0) { const one = (key) => [live.buf[key][take]]; a.smp.buf = { heart_lub: one('heart_lub'), heart_dub: one('heart_dub') }; a.smp.meta = { heart_lub: [live.meta.heart_lub[take]], heart_dub: [live.meta.heart_dub[take]] }; } }
      const low = 25, oil = low * (1 - k);
      const Gf = { phase: 'walk', paused: false, data: { player: { lowOil: low } }, local: { alive: true, oil } };
      if (mode === 'thumps') {   // the recorded lub and dub alone, without the synth knock layer
        const p = 0.075 + 0.055 * k; a.smp.play('heart_lub', { g: p * 2, delay: 0.05 }); a.smp.play('heart_dub', { g: p * 2, delay: 0.05 + Math.min(0.3, 0.2 + 0.08 * (1 - k)) });
      } else a.heartbeat(Gf, 0);
      const d = (await ctx.startRendering()).getChannelData(0);
      let e = 0; for (let i = 0; i < d.length; i++) e += d[i] * d[i];
      return Math.sqrt(e / d.length);
    };
    const out = {};
    // every take (lub i with dub i): the takes differ a lot above 150 Hz, so the weakest decides
    for (const k of [0.5, 1]) {
      const r = out[k] = { synth: await render('synth', k), thumps: [], shipped: [] };
      for (let t = 0; t < live.buf.heart_lub.length; t++) { r.thumps.push(await render('thumps', k, t)); r.shipped.push(await render('shipped', k, t)); }
    }
    return out;
  });
  const db = (x) => (20 * Math.log10(x)).toFixed(1) + ' dB';
  for (const [k, r] of Object.entries(hb)) log(`heartbeat k=${k}: RMS above 150 Hz  synth ${db(r.synth)}, recorded lub-dub alone ${r.thumps.map(db).join(' / ')} (per take), shipped (recorded + synth knock layer) ${r.shipped.map(db).join(' / ')}`);
  for (const r of Object.values(hb)) assert(Math.min(...r.shipped) >= r.synth * 0.89, 'the heartbeat lost its energy above 150 Hz with the recordings');

  // ---- 6. v8.13 (#30) the mix at low oil: the heartbeat against your own walking footsteps (and a Gloam's) over one beat
  const mix = await page.evaluate(mixProbe);
  for (const [k, r] of Object.entries(mix)) log(`low-oil mix k=${k}: heartbeat ${r.hb.toFixed(1)} dB, own footsteps ${r.step.toFixed(1)} dB (duck x${r.dk.step.toFixed(2)}), Gloam steps 4 m off ${r.murk.toFixed(1)} dB (x${r.dk.murk.toFixed(2)}): heartbeat over footsteps ${(r.hb - r.step).toFixed(1)} dB (above 150 Hz: ${(r.hbHp - r.stepHp).toFixed(1)} dB)`);
  for (const [k, r] of Object.entries(mix)) assert(r.hbHp - r.stepHp >= (k === '1' ? 12 : 6), `the heartbeat does not sit over the footsteps at k=${k}: ${(r.hbHp - r.stepHp).toFixed(1)} dB above 150 Hz`);

  assert(page.errs.length === 0, 'page errors: ' + page.errs.join(' | '));
  await page.close();
};
