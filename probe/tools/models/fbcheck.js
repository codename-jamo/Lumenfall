const { chromium } = require('/opt/node22/lib/node_modules/playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  await p.goto('http://localhost:8847/gallery.html');
  await p.waitForFunction(() => window.__gallery && window.__gallery.ready, null, { timeout: 60000 });
  await p.evaluate(() => window.__gallery.set({ view: 'focus', focus: 4, dist: 3, light: 0 }));
  await p.evaluate(() => { const a = document.getElementById('fb'); a.target = ''; a.addEventListener('click', (e) => e.preventDefault()); a.click(); });
  const href = await p.evaluate(() => document.getElementById('fb').href);
  const u = new URL(href); console.log(u.searchParams.get('title')); console.log(u.searchParams.get('labels')); console.log(u.searchParams.get('body').slice(0, 160)); console.log('len', href.length);
  await p.screenshot({ path: process.argv[2] });
  console.log(errs.join('\n') || 'no page errors'); await b.close();
})();
