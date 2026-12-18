'use strict';
// « Mon écriture » — traitement d'image pur : amincissement, graphe de squelette, traits, validation des jeux de glyphes.
const test = require('node:test');
const assert = require('node:assert');
require('../js/prng.js');
require('../js/glyphs.js');
require('../js/styles.js');
require('../js/synth.js');
const V = require('../js/vectorize.js');
const capture = require('../js/capture.js');

const W = 120, H = 120;

/** Masque épais (disques le long de polylignes) → squelette → traits lissés, comme dans la chaîne réelle. */
function pipeline(polys, pen = 3.5) {
  const mask = V.rasterize(polys, pen, W, H);
  const sk = V.thin(mask, W, H);
  const dt = V.distance(mask, W, H), dv = [];
  for (let i = 0; i < sk.length; i++) if (sk[i]) dv.push(dt[i]);
  const w = 2 * V.percentile(dv, 0.5);
  const strokes = V.trace(sk, W, H, { spur: 1.0 * w + 1, tang: 1.5 * w + 3, merge: 1.6 * w + 2 })
    .map((s) => ({ closed: s.closed, pts: V.rdp(V.smooth(s.pts, 7, s.closed), 0.9) }));
  return { mask, strokes, w };
}
const bbox = (pts) => { const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); return { w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; };
const iou = (a, b) => { let i = 0, u = 0; for (let k = 0; k < a.length; k++) { if (a[k] && b[k]) i++; if (a[k] || b[k]) u++; } return i / Math.max(1, u); };

test('anneau fermé : un seul trait fermé, fidèle au masque', () => {
  const ring = []; for (let a = 0; a <= 360; a += 6) ring.push([60 + 30 * Math.cos((a * Math.PI) / 180), 60 + 30 * Math.sin((a * Math.PI) / 180)]);
  const { mask, strokes, w } = pipeline([ring]);
  assert.strictEqual(strokes.length, 1, 'un anneau = un trait');
  assert.ok(strokes[0].closed, 'le trait est fermé');
  const ras = V.rasterize(strokes.map((s) => s.pts), w / 2, W, H);
  assert.ok(iou(mask, ras) > 0.8, 'fidélité > 0,8, obtenu ' + iou(mask, ras).toFixed(2));
});

test('croix « + » : deux barres droites (les bras opposés se prolongent), même petite et de travers', () => {
  for (const [name, hor, ver] of [
    ['nette', [[30, 60], [90, 60]], [[60, 30], [60, 90]]],
    ['petite', [[48, 62], [72, 62]], [[60, 49], [60, 75]]],
    ['décalée', [[30, 62], [90, 58]], [[57, 30], [63, 90]]],
  ]) {
    const { strokes } = pipeline([hor, ver]);
    assert.strictEqual(strokes.length, 2, name + ' : 2 traits, obtenu ' + strokes.length);
    const dims = strokes.map((s) => bbox(s.pts)).sort((a, b) => b.w - a.w);
    assert.ok(dims[0].h < 0.35 * dims[0].w, name + ' : une barre horizontale');
    assert.ok(dims[1].w < 0.35 * dims[1].h, name + ' : une barre verticale');
  }
});

// Masque réel (photo d'une feuille remplie, case « + ») : le centre est en escalier — la barre horizontale change de rangée
// d'un pixel au croisement. Deux pixels voisins y ont chacun 3 voisins mais seulement 2 composantes : ils doivent compter
// comme une jonction, sinon le parcours bifurque et rend deux « L » au lieu de deux barres.
const PLUS_REEL = [
  '                #           ',
  '               ####         ',
  '              #####         ',
  '              #####         ',
  '              #####         ',
  '              #####         ',
  '             ######         ',
  '             ######         ',
  '             ######         ',
  '             #######        ',
  '            #########       ',
  '        ##################  ',
  '  ######################### ',
  ' ########################## ',
  ' ########################## ',
  ' ########################## ',
  '  #####################     ',
  '   #################        ',
  '           ########         ',
  '            #######         ',
  '            #######         ',
  '            #######         ',
  '            #######         ',
  '           ########         ',
  '           ########         ',
  '           ########         ',
  '           ########         ',
  '           ########         ',
  '            #######         ',
  '            ######          '
];
test('croix issue d\u2019une vraie photo (centre en escalier) : deux barres, pas deux « L »', () => {
  const w = 60, h = 60, mask = new Uint8Array(w * h);
  PLUS_REEL.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === '#') mask[(y + 15) * w + x + 15] = 1; });
  const sk = V.thin(mask, w, h), dt = V.distance(mask, w, h), dv = [];
  for (let i = 0; i < sk.length; i++) if (sk[i]) dv.push(dt[i]);
  const wpx = 2 * V.percentile(dv, 0.5);
  const strokes = V.trace(sk, w, h, { spur: wpx + 1, tang: 1.5 * wpx + 3, merge: 1.6 * wpx + 2 }).map((s) => V.rdp(V.smooth(s.pts, 5, s.closed), 0.9));
  assert.strictEqual(strokes.length, 2, '2 traits, obtenu ' + strokes.length);
  const dims = strokes.map(bbox).sort((a, b) => b.w - a.w);
  assert.ok(dims[0].h < 0.3 * dims[0].w, 'barre horizontale (h ' + dims[0].h.toFixed(1) + ', w ' + dims[0].w.toFixed(1) + ')');
  assert.ok(dims[1].w < 0.3 * dims[1].h, 'barre verticale (w ' + dims[1].w.toFixed(1) + ', h ' + dims[1].h.toFixed(1) + ')');
});

test('croix « x » : deux diagonales ; « T » : barre traversante + tige', () => {
  const x = pipeline([[[30, 30], [90, 90]], [[90, 30], [30, 90]]]);
  assert.strictEqual(x.strokes.length, 2);
  for (const s of x.strokes) { const b = bbox(s.pts); assert.ok(b.w > 40 && b.h > 40, 'chaque diagonale traverse la croix'); }
  const t = pipeline([[[30, 30], [90, 30]], [[60, 30], [60, 95]]]);
  assert.strictEqual(t.strokes.length, 2, 'T : barre + tige');
});

test('parasite : une petite excroissance accrochée à un trait est élaguée', () => {
  const { strokes } = pipeline([[[20, 60], [100, 60]], [[60, 60], [62, 53]]], 3.5);
  assert.strictEqual(strokes.length, 1, 'le parasite ne crée pas de trait');
  assert.ok(bbox(strokes[0].pts).w > 70);
});

test('entrées dégénérées : squelette vide, pixel isolé', () => {
  assert.deepStrictEqual(V.trace(new Uint8Array(W * H), W, H), []);
  const one = new Uint8Array(W * H); one[60 * W + 60] = 1;
  assert.doesNotThrow(() => V.trace(one, W, H));
});

test('extendEnds prolonge les deux bouts le long de leur direction', () => {
  const p = V.extendEnds([[0, 0], [10, 0], [20, 0]], 2, 8);
  assert.ok(Math.abs(p[0][0] + 2) < 1e-9 && Math.abs(p[2][0] - 22) < 1e-9);
  assert.deepStrictEqual(V.extendEnds([[5, 5]], 3, 8), [[5, 5]]);
});

// ---------------------------------------------------------------- validation des jeux de glyphes
const good = { a: [{ w: 0.7, s: [{ p: [[0.1, 0.2], [0.5, 0.9]] }] }], i: [{ w: 0.4, s: [{ p: [[0.1, 0], [0.1, 0.9]] }, { p: [[0.1, 1.4]], dot: 1, late: 1 }] }] };

test('validateGlyphSet : accepte un jeu valide et ne garde que les champs connus', () => {
  const v = capture.validateGlyphSet(Object.assign({}, good, { b: [{ w: 0.6, evil: '<script>', proto: 1, s: [{ p: [[0, 0], [1, 1]], x: 9 }] }] }));
  assert.ok(v.ok, v.errors.join(';'));
  assert.deepStrictEqual(Object.keys(v.set.b[0]).sort(), ['noJoin', 's', 'w']);
  assert.deepStrictEqual(Object.keys(v.set.b[0].s[0]), ['p']);
  assert.strictEqual(v.set.b[0].noJoin, 1);
});

test('validateGlyphSet : rejette les entrées hostiles ou hors bornes', () => {
  const bad = [
    null, [], 'x', 42,
    { ab: good.a },                                           // clé de 2 caractères
    { a: [] }, { a: [good.a[0], good.a[0], good.a[0], good.a[0], good.a[0]] },   // 0 ou 5 variantes
    { a: [{ w: 99, s: [{ p: [[0, 0]] }] }] },                 // largeur
    { a: [{ w: 0.5, s: [] }] },                               // aucun trait
    { a: [{ w: 0.5, s: [{ p: [[0, NaN]] }] }] },              // NaN
    { a: [{ w: 0.5, s: [{ p: [[0, Infinity]] }] }] },
    { a: [{ w: 0.5, s: [{ p: [[999, 0]] }] }] },              // coordonnée hors bornes
    { a: [{ w: 0.5, s: [{ p: new Array(481).fill([0, 0]) }] }] },   // trop de points
    { a: [{ w: 0.5, s: [{ p: [[0, 0, 0]] }] }] },             // point à 3 coordonnées
    { a: [{ w: 0.5, s: new Array(15).fill({ p: [[0, 0]] }) }] },   // trop de traits
  ];
  for (const b of bad) assert.strictEqual(capture.validateGlyphSet(b).ok, false, JSON.stringify(b).slice(0, 60));
  const huge = {}; for (let i = 0; i < 200; i++) huge[String.fromCharCode(0x4e00 + i)] = good.a;
  assert.strictEqual(capture.validateGlyphSet(huge).ok, false, 'plus de 160 caractères');
});

test('validateGlyphSet : clés « __proto__ » / « constructor » sans effet de bord', () => {
  const v = capture.validateGlyphSet(JSON.parse('{"__proto__": [{"w":0.5,"s":[{"p":[[0,0]]}]}], "a": [{"w":0.5,"s":[{"p":[[0,0]]}]}]}'));
  assert.strictEqual({}.w, undefined, 'Object.prototype non pollué');
  assert.ok(typeof v.ok === 'boolean');
});
