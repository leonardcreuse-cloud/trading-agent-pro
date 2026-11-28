/* ink.js — modèle de stylo à bille.
 *
 * Dessine des mots synthétisés sur un canvas « d'encre » : fond blanc = pas d'encre, gris = quantité d'encre.
 * Largeur et densité varient point par point (pression, départ/fin de trait, ratés, boulettes).
 * Le mode `darken` évite les surépaisseurs en bout de segments ; la composition finale sur le papier
 * est multiplicative (voir render.js).
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const prng = HW.prng || (typeof require !== 'undefined' ? require('./prng.js') : null);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /**
   * @param ctx    contexte 2D (canvas blanc)
   * @param items  [{word, x, y, ang, sc}]  x,y en mm (début de mot, ligne de base) ; sc = mm par unité
   * @param env    {pxPerMm, S, rng, noise, penMm}
   */
  function drawItems(ctx, items, env) {
    ctx.save();
    ctx.globalCompositeOperation = 'darken';
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const it of items) drawWord(ctx, it, env);
    ctx.restore();
  }

  function grey(d) {
    const g = Math.round(255 * (1 - clamp(d, 0, 1)));
    return 'rgb(' + g + ',' + g + ',' + g + ')';
  }

  function drawWord(ctx, it, env) {
    const w = it.word, k = env.pxPerMm, S = env.S;
    const ca = Math.cos(it.ang), sa = Math.sin(it.ang);
    // vecteurs canvas : base (ca, -sa), haut (-sa, -ca)
    const sc = it.sc * k;
    const ox = it.x * k, oy = it.y * k;
    const strokes = w.strokes;
    for (let si = 0; si < strokes.length; si++) {
      const st = strokes[si];
      const nextCont = si + 1 < strokes.length && strokes[si + 1].cont && !strokes[si + 1].late;
      drawStroke(ctx, st, ox, oy, ca, sa, sc, k, env, nextCont, it.penMul || 1);
    }
    if (w.fallbacks && w.fallbacks.length) {
      for (const fb of w.fallbacks) {
        const X = ox + fb.x * sc * ca, Y = oy - fb.x * sc * sa;
        ctx.save();
        ctx.translate(X, Y);
        ctx.rotate(-it.ang);
        ctx.fillStyle = grey(0.85);
        ctx.font = Math.round(1.9 * sc) + 'px "Segoe Print","Bradley Hand","Comic Sans MS",cursive';
        ctx.textBaseline = 'alphabetic';
        ctx.fillText(fb.ch, 0, 0);
        ctx.restore();
      }
    }
  }

  function drawStroke(ctx, st, ox, oy, ca, sa, sc, k, env, nextCont, penMul) {
    const pts = st.pts, n = pts.length / 3;
    const S = env.S, rng = env.rng;
    const penPx = env.penMm * penMul * S.penW * k;

    if (st.dot) {
      const x = pts[0], y = pts[1];
      const X = ox + (x * ca + y * sa) * sc, Y = oy + (-x * sa - y * ca) * sc;
      const r = Math.max(0.6 * penPx, penPx * 0.78 * st.dotR);
      const sq = rng.range(0.8, 1.15);
      ctx.fillStyle = grey(clamp(0.7 + 0.25 * st.press * rng.range(0.85, 1.1), 0.5, 1));
      ctx.beginPath();
      ctx.ellipse(X, Y, r, r * sq, rng.range(0, 3.14), 0, 6.2832);
      ctx.fill();
      return;
    }

    // coordonnées canvas
    const X = new Float32Array(n), Y = new Float32Array(n), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1];
      X[i] = ox + (x * ca + y * sa) * sc;
      Y[i] = oy + (-x * sa - y * ca) * sc;
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    }
    const L = cum[n - 1] / k; // mm
    if (L < 0.01 && n < 2) return;

    // ratés d'encre : fenêtres où la densité chute
    const skips = [];
    const nSkip = poisson(rng, L * 0.011 * S.skip);
    for (let q = 0; q < nSkip; q++) skips.push({ c: rng.range(0, L), h: rng.range(0.25, 0.9), depth: rng.range(0.45, 0.85) });
    const offs = rng.range(0, 1000);

    // enveloppe (mm)
    const startR = 0.45, endR = 1.1;
    let i0 = 0;
    // blob de départ
    if (!st.cont && !st.late && rng.chance(0.28 * S.blob) && n > 2) {
      ctx.fillStyle = grey(clamp(0.92 * Math.min(1.1, st.press), 0.4, 1));
      ctx.beginPath();
      const r = penPx * rng.range(0.62, 0.8);
      ctx.arc(X[0], Y[0], r, 0, 6.2832);
      ctx.fill();
    }

    const CH = Math.max(1.4, 0.55 * k); // longueur d'un tronçon (px)
    let chunkStart = 0;
    let accW = 0, accD = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const s = cum[i] / k;
      const pr = pts[i * 3 + 2] * st.press;
      let env1 = 1;
      if (!st.cont && s < startR) env1 = 0.62 + 0.38 * (s / startR);
      if (!nextCont && L - s < endR) env1 = Math.min(env1, 0.5 + 0.5 * ((L - s) / endR));
      if (st.late) env1 *= 0.9;
      const p = pr * env1;
      let w = penPx * (0.74 + 0.34 * clamp(p, 0.3, 1.5));
      let d = clamp(0.46 + 0.5 * p, 0.2, 1) * (0.86 + 0.14 * env.noise.at(offs + s, 4.5, 2));
      for (let q = 0; q < skips.length; q++) {
        const sk = skips[q], dd = Math.abs(s - sk.c);
        if (dd < sk.h) d *= 1 - sk.depth * (1 - dd / sk.h);
      }
      accW += w; accD += d; cnt++;
      const endChunk = i === n - 1 || cum[i] - cum[chunkStart] >= CH;
      if (endChunk && i > chunkStart) {
        ctx.lineWidth = accW / cnt;
        ctx.strokeStyle = grey(accD / cnt);
        ctx.beginPath();
        ctx.moveTo(X[chunkStart], Y[chunkStart]);
        for (let j = chunkStart + 1; j <= i; j++) ctx.lineTo(X[j], Y[j]);
        ctx.stroke();
        chunkStart = i; accW = accD = 0; cnt = 0;
      }
    }
  }

  function poisson(rng, lambda) {
    if (lambda <= 0) return 0;
    const Lm = Math.exp(-lambda); let k = 0, p = 1;
    do { k++; p *= rng.next(); } while (p > Lm && k < 12);
    return k - 1;
  }

  /** Couleurs d'encre : teinte multiplicative à saturation maximale. */
  const INKS = {
    bleu: { name: 'Bleu', tint: [0.14, 0.21, 0.64], css: '#1f3a9e' },
    noir: { name: 'Noir', tint: [0.13, 0.13, 0.16], css: '#1b1b1f' },
    rouge: { name: 'Rouge', tint: [0.78, 0.13, 0.17], css: '#c4202a' },
  };

  HW.ink = { drawItems, drawWord, INKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.ink;
})(typeof window !== 'undefined' ? window : globalThis);
