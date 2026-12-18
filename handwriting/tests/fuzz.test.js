'use strict';
// Fuzzing : le texte placé doit être strictement identique au texte source, quels que soient papier, style, options.
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
require('../js/synth.js');
const layout = require('../js/layout.js');

const VOCAB = ['le', 'la', 'Révolution', 'industrielle', 'été', 'À', 'où', 'ça', 'Œuvre', 'cœur', 'XIXe', '1760', '3,14', '50 %', 'peut-être', "l'économie", 'd’abord',
  '!', '?', ':', ';', '«', '»', '(', ')', '-', '–', '—', '1.', '2)', 'a)', '•', '*', '#', '##', '**gras**', '`code`', 'x'.repeat(60), 'https://exemple.fr/a/b?c=d', '€', '$', '@', '&', '😀', '漢', '∑', 'ï', 'ñ', 'ß'];
const SEPS = [' ', ' ', ' ', ' ', '\n', '\n\n', ' ', '  ', '\t', ' \n '];

function randText(r) {
  const n = 1 + r.int(220);
  let t = '';
  for (let i = 0; i < n; i++) t += r.pick(VOCAB) + r.pick(SEPS);
  return t;
}

test('fuzz : 250 documents aléatoires, intégrité stricte', () => {
  const r = prng.makeRng('fuzz-1');
  const cache = new Map();
  let words = 0;
  for (let i = 0; i < 250; i++) {
    const text = randText(r);
    const paper = r.pick(papers.LIST), st = r.pick(styles.STYLES);
    const S = styles.resolve(st.id, { size: r.range(0.7, 1.4), slantOffset: r.range(-10, 15), wordSpacing: r.range(0.6, 1.6), density: r.range(0.6, 1.4), irregularity: r.range(0, 2) });
    const cfg = {
      paper, S, seed: 'f' + i, paragraphMode: r.pick(['both', 'indent', 'skip', 'none']), keepBreaks: r.chance(0.5), markdown: r.chance(0.4),
      detectTitles: r.chance(0.7), underlineTitles: r.chance(0.5), titleAlign: r.pick(['left', 'center']), pageNumbers: r.chance(0.3),
      pages: r.chance(0.5) ? 'auto' : 1 + r.int(4), header: { nom: 'Dupont' },
    };
    const doc = layout.buildDocument(text, cfg);
    assert.ok(doc.integrity.ok, `#${i} ${paper.id}/${st.id} md=${cfg.markdown} diff@${doc.integrity.firstDiff}: "${doc.integrity.expectedTok}" vs "${doc.integrity.gotTok}"`);
    words += doc.stats.words;
    for (const pg of doc.pages) for (const it of pg.items) {
      assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y) && Number.isFinite(it.ang), 'coordonnée non finie');
      for (const s of it.word.strokes) for (let k = 0; k < s.pts.length; k++) assert.ok(Number.isFinite(s.pts[k]), 'point non fini');
    }
  }
  assert.ok(words > 5000);
});
