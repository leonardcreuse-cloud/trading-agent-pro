// Utilitaire de développement : node tools/dump.js "<query pagetest>" sortie.png  → pixels réels du canvas (sans mise à l'échelle)
const { chromium } = require('playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const [query, out] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
  p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  p.on('console', (m) => { if (m.text().startsWith('{') || m.type() === 'error') console.log(m.text().slice(0, 400)); });
  await p.goto('file://' + path.resolve(__dirname, 'pagetest.html') + '?' + query);
  await p.waitForFunction(() => document.title === 'done', { timeout: 200000 });
  const url = await p.evaluate(() => document.getElementById('c').toDataURL('image/png'));
  fs.writeFileSync(out, Buffer.from(url.split(',')[1], 'base64'));
  await b.close();
})();
