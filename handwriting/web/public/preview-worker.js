/* Worker d'aperçu : exécute le moteur d'écriture DANS le navigateur (aucun envoi du texte au serveur, aucun quota).
 * Le moteur est chargé depuis /engine/ (copie générée par `npm run sync-engine`, version dans manifest.json).
 *
 * Messages :
 *   { type: 'meta' }                                          → { meta: { styles, papers }, version }
 *   { type: 'render', id, key, req, page, crop?, allow? }     → { pages, page, integrity, tokens, unsupported, math, locked, bitmap }
 *     req   : demande de conversion (voir src/lib/converter/policy.ts) + { watermark }
 *     crop  : { x, y, w, h } en FRACTIONS de la page : ne renvoie que cette zone (vignettes, galeries)
 *     allow : { kinds, colors } annotations autorisées par l'offre
 * La mise en page d'une même demande est mise en cache : afficher la page 1 puis les vignettes des autres pages ne la recalcule pas. */
'use strict';
let ready = null;
let version = '';
const words = new Map();      // cache de mots du moteur (par signature de style et de graine, géré par buildDocument)
const docs = new Map();       // mises en page récentes

function init() {
  ready ??= (async () => {
    const res = await fetch('/engine/manifest.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('manifeste du moteur introuvable');
    const m = await res.json();
    version = m.version;
    importScripts(...m.files.map((f) => '/engine/' + f.name + '?v=' + m.version));
    const HW = self.HW;
    return {
      styles: HW.styles.STYLES.map((s) => ({ id: s.id, name: s.name, sub: s.sub })),
      papers: Object.values(HW.papers.PAPERS).map((p) => ({ id: p.id, name: p.name, short: p.short })),
    };
  })();
  return ready;
}

/** Tout ce qui influence la MISE EN PAGE (pas la résolution, ni la page affichée, ni le rendu photo/scan). */
function layoutKey(req, marks) {
  return JSON.stringify([req.text, req.style, req.paper, req.format, req.margins, req.align, req.header, !!req.pageNumbers, req.imperfections | 0, !!req.markdown, marks, req.settings || {}, req.seed || 'preview']);
}

function layout(HW, req, marks) {
  const k = layoutKey(req, marks);
  let doc = docs.get(k);
  if (!doc) {
    const S = HW.styles.resolve(req.style, req.settings || {});
    const paper = HW.papers.withFormat(HW.papers.PAPERS[req.paper], req.format, req.margins);
    doc = HW.layout.buildDocument(req.text, {
      paper, S, seed: req.seed || 'preview', paragraphMode: 'both', keepBreaks: true, markdown: !!req.markdown,
      detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: !!req.pageNumbers, header: req.header || {}, cache: words, marks, math: true, tables: true, align: req.align === 'center' || req.align === 'right' ? req.align : 'left', imperfections: req.imperfections | 0,
    });
    docs.set(k, doc);
    if (docs.size > 4) docs.delete(docs.keys().next().value);
  }
  return doc;
}

self.onmessage = async (e) => {
  const { id, type } = e.data;
  try {
    const meta = await init();
    if (type === 'meta') { self.postMessage({ id, type: 'meta', meta, version }); return; }
    const { req, page, key, allow, crop } = e.data, HW = self.HW;
    // droits : une annotation que l'offre n'accorde pas n'est PAS interprétée (le marqueur reste du texte) et est signalée
    const used = req.marks ? HW.layout.listMarks(req.text, { markdown: !!req.markdown, math: true }) : [];
    const locked = allow ? used.filter((m) => !allow.kinds.includes(m.type) || (m.type === 'hl' && m.arg && !allow.colors.includes(m.arg))) : [];
    const marks = !!req.marks && locked.length === 0;
    const doc = layout(HW, req, marks);
    const idx = Math.min(Math.max(0, page | 0), doc.pages.length - 1);
    let cv = await HW.render.renderPage(doc, idx, {
      pxPerMm: req.dpi / 25.4, inkColor: req.ink, pen: req.pen, seed: req.seed || 'preview', age: 0, mode: req.mode, strength: req.photoStrength == null ? 0.7 : req.photoStrength, desk: req.scene === 'white' || req.scene === 'dark' ? req.scene : 'wood', lid: 'white',
      showThrough: 0.4, manip: req.photoManip == null ? 0.3 : req.photoManip, watermark: req.watermark || false, yield: false,
    });
    if (crop) {
      const sx = Math.round(crop.x * cv.width), sy = Math.round(crop.y * cv.height), sw = Math.max(1, Math.round(crop.w * cv.width)), sh = Math.max(1, Math.round(crop.h * cv.height));
      const out = new OffscreenCanvas(sw, sh);
      out.getContext('2d').drawImage(cv, sx, sy, sw, sh, 0, 0, sw, sh);
      cv = out;
    }
    const unsupported = [...new Set([...req.text].filter((ch) => !/\s/.test(ch) && !HW.glyphs.supports(ch)))].slice(0, 30);
    const bitmap = cv.transferToImageBitmap ? cv.transferToImageBitmap() : await createImageBitmap(cv);
    self.postMessage({ id, key, type: 'render', locked: locked.slice(0, 5), pages: doc.pages.length, page: idx, integrity: doc.integrity.ok, tokens: doc.integrity.expected, unsupported, math: doc.math || null, bitmap }, [bitmap]);
  } catch (err) {
    self.postMessage({ id, key: e.data.key, type: 'error', message: String(err && err.message ? err.message : err) });
  }
};
