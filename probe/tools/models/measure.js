const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  const errs = [];
  p.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/GPU stall/.test(m.text())) errs.push(m.type() + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  await p.goto(process.argv[2] || 'http://localhost:8847/gallery.html');
  await p.waitForFunction(() => window.__gallery && window.__gallery.ready, null, { timeout: 60000 });
  const r = await p.evaluate(() => window.__gallery.measure());
  console.log(JSON.stringify(r, null, 1));
  console.log(errs.join('\n') || 'no console errors');
  await b.close();
})();
