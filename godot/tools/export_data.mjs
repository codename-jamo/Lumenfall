// Exports the web build's tuning data (probe/web/src/core/data.js: DATA, VERSION, CHANNEL) to godot/core/data.json.
// While the web build is the source of truth (until M3, docs/GODOT_PORT.md), never edit data.json by hand: change
// data.js and run this. Usage (repo root): node godot/tools/export_data.mjs
import { writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import path from 'node:path';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const m = await import(pathToFileURL(path.join(root, 'probe/web/src/core/data.js')).href);
const bad = [];
const walk = (v, p) => {
  if (typeof v === 'number' && Number.isNaN(v)) bad.push(p);
  else if (typeof v === 'function') bad.push(p + ' (function)');
  else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], p + '.' + k);
};
walk(m.DATA, 'DATA');
if (bad.length) { console.error('not JSON-safe:', bad); process.exit(1); }
const out = path.join(root, 'godot/core/data.json');
// JSON has no Infinity: write +-1e308, which game_data.gd turns back into INF
const inf = (k, v) => (v === Infinity ? 1e308 : v === -Infinity ? -1e308 : v);
writeFileSync(out, JSON.stringify({ VERSION: m.VERSION, CHANNEL: m.CHANNEL, DATA: m.DATA }, inf, 1));
console.log('wrote', out, m.VERSION);
