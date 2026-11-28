// Utilitaire de développement : node tools/shoot.js <url-relative> <sortie.png> [largeur] [hauteur]
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [url, out, w, h] = process.argv.slice(2);
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: +w || 1500, height: +h || 900 } });
  p.on('console', (m) => console.log('[console]', m.text()));
  p.on('pageerror', (e) => console.log('[pageerror]', e.message));
  const full = url.startsWith('http') ? url : 'file://' + path.resolve(__dirname, '..', url);
  await p.goto(full);
  await p.waitForFunction(() => document.title === 'done', { timeout: 60000 });
  const el = await p.$('#c');
  if (el) await el.screenshot({ path: out }); else await p.screenshot({ path: out, fullPage: true });
  await b.close();
})();
