'use strict';
// Formules mathématiques : extraction du texte, analyse LaTeX, géométrie des boîtes, intégration à la mise en page, robustesse.
const test = require('node:test');
const assert = require('node:assert');
require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
const synth = require('../js/synth.js');
const math = require('../js/math.js');
const layout = require('../js/layout.js');

const S = styles.resolve('semi', {});
const writer = (seed = 'm') => synth.createWriter(S, seed);
const ph = (t) => math.extractMath(t);
const srcs = (t) => ph(t).table.map((f) => (f.display ? '$$' : '$') + f.src + (f.display ? '$$' : '$'));
const word = (src, o = {}, key = 1) => math.synthMath(writer(), src, key, o);
const finite = (w) => w.strokes.every((s) => Array.from(s.pts).every(Number.isFinite));
const doc = (text, o = {}) => layout.buildDocument(text, Object.assign({ paper: papers.PAPERS.ruled, S, seed: 'd', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), marks: false, math: true }, o));

test('extraction : formules en ligne et isolées, règles contre les faux positifs', () => {
  assert.deepStrictEqual(srcs('Soit $x^2$ et $$\\frac{a}{b}$$ fin'), ['$x^2$', '$$\\frac{a}{b}$$']);
  assert.deepStrictEqual(srcs('($a$), $b$. $c$!'), ['$a$', '$b$', '$c$']);
  // le texte courant n'est jamais pris pour une formule
  for (const t of ['Ça coûte $5 et $6 au total', 'un $ seul', '$ x$ ou $x $', '$$ $$', '$ $', 'prix : $10', 'a $b\nc$ d', '\\$x\\$', '$$sans fin', '$sans fin', '$x$5']) {
    assert.strictEqual(ph(t).table.length, 0, JSON.stringify(t));
    assert.strictEqual(ph(t).text, t, 'texte inchangé : ' + JSON.stringify(t));
  }
  assert.deepStrictEqual(srcs('$$\n a +\n b \n$$'), ['$$a + b$$']);                                    // isolée : peut tenir sur plusieurs lignes
  assert.deepStrictEqual(srcs('$a  +\t b$'), ['$a + b$']);                                             // espaces normalisés
  assert.strictEqual(ph('un $x$ deux').text.includes('$'), false);
});

test('extraction : plafonds (longueur, nombre) et jetons réservés', () => {
  assert.strictEqual(ph('$' + 'x'.repeat(math.MAX_SRC + 1) + '$').table.length, 0);
  assert.strictEqual(ph('$' + 'x'.repeat(math.MAX_SRC) + '$').table.length, 1);
  assert.strictEqual(ph(Array.from({ length: math.MAX_FORMULAS + 50 }, (_, i) => `$a${i}$`).join(' ')).table.length, math.MAX_FORMULAS);
  assert.strictEqual(ph('texte \uE000 réservé $x$').table.length, 0);                                    // le jeton interne n'est jamais ambigu
});

test('extraction : aller-retour jeton → source, découpe d\'un token', () => {
  const e = ph('a ($x_1$) $$y$$');
  const toks = e.text.split(' ');
  assert.strictEqual(math.unextract(toks[1], e.table), '($x_1$)');
  assert.strictEqual(math.unextract(toks[2], e.table), '$$y$$');
  assert.ok(math.isDisplayToken(toks[2]) && !math.isDisplayToken(toks[1]));
  const parts = math.splitToken(toks[1]);
  assert.deepStrictEqual(parts.map((p) => (p.text !== undefined ? p.text : 'M' + p.math)), ['(', 'M0', ')']);
});

const kinds = (n) => (n.c ? n.c.map((x) => x.k) : []);
test('analyse : structures', () => {
  let p = math.parse('\\frac{a+b}{c}');
  assert.deepStrictEqual(kinds(p.ast), ['frac']);
  assert.strictEqual(p.errors, 0);
  p = math.parse('x^2_i + y_{ab}^{c}');
  assert.strictEqual(p.ast.c[0].k, 'scr');
  assert.ok(p.ast.c[0].sup && p.ast.c[0].sub);
  p = math.parse('\\sqrt[3]{x}');
  assert.ok(p.ast.c[0].idx);
  p = math.parse('\\left( \\frac{1}{2} \\right)');
  assert.strictEqual(p.ast.c[0].k, 'lr');
  assert.strictEqual(p.ast.c[0].open, '(');
  p = math.parse('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}');
  assert.strictEqual(p.ast.c[0].k, 'mat');
  assert.deepStrictEqual(p.ast.c[0].rows.map((r) => r.length), [2, 2]);
  assert.strictEqual(p.errors, 0);
  p = math.parse('\\begin{cases} x & si \\\\ y & sinon \\end{cases}');
  assert.deepStrictEqual(p.ast.c[0].rows.map((r) => r.length), [2, 2]);
  p = math.parse("f'(x) + 12.5 + \\frac13");
  assert.ok(p.ast.c.some((n) => n.k === 'scr' && n.sup));                                              // apostrophe = exposant ′
  assert.strictEqual(p.ast.c.find((n) => n.k === 'ch' && n.s === '12.5').s, '12.5');                  // un nombre = un bloc
  const fr = p.ast.c.find((n) => n.k === 'frac');
  assert.deepStrictEqual([fr.n.c[0].s, fr.d.c[0].s], ['1', '3']);                                     // \frac13 : un chiffre par argument
  p = math.parse('\\alpha + \\Omega \\leq \\infty');
  assert.deepStrictEqual(p.ast.c.map((n) => n.s), ['α', '+', 'Ω', '≤', '∞']);
  assert.strictEqual(math.parse('-x').ast.c[0].cls, 'bin');                                            // (le caractère unaire est traité à la mise en page)
});

test('analyse : tolérance — erreurs comptées, jamais d\'exception, rien de perdu', () => {
  for (const odd of ['\\', '\\\\\\', '\\ ', ' ', '']) assert.ok(finite(word(odd)), 'jamais d\'exception : ' + JSON.stringify(odd));         // anodin : ignoré sans erreur
  for (const bad of ['\\frac{a}', '{{{', '}}}', '\\left( x', '\\right) x', '^', '_2', 'x^', '\\begin{pmatrix} a & b', '\\end{x}', '\\unknowncmd{x}', '\\sqrt', '\\text{abc', '&&&']) {
    const p = math.parse(bad);
    assert.ok(p.ast && Array.isArray(p.ast.c), bad);
    assert.ok(p.errors > 0, 'erreur signalée : ' + bad);
    assert.ok(finite(word(bad)), 'dessinable : ' + bad);
  }
  const unk = math.parse('a \\foo b');
  assert.strictEqual(unk.errors, 1);
  assert.deepStrictEqual(unk.ast.c.map((n) => n.k), ['ch', 'text', 'ch']);                              // le nom de la commande est écrit tel quel
  assert.strictEqual(unk.ast.c[1].s, 'foo');
});

test('géométrie : fraction, exposant, indice, racine, bornes', () => {
  const x = word('x'), frac = word('\\frac{a}{b}'), sup = word('x^2'), sub = word('x_i'), sq = word('\\sqrt{x}'), sq3 = word('\\sqrt[3]{x}');
  assert.ok(frac.asc > 1.6 && frac.desc > 0.8, `fraction : numérateur au-dessus, dénominateur au-dessous (${frac.asc.toFixed(2)} / ${frac.desc.toFixed(2)})`);
  assert.ok(sup.asc > x.asc + 0.6, 'exposant relevé');
  assert.ok(sub.desc > x.desc + 0.2, 'indice abaissé');
  assert.ok(sup.w > x.w && sub.w > x.w, 'les scripts s\'ajoutent à droite');
  assert.ok(sq.w > x.w + 0.6 && sq.asc > x.asc, 'racine : signe + trait de dessus');
  assert.ok(sq3.w > sq.w, 'l\'indice de la racine élargit le signe');
  // la barre de fraction : un trait presque horizontal qui couvre toute la largeur
  const bar = frac.strokes.map((s) => { const p = Array.from(s.pts); const xs = p.filter((_, i) => i % 3 === 0), ys = p.filter((_, i) => i % 3 === 1); return { w: Math.max(...xs) - Math.min(...xs), dy: Math.max(...ys) - Math.min(...ys) }; }).find((b) => b.w > frac.w * 0.8);
  assert.ok(bar && bar.dy < 0.2, 'barre de fraction horizontale sur toute la largeur');
  // l'énumérateur est strictement au-dessus de la barre, le dénominateur strictement au-dessous
  const ys = (w) => w.strokes.flatMap((s) => Array.from(s.pts).filter((_, i) => i % 3 === 1));
  assert.ok(Math.max(...ys(frac)) > 1.5 && Math.min(...ys(frac)) < -0.3);
  // display : fraction plus grande qu'en ligne ; bornes d'une somme au-dessus / au-dessous en display, sur le côté en ligne
  assert.ok(word('\\frac{a}{b}', { display: true }).asc > word('\\frac{a}{b}', { display: false }).asc);
  const sd = word('\\sum_{i=1}^{n}', { display: true }), si = word('\\sum_{i=1}^{n}', { display: false });
  assert.ok(sd.w < si.w && sd.asc > si.asc && sd.desc > si.desc, 'display : bornes empilées (plus étroit, plus haut et plus bas)');
  assert.ok(finite(sd) && finite(si));
});

test('géométrie : délimiteurs étirés, matrices, accents, fonctions', () => {
  const small = word('\\left( x \\right)'), tall = word('\\left( \\frac{a}{b} \\right)');
  assert.ok(tall.asc > small.asc && tall.desc > small.desc && tall.w > small.w * 0.9);
  const m = word('\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}');
  assert.ok(m.asc > 1.8 && m.desc > 0.8 && m.w > 3, `matrice 2×2 (${m.w.toFixed(1)} × ${(m.asc + m.desc).toFixed(1)})`);
  const cases = word('f(x) = \\begin{cases} 1 & x > 0 \\\\ 0 & x \\leq 0 \\end{cases}');
  assert.ok(cases.asc + cases.desc > 3.5);
  for (const a of ['\\vec{v}', '\\hat{x}', '\\bar{x}', '\\tilde{x}', '\\dot{x}', '\\ddot{x}', '\\overline{ab}', '\\underline{ab}']) assert.ok(word(a).asc >= word('x').asc && finite(word(a)), a);
  assert.ok(word('\\sin x').w > word('x').w * 2.5, 'sin est un mot, pas trois lettres isolées');
  assert.ok(word('\\text{si } x').w > word('x').w);
  // espaces dans \text{…} : « si » seul, puis avec espace final / initial (largeur moyenne sur plusieurs mains)
  const avgW = (src) => { let t = 0; for (let k = 1; k <= 20; k++) t += math.synthMath(writer('s' + k), src, k, {}).w; return t / 20; };
  assert.ok(avgW('\\text{si } x') > avgW('\\text{si}x') + 0.25, 'espace final conservé');
  assert.ok(avgW('x \\text{ si}') > avgW('x\\text{si}') + 0.25, 'espace initial conservé');
});

test('variation : déterministe pour une même clé, différente d\'une clé à l\'autre', () => {
  const a = word('x^2 + \\frac{1}{2}', {}, 7), b = word('x^2 + \\frac{1}{2}', {}, 7), c = word('x^2 + \\frac{1}{2}', {}, 8);
  const sig = (w) => w.strokes.map((s) => Array.from(s.pts).map((v) => v.toFixed(4)).join(',')).join('|');
  assert.strictEqual(sig(a), sig(b));
  assert.notStrictEqual(sig(a), sig(c));
  assert.strictEqual(a.w, b.w);
});

test('largeur : une formule trop large est réduite uniformément (plancher 0,5)', () => {
  const long = '\\frac{a+b+c+d+e+f+g+h}{x+y+z+u+v+w}+k+l+m+n+o+p';
  const free = word(long);
  const capped = word(long, { maxW: free.w * 0.7 });
  assert.ok(Math.abs(capped.w - free.w * 0.7) < 1e-6 || capped.w <= free.w * 0.7 + 1e-6);
  assert.ok(capped.asc < free.asc && finite(capped));
  const floor = word(long, { maxW: free.w * 0.1 });
  assert.ok(Math.abs(floor.w - free.w * 0.5) < 1e-6, 'plancher à 50 %');
});

test('mise en page : intégrité du texte avec formules, ponctuation collée, plusieurs formules par token', () => {
  for (const t of ['Soit $f(x) = x^2$ une fonction.', 'Voir ($a$), puis $b$, enfin $c$.', '$a$$b$ collées', 'Aucune formule ici.', 'Fin $\\frac{1}{2}$', '« $x$ »', '$x$.', 'Un $a  +  b$ avec espaces']) {
    const d = doc(t);
    assert.ok(d.integrity.ok, JSON.stringify(t) + ' ' + JSON.stringify(d.integrity));
  }
  const d = doc('Soit $x$, $y$ et $z$ donc $\\sqrt{x}$');
  assert.deepStrictEqual(d.math, { formulas: 4, errors: 0 });
  assert.strictEqual(d.pages[0].items.filter((i) => i.word.math).length, 4);
  assert.ok(d.pages[0].items.filter((i) => i.word.math).every((i) => i.tok.startsWith('\uE000')));
});

test('mise en page : les marqueurs d\'annotation et le Markdown ne touchent jamais une formule', () => {
  const t = '==clé== et $\\frac{{x}}{y} * a_1 ++b++ ~~c~~$ ok';
  const d = doc(t, { marks: true, markdown: true });
  assert.ok(d.integrity.ok);
  assert.deepStrictEqual(d.math, { formulas: 1, errors: 0 });
  const used = layout.listMarks(t, { markdown: true, math: true });
  assert.deepStrictEqual(used.map((m) => m.type), ['hl']);                                              // rien d'annoté « dans » la formule
  // une annotation peut entourer une formule
  const w = doc('==$x^2$== fin', { marks: true });
  assert.ok(w.integrity.ok && w.pages[0].hl && w.pages[0].hl.length === 1);
});

test('mise en page : sans cfg.math, « $…$ » reste du texte (chemin d\'origine inchangé)', () => {
  const t = 'Soit $x^2$ ici';
  const off = doc(t, { math: false }), plain = doc(t, { math: undefined });
  assert.ok(off.integrity.ok && off.math === undefined);
  assert.strictEqual(off.pages[0].items.filter((i) => i.word.math).length, 0);
  assert.strictEqual(JSON.stringify(off.pages[0].items.map((i) => [i.tok, i.x.toFixed(3)])), JSON.stringify(plain.pages[0].items.map((i) => [i.tok, i.x.toFixed(3)])));
});

test('mise en page : modifier une formule ne change pas l\'écriture du texte autour', () => {
  const sig = (d) => d.pages[0].items.filter((i) => !i.word.math && /^(Soit|donc)$/.test(i.tok)).map((i) => Array.from(i.word.strokes[0].pts).slice(0, 30).map((v) => v.toFixed(4)).join(','));
  const a = doc('Soit $x^2$ donc'), b = doc('Soit $\\frac{a}{b}+\\sqrt{c}$ donc');
  assert.deepStrictEqual(sig(a), sig(b));
  assert.strictEqual(sig(a).length, 2);
});

test('mise en page : formule isolée centrée, avec autant de lignes que sa hauteur l\'exige', () => {
  const P = papers.PAPERS.ruled;
  const d = doc('Avant\n\n$$\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}$$\n\nAprès');
  assert.ok(d.integrity.ok);
  const items = d.pages[0].items, f = items.find((i) => i.word.math), before = items.find((i) => i.tok === 'Avant'), after = items.find((i) => i.tok === 'Après');
  const mid = f.x + (f.word.w * f.sc) / 2;
  assert.ok(Math.abs(mid - (P.left + (P.w - P.left - P.right) / 2)) < 4, `centrée (${mid.toFixed(1)} mm)`);
  const flat = doc('Avant\n\n$$E = mc^2$$\n\nAprès');
  const gap = (dd) => { const it = dd.pages[0].items; return it.find((i) => i.tok === 'Après').y - it.find((i) => i.tok === 'Avant').y; };
  assert.ok(gap(d) > gap(flat) + 4, `une fraction réserve plus de lignes qu'une simple égalité (${gap(d).toFixed(1)} vs ${gap(flat).toFixed(1)} mm)`);
  assert.ok(before && after);
  // sur papier libre aussi
  const free = doc('Avant\n\n$$\\frac{a}{b}$$\n\nAprès', { paper: papers.PAPERS.blank });
  assert.ok(free.integrity.ok);
});

test('mise en page : une formule isolée en fin de page passe à la page suivante sans rien perdre', () => {
  const lines = Array.from({ length: 24 }, (_, i) => 'Ligne ' + i).join('\n');
  const d = doc(lines + '\n\n$$\\frac{a}{b}$$\n\nSuite');
  assert.ok(d.integrity.ok);
  assert.strictEqual(d.pages.flatMap((p) => p.items).filter((i) => i.word.math).length, 1);
});

test('mise en page : formule illisible signalée dans doc.math, texte conservé', () => {
  const d = doc('Soit $\\foo + \\frac{a}$ ici');
  assert.ok(d.integrity.ok);
  assert.deepStrictEqual(d.math, { formulas: 1, errors: 1 });
});

test('robustesse : formules hostiles et très nombreuses', () => {
  const t0 = Date.now();
  const deep = '$' + '{'.repeat(3000) + 'x' + '}'.repeat(3000) + '$';
  const nest = '$' + '\\frac{'.repeat(40) + 'x' + '}{1}'.repeat(40) + '$';
  const carets = '$' + 'x^'.repeat(200) + '1$';
  const mats = '$' + '\\begin{pmatrix}'.repeat(30) + 'a' + '\\end{pmatrix}'.repeat(30) + '$';
  const many = Array.from({ length: 450 }, (_, i) => `$a_${i}+\\frac{${i}}{2}$`).join(' ');
  for (const t of [deep, nest, carets, mats, many, '$' + '\\left('.repeat(60) + 'x$', '$' + '\\sqrt{'.repeat(60) + 'x$']) {
    const d = doc(t + ' fin');
    assert.ok(d.integrity.ok, t.slice(0, 40));
    for (const p of d.pages) for (const it of p.items) assert.ok(Number.isFinite(it.x) && Number.isFinite(it.y), 'coordonnées finies');
  }
  assert.ok(Date.now() - t0 < 12_000, `temps total ${Date.now() - t0} ms`);
});

test('caractères non dessinables dans une formule : repli signalé, pas de perte', () => {
  const w = word('\\text{Привет} + x');
  assert.ok(w.fallbacks.length >= 1 && finite(w));
  const d = doc('Soit $\\text{Привет}$ ici');
  assert.ok(d.integrity.ok);
  assert.ok(d.fallback.includes('П'));
});

test('géométrie : détails qui comptent (moins unaire, trait de racine, délimiteurs, alignement, exposants multiples)', () => {
  const avg = (src, f) => { let t = 0; for (let k = 1; k <= 24; k++) t += f(math.synthMath(writer('u' + k), src, k, {})); return t / 24; };
  const W = (src) => avg(src, (w) => w.w);
  // « -x » : le signe est unaire (pas d'écart d'opérateur binaire) ; « a-x » : écart de part et d'autre
  assert.ok(W('a-x') - W('a') > W('-x') + 0.35, `binaire ${(W('a-x') - W('a')).toFixed(2)} vs unaire ${W('-x').toFixed(2)}`);
  assert.ok(word('\\sqrt{x}').asc > word('x').asc + 0.2, 'le trait de la racine dépasse le contenu');
  // délimiteurs : leurs traits couvrent toute la hauteur du contenu
  const tall = word('\\left( \\frac{a}{b} \\right)');
  const ptsLeft = tall.strokes.flatMap((s) => { const p = Array.from(s.pts); const out = []; for (let i = 0; i < p.length; i += 3) if (p[i] < 0.3) out.push(p[i + 1]); return out; });
  assert.ok(Math.max(...ptsLeft) - Math.min(...ptsLeft) > (tall.asc + tall.desc) * 0.75, 'parenthèse étirée sur la hauteur de la fraction');
  // matrices centrées, systèmes (cases) alignés à gauche : le « 1 » de la 1re ligne démarre plus à droite dans une matrice
  const firstContentX = (w, yMin) => Math.min(...w.strokes.flatMap((s) => { const p = Array.from(s.pts); const out = []; for (let i = 0; i < p.length; i += 3) if (p[i] > 0.62 && p[i + 1] > yMin) out.push(p[i]); return out; }));
  const pm = word('\\begin{pmatrix} 1 \\\\ 100000 \\end{pmatrix}'), cs = word('\\begin{cases} 1 \\\\ 100000 \\end{cases}');
  assert.ok(firstContentX(pm, 1.2) > firstContentX(cs, 1.2) + 0.4, 'cases : alignement à gauche ; matrice : centrée');
  const dbl = math.parse('x^{a}^{b}');
  assert.strictEqual(dbl.ast.c[0].sup.k, 'seq');
  assert.strictEqual(dbl.ast.c[0].sup.c.length, 2);
  assert.ok(math.parse('{'.repeat(25) + 'x' + '}'.repeat(25)).errors > 0, 'profondeur plafonnée et signalée');
  assert.ok(math.parse('{'.repeat(15) + 'x' + '}'.repeat(15)).errors === 0, 'profondeur raisonnable acceptée');
});

test('mise en page : cache de mots partagé — une formule modifiée n\'est jamais servie périmée ; formule trop large réduite à la ligne', () => {
  const cache = new Map();
  doc('Soit $x$ ici', { cache });
  const edited = doc('Soit $\\frac{a}{b}+\\sqrt{c}$ ici', { cache });
  const fresh = doc('Soit $\\frac{a}{b}+\\sqrt{c}$ ici');
  const m = (d) => d.pages[0].items.find((i) => i.word.math).word;
  assert.strictEqual(m(edited).w, m(fresh).w);
  assert.strictEqual(m(edited).asc, m(fresh).asc);
  const P = papers.PAPERS.ruled;
  const wide = doc('$' + 'a+'.repeat(120) + 'a$ fin');
  const parts = wide.pages.flatMap((pg) => pg.items).filter((i) => i.word.math);
  assert.ok(parts.length > 3, `formule coupée en plusieurs morceaux (${parts.length})`);
  assert.ok(parts.every((it) => it.word.w * it.sc <= P.w - P.left - P.right + 0.5), 'chaque morceau tient dans la ligne');
  assert.ok(new Set(wide.pages.flatMap((pg) => pg.items).filter((i) => i.word.math).map((i) => Math.round(i.y))).size > 1, 'répartie sur plusieurs lignes');
  assert.strictEqual(parts.filter((i) => i.tok !== '').length, 1, 'un seul jeton porte la formule : le texte source reste vérifié en un bloc');
  assert.deepStrictEqual(wide.math, { formulas: 1, errors: 0 });
  // sans point de coupure (un seul gros groupe) : réduction uniforme, jamais de perte
  const blob = doc('$\\frac{' + 'a+'.repeat(150) + 'a}{b}$');
  assert.ok(blob.integrity.ok);
  // annotation sur une formule coupée : tous les morceaux sont surlignés
  const hl = doc('==$' + 'a+'.repeat(120) + 'a$== fin', { marks: true });
  assert.ok(hl.integrity.ok && hl.pages[0].hl.length >= 2, 'surlignage sur chaque ligne');
  assert.ok(wide.integrity.ok);
});
