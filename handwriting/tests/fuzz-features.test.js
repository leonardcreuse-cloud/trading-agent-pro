'use strict';
// Fuzzing des fonctions « évoluées » : annotations, formules, tableaux, alignement, imperfections, formats et marges, TOUS ensemble.
// Le texte placé doit rester strictement identique au texte source (intégrité), aucune coordonnée ne doit être non finie, et rien ne doit lever d'exception,
// quelle que soit la combinaison — y compris avec des marqueurs mal appariés, des formules cassées et des tableaux tronqués.
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
require('../js/synth.js');
require('../js/math.js');
require('../js/table.js');
const layout = require('../js/layout.js');

const VOCAB = ['le', 'la', 'Révolution', 'été', 'À', 'ça', 'Œuvre', '1760', '3,14', '50 %', "l'économie", '!', '?', ':', '«', '»', '(', ')', '-', '—', '1.', 'a)', '•', '#', '##', '**gras**',
  '++souligné++', '==surligné==', '~~barré~~', '((entouré))', '[[encadré]]', '++', '==', '~~', '((', '))', '[[', ']]', '==jaune|rose==', '=={rose}x==',
  '$x^2$', '$\\frac{a}{b}$', '$\\sqrt{x+1}$', '$\\sum_{i=1}^{n} i$', '$$\\int_0^1 f(x)\\,dx$$', '$', '$$', '$\\frac{1}{$', '$\\alpha+\\beta=\\gamma$', '$\\begin{matrix}a&b\\\\c&d\\end{matrix}$', '$x_{1', '\\frac', '${}$',
  '| a | b |', '| 1 | 2 |', '|---|---|', '|:-:|--:|', '| seul |', '| a | b | c |', '|', '||', '| $x^2$ | ++u++ |',
  '€', '@', '&', '😀', '漢', 'ï', 'ñ', 'ß', 'x'.repeat(70), 'https://exemple.fr/a/b?c=d'];
const SEPS = [' ', ' ', ' ', '\n', '\n', '\n\n', '  ', ' \n '];

function randText(r) {
  const n = 1 + r.int(160);
  let t = '';
  for (let i = 0; i < n; i++) t += r.pick(VOCAB) + r.pick(SEPS);
  return t;
}

// FUZZ_N / FUZZ_SEED : exploration plus longue à la main (ex. FUZZ_N=4000 FUZZ_SEED=abc) ; par défaut, 300 documents reproductibles.
const N = Number(process.env.FUZZ_N) || 300;

test(`fuzz fonctions évoluées : ${N} documents aléatoires, intégrité stricte et aucune exception`, () => {
  const r = prng.makeRng(process.env.FUZZ_SEED || 'fuzz-features-1');
  const cache = new Map();
  let words = 0, formulas = 0, tables = 0;
  for (let i = 0; i < N; i++) {
    const text = randText(r);
    const paper = papers.withFormat(r.pick(papers.LIST), r.pick(['a4', 'a5', 'letter']), r.pick(['narrow', 'normal', 'wide']));
    const st = r.pick(styles.STYLES);
    const S = styles.resolve(st.id, { size: r.range(0.7, 1.4), slantOffset: r.range(-10, 15), wordSpacing: r.range(0.6, 1.6), density: r.range(0.6, 1.4), irregularity: r.range(0, 2) });
    const cfg = {
      paper, S, seed: 'ff' + i, paragraphMode: r.pick(['both', 'indent', 'skip', 'none']), keepBreaks: r.chance(0.6), markdown: r.chance(0.5),
      detectTitles: r.chance(0.7), underlineTitles: r.chance(0.5), titleAlign: r.pick(['left', 'center']), pageNumbers: r.chance(0.3),
      pages: r.chance(0.5) ? 'auto' : 1 + r.int(4), header: { nom: 'Dupont' }, cache,
      marks: r.chance(0.8), math: r.chance(0.8), tables: r.chance(0.8), align: r.pick(['left', 'center', 'right']), imperfections: r.int(4),
    };
    let doc;
    try { doc = layout.buildDocument(text, cfg); } catch (e) { assert.fail(`#${i} exception ${e && e.stack}\n${JSON.stringify(cfg, (k, v) => (k === 'paper' || k === 'S' || k === 'cache' ? undefined : v))}\n${JSON.stringify(text.slice(0, 400))}`); }
    assert.ok(doc.integrity.ok, `#${i} ${paper.id}/${st.id} marks=${cfg.marks} math=${cfg.math} tables=${cfg.tables} diff@${doc.integrity.firstDiff}: "${doc.integrity.expectedTok}" vs "${doc.integrity.gotTok}"\n${JSON.stringify(text.slice(0, 500))}`);
    words += doc.stats.words;
    if (doc.math) formulas += doc.math.formulas || 0;
    for (const pg of doc.pages) for (const it of pg.items) {
      assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y) && Number.isFinite(it.ang), `#${i} coordonnée non finie`);
      if (it.word && it.word.strokes) for (const s of it.word.strokes) for (let k = 0; k < s.pts.length; k++) assert.ok(Number.isFinite(s.pts[k]), `#${i} point non fini`);
    }
  }
  assert.ok(words > 10 * N, `mots : ${words}`);
});
