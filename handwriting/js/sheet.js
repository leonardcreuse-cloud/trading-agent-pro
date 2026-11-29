/* sheet.js — feuille modèle « Mon écriture » : géométrie des cases, repères de recalage, dessin imprimable.
 *
 * Une seule feuille A4 : 187 cases (11 × 17) = 86 caractères × 2 variantes + une 3e variante pour les 15 lettres
 * les plus fréquentes. Quatre repères noirs aux coins (celui du haut-gauche est percé d'un trou : il donne l'orientation)
 * permettent de redresser une photo prise de biais. Les guides et les indications de lettre sont tracés en bleu/gris
 * très clairs : un seuil d'encre les supprime, seul le stylo foncé de l'utilisateur est retenu.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  const VERSION = 1;
  const PAGE = { w: 210, h: 297 };                                         // mm
  const MARK = { size: 7, hole: 1.9, centers: { tl: [13, 13], tr: [197, 13], br: [197, 284], bl: [13, 284] } };
  const GRID = { x0: 16.45, y0: 30, cols: 11, rows: 17, cw: 16.1, ch: 14.6 };
  // repères d'une case (mm depuis son bord haut) : ligne de base, hauteur de x, hampes, jambages
  const CELL = { base: 9.8, xh: 3.4, asc: 6.6, desc: 3.4, pad: 1.2 };

  const LOWER = 'abcdefghijklmnopqrstuvwxyz';
  const UPPER = LOWER.toUpperCase();
  const DIGITS = '0123456789';
  const PUNCT = ".,;:!?'\"()-–/&@%+=*€$«»…";
  const EXTRA = 'eainorstuldcmph';

  function cells() {
    const list = [];
    for (const ch of Array.from(LOWER + UPPER + DIGITS + PUNCT)) { list.push({ ch, variant: 0 }); list.push({ ch, variant: 1 }); }
    for (const ch of Array.from(EXTRA)) list.push({ ch, variant: 2 });
    if (list.length !== GRID.cols * GRID.rows) throw new Error('sheet: ' + list.length + ' cases pour ' + GRID.cols * GRID.rows);
    return list.map((c, i) => {
      const row = Math.floor(i / GRID.cols), col = i % GRID.cols;
      return Object.assign(c, { i, row, col, x: GRID.x0 + col * GRID.cw, y: GRID.y0 + row * GRID.ch, w: GRID.cw, h: GRID.ch });
    });
  }

  const TEXTS = {
    fr: {
      title: 'MANUSCRIT · Ma feuille d’écriture',
      l1: 'Écrivez chaque caractère dans sa case, au stylo foncé (noir ou bleu), à votre taille naturelle, sans toucher les bords.',
      l2: 'Lettres séparées. Posez la feuille bien à plat, photographiez-la entière (les 4 carrés noirs visibles) ou scannez-la.',
    },
    en: {
      title: 'MANUSCRIT · My handwriting sheet',
      l1: 'Write each character inside its box with a dark pen (black or blue), at your natural size, without touching the edges.',
      l2: 'Separate letters. Lay the sheet flat and photograph it whole (all 4 black squares visible) or scan it.',
    },
  };

  /** Dessine la feuille sur un contexte 2D, k = pixels par mm. */
  function draw(ctx, k, o) {
    o = o || {};
    const tx = TEXTS[o.lang] || TEXTS.fr;
    const W = PAGE.w * k, H = PAGE.h * k;
    ctx.save();
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
    const line = (x0, y0, x1, y1, col, lw, dash) => {
      ctx.strokeStyle = col; ctx.lineWidth = lw * k; ctx.setLineDash(dash ? dash.map((d) => d * k) : []);
      ctx.beginPath(); ctx.moveTo(x0 * k, y0 * k); ctx.lineTo(x1 * k, y1 * k); ctx.stroke();
    };
    for (const c of cells()) {
      // cadre
      ctx.strokeStyle = '#c3d7e6'; ctx.lineWidth = 0.25 * k; ctx.setLineDash([]);
      ctx.strokeRect(c.x * k, c.y * k, c.w * k, c.h * k);
      const b = c.y + CELL.base;
      line(c.x, b - CELL.asc, c.x + c.w, b - CELL.asc, '#dfeaf2', 0.15, [0.6, 0.9]);     // hampes
      line(c.x, b - CELL.xh, c.x + c.w, b - CELL.xh, '#d2e2ee', 0.15, [1.2, 0.8]);      // hauteur de x
      line(c.x, b, c.x + c.w, b, '#aecbe0', 0.22);                                      // ligne de base
      line(c.x, b + CELL.desc, c.x + c.w, b + CELL.desc, '#dfeaf2', 0.15, [0.6, 0.9]);  // jambages
      // indication du caractère attendu (gris clair, coin haut-gauche)
      ctx.setLineDash([]); ctx.fillStyle = '#b9b9b9'; ctx.textBaseline = 'alphabetic';
      ctx.font = Math.round(3.1 * k) + 'px "DejaVu Sans","Helvetica Neue",Arial,sans-serif';
      ctx.fillText(c.ch, (c.x + 0.9) * k, (c.y + 3.1) * k);
      if (c.variant > 0) { ctx.fillStyle = '#c9c9c9'; ctx.fillRect((c.x + c.w - 2.6) * k, (c.y + 1.0) * k, 0.8 * k, 0.8 * k); if (c.variant > 1) ctx.fillRect((c.x + c.w - 1.5) * k, (c.y + 1.0) * k, 0.8 * k, 0.8 * k); }
    }
    // repères de recalage
    ctx.fillStyle = '#000';
    for (const key of Object.keys(MARK.centers)) {
      const [cx, cy] = MARK.centers[key], h = MARK.size / 2;
      ctx.fillRect((cx - h) * k, (cy - h) * k, MARK.size * k, MARK.size * k);
      if (key === 'tl') { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(cx * k, cy * k, MARK.hole * k, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#000'; }
    }
    // textes
    ctx.fillStyle = '#3a3a3a'; ctx.font = 'bold ' + Math.round(4.2 * k) + 'px "DejaVu Sans","Helvetica Neue",Arial,sans-serif';
    ctx.fillText(tx.title, 24 * k, 16 * k);
    ctx.fillStyle = '#666'; ctx.font = Math.round(2.55 * k) + 'px "DejaVu Sans","Helvetica Neue",Arial,sans-serif';
    ctx.fillText(tx.l1, 24 * k, 21.3 * k); ctx.fillText(tx.l2, 24 * k, 25.2 * k);
    ctx.fillStyle = '#aaa'; ctx.font = Math.round(2.2 * k) + 'px "DejaVu Sans","Helvetica Neue",Arial,sans-serif';
    ctx.fillText('manuscrit · sheet v' + VERSION, 24 * k, 289.5 * k);
    ctx.restore();
  }

  HW.sheet = { VERSION, PAGE, MARK, GRID, CELL, cells, draw, TEXTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.sheet;
})(typeof window !== 'undefined' ? window : globalThis);
