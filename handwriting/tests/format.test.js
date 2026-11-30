'use strict';
// Formats de page (A4, A5, US Letter), marges, alignement du texte.
const test = require('node:test');
const assert = require('node:assert');
require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
require('../js/synth.js');
require('../js/math.js');
require('../js/table.js');
const layout = require('../js/layout.js');

const S = styles.resolve('semi', {});
const TEXT = 'Premier paragraphe assez long pour occuper plusieurs lignes de la page et montrer comment le texte se répartit entre les marges gauche et droite de la feuille.\n\nCourt.\n\n# Titre\n\n- une puce\n- une autre puce\n\nDernier paragraphe, également un peu long, pour remplir la page et vérifier la pagination dans chaque format de feuille.';
const doc = (text, paperId, fmt, mar, o = {}) => layout.buildDocument(text, Object.assign({ paper: papers.withFormat(papers.PAPERS[paperId], fmt, mar), S, seed: 'f', paragraphMode: 'both', keepBreaks: true, markdown: true, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), marks: false }, o));

test('withFormat : identité pour A4/normal, copie sinon, feuille d\'examen toujours A4', () => {
  const P = papers.PAPERS.ruled;
  assert.strictEqual(papers.withFormat(P, 'a4', 'normal'), P);
  assert.strictEqual(papers.withFormat(P, undefined, undefined), P);
  assert.strictEqual(papers.withFormat(P, 'inconnu', 'inconnu'), P);
  const a5 = papers.withFormat(P, 'a5', 'normal');
  assert.notStrictEqual(a5, P);
  assert.deepStrictEqual([a5.w, a5.h], [148, 210]);
  assert.deepStrictEqual([P.w, P.h, P.left], [210, 297, 29], 'le papier d\'origine n\'est jamais modifié');
  assert.strictEqual(a5.rule.pitch, P.rule.pitch, 'le pas des lignes reste celui d\'un cahier');
  const exam = papers.withFormat(papers.PAPERS.exam, 'a5', 'wide');
  assert.strictEqual(exam, papers.PAPERS.exam, 'en-tête imprimé à positions fixes : A4 seulement');
  const letter = papers.withFormat(P, 'letter', 'normal');
  assert.deepStrictEqual([letter.w, letter.h], [215.9, 279.4]);
});

test('marges : le texte ne franchit jamais la ligne de marge imprimée, bornes minimales', () => {
  for (const id of ['seyes', 'ruled', 'aged']) for (const f of ['a4', 'a5', 'letter']) for (const m of ['narrow', 'normal', 'wide']) {
    const q = papers.withFormat(papers.PAPERS[id], f, m);
    assert.ok(q.left >= q.margin.x + 3 - 1e-9, `${id} ${f} ${m} : texte après la ligne de marge`);
    assert.ok(q.right >= 5 && q.top >= 6 && q.bottom >= 6);
    assert.ok(q.left + q.right < q.w * 0.6, 'zone d\'écriture suffisante');
  }
  const blank = (m) => papers.withFormat(papers.PAPERS.blank, 'a4', m);
  assert.ok(blank('narrow').left < blank('normal').left && blank('normal').left < blank('wide').left);
});

test('mise en page : toute combinaison papier × format × marges garde l\'intégrité et reste dans la page', () => {
  for (const id of Object.keys(papers.PAPERS)) for (const f of ['a4', 'a5', 'letter']) for (const m of ['narrow', 'normal', 'wide']) {
    const d = doc(TEXT.repeat(2), id, f, m);
    assert.ok(d.integrity.ok, `${id} ${f} ${m} : ${JSON.stringify(d.integrity)}`);
    const P = d.paper;
    for (const pg of d.pages) for (const it of pg.items) {
      assert.ok(it.x >= P.left - 3 && it.x + it.word.w * it.sc <= P.w - P.right + 4, `${id} ${f} ${m} : mot dans les marges (${it.tok})`);
      assert.ok(it.y > 0 && it.y <= P.h, `${id} ${f} ${m} : mot dans la page`);
    }
  }
});

test('formats : A5 demande plus de pages qu\'A4 pour le même texte ; marges étroites tiennent plus de texte', () => {
  const long = Array.from({ length: 30 }, () => TEXT).join('\n\n');
  const n = (f, m) => doc(long, 'ruled', f, m).pages.length;
  assert.ok(n('a5', 'normal') > n('a4', 'normal'), `A5 ${n('a5', 'normal')} pages vs A4 ${n('a4', 'normal')}`);
  const blank = (m) => doc(long, 'blank', 'a4', m).pages.length;
  assert.ok(blank('narrow') < blank('wide'), `marges étroites ${blank('narrow')} pages vs larges ${blank('wide')}`);
});

test('alignement : centré et à droite (titres et paragraphes), listes inchangées', () => {
  const t = 'Un court paragraphe.\n\n- une puce\n\nUn autre court paragraphe.';
  const at = (a) => doc(t, 'blank', 'a4', 'normal', { align: a });
  const left = at('left'), center = at('center'), right = at('right');
  const P = left.paper;
  const para = (d, k) => d.pages[0].items.filter((i) => i.line === k);
  const span = (its) => [Math.min(...its.map((i) => i.x)), Math.max(...its.map((i) => i.x + i.word.w * i.sc))];
  const [l0, l1] = span(para(left, 0)), [c0, c1] = span(para(center, 0)), [r0, r1] = span(para(right, 0));
  const area = [P.left, P.w - P.right];
  assert.ok(l0 < area[0] + 18 && l0 > area[0] - 2, 'à gauche (retrait de paragraphe compris)');
  assert.ok(Math.abs((c0 + c1) / 2 - (area[0] + area[1]) / 2) < 12, `centré (${((c0 + c1) / 2).toFixed(0)} mm vs ${((area[0] + area[1]) / 2).toFixed(0)} mm)`);
  assert.ok(Math.abs(r1 - area[1]) < 6 && r0 > c0, `à droite (${r1.toFixed(0)} mm vs ${area[1].toFixed(0)} mm)`);
  // la puce ne bouge pas
  const bullet = (d) => Math.min(...d.pages[0].items.filter((i) => i.tok === 'une').map((i) => i.x));
  assert.ok(Math.abs(bullet(left) - bullet(center)) < 3 && Math.abs(bullet(left) - bullet(right)) < 3);
  for (const d of [left, center, right]) assert.ok(d.integrity.ok);
});

test('alignement : une ligne pleine ne bouge pas ; formules isolées et tableaux gardent leur place', () => {
  const full = 'mot '.repeat(120);
  const a = doc(full, 'blank', 'a4', 'normal', { align: 'left' }), b = doc(full, 'blank', 'a4', 'normal', { align: 'right' });
  const lastLine = (d) => Math.max(...d.pages[0].items.map((i) => i.line));
  const firstLineEnd = (d) => Math.max(...d.pages[0].items.filter((i) => i.line === 0).map((i) => i.x + i.word.w * i.sc));
  assert.ok(Math.abs(firstLineEnd(a) - firstLineEnd(b)) < 6, 'une ligne déjà pleine reste en place');
  assert.ok(lastLine(a) === lastLine(b));
  require('../js/math.js');
  const t = doc('$$\\frac{a}{b}$$\n\n| a | b |\n| c | d |', 'blank', 'a4', 'normal', { align: 'right', math: true, tables: true });
  const t0 = doc('$$\\frac{a}{b}$$\n\n| a | b |\n| c | d |', 'blank', 'a4', 'normal', { align: 'left', math: true, tables: true });
  const pos = (d) => d.pages[0].items.map((i) => [i.tok, Math.round(i.x)]).join('|');
  assert.strictEqual(pos(t), pos(t0));
});

test('numéros de page : dans la page quel que soit le format', () => {
  for (const f of ['a4', 'a5', 'letter']) {
    const d = doc(Array.from({ length: 60 }, () => TEXT).join('\n\n'), 'blank', f, 'normal', { pageNumbers: true });
    assert.ok(d.pages.length >= 2 && d.integrity.ok);
    for (const pg of d.pages) {
      const nums = pg.decor.filter((x) => !x.word.rule && x.sc && x.y > d.paper.h - 15);
      assert.ok(nums.length >= 1, `${f} : numéro présent`);
      for (const n of nums) assert.ok(n.x > 0 && n.x < d.paper.w && n.y < d.paper.h, `${f} : numéro dans la page`);
    }
  }
});

test('en-tête de copie d\'examen : valeurs saisies écrites, tronquées au champ, jamais hors page', () => {
  const d = doc('Réponse.', 'exam', 'a4', 'normal', { header: { nom: 'Dupont', prenom: 'Marie', numero: '21045678', date: '12/01/2027', epreuve: 'Analyse mathématique — session de janvier, partiel numéro un avec un intitulé extrêmement long qui dépasse le champ' } });
  assert.ok(d.integrity.ok, 'le texte de la copie est intact : l\'en-tête n\'en fait pas partie');
  const hd = d.pages[0].decor.filter((x) => x.decor && !x.word.rule && x.y < 60 && x.y > 20);
  assert.ok(hd.length >= 6, `en-tête écrit (${hd.length} mots)`);
  for (const w of hd) assert.ok(w.x + w.word.w * w.sc <= 210 - 5, 'dans la page');
  const none = doc('Réponse.', 'exam', 'a4', 'normal', {});
  assert.strictEqual(none.pages[0].decor.filter((x) => x.decor && x.y < 60 && x.y > 20).length, 0);
  // le même texte sur une autre feuille : l'en-tête n'existe pas
  const other = doc('Réponse.', 'ruled', 'a4', 'normal', { header: { nom: 'Dupont' } });
  assert.strictEqual(other.pages[0].decor.filter((x) => x.decor && x.y < 60).length, 0);
});
