// A screenshot of the web game (the PTR, real WebGL in Chromium) to compare a Godot shot against.
// Usage: node godot/tools/web_shot.mjs <out.png> [cls] [seed] [yaw] [pitch] [warm s]   (BEAM=1: hold the beam on)
// Needs playwright: NODE_PATH pointing at a probe/node_modules that has it (the ptr worktree's does).
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(import.meta.url);
const lib = require(path.join(root, 'probe/tests/lib.js'));
const [out, cls = 'lamplighter', seed = '3', yaw, pitch, warm = '2'] = process.argv.slice(2);
const srv = await lib.serve(), browser = await lib.launch();
const page = await lib.newPage(browser, { width: 1280, height: 720 });
await page.goto(`${srv.url}#test-seed-${seed}`);
await page.waitForFunction(() => window.__game && __game.state.phase === 'walk', null, { timeout: 120000 });
await page.evaluate(([c, y, p, b]) => { __game.class(c); if (y !== undefined) __game.look(+y, +p); if (b) __game.hold({ beam: true }); }, [cls, yaw, pitch, !!process.env.BEAM]);
await page.waitForTimeout(+warm * 1000);
await page.screenshot({ path: out });
console.log('wrote', out);
await browser.close(); await srv.close();
