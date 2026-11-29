/* photo.js — simule la photo d'une feuille posée sur un bureau, prise au smartphone (modèle physique).
 *
 * 1. Caméra à sténopé : roulis / tangage / lacet → homographie ; cadrage « main levée » (feuille parfois rognée).
 * 2. Relief de la feuille (champ de hauteur en mm) : courbure, ondulations, bords soulevés, PLIS en creux/arête.
 *    Les normales donnent l'éclairage (lampe directionnelle + ambiance), la parallaxe des lignes et l'ombre portée.
 * 3. Micro-relief du papier (grain FIN en lumière rasante) et encre légèrement en creux (« emboss »).
 * 4. Lumière : dégradé de fenêtre, ombre d'un bord de téléphone/bras (pénombre large), ombre de la main,
 *    reflet allongé, teinte chaude dans la lumière / froide dans l'ombre, vignettage.
 * 5. Bords de la feuille : coins arrondis, tranche éclairée ou sombre selon la lampe, ombre de contact.
 * 6. Traitement type smartphone : « clarté » locale (HDR), profondeur de champ réelle, bruit luminance + chroma,
 *    recompression JPEG.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const prng = HW.prng || (typeof require !== 'undefined' ? require('./prng.js') : null);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const D2R = Math.PI / 180;

  function mul3(A, B) {
    const R = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    return R;
  }
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const id = 1 / (a * A + b * B + c * C);
    return [A * id, -(b * i - c * h) * id, (b * f - c * e) * id, B * id, (a * i - c * g) * id, -(a * f - c * d) * id, C * id, -(a * h - b * g) * id, (a * e - b * d) * id];
  }
  function rotation(roll, pitch, yaw) {
    const cz = Math.cos(roll), sz = Math.sin(roll), cx = Math.cos(pitch), sx = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    return mul3([cz, -sz, 0, sz, cz, 0, 0, 0, 1], mul3([1, 0, 0, 0, cx, -sx, 0, sx, cx], [cy, 0, sy, 0, 1, 0, -sy, 0, cy]));
  }

  const DESKS = { wood: { name: 'Bureau en bois' }, white: { name: 'Bureau blanc' }, dark: { name: 'Bureau sombre' } };

  // ---------------------------------------------------------------- flou (somme glissante, RGBA)
  function boxH(src, dst, w, h, r) {
    const inv = 1 / (2 * r + 1);
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      let sr = 0, sg = 0, sb = 0;
      for (let x = -r; x <= r; x++) { const xx = x < 0 ? 0 : x >= w ? w - 1 : x, p = row + xx * 4; sr += src[p]; sg += src[p + 1]; sb += src[p + 2]; }
      for (let x = 0; x < w; x++) {
        const p = row + x * 4;
        dst[p] = sr * inv; dst[p + 1] = sg * inv; dst[p + 2] = sb * inv; dst[p + 3] = 255;
        const pa = row + (x + r + 1 >= w ? w - 1 : x + r + 1) * 4, pb = row + (x - r < 0 ? 0 : x - r) * 4;
        sr += src[pa] - src[pb]; sg += src[pa + 1] - src[pb + 1]; sb += src[pa + 2] - src[pb + 2];
      }
    }
  }
  function boxV(src, dst, w, h, r) {
    const inv = 1 / (2 * r + 1), st = w * 4, sums = new Float32Array(w * 3);
    for (let y = -r; y <= r; y++) { const yy = y < 0 ? 0 : y >= h ? h - 1 : y, row = yy * st; for (let x = 0; x < w; x++) { const p = row + x * 4, q = x * 3; sums[q] += src[p]; sums[q + 1] += src[p + 1]; sums[q + 2] += src[p + 2]; } }
    for (let y = 0; y < h; y++) {
      const row = y * st, ra = (y + r + 1 >= h ? h - 1 : y + r + 1) * st, rb = (y - r < 0 ? 0 : y - r) * st;
      for (let x = 0; x < w; x++) {
        const p = row + x * 4, q = x * 3;
        dst[p] = sums[q] * inv; dst[p + 1] = sums[q + 1] * inv; dst[p + 2] = sums[q + 2] * inv; dst[p + 3] = 255;
        sums[q] += src[ra + x * 4] - src[rb + x * 4]; sums[q + 1] += src[ra + x * 4 + 1] - src[rb + x * 4 + 1]; sums[q + 2] += src[ra + x * 4 + 2] - src[rb + x * 4 + 2];
      }
    }
  }
  /** ≈ flou gaussien d'écart-type sigma : deux passes de boîte séparables. */
  function gaussBlur(src, dst, tmp, w, h, sigma) {
    const r = Math.max(1, Math.round(sigma * 0.95));
    boxH(src, tmp, w, h, r); boxV(tmp, dst, w, h, r);
    boxH(dst, tmp, w, h, r); boxV(tmp, dst, w, h, r);
  }

  /**
   * « Clarté » locale (tone mapping HDR des smartphones) : renforce le contraste à l'échelle de quelques mm
   * (ombres de plis, grain, ondulations) sans toucher aux grands dégradés. Flou grossier calculé sur une version réduite.
   */
  function localContrast(out, w, h, amount, radiusPx) {
    const f = Math.max(4, Math.round(radiusPx / 3));
    const sw = Math.ceil(w / f), sh = Math.ceil(h / f);
    const small = new Uint8ClampedArray(sw * sh * 4), sTmp = new Uint8ClampedArray(sw * sh * 4), sBlur = new Uint8ClampedArray(sw * sh * 4);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let r = 0, g = 0, b = 0, n = 0;
      for (let yy = y * f; yy < Math.min(h, y * f + f); yy += 2) for (let xx = x * f; xx < Math.min(w, x * f + f); xx += 2) { const p = (yy * w + xx) * 4; r += out[p]; g += out[p + 1]; b += out[p + 2]; n++; }
      const q = (y * sw + x) * 4; small[q] = r / n; small[q + 1] = g / n; small[q + 2] = b / n; small[q + 3] = 255;
    }
    gaussBlur(small, sBlur, sTmp, sw, sh, Math.max(1, radiusPx / f * 0.9));
    for (let y = 0; y < h; y++) {
      const fy = clamp((y + 0.5) / f - 0.5, 0, sh - 1.001), y0 = fy | 0, ay = fy - y0;
      for (let x = 0; x < w; x++) {
        const fx = clamp((x + 0.5) / f - 0.5, 0, sw - 1.001), x0 = fx | 0, ax = fx - x0;
        const q = (y0 * sw + x0) * 4, q2 = q + sw * 4;
        const a00 = (1 - ax) * (1 - ay), a10 = ax * (1 - ay), a01 = (1 - ax) * ay, a11 = ax * ay;
        const p = (y * w + x) * 4;
        for (let c = 0; c < 3; c++) {
          const low = sBlur[q + c] * a00 + sBlur[q + 4 + c] * a10 + sBlur[q2 + c] * a01 + sBlur[q2 + 4 + c] * a11;
          const d = out[p + c] - low;
          const ad = d < 0 ? -d : d;
          // anti-halo : pas de renforcement près d'un bord très contrasté (feuille claire sur bureau), sinon un « cadre » apparaît
          out[p + c] += amount * d * (1 - smooth(18, 46, ad));
        }
      }
    }
  }


  // ---------------------------------------------------------------- objets flous au bord du cadre (bureau)
  function makeObjects(rng, outW, outH, s, clutter) {
    const list = [];
    // Désactivé par défaut : testés, les objets flous de bord de cadre faisaient plus souvent « défaut de rendu » que « bureau réel ».
    const n = (clutter && s > 0.25) ? rng.int(3) + (rng.chance(0.4) ? 1 : 0) : 0;
    const palette = [[62, 60, 58], [112, 102, 90], [172, 162, 148], [80, 86, 82], [46, 46, 50], [150, 122, 92]];   // tons neutres : jamais de couleur saturée
    for (let i = 0; i < n; i++) {
      const side = rng.int(4), kind = rng.pick(['rect', 'rect', 'ellipse', 'pen']);
      const col = rng.pick(palette), blur = (0.018 + rng.range(0, 0.02)) * outH;
      const along = rng.range(0.1, 0.9);
      let o;
      if (kind === 'pen') {
        const L = rng.range(0.28, 0.5) * outH, ang = (side < 2 ? Math.PI / 2 : 0) + rng.tgauss() * 0.28;
        const cx = side === 0 ? rng.range(0.0, 0.05) * outW : side === 1 ? rng.range(0.95, 1.0) * outW : along * outW;
        const cy = side === 2 ? rng.range(0.0, 0.04) * outH : side === 3 ? rng.range(0.96, 1.0) * outH : along * outH;
        o = { kind, cx, cy, ca: Math.cos(ang), sa: Math.sin(ang), half: L / 2, r: rng.range(0.005, 0.009) * outH, col: rng.pick([[44, 58, 92], [30, 30, 32], [170, 170, 174]]), blur };
      } else if (kind === 'ellipse') {
        const r = rng.range(0.05, 0.1) * outH;
        const cx = side === 0 ? -r * rng.range(0.1, 0.5) : side === 1 ? outW + r * rng.range(0.1, 0.5) : along * outW;
        const cy = side === 2 ? -r * rng.range(0.1, 0.5) : side === 3 ? outH + r * rng.range(0.1, 0.5) : along * outH;
        o = { kind, cx, cy, ax: r, ay: r * rng.range(0.7, 1), col, blur };
      } else {
        const hw = rng.range(0.08, 0.2) * outW, hh = rng.range(0.1, 0.22) * outH, ang = rng.tgauss() * 0.1;
        const cx = side === 0 ? -hw + rng.range(0.01, 0.08) * outW : side === 1 ? outW + hw - rng.range(0.01, 0.08) * outW : along * outW;
        const cy = side === 2 ? -hh + rng.range(0.01, 0.06) * outH : side === 3 ? outH + hh - rng.range(0.01, 0.06) * outH : along * outH;
        o = { kind, cx, cy, hw, hh, ca: Math.cos(ang), sa: Math.sin(ang), rad: rng.range(0.005, 0.02) * outH, col, blur };
      }
      list.push(o);
    }
    return list;
  }
  /** Couverture (0..1) d'un objet flou au pixel (x,y) : distance signée adoucie par le flou de mise au point. */
  function objCover(ob, x, y) {
    let d;
    const dx = x - ob.cx, dy = y - ob.cy;
    if (ob.kind === 'ellipse') d = (Math.hypot(dx / ob.ax, dy / ob.ay) - 1) * Math.min(ob.ax, ob.ay);
    else if (ob.kind === 'pen') {
      const t = clamp(dx * ob.ca + dy * ob.sa, -ob.half, ob.half);
      d = Math.hypot(dx - t * ob.ca, dy - t * ob.sa) - ob.r;
    } else {
      const px = Math.abs(dx * ob.ca + dy * ob.sa) - (ob.hw - ob.rad), py = Math.abs(-dx * ob.sa + dy * ob.ca) - (ob.hh - ob.rad);
      d = Math.hypot(Math.max(px, 0), Math.max(py, 0)) + Math.min(Math.max(px, py), 0) - ob.rad;
    }
    return 0.88 * (1 - smooth(-ob.blur, ob.blur, d));
  }

  // ---------------------------------------------------------------- scanner à plat
  /**
   * Simulateur de scanner : feuille légèrement de travers sur la vitre, fond du capot (blanc ou noir), ombre de la
   * tranche, zone mal plaquée près d'un bord (plus sombre), dégradé de lampe, bandes horizontales et traînées
   * verticales du capteur, poussières et poils sur la vitre, accentuation (halo), bruit fin, compression JPEG.
   */
  async function scanSim(flat, o, rng) {
    const W = flat.width, H = flat.height, k = o.pxPerMm;
    const s = clamp(o.strength == null ? 0.7 : o.strength, 0, 1);
    const black = o.lid === 'black';
    const mx = Math.round(W * rng.range(0.014, 0.034) * (0.35 + 0.65 * s)), my = Math.round(mx * rng.range(0.7, 1.3));
    const outW = W + 2 * mx, outH = H + 2 * my;
    const th = (rng.tgauss() * 0.4 + (rng.chance(0.5) ? 0.35 : -0.35)) * D2R * s;       // la feuille n'est jamais parfaitement droite
    const ct = Math.cos(th), st = Math.sin(th);
    const ox = rng.tgauss() * 0.003 * W * s, oy = rng.tgauss() * 0.003 * H * s;
    const cxo = outW / 2 + ox, cyo = outH / 2 + oy;
    const src = flat.getContext('2d').getImageData(0, 0, W, H).data, stride = W * 4;
    const out = new Uint8ClampedArray(outW * outH * 4);

    const lidBase = black ? [12, 12, 14] : [246, 246, 244];
    // « auto-levels » du scanner : le blanc du papier est calé sur celui du capot (sinon la feuille paraît grise)
    let gain = 1;
    {
      const vals = [], step = Math.max(1, Math.floor(W * H / 6000));
      for (let i = 0; i < W * H; i += step) { const p = i * 4, l = (src[p] + src[p + 1] + src[p + 2]) / 3; if (l > 170) vals.push(l); }
      vals.sort((a, b) => a - b);
      if (vals.length > 50) gain = clamp(248 / vals[Math.floor(vals.length * 0.6)], 0.97, 1.3);
    }
    // show-through (transparence du verso) et moiré sur les lignes imprimées
    const mask = o.mask || null, stAlpha = 0.13 * clamp(o.showThrough == null ? 0.4 : o.showThrough, 0, 1) * (0.5 + 0.5 * s);
    const it = o.inkTint || [0.14, 0.21, 0.64], gt = [it[0] * 0.5 + 0.28, it[1] * 0.5 + 0.3, it[2] * 0.5 + 0.3];
    const stX = rng.range(-5, 5) * k, stY = rng.range(-2.5, 2.5) * k;
    const moAmp = 0.28 * s, mfx = 1 / (k * rng.range(5, 11)), mfy = 1 / (k * rng.range(40, 90)), mph = rng.range(0, 6.283);
    const spineSide = rng.int(4), spineAmp = (rng.chance(0.55) ? rng.range(0.03, 0.09) : 0) * s, spineW = rng.range(0.03, 0.08);
    const gAng = rng.range(0, 6.283), gax = Math.cos(gAng), gay = Math.sin(gAng), gAmp = rng.range(0.008, 0.024) * s;
    const tint = [0.992, 1.0, 1.012];
    const lampX = rng.range(-1, 1), lampY = rng.range(-1, 1);
    const shW = Math.max(1, 0.5 * k * (outH / H) * 0.5);                                   // largeur de l'ombre de la tranche (px)
    // défauts du capteur : bandes horizontales (par ligne) et traînées verticales (par colonne)
    const rowOff = new Float32Array(outH), colOff = new Float32Array(outW);
    let rw = 0; for (let y = 0; y < outH; y++) { rw = rw * 0.85 + rng.tgauss() * 0.5; rowOff[y] = rw * 0.8 * (0.3 + s); }
    for (let x = 0; x < outW; x++) colOff[x] = rng.tgauss() * 0.35 * (0.3 + s);
    const streaks = []; const ns = Math.round(1 + 2 * s * rng.next());
    for (let i = 0; i < ns; i++) streaks.push({ x: rng.range(0.05, 0.95) * outW, a: (rng.chance(0.5) ? 1 : -1) * rng.range(0.012, 0.04) * s, w: rng.range(0.6, 1.4) });
    let nh = (rng.int(2147483647) | 1) >>> 0;
    const noiseAmp = 0.9 + 1.4 * s;
    for (let y = 0; y < outH; y++) {
      if (o.yield && (y & 63) === 0) await o.yield();
      for (let x = 0; x < outW; x++) {
        const dx = x - cxo, dy = y - cyo;
        const u = dx * ct + dy * st + W / 2, v = -dx * st + dy * ct + H / 2;
        const dEdge = Math.min(u, W - u, v, H - v);
        const cov = clamp(dEdge + 0.5, 0, 1);
        let r, g, b;
        if (cov > 0) {
          const cxp = clamp(u, 0, W - 1.001), cyp = clamp(v, 0, H - 1.001);
          const ix = cxp | 0, iy = cyp | 0, ax = cxp - ix, ay = cyp - iy, p = iy * stride + ix * 4;
          const a00 = (1 - ax) * (1 - ay), a10 = ax * (1 - ay), a01 = (1 - ax) * ay, a11 = ax * ay;
          r = src[p] * a00 + src[p + 4] * a10 + src[p + stride] * a01 + src[p + stride + 4] * a11;
          g = src[p + 1] * a00 + src[p + 5] * a10 + src[p + stride + 1] * a01 + src[p + stride + 5] * a11;
          b = src[p + 2] * a00 + src[p + 6] * a10 + src[p + stride + 2] * a01 + src[p + stride + 6] * a11;
          const nu = u / W, nv = v / H;
          const dist = spineSide === 0 ? nu : spineSide === 1 ? 1 - nu : spineSide === 2 ? nv : 1 - nv;
          const sh = (1 + gAmp * 2 * ((nu - 0.5) * gax + (nv - 0.5) * gay)) * (1 - spineAmp * Math.exp(-dist / spineW));
          r *= sh * tint[0] * gain; g *= sh * tint[1] * gain; b *= sh * tint[2] * gain;
          if (stAlpha > 0 && mask) {
            const mu = clamp(W - 1 - cxp + stX, 1, W - 2), mv = clamp(cyp + stY, 1, H - 2), mi = (mv | 0) * W + (mu | 0);
            const f = stAlpha * (mask[mi] + mask[mi - 1] + mask[mi + 1] + mask[mi - W] + mask[mi + W]) / (5 * 255);
            if (f > 0) { r *= 1 - f * (1 - gt[0]); g *= 1 - f * (1 - gt[1]); b *= 1 - f * (1 - gt[2]); }
          }
          if (moAmp > 0.01) {
            const lv = (r + g + b) / 3, lineness = clamp((b - r - 3) / 20, 0, 1) * smooth(120, 185, lv);
            if (lineness > 0) { const mo = 1 + moAmp * lineness * (0.5 + 0.5 * Math.sin(6.283 * (u * mfx + v * mfy) + mph)); r *= mo; g *= mo; b *= mo; }
          }
        } else { r = g = b = 0; }
        if (cov < 1) {
          // fond du capot + ombre de la tranche de la feuille (du côté opposé à la lampe)
          const dOut = -dEdge;
          const lampSide = clamp(0.5 + 0.5 * ((u - W / 2) / W * lampX + (v - H / 2) / H * lampY) * 2, 0, 1);
          const shadow = 1 - (black ? 0.0 : 0.055 * s * (0.4 + 0.6 * lampSide)) * Math.exp(-dOut / shW);
          const gradLid = 1 - 0.012 * (y / outH);
          const lr = lidBase[0] * shadow * gradLid, lg = lidBase[1] * shadow * gradLid, lb = lidBase[2] * shadow * gradLid;
          r = r * cov + lr * (1 - cov); g = g * cov + lg * (1 - cov); b = b * cov + lb * (1 - cov);
        }
        nh ^= nh << 13; nh >>>= 0; nh ^= nh >>> 17; nh ^= nh << 5; nh >>>= 0;
        const nl = ((nh & 255) - 127.5) * (noiseAmp / 127.5) + rowOff[y] + colOff[x];
        const q = (y * outW + x) * 4;
        out[q] = r + nl; out[q + 1] = g + nl; out[q + 2] = b + nl; out[q + 3] = 255;
      }
    }
    // traînées verticales (vitre sale)
    for (const sk of streaks) {
      for (let y = 0; y < outH; y++) for (let dx2 = -2; dx2 <= 2; dx2++) {
        const xx = Math.round(sk.x + dx2 + Math.sin(y * 0.0021 + sk.x) * 0.6);
        if (xx < 0 || xx >= outW) continue;
        const wgt = Math.exp(-(dx2 * dx2) / (2 * sk.w * sk.w)) * sk.a * (0.7 + 0.3 * Math.sin(y * 0.013 + sk.x * 3));
        const q = (y * outW + xx) * 4, f = 1 + wgt;
        out[q] *= f; out[q + 1] *= f; out[q + 2] *= f;
      }
    }
    // poussières et poils sur la vitre
    const nDust = Math.round((8 + 30 * s) * (outW * outH) / (1654 * 2339));
    for (let i = 0; i < nDust; i++) {
      const cx = rng.range(0, outW), cy = rng.range(0, outH), rad = rng.range(0.5, 1.8) * (k / 7.87) + 0.4, dk = rng.range(0.1, 0.35) * (black ? -0.6 : 1);
      for (let yy = Math.max(0, (cy - rad - 1) | 0); yy < Math.min(outH, cy + rad + 2); yy++) for (let xx = Math.max(0, (cx - rad - 1) | 0); xx < Math.min(outW, cx + rad + 2); xx++) {
        const d = Math.hypot(xx - cx, yy - cy), a = 1 - smooth(rad * 0.4, rad + 0.6, d);
        if (a <= 0) continue;
        const q = (yy * outW + xx) * 4, f = 1 - dk * a;
        out[q] *= f; out[q + 1] *= f; out[q + 2] *= f;
      }
    }
    if (rng.chance(0.35 * s)) {   // un poil
      let hx = rng.range(0.1, 0.9) * outW, hy = rng.range(0.1, 0.9) * outH, ha = rng.range(0, 6.28);
      for (let t = 0; t < 140 * (k / 7.87); t++) {
        ha += rng.tgauss() * 0.07; hx += Math.cos(ha); hy += Math.sin(ha);
        const xx = hx | 0, yy = hy | 0; if (xx < 0 || yy < 0 || xx >= outW || yy >= outH) break;
        const q = (yy * outW + xx) * 4; out[q] *= 0.78; out[q + 1] *= 0.78; out[q + 2] *= 0.78;
      }
    }
    // accentuation (halo des scanners) : out += a·(out − flou)
    if (s > 0.05) {
      const blurred = new Uint8ClampedArray(out.length), tmp = new Uint8ClampedArray(out.length);
      if (o.yield) await o.yield();
      gaussBlur(out, blurred, tmp, outW, outH, 0.8 * (outH / 1400));
      const a = 0.55 * s;
      for (let i = 0; i < out.length; i += 4) { out[i] += a * (out[i] - blurred[i]); out[i + 1] += a * (out[i + 1] - blurred[i + 1]); out[i + 2] += a * (out[i + 2] - blurred[i + 2]); }
    }
    let cv = o.makeCanvas(outW, outH);
    cv.getContext('2d').putImageData(new ImageData(out, outW, outH), 0, 0);
    if (typeof createImageBitmap === 'function' && cv.toBlob) {
      try {
        const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.9 - 0.07 * s));
        const bmp = await createImageBitmap(blob);
        cv.getContext('2d').drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
      } catch (e) { /* sans recompression */ }
    }
    return cv;
  }

  /**
   * @param flat  canvas de la page plate (papier + encre)
   * @param o     { seed, strength (0..1), desk, manip (0..1), pxPerMm, geometry, makeCanvas, mask?:Uint8Array, yield }
   * @returns     Promise<canvas>
   */
  async function render(flat, o) {
    const W = flat.width, H = flat.height, k = o.pxPerMm;
    const s = clamp(o.strength == null ? 0.7 : o.strength, 0, 1);
    const manip = clamp(o.manip == null ? 0.3 : o.manip, 0, 1);
    const rng = prng.makeRng(o.seed + '/photo');
    if (o.geometry === false) return scanSim(flat, o, rng);

    // ---------------- cadrage et caméra
    const outH = Math.round(H * 1.1), outW = Math.round(outH * 0.75);
    const roll = rng.tgauss() * 2.2 * D2R * s;
    const pitch = (rng.range(5, 11)) * D2R * s * (rng.chance(0.85) ? 1 : -0.5);
    const yaw = rng.tgauss() * 3.2 * D2R * s;
    const f = outH * 1.05;
    const fit = 0.93 * rng.range(0.94, 1.045);
    const Z0 = (f * H) / (fit * outH);
    const tx = rng.tgauss() * 0.02 * W * s, ty = rng.tgauss() * 0.018 * H * s;
    const R = rotation(roll, pitch, yaw);
    const Hm = mul3([f, 0, outW / 2, 0, f, outH / 2, 0, 0, 1], [R[0], R[1], tx, R[3], R[4], ty, R[6], R[7], Z0]);
    const Hi = inv3(Hm);
    const sAA = Z0 / f;

    // ---------------- relief du papier (mm) sur une grille grossière, étendue au-delà de la feuille
    const GX = 193, GY = 265, ex = 0.34, ey = 0.28;
    const Wmm = W / k, Hmm = H / k;
    const dxmm = ((1 + 2 * ex) * Wmm) / (GX - 1), dymm = ((1 + 2 * ey) * Hmm) / (GY - 1);
    const hRawArr = new Float32Array(GX * GY), hArr = new Float32Array(GX * GY), dispU = new Float32Array(GX * GY), dispV = new Float32Array(GX * GY);
    const shade = new Float32Array(GX * GY), shadeD = new Float32Array(GX * GY), glare = new Float32Array(GX * GY), warmArr = new Float32Array(GX * GY);
    const curlAng = rng.range(0, Math.PI), curlAmp = (rng.chance(0.5) ? 1 : -1) * (1.5 + rng.range(0, 4.5)) * s;
    const waves = [0, 1, 2].map(() => ({ fx: rng.range(0.5, 2.4), fy: rng.range(0.5, 2.8), ph: rng.range(0, 6.283), a: rng.range(0.25, 0.9) * s }));
    const lift = [0, 1, 2, 3].map(() => rng.range(0, 1.7) * s * (rng.chance(0.5) ? 1 : 0.3));   // gauche, droite, haut, bas
    const edgeWob = [rng.range(0, 99), rng.range(0, 99)];
    const tileE = prng.makeNoiseTile(o.seed + '/edge', 128, 3);
    // plis (vrais creux/arêtes dans le champ de hauteur → paires lumière/ombre selon la lampe)
    const folds = [];
    if (manip > 0.1 && rng.chance(0.4 + 0.6 * manip)) {
      const mode = rng.pick(['thirds', 'half', 'thirds-h', 'half-h', 'thirds']);
      const mk = (axis, pos) => folds.push({ axis, pos: pos + rng.tgauss() * 0.004, amp: (0.35 + rng.range(0, 0.6)) * (0.4 + manip) * s * (rng.chance(0.5) ? 1 : -1), w: rng.range(1.6, 3.2) });
      if (mode === 'thirds') { mk('u', 1 / 3); mk('u', 2 / 3); } else if (mode === 'half') mk('u', 0.5); else if (mode === 'thirds-h') { mk('v', 1 / 3); mk('v', 2 / 3); } else mk('v', 0.5);
    }

    for (let j = 0; j < GY; j++) {
      const pv = -ey + (1 + 2 * ey) * (j / (GY - 1));
      for (let i = 0; i < GX; i++) {
        const pu = -ex + (1 + 2 * ex) * (i / (GX - 1));
        const dd = Math.min(pu, 1 - pu, pv, 1 - pv);
        const inw = smooth(-0.03, 0.012, dd);
        const cx = ((pu - 0.5) * Wmm * Math.cos(curlAng) + (pv - 0.5) * Hmm * Math.sin(curlAng)) / (Wmm / 2);
        let h = curlAmp * cx * cx;
        for (const w of waves) h += w.a * Math.cos(6.283 * (w.fx * pu + w.fy * pv) + w.ph);
        h += lift[0] * Math.exp(-Math.max(pu, 0) / 0.07) + lift[1] * Math.exp(-Math.max(1 - pu, 0) / 0.07) + lift[2] * Math.exp(-Math.max(pv, 0) / 0.05) + lift[3] * Math.exp(-Math.max(1 - pv, 0) / 0.05);
        for (const fo of folds) {
          const dmm = fo.axis === 'u' ? (pu - fo.pos) * Wmm : (pv - fo.pos) * Hmm;
          h += fo.amp * Math.exp(-Math.abs(dmm) / (fo.w * 0.5));
        }
        hRawArr[j * GX + i] = h;      // hauteur du bord prolongée au-delà de la feuille : sert à l'ombre portée
        hArr[j * GX + i] = h * inw;
      }
    }
    // éclairage
    const el = rng.range(46, 64) * D2R, az = rng.range(0, 6.283);
    const Lx = Math.cos(az) * Math.cos(el), Ly = Math.sin(az) * Math.cos(el), Lz = Math.sin(el);
    const amb = 0.4;
    const ga = (0.1 + 0.12 * s) * rng.range(0.75, 1.2);                       // dégradé de fenêtre
    const gdx = Math.cos(az + 3.14), gdy = Math.sin(az + 3.14);
    const expo = rng.range(0.93, 1.03);
    // ombre d'un bord de téléphone / bras : demi-plan à pénombre large
    const sa = rng.range(0, 6.283), snx = Math.cos(sa), sny = Math.sin(sa);
    const sOff = rng.range(0.1, 0.5) * Math.min(Wmm, Hmm), sPen = rng.range(26, 70);
    const sAmp = (rng.chance(0.6) ? rng.range(0.08, 0.17) : rng.range(0.025, 0.06)) * s;   // plafonné : une large bande sombre trahit la synthèse
    // ombre douce de la main : tache près d'un bord
    const side = rng.int(4);
    const hcx = side === 0 ? -0.12 : side === 1 ? 1.12 : rng.range(0.15, 0.85), hcy = side === 2 ? -0.1 : side === 3 ? 1.1 : rng.range(0.15, 0.9);
    const hr = rng.range(0.32, 0.6), hAmp = (rng.chance(0.6) ? rng.range(0.08, 0.2) : rng.range(0.02, 0.06)) * s;
    // reflet allongé (fenêtre) : gaussienne anisotrope
    const gx0 = rng.range(0.15, 0.85), gy0 = rng.range(0.1, 0.8), gang = rng.range(0, 3.14);
    const gsa = rng.range(70, 150), gsb = rng.range(26, 60), gk = rng.range(0.05, 0.11) * s;
    const gca = Math.cos(gang), gsn = Math.sin(gang);
    const tanP = Math.tan(pitch), tanY = Math.tan(yaw);
    for (let j = 0; j < GY; j++) {
      const pv = -ey + (1 + 2 * ey) * (j / (GY - 1)), jm = j > 0 ? j - 1 : j, jp = j < GY - 1 ? j + 1 : j;
      for (let i = 0; i < GX; i++) {
        const pu = -ex + (1 + 2 * ex) * (i / (GX - 1)), im = i > 0 ? i - 1 : i, ip = i < GX - 1 ? i + 1 : i;
        const idx = j * GX + i;
        const hx = (hArr[j * GX + ip] - hArr[j * GX + im]) / ((ip - im) * dxmm), hy = (hArr[jp * GX + i] - hArr[jm * GX + i]) / ((jp - jm) * dymm);
        const nn = 1 / Math.sqrt(hx * hx + hy * hy + 1);
        const dif = (-hx * nn * Lx - hy * nn * Ly + nn * Lz) / Lz;
        const light = amb + (1 - amb) * clamp(dif, 0, 1.8);
        const grad = 1 + ga * 2 * ((pu - 0.5) * gdx + (pv - 0.5) * gdy);
        const dproj = (pu - 0.5) * Wmm * snx + (pv - 0.5) * Hmm * sny - sOff;
        const phone = 1 - sAmp * smooth(-sPen, sPen, dproj);
        const dist = Math.hypot((pu - hcx) * 0.72, pv - hcy);
        const hand = 1 - hAmp * (1 - smooth(hr * 0.35, hr * 1.25, dist));
        const total = light * grad * phone * hand * expo;
        shade[idx] = total;
        shadeD[idx] = grad * phone * hand * expo;   // bureau PLAT : sans le terme de relief (sinon la rampe de hauteur du bord crée un « cadre »)
        const gu = (pu - gx0) * Wmm, gv = (pv - gy0) * Hmm;
        const ga1 = gu * gca + gv * gsn, gb1 = -gu * gsn + gv * gca;
        glare[idx] = gk * Math.exp(-(ga1 * ga1) / (2 * gsa * gsa) - (gb1 * gb1) / (2 * gsb * gsb)) * (0.55 + 0.45 * clamp(dif, 0, 1.3));
        warmArr[idx] = smooth(0.62, 1.08, total);                      // 0 = ombre (froid), 1 = lumière (chaud)
        dispU[idx] = hArr[idx] * k * tanY;
        dispV[idx] = hArr[idx] * k * tanP;
      }
    }
    // bords irréguliers : petit déplacement basse fréquence, uniquement près des bords
    for (let j = 0; j < GY; j++) {
      const pv = -ey + (1 + 2 * ey) * (j / (GY - 1));
      for (let i = 0; i < GX; i++) {
        const pu = -ex + (1 + 2 * ex) * (i / (GX - 1));
        const dd = Math.min(pu, 1 - pu, pv, 1 - pv);
        const near = Math.exp(-Math.abs(dd) / 0.04);
        const idx = j * GX + i;
        dispU[idx] += (prng.sampleTile(tileE, (pu + 1) * 22 + edgeWob[0], (pv + 1) * 22) - 0.5) * 1.4 * k * s * near;
        dispV[idx] += (prng.sampleTile(tileE, (pu + 1) * 22 + 60, (pv + 1) * 22 + edgeWob[1]) - 0.5) * 1.4 * k * s * near;
      }
    }

    // ---------------- micro-relief du papier : grain FIN (octaves hautes seulement), bureau
    const bump = prng.makeNoiseTile(o.seed + '/bump', 256, 6, 3);
    const bgx = new Float32Array(256 * 256), bgy = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      bgx[y * 256 + x] = bump.data[y * 256 + ((x + 1) & 255)] - bump.data[y * 256 + ((x + 255) & 255)];
      bgy[y * 256 + x] = bump.data[((y + 1) & 255) * 256 + x] - bump.data[((y + 255) & 255) * 256 + x];
    }
    const desk = o.desk || 'wood';
    const tile = prng.makeNoiseTile(o.seed + '/desk', 256, 5);
    const chromaTile = prng.makeNoiseTile(o.seed + '/chroma', 128, 4);
    const deskBase = desk === 'wood' ? [170, 120, 80] : desk === 'white' ? [226, 224, 218] : [46, 47, 52];

    // ---------------- couleur / contraste / bruit
    const lampy = rng.chance(0.5), warmK = rng.range(0.5, 1.2);   // lumière du jour (quasi neutre) ou lampe (chaude)
    const coolT = lampy ? [0.975 - 0.005 * warmK, 0.99, 1.02 + 0.006 * warmK] : [0.985, 0.995, 1.012];
    const warmT = lampy ? [1.01 + 0.004 * warmK, 1.0, 0.978 - 0.012 * warmK] : [1.0, 1.0, 0.985];
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) { const x = i / 255, sc = x * x * (3 - 2 * x); lut[i] = 255 * (x + (sc - x) * (0.2 * s)); }
    const vigAmt = 0.14 * s;
    const mbAmp = 0.085 * s, embAmp = 0.5 * s, rimAmp = 0.1 * s;   // grain : quelques % seulement (le papier de bureau est quasi lisse)
    const mask = o.mask || null;
    const shAmp = 0.3 * (0.5 + 0.5 * s), aoAmp = 0.2 * (0.4 + 0.6 * s);   // ombre portée / occlusion de contact
    const liftAvg = (lift[0] + lift[1] + lift[2] + lift[3]) / 4;
    const focus = 1.0 + rng.tgauss() * 0.012;
    const dofAmt = 9 * s;
    const rc = 1.8 * k;                                  // rayon des coins de la feuille
    const objs = makeObjects(rng, outW, outH, s, !!o.clutter);

    const sf = flat.getContext('2d').getImageData(0, 0, W, H);
    const src = sf.data;
    const out = new Uint8ClampedArray(outW * outH * 4);
    const bmap = new Uint8Array(outW * outH);
    const hw = W / 2, hh = H / 2, stride = W * 4;
    const rMax2 = (outW / 2) * (outW / 2) + (outH / 2) * (outH / 2);
    const gxS = (GX - 1) / (1 + 2 * ex), gyS = (GY - 1) / (1 + 2 * ey);

    for (let y = 0; y < outH; y++) {
      if (o.yield && (y & 63) === 0) await o.yield();
      for (let x = 0; x < outW; x++) {
        const wq = Hi[6] * x + Hi[7] * y + Hi[8];
        const u = (Hi[0] * x + Hi[1] * y + Hi[2]) / wq, v = (Hi[3] * x + Hi[4] * y + Hi[5]) / wq;
        const pu = u / W + 0.5, pv = v / H + 0.5;
        const gx = (clamp(pu, -ex, 1 + ex - 1e-4) + ex) * gxS, gy = (clamp(pv, -ey, 1 + ey - 1e-4) + ey) * gyS;
        const gi = gx | 0, gj = gy | 0, fx = gx - gi, fy = gy - gj;
        const i00 = gj * GX + gi, i10 = i00 + 1, i01 = i00 + GX, i11 = i01 + 1;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const sh = shade[i00] * w00 + shade[i10] * w10 + shade[i01] * w01 + shade[i11] * w11;
        const gl = glare[i00] * w00 + glare[i10] * w10 + glare[i01] * w01 + glare[i11] * w11;
        const wm = warmArr[i00] * w00 + warmArr[i10] * w10 + warmArr[i01] * w01 + warmArr[i11] * w11;
        const sx = u + hw + dispU[i00] * w00 + dispU[i10] * w10 + dispU[i01] * w01 + dispU[i11] * w11;
        const sy = v + hh + dispV[i00] * w00 + dispV[i10] * w10 + dispV[i01] * w01 + dispV[i11] * w11;
        // distance au bord (coins arrondis)
        const dxE = Math.min(sx, W - sx), dyE = Math.min(sy, H - sy);
        const dEdge = (dxE < rc && dyE < rc) ? rc - Math.hypot(rc - dxE, rc - dyE) : Math.min(dxE, dyE);
        const cov = clamp(dEdge / sAA + 0.5, 0, 1);
        let r = 0, g = 0, b = 0;
        if (cov > 0) {
          const cxp = clamp(sx, 1, W - 2.001), cyp = clamp(sy, 1, H - 2.001);
          const ix = cxp | 0, iy = cyp | 0, ax = cxp - ix, ay = cyp - iy;
          const p = iy * stride + ix * 4;
          const a00 = (1 - ax) * (1 - ay), a10 = ax * (1 - ay), a01 = (1 - ax) * ay, a11 = ax * ay;
          r = src[p] * a00 + src[p + 4] * a10 + src[p + stride] * a01 + src[p + stride + 4] * a11;
          g = src[p + 1] * a00 + src[p + 5] * a10 + src[p + stride + 1] * a01 + src[p + stride + 5] * a11;
          b = src[p + 2] * a00 + src[p + 6] * a10 + src[p + stride + 2] * a01 + src[p + stride + 6] * a11;
          // micro-relief (grain fin sous lumière rasante) + encre en creux
          const tbx = (sx / k) * 5.5, tby = (sy / k) * 5.5;
          const bi = ((tby & 255) << 8) | ((tbx & 255) & 255);
          const mb = 1 + mbAmp * (bgx[bi] * Lx + bgy[bi] * Ly) * 2.4;
          let emb = 1;
          if (mask) {
            const mp = iy * W + ix, m0 = mask[mp];
            const mxm = mask[mp - 1], mxp = mask[mp + 1], mym = mask[mp - W], myp = mask[mp + W];
            if (m0 | mxm | mxp | mym | myp) emb = 1 + embAmp * ((mxp - mxm) * Lx + (myp - mym) * Ly) / 255 * 0.5;
          }
          // tranche de la feuille : claire si elle fait face à la lampe, sombre sinon
          let rim = 1;
          if (dEdge < 2.2 * sAA) {
            let nxo = 0, nyo = 0;
            if (dxE < dyE) nxo = sx < W / 2 ? -1 : 1; else nyo = sy < H / 2 ? -1 : 1;
            rim = 1 + rimAmp * (nxo * Lx + nyo * Ly) * Math.exp(-dEdge / (1.1 * sAA));
          }
          const m = sh * mb * emb * rim;
          const tr = coolT[0] + (warmT[0] - coolT[0]) * wm, tg = coolT[1] + (warmT[1] - coolT[1]) * wm, tb = coolT[2] + (warmT[2] - coolT[2]) * wm;
          r = r * m * tr + gl * 255; g = g * m * tg + gl * 255; b = b * m * tb + gl * 255;
        }
        if (cov < 1) {
          // ---- bureau. Ombres PHYSIQUES : un point du bord à la hauteur h projette son ombre décalée de −h·(Lx,Ly)/Lz.
          //      → trait de contact très fin ; ombre plus large seulement où la feuille se soulève, côté opposé à la lampe.
          const sx0 = u + hw, sy0 = v + hh;
          const ci = ((clamp(pu, 0, 1) + ex) * gxS) | 0, cj = ((clamp(pv, 0, 1) + ey) * gyS) | 0;
          const hLoc = clamp(hRawArr[cj * GX + ci], 0, 1.5) + 0.12;          // hauteur locale du bord + épaisseur (mm), bornée
          const shx = -hLoc * k * Lx / Lz, shy = -hLoc * k * Ly / Lz;
          const dxs = Math.abs(sx0 - shx - hw) - hw, dys = Math.abs(sy0 - shy - hh) - hh;
          const dShift = (dxs > 0 || dys > 0) ? Math.hypot(Math.max(dxs, 0), Math.max(dys, 0)) : Math.max(dxs, dys);
          const dOut = Math.hypot(Math.max(Math.abs(sx0 - hw) - hw, 0), Math.max(Math.abs(sy0 - hh) - hh, 0));   // px
          const pen = (0.7 + 1.6 * hLoc) * k;                                 // pénombre large : jamais de bord dur (sinon « seconde feuille »)
          const cast = shAmp * (1 - smooth(-pen * 0.6, pen * 1.4, dShift));
          const ao = aoAmp * Math.exp(-dOut / (0.5 * k));
          const faceAway = clamp(0.5 - 0.6 * (((sx0 - hw) / hw) * Lx + ((sy0 - hh) / hh) * Ly) / Math.hypot(Lx, Ly), 0, 1);
          const amb2 = 0.09 * s * faceAway * Math.exp(-dOut / (8 * k));     // ombre diffuse : côté opposé à la lampe seulement
          const dark = (1 - cast) * (1 - ao) * (1 - amb2);
          let n1, cr = 1, cb = 1, gloss = 0;
          if (desk === 'wood') {
            const xm = x / k, ym = y / k;
            const bi2 = Math.floor(ym / 40);
            const seamY = (Math.imul(bi2 + 11, 2246822519) >>> 0) / 4294967296;
            const plank = Math.floor((ym + seamY * 55) / 70);
            const ps = (Math.imul(plank + 7, 2654435761) >>> 0) / 4294967296;
            const low = prng.sampleTile(tile, xm * 0.12 + ps * 300, ym * 0.2 + ps * 120);
            const mid = prng.sampleTile(tile, xm * 0.5 + ps * 50, ym * 0.9 + 33);
            const streak = prng.sampleTile(tile, xm * 0.05 + ps * 77, ym * 3.4);
            const vein = Math.pow(0.5 + 0.5 * Math.sin(ym * 1.25 + low * 26 + ps * 9), 3);
            n1 = 0.9 + 0.3 * (low - 0.5) + 0.16 * (streak - 0.5) + 0.1 * (mid - 0.5) - 0.06 * vein + (ps - 0.5) * 0.16;
            const dseam = Math.abs(((ym + seamY * 55) % 70) - 0.0);
            if (dseam < 0.35 || 70 - dseam < 0.35) n1 *= 0.7;
            cr = 1 + 0.1 * (ps - 0.5); cb = 1 - 0.25 * (ps - 0.5);           // teinte légèrement différente d'une lame à l'autre
            gloss = 0.7;                                                       // vernis : reflet de la fenêtre
          } else if (desk === 'white') {
            n1 = 0.975 + 0.04 * prng.sampleTile(tile, x * 2.2, y * 2.2);       // stratifié mat : quasi uniforme
          } else {
            n1 = 0.95 + 0.1 * prng.sampleTile(tile, x * 1.6, y * 1.6);
            gloss = 0.35;
          }
          const shd = shadeD[i00] * w00 + shadeD[i10] * w10 + shadeD[i01] * w01 + shadeD[i11] * w11;
          const dl = n1 * dark * shd;
          let ocv = 0, oc = null;
          for (let oi = 0; oi < objs.length; oi++) { const cvv = objCover(objs[oi], x, y); if (cvv > ocv) { ocv = cvv; oc = objs[oi].col; } }
          const tr = coolT[0] + (warmT[0] - coolT[0]) * wm, tg = coolT[1] + (warmT[1] - coolT[1]) * wm, tb = coolT[2] + (warmT[2] - coolT[2]) * wm;
          let dr = deskBase[0] * dl * tr * cr + gl * 255 * gloss, dg = deskBase[1] * dl * tg + gl * 255 * gloss, db = deskBase[2] * dl * tb * cb + gl * 255 * gloss;
          if (ocv > 0.002) { const lk = (0.85 + 0.3 * (1 - y / outH)) * dark * shd; dr += (oc[0] * lk * tr - dr) * ocv; dg += (oc[1] * lk * tg - dg) * ocv; db += (oc[2] * lk * tb - db) * ocv; }
          r = r * cov + dr * (1 - cov); g = g * cov + dg * (1 - cov); b = b * cov + db * (1 - cov);
        }
        // vignettage + courbe de tons
        const rx = x - outW / 2, ry = y - outH / 2;
        const vg = 1 - vigAmt * ((rx * rx + ry * ry) / rMax2) * 1.6;
        const q = (y * outW + x) * 4;
        out[q] = lut[clamp(r * vg, 0, 255) | 0];
        out[q + 1] = lut[clamp(g * vg, 0, 255) | 0];
        out[q + 2] = lut[clamp(b * vg, 0, 255) | 0];
        out[q + 3] = 255;
        // profondeur de champ : flou selon la profondeur réelle du point (1/wq = Z)
        const Zrel = 1 / (wq * Z0);
        bmap[y * outW + x] = clamp((0.12 * s + dofAmt * Math.abs(Zrel - focus)) * 255, 0, 255);
      }
    }

    // ---------------- profondeur de champ
    const q0 = outH / 1400;
    if (s > 0.04) {
      const L1 = new Uint8ClampedArray(out.length), L2 = new Uint8ClampedArray(out.length), tmp = new Uint8ClampedArray(out.length);
      if (o.yield) await o.yield();
      gaussBlur(out, L1, tmp, outW, outH, 0.85 * q0);
      if (o.yield) await o.yield();
      gaussBlur(out, L2, tmp, outW, outH, 2.6 * q0);
      if (o.yield) await o.yield();
      for (let i = 0, n = outW * outH; i < n; i++) {
        const t = (bmap[i] / 255) * 2, p = i * 4;
        if (t < 1) { out[p] += (L1[p] - out[p]) * t; out[p + 1] += (L1[p + 1] - out[p + 1]) * t; out[p + 2] += (L1[p + 2] - out[p + 2]) * t; }
        else { const u2 = t - 1; out[p] = L1[p] + (L2[p] - L1[p]) * u2; out[p + 1] = L1[p + 1] + (L2[p + 1] - L1[p + 1]) * u2; out[p + 2] = L1[p + 2] + (L2[p + 2] - L1[p + 2]) * u2; }
      }
    }
    // ---------------- « clarté » locale façon HDR de smartphone
    if (s > 0.1) { if (o.yield) await o.yield(); localContrast(out, outW, outH, 0.16 * s, 22 * q0); }

    // ---------------- bruit capteur : luminance fine + chroma basse fréquence (taches), plus fort dans les ombres
    let nh = (rng.int(2147483647) | 1) >>> 0;
    const noiseAmp = 1.2 + 3.2 * s;
    const cScale = 128 / (outW / 3.4);
    for (let y = 0; y < outH; y++) {
      for (let x = 0; x < outW; x++) {
        nh ^= nh << 13; nh >>>= 0; nh ^= nh >>> 17; nh ^= nh << 5; nh >>>= 0;
        const p = (y * outW + x) * 4, lum = (out[p] + out[p + 1] + out[p + 2]) * 0.0013;
        const dark = 1.3 - 0.55 * lum;
        const na = (noiseAmp * dark) / 127.5;
        const nl = ((nh & 255) - 127.5) * na, nc = (((nh >>> 8) & 255) - 127.5) * na * 0.5, nd = (((nh >>> 16) & 255) - 127.5) * na * 0.5;
        const cb = (prng.sampleTile(chromaTile, x * cScale, y * cScale) - 0.5) * 7 * s * dark;
        const cr = (prng.sampleTile(chromaTile, x * cScale + 61, y * cScale + 37) - 0.5) * 5 * s * dark;
        out[p] += nl + nc + cr; out[p + 1] += nl - cr * 0.3 - cb * 0.3; out[p + 2] += nl + nd + cb;
      }
    }

    let cv = o.makeCanvas(outW, outH);
    cv.getContext('2d').putImageData(new ImageData(out, outW, outH), 0, 0);
    // ---------------- compression JPEG (artefacts de blocs comme une vraie photo de téléphone)
    if (s > 0.15 && typeof createImageBitmap === 'function' && cv.toBlob) {
      try {
        const blob = await new Promise((res) => cv.toBlob(res, 'image/jpeg', 0.93 - 0.1 * s));
        const bmp = await createImageBitmap(blob);
        cv.getContext('2d').drawImage(bmp, 0, 0);
        if (bmp.close) bmp.close();
      } catch (e) { /* sans recompression */ }
    }
    return cv;
  }

  HW.photo = { render, DESKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.photo;
})(typeof window !== 'undefined' ? window : globalThis);
