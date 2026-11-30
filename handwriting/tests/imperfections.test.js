'use strict';
// Imperfections : mots ratés puis barrés (décor, jamais du texte), taches d'encre ; déterminisme, intégrité, niveaux.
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
const PARA = 'Il y avait autrefois dans la maison un petit jardin entouré de grands arbres fruitiers que mon grand-père soignait chaque matin avant le petit déjeuner.';
const LONG = Array.from({ length: 14 }, (_, i) => PARA + ' ' + i).join('\n\n');
const doc = (text, level, o = {}) => layout.buildDocument(text, Object.assign({ paper: papers.PAPERS.ruled, S, seed: 'x', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), imperfections: level }, o));
const items = (d) => d.pages.flatMap((p) => p.items);
const struck = (d) => items(d).filter((i) => i.word.struck);
const blots = (d) => d.pages.flatMap((p) => p.decor).filter((x) => x.word.blot);

test('niveau 0 ou absent : document strictement identique (chemin d\'origine)', () => {
  const sig = (d) => JSON.stringify(d.pages.map((p) => [p.items.map((i) => [i.tok, i.x.toFixed(4), i.y.toFixed(4)]), p.decor.length]));
  assert.strictEqual(sig(doc(LONG, 0)), sig(doc(LONG, undefined)));
  assert.strictEqual(struck(doc(LONG, 0)).length + blots(doc(LONG, 0)).length, 0);
});

test('le texte n\'est jamais altéré : intégrité à tous les niveaux, avec annotations, formules, tableaux, listes, Markdown', () => {
  const rich = '# Titre important\n\n- une liste avec des puces nombreuses\n- encore une autre ligne assez longue\n\n==surligné important== et ++souligné important++ avec $x^2 + \\frac{a}{b}$ dans le texte.\n\n| Colonne | Autre colonne |\n|---|---|\n| quelque chose | encore quelque chose |\n\n' + LONG;
  for (const lv of [0, 1, 2, 3]) for (const o of [{}, { marks: true, markdown: true, math: true, tables: true }]) {
    const d = doc(rich, lv, o);
    assert.ok(d.integrity.ok, `niveau ${lv} ${JSON.stringify(o)} : ${JSON.stringify(d.integrity)}`);
    // les mots barrés sont des décors : jamais comptés comme du texte, et ne portent aucun jeton
    for (const s of struck(d)) assert.ok(s.deco && s.tok === '');
  }
});

test('les ratures : plus nombreuses à mesure que le niveau monte, seulement sur de vrais mots, à côté du bon mot', () => {
  const n = (lv) => struck(doc(LONG, lv)).length;
  assert.ok(n(1) >= 1 && n(2) > n(1) && n(3) >= n(2), `niveaux 1/2/3 : ${n(1)} / ${n(2)} / ${n(3)}`);
  const d = doc(LONG, 3);
  const its = items(d);
  for (let k = 0; k < its.length; k++) {
    if (!its[k].word.struck) continue;
    const next = its[k + 1];
    assert.ok(next && !next.deco && /^[a-zà-ÿ]{4,18}$/i.test(next.tok), 'suivi du bon mot : ' + (next && next.tok));
    assert.strictEqual(next.line, its[k].line, 'sur la même ligne');
    assert.ok(next.x > its[k].x + its[k].word.w * its[k].sc, 'le bon mot est après le mot barré, sans chevauchement');
    assert.ok(next.x - (its[k].x + its[k].word.w * its[k].sc) > 0.4 * (next.sc), 'avec un espace');
  }
  // la faute ressemble au mot (une lettre de plus ou de moins, ou deux lettres échangées) sans jamais lui être identique
  const L = (n) => String.fromCharCode(97 + (n % 26));
  const words = Array.from({ length: 3000 }, (_, i) => { const d = [i, Math.floor(i / 26), Math.floor(i / 676), Math.floor(i / 17576)].map((n) => L(n)); return `${d[0]}${d[1]}${d[1]}${d[2]}${d[2]}${d[3]}`; });       // lettres doublées : l'échange de deux lettres identiques ne change rien
  const many = doc(Array.from(new Set(words)).join(' '), 3);
  const sk = struck(many);
  assert.ok(sk.length >= 8, `assez de ratures pour juger (${sk.length})`);
  const itsM = items(many);
  for (const s of sk) {
    const real = itsM[itsM.indexOf(s) + 1].tok;
    assert.notStrictEqual(s.word.typo, real, 'la faute n\'est jamais le mot lui-même');
    assert.ok(Math.abs(s.word.typo.length - real.length) <= 1);
  }
  // ni chiffres, ni ponctuation, ni mots courts, ni tirets ; ni mots collés par une espace insécable
  const odd = doc('le la un ok, (oui) -non- a/b ' + Array.from({ length: 400 }, (_, i) => String(1000 + i * 7)).join(' '), 3);
  assert.strictEqual(struck(odd).length, 0, 'pas de rature sur les nombres ni les mots courts');
  const nb = doc(words.slice(0, 600).map((w, i) => (i % 2 ? 'à\u00A0' : 'chez\u00A0') + w).join(' '), 3);
  assert.ok(nb.integrity.ok);
  const nbStruck = struck(nb).map((s) => itemsAfter(nb, s));
  assert.ok(nbStruck.length >= 1 && nbStruck.every((n) => n === 'chez' || n === 'à'), 'seul le premier mot d\'un groupe insécable peut être raturé : ' + nbStruck.slice(0, 5).join(','));
});
const itemsAfter = (d, s) => { const its = items(d); return its[its.indexOf(s) + 1].tok; };

test('la rature est liée au mot : modifier le texte ailleurs ne déplace pas les ratures des autres mots', () => {
  const a = struck(doc(LONG, 3)).map((s) => s.word.strokes[0].pts.slice(0, 6).join(','));
  const b = struck(doc('Une phrase de plus avant le reste. ' + 'zzz '.repeat(3) + '\n\n' + LONG, 3)).map((s) => s.word.strokes[0].pts.slice(0, 6).join(','));
  for (const sig of a) assert.ok(b.includes(sig), 'rature conservée après insertion en tête');
  // déterministe
  assert.deepStrictEqual(struck(doc(LONG, 3)).map((s) => s.tok + s.x.toFixed(3)), struck(doc(LONG, 3)).map((s) => s.tok + s.x.toFixed(3)));
  // une autre graine : d'autres ratures
  assert.notDeepStrictEqual(struck(doc(LONG, 3)).map((s) => s.word.strokes[0].pts[0]), struck(doc(LONG, 3, { seed: 'autre' })).map((s) => s.word.strokes[0].pts[0]));
});

test('taches d\'encre : par page selon le niveau, dans la page, sous la ligne d\'écriture', () => {
  const total = (lv) => blots(doc(LONG, lv)).length;
  assert.strictEqual(total(0), 0);
  assert.ok(total(3) > total(1), `${total(1)} → ${total(3)}`);
  const d = doc(LONG, 3);
  const allItems = items(d).filter((i) => !i.deco);
  for (const b of blots(d)) {
    assert.ok(b.x > 0 && b.x < d.paper.w && b.y > 0 && b.y < d.paper.h, 'dans la page');
    const under = allItems.some((it) => b.x >= it.x - 1 && b.x <= it.x + it.word.w * it.sc + 1 && b.y - it.y > 0 && b.y - it.y < 1.6 * it.sc);
    assert.ok(under, 'la tache tombe sous la ligne d\'écriture, pas sur le texte');
    assert.ok(b.word.strokes.every((s) => s.dot && s.dotR >= 1.8 && s.dotR <= 4.2));
  }
  // mots cités : la ligne contenant un mot barré reste lisible (mêmes mots autour)
  const toks = items(doc(LONG, 3)).filter((i) => !i.deco).map((i) => i.tok);
  assert.deepStrictEqual(toks, items(doc(LONG, 0)).filter((i) => !i.deco).map((i) => i.tok));
});

test('tableaux : les mots d\'une cellule peuvent aussi être raturés sans casser la grille ni l\'intégrité (20 graines)', () => {
  const t = '| ' + 'Premièrement '.repeat(6) + ' | ' + 'Deuxièmement '.repeat(6) + ' |\n| ' + 'maintenant '.repeat(8) + ' | ' + 'également '.repeat(8) + ' |';
  let inCells = 0;
  for (let i = 0; i < 20; i++) {
    const d = doc(t, 3, { tables: true, seed: 's' + i });
    assert.ok(d.integrity.ok, `graine s${i} : ${JSON.stringify(d.integrity)}`);          // régression : le mot barré d'une cellule comptait comme un mot vide
    inCells += items(d).filter((x) => x.word.struck && x.tcell).length;
  }
  assert.ok(inCells > 0, 'le test doit réellement exercer des mots barrés DANS des cellules');
});

test('tableau à cellule vide ou à une colonne + imperfections : intégrité préservée (cas trouvé par le fuzzing)', () => {
  for (const text of ['|seul|\n||', '| seul |\n| |\n| autre |', '| a | b |\n| |  | tableau |']) {
    for (let i = 0; i < 10; i++) {
      const d = doc(text, 3, { tables: true, marks: true, seed: 'v' + i });
      assert.ok(d.integrity.ok, `${JSON.stringify(text)} graine v${i} : ${JSON.stringify(d.integrity)}`);
    }
  }
});
