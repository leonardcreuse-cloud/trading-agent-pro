'use strict';
// Compléments latins : å ø ß ł ą ę ż ğ ı ¿ ¡ … sont dessinés (pas de repli), finis, et le texte reste exact.
const test = require('node:test');
const assert = require('node:assert');
require('../js/prng.js');
const glyphs = require('../js/glyphs.js');
const styles = require('../js/styles.js');
const papers = require('../js/papers.js');
require('../js/synth.js'); require('../js/ink.js');
const layout = require('../js/layout.js');

const NEW = 'åÅøØßẞłŁąĄęĘżŻźŹğĞıİ¿¡őŐűŰāēīōūĀĒĪŌŪăĂŭŬůŮșȘțȚėĖįųčšžřěďťňľĺŕ';

test('les caractères latins complémentaires sont dessinés, pas remplacés', () => {
  const missing = [...NEW].filter((ch) => !glyphs.supports(ch));
  assert.deepStrictEqual(missing, []);
});

test('chaque glyphe complémentaire : traits finis, bornés, dans tous les styles', () => {
  for (const st of styles.STYLES) {
    const G = glyphs.forStyle(styles.resolve(st.id, {}));
    for (const ch of NEW) {
      for (let v = 0; v < G.nVariants; v++) {
        const g = G.get(ch, v);
        assert.ok(g.g && !g.fallback, `${st.id} ${ch}`);
        assert.ok(Number.isFinite(g.g.w) && g.g.w > 0.2 && g.g.w < 2.5, `${st.id} ${ch} largeur ${g.g.w}`);
        assert.ok(g.g.s.length >= 1);
        for (const t of g.g.s) for (const [x, y] of t.p) assert.ok(Number.isFinite(x) && Number.isFinite(y) && x > -1 && x < 3 && y > -1.5 && y < 3.6, `${st.id} ${ch} point ${x},${y}`);
      }
    }
  }
});

test('les formes se distinguent : ø≠o, ł≠l, ı sans point, ¿ retourné par rapport à ?', () => {
  const G = glyphs.forStyle(styles.resolve('semi', {}));
  const strokes = (ch) => G.get(ch, 0).g.s;
  assert.ok(strokes('ø').length === strokes('o').length + 1, 'ø = o + barre');
  assert.ok(strokes('ł').length === strokes('l').length + 1, 'ł = l + barre');
  assert.ok(strokes('ı').every((t) => !t.dot) && strokes('i').some((t) => t.dot), 'ı : le point disparaît');
  assert.ok(strokes('ß').length === 1);
  const q = G.get('?', 0).g, iq = G.get('¿', 0).g;
  const dotY = (g) => g.s.filter((t) => t.dot)[0].p[0][1];
  assert.ok(dotY(q) < 0.3 && dotY(iq) > 1.5, 'point en bas pour ?, en haut pour ¿');
  const ring = G.get('å', 0).g, plain = G.get('a', 0).g;
  assert.strictEqual(ring.s.length, plain.s.length + 1);
});

test('texte exact : un texte multilingue garde tous ses mots (6 papiers × 12 styles)', () => {
  const T = 'Łukasz et Søren mangent à Größe-Straße ; ¿Qué tal? ¡Hola! Ağrı İstanbul çok güzel, żółć ślązak ęą, Ångström, Dvořák, Őrség, Ćiro, Săpânța, Ș.';
  for (const st of styles.STYLES) for (const pid of Object.keys(papers.PAPERS)) {
    const d = layout.buildDocument(T, { paper: papers.PAPERS[pid], S: styles.resolve(st.id, {}), seed: 'l', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: false, underlineTitles: false, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map() });
    assert.ok(d.integrity.ok, `${st.id}/${pid}`);
  }
});
