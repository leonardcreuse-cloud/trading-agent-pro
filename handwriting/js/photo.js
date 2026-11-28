/* photo.js — simule la photo d'une feuille posée sur un bureau, prise au smartphone.
 *
 * Modèle de caméra à sténopé : la feuille (plan z=0) subit roulis/tangage/lacet, puis projection → homographie.
 * Pour chaque pixel de sortie on remonte (homographie inverse) vers la feuille plate, avec :
 *   • ondulation basse fréquence du papier (déplacement + ombrage selon la direction de la lumière),
 *   • dégradé d'éclairage + tache lumineuse douce, vignettage, balance des blancs, courbe de contraste,
 *   • ombre portée / occlusion ambiante sur le bureau, bureau procédural (bois, blanc, sombre),
 *   • bruit capteur dépendant de la luminosité, léger adoucissement.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const prng = HW.prng || (typeof require !== 'undefined' ? require('./prng.js') : null);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const D2R = Math.PI / 180;

  function mul3(A, B) {
    const R = new Array(9);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 3 + j] = A[i * 3] * B[j] + A[i * 3 + 1] * B[3 + j] + A[i * 3 + 2] * B[6 + j];
    return R;
  }
  function inv3(m) {
    const [a, b, c, d, e, f, g, h, i] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C;
    const id = 1 / det;
    return [A * id, -(b * i - c * h) * id, (b * f - c * e) * id, B * id, (a * i - c * g) * id, -(a * f - c * d) * id, C * id, -(a * h - b * g) * id, (a * e - b * d) * id];
  }
  function rotation(roll, pitch, yaw) {
    const cz = Math.cos(roll), sz = Math.sin(roll), cx = Math.cos(pitch), sx = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const Rz = [cz, -sz, 0, sz, cz, 0, 0, 0, 1];
    const Rx = [1, 0, 0, 0, cx, -sx, 0, sx, cx];
    const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
    return mul3(Rz, mul3(Rx, Ry));
  }

  const DESKS = {
    wood: { name: 'Bureau en bois' },
    white: { name: 'Bureau blanc' },
    dark: { name: 'Bureau sombre' },
  };

  /**
   * @param flat  canvas de la page plate (papier + encre)
   * @param o     { seed, strength (0..1), desk, pxPerMm, geometry (bool), makeCanvas }
   * @returns     Promise<canvas de sortie>
   */
  async function render(flat, o) {
    const W = flat.width, H = flat.height, k = o.pxPerMm;
    const s = clamp(o.strength == null ? 0.7 : o.strength, 0, 1);
    const rng = prng.makeRng(o.seed + '/photo');
    const geometry = o.geometry !== false && s > 0;

    // ---- taille de sortie : cadrage 3:4 portrait avec marge de bureau
    const margin = geometry ? 1.1 : 1.0;
    const outH = Math.round(H * margin), outW = geometry ? Math.round(outH * 0.75) : W;
    const outHH = geometry ? outH : H;

    const sf = flat.getContext('2d').getImageData(0, 0, W, H);
    const src = sf.data;
    const out = new Uint8ClampedArray(outW * outHH * 4);

    // ---- caméra
    const roll = rng.tgauss() * 1.9 * D2R * s;
    const pitch = (rng.tgauss() * 1.6 + 2.2) * D2R * s;
    const yaw = rng.tgauss() * 1.5 * D2R * s;
    const f = outHH * 1.05;
    const fit = 0.93;
    const Z0 = (f * H) / (fit * outHH);
    const tx = rng.tgauss() * 0.012 * W * s, ty = rng.tgauss() * 0.01 * H * s;
    const R = rotation(roll, pitch, yaw);
    let Hm;
    if (geometry) {
      const M = [R[0], R[1], tx, R[3], R[4], ty, R[6], R[7], Z0];
      const K = [f, 0, outW / 2, 0, f, outHH / 2, 0, 0, 1];
      Hm = mul3(K, M);
    } else {
      Hm = [1, 0, W / 2, 0, 1, H / 2, 0, 0, 1];
    }
    const Hi = inv3(Hm);
    const sAA = geometry ? Z0 / f : 1;

    // ---- champs lents (grille grossière en coordonnées normalisées de la feuille, étendue de 6 %)
    const GX = 97, GY = 129, ext = 0.06;
    const dispU = new Float32Array(GX * GY), dispV = new Float32Array(GX * GY), shade = new Float32Array(GX * GY);
    const waves = [];
    for (let i = 0; i < 4; i++) waves.push({ fx: rng.range(0.3, 1.6) * (i + 1) * 0.55, fy: rng.range(0.3, 2.0) * (i + 1) * 0.5, ph: rng.range(0, 6.283), a: 1 / (i + 1.4) });
    const waves2 = waves.map((w) => ({ fx: w.fy * 0.8, fy: w.fx * 1.1, ph: rng.range(0, 6.283), a: w.a }));
    const ampDisp = geometry ? 0.55 * k * s : 0;
    const lightAng = (rng.range(-55, 55) + (rng.chance(0.5) ? 0 : 180)) * D2R; // direction d'où vient la lumière
    const lx = Math.sin(lightAng), ly = -Math.cos(lightAng);
    const gradAmp = 0.065 * s + 0.01, waveShade = 0.5 * s;
    const hx = rng.range(0.2, 0.8), hy = rng.range(0.15, 0.7), hs = rng.range(0.35, 0.6);
    for (let j = 0; j < GY; j++) {
      const pv = -ext + (1 + 2 * ext) * (j / (GY - 1));
      for (let i = 0; i < GX; i++) {
        const pu = -ext + (1 + 2 * ext) * (i / (GX - 1));
        let h = 0, dhx = 0, dhy = 0, d2 = 0;
        for (const w of waves) {
          const a = 6.283 * (w.fx * pu + w.fy * pv) + w.ph;
          h += w.a * Math.cos(a);
          dhx += -w.a * Math.sin(a) * 6.283 * w.fx; dhy += -w.a * Math.sin(a) * 6.283 * w.fy;
        }
        for (const w of waves2) d2 += w.a * Math.cos(6.283 * (w.fx * pu + w.fy * pv) + w.ph);
        const idx = j * GX + i;
        dispU[idx] = ampDisp * h * 0.5;
        dispV[idx] = ampDisp * d2 * 0.5;
        const grad = 1 + gradAmp * 2 * ((pu - 0.5) * lx * 1.0 + (pv - 0.5) * ly * 1.4);
        const dx = pu - hx, dy = (pv - hy) * 0.8;
        const spot = 1 + 0.035 * s * Math.exp(-(dx * dx + dy * dy) / (2 * hs * hs * 0.25));
        shade[idx] = grad * spot * (1 + waveShade * 0.012 * (dhx * lx + dhy * ly));
      }
    }

    // ---- bureau
    const desk = o.desk || 'wood';
    const tile = prng.makeNoiseTile(o.seed + '/desk', 256, 5);
    const deskBase = desk === 'wood' ? [158, 114, 76] : desk === 'white' ? [226, 226, 223] : [47, 49, 54];

    // ---- couleur / contraste
    const wb = [1.0, 1 - 0.018 * s * rng.range(0.3, 1.2), 1 - 0.07 * s * rng.range(0.3, 1.2)]; // dominante chaude
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) {
      const x = i / 255, sc = x * x * (3 - 2 * x);
      lut[i] = 255 * (x + (sc - x) * (0.22 * s) + 0.0);
    }
    const vigAmt = 0.2 * s;
    const noiseAmp = 1.5 + 2.6 * s;
    let nh = (rng.int(2147483647) | 1) >>> 0;
    const shOff = [rng.range(0.6, 1.5) * k, rng.range(1.0, 2.2) * k];

    const hw = W / 2, hh = H / 2;
    const rMax2 = (outW / 2) * (outW / 2) + (outHH / 2) * (outHH / 2);
    const gxScale = (GX - 1) / (1 + 2 * ext), gyScale = (GY - 1) / (1 + 2 * ext);
    const stride = W * 4;

    for (let y = 0; y < outHH; y++) {
      if (o.yield && (y & 63) === 0) await o.yield();
      for (let x = 0; x < outW; x++) {
        const wq = Hi[6] * x + Hi[7] * y + Hi[8];
        const u = (Hi[0] * x + Hi[1] * y + Hi[2]) / wq;  // coordonnées feuille plate (px), origine au centre
        const v = (Hi[3] * x + Hi[4] * y + Hi[5]) / wq;
        let pu = u / W + 0.5, pv = v / H + 0.5;
        // grille lente
        let gx = (clamp(pu, -ext, 1 + ext) + ext) * gxScale, gy = (clamp(pv, -ext, 1 + ext) + ext) * gyScale;
        const gi = gx | 0, gj = gy | 0, fx = gx - gi, fy = gy - gj;
        const gi1 = gi < GX - 1 ? gi + 1 : gi, gj1 = gj < GY - 1 ? gj + 1 : gj;
        const i00 = gj * GX + gi, i10 = gj * GX + gi1, i01 = gj1 * GX + gi, i11 = gj1 * GX + gi1;
        const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
        const dU = dispU[i00] * w00 + dispU[i10] * w10 + dispU[i01] * w01 + dispU[i11] * w11;
        const dV = dispV[i00] * w00 + dispV[i10] * w10 + dispV[i01] * w01 + dispV[i11] * w11;
        const sh = shade[i00] * w00 + shade[i10] * w10 + shade[i01] * w01 + shade[i11] * w11;
        const sx = u + hw + dU, sy = v + hh + dV;
        const dEdge = Math.min(sx, W - sx, sy, H - sy);
        const cov = geometry ? clamp(dEdge / sAA + 0.5, 0, 1) : 1;
        let r = 0, g = 0, b = 0;
        if (cov > 0) {
          const cx = clamp(sx, 0, W - 1.001), cy = clamp(sy, 0, H - 1.001);
          const ix = cx | 0, iy = cy | 0, ax = cx - ix, ay = cy - iy;
          const p = iy * stride + ix * 4;
          const a00 = (1 - ax) * (1 - ay), a10 = ax * (1 - ay), a01 = (1 - ax) * ay, a11 = ax * ay;
          r = (src[p] * a00 + src[p + 4] * a10 + src[p + stride] * a01 + src[p + stride + 4] * a11) * sh;
          g = (src[p + 1] * a00 + src[p + 5] * a10 + src[p + stride + 1] * a01 + src[p + stride + 5] * a11) * sh;
          b = (src[p + 2] * a00 + src[p + 6] * a10 + src[p + stride + 2] * a01 + src[p + stride + 6] * a11) * sh;
        }
        if (cov < 1) {
          // bureau + ombre portée de la feuille
          let dr, dg, db;
          const dxo = Math.max(Math.abs(sx - shOff[0] - hw) - hw, 0), dyo = Math.max(Math.abs(sy - shOff[1] - hh) - hh, 0);
          const dOut = Math.sqrt(dxo * dxo + dyo * dyo) / k; // mm
          const near = Math.exp(-dOut / 1.6), far = Math.exp(-dOut / 9);
          const dark = 1 - (0.5 * near + 0.2 * far) * (0.35 + 0.65 * s);
          let n1;
          if (desk === 'wood') {
            // lames de 62 mm : veines ondulées (sinusoïde déformée par un bruit lent) + stries fines + joints
            const xm = x / k, ym = y / k;
            const plankH = 62, plank = Math.floor(ym / plankH);
            const ps = (Math.imul(plank + 7, 2654435761) >>> 0) / 4294967296;
            const low = prng.sampleTile(tile, xm * 0.3 + ps * 300, ym * 0.55 + ps * 120);
            const phase = ym * 2.7 + low * 34 + ps * 9;               // espacement des veines très irrégulier
            const vein = Math.pow(0.5 + 0.5 * Math.sin(phase), 14);    // fines lignes sombres
            const streak = prng.sampleTile(tile, xm * 0.16 + ps * 77, ym * 7.5);
            n1 = 0.93 - 0.2 * vein + 0.3 * (streak - 0.5) + (ps - 0.5) * 0.2 + (low - 0.5) * 0.2;
            if (ym - plank * plankH < 0.4) n1 *= 0.5; // joint entre lames
          } else {
            n1 = 0.92 + 0.16 * prng.sampleTile(tile, x * 0.5, y * 0.5);
          }
          dr = deskBase[0] * n1 * dark; dg = deskBase[1] * n1 * dark; db = deskBase[2] * n1 * dark;
          r = r * cov + dr * (1 - cov); g = g * cov + dg * (1 - cov); b = b * cov + db * (1 - cov);
        }
        // vignettage + balance des blancs + courbe
        const rx = x - outW / 2, ry = y - outHH / 2;
        const vg = 1 - vigAmt * ((rx * rx + ry * ry) / rMax2) * 1.6;
        r *= vg * wb[0]; g *= vg * wb[1]; b *= vg * wb[2];
        // bruit capteur (plus fort dans les ombres)
        nh ^= nh << 13; nh >>>= 0; nh ^= nh >>> 17; nh ^= nh << 5; nh >>>= 0;
        const lum = (r + g + b) * 0.0013;
        const na = (noiseAmp * (1.25 - 0.5 * lum)) / 127.5;
        const nn = ((nh & 255) - 127.5) * na, nc = (((nh >>> 8) & 255) - 127.5) * na * 0.45;
        const q = (y * outW + x) * 4;
        out[q] = lut[clamp(r + nn + nc, 0, 255) | 0];
        out[q + 1] = lut[clamp(g + nn, 0, 255) | 0];
        out[q + 2] = lut[clamp(b + nn - nc, 0, 255) | 0];
        out[q + 3] = 255;
      }
    }
    if (s > 0.05) softBlur(out, outW, outHH, 0.35 * s + 0.1);
    const cv = o.makeCanvas(outW, outHH);
    cv.getContext('2d').putImageData(new ImageData(out, outW, outHH), 0, 0);
    return cv;
  }

  /** Adoucissement léger (filtre [1 2 1] séparable, mélangé) — simule la mise au point/compression du smartphone. */
  function softBlur(d, w, h, amount) {
    const tmp = new Uint8ClampedArray(d.length);
    const a = clamp(amount, 0, 1), c0 = 1 - a * 0.5, c1 = a * 0.25;
    for (let y = 0; y < h; y++) {
      const row = y * w * 4;
      for (let x = 0; x < w; x++) {
        const p = row + x * 4, pl = x > 0 ? p - 4 : p, pr = x < w - 1 ? p + 4 : p;
        tmp[p] = d[p] * c0 + (d[pl] + d[pr]) * c1; tmp[p + 1] = d[p + 1] * c0 + (d[pl + 1] + d[pr + 1]) * c1; tmp[p + 2] = d[p + 2] * c0 + (d[pl + 2] + d[pr + 2]) * c1; tmp[p + 3] = 255;
      }
    }
    const st = w * 4;
    for (let y = 0; y < h; y++) {
      const up = y > 0 ? -st : 0, dn = y < h - 1 ? st : 0;
      for (let x = 0; x < w; x++) {
        const p = y * st + x * 4;
        d[p] = tmp[p] * c0 + (tmp[p + up] + tmp[p + dn]) * c1; d[p + 1] = tmp[p + 1] * c0 + (tmp[p + up + 1] + tmp[p + dn + 1]) * c1; d[p + 2] = tmp[p + 2] * c0 + (tmp[p + up + 2] + tmp[p + dn + 2]) * c1; d[p + 3] = 255;
      }
    }
  }

  HW.photo = { render, DESKS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.photo;
})(typeof window !== 'undefined' ? window : globalThis);
