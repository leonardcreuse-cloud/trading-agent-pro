/* paper.js — génération procédurale du papier (page plate, sans encre).
 * Fibres, grain, nuages de luminosité, réglures imprimées (légèrement irrégulières), jaunissement,
 * taches, en-tête d'examen. Tout est piloté par une graine → reproductible.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const prng = HW.prng || (typeof require !== 'undefined' ? require('./prng.js') : null);
  const papers = HW.papers || (typeof require !== 'undefined' ? require('./papers.js') : null);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  const RULE_COLORS = {
    seyes: { fine: [132, 118, 205], bold: [112, 98, 195], vert: [150, 138, 215], margin: [226, 96, 118] },
    grid: { fine: [128, 170, 214], bold: [128, 170, 214], vert: [128, 170, 214], margin: [226, 110, 126] },
    ruled: { fine: [112, 148, 206], bold: [112, 148, 206], vert: [112, 148, 206], margin: [226, 96, 118] },
  };

  function makeCanvas(w, h) {
    if (typeof document !== 'undefined') { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
    return new OffscreenCanvas(w, h);
  }

  /** Renvoie un canvas W×H (page A4 à plat). */
  function renderPaper(P, o) {
    const k = o.pxPerMm, W = Math.round(P.w * k), H = Math.round(P.h * k);
    const seed = o.seed + '/paper/' + (o.pageIdx || 0);
    const rng = prng.makeRng(seed);
    const age = clamp(Math.max(o.age || 0, P.age || 0), 0, 1);
    const cv = makeCanvas(W, H);
    const ctx = cv.getContext('2d', { willReadFrequently: true });

    // 1) teinte de base
    const white = [247, 246, 242], yellow = [236, 222, 178];
    const base = mix3(white, yellow, age);
    ctx.fillStyle = `rgb(${base[0] | 0},${base[1] | 0},${base[2] | 0})`;
    ctx.fillRect(0, 0, W, H);

    // 2) « formation » du papier : mottling très fin (1–3 mm) et très peu contrasté. Les gros nuages sombres
    //    (7–30 mm) faisaient un bruit de Perlin visible : réservés au papier vieilli.
    cloud(ctx, W, H, rng, 0.012 + age * 0.05, 7);
    cloud(ctx, W, H, rng, 0.009 + age * 0.02, 28);
    cloud(ctx, W, H, rng, 0.016, Math.round(P.w / 2.2));
    cloud(ctx, W, H, rng, 0.012, Math.round(P.w / 0.9));

    // 3) fibres
    fibres(ctx, W, H, k, rng, age);

    // 4) réglures / quadrillage
    ruling(ctx, P, k, rng, o);

    // 5) en-tête d'examen
    if (P.header && (o.pageIdx || 0) === 0) examHeader(ctx, P, k, rng);

    // 6) vieillissement : bords, taches, piqûres
    if (age > 0.02) aging(ctx, W, H, k, rng, age);

    // 7) grain fin (pixel)
    grain(ctx, W, H, rng, 2.4 + age * 1.2);
    return cv;
  }

  /** Nuages de luminosité : petite image de bruit étirée (interpolation bilinéaire GPU), en multiplication. */
  function cloud(ctx, W, H, rng, amp, cells) {
    const tw = cells, th = Math.max(2, Math.round(cells * H / W));
    const tiny = makeCanvas(tw + 2, th + 2);
    const tc = tiny.getContext('2d');
    const id = tc.createImageData(tw + 2, th + 2);
    for (let i = 0; i < id.data.length; i += 4) {
      const v = 255 * (1 - amp * rng.next());
      id.data[i] = v; id.data[i + 1] = v * 0.998; id.data[i + 2] = v * 0.99; id.data[i + 3] = 255;
    }
    tc.putImageData(id, 0, 0);
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tiny, 0.5, 0.5, tw + 0.5, th + 0.5, 0, 0, W, H);
    ctx.restore();
  }

  function fibres(ctx, W, H, k, rng, age) {
    const area = (W / k) * (H / k);
    const n = Math.round(area * 0.16);
    ctx.save();
    ctx.lineCap = 'round';
    for (let i = 0; i < n; i++) {
      const x = rng.range(0, W), y = rng.range(0, H);
      const len = rng.range(0.7, 3.2) * k, a = rng.range(0, 6.283), bend = rng.range(-0.7, 0.7);
      const dark = rng.chance(0.55);
      const al = rng.range(0.015, 0.05);
      ctx.strokeStyle = dark ? `rgba(110,98,80,${al})` : `rgba(255,255,255,${al * 1.6})`;
      ctx.lineWidth = rng.range(0.1, 0.22) * k;
      ctx.beginPath();
      ctx.moveTo(x, y);
      const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len;
      const mx = (x + ex) / 2 + Math.cos(a + 1.57) * len * bend * 0.4, my = (y + ey) / 2 + Math.sin(a + 1.57) * len * bend * 0.4;
      ctx.quadraticCurveTo(mx, my, ex, ey);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---------------------------------------------------------------- réglures
  function line(ctx, x0, y0, x1, y1, w, col, al, rng, k, seg) {
    // tracé par segments d'opacité légèrement différente (irrégularité d'impression)
    const L = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.round(L / (seg || 60 * k)));
    ctx.lineWidth = w;
    ctx.lineCap = 'butt';
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n;
      const a = clamp(al * (0.88 + rng.next() * 0.2), 0, 1);
      ctx.strokeStyle = `rgba(${col[0]},${col[1]},${col[2]},${a})`;
      ctx.beginPath();
      ctx.moveTo(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0);
      ctx.lineTo(x0 + (x1 - x0) * t1 + (i < n - 1 ? 0.3 : 0), y0 + (y1 - y0) * t1);
      ctx.stroke();
    }
  }

  function ruling(ctx, P, k, rng, o) {
    const r = P.rule;
    if (!r) return;
    const W = P.w, H = P.h;
    const C = RULE_COLORS[r.kind];
    const first = (o.pageIdx || 0) === 0;
    const top = P.header && first ? 74 : 0;
    ctx.save();
    ctx.beginPath(); ctx.rect(0, top * k, W * k, (H - top) * k); ctx.clip();
    if (r.kind === 'seyes') {
      // horizontales : fines tous les 2 mm, plus marquées tous les 8 mm (lignes d'écriture)
      const y0 = (first && r.firstPageY0 ? r.firstPageY0 : r.y0);
      const yStart = y0 - 8 * Math.ceil((y0 - top) / 8);
      for (let y = yStart; y < H; y += 2) {
        const idx = Math.round((y - y0) / 2);
        const bold = idx % 4 === 0;
        line(ctx, 0, y * k, W * k, y * k, (bold ? 0.17 : 0.1) * k, bold ? C.bold : C.fine, bold ? 0.5 : 0.27, rng, k);
      }
      // verticales tous les 8 mm, calées sur la marge
      const mx = P.margin ? P.margin.x : 28;
      for (let x = mx - 8 * Math.floor(mx / 8); x < W; x += 8) {
        if (Math.abs(x - mx) < 0.1) continue;
        line(ctx, x * k, top * k, x * k, H * k, 0.1 * k, C.vert, 0.26, rng, k);
      }
    } else if (r.kind === 'grid') {
      for (let y = r.y0 % 5; y < H; y += 5) line(ctx, 0, y * k, W * k, y * k, 0.11 * k, C.fine, 0.34, rng, k);
      for (let x = 5; x < W; x += 5) line(ctx, x * k, 0, x * k, H * k, 0.11 * k, C.fine, 0.34, rng, k);
    } else if (r.kind === 'ruled') {
      for (let y = r.y0; y < H - 6; y += r.pitch) line(ctx, 0, y * k, W * k, y * k, 0.14 * k, C.fine, 0.46, rng, k);
    }
    if (P.margin) line(ctx, P.margin.x * k, 0, P.margin.x * k, H * k, 0.26 * k, C.margin, 0.62, rng, k);
    ctx.restore();
  }

  // ---------------------------------------------------------------- en-tête d'examen
  function examHeader(ctx, P, k, rng) {
    ctx.save();
    const ink = 'rgba(38,44,78,0.88)', soft = 'rgba(38,44,78,0.55)';
    const font = (px, w) => `${w || 400} ${px * k}px "Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif`;
    ctx.strokeStyle = ink; ctx.lineWidth = 0.35 * k;
    rr(ctx, 12 * k, 11 * k, 186 * k, 60 * k, 2.2 * k); ctx.stroke();
    ctx.fillStyle = ink; ctx.font = font(4.4, 700); ctx.textBaseline = 'alphabetic';
    ctx.fillText('COPIE D’EXAMEN', 16 * k, 19 * k);
    ctx.font = font(2.6, 400); ctx.fillStyle = soft;
    ctx.fillText('Anonymat — ne rien écrire au-dessus de ce cadre', 16 * k + 62 * k, 19 * k);
    ctx.strokeStyle = soft; ctx.lineWidth = 0.18 * k;
    ctx.beginPath(); ctx.moveTo(12 * k, 21.5 * k); ctx.lineTo(198 * k, 21.5 * k); ctx.stroke();
    const labelX = { nom: 16, prenom: 114, numero: 16, date: 114, epreuve: 16 };
    ctx.font = font(3.3, 500);
    for (const f of papers.headerFields) {
      ctx.fillStyle = ink;
      ctx.fillText(f.label + ' :', labelX[f.key] * k, f.y * k);
      ctx.strokeStyle = soft; ctx.lineWidth = 0.2 * k;
      ctx.setLineDash([0.5 * k, 0.8 * k]);
      ctx.beginPath(); ctx.moveTo(f.x * k, (f.y + 0.8) * k); ctx.lineTo((f.x + f.w) * k, (f.y + 0.8) * k); ctx.stroke();
      ctx.setLineDash([]);
    }
    // case note
    ctx.strokeStyle = ink; ctx.lineWidth = 0.3 * k;
    rr(ctx, 150 * k, 59.5 * k, 44 * k, 9 * k, 1.4 * k); ctx.stroke();
    ctx.fillStyle = ink; ctx.font = font(3.3, 500);
    ctx.fillText('Note :', 153 * k, 65.4 * k);
    ctx.fillText('/ 20', 183 * k, 65.4 * k);
    ctx.fillStyle = soft; ctx.font = font(2.7, 400);
    ctx.fillText('Appréciation du correcteur', 16 * k, 65.2 * k);
    ctx.restore();
  }
  function rr(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.lineTo(x + w - r, y); ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r); ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h); ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.closePath();
  }

  // ---------------------------------------------------------------- vieillissement
  function aging(ctx, W, H, k, rng, age) {
    ctx.save();
    // assombrissement/jaunissement vers les bords
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.56);
    g.addColorStop(0, 'rgba(150,110,50,0)');
    g.addColorStop(0.75, `rgba(150,108,48,${0.1 * age})`);
    g.addColorStop(1, `rgba(120,80,30,${0.32 * age})`);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // bandes de bord
    const e = 6 * k;
    for (const [x0, y0, x1, y1, rx, ry, rw, rh] of [[0, 0, e, 0, 0, 0, e, H], [W, 0, W - e, 0, W - e, 0, e, H], [0, 0, 0, e, 0, 0, W, e], [0, H, 0, H - e, 0, H - e, W, e]]) {
      const lg = ctx.createLinearGradient(x0, y0, x1, y1);
      lg.addColorStop(0, `rgba(140,100,45,${0.22 * age})`); lg.addColorStop(1, 'rgba(140,100,45,0)');
      ctx.fillStyle = lg; ctx.fillRect(rx, ry, rw, rh);
    }
    // taches (café, humidité)
    ctx.globalCompositeOperation = 'multiply';
    const ns = Math.round(2 + age * 4);
    for (let i = 0; i < ns; i++) {
      const x = rng.range(0, W), y = rng.range(0, H), r = rng.range(8, 35) * k;
      const sg = ctx.createRadialGradient(x, y, r * 0.2, x, y, r);
      const a = rng.range(0.03, 0.09) * age;
      sg.addColorStop(0, `rgba(160,120,60,${a * 0.4})`); sg.addColorStop(0.8, `rgba(150,105,50,${a})`); sg.addColorStop(1, 'rgba(150,105,50,0)');
      ctx.fillStyle = sg; ctx.beginPath(); ctx.ellipse(x, y, r, r * rng.range(0.6, 1), rng.range(0, 3), 0, 6.283); ctx.fill();
    }
    // piqûres (rousseurs)
    ctx.globalCompositeOperation = 'source-over';
    const nf = Math.round(age * 140);
    for (let i = 0; i < nf; i++) {
      const x = rng.range(0, W), y = rng.range(0, H), r = rng.range(0.15, 0.55) * k;
      ctx.fillStyle = `rgba(140,90,40,${rng.range(0.08, 0.28)})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 6.283); ctx.fill();
    }
    ctx.restore();
  }

  /** Grain fin : bruit luminance pixel par pixel (xorshift, déterministe). */
  function grain(ctx, W, H, rng, amp) {
    const id = ctx.getImageData(0, 0, W, H), d = id.data;
    let h = (rng.int(2147483647) | 1) >>> 0;
    for (let i = 0; i < d.length; i += 4) {
      h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
      const n = ((h & 255) - 127.5) * (amp / 127.5);
      d[i] += n; d[i + 1] += n; d[i + 2] += n * 0.9;
    }
    ctx.putImageData(id, 0, 0);
  }

  HW.paper = { renderPaper, makeCanvas };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.paper;
})(typeof window !== 'undefined' ? window : globalThis);
