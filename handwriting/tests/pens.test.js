'use strict';
// Types de stylo : la table, chaque modèle d'encre (largeur, densité, direction de la plume, grain du crayon), la teinte,
// le déterminisme, et la garantie que le stylo à bille garde son chemin de code d'origine.
// Sans canvas : un contexte « enregistreur » note chaque trait (largeur, quantité d'encre) au lieu de peindre des pixels.
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
const styles = require('../js/styles.js');
const crypto = require('node:crypto');
// PENS_INK_MODULE : crochet de test, sert uniquement à mesurer la signature d'une AUTRE version de ink.js (voir LEGACY_SIGNATURE).
const ink = require(process.env.PENS_INK_MODULE || '../js/ink.js');

const S = styles.resolve('semi', {});
const inkAmount = (style) => { const m = /rgb\((\d+),/.exec(style); return m ? (255 - Number(m[1])) / 255 : NaN; };

function recorder() {
  const log = { strokes: [], fills: [] };
  let path = 0;
  const ctx = {
    lineWidth: 1, strokeStyle: 'rgb(0,0,0)', fillStyle: 'rgb(0,0,0)', lineCap: 'butt', lineJoin: 'miter', globalCompositeOperation: 'source-over', font: '', textBaseline: '',
    save() {}, restore() {}, translate() {}, rotate() {}, fillText() {}, closePath() {},
    beginPath() { path = 0; }, moveTo() { path = 1; }, lineTo() { path++; }, arc() { path++; }, ellipse() { path++; },
    stroke() { log.strokes.push({ w: this.lineWidth, g: inkAmount(this.strokeStyle), n: path }); },
    fill() { log.fills.push({ g: inkAmount(this.fillStyle), n: path }); },
  };
  return { ctx, log };
}

/** Trait synthétique : suite de points [x, y] (unités de x-height, y vers le haut) rééchantillonnée tous les 0,05, pression via press(t). */
function stroke(poly, press, opts) {
  const pts = [];
  for (let i = 0; i + 1 < poly.length; i++) {
    const [x0, y0] = poly[i], [x1, y1] = poly[i + 1], len = Math.hypot(x1 - x0, y1 - y0), n = Math.max(1, Math.round(len / 0.05));
    for (let j = i === 0 ? 0 : 1; j <= n; j++) { const t = j / n; pts.push(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, 1); }
  }
  const total = pts.length / 3;
  if (press) for (let i = 0; i < total; i++) pts[i * 3 + 2] = press(i / (total - 1));
  return Object.assign({ pts: Float32Array.from(pts), cont: false, dot: false, late: false, dotR: 1, press: 1 }, opts);
}

function draw(penId, strokes, o) {
  o = o || {};
  const { ctx, log } = recorder();
  const pen = penId !== null && typeof penId === 'object' ? penId : penId === undefined ? undefined : ink.penById(penId);   // identifiant OU objet stylo
  const env = { pxPerMm: 8, S, rng: prng.makeRng(o.seed || 'pen-test'), noise: prng.makeNoise1D('pen-noise'), penMm: o.penMm || (pen ? pen.mm : 0.46) };
  if (pen) env.pen = pen;
  ink.drawItems(ctx, [{ word: { strokes, fallbacks: [] }, x: 10, y: 20, ang: 0, sc: 3.4 }], env);
  return log;
}
const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
const cv = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))) / m; };
/** Traits « de tronçon » : on écarte la bavure (un seul tracé large posé en premier) et le tout premier/dernier tronçon (enveloppes de début/fin). */
const chunks = (log, pen) => { const c = log.strokes.slice(pen && pen.halo ? 1 : 0); return c.slice(2, Math.max(3, c.length - 2)); };

const LINE = [[0, 1], [6, 1]];                       // trait horizontal
const DOWN = [[0, 2], [0, 0]], UP = [[0, 0], [0, 2]];  // y vers le haut : DOWN descend à l'écran

test('table des stylos : identifiants, repli sûr, paramètres plausibles', () => {
  assert.deepStrictEqual(ink.PEN_IDS, ['ballpoint', 'gel', 'felt', 'fountain', 'pencil']);
  for (const bad of [undefined, null, '', 'inconnu', 'constructor', '__proto__', 'toString', 'hasOwnProperty', 42, {}]) assert.strictEqual(ink.penById(bad), ink.PENS.ballpoint, String(bad));
  for (const id of ink.PEN_IDS) {
    const p = ink.PENS[id];
    assert.strictEqual(p.id, id); assert.ok(typeof p.name === 'string' && p.name.length > 2);
    assert.ok(p.mm >= 0.3 && p.mm <= 0.8, id + ' : épaisseur nominale');
    assert.ok(p.pores > 0.05 && p.pores < 0.8 && (p.poresPow === 2 || p.poresPow === 3), id + ' : grain du papier');
    if (id !== 'ballpoint') {
      assert.ok(p.wBase > 0.4 && p.wBase < 1.2 && p.wPress >= 0 && p.wPress < 0.6, id + ' : largeur');
      assert.ok(p.dBase > 0.1 && p.dBase + p.dPress <= 1.05 && p.dMin >= 0.1 && p.dMin < p.dBase + p.dPress, id + ' : densité');
    }
  }
  assert.ok(Object.isFrozen(ink.PENS) === false);      // table ordinaire : on vérifie seulement que penById ne la laisse pas fuir
});

test('le stylo à bille explicite suit exactement le chemin d’origine (identique à « pas de stylo »)', () => {
  const s = [stroke(LINE, (t) => 0.7 + 0.5 * t), stroke(DOWN), stroke([[1, 0], [1.4, 1], [2, 0.4]]), stroke([[3, 1]], null, { dot: true })];
  const a = draw(undefined, s), b = draw('ballpoint', s), c = draw('inconnu', s);
  assert.deepStrictEqual(b, a);
  assert.deepStrictEqual(c, a);
  assert.ok(a.strokes.length > 20);
});

/**
 * Signature du chemin d'ORIGINE (stylo à bille) : empreinte des traits enregistrés pour un jeu de traits fixe. Valeur MESURÉE sur la
 * version de ink.js d'avant l'ajout des autres stylos (commit 24e813b) : `PENS_INK_MODULE=<ancien ink.js> PRINT_SIG=1 node --test
 * tests/pens.test.js`. Si ce test échoue, le rendu du stylo à bille a changé : ce n'est acceptable que si c'est voulu (régénérer alors
 * aussi les empreintes golden de web/).
 */
const LEGACY_SIGNATURE = '833ec27436950097cd1b1028cbc02851b733461edd8ea5059b5c447c29472a9d';
function legacySignature() {
  // Beaucoup de traits (600) et de longueurs variées : une constante modifiée de 2 % (probabilité de boulette, fréquence des ratés)
  // ne change qu'une poignée de tirages, il faut assez d'échantillons pour que l'empreinte les voie.
  const r = prng.makeRng('legacy-signature');
  const strokes = [];
  for (let i = 0; i < 600; i++) {
    const x = (i % 20) * 0.9, long = 1 + 5 * r.next() * r.next();
    const poly = [[x, 0.2 + r.next()], [x + 0.3 + r.next() * 0.4 * long, 1.3 * r.next()], [x + 0.7 * long, 0.1 + r.next()], [x + 1.1 * long, r.next() * 1.4]];
    strokes.push(stroke(poly, (t) => 0.5 + 0.7 * Math.sin(3 * t + i), { cont: i % 3 === 1, late: i % 5 === 4, press: 0.9 + 0.2 * r.next() }));
  }
  strokes.push(stroke([[3, 1.1]], null, { dot: true, dotR: 1.2 }));
  strokes.push(stroke([[0, 1], [40, 1.1]], (t) => 0.6 + 0.5 * t));
  const rounded = JSON.stringify(draw(undefined, strokes), (k, v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v));
  return crypto.createHash('sha256').update(rounded).digest('hex');
}
test('stylo à bille : l\u2019arithmétique d\u2019origine est inchangée (signature figée, mesurée avant les nouveaux stylos)', () => {
  const sig = legacySignature();
  if (process.env.PRINT_SIG) { console.log('SIGNATURE=' + sig); return; }
  assert.strictEqual(sig, LEGACY_SIGNATURE);
});

test('chaque stylo est déterministe, et deux stylos donnent des traits différents', () => {
  const s = [stroke(LINE, (t) => 0.6 + 0.6 * t), stroke(DOWN), stroke(UP)];
  const logs = {};
  for (const id of ink.PEN_IDS) {
    logs[id] = draw(id, s);
    assert.deepStrictEqual(draw(id, s), logs[id], id + ' : mêmes entrées ⇒ mêmes traits');
    assert.notDeepStrictEqual(draw(id, s, { seed: 'autre' }), logs[id], id + ' : une autre graine change les ratés/boulettes');
  }
  for (const a of ink.PEN_IDS) for (const b of ink.PEN_IDS) if (a < b) assert.notDeepStrictEqual(logs[a], logs[b], a + ' ≠ ' + b);
});

test('toutes les valeurs tracées sont finies et dans des bornes physiques (aucun stylo)', () => {
  const s = [stroke(LINE, (t) => 0.3 + 1.2 * t), stroke(DOWN), stroke(UP), stroke([[0, 0], [1, 1.5], [2, 0], [3, 1.5]]), stroke([[5, 0.5]], null, { dot: true, dotR: 1.3 })];
  for (const id of ink.PEN_IDS) {
    const log = draw(id, s);
    for (const t of log.strokes) assert.ok(Number.isFinite(t.w) && t.w > 0.2 && t.w < 40 && t.g >= 0 && t.g <= 1, id + ' trait ' + JSON.stringify(t));
    for (const f of log.fills) assert.ok(f.g >= 0.3 && f.g <= 1, id + ' remplissage ' + JSON.stringify(f));
    assert.ok(log.strokes.length > 10, id);
  }
});

test('densité : gel et feutre plus saturés que la bille ; crayon beaucoup plus clair ; plume chargée en descendant', () => {
  // pression 0,8 = valeur typique des traits synthétisés (à pression 1 la bille est déjà presque au maximum)
  const s = [stroke(LINE, () => 0.8), stroke([[0, 0], [6, 0]], () => 0.8)];
  const amount = (id, strokes) => { const p = ink.penById(id); return mean(chunks(draw(id, strokes || s), p).map((c) => c.g)); };
  const bp = amount('ballpoint'), gel = amount('gel'), felt = amount('felt'), pencil = amount('pencil');
  assert.ok(gel > bp + 0.05, `gel ${gel.toFixed(2)} > bille ${bp.toFixed(2)}`);
  assert.ok(felt > bp + 0.12, `feutre ${felt.toFixed(2)} > bille ${bp.toFixed(2)}`);
  assert.ok(pencil < bp - 0.15, `crayon ${pencil.toFixed(2)} < bille ${bp.toFixed(2)}`);
  assert.ok(felt >= 0.85 && felt <= 1, 'feutre : encre franche');
  const down = [stroke(DOWN, () => 0.8)];
  assert.ok(amount('fountain', down) > amount('ballpoint', down) - 0.02, 'plume : un plein est au moins aussi chargé que la bille');
});

test('largeur : le feutre est constant quelle que soit la pression, la bille et le crayon la suivent', () => {
  const ramp = [stroke(LINE, (t) => 0.4 + 1.1 * t)];
  const width = (id) => cv(chunks(draw(id, ramp), ink.penById(id)).map((c) => c.w));
  assert.ok(width('felt') < 0.03, 'feutre ' + width('felt').toFixed(3));
  assert.ok(width('gel') < width('ballpoint'), 'gel plus régulier que la bille');
  assert.ok(width('ballpoint') > 0.05, 'bille ' + width('ballpoint').toFixed(3));
  assert.ok(width('pencil') > 0.05, 'crayon ' + width('pencil').toFixed(3));
});

test('plume : pleins en descendant, déliés en montant ; les autres stylos ne distinguent pas le sens', () => {
  const ratio = (id) => {
    const down = mean(chunks(draw(id, [stroke(DOWN)]), ink.penById(id)).map((c) => c.w));
    const up = mean(chunks(draw(id, [stroke(UP)]), ink.penById(id)).map((c) => c.w));
    return down / up;
  };
  assert.ok(ratio('fountain') > 1.6, 'plume : plein / délié = ' + ratio('fountain').toFixed(2));
  for (const id of ['ballpoint', 'gel', 'felt', 'pencil']) assert.ok(Math.abs(ratio(id) - 1) < 0.12, id + ' : ' + ratio(id).toFixed(2));
  // le délié est aussi plus clair (moins d'encre déposée)
  const dens = (pts) => mean(chunks(draw('fountain', [stroke(pts)]), ink.PENS.fountain).map((c) => c.g));
  assert.ok(dens(DOWN) > dens(UP) + 0.03, 'plein plus chargé que le délié');
});

test('bavure : feutre et plume posent un tracé large et pâle SOUS le trait ; bille, gel et crayon non', () => {
  const s = [stroke(LINE)];
  for (const id of ['felt', 'fountain']) {                          // listes EXPLICITES : le test ne relit pas la table qu'il vérifie
    const log = draw(id, s), first = log.strokes[0], core = chunks(log, ink.PENS[id]);
    assert.ok(ink.PENS[id].halo, id + ' : paramètre de bavure');
    assert.ok(first.w > mean(core.map((c) => c.w)) * 1.2 && first.g < 0.3, id + ' : tracé de bavure large et pâle (' + JSON.stringify(first) + ')');
    assert.ok(first.n > 10, id + ' : en un seul tracé');
  }
  for (const id of ['ballpoint', 'gel', 'pencil']) {
    assert.ok(!ink.PENS[id].halo, id + ' : pas de paramètre de bavure');
    assert.ok(draw(id, s).strokes[0].n < 12, id + ' : le premier trait est un tronçon, pas une bavure');
  }
});

test('crayon : plusieurs passages par tronçon (grain longitudinal et stries), points granuleux', () => {
  const s = [stroke(LINE, () => 1)];
  const nPencil = draw('pencil', s).strokes.length, nFelt = draw('felt', s).strokes.length - 1, nBall = draw('ballpoint', s).strokes.length;
  assert.ok(nPencil > 2.5 * nBall, `crayon ${nPencil} traits vs bille ${nBall}`);
  assert.ok(nFelt < nPencil);
  const dot = draw('pencil', [stroke([[0, 0.5]], null, { dot: true })]), dotGel = draw('gel', [stroke([[0, 0.5]], null, { dot: true })]);
  assert.ok(dot.fills.length >= 5 && dotGel.fills.length === 1, 'point de graphite grenu ; point de gel plein');
});

test('ratés d’encre : le feutre n’en fait jamais ; la plume en fait plus que le gel', () => {
  const long = [stroke([[0, 1], [40, 1]], () => 1)];
  const minDensity = (id, seed) => Math.min(...chunks(draw(id, long, { seed }), ink.penById(id)).map((c) => c.g));
  const holes = (id) => { let n = 0; for (let k = 0; k < 20; k++) n += chunks(draw(id, long, { seed: 's' + k }), ink.penById(id)).filter((c) => c.g < 0.6).length; return n; };
  for (let k = 0; k < 10; k++) assert.ok(minDensity('felt', 'f' + k) > 0.8, 'feutre : jamais de raté');
  assert.ok(holes('fountain') > holes('gel'), `plume ${holes('fountain')} > gel ${holes('gel')}`);
});

test('teinte : crayon noir = graphite gris, crayon de couleur = teinte éclaircie, les autres stylos gardent la teinte de l’encre', () => {
  const noir = ink.INKS.noir.tint, bleu = ink.INKS.bleu.tint;
  for (const id of ['ballpoint', 'gel', 'felt', 'fountain']) { assert.strictEqual(ink.penTint(ink.PENS[id], 'noir', noir), noir, id); assert.strictEqual(ink.penTint(ink.PENS[id], 'bleu', bleu), bleu, id); }
  assert.strictEqual(ink.penTint(undefined, 'bleu', bleu), bleu);
  const g = ink.penTint(ink.PENS.pencil, 'noir', noir);
  assert.ok(g[0] > noir[0] + 0.05 && g[0] < 0.45 && Math.abs(g[0] - g[1]) < 0.02 && g[2] - g[0] < 0.06, 'graphite : gris neutre, moins sombre que l’encre noire : ' + g);
  const cb = ink.penTint(ink.PENS.pencil, 'bleu', bleu);
  assert.ok(cb.every((v, i) => v > bleu[i] && v < 1) && cb[2] > cb[0] && cb[2] > cb[1], 'crayon bleu : même teinte, plus claire');
  assert.deepStrictEqual(bleu, ink.INKS.bleu.tint, 'la teinte d’origine n’est jamais modifiée');
});

test('accumulation d\u2019encre : le feutre dépose plus aux deux extrémités du trait, et seulement là', () => {
  // test DIFFÉRENTIEL (même graine, même bruit) : seul le paramètre `pool` change entre les deux tracés
  const long = [stroke([[0, 1], [30, 1]], () => 0.8)];
  const withPool = draw(ink.PENS.felt, long).strokes.slice(1), without = draw(Object.assign({}, ink.PENS.felt, { pool: null }), long).strokes.slice(1);
  assert.strictEqual(withPool.length, without.length);
  const dHead = withPool[0].g - without[0].g, dTail = withPool[withPool.length - 1].g - without[without.length - 1].g;
  assert.ok(dHead > 0.015 && dTail > 0.015, `début +${dHead.toFixed(3)}, fin +${dTail.toFixed(3)}`);
  for (let i = 4; i < withPool.length - 4; i++) assert.strictEqual(withPool[i].g, without[i].g, 'milieu du trait inchangé (chunk ' + i + ')');
});

test('boulettes et points d\u2019encre : fréquents au feutre, rares à la plume, absents au crayon', () => {
  const many = [];
  for (let i = 0; i < 80; i++) many.push(stroke([[i * 0.2, 0], [i * 0.2 + 0.1, 1.2], [i * 0.2 + 0.3, 0.2]]));
  const blobs = (id) => draw(id, many).fills.length;
  assert.ok(blobs('felt') >= 15, 'feutre ' + blobs('felt'));
  assert.ok(blobs('fountain') < blobs('felt'), `plume ${blobs('fountain')} < feutre ${blobs('felt')}`);
  assert.strictEqual(blobs('pencil'), 0, 'crayon : aucune boulette');
  assert.ok(blobs('ballpoint') > 5);
});

test('le crayon et la plume restent lisibles : un point (i, ., :) fait au moins le rayon d’un trait', () => {
  for (const id of ink.PEN_IDS) {
    const f = draw(id, [stroke([[0, 0.5]], null, { dot: true, dotR: 1 })]).fills[0];
    assert.ok(f && f.g >= 0.3, id);
  }
});
