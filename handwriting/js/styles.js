/* styles.js — styles d'écriture (jeux de paramètres du modèle) et résolution des réglages utilisateur. */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // Unités : angles en degrés, longueurs de glyphes en x-height, longueurs de page en mm.
  const BASE = {
    slant: 10, size: 1, wid: 1, join: 0.55, loop: 0.42, smooth: 0.85,
    asc: 1, desc: 1, cap: 1,
    gap: 0.06, wordGap: 1.15,
    jitter: 1.15, sizeVar: 0.07, slantVar: 3.2, baseVar: 0.05, widVar: 0.09,
    tail: 0.75, lateShift: 1, dotTick: 0.3,
    pressure: 1, penW: 1,
    driftSlant: 4.8, driftSize: 0.08, driftBase: 0.07, driftPress: 0.16, driftWid: 0.07,
    lineSlope: 0.45, lineJit: 0.4, leading: 1, indent: 1,
    skip: 1,        // fréquence des ratés d'encre
    blob: 1,        // boulettes d'encre en début de trait
  };

  const STYLES = [
    {
      id: 'semi', name: 'Semi-liée', sub: 'Étudiant, rythme naturel',
      p: {},
    },
    {
      id: 'cursive', name: 'Cursive soignée', sub: 'Liée, régulière, penchée',
      p: { slant: 14, join: 0.96, loop: 0.8, smooth: 1, gap: 0.02, wordGap: 1.05, jitter: 0.6, sizeVar: 0.03, slantVar: 1.6, baseVar: 0.02, widVar: 0.04, tail: 1, driftSlant: 2.5, driftSize: 0.04, driftBase: 0.03, lineSlope: 0.2, lineJit: 0.15, leading: 1.04, skip: 0.6 },
    },
    {
      id: 'script', name: 'Script bâton', sub: 'Lettres détachées, appliquées',
      p: { slant: 2, join: 0, loop: 0.05, smooth: 0.8, gap: 0.14, wordGap: 1.3, jitter: 0.55, sizeVar: 0.035, slantVar: 1.4, baseVar: 0.025, widVar: 0.045, tail: 0, wid: 1.04, dotTick: 0.05, driftSlant: 1.5, lineSlope: 0.2, lineJit: 0.15, skip: 0.5 },
    },
    {
      id: 'rapide', name: 'Rapide d’examen', sub: 'Pressé, serré, irrégulier',
      p: { slant: 19, size: 0.95, wid: 0.84, join: 0.82, loop: 0.3, smooth: 0.7, gap: -0.02, wordGap: 0.85, jitter: 1.9, sizeVar: 0.1, slantVar: 5, baseVar: 0.08, widVar: 0.14, tail: 1.25, lateShift: 2.2, dotTick: 0.6, pressure: 0.85, penW: 0.92, driftSlant: 6, driftSize: 0.1, driftBase: 0.1, driftPress: 0.2, lineSlope: 0.7, lineJit: 0.5, leading: 0.96, skip: 1.8 },
    },
    {
      id: 'gaucher', name: 'Penchée à gauche', sub: 'Anguleuse, inclinée en arrière',
      p: { slant: -9, size: 0.96, wid: 0.95, join: 0.35, loop: 0.15, smooth: 0.45, gap: 0.06, wordGap: 1.05, jitter: 1.15, sizeVar: 0.06, slantVar: 3.2, baseVar: 0.045, widVar: 0.08, tail: 0.5, lateShift: -1.2, dotTick: 0.45, driftSlant: 4, lineSlope: 0.45, lineJit: 0.3, skip: 1.1 },
    },
    {
      id: 'ronde', name: 'Ronde appliquée', sub: 'Grosses boucles, trait doux',
      p: { slant: 5, size: 1.1, wid: 1.14, join: 0.22, loop: 0.6, smooth: 1, gap: 0.1, wordGap: 1.25, jitter: 0.5, sizeVar: 0.03, slantVar: 1.5, baseVar: 0.02, widVar: 0.04, tail: 0.35, asc: 0.92, desc: 0.95, cap: 0.97, pressure: 1.05, penW: 1.12, driftSlant: 2, lineSlope: 0.2, lineJit: 0.18, leading: 1.05, skip: 0.5, dotTick: 0.05 },
    },
    // ---- styles 7 à 12 (l'ordre compte : les offres donnent accès aux N premiers) ----
    {
      id: 'ecolier', name: 'Écolier appliqué', sub: 'Grande, liée, très régulière',
      p: { slant: 7, size: 1.14, wid: 1.1, join: 0.85, loop: 0.7, smooth: 1, gap: 0.04, wordGap: 1.35, jitter: 0.45, sizeVar: 0.025, slantVar: 1.2, baseVar: 0.015, widVar: 0.03, tail: 0.8, asc: 0.95, desc: 0.95, driftSlant: 1.6, driftSize: 0.03, driftBase: 0.02, lineSlope: 0.15, lineJit: 0.12, leading: 1.08, skip: 0.45, pressure: 1.05, penW: 1.06, dotTick: 0.05 },
    },
    {
      id: 'compacte', name: 'Compacte', sub: 'Petite, serrée, économe en place',
      p: { slant: 9, size: 0.84, wid: 0.88, join: 0.62, loop: 0.3, smooth: 0.8, gap: -0.02, wordGap: 0.8, jitter: 0.85, sizeVar: 0.05, slantVar: 2.4, baseVar: 0.035, widVar: 0.07, tail: 0.6, driftSlant: 3, lineSlope: 0.3, lineJit: 0.25, leading: 0.9, skip: 0.9, penW: 0.92 },
    },
    {
      id: 'architecte', name: 'Technique', sub: 'Droite, anguleuse, très lisible',
      p: { slant: 0, size: 0.93, wid: 0.92, join: 0, loop: 0, smooth: 0.35, gap: 0.12, wordGap: 1.4, jitter: 0.35, sizeVar: 0.02, slantVar: 0.9, baseVar: 0.012, widVar: 0.03, tail: 0, asc: 1.08, desc: 0.9, cap: 1.04, dotTick: 0, driftSlant: 1, driftSize: 0.02, driftBase: 0.015, lineSlope: 0.1, lineJit: 0.08, skip: 0.3, pressure: 1.1 },
    },
    {
      id: 'aeree', name: 'Aérée', sub: 'Large, espacée, facile à lire',
      p: { slant: 4, size: 1.18, wid: 1.12, join: 0.3, loop: 0.5, smooth: 1, gap: 0.2, wordGap: 1.55, jitter: 0.5, sizeVar: 0.03, slantVar: 1.5, baseVar: 0.02, widVar: 0.04, tail: 0.4, asc: 0.95, desc: 0.95, cap: 0.98, driftSlant: 2, lineSlope: 0.2, lineJit: 0.15, leading: 1.14, skip: 0.5, dotTick: 0.05 },
    },
    {
      id: 'brouillon', name: 'Brouillon', sub: 'Notes prises à toute vitesse',
      p: { slant: 15, size: 0.9, wid: 0.8, join: 0.9, loop: 0.15, smooth: 0.5, gap: -0.04, wordGap: 0.78, jitter: 1.85, sizeVar: 0.11, slantVar: 5.5, baseVar: 0.09, widVar: 0.14, tail: 1.3, lateShift: 2.4, dotTick: 0.7, pressure: 0.85, penW: 0.92, driftSlant: 6, driftSize: 0.1, driftBase: 0.1, driftPress: 0.24, lineSlope: 1.1, lineJit: 0.8, leading: 0.94, skip: 2.2 },
    },
    {
      id: 'elegante', name: 'Élégante', sub: 'Penchée, élancée, hampes hautes',
      p: { slant: 21, size: 0.98, wid: 0.86, join: 0.92, loop: 0.9, smooth: 1, gap: 0, wordGap: 1.1, jitter: 0.45, sizeVar: 0.025, slantVar: 1.2, baseVar: 0.015, widVar: 0.03, tail: 1.3, asc: 1.28, desc: 1.2, cap: 1.18, driftSlant: 2, driftSize: 0.03, driftBase: 0.025, lineSlope: 0.15, lineJit: 0.1, leading: 1.1, skip: 0.4, dotTick: 0.1 },
    },
  ];

  /** Paramètres utilisateur par défaut. */
  const USER_DEFAULTS = {
    size: 1,            // 0.7 – 1.4 (relatif à la taille naturelle du papier)
    slantOffset: 0,     // degrés ajoutés à l'inclinaison du style
    wordSpacing: 1,     // 0.6 – 1.6
    density: 1,         // 0.6 – 1.4  (plus grand = lignes plus serrées)
    irregularity: 1,    // 0 – 2
    pressure: 1,        // 0.6 – 1.4 (intensité de l'encre)
    penWidth: 1,        // 0.7 – 1.5
  };

  function byId(id) { return STYLES.find((s) => s.id === id) || STYLES[0]; }

  /**
   * Style « Mon écriture » : le moteur est le même (dérives lentes, bruit, ratés d'encre, variation par occurrence) mais les
   * lettres viennent du jeu de glyphes extrait de la feuille de l'utilisateur (HW.capture). Lettres détachées : pas de liaison ;
   * l'inclinaison est déjà dans les glyphes. Le jeu est une propriété NON énumérable (il ne doit pas entrer dans la signature
   * JSON du cache de mots) ; `customId` (identifiant de contenu) l'invalide quand le jeu change.
   * @param glyphSet  jeu validé (HW.capture.validateGlyphSet(...).set)
   * @param meta      { id, penWidthMm? }  penWidthMm = épaisseur de trait mesurée sur la feuille
   */
  function customStyle(glyphSet, user, meta) {
    meta = meta || {};
    const u = Object.assign({}, USER_DEFAULTS, user || {});
    const S = resolve('semi', u);
    S.id = 'custom';
    S.join = 0;
    S.slant = u.slantOffset;
    if (meta.penWidthMm > 0) S.penW = Math.min(1.8, Math.max(0.6, (meta.penWidthMm - 0.07) / 0.46)) * u.penWidth;
    Object.defineProperty(S, 'custom', { value: { glyphs: glyphSet }, enumerable: false, configurable: true });
    S.customId = String(meta.id || 'custom');
    return S;
  }

  /** Résout style + réglages utilisateur → paramètres numériques finaux du moteur. */
  function resolve(styleId, user) {
    const u = Object.assign({}, USER_DEFAULTS, user || {});
    const S = Object.assign({}, BASE, byId(styleId).p);
    const irr = u.irregularity;
    S.id = styleId;
    S.slant += u.slantOffset;
    S.wordGap *= u.wordSpacing;
    S.gap = S.gap / Math.sqrt(u.density);
    S.jitter *= irr;
    S.sizeVar *= irr; S.slantVar *= irr; S.baseVar *= irr; S.widVar *= irr;
    S.driftSlant *= irr; S.driftSize *= irr; S.driftBase *= irr; S.driftPress *= irr; S.driftWid *= irr;
    S.lineSlope *= irr; S.lineJit *= irr;
    S.pressure *= u.pressure;
    S.penW *= u.penWidth;
    S.sizeUser = u.size;
    S.density = u.density;
    return S;
  }

  HW.styles = { STYLES, BASE, USER_DEFAULTS, byId, resolve, customStyle };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.styles;
})(typeof window !== 'undefined' ? window : globalThis);
