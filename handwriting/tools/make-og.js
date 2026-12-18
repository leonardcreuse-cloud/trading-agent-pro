#!/usr/bin/env node
'use strict';
/**
 * Génère les images de partage (Open Graph, 1200×630) du site : web/public/og-en.jpg et og-fr.jpg.
 * Le texte vedette est ÉCRIT PAR LE MOTEUR (c'est le produit) ; la légende est composée avec les polices du système.
 * Usage : node tools/make-og.js   (nécessite `cd web && npm ci`)
 */
const path = require('node:path');
const fs = require('node:fs');
const webRequire = require('node:module').createRequire(path.join(__dirname, '..', 'web', 'package.json'));
const { createCanvas, ImageData, loadImage, GlobalFonts } = webRequire('@napi-rs/canvas');
const g = globalThis;
g.ImageData = g.ImageData || ImageData;
g.OffscreenCanvas = g.OffscreenCanvas || class { constructor(w, h) { return createCanvas(w, h); } };
g.createImageBitmap = g.createImageBitmap || (async (blob) => loadImage(Buffer.from(await blob.arrayBuffer())));
const proto = Object.getPrototypeOf(createCanvas(1, 1));
if (!proto.toBlob) proto.toBlob = function (cb, type = 'image/png', q) { this.encode(String(type).split('/')[1] || 'png', q == null ? undefined : Math.round(q * 100)).then((b) => cb(new Blob([new Uint8Array(b)], { type })), () => cb(null)); };
g.HW = g.HW || {};
for (const m of ['prng', 'glyphs', 'styles', 'synth', 'math', 'table', 'ink', 'marker', 'papers', 'layout', 'paper', 'photo', 'render']) require(path.join(__dirname, '..', 'js', m + '.js'));
const HW = g.HW;

const TAG = { en: 'Text turned into handwriting', fr: 'Du texte transformé en écriture manuscrite' };
const SUB = { en: 'Real pens · real paper · formulas · tables', fr: 'Vrais stylos · vrai papier · formules · tableaux' };

/** Une page blanche (papier du moteur) où « Calamo » est écrit en grand ; elle sert de fond à toute l'image. */
async function brandPage(word, seed, pxPerMm) {
  const doc = HW.layout.buildDocument(word, { paper: HW.papers.PAPERS.blank, S: HW.styles.resolve('semi', { size: 1.55 * 3 }), seed, paragraphMode: 'skip', keepBreaks: true, markdown: false, detectTitles: false, underlineTitles: false, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map() });
  return HW.render.renderPage(doc, 0, { pxPerMm, inkColor: 'bleu', seed, age: 0, mode: 'scan', strength: 0.7, desk: 'wood', lid: 'white', showThrough: 0.4, manip: 0.3 });
}

function wrap(ctx, text, maxW) {
  const lines = []; let cur = '';
  for (const w of text.split(' ')) { const t = cur ? cur + ' ' + w : w; if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w; } else cur = t; }
  if (cur) lines.push(cur);
  return lines;
}

(async () => {
  const W = 1200, H = 630;
  for (const lang of ['en', 'fr']) {
    const cv = createCanvas(W, H), ctx = cv.getContext('2d');
    const page = await brandPage('Calamo', 'og', W / 210);
    const cropH = Math.round(H);                       // le haut de la page, là où le mot est écrit
    ctx.drawImage(page, 0, 40, page.width, cropH, 0, 0, W, H);
    // l'exemple d'accueil, à droite, légèrement penché, avec ombre
    const sample = await loadImage(fs.readFileSync(path.join(__dirname, '..', 'web', 'public', 'samples', `hero-${lang}.jpg`)));
    const sw = 430, sh = Math.round(sw * sample.height / sample.width);
    ctx.save(); ctx.translate(940, 395); ctx.rotate(-0.05);
    ctx.shadowColor = 'rgba(20,20,30,0.3)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 14;
    ctx.fillStyle = '#fff'; ctx.fillRect(-sw / 2, -sh / 2, sw, sh);
    ctx.shadowColor = 'transparent'; ctx.drawImage(sample, -sw / 2, -sh / 2, sw, sh);
    ctx.restore();
    // légende typographique, alignée sur la marge gauche de la page
    ctx.fillStyle = '#1c1c1e'; ctx.font = '600 38px serif';
    wrap(ctx, TAG[lang], 470).forEach((l, i) => ctx.fillText(l, 126, 400 + i * 46));
    ctx.fillStyle = '#6b6a66'; ctx.font = '23px sans-serif';
    wrap(ctx, SUB[lang], 470).forEach((l, i) => ctx.fillText(l, 126, 520 + i * 30));
    fs.writeFileSync(path.join(__dirname, '..', 'web', 'public', `og-${lang}.jpg`), await cv.encode('jpeg', 86));
    console.log('og-' + lang + '.jpg');
  }
})().catch((e) => { console.error(e); process.exit(1); });
