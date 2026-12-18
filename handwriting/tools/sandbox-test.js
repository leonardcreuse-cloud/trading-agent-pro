// Usage : node tools/sandbox-test.js  (nécessite Playwright)
// Simule le visionneur d'artefacts : iframe sandboxée (scripts seuls, origine opaque : ni localStorage ni téléchargement),
// CSP stricte (aucune requête réseau), capacité « downloads » simulée par un stub.
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
(async () => {
  const fragFile = path.join(os.tmpdir(), 'manuscrit.fragment.html');
  execFileSync('node', [path.join(__dirname, 'build.js'), '--fragment', fragFile]);
  const frag = fs.readFileSync(fragFile, 'utf8');
  const doc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:">' +
    '<script>window.claude={use:async n=>n==="downloads"?{save:async r=>{parent.postMessage({saved:r.filename,size:r.data.size},"*");return{status:"saved"}}}:null};</script></head><body>' + frag + '</body></html>';
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1500, height: 950 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push('pageerror: ' + e.message));
  p.on('console', (m) => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
  await p.setContent('<iframe id="f" sandbox="allow-scripts" style="width:1480px;height:930px;border:0"></iframe><script>window.__msgs=[];addEventListener("message",e=>__msgs.push(e.data));</script>');
  await p.evaluate((d) => { document.getElementById('f').srcdoc = d; }, doc);
  const fr = () => p.frames().find((f) => f !== p.mainFrame());
  await p.waitForFunction(() => true);
  let frame; for (let i = 0; i < 100 && !(frame = fr()); i++) await p.waitForTimeout(100);
  await frame.waitForFunction(() => document.querySelector('#stageStatus') && document.querySelector('#stageStatus').textContent.startsWith('Aperçu ·'), null, { timeout: 60000 });
  const info = await frame.evaluate(() => ({ mode: window.__manuscrit.state.mode, ls: (() => { try { localStorage.getItem('x'); return 'accessible'; } catch (e) { return 'bloqué (' + e.name + ')'; } })(), integrity: document.querySelector('#integrity').textContent }));
  console.log('iframe sandboxée :', JSON.stringify(info));
  await frame.selectOption('#quality', '100');
  await frame.click('#btnGen');
  await frame.waitForFunction(() => !document.querySelector('#btnGen').disabled && window.__manuscrit.gen, null, { timeout: 120000 });
  await frame.click('#btnPdf');
  await p.waitForFunction(() => window.__msgs.length > 0, null, { timeout: 15000 });
  console.log('downloads.save appelé :', JSON.stringify(await p.evaluate(() => window.__msgs[0])));
  console.log('erreurs :', JSON.stringify(errs));
  await b.close();
})();
