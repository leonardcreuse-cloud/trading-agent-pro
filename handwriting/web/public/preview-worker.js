/* Worker d'aperçu : exécute le moteur d'écriture DANS le navigateur (aucun envoi du texte au serveur, aucun quota).
 * Le moteur est chargé depuis /engine/ (copie générée par `npm run sync-engine`, version dans manifest.json). */
'use strict';
let ready = null;
let version = '';
const cache = new Map();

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
      papers: HW.papers.LIST ? HW.papers.LIST.map((p) => ({ id: p.id, name: p.name, short: p.short })) : Object.values(HW.papers.PAPERS).map((p) => ({ id: p.id, name: p.name, short: p.short })),
    };
  })();
  return ready;
}

self.onmessage = async (e) => {
  const { id, type } = e.data;
  try {
    const meta = await init();
    if (type === 'meta') { self.postMessage({ id, type: 'meta', meta, version }); return; }
    const { req, page, key, allow } = e.data, HW = self.HW;
    // droits : une annotation que l'offre n'accorde pas n'est PAS interprétée (le marqueur reste du texte) et est signalée
    const used = req.marks ? HW.layout.listMarks(req.text, { markdown: !!req.markdown }) : [];
    const locked = allow ? used.filter((m) => !allow.kinds.includes(m.type) || (m.type === 'hl' && m.arg && !allow.colors.includes(m.arg))) : [];
    const marks = !!req.marks && locked.length === 0;
    const S = HW.styles.resolve(req.style, req.settings || {});
    const doc = HW.layout.buildDocument(req.text, {
      paper: HW.papers.PAPERS[req.paper], S, seed: req.seed || 'preview', paragraphMode: 'both', keepBreaks: true, markdown: !!req.markdown,
      detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache, marks,
    });
    const idx = Math.min(Math.max(0, page | 0), doc.pages.length - 1);
    const cv = await HW.render.renderPage(doc, idx, {
      pxPerMm: req.dpi / 25.4, inkColor: req.ink, pen: req.pen, seed: req.seed || 'preview', age: 0, mode: req.mode, strength: 0.7, desk: 'wood', lid: 'white',
      showThrough: 0.4, manip: 0.2, watermark: !!req.watermark, yield: false,
    });
    const unsupported = [...new Set([...req.text].filter((ch) => !/\s/.test(ch) && !HW.glyphs.supports(ch)))].slice(0, 30);
    const bitmap = cv.transferToImageBitmap ? cv.transferToImageBitmap() : await createImageBitmap(cv);
    self.postMessage({ id, key, type: 'render', locked: locked.slice(0, 5), pages: doc.pages.length, page: idx, integrity: doc.integrity.ok, tokens: doc.integrity.expected, unsupported, bitmap }, [bitmap]);
  } catch (err) {
    self.postMessage({ id, key: e.data.key, type: 'error', message: String(err && err.message ? err.message : err) });
  }
};
