/* photo.js — simule la photo d'une feuille posée sur un bureau, prise au smartphone (modèle physique).
 *
 * 1. Caméra à sténopé : roulis / tangage / lacet → homographie ; cadrage « main levée » (feuille parfois rognée).
 * 2. Relief de la feuille : courbure, ondulations, bords soulevés (champ de hauteur en mm).
 *    Les normales donnent l'éclairage (lampe directionnelle + ambiance), le déplacement apparent des lignes,
 *    et l'ombre portée sur le bureau (décalée à l'opposé de la lampe, plus large là où le papier se soulève).
 * 3. Micro-relief du papier (grain en relief rasant) et encre légèrement en creux (« emboss »).
 * 4. Ombre de la main / du téléphone, dégradé de fenêtre, reflet doux, vignettage, balance des blancs, courbe de tons.
 * 5. Profondeur de champ (flou selon la profondeur réelle de chaque pixel), bruit capteur, compression JPEG.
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

  // ---------------------------------------------------------------- scan à plat (sans caméra)
  function scanRender(flat, o, rng) {
    const W = flat.width, H = flat.height;
    const ctx = flat.getContext('2d');
    const id = ctx.getImageData(0, 0, W, H), d = id.data;
    let nh = (rng.int(2147483647) | 1) >>> 0;
    const amp = 1.1 / 127.5;
    for (let i = 0; i < d.length; i += 4) {
      nh ^= nh << 13; nh >>>= 0; nh ^= nh >>> 17; nh ^= nh << 5; nh >>>= 0;
      const n = ((nh & 255) - 127.5) * amp * 1.2;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    const cv = o.makeCanvas(W, H);
    cv.getContext('2d').putImageData(id, 0, 0);
    return cv;
  }

  /**
   * @param flat  canvas de la page plate (papier + encre)
   * @param o     { seed, strength (0..1), desk, pxPerMm, geometry, makeCanvas, mask?:Uint8Array (encre 0..255), yield }
   * @returns     Promise<canvas>
   */
  async function render(flat, o) {
    const W = flat.width, H = flat.height, k = o.pxPerMm;
    const s = clamp(o.strength == null ? 0.7 : o.strength, 0, 1);
    const rng = prng.makeRng(o.seed + '/photo');
    if (o.geometry === false || s <= 0) return scanRender(flat, o, rng);

    // ---------------- cadrage et caméra
    const outH = Math.round(H * 1.1), outW = Math.round(outH * 0.75);
    const roll = rng.tgauss() * 2.2 * D2R * s;
    const pitch = (rng.range(5, 11)) * D2R * s * (rng.chance(0.85) ? 1 : -0.5);
    const yaw = rng.tgauss() * 3.2 * D2R * s;
    const f = outH * 1.05;
    const fit = 0.93 * rng.range(0.94, 1.045);               // > 0,98 : la feuille déborde légèrement du cadre
    const Z0 = (f * H) / (fit * outH);
    const tx = rng.tgauss() * 0.02 * W * s, ty = rng.tgauss() * 0.018 * H * s;
    const R = rotation(roll, pitch, yaw);
    const Hm = mul3([f, 0, outW / 2, 0, f, outH / 2, 0, 0, 1], [R[0], R[1], tx, R[3], R[4], ty, R[6], R[7], Z0]);
    const Hi = inv3(Hm);
    const sAA = Z0 / f;

    // ---------------- relief du papier (mm) sur une grille grossière, étendue au-delà de la feuille
    const GX = 129, GY = 181, ex = 0.34, ey = 0.28;
    const Wmm = W / k, Hmm = H / k;
    const dxmm = ((1 + 2 * ex) * Wmm) / (GX - 1), dymm = ((1 + 2 * ey) * Hmm) / (GY - 1);
    const hArr = new Float32Array(GX * GY), dispU = new Float32Array(GX * GY), dispV = new Float32Array(GX * GY);
    const shade = new Float32Array(GX * GY), glare = new Float32Array(GX * GY);
    const curlAng = rng.range(0, Math.PI), curlAmp = (rng.chance(0.5) ? 1 : -1) * (1.5 + rng.range(0, 4.5)) * s;
    const waves = [0, 1, 2].map(() => ({ fx: rng.range(0.5, 2.4), fy: rng.range(0.5, 2.8), ph: rng.range(0, 6.283), a: rng.range(0.25, 0.9) * s }));
    const lift = [0, 1, 2, 3].map(() => rng.range(0, 1.7) * s * (rng.chance(0.5) ? 1 : 0.3));   // gauche, droite, haut, bas
    const edgeWob = [rng.range(0, 99), rng.range(0, 99)];
    const tileE = prng.makeNoiseTile(o.seed + '/edge', 128, 3);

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
        hArr[j * GX + i] = h * inw;
      }
    }
    // éclairage
    const el = rng.range(48, 66) * D2R, az = rng.range(0, 6.283);
    const Lx = Math.cos(az) * Math.cos(el), Ly = Math.sin(az) * Math.cos(el), Lz = Math.sin(el);
    const amb = 0.42;
    const ga = (0.07 + 0.1 * s) * rng.range(0.7, 1.2);                       // dégradé de fenêtre
    const gdx = Math.cos(az + 3.14), gdy = Math.sin(az + 3.14);
    const expo = rng.range(0.93, 1.03);
    // ombre de la main / du téléphone : tache douce près d'un bord
    const side = rng.int(4);
    const hcx = side === 0 ? -0.12 : side === 1 ? 1.12 : rng.range(0.15, 0.85), hcy = side === 2 ? -0.1 : side === 3 ? 1.1 : rng.range(0.15, 0.9);
    const hr = rng.range(0.32, 0.6), hAmp = (rng.chance(0.7) ? rng.range(0.12, 0.3) : rng.range(0.03, 0.1)) * s;
    // reflet doux
    const gx0 = rng.range(0.15, 0.85), gy0 = rng.range(0.1, 0.8), gsg = rng.range(0.22, 0.45), gk = 0.04 * s;
    const tanP = Math.tan(pitch), tanY = Math.tan(yaw);
    for (let j = 0; j < GY; j++) {
      const pv = -ey + (1 + 2 * ey) * (j / (GY - 1)), jm = j > 0 ? j - 1 : j, jp = j < GY - 1 ? j + 1 : j;
      for (let i = 0; i < GX; i++) {
        const pu = -ex + (1 + 2 * ex) * (i / (GX - 1)), im = i > 0 ? i - 1 : i, ip = i < GX - 1 ? i + 1 : i;
        const idx = j * GX + i;
        const hx = (hArr[j * GX + ip] - hArr[j * GX + im]) / ((ip - im) * dxmm), hy = (hArr[jp * GX + i] - hArr[jm * GX + i]) / ((jp - jm) * dymm);
        const nn = 1 / Math.sqrt(hx * hx + hy * hy + 1);
        const dif = (-hx * nn * Lx - hy * nn * Ly + nn * Lz) / Lz;
        const light = amb + (1 - amb) * clamp(dif, 0, 1.7);
        const grad = 1 + ga * 2 * ((pu - 0.5) * gdx + (pv - 0.5) * gdy);
        const dist = Math.hypot((pu - hcx) * 0.72, pv - hcy);
        const hand = 1 - hAmp * (1 - smooth(hr * 0.35, hr * 1.25, dist));
        shade[idx] = light * grad * hand * expo;
        const gd = Math.hypot(pu - gx0, (pv - gy0) * 0.8);
        glare[idx] = gk * Math.exp(-(gd * gd) / (2 * gsg * gsg)) * (0.6 + 0.4 * clamp(dif, 0, 1.3));
        dispU[idx] = hArr[idx] * k * tanY * 1.0 + 0;
        dispV[idx] = hArr[idx] * k * tanP * 1.0;
      }
    }
    // bords irréguliers : petit déplacement basse fréquence qui n'agit que près des bords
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

    // ---------------- micro-relief du papier (dérivées d'une tuile de bruit) et bureau
    const bump = prng.makeNoiseTile(o.seed + '/bump', 256, 4);
    const bgx = new Float32Array(256 * 256), bgy = new Float32Array(256 * 256);
    for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
      bgx[y * 256 + x] = bump.data[y * 256 + ((x + 1) & 255)] - bump.data[y * 256 + ((x + 255) & 255)];
      bgy[y * 256 + x] = bump.data[((y + 1) & 255) * 256 + x] - bump.data[((y + 255) & 255) * 256 + x];
    }
    const desk = o.desk || 'wood';
    const tile = prng.makeNoiseTile(o.seed + '/desk', 256, 5);
    const deskBase = desk === 'wood' ? [150, 108, 72] : desk === 'white' ? [214, 214, 210] : [42, 44, 49];

    // ---------------- couleur / contraste / bruit
    const warm = rng.range(0.3, 1.2);
    const wb = [1.0, 1 - 0.02 * s * warm, 1 - 0.085 * s * warm];
    const lut = new Uint8ClampedArray(256);
    for (let i = 0; i < 256; i++) { const x = i / 255, sc = x * x * (3 - 2 * x); lut[i] = 255 * (x + (sc - x) * (0.2 * s)); }
    const vigAmt = 0.24 * s;
    const mbAmp = 1.15 * s, embAmp = 0.5 * s;
    const mask = o.mask || null;
    const shOffX = -Lx * k * 1.8, shOffY = -Ly * k * 1.8;
    const liftAvg = (lift[0] + lift[1] + lift[2] + lift[3]) / 4;
    const nearScale = 1.2 + liftAvg * 0.7, farScale = 6 + liftAvg * 3;
    const focus = 1.0 + rng.tgauss() * 0.012;
    const dofAmt = 9 * s;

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
        const sx = u + hw + dispU[i00] * w00 + dispU[i10] * w10 + dispU[i01] * w01 + dispU[i11] * w11;
        const sy = v + hh + dispV[i00] * w00 + dispV[i10] * w10 + dispV[i01] * w01 + dispV[i11] * w11;
        const dEdge = Math.min(sx, W - sx, sy, H - sy);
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
          // micro-relief (grain en relief sous la lumière rasante) + encre en creux
          const tbx = (sx / k) * 1.9, tby = (sy / k) * 1.9;
          const bi = ((tby & 255) << 8) | (tbx & 255) & 255;
          const mb = 1 + mbAmp * (bgx[bi] * Lx + bgy[bi] * Ly) * 2.6;
          let emb = 1;
          if (mask) {
            const mp = iy * W + ix, m0 = mask[mp];
            const mxm = mask[mp - 1], mxp = mask[mp + 1], mym = mask[mp - W], myp = mask[mp + W];
            if (m0 | mxm | mxp | mym | myp) emb = 1 + embAmp * ((mxp - mxm) * Lx + (myp - mym) * Ly) / 255 * 0.5;
          }
          const m = sh * mb * emb;
          r = r * m + gl * 255; g = g * m + gl * 255; b = b * m + gl * 255;
        }
        if (cov < 1) {
          // bureau + ombre portée de la feuille (décalée à l'opposé de la lampe)
          const dxo = Math.max(Math.abs(sx - shOffX - hw) - hw, 0), dyo = Math.max(Math.abs(sy - shOffY - hh) - hh, 0);
          const dOut = Math.sqrt(dxo * dxo + dyo * dyo) / k;
          const dark = 1 - (0.3 * Math.exp(-dOut / nearScale) + 0.13 * Math.exp(-dOut / farScale)) * (0.4 + 0.6 * s);
          let n1;
          if (desk === 'wood') {
            // lames de largeur irrégulière, grain très fin et peu contrasté (flou par la profondeur de champ)
            const xm = x / k, ym = y / k;
            const bi2 = Math.floor(ym / 40);                       // cellule de 40 mm : sert à tirer les joints
            const seamY = (Math.imul(bi2 + 11, 2246822519) >>> 0) / 4294967296;
            const plank = Math.floor((ym + seamY * 55) / 70);
            const ps = (Math.imul(plank + 7, 2654435761) >>> 0) / 4294967296;
            const low = prng.sampleTile(tile, xm * 0.12 + ps * 300, ym * 0.2 + ps * 120);
            const mid = prng.sampleTile(tile, xm * 0.5 + ps * 50, ym * 0.9 + 33);
            const streak = prng.sampleTile(tile, xm * 0.05 + ps * 77, ym * 3.4);
            const vein = Math.pow(0.5 + 0.5 * Math.sin(ym * 1.25 + low * 26 + ps * 9), 3);
            n1 = 0.9 + 0.3 * (low - 0.5) + 0.16 * (streak - 0.5) + 0.1 * (mid - 0.5) - 0.06 * vein + (ps - 0.5) * 0.16;
            const dseam = Math.abs(((ym + seamY * 55) % 70) - 0.0);
            if (dseam < 0.35 || 70 - dseam < 0.35) n1 *= 0.7;       // joint fin
          } else n1 = 0.92 + 0.16 * prng.sampleTile(tile, x * 0.5, y * 0.5);
          const dl = n1 * dark * sh;
          const dr = deskBase[0] * dl, dg = deskBase[1] * dl, db = deskBase[2] * dl;
          r = r * cov + dr * (1 - cov); g = g * cov + dg * (1 - cov); b = b * cov + db * (1 - cov);
        }
        // vignettage + balance des blancs + courbe
        const rx = x - outW / 2, ry = y - outH / 2;
        const vg = 1 - vigAmt * ((rx * rx + ry * ry) / rMax2) * 1.6;
        const q = (y * outW + x) * 4;
        out[q] = lut[clamp(r * vg * wb[0], 0, 255) | 0];
        out[q + 1] = lut[clamp(g * vg * wb[1], 0, 255) | 0];
        out[q + 2] = lut[clamp(b * vg * wb[2], 0, 255) | 0];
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
    // ---------------- bruit capteur (luminance + chroma), plus fort dans les ombres
    let nh = (rng.int(2147483647) | 1) >>> 0;
    const noiseAmp = 1.2 + 3.2 * s;
    for (let i = 0, n = outW * outH; i < n; i++) {
      nh ^= nh << 13; nh >>>= 0; nh ^= nh >>> 17; nh ^= nh << 5; nh >>>= 0;
      const p = i * 4, lum = (out[p] + out[p + 1] + out[p + 2]) * 0.0013;
      const na = (noiseAmp * (1.3 - 0.55 * lum)) / 127.5;
      const nl = ((nh & 255) - 127.5) * na, nc = (((nh >>> 8) & 255) - 127.5) * na * 0.5, nd = (((nh >>> 16) & 255) - 127.5) * na * 0.5;
      out[p] += nl + nc; out[p + 1] += nl; out[p + 2] += nl + nd;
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
