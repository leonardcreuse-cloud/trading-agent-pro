/* prng.js — générateur pseudo-aléatoire à graine + bruits lisses.
 * Tout l'aléatoire du moteur passe par ici : même graine ⇒ même document.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // --- hachage de chaîne → 4 entiers 32 bits (cyrb128)
  function cyrb128(str) {
    let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
    for (let i = 0, k; i < str.length; i++) {
      k = str.charCodeAt(i);
      h1 = h2 ^ Math.imul(h1 ^ k, 597399067);
      h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
      h3 = h4 ^ Math.imul(h3 ^ k, 951274213);
      h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
    }
    h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067);
    h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233);
    h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213);
    h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179);
    return [(h1 ^ h2 ^ h3 ^ h4) >>> 0, (h2 ^ h1) >>> 0, (h3 ^ h1) >>> 0, (h4 ^ h1) >>> 0];
  }

  function sfc32(a, b, c, d) {
    return function () {
      a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
      let t = (a + b) | 0;
      a = b ^ (b >>> 9);
      b = (c + (c << 3)) | 0;
      c = (c << 21) | (c >>> 11);
      d = (d + 1) | 0;
      t = (t + d) | 0;
      c = (c + t) | 0;
      return (t >>> 0) / 4294967296;
    };
  }

  /** Crée un RNG déterministe à partir d'une graine (chaîne ou nombre). */
  function makeRng(seed) {
    const key = String(seed);
    const s = cyrb128(key);
    const next = sfc32(s[0], s[1], s[2], s[3]);
    for (let i = 0; i < 12; i++) next(); // échauffement
    let spare = null;
    const rng = {
      key,
      next,
      /** uniforme [a,b) */
      range(a, b) { return a + (b - a) * next(); },
      /** entier [0,n) */
      int(n) { return Math.floor(next() * n); },
      /** gaussienne N(0,1) (Box-Muller, avec réserve) */
      gauss() {
        if (spare !== null) { const v = spare; spare = null; return v; }
        let u = 0, v = 0;
        while (u === 0) u = next();
        v = next();
        const m = Math.sqrt(-2 * Math.log(u));
        spare = m * Math.sin(2 * Math.PI * v);
        return m * Math.cos(2 * Math.PI * v);
      },
      /** gaussienne tronquée à ±k sigma (évite les valeurs aberrantes) */
      tgauss(k) { k = k || 2.2; let g = rng.gauss(); if (g > k) g = k; if (g < -k) g = -k; return g; },
      chance(p) { return next() < p; },
      pick(arr) { return arr[Math.floor(next() * arr.length)]; },
      /** RNG indépendant dérivé : (graine, étiquette) */
      fork(label) { return makeRng(key + '/' + label); },
    };
    return rng;
  }

  /** Bruit de valeur 1D lisse (interpolation cosinus), période 4096 → ne se répète pas visiblement. */
  function makeNoise1D(seed) {
    const rng = makeRng('n1/' + seed);
    const N = 4096, tab = new Float32Array(N);
    for (let i = 0; i < N; i++) tab[i] = rng.next() * 2 - 1;
    function raw(x) {
      const i = Math.floor(x), f = x - i;
      const a = tab[((i % N) + N) % N], b = tab[(((i + 1) % N) + N) % N];
      const t = f * f * (3 - 2 * f);
      return a + (b - a) * t;
    }
    /** valeur dans ~[-1,1] ; `wl` = longueur d'onde dans l'unité de x ; `oct` octaves */
    function at(x, wl, oct) {
      wl = wl || 1; oct = oct || 1;
      let v = 0, amp = 1, norm = 0, f = 1 / wl;
      for (let o = 0; o < oct; o++) {
        v += amp * raw(x * f + o * 17.31);
        norm += amp; amp *= 0.5; f *= 2.07;
      }
      return v / norm;
    }
    return { at, raw };
  }

  /** Tuile de bruit 2D (fBm, périodique) pour textures : renvoie Float32Array [0,1], size×size. */
  function makeNoiseTile(seed, size, octaves, skip) {
    size = size || 256; octaves = octaves || 5; skip = skip || 0;   // skip : saute les basses fréquences (micro-textures)
    const rng = makeRng('tile/' + seed);
    const out = new Float32Array(size * size);
    let amp = 1, norm = 0;
    for (let o = skip; o < octaves; o++) {
      const cells = 4 << o; // 4, 8, 16, ...
      const grid = new Float32Array(cells * cells);
      for (let i = 0; i < grid.length; i++) grid[i] = rng.next();
      const step = size / cells;
      for (let y = 0; y < size; y++) {
        const gy = y / step, iy = Math.floor(gy), fy = gy - iy, ty = fy * fy * (3 - 2 * fy);
        const y0 = (iy % cells) * cells, y1 = ((iy + 1) % cells) * cells;
        for (let x = 0; x < size; x++) {
          const gx = x / step, ix = Math.floor(gx), fx = gx - ix, tx = fx * fx * (3 - 2 * fx);
          const x0 = ix % cells, x1 = (ix + 1) % cells;
          const a = grid[y0 + x0], b = grid[y0 + x1], c = grid[y1 + x0], d = grid[y1 + x1];
          out[y * size + x] += amp * (a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty);
        }
      }
      norm += amp; amp *= 0.5;
    }
    for (let i = 0; i < out.length; i++) out[i] /= norm;
    return { data: out, size };
  }

  /** Échantillonnage bilinéaire périodique d'une tuile (coordonnées en pixels de tuile). */
  function sampleTile(tile, x, y) {
    const n = tile.size, d = tile.data;
    x = ((x % n) + n) % n; y = ((y % n) + n) % n;
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy;
    const x1 = (ix + 1) % n, y1 = (iy + 1) % n;
    const a = d[iy * n + ix], b = d[iy * n + x1], c = d[y1 * n + ix], e = d[y1 * n + x1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + e) * fx * fy;
  }

  HW.prng = { makeRng, makeNoise1D, makeNoiseTile, sampleTile, cyrb128 };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.prng;
})(typeof window !== 'undefined' ? window : globalThis);
