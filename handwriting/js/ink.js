/* ink.js — modèles de stylo.
 *
 * Dessine des mots synthétisés sur un canvas « d'encre » : fond blanc = pas d'encre, gris = quantité d'encre.
 * Largeur et densité varient point par point (pression, départ/fin de trait, ratés, boulettes).
 * Le mode `darken` évite les surépaisseurs en bout de segments ; la composition finale sur le papier
 * est multiplicative (voir render.js).
 *
 * Types de stylo (`env.pen`, voir PENS) : le STYLO À BILLE (défaut) garde son chemin de code d'origine, inchangé. Gel, feutre fin,
 * plume et crayon passent par `drawStrokePen`, un modèle paramétré (largeur, densité, ratés, bavure, accumulation d'encre).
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
    if (env.pen && env.pen.id !== 'ballpoint') return drawStrokePen(ctx, st, ox, oy, ca, sa, sc, k, env, nextCont, penMul);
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

  /**
   * Types de stylo. Chaque paramètre a un sens physique :
   *   mm            épaisseur nominale du trait ;  wBase/wPress   largeur = mm × (wBase + wPress × pression)
   *   dBase/dPress  densité d'encre (0..1) selon la pression ;  dMin plancher ;  dNoise  variation lente
   *   skip/skipDepth  fréquence / profondeur des ratés ;  blob  boulette au départ du trait ;  endPool  accumulation à la levée
   *   halo          bavure dans les fibres : { w: largeur relative, d: densité } ;  pool  encre qui s'accumule en début/fin de trait
   *   nib           plume : largeur selon la DIRECTION du trait (pleins en descendant, déliés en montant)
   *   grain         crayon : texture du graphite (stries latérales) ;  pores/poresPow  grain du papier (voir render.composite)
   */
  const PENS = {
    ballpoint: { id: 'ballpoint', name: 'Stylo à bille', mm: 0.46, pores: 0.34, poresPow: 3 },
    gel: {
      id: 'gel', name: 'Stylo gel', mm: 0.55,
      wBase: 0.9, wPress: 0.1, dBase: 0.8, dPress: 0.16, dMin: 0.5, dNoise: 0.12,
      skip: 0.12, skipDepth: 0.5, blob: 0.15, blobR: [0.6, 0.75], blobD: 0.98, dot: 0.8, dotD: 0.97,
      startR: 0.4, endR: 0.9, startEnv: 0.78, endEnv: 0.62, pores: 0.2, poresPow: 3,
    },
    felt: {
      id: 'felt', name: 'Feutre fin', mm: 0.40,
      wBase: 0.96, wPress: 0.04, dBase: 0.9, dPress: 0.05, dMin: 0.7, dNoise: 0.03,
      skip: 0, skipDepth: 0, blob: 0.35, blobR: [0.62, 0.78], blobD: 1, endPool: 0.25, endPoolR: [0.5, 0.6], dot: 0.95, dotD: 1,
      halo: { w: 1.6, d: 0.2 }, pool: { len: 0.5, gain: 0.07 }, startR: 0.3, endR: 0.5, startEnv: 0.95, endEnv: 0.9, pores: 0.18, poresPow: 3,
    },
    fountain: {
      id: 'fountain', name: 'Plume', mm: 0.55,
      wBase: 0.6, wPress: 0.3, nib: { ang: 80, min: 0.55, amp: 0.7, pow: 1.1 }, dBase: 0.72, dPress: 0.26, dMin: 0.4, dNoise: 0.08, shade: 0.2,
      skip: 0.35, skipDepth: 0.7, blob: 0.18, blobR: [0.55, 0.72], blobD: 1, dot: 0.9, dotD: 1,
      halo: { w: 1.4, d: 0.12 }, pool: { len: 0.7, gain: 0.18 }, startR: 0.45, endR: 1.0, startEnv: 0.7, endEnv: 0.55, pores: 0.26, poresPow: 3,
    },
    pencil: {
      id: 'pencil', name: 'Crayon', mm: 0.62,
      wBase: 0.8, wPress: 0.35, dBase: 0.4, dPress: 0.5, dMin: 0.25, dNoise: 0.22, grain: 0.5,
      skip: 0.2, skipDepth: 0.35, blob: 0, dot: 0.7, dotD: 0.7, startR: 0.3, endR: 0.7, startEnv: 0.8, endEnv: 0.6,
      pores: 0.5, poresPow: 2, chunk: 0.3,
    },
  };
  const PEN_IDS = Object.keys(PENS);
  const penById = (id) => (typeof id === 'string' && Object.prototype.hasOwnProperty.call(PENS, id) ? PENS[id] : PENS.ballpoint);

  function drawStrokePen(ctx, st, ox, oy, ca, sa, sc, k, env, nextCont, penMul) {
    const pen = env.pen, S = env.S, rng = env.rng, pts = st.pts, n = pts.length / 3;
    const penPx = env.penMm * penMul * S.penW * k;

    if (st.dot) {
      const x = pts[0], y = pts[1];
      const X = ox + (x * ca + y * sa) * sc, Y = oy + (-x * sa - y * ca) * sc;
      const r = Math.max(0.6 * penPx, penPx * pen.dot * st.dotR);
      ctx.fillStyle = grey(clamp(pen.dotD * st.press * rng.range(0.92, 1.05), 0.4, 1));
      ctx.beginPath();
      ctx.ellipse(X, Y, r, r * rng.range(0.85, 1.12), rng.range(0, 3.14), 0, 6.2832);
      ctx.fill();
      if (pen.grain) {                                                                     // graphite : le point n'est pas plein
        ctx.fillStyle = grey(0.35);
        for (let q = 0; q < 5; q++) { ctx.beginPath(); ctx.arc(X + rng.tgauss() * r * 0.45, Y + rng.tgauss() * r * 0.45, r * rng.range(0.15, 0.3), 0, 6.2832); ctx.fill(); }
      }
      return;
    }

    const X = new Float32Array(n), Y = new Float32Array(n), cum = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pts[i * 3], y = pts[i * 3 + 1];
      X[i] = ox + (x * ca + y * sa) * sc;
      Y[i] = oy + (-x * sa - y * ca) * sc;
      if (i > 0) cum[i] = cum[i - 1] + Math.hypot(X[i] - X[i - 1], Y[i] - Y[i - 1]);
    }
    const L = cum[n - 1] / k; // mm
    if (L < 0.01 && n < 2) return;

    const skips = [];
    const nSkip = pen.skip > 0 ? poisson(rng, L * 0.011 * S.skip * pen.skip) : 0;
    for (let q = 0; q < nSkip; q++) skips.push({ c: rng.range(0, L), h: rng.range(0.25, 0.9), depth: rng.range(0.45, 0.85) * pen.skipDepth });
    const offs = rng.range(0, 1000);

    // bavure dans les fibres : un seul tracé large et très pâle sous le trait
    if (pen.halo && n > 1) {
      ctx.lineWidth = penPx * (pen.nib ? 0.9 : pen.wBase) * pen.halo.w;
      ctx.strokeStyle = grey(pen.halo.d);
      ctx.beginPath();
      ctx.moveTo(X[0], Y[0]);
      for (let j = 1; j < n; j++) ctx.lineTo(X[j], Y[j]);
      ctx.stroke();
    }

    // boulette / accumulation au départ du trait
    if (!st.cont && !st.late && pen.blob > 0 && rng.chance(pen.blob * S.blob) && n > 2) {
      ctx.fillStyle = grey(clamp(pen.blobD * Math.min(1.1, st.press), 0.4, 1));
      ctx.beginPath();
      ctx.arc(X[0], Y[0], penPx * rng.range(pen.blobR[0], pen.blobR[1]), 0, 6.2832);
      ctx.fill();
    }

    const CH = Math.max(pen.chunk ? 1.0 : 1.4, (pen.chunk || 0.55) * k);          // longueur d'un tronçon (px)
    const nib = pen.nib;
    let ux = 0, uy = 0;
    if (nib) { const a = (nib.ang * Math.PI) / 180; ux = Math.cos(a); uy = Math.sin(a); }
    let chunkStart = 0, accW = 0, accD = 0, cnt = 0, wSm = -1;
    for (let i = 0; i < n; i++) {
      const s = cum[i] / k;
      const pr = pts[i * 3 + 2] * st.press;
      let env1 = 1;
      if (!st.cont && s < pen.startR) env1 = pen.startEnv + (1 - pen.startEnv) * (s / pen.startR);
      if (!nextCont && L - s < pen.endR) env1 = Math.min(env1, pen.endEnv + (1 - pen.endEnv) * ((L - s) / pen.endR));
      if (st.late) env1 *= 0.9;
      const p = pr * env1;
      const w = penPx * (pen.wBase + pen.wPress * clamp(p, 0.3, 1.5));
      let d = clamp(pen.dBase + pen.dPress * p, pen.dMin, 1) * (1 - pen.dNoise + pen.dNoise * env.noise.at(offs + s, 4.5, 2));
      for (let q = 0; q < skips.length; q++) {
        const sk = skips[q], dd = Math.abs(s - sk.c);
        if (dd < sk.h) d *= 1 - sk.depth * (1 - dd / sk.h);
      }
      if (pen.pool) {                                                                       // l'encre s'accumule quand la plume s'attarde
        const a = s < pen.pool.len ? 1 - s / pen.pool.len : 0;
        const b = !nextCont && L - s < pen.pool.len ? 1 - (L - s) / pen.pool.len : 0;
        d = Math.min(1, d + pen.pool.gain * Math.max(a, b));
      }
      accW += w; accD += d; cnt++;
      const endChunk = i === n - 1 || cum[i] - cum[chunkStart] >= CH;
      if (endChunk && i > chunkStart) {
        let lw = accW / cnt, dd = accD / cnt;
        const dx = X[i] - X[chunkStart], dy = Y[i] - Y[chunkStart], len = Math.hypot(dx, dy);
        if (nib && len > 1e-6) {                                                            // pleins en descendant, déliés en montant
          const proj = (dx * ux + dy * uy) / len;
          const f = nib.min + nib.amp * Math.pow(Math.max(0, proj), nib.pow);
          wSm = wSm < 0 ? f : wSm + 0.55 * (f - wSm);
          lw *= wSm;
          dd *= 1 - pen.shade + pen.shade * clamp((wSm - nib.min) / nib.amp, 0, 1);
        }
        if (pen.grain && len > 1e-6) {                                                      // graphite : grain longitudinal et stries latérales
          const nx = -dy / len, ny = dx / len;
          dd *= 1 - pen.dNoise * rng.next();
          ctx.lineWidth = lw * 0.78;
          ctx.strokeStyle = grey(dd);
          ctx.beginPath(); ctx.moveTo(X[chunkStart], Y[chunkStart]);
          for (let j = chunkStart + 1; j <= i; j++) ctx.lineTo(X[j], Y[j]);
          ctx.stroke();
          for (const side of [-1, 1]) {
            const o = side * lw * 0.24;
            ctx.lineWidth = lw * 0.5;
            ctx.strokeStyle = grey(dd * rng.range(0.45, 1) * (0.75 + pen.grain * 0.5));
            ctx.beginPath();
            ctx.moveTo(X[chunkStart] + nx * o, Y[chunkStart] + ny * o);
            ctx.lineTo(X[i] + nx * o, Y[i] + ny * o);
            ctx.stroke();
          }
        } else {
          ctx.lineWidth = lw;
          ctx.strokeStyle = grey(dd);
          ctx.beginPath();
          ctx.moveTo(X[chunkStart], Y[chunkStart]);
          for (let j = chunkStart + 1; j <= i; j++) ctx.lineTo(X[j], Y[j]);
          ctx.stroke();
        }
        chunkStart = i; accW = accD = 0; cnt = 0;
      }
    }
    // accumulation à la levée du stylo
    if (!nextCont && pen.endPool && n > 2 && rng.chance(pen.endPool)) {
      ctx.fillStyle = grey(clamp(0.95 * Math.min(1.1, st.press), 0.4, 1));
      ctx.beginPath();
      const er = pen.endPoolR || [0.55, 0.72];
      ctx.arc(X[n - 1], Y[n - 1], penPx * rng.range(er[0], er[1]), 0, 6.2832);
      ctx.fill();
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

  /**
   * Teinte finale d'un trait : celle de l'encre choisie, sauf crayon. Crayon + « noir » = graphite (gris, jamais noir profond) ;
   * crayon + une autre couleur = crayon de couleur (la teinte, éclaircie).
   */
  function penTint(pen, inkId, tint) {
    if (!pen || pen.id !== 'pencil') return tint;
    if (inkId === 'noir') return [0.26, 0.26, 0.29];
    return tint.map((t) => t + (1 - t) * 0.14);
  }

  HW.ink = { drawItems, drawWord, INKS, PENS, PEN_IDS, penById, penTint };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.ink;
})(typeof window !== 'undefined' ? window : globalThis);
