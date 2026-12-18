'use strict';
// Tests Node (node --test) : intégrité du texte, déterminisme, pagination, unicité des lettres.
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
const glyphs = require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
const synth = require('../js/synth.js');
const layout = require('../js/layout.js');

const SAMPLE = `La Révolution industrielle

La Révolution industrielle débute en Angleterre vers 1760 ! Elle transforme profondément l’économie, la société et les paysages : usines, chemins de fer, villes tentaculaires.

1. Les causes
- Une agriculture plus productive (« révolution agricole »)
- Des capitaux disponibles
- Du charbon en abondance

En conclusion, ce mouvement — d’abord britannique — gagne l’Europe au XIXe siècle. Œuvre, cœur, ça, où, naïve, Noël, ÉCOLE, 10 km/h, 3,14 €, 50 %.`;

function build(text, over) {
  const cfg = Object.assign({
    paper: papers.PAPERS.seyes, S: styles.resolve('semi'), seed: 'test', paragraphMode: 'indent',
    keepBreaks: true, markdown: false, pages: 'auto', pageNumbers: false,
  }, over || {});
  return layout.buildDocument(text, cfg);
}

test('intégrité : texte exact sur tous les papiers et tous les styles', () => {
  for (const paper of papers.LIST) for (const st of styles.STYLES) {
    const doc = build(SAMPLE, { paper, S: styles.resolve(st.id) });
    assert.ok(doc.integrity.ok, `${paper.id}/${st.id}: diff @${doc.integrity.firstDiff} ${doc.integrity.expectedTok} vs ${doc.integrity.gotTok}`);
    assert.strictEqual(doc.fallback.length, 0, 'aucun caractère de repli attendu : ' + doc.fallback);
  }
});

test('intégrité : textes pathologiques (mots géants, espaces, NBSP, caractères exotiques)', () => {
  const nasty = [
    'x'.repeat(400) + ' fin',
    'https://exemple.fr/' + 'abcdefghij'.repeat(30),
    '   espaces    multiples\t\ttabulations   \n\n\n\n   fin   ',
    'Bonjour !  Comment allez-vous ? « citation » (parenthèse) [crochets] {accolades}',
    'emoji 😀 chinois 漢字 arabe مرحبا symbole ∑ ∂',
    '',
    '   \n  \n',
    'un',
    '# Titre markdown\n\n**gras** et *italique* et `code`',
  ];
  for (const t of nasty) {
    for (const md of [false, true]) {
      const doc = build(t, { markdown: md, paper: papers.PAPERS.blank });
      assert.ok(doc.integrity.ok, `md=${md} "${t.slice(0, 30)}": ${doc.integrity.expectedTok} vs ${doc.integrity.gotTok}`);
    }
  }
});

test('déterminisme : même graine ⇒ mêmes positions et mêmes traits', () => {
  const a = build(SAMPLE), b = build(SAMPLE);
  assert.strictEqual(a.pages.length, b.pages.length);
  for (let p = 0; p < a.pages.length; p++) {
    assert.strictEqual(a.pages[p].items.length, b.pages[p].items.length);
    a.pages[p].items.forEach((it, i) => {
      const o = b.pages[p].items[i];
      assert.strictEqual(it.x, o.x); assert.strictEqual(it.y, o.y);
      assert.deepStrictEqual(Array.from(it.word.strokes[0].pts), Array.from(o.word.strokes[0].pts));
    });
  }
  const c = build(SAMPLE, { seed: 'autre' });
  assert.notStrictEqual(c.pages[0].items[3].x, a.pages[0].items[3].x);
});

test('pagination : « tenir en N pages » sans perdre un mot', () => {
  const long = Array.from({ length: 60 }, (_, i) => `Paragraphe ${i + 1} : ${SAMPLE.split('\n')[2]}`).join('\n\n');
  const auto = build(long);
  assert.ok(auto.pages.length > 3);
  for (const N of [2, 5, 9]) {
    const doc = build(long, { pages: N });
    assert.ok(doc.integrity.ok, 'intégrité pour N=' + N);
    if (!doc.overflow) assert.ok(doc.pages.length <= N, `pages=${doc.pages.length} N=${N}`);
  }
  const doc = build(long, { pages: 1 });
  assert.ok(doc.integrity.ok, 'aucun texte perdu même en débordement');
});

test('aucun mot ne déborde de la feuille', () => {
  const doc = build(SAMPLE, { paper: papers.PAPERS.ruled });
  for (const pg of doc.pages) for (const it of pg.items) {
    assert.ok(it.x > 0 && it.x + it.word.w * it.sc < doc.paper.w + 8, 'débordement horizontal');
    assert.ok(it.y > 0 && it.y < doc.paper.h, 'débordement vertical');
  }
});

test('ponctuation : « ! ? : ; » ne commence jamais une ligne', () => {
  const t = Array.from({ length: 80 }, (_, i) => 'mot' + 'x'.repeat(i % 7) + ' !').join(' ');
  const doc = build(t, { paper: papers.PAPERS.seyes });
  for (const pg of doc.pages) {
    const byLine = new Map();
    for (const it of pg.items) { if (!byLine.has(it.line)) byLine.set(it.line, []); byLine.get(it.line).push(it); }
    for (const [, arr] of byLine) assert.ok(arr[0].tok !== '!', 'ligne commençant par !');
  }
});

test('unicité : deux occurrences d’une même lettre ne sont jamais identiques', () => {
  const S = styles.resolve('semi');
  const W = synth.createWriter(S, 'uniq');
  const sigs = new Set();
  const N = 300;
  for (let i = 0; i < N; i++) {
    const w = synth.synthWord(W, 'e', i, i * 2);
    sigs.add(Array.from(w.strokes[0].pts).map((v) => v.toFixed(4)).join(','));
  }
  assert.strictEqual(sigs.size, N, 'toutes les occurrences de « e » doivent différer');
  // écart moyen significatif (en x-height) entre deux occurrences
  const pts = [];
  for (let i = 0; i < 40; i++) { const w = synth.synthWord(W, 'a', 1000 + i, i * 3); pts.push(w.strokes[0].pts); }
  let tot = 0, cnt = 0;
  for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) {
    const A = pts[i], B = pts[j]; let d = 0, m = 0;
    for (let k = 0; k < 24; k++) {
      const ia = Math.floor(k / 24 * (A.length / 3)) * 3, ib = Math.floor(k / 24 * (B.length / 3)) * 3;
      d += Math.hypot(A[ia] - B[ib], A[ia + 1] - B[ib + 1]); m++;
    }
    tot += d / m; cnt++;
  }
  const mean = tot / cnt;
  assert.ok(mean > 0.02 && mean < 0.35, 'écart moyen inter-occurrences = ' + mean.toFixed(3));
});

test('glyphes : tout le français courant est couvert (aucun repli)', () => {
  const chars = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789àâäçéèêëîïôöùûüÿñœæŒÆÉÈÀÇÙÔÎ.,;:!?\'’"«»()[]{}-–—_/\\*+=<>%&@#€$£°~^|…•×÷±≠≤≥';
  for (const ch of chars) assert.ok(glyphs.supports(ch), 'glyphe manquant : ' + ch);
});

test('mode markdown : marqueurs consommés, mots conservés', () => {
  const doc = build('# Titre\n\nUn **mot** important.', { markdown: true });
  assert.ok(doc.integrity.ok);
  const toks = doc.pages[0].items.map((i) => i.tok);
  assert.deepStrictEqual(toks, ['Titre', 'Un', 'mot', 'important.']);
});

test('puces « * » et « + » : marqueurs de liste tracés comme puces, mots intacts (modes brut et Markdown)', () => {
  const t = '* Premier point\n   * Sous-point avec **gras**\n+ Autre point\nUn 2*3*4 reste intact';
  for (const md of [false, true]) {
    const doc = build(t, { markdown: md });
    assert.ok(doc.integrity.ok, `md=${md}: ${doc.integrity.expectedTok} vs ${doc.integrity.gotTok}`);
    const toks = doc.pages[0].items.filter((i) => !i.deco).map((i) => i.tok);
    assert.ok(!toks.includes('*') && !toks.includes('+'), 'aucun marqueur dans les mots');
    assert.ok(toks.includes('2*3*4'), 'astérisques internes conservés');
    assert.strictEqual(doc.pages[0].items.filter((i) => i.deco).length, 3, 'trois puces tracées');
  }
});

test('titres numérotés isolés → titres ; numérotation en liste conservée', () => {
  const t = '1. Introduction & Overview\n\n* Un point\n\n2. Diffusion of Innovations (Rogers, 1962)\n\n1. Premier\n2. Second';
  const units = layout.parseUnits(t, { markdown: false, keepBreaks: true });
  const kinds = units.filter((u) => u.kind !== 'gap').map((u) => u.kind + ':' + (u.text || '').slice(0, 14));
  assert.deepStrictEqual(kinds.slice(0, 3), ['h:1. Introductio', 'li:Un point', 'h:2. Diffusion o']);
  assert.ok(units.some((u) => u.kind === 'li' && u.marker === '1.'), 'liste numérotée non isolée conservée');
  assert.ok(build(t).integrity.ok);
});

test('pagination : un titre n’est jamais seul en bas de page', () => {
  const blocks = Array.from({ length: 40 }, (_, i) => `${i + 1}. Titre numéro ${i + 1}\n\n* un point\n* un deuxième point\n* un troisième point`).join('\n\n');
  for (const paper of [papers.PAPERS.seyes, papers.PAPERS.blank, papers.PAPERS.grid]) {
    const doc = build(blocks, { paper });
    assert.ok(doc.integrity.ok);
    for (const pg of doc.pages) {
      const lines = new Map();
      for (const it of pg.items) { if (!lines.has(it.line)) lines.set(it.line, []); lines.get(it.line).push(it); }
      const ids = [...lines.keys()].sort((a, b) => a - b);
      const last = lines.get(ids[ids.length - 1]);
      const lastIsTitle = /^\d+\.$/.test(last[0].tok) && last.length <= 4 && last.some((i) => i.tok === 'Titre');
      assert.ok(!lastIsTitle, `${paper.id} page ${pg.index + 1} : titre orphelin en dernière ligne`);
    }
  }
});

test('notes collées d’un traitement de texte : sous-titres détectés, cellules de tableau et amorces « : » non', () => {
  const t = 'Elements of diffusion\n\nInnovation: idea perceived as new.\nAdopters: people.\nCategories of adopters\n\nCategory\n\n%\n\nCharacteristics\n\nInnovators\n\n2.5%\n\nImportant:\n\nPMR = Primary Market Research\n\nFoo bar.';
  const units = layout.parseUnits(t, { markdown: false, keepBreaks: true });
  const kinds = units.filter((u) => u.kind !== 'gap').map((u) => (u.kind === 'h' ? 'h' : 'p') + ':' + u.text);
  assert.deepStrictEqual(kinds, [
    'h:Elements of diffusion', 'p:Innovation: idea perceived as new.', 'p:Adopters: people.', 'h:Categories of adopters',
    'p:Category', 'p:%', 'p:Characteristics', 'p:Innovators', 'p:2.5%', 'p:Important:', 'p:PMR = Primary Market Research', 'p:Foo bar.',
  ]);
  assert.ok(build(t).integrity.ok);
});

test('points de ponctuation : toujours un vrai point, à sa place, dans tous les styles', () => {
  for (const st of styles.STYLES) {
    const S = styles.resolve(st.id, { irregularity: 1.5 });
    const W = synth.createWriter(S, 'dots/' + st.id);
    let n = 0;
    for (let i = 0; i < 200; i++) {
      const w = synth.synthWord(W, 'mot.', i, i * 5);
      const dots = w.strokes.filter((s) => s.dot);
      assert.strictEqual(dots.length, 1, `${st.id}: le point final doit être un point (pas un trait)`);
      // le point reste à droite du début du mot, pas sous la lettre précédente : x ≥ largeur du mot − 0.4 unité
      const x = dots[0].pts[0];
      assert.ok(x > w.w - 0.9 && x < w.w + 0.3, `${st.id}: point final hors de sa place (x=${x.toFixed(2)}, largeur=${w.w.toFixed(2)})`);
      n++;
    }
    assert.strictEqual(n, 200);
  }
});

test('pagination : une amorce de liste (« … : » ou question suivie d’une liste) n’est jamais seule en bas de page', () => {
  const text = Array.from({ length: 70 }, (_, i) => (i % 2 ? `Why section ${i + 1}?` : `Section ${i + 1} items:`) + '\n\nAlpha.\nBeta.\nGamma.').join('\n\n');
  for (const mode of ['none', 'both', 'indent']) for (const paper of [papers.PAPERS.seyes, papers.PAPERS.blank]) {
    const doc = build(text, { paper, paragraphMode: mode });
    assert.ok(doc.integrity.ok);
    doc.pages.slice(0, -1).forEach((pg) => {
      const lastLine = Math.max(...pg.items.map((i) => i.line));
      const toks = pg.items.filter((i) => i.line === lastLine).map((i) => i.tok);
      assert.ok(!toks.some((t) => /[:?]$/.test(t)), `${paper.id}/${mode} page ${pg.index + 1} : amorce « ${toks.join(' ')} » seule en bas`);
    });
  }
});
