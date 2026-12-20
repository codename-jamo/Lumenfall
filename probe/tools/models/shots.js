// usage: node shots.js <outdir> <dpr> '<json list of [name, opts]>' [url]
const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => {
  const [outdir, dpr, list, url] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: +dpr || 1 });
  const errs = [];
  p.on('console', (m) => { if (m.type() === 'error' || (m.type() === 'warning' && !/GPU stall/.test(m.text()))) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto(url || 'http://localhost:8847/gallery.html');
  await p.waitForFunction(() => window.__gallery && window.__gallery.ready);
  for (const [name, o] of JSON.parse(list)) {
    const lbl = await p.evaluate((o) => window.__gallery.set(Object.assign({ ui: false, old: false, elite: false, loopT: null, camYaw: 0, rings: true, fog: true, hp: 1, paused: false }, o)), o);
    await p.screenshot({ path: `${outdir}/${name}.png` });
    console.log(name, '|', lbl);
  }
  console.log(errs.join('\n') || 'no console errors');
  await b.close();
})();
