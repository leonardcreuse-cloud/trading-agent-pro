'use strict';
// Annotations (surligneur, souligné, barré, entouré, encadré) : analyse, intégrité du texte, compatibilité, géométrie.
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
const synth = require('../js/synth.js');
const layout = require('../js/layout.js');
const marker = require('../js/marker.js');
const { parseMarks } = layout;

const spans = (s) => { const r = parseMarks(s); return r.spans.map((x) => `${x.type}${x.arg ? ':' + x.arg : ''}[${r.text.slice(x.s, x.e)}]`); };
const plain = (s) => parseMarks(s).text;

test('analyse : les 5 familles et leurs variantes', () => {
  assert.strictEqual(plain('Un ==mot important== ici'), 'Un mot important ici');
  assert.deepStrictEqual(spans('==pink:rose== ==jaune:FR== ==vert:v== ==bleu:b== ==orange:o=='), ['hl:pink[rose]', 'hl:yellow[FR]', 'hl:green[v]', 'hl:blue[b]', 'hl:orange[o]']);
  assert.deepStrictEqual(spans('++a++ ++double:b++ ++wavy:c++ ~~d~~ {{e}} [[f]]'), ['ul[a]', 'ul:double[b]', 'ul:wavy[c]', 'st[d]', 'ci[e]', 'bx[f]']);
});

test('analyse : imbrication et ponctuation voisine', () => {
  assert.deepStrictEqual(spans('==gras ++et souligné++ fin=='), ['hl[gras et souligné fin]', 'ul[et souligné]']);
  assert.deepStrictEqual(spans('(==mot==) «==cité==» ==a==, ==b==.'), ['hl[mot]', 'hl[cité]', 'hl[a]', 'hl[b]']);
});

test('analyse : tout ce qui n’est pas une annotation franche reste du texte littéral (le texte n’est jamais altéré)', () => {
  for (const s of [
    'if a == b and c == d then', 'i++ ; j++ ; k', '==== séparateur ====', '==orphelin sans fin', '==  ==', 'x==y et z==w', 'prix : 3==4 (non)',
    'un==mot==ivation', '++x++y', '}}x{{ ]]y[[', '~~', '==', '{{', 'a ++ b ++ c',
    // chaque garde-fou doit être nécessaire À LUI SEUL (relevé par mutation : sinon l'un masque l'absence de l'autre)
    'x==y z==',                                   // ouvrant au milieu d'un mot, fermant en bordure
    '== texte==', '==texte ==',                   // délimiteur ouvrant / fermant non accolé au texte
    '===x===', '---', '{{}}', '[[]]', 'a {{}} b',  // suite de 3+, passage vide
  ]) assert.strictEqual(plain(s), s, JSON.stringify(s));
  assert.deepStrictEqual(spans('==nom:inconnu: texte=='), ['hl[nom:inconnu: texte]']);       // argument inconnu : fait partie du texte
  assert.deepStrictEqual(spans('==pink: texte=='), ['hl[pink: texte]']);                      // espace après « : » : argument refusé
});

test('analyse : jamais d’exception, quel que soit le texte', () => {
  const r = prng.makeRng('fuzz-parse');
  const alphabet = ['=', '+', '~', '{', '}', '[', ']', ' ', 'a', 'é', ':', 'pink:', '\n', '1', '*', '_'];
  for (let i = 0; i < 3000; i++) {
    let s = ''; const n = r.int(30);
    for (let k = 0; k < n; k++) s += alphabet[r.int(alphabet.length)];
    const res = parseMarks(s);
    assert.ok(res.text.length <= s.length);
    for (const sp of res.spans) assert.ok(sp.s >= 0 && sp.e <= res.text.length && sp.e > sp.s, JSON.stringify([s, sp]));
  }
});

const cfg = (S, extra) => Object.assign({ paper: papers.PAPERS.grid, S, seed: 's', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map() }, extra);
const S = styles.resolve('semi', {});

test('compatibilité : sans l’option `marks`, les marqueurs restent des caractères comme avant (rien ne change)', () => {
  const t = 'Un ==mot== et ++un autre++ ~~barré~~.';
  const off = layout.buildDocument(t, cfg(S));
  assert.ok(off.integrity.ok);
  const toks = off.pages[0].items.map((i) => i.tok).join(' ');
  assert.ok(toks.includes('==mot=='), 'marqueurs écrits tels quels');
  assert.strictEqual(off.pages[0].hl, undefined);
  assert.strictEqual(off.pages[0].decor.length, 0);
  const on = layout.buildDocument(t, cfg(S, { marks: true }));
  assert.ok(on.integrity.ok);
  assert.ok(!on.pages[0].items.map((i) => i.tok).join(' ').includes('=='), 'marqueurs consommés');
  assert.strictEqual(on.pages[0].hl.length, 1);
  assert.strictEqual(on.pages[0].decor.length, 2);                      // souligné + barré
});

test('une page sans annotation est strictement identique avec ou sans `marks`', () => {
  const t = 'Un texte ordinaire, sans aucune annotation.\n\n1. Titre\nLigne suivante avec des nombres : 3 == 4 (non).';
  const a = layout.buildDocument(t, cfg(S)), b = layout.buildDocument(t, cfg(S, { marks: true }));
  assert.strictEqual(JSON.stringify(a.pages.map((p) => p.items.map((i) => [i.tok, i.x, i.y]))), JSON.stringify(b.pages.map((p) => p.items.map((i) => [i.tok, i.x, i.y]))));
});

test('intégrité : texte exact avec annotations (500 documents aléatoires, papiers, styles, Markdown, sauts de ligne)', () => {
  const r = prng.makeRng('fuzz-marks');
  const words = ['le', 'la', 'Révolution', 'industrielle', 'été', 'où', 'cœur', '1760', '3,14', 'peut-être', '!', '?', ':', '«', '»', '(', ')', '-', 'x'.repeat(40), 'https://exemple.org/a?b=c'];
  const opens = ['==', '==pink:', '==vert:', '++', '++double:', '++wavy:', '~~', '{{', '[['], closes = { '==': '==', '++': '++', '~~': '~~', '{{': '}}', '[[': ']]' };
  const pids = ['blank', 'seyes', 'grid', 'ruled'], sids = ['semi', 'cursive', 'script', 'gaucher'];
  for (let n = 0; n < 500; n++) {
    let t = '';
    const L = 5 + r.int(60);
    for (let i = 0; i < L; i++) {
      const w = words[r.int(words.length)];
      const u = r.next();
      if (u < 0.12) { const o = opens[r.int(opens.length)]; t += o + w + (r.chance(0.8) ? ' ' + words[r.int(words.length)] + closes[o.slice(0, 2)] : ''); }   // 20 % d'orphelins
      else t += w;
      t += r.chance(0.12) ? '\n' : r.chance(0.04) ? '\n\n' : ' ';
    }
    const o = { marks: true, markdown: r.chance(0.3), keepBreaks: r.chance(0.7), paper: papers.PAPERS[pids[r.int(4)]] };
    const doc = layout.buildDocument(t, cfg(styles.resolve(sids[r.int(4)], {}), o));
    assert.ok(doc.integrity.ok, `doc ${n} : ${JSON.stringify(doc.integrity)} | ${JSON.stringify(t.slice(0, 160))}`);
  }
});

test('géométrie : un passage sur plusieurs lignes donne une bande par ligne, toutes dans la page', () => {
  const long = 'Début ==' + 'beaucoup de mots surlignés '.repeat(12) + 'fin== puis le reste.';
  const doc = layout.buildDocument(long, cfg(S, { marks: true }));
  const hl = doc.pages.flatMap((p) => p.hl || []);
  assert.ok(hl.length >= 3, 'une bande par ligne : ' + hl.length);
  for (const b of hl) {
    assert.strictEqual(b.color, 'yellow');
    assert.ok(b.x >= 0 && b.x + b.w <= doc.paper.w + 1 && b.y > 0 && b.y < doc.paper.h && b.w > 3 && b.xh > 1);
  }
  const ys = [...new Set(hl.map((b) => Math.round(b.y)))];
  assert.ok(ys.length >= 3, 'lignes distinctes');
});

test('placement : la bande et les traits couvrent exactement les mots annotés, ni plus ni moins', () => {
  const doc = layout.buildDocument('Un ==mot important== ici', cfg(S, { marks: true, paper: papers.PAPERS.blank }));
  const pg = doc.pages[0], it = (tok) => { const f = pg.items.filter((i) => i.tok === tok); assert.strictEqual(f.length, 1, tok); return f[0]; };
  assert.strictEqual(pg.hl.length, 1);
  const b = pg.hl[0], end = (i) => i.x + i.word.w * i.sc, eps = 0.35;
  const [un, mot, imp, ici] = ['Un', 'mot', 'important', 'ici'].map(it);
  assert.ok(Math.abs(b.x - mot.x) < eps, 'début de la bande = début de « mot » : ' + (b.x - mot.x).toFixed(2));
  assert.ok(Math.abs(b.x + b.w - end(imp)) < eps, 'fin de la bande = fin de « important » : ' + (b.x + b.w - end(imp)).toFixed(2));
  assert.ok(end(un) < b.x + eps && ici.x > b.x + b.w - eps, '« Un » et « ici » restent hors de la bande');
  assert.ok(Math.abs(b.y - mot.y) < 1.2 && b.xh === mot.sc, 'même ligne, même échelle');
  // un souligné suit la même règle (largeur du trait ≈ largeur du passage, en unités de x-height)
  const d2 = layout.buildDocument('Un ++mot important++ ici', cfg(S, { marks: true, paper: papers.PAPERS.blank }));
  const q = d2.pages[0], m2 = q.items.find((i) => i.tok === 'mot'), i2 = q.items.find((i) => i.tok === 'important');
  const mk = q.decor.filter((x) => x.word.mark === 'ul');
  assert.strictEqual(mk.length, 1);
  assert.ok(Math.abs(mk[0].x - m2.x) < eps && Math.abs(mk[0].word.w * mk[0].sc - (i2.x + i2.word.w * i2.sc - m2.x)) < eps);
});

test('placement : la ponctuation collée qui n\u2019est pas dans le marquage reste hors du passage', () => {
  const run = (t) => layout.buildDocument(t, cfg(S, { marks: true, paper: papers.PAPERS.blank })).pages[0];
  const end = (i) => i.x + i.word.w * i.sc;
  const find = (pg, t) => { const f = pg.items.filter((i) => i.tok === t); assert.strictEqual(f.length, 1, t); return f[0]; };
  // fin : « ==mot==, »
  let pg = run('Un ==mot important==, ici'), b = pg.hl[0], it = find(pg, 'important,');
  let gap = end(it) - (b.x + b.w);
  assert.ok(gap > 0.3 && gap < 3, 'la virgule est hors de la bande : ' + gap.toFixed(2) + ' mm');
  // début ET fin : « (==entre==) »
  pg = run('Un (==entre==) mot'); b = pg.hl[0]; it = find(pg, '(entre)');
  assert.ok(b.x - it.x > 0.3 && b.x - it.x < 3, 'parenthèse ouvrante hors de la bande');
  assert.ok(end(it) - (b.x + b.w) > 0.3, 'parenthèse fermante hors de la bande');
  // souligné et barré suivent la même règle que le surligneur
  for (const [open, close, type] of [['++', '++', 'ul'], ['~~', '~~', 'st']]) {
    pg = run('Un ' + open + 'mot important' + close + ', ici'); const d = pg.decor.find((x) => x.word.mark === type); it = find(pg, 'important,');
    gap = end(it) - (d.x + d.word.w * d.sc);
    assert.ok(gap > 0.3 && gap < 3, type + ' : le trait s\u2019arrête avant la virgule : ' + gap.toFixed(2) + ' mm');
  }
  // encadré / entouré : le point collé reste À L\u2019INTÉRIEUR (dans la marge), jamais coupé par le trait ; la marge est celle d\u2019un mot nu
  const right = (d) => { const p = d.word.strokes[0].pts; let m = -Infinity; for (let i = 0; i < p.length; i += 3) m = Math.max(m, p[i]); return d.x + m * d.sc; };
  for (const [open, close, type] of [['[[', ']]', 'bx'], ['{{', '}}', 'ci']]) {
    pg = run('Un ' + open + 'à retenir' + close + '. ici'); let d = pg.decor.find((x) => x.word.mark === type); it = find(pg, 'retenir.');
    const withDot = right(d) - end(it);
    pg = run('Un ' + open + 'à retenir' + close + ' ici'); d = pg.decor.find((x) => x.word.mark === type); it = find(pg, 'retenir');
    const bare = right(d) - end(it);
    assert.ok(withDot > 0.3 && Math.abs(withDot - bare) < 0.3, type + ' : le trait enveloppe le point, marge ' + withDot.toFixed(2) + ' mm contre ' + bare.toFixed(2) + ' sans point');
  }
  // la part rognée est celle du BON caractère : un « . » étroit après des « m » larges, une « ( » étroite avant des « m » larges
  pg = run('Un ==mmmm==. ici'); b = pg.hl[0]; it = find(pg, 'mmmm.');
  let frac = (end(it) - (b.x + b.w)) / (it.word.w * it.sc);
  assert.ok(frac > 0.02 && frac < 0.12, 'seul le point (étroit) est rogné : ' + frac.toFixed(3) + ' de la largeur');
  pg = run('Un (==mmmm== ici'); b = pg.hl[0]; it = find(pg, '(mmmm');
  frac = (b.x - it.x) / (it.word.w * it.sc);
  assert.ok(frac > 0.02 && frac < 0.12, 'seule la parenthèse (étroite) est rognée : ' + frac.toFixed(3) + ' de la largeur');
  // sans ponctuation : aucune troncature
  pg = run('Un ==mot== ici'); b = pg.hl[0]; it = find(pg, 'mot');
  assert.ok(Math.abs(b.x - it.x) < 0.01 && Math.abs(b.x + b.w - end(it)) < 0.01, 'étendue = celle du mot');
});

test('listMarks : même analyse que le rendu (types et couleurs réellement employés), Markdown compris', () => {
  const types = (t, md) => layout.listMarks(t, { markdown: !!md }).map((m) => m.type + (m.arg ? ':' + m.arg : ''));
  assert.deepStrictEqual(types('a ==b== c ++d++ e ~~f~~ g {{h}} i [[j]]'), ['hl:yellow', 'ul', 'st', 'ci', 'bx']);
  assert.deepStrictEqual(types('==pink:a== ==vert:b== ++wavy:c++ ++double:d++'), ['hl:pink', 'hl:green', 'ul:wavy', 'ul:double']);
  assert.deepStrictEqual(types('if a == b and c++ ; x==y ==== {{}}'), []);                  // rien de franc : aucune annotation
  assert.deepStrictEqual(types('# Titre ==mis en valeur==\n\n**gras** et ==surligné==', true), ['hl:yellow', 'hl:yellow']);
  assert.deepStrictEqual(types('# Titre ==mis en valeur=='), ['hl:yellow'], 'sans Markdown, « # Titre … » est une ligne ordinaire : la paire est quand même trouvée');
});

test('listMarks : cohérent avec ce que buildDocument peint (500 documents aléatoires)', () => {
  const r = prng.makeRng('fuzz-list');
  const words = ['le', 'la', 'Révolution', 'été', '1760', '!', 'x'.repeat(30)];
  const opens = [['==', '=='], ['==pink:', '=='], ['==blue:', '=='], ['++', '++'], ['++double:', '++'], ['~~', '~~'], ['{{', '}}'], ['[[', ']]']];
  for (let n = 0; n < 500; n++) {
    let t = '';
    for (let i = 0, L = 3 + r.int(40); i < L; i++) {
      const w = words[r.int(words.length)];
      if (r.chance(0.2)) { const [o, c] = opens[r.int(opens.length)]; t += o + w + (r.chance(0.85) ? ' ' + words[r.int(words.length)] + c : ''); } else t += w;
      t += r.chance(0.1) ? '\n' : ' ';
    }
    const doc = layout.buildDocument(t, cfg(S, { marks: true }));
    const bandColors = new Set(doc.pages.flatMap((p) => (p.hl || []).map((b) => b.color)));
    const decorTypes = new Set(doc.pages.flatMap((p) => p.decor.filter((d) => d.word.mark).map((d) => d.word.mark)));
    const listed = layout.listMarks(t);
    assert.deepStrictEqual(new Set(listed.filter((m) => m.type === 'hl').map((m) => m.arg)), bandColors, 'couleurs : ' + JSON.stringify(t));
    assert.deepStrictEqual(new Set(listed.filter((m) => m.type !== 'hl').map((m) => m.type)), decorTypes, 'traits : ' + JSON.stringify(t));
  }
});

test('déterminisme : même graine ⇒ mêmes bandes et mêmes traits', () => {
  const t = 'Un ==surligné== et ++souligné++ et {{entouré}} et [[encadré]] et ~~barré~~.';
  const a = layout.buildDocument(t, cfg(S, { marks: true })), b = layout.buildDocument(t, cfg(S, { marks: true }));
  assert.strictEqual(JSON.stringify(a.pages[0].hl), JSON.stringify(b.pages[0].hl));
  const sig = (d) => d.pages[0].decor.map((x) => Array.from(x.word.strokes[0].pts.slice(0, 30)).join(','));
  assert.deepStrictEqual(sig(a), sig(b));
  const c = layout.buildDocument(t, cfg(S, { marks: true, seed: 'autre' }));
  assert.notStrictEqual(JSON.stringify(c.pages[0].hl), JSON.stringify(a.pages[0].hl), 'une autre graine donne une autre main');
});

test('traits à main levée : formes attendues, finis, entouré = boucle qui dépasse son point de départ', () => {
  const W = synth.createWriter(S, 'm');
  const finite = (w) => w.strokes.every((s) => Array.from(s.pts).every(Number.isFinite));
  const ul = synth.synthMark(W, 'ul', undefined, 8, 'a'), dbl = synth.synthMark(W, 'ul', 'double', 8, 'b'), wav = synth.synthMark(W, 'ul', 'wavy', 8, 'c');
  assert.strictEqual(ul.strokes.length, 1); assert.strictEqual(dbl.strokes.length, 2); assert.strictEqual(wav.strokes.length, 1);
  const st = synth.synthMark(W, 'st', undefined, 8, 'd');
  const mid = (w) => { const p = w.strokes[0].pts; let s = 0; for (let i = 1; i < p.length; i += 3) s += p[i]; return s / (p.length / 3); };
  assert.ok(mid(ul) < 0 && mid(st) > 0.2 && mid(st) < 0.7, 'souligné sous la ligne de base ; barré au milieu de la hauteur de x');
  const ci = synth.synthMark(W, 'ci', undefined, 10, 'e'), bx = synth.synthMark(W, 'bx', undefined, 10, 'f');
  for (const w of [ul, dbl, wav, st, ci, bx]) assert.ok(finite(w) && w.strokes.length >= 1 && w.strokes.every((k) => k.pts.length >= 9));
  const p = ci.strokes[0].pts, n = p.length / 3;
  const xs = Array.from({ length: n }, (_, i) => p[i * 3]), ys = Array.from({ length: n }, (_, i) => p[i * 3 + 1]);
  assert.ok(Math.max(...xs) - Math.min(...xs) > 10 && Math.max(...ys) - Math.min(...ys) > 2, 'enveloppe le passage');
  // un vrai geste ne se referme jamais exactement : la fin n'est pas le début, mais elle repasse sur le début du tracé
  const ex = p[(n - 1) * 3], ey = p[(n - 1) * 3 + 1];
  let near = Infinity;
  for (let i = 0; i < Math.floor(n * 0.3); i++) near = Math.min(near, Math.hypot(p[i * 3] - ex, p[i * 3 + 1] - ey));
  assert.ok(near < 0.9, 'la fin repasse sur le début du tracé (distance ' + near.toFixed(2) + ')');
  assert.ok(Math.hypot(p[0] - ex, p[1] - ey) > 0.05, 'mais ne se referme pas exactement');
  const bs = bx.strokes[0].pts, bys = Array.from({ length: bs.length / 3 }, (_, i) => bs[i * 3 + 1]);
  assert.ok(Math.max(...bys) > 2 && Math.min(...bys) < -0.9, 'le cadre dépasse les hampes et les jambages');
  const bxs = Array.from({ length: bs.length / 3 }, (_, i) => bs[i * 3]);
  assert.ok(Math.min(...bxs) < -0.3 && Math.min(...bxs) > -0.85 && Math.max(...bxs) > 10.3 && Math.max(...bxs) < 10.85, 'marge latérale du cadre : ni collée au texte, ni démesurée');
  assert.deepStrictEqual(Array.from(synth.synthMark(W, 'ci', undefined, 10, 'e').strokes[0].pts), Array.from(ci.strokes[0].pts), 'déterministe');
});

test('surligneur : multiplicatif, translucide, une couleur connue par défaut', () => {
  const calls = { fills: [], strokes: [], ops: [] };
  const ctx = {
    save() {}, restore() {}, translate() {}, rotate() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, ellipse() {},
    fill() { calls.fills.push(this.fillStyle); }, stroke() { calls.strokes.push(this.strokeStyle); },
    set globalCompositeOperation(v) { calls.ops.push(v); },
  };
  marker.drawHighlights(ctx, [{ color: 'pink', x: 20, y: 30, w: 40, ang: 0.01, xh: 3.2 }, { color: 'inconnue', x: 20, y: 50, w: 30, ang: 0, xh: 3.2 }], { pxPerMm: 8, rng: prng.makeRng('h') });
  assert.ok(calls.ops.includes('multiply'));
  assert.ok(calls.fills.length >= 2);
  for (const f of calls.fills.concat(calls.strokes)) { const a = Number(/,([\d.]+)\)$/.exec(f)[1]); assert.ok(a > 0 && a < 0.7, f); }
  assert.ok(calls.fills.some((f) => f.startsWith('rgba(255,105,185')), 'rose');
  assert.ok(calls.fills.some((f) => f.startsWith('rgba(255,232,20')), 'couleur inconnue → jaune');
  assert.deepStrictEqual(Object.keys(marker.COLORS), ['yellow', 'pink', 'green', 'blue', 'orange']);
});
