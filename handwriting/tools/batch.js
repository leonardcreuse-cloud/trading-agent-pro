// Utilitaire de développement : rend plusieurs configurations de pagetest.html (en parallèle d'un seul navigateur).
// node tools/batch.js <dossier-sortie> "nom=query" "nom=query" ...
const { chromium } = require('playwright');
const path = require('path');
(async () => {
  const [outDir, ...cfgs] = process.argv.slice(2);
  const b = await chromium.launch();
  for (const c of cfgs) {
    const i = c.indexOf('=');
    const name = c.slice(0, i), query = c.slice(i + 1);
    const p = await b.newPage({ viewport: { width: 1400, height: 1000 } });
    p.on('pageerror', (e) => console.log('[pageerror]', name, e.message));
    p.on('console', (m) => { if (m.text().startsWith('{')) console.log(name, m.text()); });
    await p.goto('file://' + path.resolve(__dirname, 'pagetest.html') + '?' + query);
    await p.waitForFunction(() => document.title === 'done', { timeout: 120000 });
    await (await p.$('#c')).screenshot({ path: path.join(outDir, name + '.png') });
    await p.close();
  }
  await b.close();
})();
