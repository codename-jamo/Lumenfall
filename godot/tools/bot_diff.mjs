// Debug: run the bot in Chromium and in Node with every QA call and its result logged; print the first difference.
// Usage: NODE_PATH=<probe/node_modules with playwright> node godot/tools/bot_diff.mjs [cls] [seed] [maxT]
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runBot } from './sim.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const lib = require(path.join(root, 'probe/tests/lib.js'));
const { runBot: webBot } = require(path.join(root, 'probe/tests/bot.js'));
const [cls = 'keeper', seed = '3', maxT = '45'] = process.argv.slice(2);
const WRAP = `(() => { let g; Object.defineProperty(window, '__game', { configurable: true, get: () => g, set: (v) => {
  window.__log = [];
  const skip = new Set(['state', 'noRender', 'setPaused', 'render']);
  for (const k of Object.keys(v)) { if (typeof v[k] !== 'function' || skip.has(k)) continue; const f = v[k];
    v[k] = function (...a) { const r = f.apply(this, a); try { window.__log.push(JSON.stringify([k, a, k === 'step' ? null : r])); } catch (e) { window.__log.push(JSON.stringify([k, a, 'unserializable'])); } return r; }; }
  g = v; } }); })()`;
const srv = await lib.serve(), browser = await lib.launch();
const page = await lib.newPage(browser, { width: 320, height: 200 });
await page.addInitScript(WRAP);
await webBot(page, srv.url, { seed: +seed, cls, patch: { __maxT: +maxT } });
const blog = await page.evaluate(() => window.__log);
await browser.close(); await srv.close();
// node side: the same wrapper on the sim's qa object
const nlog = [];
globalThis.__wrapQA = (qa) => {
  const skip = new Set(['state', 'noRender', 'setPaused', 'render']);
  for (const k of Object.keys(qa)) { const d = Object.getOwnPropertyDescriptor(qa, k); if (!d || typeof d.value !== 'function' || skip.has(k)) continue; const f = qa[k];
    qa[k] = function (...a) { const r = f.apply(this, a); nlog.push(JSON.stringify([k, a, k === 'step' ? null : r])); return r; }; }
};
await runBot({ seed: +seed, cls, maxT: +maxT });
console.log(`browser ${blog.length} calls, node ${nlog.length} calls`);
const i = blog.findIndex((b, k) => b !== nlog[k]);
if (i < 0) { console.log('same'); process.exit(0); }
let steps = 0; for (let k = 0; k < i; k++) if (blog[k].startsWith('["step"')) steps++;
console.log(`first difference at call ${i} (after ${steps} steps, t ${(steps * 0.1).toFixed(1)} s):`);
for (let k = Math.max(0, i - 3); k <= i; k++) console.log(`  browser: ${blog[k].slice(0, 400)}\n  node:    ${(nlog[k] || '').slice(0, 400)}`);
