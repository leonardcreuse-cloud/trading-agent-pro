#!/usr/bin/env node
'use strict';
/**
 * Rend du texte (ou un fichier) en PNG avec le moteur, dans Node, pour contrôler un tracé à l'œil pendant le développement.
 *   node tools/render-sample.js sortie.png "texte" [--style semi] [--paper ruled] [--pen ballpoint] [--ink bleu] [--dpi 110] [--page 0] [--seed s]
 *                                                  [--marks] [--math] [--tables] [--format a4|a5|letter] [--margins narrow|normal|wide] [--align left|center|right] [--numbers] [--markdown] [--mode scan|photo] [--desk wood|white|dark] [--quality 84] [--imperfections 0-3] [--header '{"nom":"…"}'] [--file chemin.txt] [--crop x,y,w,h (fractions)]
 * Utilise @napi-rs/canvas de web/node_modules (installé avec l'application web : `cd web && npm ci`).
 */
const path = require('node:path');
const fs = require('node:fs');
const webRequire = require('node:module').createRequire(path.join(__dirname, '..', 'web', 'package.json'));
const { createCanvas, ImageData, loadImage } = webRequire('@napi-rs/canvas');

const g = globalThis;
g.ImageData = g.ImageData || ImageData;
g.OffscreenCanvas = g.OffscreenCanvas || class { constructor(w, h) { return createCanvas(w, h); } };
g.createImageBitmap = g.createImageBitmap || (async (blob) => loadImage(Buffer.from(await blob.arrayBuffer())));
const proto = Object.getPrototypeOf(createCanvas(1, 1));
if (!proto.toBlob) proto.toBlob = function (cb, type = 'image/png', q) { this.encode(String(type).split('/')[1] || 'png', q == null ? undefined : Math.round(q * 100)).then((b) => cb(new Blob([new Uint8Array(b)], { type })), () => cb(null)); };

g.HW = g.HW || {};
for (const m of ['prng', 'glyphs', 'styles', 'synth', 'math', 'table', 'ink', 'marker', 'papers', 'layout', 'paper', 'photo', 'render']) {
  const f = path.join(__dirname, '..', 'js', m + '.js');
  if (fs.existsSync(f)) require(f);
}
const HW = g.HW;

const args = process.argv.slice(2);
const out = args.shift();
const opts = {};
let text = '';
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a.startsWith('--')) {
    const k = a.slice(2);
    if (['marks', 'math', 'tables', 'numbers', 'markdown'].includes(k)) opts[k] = true; else opts[k] = args[++i];
  } else text += (text ? ' ' : '') + a;
}
if (opts.file) text = fs.readFileSync(opts.file, 'utf8');
if (!out || !text) { console.error('usage : node tools/render-sample.js sortie.png "texte" [options]'); process.exit(2); }

(async () => {
  const paper = HW.papers.withFormat(HW.papers.PAPERS[opts.paper || 'ruled'], opts.format, opts.margins);
  const S = HW.styles.resolve(opts.style || 'semi', {});
  const doc = HW.layout.buildDocument(text, { paper, S, seed: opts.seed || 'sample', paragraphMode: 'both', keepBreaks: true, markdown: !!opts.markdown, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: !!opts.numbers, header: opts.header ? JSON.parse(opts.header) : {}, align: opts.align || 'left', imperfections: Number(opts.imperfections || 0), cache: new Map(), marks: !!opts.marks, math: !!opts.math, tables: !!opts.tables });
  const dpi = Number(opts.dpi || 110);
  const cv = await HW.render.renderPage(doc, Number(opts.page || 0), { pxPerMm: dpi / 25.4, inkColor: opts.ink || 'bleu', pen: opts.pen || 'ballpoint', seed: opts.seed || 'sample', age: 0, mode: opts.mode || 'scan', strength: Number(opts.strength || 0.7), desk: opts.desk || 'wood', lid: 'white', showThrough: 0.4, manip: 0.3 });
  let outCv = cv;
  if (opts.crop) {
    const [x, y, w, h] = opts.crop.split(',').map(Number);
    const sx = Math.round(x * cv.width), sy = Math.round(y * cv.height), sw = Math.round(w * cv.width), sh = Math.round(h * cv.height);
    outCv = createCanvas(sw, sh);
    outCv.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
  }
  fs.writeFileSync(out, /\.jpe?g$/i.test(out) ? await outCv.encode('jpeg', Number(opts.quality || 84)) : await outCv.encode('png'));
  console.log(`${out} — ${doc.pages.length} page(s), intégrité ${doc.integrity.ok ? 'ok' : 'ÉCHEC ' + JSON.stringify(doc.integrity)}, repli : ${doc.fallback.join('') || 'aucun'}`);
})().catch((e) => { console.error(e); process.exit(1); });
