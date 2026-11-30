/* render.js — orchestration du rendu d'une page : papier → encre → composition multiplicative → traces → photo. */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  /**
   * Composition : le stylo « teinte » le papier (multiplication). Les bords sont adoucis (l'encre s'étale un peu
   * dans les fibres), avec un grain d'encre (pores). Renvoie aussi le masque d'encre (0..255) pour le relief.
   */
  function composite(paperCtx, inkCtx, W, H, tint, rng, wantMask, pen) {
    const pa = pen && pen.pores != null ? pen.pores : 0.34, quad = !!(pen && pen.poresPow === 2);   // défauts = constantes d'origine
    const pi = paperCtx.getImageData(0, 0, W, H), pd = pi.data;
    const id = inkCtx.getImageData(0, 0, W, H).data;
    const t0 = 1 - tint[0], t1 = 1 - tint[1], t2 = 1 - tint[2];
    const mask = wantMask ? new Uint8Array(W * H) : null;
    const st = W * 4;
    let h = (rng.int(2147483647) | 1) >>> 0;
    for (let y = 1; y < H - 1; y++) {
      for (let x = 1; x < W - 1; x++) {
        const i = y * st + x * 4, g = id[i];
        const gl = id[i - 4], gr = id[i + 4], gu = id[i - st], gd = id[i + st];
        if (g > 253 && gl > 253 && gr > 253 && gu > 253 && gd > 253) continue;
        const sc = (255 - g) / 255;
        const sn = ((255 - gl) + (255 - gr) + (255 - gu) + (255 - gd)) / (4 * 255);
        let s = sc * 0.62 + sn * 0.38;                  // bords doux
        if (sc > s) s = s * 0.5 + sc * 0.5;
        h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
        const r = (h & 1023) / 1023;
        s *= 1 - (quad ? pa * r * r : pa * r * r * r);   // pores : l'encre accroche mal sur certaines fibres (crayon : grain du papier)
        pd[i] *= 1 - s * t0; pd[i + 1] *= 1 - s * t1; pd[i + 2] *= 1 - s * t2;
        if (mask) mask[y * W + x] = s * 255;
      }
    }
    paperCtx.putImageData(pi, 0, 0);
    return mask;
  }

  /** Multiplie une couche RGB (surligneur) sur le papier ; le grain simule l'encre qui prend inégalement dans les fibres. */
  function multiplyLayer(paperCtx, layerCtx, W, H, rng) {
    const pi = paperCtx.getImageData(0, 0, W, H), pd = pi.data, ld = layerCtx.getImageData(0, 0, W, H).data;
    let h = (rng.int(2147483647) | 1) >>> 0;
    for (let i = 0; i < pd.length; i += 4) {
      const lr = ld[i], lg = ld[i + 1], lb = ld[i + 2];
      if (lr > 253 && lg > 253 && lb > 253) continue;
      h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
      const g = 1 - 0.05 * ((h & 1023) / 1023);
      pd[i] *= (lr / 255) * g; pd[i + 1] *= (lg / 255) * g; pd[i + 2] *= (lb / 255) * g;
    }
    paperCtx.putImageData(pi, 0, 0);
  }

  /** Traces de manipulation : plis, frottements, poussières. `amount` ∈ [0,1]. */
  function traces(ctx, W, H, k, rng, amount, noFolds) {
    if (amount <= 0.01) return;
    ctx.save();
    // plis (au tiers ou à la moitié, légèrement ondulés)
    const mode = rng.pick(['thirds', 'half', 'thirds-h', 'none']);
    const folds = [];
    if (mode === 'thirds') { folds.push(['v', W / 3], ['v', 2 * W / 3]); }
    else if (mode === 'half') folds.push(['h', H / 2]);
    else if (mode === 'thirds-h') folds.push(['h', H / 3], ['h', 2 * H / 3]);
    for (const [dir, pos0] of (noFolds ? [] : folds)) {
      const pos = pos0 + rng.tgauss() * 1.5 * k;
      const wd = 4.5 * k;
      const horiz = dir === 'h';
      const L = horiz ? W : H;
      ctx.globalCompositeOperation = 'multiply';
      const g = horiz ? ctx.createLinearGradient(0, pos - wd, 0, pos + wd) : ctx.createLinearGradient(pos - wd, 0, pos + wd, 0);
      const a = 0.05 * amount + 0.015;
      g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(0.42, `rgba(${255 - 40},${255 - 40},${255 - 42},${a * 0.7})`);
      g.addColorStop(0.5, `rgba(70,66,60,${a * 1.3})`); g.addColorStop(0.58, `rgba(255,255,255,0)`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      if (horiz) ctx.fillRect(0, pos - wd, L, 2 * wd); else ctx.fillRect(pos - wd, 0, 2 * wd, L);
      // arête claire
      ctx.globalCompositeOperation = 'source-over';
      ctx.strokeStyle = `rgba(255,255,255,${0.18 * amount + 0.04})`; ctx.lineWidth = 0.35 * k;
      ctx.beginPath();
      for (let t = 0; t <= L; t += 25 * k) {
        const off = rng.tgauss() * 0.12 * k;
        const x = horiz ? t : pos + 0.6 * k + off, y = horiz ? pos + 0.6 * k + off : t;
        t === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    // frottements (graphite / paume)
    ctx.globalCompositeOperation = 'multiply';
    const nb = Math.round(1 + amount * 4);
    for (let i = 0; i < nb; i++) {
      const x = rng.range(0.1, 0.95) * W, y = rng.range(0.15, 0.97) * H, r = rng.range(5, 16) * k;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      const a = rng.range(0.025, 0.07) * (0.4 + amount);
      g.addColorStop(0, `rgba(92,92,104,${a})`); g.addColorStop(1, 'rgba(92,92,104,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, r * rng.range(1, 2.4), r, rng.range(0, 3.14), 0, 6.283); ctx.fill();
    }
    // poussières et micro-points
    ctx.globalCompositeOperation = 'source-over';
    const nd = Math.round(10 + amount * 50);
    for (let i = 0; i < nd; i++) {
      ctx.fillStyle = `rgba(60,55,50,${rng.range(0.1, 0.4)})`;
      ctx.beginPath(); ctx.arc(rng.range(0, W), rng.range(0, H), rng.range(0.08, 0.3) * k, 0, 6.283); ctx.fill();
    }
    // cheveu occasionnel
    if (rng.chance(0.25 * amount)) {
      ctx.strokeStyle = 'rgba(50,40,35,0.22)'; ctx.lineWidth = 0.15 * k; ctx.beginPath();
      const x = rng.range(0.1, 0.9) * W, y = rng.range(0.1, 0.9) * H;
      ctx.moveTo(x, y); ctx.bezierCurveTo(x + 8 * k, y - 5 * k, x + 16 * k, y + 9 * k, x + 28 * k, y + 1 * k); ctx.stroke();
    }
    ctx.restore();
  }

  const tick = () => new Promise((r) => setTimeout(r, 0));

  /**
   * Filigrane de l'offre gratuite : une ligne discrète, en bas de la page, tracée avec le moteur lui-même (aucune police système
   * requise côté serveur), en gris, multipliée sur la page AVANT scan/photo (il subit donc la même prise de vue que le papier).
   * Ne touche jamais au contenu : il tient dans la marge basse.
   */
  function stampWatermark(cv, o, seed) {
    const { styles, synth, ink, paper, prng } = HW;
    const k = o.pxPerMm, W = cv.width, H = cv.height;
    const S = styles.resolve('script', {});
    const Wr = synth.createWriter(S, seed + '/wm');
    const txt = String(o.watermark === true ? 'Fait avec Manuscrit · version gratuite' : o.watermark).slice(0, 60);
    const words = txt.split(/\s+/).filter(Boolean).map((t, i) => synth.synthWord(Wr, t, i, 0));
    const sc = 2.1, gap = 0.9;                                       // mm par x-height : petit mais lisible
    const total = words.reduce((a, w) => a + w.w + gap, -gap), wMm = total * sc;
    const lay = paper.makeCanvas(W, H), lx = lay.getContext('2d');
    lx.fillStyle = '#fff'; lx.fillRect(0, 0, W, H);
    const env = { pxPerMm: k, S, rng: prng.makeRng(seed + '/wmink'), noise: prng.makeNoise1D(seed + '/wmn'), penMm: 0.3, pen: ink.PENS.ballpoint };
    let x = (W / k - wMm) / 2;
    const items = words.map((word) => { const it = { word, x, y: H / k - 5.5, ang: 0, sc, penMul: 1 }; x += (word.w + gap) * sc; return it; });
    ink.drawItems(lx, items, env);
    const g = cv.getContext('2d');
    g.save();
    g.globalCompositeOperation = 'multiply';
    g.globalAlpha = 0.55;
    g.drawImage(lay, 0, 0);
    g.restore();
    lay.width = 0;
  }

  /**
   * @param doc  document de layout (buildDocument)
   * @param pageIdx index de page
   * @param o    { pxPerMm, inkColor, pen:'ballpoint'|'gel'|'felt'|'fountain'|'pencil', seed, age, mode:'photo'|'scan', strength, desk, manip, penMm, watermark: false|true|'texte', yield }
   */
  async function renderPage(doc, pageIdx, o) {
    const { prng, paper, ink, photo } = HW;
    const P = doc.paper, k = o.pxPerMm, S = doc.S;
    const pg = doc.pages[pageIdx];
    const seed = String(o.seed);
    const Y = o.yield === false ? null : (o.yield || tick);

    const pcv = paper.renderPaper(P, { pxPerMm: k, seed, pageIdx, age: o.age || 0 });
    const W = pcv.width, H = pcv.height;
    const pctx = pcv.getContext('2d', { willReadFrequently: true });
    if (Y) await Y();

    const icv = paper.makeCanvas(W, H);
    const ictx = icv.getContext('2d', { willReadFrequently: true });
    ictx.fillStyle = '#fff'; ictx.fillRect(0, 0, W, H);
    const pen = ink.penById(o.pen);
    const env = { pxPerMm: k, S, rng: prng.makeRng(seed + '/ink/' + pageIdx), noise: prng.makeNoise1D(seed + '/ink'), penMm: o.penMm || pen.mm, pen };
    ink.drawItems(ictx, pg.items.concat(pg.decor), env);
    if (Y) await Y();

    // surligneurs : posés sur le papier AVANT l'encre (la multiplication est commutative ; le stylo reste lisible par-dessus)
    if (pg.hl && pg.hl.length && HW.marker) {
      const hcv = paper.makeCanvas(W, H), hctx = hcv.getContext('2d', { willReadFrequently: true });
      hctx.fillStyle = '#fff'; hctx.fillRect(0, 0, W, H);
      HW.marker.drawHighlights(hctx, pg.hl, { pxPerMm: k, rng: prng.makeRng(seed + '/hl/' + pageIdx) });
      multiplyLayer(pctx, hctx, W, H, prng.makeRng(seed + '/hlg/' + pageIdx));
      hcv.width = 0;
      if (Y) await Y();
    }
    const tint = ink.penTint(pen, o.inkColor, (ink.INKS[o.inkColor] || ink.INKS.bleu).tint);
    const wantMask = true;
    const mask = composite(pctx, ictx, W, H, tint, prng.makeRng(seed + '/pores/' + pageIdx), wantMask, pen);
    traces(pctx, W, H, k, prng.makeRng(seed + '/traces/' + pageIdx), o.manip || 0, o.mode !== 'scan');
    if (Y) await Y();

    if (o.watermark) stampWatermark(pcv, o, seed + '/' + pageIdx);       // sur la page, avant la prise de vue : il en suit la perspective
    const out = o.mode === 'scan' ? await photo.render(pcv, { seed: seed + '/' + pageIdx, strength: o.strength == null ? 0.7 : o.strength, geometry: false, lid: o.lid, mask, inkTint: tint, showThrough: o.showThrough, pxPerMm: k, makeCanvas: paper.makeCanvas, yield: Y })
      : await photo.render(pcv, { seed: seed + '/' + pageIdx, strength: o.strength == null ? 0.7 : o.strength, desk: o.desk, manip: o.manip || 0, pxPerMm: k, makeCanvas: paper.makeCanvas, yield: Y, mask });
    return out;
  }

  HW.render = { renderPage };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.render;
})(typeof window !== 'undefined' ? window : globalThis);
