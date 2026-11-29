/* marker.js — surligneur.
 *
 * Couche RGB « multiplicative » posée SOUS l'écriture (le stylo reste lisible par-dessus). Un vrai surligneur : bande à bords
 * légèrement irréguliers, bouts en biseau, 1 à 2 passages qui se chevauchent (le recouvrement fonce), traînées le long du geste,
 * accumulation d'encre aux extrémités et léger débord dans les fibres. Le canvas reçu est blanc ; l'appelant le multiplie sur le papier.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // Couleur à PLEINE couverture (facteur multiplicatif RGB). À ~55-60 % de couverture, elle donne la teinte d'un vrai
  // surligneur fluorescent sur papier blanc.
  const COLORS = {
    yellow: [255, 232, 20],
    pink: [255, 105, 185],
    green: [115, 236, 75],
    blue: [70, 192, 255],
    orange: [255, 158, 38],
  };
  const rgba = (c, a) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + a.toFixed(3) + ')';

  function drawOne(ctx, sh, k, R) {
    const col = COLORS[sh.color] || COLORS.yellow;
    const xh = sh.xh, h = 1.9 * xh * k;                              // hauteur de la bande (px)
    const vTop = -1.45 * xh * k;                                     // en repère local : la ligne de base est v = 0, le haut est négatif
    const uS = -0.18 * xh * k + R.tgauss() * 0.04 * xh * k;
    const uE = (sh.w + 0.22 * xh) * k + R.tgauss() * 0.05 * xh * k;
    ctx.save();
    ctx.translate(sh.x * k, sh.y * k);
    ctx.rotate(-sh.ang);
    const passes = [{ vt: vTop, u0: uS, u1: uE, a: 0.56 + R.range(-0.03, 0.04) }];
    if (R.chance(0.5)) {                                             // 2e passage partiel, décalé : le recouvrement fonce
      const off = (R.chance(0.5) ? 1 : -1) * R.range(0.18, 0.3) * h;
      const len = R.range(0.35, 0.8) * (uE - uS), start = uS + R.range(0, uE - uS - len);
      passes.push({ vt: vTop + off, u0: start, u1: start + len, a: 0.34 + R.range(0, 0.1) });
    }
    for (const p of passes) {
      const vb = p.vt + h, span = p.u1 - p.u0, bevel = Math.min(0.2 * h, span * 0.3);
      const n = Math.max(6, Math.round(span / (2.2 * k)));
      const phT = R.range(0, 6.28), phB = R.range(0, 6.28), aT = R.range(0.012, 0.03) * h, aB = R.range(0.012, 0.03) * h;
      const top = (u) => p.vt + aT * Math.sin((u - p.u0) / (h * 1.7) + phT) + aT * 0.5 * Math.sin((u - p.u0) / (h * 0.55) + phT * 2);
      const bot = (u) => vb + aB * Math.sin((u - p.u0) / (h * 1.9) + phB) + aB * 0.5 * Math.sin((u - p.u0) / (h * 0.6) + phB * 3);
      const poly = [];
      for (let i = 0; i <= n; i++) { const u = p.u0 + bevel + (span - bevel) * (i / n); poly.push([u, top(u)]); }
      poly.push([p.u1 + 0.04 * h, top(p.u1) + 0.3 * h]);              // bout droit : biseau de la pointe plate
      for (let i = n; i >= 0; i--) { const u = p.u0 + (span - bevel) * (i / n); poly.push([u, bot(u)]); }
      poly.push([p.u0 - 0.03 * h, bot(p.u0) - 0.3 * h]);              // bout gauche
      const path = () => { ctx.beginPath(); poly.forEach((q, i) => (i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1]))); ctx.closePath(); };
      ctx.lineJoin = 'round';
      path(); ctx.fillStyle = rgba(col, p.a); ctx.fill();
      // bords un peu plus chargés (l'encre s'accumule), puis léger débord dans les fibres
      path(); ctx.strokeStyle = rgba(col, 0.07); ctx.lineWidth = 0.16 * k; ctx.stroke();
      path(); ctx.strokeStyle = rgba(col, 0.06); ctx.lineWidth = 0.5 * k; ctx.stroke();
      // traînées le long du geste
      const ns = 3 + R.int(4);
      for (let i = 0; i < ns; i++) {
        const v = p.vt + R.range(0.1, 0.9) * h, a = p.u0 + R.range(0, 0.5) * span, b = a + R.range(0.25, 0.7) * span;
        ctx.beginPath(); ctx.moveTo(a, v); ctx.lineTo(Math.min(b, p.u1), v + R.tgauss() * 0.01 * h);
        ctx.strokeStyle = rgba(col, R.range(0.03, 0.07)); ctx.lineWidth = R.range(0.2, 0.55) * k; ctx.stroke();
      }
      // accumulation d'encre aux deux extrémités du passage
      for (const ue of [p.u0 + bevel * 0.5, p.u1 - bevel * 0.5]) {
        ctx.beginPath(); ctx.ellipse(ue, p.vt + h / 2, 0.45 * k, h * 0.46, 0, 0, 6.2832);
        ctx.fillStyle = rgba(col, 0.06); ctx.fill();
      }
    }
    ctx.restore();
  }

  /** @param ctx canvas RGB BLANC ; @param shapes [{ color, x, y, w, ang, xh }] en mm ; @param env { pxPerMm, rng } */
  function drawHighlights(ctx, shapes, env) {
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    shapes.forEach((sh, i) => drawOne(ctx, sh, env.pxPerMm, env.rng.fork('h' + i)));
    ctx.restore();
  }

  HW.marker = { COLORS, drawHighlights };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.marker;
})(typeof window !== 'undefined' ? window : globalThis);
