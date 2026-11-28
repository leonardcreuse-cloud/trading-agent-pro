// Évaluation chiffrée du moteur. Usage : node tools/evaluate.js   (nécessite Playwright pour la partie navigateur)
'use strict';
const path = require('path');
const prng = require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const synth = require('../js/synth.js');

const stat = (a) => { const m = a.reduce((x, y) => x + y, 0) / a.length; const sd = Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / a.length); return { m, sd, cv: sd / Math.abs(m) }; };

function features(w) {
  // enveloppe d'un mot d'une lettre : largeur, hauteur, pente (régression x sur y)
  let xmin = 1e9, xmax = -1e9, ymin = 1e9, ymax = -1e9, sy = 0, sx = 0, sxy = 0, syy = 0, n = 0;
  for (const s of w.strokes) {
    if (s.late) continue;
    for (let i = 0; i < s.pts.length; i += 3) {
      const x = s.pts[i], y = s.pts[i + 1];
      xmin = Math.min(xmin, x); xmax = Math.max(xmax, x); ymin = Math.min(ymin, y); ymax = Math.max(ymax, y);
      sx += x; sy += y; sxy += x * y; syy += y * y; n++;
    }
  }
  const slope = (n * sxy - sx * sy) / (n * syy - sy * sy);
  return { w: xmax - xmin, h: ymax - ymin, slant: Math.atan(slope) * 180 / Math.PI };
}
function resample(w, K) {
  const s = w.strokes[0].pts, n = s.length / 3, out = [];
  for (let k = 0; k < K; k++) { const i = Math.min(n - 1, Math.round((k / (K - 1)) * (n - 1))) * 3; out.push([s[i], s[i + 1]]); }
  return out;
}

const rows = [];
for (const st of styles.STYLES) {
  const S = styles.resolve(st.id);
  const W = synth.createWriter(S, 'eval/' + st.id);
  const out = {};
  for (const ch of ['e', 'a', 'o', 'n']) {
    const N = 300, F = [], R = [], sig = new Set();
    for (let i = 0; i < N; i++) {
      const w = synth.synthWord(W, ch, i, i * 2);
      F.push(features(w)); R.push(resample(w, 24));
      sig.add(Array.from(w.strokes[0].pts).join(','));
    }
    // distance moyenne entre occurrences (x-height), sur 4000 paires tirées
    const rg = prng.makeRng('pairs'); let tot = 0, cnt = 0;
    for (let q = 0; q < 4000; q++) {
      const a = R[rg.int(N)], b = R[rg.int(N)]; if (a === b) continue;
      let d = 0; for (let k = 0; k < 24; k++) d += Math.hypot(a[k][0] - b[k][0], a[k][1] - b[k][1]);
      tot += d / 24; cnt++;
    }
    out[ch] = { distinct: sig.size / N, dist: tot / cnt, cvW: stat(F.map((f) => f.w)).cv, cvH: stat(F.map((f) => f.h)).cv, slantSd: stat(F.map((f) => f.slant)).sd, slantM: stat(F.map((f) => f.slant)).m };
  }
  rows.push({ style: st.name, out });
}
console.log('\n## Variabilité intra-lettre (300 occurrences par lettre)\n');
console.log('| Style | Occurrences distinctes | Écart moyen entre 2 « e » (x-height) | CV largeur | CV hauteur | σ inclinaison | Inclinaison moy. |');
console.log('|---|---|---|---|---|---|---|');
for (const r of rows) {
  const avg = (k) => ['e', 'a', 'o', 'n'].reduce((s, c) => s + r.out[c][k], 0) / 4;
  console.log(`| ${r.style} | ${(avg('distinct') * 100).toFixed(0)} % | ${avg('dist').toFixed(3)} | ${(avg('cvW') * 100).toFixed(1)} % | ${(avg('cvH') * 100).toFixed(1)} % | ${avg('slantSd').toFixed(1)}° | ${avg('slantM').toFixed(1)}° |`);
}
console.log('| *Police manuscrite (référence)* | *1 seule forme* | *0* | *0 %* | *0 %* | *0°* | *fixe* |');

(async () => {
  let chromium; try { chromium = require('playwright').chromium; } catch (e) { console.log('\n(Playwright absent : partie navigateur ignorée)'); return; }
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto('about:blank');
  for (const f of ['prng', 'glyphs', 'styles', 'synth', 'ink', 'papers', 'layout', 'paper', 'photo', 'render', 'pdf']) await p.addScriptTag({ path: path.join(__dirname, '..', 'js', f + '.js') });
  const res = await p.evaluate(async () => {
    const HW = window.HW;
    const TEXT = Array.from({ length: 6 }, () => 'La Révolution industrielle débute en Angleterre vers 1760. Elle transforme profondément l’économie, la société et les paysages : usines, chemins de fer et villes tentaculaires apparaissent en moins d’un siècle.').join('\n\n');
    const mk = (seed, paperId, style) => HW.layout.buildDocument(TEXT, { paper: HW.papers.PAPERS[paperId || 'seyes'], S: HW.styles.resolve(style || 'semi'), seed, paragraphMode: 'both', keepBreaks: true });
    const hash = (cv) => { const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let h = 2166136261; for (let i = 0; i < d.length; i += 7) { h ^= d[i]; h = Math.imul(h, 16777619); } return (h >>> 0).toString(16); };
    const out = {};
    const t0 = performance.now(); const big = HW.layout.buildDocument(Array.from({ length: 12 }, () => TEXT).join('\n\n'), { paper: HW.papers.PAPERS.seyes, S: HW.styles.resolve('semi'), seed: 'perf' });
    out.layout = { words: big.stats.words, pages: big.stats.pages, ms: Math.round(performance.now() - t0) };
    const doc = mk('seed-A');
    const o = (k, mode) => ({ pxPerMm: k, inkColor: 'bleu', seed: 'seed-A', age: 0, mode: mode || 'photo', strength: 0.7, desk: 'wood', manip: 0.4, yield: false });
    out.render = {};
    for (const [name, dpi, mode] of [['aperçu 108 dpi', 4.3 * 25.4, 'photo'], ['100 dpi', 100, 'photo'], ['200 dpi', 200, 'photo'], ['300 dpi', 300, 'photo'], ['200 dpi scan', 200, 'scan']]) {
      const t = performance.now(); const cv = await HW.render.renderPage(doc, 0, o(dpi / 25.4, mode));
      out.render[name] = { ms: Math.round(performance.now() - t), px: cv.width + '×' + cv.height, mp: +(cv.width * cv.height / 1e6).toFixed(1) };
    }
    // reproductibilité
    const h1 = hash(await HW.render.renderPage(mk('seed-A'), 0, o(4, 'photo')));
    const h2 = hash(await HW.render.renderPage(mk('seed-A'), 0, o(4, 'photo')));
    const h3 = hash(await HW.render.renderPage(mk('seed-B'), 0, Object.assign(o(4, 'photo'), { seed: 'seed-B' })));
    out.repro = { sameSeed: h1 === h2, otherSeedDiffers: h1 !== h3 };
    // multi-pages : cohérence (même main) → pente moyenne et taille de lettre par page
    const long = HW.layout.buildDocument(Array.from({ length: 8 }, () => TEXT).join('\n\n'), { paper: HW.papers.PAPERS.seyes, S: HW.styles.resolve('semi'), seed: 'multi' });
    out.pages = long.pages.map((pg) => ({ words: pg.items.length, meanSc: +(pg.items.reduce((a, i) => a + i.sc, 0) / pg.items.length).toFixed(3) }));
    // PDF
    const cv = await HW.render.renderPage(doc, 0, o(200 / 25.4, 'photo'));
    const blob = await new Promise((r) => cv.toBlob(r, 'image/jpeg', 0.93));
    const jpeg = new Uint8Array(await blob.arrayBuffer());
    const t1 = performance.now(); const pdf = HW.pdf.buildPdf([jpeg, jpeg, jpeg, jpeg, jpeg].map((j) => ({ jpeg: j, w: cv.width, h: cv.height, wPt: 595.28, hPt: 595.28 * cv.height / cv.width })));
    out.pdf = { pages: 5, ms: Math.round(performance.now() - t1), mb: +(pdf.length / 1e6).toFixed(2), jpegKb: Math.round(jpeg.length / 1024) };
    return out;
  });
  console.log('\n## Performances et reproductibilité (Chromium headless, machine de développement)\n');
  console.log('Mise en page :', JSON.stringify(res.layout));
  console.log('\n| Rendu d’une page | Temps | Taille |\n|---|---|---|');
  for (const [k, v] of Object.entries(res.render)) console.log(`| ${k} | ${v.ms} ms | ${v.px} (${v.mp} Mpx) |`);
  console.log('\nReproductibilité :', JSON.stringify(res.repro));
  console.log('Cohérence multi-pages :', JSON.stringify(res.pages));
  console.log('PDF :', JSON.stringify(res.pdf));
  await b.close();
})();
