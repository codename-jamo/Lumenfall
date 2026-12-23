// Records what the web game actually plays (its live WebAudio mix, at the speakers) to a WAV, to compare the Godot
// port's sound against (play.gd --rec records Godot's mix the same way).
// Usage: node godot/tools/web_audio_rec.mjs <out.wav> <seconds> [title|walk] [full|ambient|off] [seed]
// Needs playwright: NODE_PATH pointing at a probe/node_modules that has it (the ptr worktree's does).
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const lib = require(path.join(root, 'probe/tests/lib.js'));
const [out, secs = '20', where = 'title', music = 'ambient', seed = '3'] = process.argv.slice(2);
const srv = await lib.serve(), browser = await lib.launch();
const page = await lib.newPage(browser, { width: 1280, height: 720 });
// tap every connection into the speakers (the web's soft clip output) with a recorder
await page.addInitScript(() => {
  const Orig = window.AudioContext;
  window.AudioContext = function (...a) {
    const ctx = new Orig(...a);
    const tap = ctx.createScriptProcessor(4096, 2, 2), z = ctx.createGain(); z.gain.value = 0; tap.connect(z); z.connect(ctx.destination);
    window.__rec = []; window.__recSR = ctx.sampleRate;
    tap.onaudioprocess = (e) => { if (window.__recOn) window.__rec.push([e.inputBuffer.getChannelData(0).slice(), e.inputBuffer.getChannelData(1).slice()]); };
    const oc = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (t, ...r) { if (t === ctx.destination && this !== z) oc.call(this, tap); return oc.call(this, t, ...r); };
    return ctx;
  };
});
// not a #test page: test mode never starts the audio. The title, a key press (the gesture), then a run if asked
await page.goto(srv.url);
await page.waitForFunction(() => window.__game && __game.state.phase === 'title', null, { timeout: 120000 });
await page.keyboard.press('Shift');
if (where === 'walk') {
  await page.evaluate((s) => __game.start(+s), seed);
  await page.waitForFunction(() => __game.state.phase === 'walk', null, { timeout: 120000 });
  if (process.env.BEAM) await page.evaluate(() => __game.hold({ beam: true }));   // BEAM=1: hold the beam on
}
await page.evaluate((m) => { __game.musicStyle(m); window.__recOn = true; }, music);
await page.waitForTimeout(+secs * 1000);
const b64 = await page.evaluate(() => {
  window.__recOn = false;
  const n = __rec.reduce((s, c) => s + c[0].length, 0), b = new ArrayBuffer(44 + n * 4), v = new DataView(b), SR = __recSR;
  const s = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  s(0, 'RIFF'); v.setUint32(4, 36 + n * 4, true); s(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, SR, true); v.setUint32(28, SR * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true); s(36, 'data'); v.setUint32(40, n * 4, true);
  let i = 0;
  for (const [l, r] of __rec) for (let k = 0; k < l.length; k++, i++) { v.setInt16(44 + i * 4, Math.max(-32767, Math.min(32767, l[k] * 32767)), true); v.setInt16(46 + i * 4, Math.max(-32767, Math.min(32767, r[k] * 32767)), true); }
  let bin = ''; const u = new Uint8Array(b); for (let j = 0; j < u.length; j += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(j, j + 0x8000));
  return btoa(bin);
});
fs.writeFileSync(out, Buffer.from(b64, 'base64'));
if (page.errs.length) console.log(page.errs.slice(0, 5).join('\n'));
console.log('wrote', out);
await browser.close(); await srv.close();
