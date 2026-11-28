/* papers.js — définitions et géométrie des papiers (mm). Données pures : pas de canvas ici.
 * Le dessin (réglures, texture) est dans paper.js ; la mise en page n'a besoin que de la géométrie.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  const A4 = { w: 210, h: 297 };

  /**
   * rule  : { kind, pitch, y0 }   pitch = écart entre lignes de base possibles (mm), y0 = 1re ligne
   * left/right : positions du texte (mm) ; top/bottom : zone utile verticale pour papier libre
   * xh    : hauteur de x naturelle (mm) pour ce papier
   */
  const PAPERS = {
    blank: {
      id: 'blank', name: 'Feuille blanche A4', short: 'Blanche', ...A4,
      left: 22, right: 16, top: 26, bottom: 24, xh: 2.9, indent: 12, free: true, leading: 3.45,
      pen: { slope: 1.0 },
    },
    seyes: {
      id: 'seyes', name: 'Grands carreaux Seyès', short: 'Seyès', ...A4,
      left: 31, right: 9, top: 14, bottom: 12, xh: 2.35, indent: 10,
      rule: { kind: 'seyes', pitch: 8, y0: 26 }, margin: { x: 28 },
      pen: { slope: 0.3 },
    },
    grid: {
      id: 'grid', name: 'Petits carreaux 5 mm', short: 'Carreaux', ...A4,
      left: 15, right: 9, top: 10, bottom: 10, xh: 1.75, indent: 8,
      rule: { kind: 'grid', pitch: 5, y0: 20 }, margin: null,
      pen: { slope: 0.35 },
    },
    ruled: {
      id: 'ruled', name: 'Feuille lignée', short: 'Lignée', ...A4,
      left: 29, right: 10, top: 24, bottom: 14, xh: 2.6, indent: 11,
      rule: { kind: 'ruled', pitch: 8, y0: 34 }, margin: { x: 25 },
      pen: { slope: 0.3 },
    },
    exam: {
      id: 'exam', name: 'Feuille d’examen universitaire', short: 'Examen', ...A4,
      left: 31, right: 9, top: 14, bottom: 14, xh: 2.35, indent: 10,
      rule: { kind: 'seyes', pitch: 8, y0: 26, firstPageY0: 82 }, margin: { x: 28 },
      header: true,
      pen: { slope: 0.3 },
    },
    aged: {
      id: 'aged', name: 'Feuille jaunie / vieillie', short: 'Vieillie', ...A4,
      left: 29, right: 10, top: 24, bottom: 14, xh: 2.6, indent: 11,
      rule: { kind: 'ruled', pitch: 8, y0: 34 }, margin: { x: 25 },
      age: 0.8,
      pen: { slope: 0.4 },
    },
  };
  const LIST = Object.keys(PAPERS).map((k) => PAPERS[k]);

  /** Lignes de base possibles d'une page réglée (mm). */
  function ruledRows(paper, pageIdx) {
    const r = paper.rule;
    if (!r) return [];
    const y0 = pageIdx === 0 && r.firstPageY0 ? r.firstPageY0 : r.y0;
    const out = [];
    for (let y = y0; y <= paper.h - paper.bottom; y += r.pitch) out.push(y);
    return out;
  }

  /** Champs de l'en-tête d'examen : position (mm) de la ligne de base de saisie et largeur disponible. */
  const headerFields = [
    { key: 'nom', label: 'Nom', x: 33, y: 26.2, w: 78 },
    { key: 'prenom', label: 'Prénom', x: 136, y: 26.2, w: 62 },
    { key: 'numero', label: 'N° étudiant', x: 51, y: 41.2, w: 58 },
    { key: 'date', label: 'Date', x: 127, y: 41.2, w: 71 },
    { key: 'epreuve', label: 'Épreuve / matière', x: 64, y: 56.2, w: 134 },
  ];

  HW.papers = { PAPERS, LIST, ruledRows, A4, headerFields };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.papers;
})(typeof window !== 'undefined' ? window : globalThis);
