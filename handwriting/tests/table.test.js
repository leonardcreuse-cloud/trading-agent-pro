'use strict';
// Tableaux manuscrits : extraction du texte, mise en page cellule par cellule, grille tracée, intégrité, robustesse.
const test = require('node:test');
const assert = require('node:assert');
require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
require('../js/synth.js');
const math = require('../js/math.js');
const table = require('../js/table.js');
const layout = require('../js/layout.js');

const S = styles.resolve('semi', {});
const ex = (t) => table.extractTables(t);
const doc = (text, o = {}) => layout.buildDocument(text, Object.assign({ paper: papers.PAPERS.blank, S, seed: 't', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), marks: false, math: false, tables: true }, o));
const T = (rows) => rows.map((r) => '| ' + r.join(' | ') + ' |').join('\n');
const isRule = (d) => d.word && d.word.rule;

test('extraction : tableaux, en-tête, alignements, jeton', () => {
  const r = ex('Avant\n| a | b |\n|:--:|--:|\n| 1 | 2 |\n| 3 | 4 |\nAprès');
  assert.strictEqual(r.tables.length, 1);
  assert.deepStrictEqual(r.tables[0].rows, [['a', 'b'], ['1', '2'], ['3', '4']]);
  assert.strictEqual(r.tables[0].header, true);
  assert.deepStrictEqual(r.tables[0].align, ['c', 'r']);
  const lines = r.text.split('\n');
  assert.strictEqual(lines.length, 3);
  assert.strictEqual(lines[0], 'Avant');
  assert.strictEqual(table.isTableToken(lines[1]), 0);
  assert.strictEqual(lines[2], 'Après');
  const fake = ex('| a | b |\n|---| x |\n| 1 | 2 |');                                   // une seule cellule de « séparateur » ne fait pas un en-tête
  assert.strictEqual(fake.tables[0].header, false);
  assert.strictEqual(fake.tables[0].rows.length, 3);
  const n = ex('| a | b |\n| c | d |');
  assert.strictEqual(n.tables[0].header, false);
  assert.deepStrictEqual(n.tables[0].align, ['l', 'l']);
});

test('extraction : ce qui n\'est pas un tableau reste du texte', () => {
  for (const t of ['| seule ligne |', 'a | b | c', '| a | b', 'a | b |\n| c | d', '| a | b\n| c | d', '|  |\n|  |', 'texte\n\n| une |\n\nautre', '|---|---|']) {
    assert.strictEqual(ex(t).tables.length, 0, JSON.stringify(t));
    assert.strictEqual(ex(t).text, t);
  }
  assert.strictEqual(ex('x\n| a |\n| b |').tables.length, 1);                                   // deux lignes d'une colonne : un tableau
  assert.strictEqual(ex('| a | b |\r\n| c | d |').tables.length, 1);                             // fins de ligne Windows
  assert.strictEqual(ex('| a | b |\n| c | d |\u0000').tables.length, 0);                   // jeton réservé : jamais ambigu
});

test('extraction : cellules — barre échappée, lignes irrégulières, plafonds', () => {
  const r = ex('| a \\| b | c |\n| d |');
  assert.deepStrictEqual(r.tables[0].rows, [['a | b', 'c'], ['d', '']]);
  assert.strictEqual(ex(T(Array.from({ length: table.MAX_ROWS + 1 }, (_, i) => ['x' + i, 'y']))).tables.length, 0);
  assert.strictEqual(ex(T(Array.from({ length: table.MAX_ROWS }, (_, i) => ['x' + i, 'y']))).tables.length, 1);
  assert.strictEqual(ex(T([Array.from({ length: table.MAX_COLS + 1 }, (_, i) => 'c' + i), Array.from({ length: table.MAX_COLS + 1 }, () => 'v')])).tables.length, 0);
  assert.strictEqual(ex(Array.from({ length: table.MAX_TABLES + 5 }, (_, i) => `| a${i} | b |\n| c | d |`).join('\n\ntexte\n\n')).tables.length, table.MAX_TABLES);
});

test('mise en page : intégrité du texte des cellules (ordre ligne par ligne, cellule par cellule)', () => {
  const t = 'Dates :\n\n| Date | Événement |\n|---|---|\n| 1789 | Prise de la Bastille et début de la Révolution française |\n| 1792 | Première République |\n\nFin.';
  const d = doc(t, { paper: papers.PAPERS.ruled });
  assert.ok(d.integrity.ok, JSON.stringify(d.integrity));
  assert.deepStrictEqual(d.tables, { count: 1 });
  assert.strictEqual(d.stats.tokens, 'Dates : Date Événement 1789 Prise de la Bastille et début de la Révolution française 1792 Première République Fin.'.split(' ').length);
  // chaque mot est dans l'ordre de lecture
  const toks = d.pages.flatMap((p) => p.items).filter((i) => i.tcell).map((i) => i.tok);
  assert.strictEqual(toks.join(' '), 'Date Événement 1789 Prise de la Bastille et début de la Révolution française 1792 Première République');
});

test('mise en page : grille tracée (cadre, lignes, colonnes, double trait sous l\'en-tête)', () => {
  const nodeader = doc('| a | b | c |\n| d | e | f |\n| g | h | i |');
  const rules = nodeader.pages[0].decor.filter(isRule);
  assert.strictEqual(rules.length, (3 + 1) + (3 + 1), '4 traits horizontaux + 4 verticaux');
  const withHeader = doc('| a | b | c |\n|---|---|---|\n| d | e | f |\n| g | h | i |');
  assert.strictEqual(withHeader.pages[0].decor.filter(isRule).length, 8 + 1, 'en-tête : un trait de plus (double trait)');
  // les traits horizontaux sont (presque) horizontaux, les verticaux (presque) verticaux
  const h = rules.filter((d) => Math.abs(d.ang) < 0.05), v = rules.filter((d) => Math.abs(Math.abs(d.ang) - Math.PI / 2) < 0.05);
  assert.strictEqual(h.length, 4); assert.strictEqual(v.length, 4);
  // sans cfg.tables : aucune grille, le texte reste du texte (chemin d'origine)
  const off = doc('| a | b |\n| c | d |', { tables: false });
  assert.ok(off.integrity.ok && off.tables === undefined && off.pages[0].decor.filter(isRule).length === 0);
});

test('mise en page : le texte reste dans sa cellule (largeur, renvoi à la ligne, mots trop longs réduits)', () => {
  const P = papers.PAPERS.blank;
  const d = doc('| court | un texte nettement plus long qui doit passer à la ligne dans sa cellule étroite |\n| x | y |');
  assert.ok(d.integrity.ok);
  const its = d.pages[0].items.filter((i) => i.tcell);
  for (const it of its) {
    assert.ok(it.x >= P.left - 2 && it.x + it.word.w * it.sc <= P.w - P.right + 2, `dans les marges (${it.tok})`);
  }
  const ys = new Set(its.filter((i) => i.tcell === '0:1').map((i) => Math.round(i.y / 4)));
  assert.ok(ys.size >= 2, 'renvoi à la ligne dans la cellule');
  // un mot plus large que la colonne : écrit plus petit (plancher 55 %)
  const big = doc('| ' + 'a'.repeat(60) + ' | ' + 'b'.repeat(60) + ' | ' + 'c'.repeat(60) + ' |\n| 1 | 2 | 3 |');
  assert.ok(big.integrity.ok);
  const bigItems = big.pages[0].items.filter((i) => i.tok.startsWith('a') || i.tok.startsWith('b') || i.tok.startsWith('c'));
  const norm = doc('| a | b |\n| c | d |').pages[0].items[0].sc;
  assert.ok(bigItems.every((i) => i.sc < norm) && bigItems.every((i) => i.sc >= norm * 0.54));
});

test('mise en page : alignements gauche / centre / droite', () => {
  const d = doc('| g | c | d |\n|:--|:-:|--:|\n| x | x | x |\n| un mot plus long | un mot plus long | un mot plus long |');
  assert.ok(d.integrity.ok);
  const cell = (t, k) => d.pages[0].items.filter((i) => i.tcell === t + ':' + k);
  const left = (k) => Math.min(...cell(0, k).map((i) => i.x)), right = (k) => Math.max(...cell(0, k).map((i) => i.x + i.word.w * i.sc));
  const lastRowLeft = (k) => Math.min(...cell(0, 6 + k).map((i) => i.x)), lastRowRight = (k) => Math.max(...cell(0, 6 + k).map((i) => i.x + i.word.w * i.sc));
  assert.ok(Math.abs(cell(0, 3).reduce((m, i) => Math.min(m, i.x), 1e9) - lastRowLeft(0)) < 1.5, '1re colonne : alignée à gauche (le « x » court commence où commence le texte long)');
  const mid = (k, r) => { const c = cell(0, r * 3 + k); return (Math.min(...c.map((i) => i.x)) + Math.max(...c.map((i) => i.x + i.word.w * i.sc))) / 2; };
  assert.ok(Math.abs(mid(1, 1) - mid(1, 2)) < 2.5, 'colonne du milieu : centrée');
  assert.ok(Math.abs(lastRowRight(2) - right(5)) < 2.5, 'colonne de droite : alignée à droite');
});

test('mise en page : annotations, Markdown et formules dans les cellules', () => {
  const d = doc('| ==clé== | **gras** |\n| $x^2$ | fin |', { marks: true, markdown: true, math: true });
  assert.ok(d.integrity.ok, JSON.stringify(d.integrity));
  assert.ok(d.pages[0].hl && d.pages[0].hl.length === 1, 'surlignage dans une cellule');
  assert.deepStrictEqual(d.math, { formulas: 1, errors: 0 });
  // une barre dans une formule n'est jamais un séparateur de colonnes
  const m = doc('| $|x|$ | y |\n| 1 | 2 |', { math: true });
  assert.ok(m.integrity.ok && m.tables.count === 1);
  assert.strictEqual(m.pages[0].items.filter((i) => i.word.math).length, 1);
});

test('mise en page : tableau long réparti sur plusieurs pages, grille à chaque page, lignes jamais coupées', () => {
  const rows = Array.from({ length: 70 }, (_, i) => ['L' + i, 'valeur ' + i, i % 2 ? 'oui' : 'non']);
  const d = doc(T(rows), { paper: papers.PAPERS.ruled });
  assert.ok(d.integrity.ok);
  assert.ok(d.pages.length >= 2);
  for (const pg of d.pages) assert.ok(pg.decor.filter(isRule).length >= 4, 'grille sur chaque page');
  // toutes les cellules d'une même ligne sont sur la même page
  const pageOf = new Map();
  d.pages.forEach((pg, pi) => pg.items.filter((i) => i.tcell).forEach((i) => { const r = Math.floor(Number(i.tcell.split(':')[1]) / 3); if (pageOf.has(r) && pageOf.get(r) !== pi) assert.fail('ligne coupée ' + r); pageOf.set(r, pi); }));
});

test('mise en page : texte avant/après, plusieurs tableaux, tableau en liste de paragraphes, keepBreaks faux', () => {
  const t = 'Avant.\n| a | b |\n| c | d |\nEntre les deux.\n| e | f |\n| g | h |\nAprès.';
  for (const o of [{}, { keepBreaks: false }, { markdown: true }, { marks: true }]) {
    const d = doc(t, o);
    assert.ok(d.integrity.ok, JSON.stringify(o) + JSON.stringify(d.integrity));
    assert.deepStrictEqual(d.tables, { count: 2 });
  }
});

test('robustesse : tableaux volumineux et hostiles', () => {
  const t0 = Date.now();
  const big = T(Array.from({ length: 200 }, (_, i) => Array.from({ length: 12 }, (_, j) => `c${i}x${j} mot`)));
  const many = Array.from({ length: 40 }, (_, i) => `| a${i} | b |\n| c | d |`).join('\n\ntexte\n\n');
  const weird = '| \u0000 | ' + 'é'.repeat(300) + ' |\n| 🙂 | ==x== |\n|---|---|\n| $ | $$ |';
  for (const t of [big, many, weird, '| a |\n'.repeat(100), '||\n||\n||']) {
    const d = doc(t, { marks: true, math: true });
    assert.ok(d.integrity.ok, t.slice(0, 40));
    for (const p of d.pages) for (const it of p.items) assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y));
  }
  assert.ok(Date.now() - t0 < 15_000, `temps ${Date.now() - t0} ms`);
});

test('mise en page : respiration (rembourrage, lignes de papier), lignes jamais coupées, plusieurs tableaux, largeurs', () => {
  // rembourrage : le texte ne touche jamais les traits verticaux
  const d = doc('| un | deux |\n| trois | quatre |');
  const v = d.pages[0].decor.filter(isRule).filter((r) => Math.abs(Math.abs(r.ang) - Math.PI / 2) < 0.05).map((r) => r.x).sort((a, b) => a - b);
  const col0 = d.pages[0].items.filter((i) => i.tcell && Number(i.tcell.split(':')[1]) % 2 === 0);
  assert.ok(Math.min(...col0.map((i) => i.x)) - v[0] > 1.5, `marge intérieure (${(Math.min(...col0.map((i) => i.x)) - v[0]).toFixed(1)} mm)`);
  // petit carreau (pas de 5 mm) : une ligne de texte plus haute que le pas prend 2 lignes de papier
  const g = doc('| a | b |\n| c | d |\n| e | f |', { paper: papers.PAPERS.grid });
  const gi = g.pages[0].items.filter((i) => i.tcell);
  const rowY = (r) => gi.find((i) => i.tcell === '0:' + r * 2).y;
  assert.ok(rowY(1) - rowY(0) >= 3.3 * gi[0].sc, `lignes d'un tableau sur papier à petits carreaux (${(rowY(1) - rowY(0)).toFixed(1)} mm)`);
  // une ligne de tableau à plusieurs lignes de texte n'est jamais coupée par un saut de page
  const rows = Array.from({ length: 45 }, (_, i) => ['L' + i, 'un texte assez long pour passer à la ligne dans sa cellule étroite '.repeat(1 + (i % 3)) + i, 'z']);      // 1, 2 ou 3 lignes selon la rangée
  const t = doc(T(rows), { paper: papers.PAPERS.ruled });
  assert.ok(t.integrity.ok && t.pages.length >= 2);
  const pageOf = new Map();
  const spread = new Map();
  t.pages.forEach((pg, pi) => pg.items.filter((i) => i.tcell).forEach((i) => {
    const r = Math.floor(Number(i.tcell.split(':')[1]) / 3);
    if (pageOf.has(r) && pageOf.get(r) !== pi) assert.fail('ligne coupée entre deux pages : ' + r);
    pageOf.set(r, pi);
    const sp = spread.get(r) || [1e9, -1e9];
    spread.set(r, [Math.min(sp[0], i.y), Math.max(sp[1], i.y)]);
  }));
  for (const [r, [a, b]] of spread) assert.ok(b - a < 45, `ligne ${r} : toutes ses lignes de texte sont groupées sur la page (${(b - a).toFixed(0)} mm)`);
  // deux tableaux sur une même page : chacun sa grille
  const two = doc('| a | b |\n| c | d |\n\nentre\n\n| e | f | g |\n| h | i | j |\n| k | l | m |');
  assert.strictEqual(two.pages[0].decor.filter(isRule).length, (2 + 1) + (2 + 1) + (3 + 1) + (3 + 1));
  // largeurs : une colonne courte reste étroite, la colonne de texte prend la place
  const w = doc('| 1 | ' + 'beaucoup de texte '.repeat(12) + ' |\n| 2 | autre texte ' .concat('x '.repeat(30)) + '|');
  const vs = w.pages[0].decor.filter(isRule).filter((r) => Math.abs(Math.abs(r.ang) - Math.PI / 2) < 0.05).map((r) => r.x).sort((a, b) => a - b);
  const P = papers.PAPERS.blank;
  assert.ok(vs[1] - vs[0] < (P.w - P.left - P.right) * 0.2, `colonne courte étroite (${(vs[1] - vs[0]).toFixed(0)} mm)`);
});
