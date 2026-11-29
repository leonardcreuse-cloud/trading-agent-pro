'use strict';
// « Mon écriture » de bout en bout, SANS canvas (tourne dans `node --test`) :
//   faux utilisateur (glyphes du moteur rasterisés dans les cases) → « photo » (rotation, perspective, lumière, bruit)
//   → extraction → jeu de glyphes → style personnalisé → mise en page (texte exact).
const test = require('node:test');
const assert = require('node:assert');
const prng = require('../js/prng.js');
const glyphs = require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
const synth = require('../js/synth.js');
const layout = require('../js/layout.js');
const sheet = require('../js/sheet.js');
const V = require('../js/vectorize.js');
const capture = require('../js/capture.js');

const PPM = 8;                                              // px/mm de la feuille source (≈ 200 dpi)

/** Feuille modèle remplie à la main par un faux utilisateur, puis « photographiée ». Renvoie une ImageData-like. */
function makePhoto(styleId, seed, opts) {
  opts = Object.assign({ rot: 0.07, light: 0.2, noise: 3, scale: 1 }, opts);
  const W = Math.round(sheet.PAGE.w * PPM), H = Math.round(sheet.PAGE.h * PPM);
  const g = new Float32Array(W * H).fill(244);
  const R = prng.makeRng('t/' + seed);
  const rect = (x0, y0, x1, y1, v) => {
    for (let y = Math.max(0, Math.round(y0 * PPM)); y < Math.min(H, Math.round(y1 * PPM)); y++) for (let x = Math.max(0, Math.round(x0 * PPM)); x < Math.min(W, Math.round(x1 * PPM)); x++) g[y * W + x] = v;
  };
  const cells = sheet.cells(), B = sheet.CELL;
  for (const c of cells) {                                    // guides très clairs + indication grise du caractère
    rect(c.x, c.y, c.x + c.w, c.y + 0.25, 214); rect(c.x, c.y + c.h - 0.25, c.x + c.w, c.y + c.h, 214);
    rect(c.x, c.y, c.x + 0.25, c.y + c.h, 214); rect(c.x + c.w - 0.25, c.y, c.x + c.w, c.y + c.h, 214);
    rect(c.x, c.y + B.base - 0.1, c.x + c.w, c.y + B.base + 0.1, 196);
    rect(c.x + 0.9, c.y + 1.0, c.x + 3.0, c.y + 3.1, 178);
  }
  for (const k of Object.keys(sheet.MARK.centers)) {          // repères ; le haut-gauche est percé
    const [cx, cy] = sheet.MARK.centers[k], h = sheet.MARK.size / 2;
    rect(cx - h, cy - h, cx + h, cy + h, 8);
    if (k === 'tl') for (let y = Math.round((cy - 2) * PPM); y < Math.round((cy + 2) * PPM); y++) for (let x = Math.round((cx - 2) * PPM); x < Math.round((cx + 2) * PPM); x++) if (Math.hypot(x / PPM - cx, y / PPM - cy) < sheet.MARK.hole) g[y * W + x] = 244;
  }
  const S = styles.resolve(styleId, {}); S.join = 0;           // lettres détachées, comme demandé sur la feuille
  const writer = synth.createWriter(S, 'u/' + seed);
  cells.forEach((c, i) => {
    const word = synth.synthWord(writer, c.ch, 'c' + i, i);
    const sc = 3.1 + R.next() * 0.5;                           // taille propre à chaque case
    const ox = c.x + c.w / 2 - (word.w * sc) / 2 + (R.next() - 0.5) * 1.6, oy = c.y + B.base + (R.next() - 0.5) * 0.5;
    const x0 = Math.floor((c.x - 1) * PPM), y0 = Math.floor((c.y - 1) * PPM), lw = Math.ceil((c.w + 2) * PPM), lh = Math.ceil((c.h + 2) * PPM);
    const polys = word.strokes.map((st) => { const p = []; for (let k = 0; k < st.pts.length; k += 3) p.push([(ox + st.pts[k] * sc) * PPM - x0, (oy - st.pts[k + 1] * sc) * PPM - y0]); return p; });
    const m = V.rasterize(polys.filter((p) => p.length > 1), 0.28 * PPM, lw, lh);
    const dots = word.strokes.filter((st) => st.dot).map((st) => [[(ox + st.pts[0] * sc) * PPM - x0, (oy - st.pts[1] * sc) * PPM - y0]]);
    const md = V.rasterize(dots.reduce((a, d) => a.concat(d.length ? [d] : []), []), 0.5 * PPM * (0.9 + 0.2 * R.next()), lw, lh);
    for (let y = 0; y < lh; y++) for (let x = 0; x < lw; x++) if ((m[y * lw + x] || md[y * lw + x]) && x0 + x >= 0 && y0 + y >= 0 && x0 + x < W && y0 + y < H) g[(y0 + y) * W + x0 + x] = 38;
  });
  // « prise de vue » : homographie (rotation + légère perspective), dégradé de lumière, bruit, fond de bureau
  const W2 = Math.round((W + 220) * opts.scale), H2 = Math.round((H + 220) * opts.scale), s = opts.scale;
  const cr = Math.cos(opts.rot), sr = Math.sin(opts.rot);
  const rot = (x, y) => [(W2 / 2 + ((x - W / 2) * cr - (y - H / 2) * sr) * s), (H2 / 2 + ((x - W / 2) * sr + (y - H / 2) * cr) * s)];
  const src = [[0, 0], [W, 0], [W, H], [0, H]];
  const dst = [[0, 0], [W, 0], [W - 40, H], [40, H - 18]].map((p) => rot(p[0], p[1]));
  const Hi = capture.solveH(dst, src);
  const data = new Uint8ClampedArray(W2 * H2 * 4);
  for (let v = 0; v < H2; v++) for (let u = 0; u < W2; u++) {
    const [x, y] = capture.applyH(Hi, u, v);
    let val = 96;
    if (x >= 0 && y >= 0 && x < W - 1 && y < H - 1) {
      const ix = x | 0, iy = y | 0, tx = x - ix, ty = y - iy;
      val = (g[iy * W + ix] * (1 - tx) + g[iy * W + ix + 1] * tx) * (1 - ty) + (g[(iy + 1) * W + ix] * (1 - tx) + g[(iy + 1) * W + ix + 1] * tx) * ty;
      val *= 1 - opts.light * (1 - u / W2);
    }
    val += R.tgauss() * opts.noise;
    const o = (v * W2 + u) * 4; data[o] = data[o + 1] = data[o + 2] = val; data[o + 3] = 255;
  }
  return { width: W2, height: H2, data };
}

const cache = {};
const extract = (style, seed, opts) => { const key = style + seed + JSON.stringify(opts || {}); return (cache[key] = cache[key] || capture.analyze(makePhoto(style, seed, opts))); };

test('feuille modèle : 187 cases, 86 caractères distincts, repères dans les marges imprimables', () => {
  const cells = sheet.cells();
  assert.strictEqual(cells.length, sheet.GRID.cols * sheet.GRID.rows);
  assert.strictEqual(new Set(cells.map((c) => c.ch)).size, 86);
  for (const c of cells) assert.ok(c.x >= 15 && c.x + c.w <= 195 && c.y >= 29 && c.y + c.h <= 279, 'case dans la zone imprimable');
  for (const [x, y] of Object.values(sheet.MARK.centers)) assert.ok(x - 3.5 >= 8 && x + 3.5 <= 202 && y - 3.5 >= 8 && y + 3.5 <= 289);
  assert.ok(cells.every((c) => !(c.ch === 'q' && c.variant > 1)), 'les 3es variantes ne concernent que les lettres fréquentes');
});

test('extraction : photo inclinée, en perspective, mal éclairée → ≥ 90 % des cases, 86 caractères', () => {
  const R = extract('script', 'a');
  assert.ok(R.ok, 'extraction : ' + JSON.stringify(R));
  assert.ok(R.stats.ok >= 168, 'cases exploitables : ' + R.stats.ok + '/187');
  // Symboles à traits courts qui se croisent (astérisque…) : au-delà de ce que l'amincissement sait démêler à cette taille.
  // Ils retombent sur le glyphe procédural du moteur et sont signalés « à refaire » à l'utilisateur.
  const HARD = ['*', '…', '%', '«', '»', '&', '@'];
  assert.ok(R.missing.length <= 2 && R.missing.every((c) => HARD.includes(c)), 'caractères absents : ' + R.missing.join(''));
  assert.ok(R.stats.xHeightMm > 2.8 && R.stats.xHeightMm < 3.9, 'hauteur de x ' + R.stats.xHeightMm);
  assert.ok(R.stats.penWidthMm > 0.45 && R.stats.penWidthMm < 0.8, 'épaisseur ' + R.stats.penWidthMm);
});

test('extraction : photo retournée (180°) = même résultat grâce au repère percé', () => {
  const R = extract('script', 'a', { rot: Math.PI + 0.05 });
  assert.ok(R.ok, JSON.stringify(R));
  assert.ok(R.stats.ok >= 168, 'cases exploitables : ' + R.stats.ok);
});

test('glyphes extraits : géométrie fidèle (o fermé de hauteur 1, l haute, i avec point, t avec barre tardive)', () => {
  const set = extract('script', 'a').glyphs;
  const o = set.o[0], ring = o.s.find((s) => s.p.length > 8);
  assert.ok(Math.hypot(ring.p[0][0] - ring.p[ring.p.length - 1][0], ring.p[0][1] - ring.p[ring.p.length - 1][1]) < 0.05, 'o fermé');
  const ys = ring.p.map((q) => q[1]);
  assert.ok(Math.max(...ys) - Math.min(...ys) > 0.85 && Math.max(...ys) - Math.min(...ys) < 1.2, 'hauteur de o ≈ 1 (hauteur de x)');
  assert.ok(Math.min(...ys) > -0.15 && Math.min(...ys) < 0.15, 'o posé sur la ligne de base');
  const l = set.l[0], ly = [].concat(...l.s.map((s) => s.p.map((q) => q[1])));
  assert.ok(Math.max(...ly) > 1.5, 'l : hampe');
  assert.ok(set.i[0].s.some((s) => s.dot && s.late), 'i : point (tracé après le mot)');
  const t = set.t[0];
  assert.ok(t.s.some((s) => s.late && s.p.length >= 2) && t.s.some((s) => !s.late), 't : tige puis barre tardive');
  for (const ch of Object.keys(set)) for (const g of set[ch]) { assert.strictEqual(g.noJoin, 1); assert.ok(g.w > 0.1 && g.w < 4); }
});

test('jeu extrait : accepté tel quel par validateGlyphSet, compact (< 100 Ko)', () => {
  const R = extract('script', 'a'), v = capture.validateGlyphSet(R.glyphs);
  assert.ok(v.ok, v.errors.join(' ; '));
  assert.ok(v.stats.bytes < 100000, v.stats.bytes + ' octets');
});

test('style personnalisé : lettres de l’utilisateur, texte exact, signature de cache légère, repli procédural', () => {
  const R = extract('script', 'a'), set = JSON.parse(JSON.stringify(R.glyphs));
  const S = styles.customStyle(set, {}, { id: 'test', penWidthMm: R.stats.penWidthMm });
  assert.ok(JSON.stringify(S).length < 3000 && !JSON.stringify(S).includes('"glyphs"'), 'le jeu ne doit pas entrer dans la signature JSON du cache');
  const G = glyphs.forStyle(S);
  assert.strictEqual(G.get('o', 0).g.w, set.o[0].w, 'variante 0 = glyphe de l’utilisateur');
  assert.strictEqual(G.get('o', 1).g.w, set.o[1 % set.o.length].w, 'variante 1');
  assert.ok(!G.get('o', 0).g.in && !G.get('o', 0).g.out, 'pas de liaison');
  delete set.q;                                                // caractère non capturé : repli sur le glyphe procédural
  const G2 = glyphs.forStyle(styles.customStyle(set, {}, { id: 'test2' }));
  assert.ok(G2.get('q', 0).g, 'repli procédural pour « q »');
  const TEXT = 'Le renard brun saute par-dessus le chien paresseux.\n\nVoici 2026 : trois idées (A, B & C) ; 7 + 8 = 15 ? « Oui ! » Œuvre, cœur, élève, où, ça.';
  const doc = layout.buildDocument(TEXT, { paper: papers.PAPERS.grid, S, seed: 'x', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map() });
  assert.ok(doc.integrity.ok, 'texte exact : ' + JSON.stringify(doc.integrity.firstDiff));
});

test('sans jeu personnalisé, les glyphes du moteur sont strictement inchangés', () => {
  const a = glyphs.forStyle(styles.resolve('semi', {})), b = glyphs.forStyle(Object.assign(styles.resolve('semi', {}), { custom: undefined }));
  for (const ch of ['a', 'e', 'o', 'M', '7', '?', 'é']) for (const v of [0, 1, 2, 3]) assert.deepStrictEqual(JSON.stringify(a.get(ch, v)), JSON.stringify(b.get(ch, v)));
});

test('photos inexploitables : refus clair, jamais de plantage', () => {
  const blank = { width: 600, height: 800, data: new Uint8ClampedArray(600 * 800 * 4).fill(255) };
  assert.strictEqual(capture.analyze(blank).ok, false);
  assert.strictEqual(capture.analyze(blank).error, 'markers');
  const tiny = { width: 10, height: 10, data: new Uint8ClampedArray(400).fill(128) };
  assert.doesNotThrow(() => capture.analyze(tiny));
  const noise = { width: 500, height: 700, data: new Uint8ClampedArray(500 * 700 * 4) };
  const r = prng.makeRng('noise'); for (let i = 0; i < noise.data.length; i++) noise.data[i] = i % 4 === 3 ? 255 : Math.floor(r.next() * 255);
  assert.strictEqual(capture.analyze(noise).ok, false);
});
