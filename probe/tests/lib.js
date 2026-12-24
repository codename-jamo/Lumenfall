// Shared test helpers: one static server on a free port, one way to launch Chromium, page error capture.
// Every test file exports `async run(ctx)` and throws on failure; tests/run.js runs them and sets the exit code.
const http = require('http');
const fs = require('fs');
const path = require('path');

const WEB = path.resolve(__dirname, '..', 'web');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg' };

// Serve probe/web on 127.0.0.1 with a free port. Returns { url, close }.
function serve(root = WEB, port = 0) {
  const server = http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split('?')[0].split('#')[0]);
    const f = path.join(root, u === '/' ? 'index.html' : u);
    if (!f.startsWith(root)) { res.writeHead(403); return res.end(); }
    fs.readFile(f, (err, data) => {
      if (err) { res.writeHead(404); return res.end('not found'); }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      res.end(data);
    });
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => {
    const { port } = server.address();
    resolve({ url: `http://127.0.0.1:${port}/index.html`, base: `http://127.0.0.1:${port}/`, close: () => new Promise((r) => server.close(r)) });
  }));
}

const IGNORE = /GL Driver|GPU stall|swiftshader|WebGL|Automatic fallback/i;
function launch() {
  const { chromium } = require('playwright');   // only the tests need it: `npm run serve` works without
  return chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
}
// A page that records page errors and console errors in page.errs.
async function newPage(browser, viewport = { width: 1280, height: 720 }) {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1 });
  page.errs = [];
  page.on('pageerror', (e) => page.errs.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !IGNORE.test(m.text())) page.errs.push('console: ' + m.text()); });
  return page;
}
// Open the game at a hash and wait for the QA hooks.
async function openGame(page, url, hash = '#test') {
  await page.goto(url + hash);
  await page.waitForFunction(() => !!window.__game, null, { timeout: 30000 });
  return page;
}
function assert(cond, msg) { if (!cond) throw new Error(msg); }

module.exports = { WEB, serve, launch, newPage, openGame, assert };
