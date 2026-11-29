/* capture.js — « Mon écriture » : de la photo (ou du scan) d'une feuille remplie au jeu de glyphes du moteur.
 *
 * Entrée : { width, height, data:RGBA } (ImageData). Aucune API navigateur : tourne dans un Worker comme dans Node (tests).
 * Étapes : repères → homographie → redressement de chaque case → seuil d'encre adaptatif (hystérésis) → composantes
 * → squelette → traits continus → étalonnage (hauteur de x, ligne de base) → glyphes { w, noJoin:1, s:[{p, late?, dot?}] }.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const V = HW.vectorize || (typeof require !== 'undefined' ? require('./vectorize.js') : null);
  const SHEET = HW.sheet || (typeof require !== 'undefined' ? require('./sheet.js') : null);

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const median = (a) => { if (!a.length) return 0; const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };

  // ------------------------------------------------------------------ homographie
  function solveH(src, dst) {
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u]);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-12) return null;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) {
        if (r === c) continue;
        const f = A[r][c] / A[c][c];
        for (let k = c; k < 9; k++) A[r][k] -= f * A[c][k];
      }
    }
    const h = []; for (let i = 0; i < 8; i++) h.push(A[i][8] / A[i][i]);
    return [h[0], h[1], h[2], h[3], h[4], h[5], h[6], h[7], 1];
  }
  const applyH = (H, x, y) => { const d = H[6] * x + H[7] * y + H[8]; return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d]; };

  // ------------------------------------------------------------------ repères
  function toGray(img) {
    const n = img.width * img.height, g = new Float32Array(n), d = img.data;
    for (let i = 0; i < n; i++) g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    return g;
  }

  function findMarkers(gray, W, H) {
    const s = Math.max(1, Math.round(Math.max(W, H) / 1000));
    const sw = Math.floor(W / s), sh = Math.floor(H / s), small = new Float32Array(sw * sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      let a = 0; for (let j = 0; j < s; j++) for (let i = 0; i < s; i++) a += gray[(y * s + j) * W + x * s + i];
      small[y * sw + x] = a / (s * s);
    }
    const bg = V.gaussBlur(small, sw, sh, Math.max(8, Math.min(sw, sh) / 10));
    const mask = new Uint8Array(sw * sh);
    for (let i = 0; i < mask.length; i++) mask[i] = small[i] / Math.max(8, bg[i]) < 0.55 ? 1 : 0;
    const L = V.label(mask, sw, sh), cand = [];
    for (const c of L.stats) {
      const bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, asp = bw / bh, fill = c.area / (bw * bh);
      if (bw < 5 || bh < 5 || bw > sw * 0.2 || bh > sh * 0.2 || asp < 0.7 || asp > 1.43 || fill < 0.55) continue;
      cand.push({ x: c.sx / c.area, y: c.sy / c.area, size: (bw + bh) / 2, area: c.area });
    }
    cand.sort((a, b) => b.area - a.area);
    const C = cand.slice(0, 14);
    if (C.length < 4) return { ok: false, error: 'markers' };
    const Wt = SHEET.MARK.centers.tr[0] - SHEET.MARK.centers.tl[0], Ht = SHEET.MARK.centers.bl[1] - SHEET.MARK.centers.tl[1];
    const target = Wt / Ht;
    let best = null;
    for (let a = 0; a < C.length; a++) for (let b = a + 1; b < C.length; b++) for (let c = b + 1; c < C.length; c++) for (let d = c + 1; d < C.length; d++) {
      const q = [C[a], C[b], C[c], C[d]];
      const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4, cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
      q.sort((m, n) => Math.atan2(m.y - cy, m.x - cx) - Math.atan2(n.y - cy, n.x - cx));
      const e = [0, 1, 2, 3].map((i) => Math.hypot(q[(i + 1) % 4].x - q[i].x, q[(i + 1) % 4].y - q[i].y));
      let convex = true, sign = 0, angPen = 0;
      for (let i = 0; i < 4; i++) {
        const p0 = q[i], p1 = q[(i + 1) % 4], p2 = q[(i + 2) % 4];
        const v1x = p1.x - p0.x, v1y = p1.y - p0.y, v2x = p2.x - p1.x, v2y = p2.y - p1.y;
        const cr = v1x * v2y - v1y * v2x; if (!sign) sign = Math.sign(cr); else if (Math.sign(cr) !== sign) convex = false;
        const cosA = (v1x * v2x + v1y * v2y) / (Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y) + 1e-9);
        angPen += Math.abs(Math.acos(clamp(cosA, -1, 1)) - Math.PI / 2) / (Math.PI / 2);
      }
      if (!convex) continue;
      angPen /= 4;
      const r = (e[0] + e[2]) / (e[1] + e[3]), asp = Math.min(Math.abs(Math.log(r / target)), Math.abs(Math.log(r * target)));
      const opp = Math.max(Math.abs(Math.log(e[0] / e[2])), Math.abs(Math.log(e[1] / e[3])));
      const sizes = q.map((m) => m.size), sizePen = Math.log(Math.max(...sizes) / Math.min(...sizes));
      const areaFrac = Math.abs((q[0].x * q[1].y - q[1].x * q[0].y) + (q[1].x * q[2].y - q[2].x * q[1].y) + (q[2].x * q[3].y - q[3].x * q[2].y) + (q[3].x * q[0].y - q[0].x * q[3].y)) / 2 / (sw * sh);
      if (asp > 0.3 || angPen > 0.35 || opp > 0.45 || sizePen > 0.6) continue;
      const score = asp + angPen + 0.5 * opp + 0.5 * sizePen - 0.15 * Math.log(areaFrac + 1e-6);
      if (!best || score < best.score) best = { score, q: q.map((m) => ({ x: m.x * s, y: m.y * s, size: m.size * s })) };
    }
    if (!best) return { ok: false, error: 'markers' };
    // affinage au plein format : barycentre des pixels sombres autour de chaque repère + détection du trou (haut-gauche)
    const q = best.q.map((m) => {
      const r = Math.ceil(m.size * 0.8), x0 = Math.max(0, Math.round(m.x - r)), x1 = Math.min(W - 1, Math.round(m.x + r)), y0 = Math.max(0, Math.round(m.y - r)), y1 = Math.min(H - 1, Math.round(m.y + r));
      let lo = 1e9, hi = -1e9;
      for (let y = y0; y <= y1; y += 2) for (let x = x0; x <= x1; x += 2) { const v = gray[y * W + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
      const thr = lo + 0.5 * (hi - lo); let sx = 0, sy = 0, sw2 = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const v = gray[y * W + x]; if (v < thr) { const wgt = thr - v; sx += x * wgt; sy += y * wgt; sw2 += wgt; } }
      const cx = sw2 ? sx / sw2 : m.x, cy = sw2 ? sy / sw2 : m.y;
      let cs = 0, cn = 0, rs = 0, rn = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const dd = Math.hypot(x - cx, y - cy) / m.size;
        if (dd < 0.14) { cs += gray[y * W + x]; cn++; } else if (dd > 0.3 && dd < 0.45) { rs += gray[y * W + x]; rn++; }
      }
      return { x: cx, y: cy, size: m.size, hole: (cs / Math.max(1, cn)) / Math.max(1, rs / Math.max(1, rn)) };
    });
    let k0 = 0; for (let i = 1; i < 4; i++) if (q[i].hole > q[k0].hole) k0 = i;
    if (q[k0].hole < 1.6) return { ok: false, error: 'orientation' };
    const ord = [q[k0], q[(k0 + 1) % 4], q[(k0 + 2) % 4], q[(k0 + 3) % 4]];     // TL, TR, BR, BL (sens horaire à l'écran)
    return { ok: true, pts: ord.map((m) => [m.x, m.y]), size: ord[0].size, score: best.score };
  }

  // ------------------------------------------------------------------ redressement d'une case
  function rectify(gray, W, H, Hm, cell, ppm, ss) {
    const pad = SHEET.CELL.pad, cw = Math.round((cell.w + 2 * pad) * ppm), ch = Math.round((cell.h + 2 * pad) * ppm);
    const out = new Float32Array(cw * ch), x0 = cell.x - pad, y0 = cell.y - pad;
    for (let v = 0; v < ch; v++) for (let u = 0; u < cw; u++) {
      let acc = 0;
      for (let j = 0; j < ss; j++) for (let i = 0; i < ss; i++) {
        const [px, py] = applyH(Hm, x0 + (u + (i + 0.5) / ss) / ppm, y0 + (v + (j + 0.5) / ss) / ppm);
        const fx = clamp(px, 0, W - 1.001), fy = clamp(py, 0, H - 1.001), ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy;
        const a = gray[iy * W + ix], b = gray[iy * W + ix + 1], c = gray[(iy + 1) * W + ix], d = gray[(iy + 1) * W + ix + 1];
        acc += (a * (1 - tx) + b * tx) * (1 - ty) + (c * (1 - tx) + d * tx) * ty;
      }
      out[v * cw + u] = acc / (ss * ss);
    }
    return { data: out, w: cw, h: ch };
  }

  // ------------------------------------------------------------------ une case → traits (en pixels de la case)
  const DOT_OK = 'ij.:;!?…';
  const FLAT = 'acemnorsuvwxz';

  function processCell(Rn, cw, ch, cell, th, ppm) {
    const pad = SHEET.CELL.pad, cx0 = pad * ppm, cx1 = (pad + cell.w) * ppm, cy0 = pad * ppm, cy1 = (pad + cell.h) * ppm;
    const Rb = V.gaussBlur(Rn, cw, ch, 0.8);
    const low = new Uint8Array(cw * ch);
    for (let i = 0; i < low.length; i++) low[i] = Rb[i] < th.low ? 1 : 0;
    const L = V.label(low, cw, ch);
    const strong = new Int32Array(L.n + 1), inside = new Int32Array(L.n + 1);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      const l = L.lab[y * cw + x]; if (!l) continue;
      if (Rb[y * cw + x] < th.high) strong[l]++;
      if (x >= cx0 && x < cx1 && y >= cy0 && y < cy1) inside[l]++;
    }
    const minArea = 0.13 * ppm * ppm, keep = new Uint8Array(L.n + 1);
    let kept = 0;
    for (const st of L.stats) {
      if (strong[st.id] < 3 || st.area < minArea || inside[st.id] / st.area < 0.4) continue;
      keep[st.id] = 1; kept++;
    }
    const res = { ch: cell.ch, variant: cell.variant, i: cell.i, strokes: [], dots: [], flags: [], iou: 0, status: 'ok', wpx: 0 };
    if (!kept) { res.status = 'empty'; return res; }
    const mask = new Uint8Array(cw * ch), dotMask = new Uint8Array(cw * ch);
    let minR = 9;
    for (let i = 0; i < mask.length; i++) if (keep[L.lab[i]]) { mask[i] = 1; if (Rb[i] < minR) minR = Rb[i]; }
    // les petites taches rondes (points de i, j, :, ; ! ? .) sont des points, pas des traits
    const dots = [];
    if (DOT_OK.includes(cell.ch)) {
      for (const st of L.stats) {
        if (!keep[st.id]) continue;
        const bw = st.x1 - st.x0 + 1, bh = st.y1 - st.y0 + 1, fill = st.area / (bw * bh), asp = Math.max(bw, bh) / Math.min(bw, bh);
        if (Math.max(bw, bh) <= 2.3 * ppm && fill >= 0.6 && asp <= 1.8) dots.push(st.id);
      }
      // un caractère entièrement composé de taches rondes (.) garde au moins un point ; (:) en garde deux
      if (dots.length) for (let i = 0; i < mask.length; i++) if (dots.includes(L.lab[i])) { mask[i] = 0; dotMask[i] = 1; }
    }
    const dt = V.distance(Uint8Array.from(mask.map((m, i) => (m || dotMask[i] ? 1 : 0))), cw, ch);
    const sk = V.thin(mask, cw, ch), dv = [];
    for (let i = 0; i < sk.length; i++) if (sk[i]) dv.push(dt[i]);
    let wpx = dv.length ? 2 * median(dv) : 0;
    if (!dv.length) { const dd = []; for (let i = 0; i < dotMask.length; i++) if (dotMask[i]) dd.push(dt[i]); wpx = dd.length ? 2 * Math.max(...dd) * 0.6 : 0; }
    res.wpx = wpx;
    const w = Math.max(3, wpx);
    const strokes = V.trace(sk, cw, ch, { spur: 1.0 * w + 1, tang: 1.5 * w + 3, merge: 1.6 * w + 2 });
    const win = clamp(Math.round(0.9 * w) | 1, 5, 11);
    for (const s of strokes) {
      let p = V.rdp(V.smooth(s.pts, win, s.closed), 0.9);
      if (!s.closed) p = V.extendEnds(p, 0.3 * w, 1.5 * w);          // compense le raccourcissement de l'amincissement
      if (p.length >= 2 && V.lenOf(p) >= 1.2 * w) res.strokes.push({ pts: p, closed: s.closed });
    }
    for (const id of dots) { const st = L.stats[id - 1]; res.dots.push([st.sx / st.area, st.sy / st.area, Math.max(st.x1 - st.x0 + 1, st.y1 - st.y0 + 1)]); }
    // fidélité : trait reconstruit (épaisseur mesurée) vs masque
    const target = Uint8Array.from(mask.map((m, i) => (m || dotMask[i] ? 1 : 0)));
    const ras = V.rasterize(res.strokes.map((s) => s.pts), Math.max(1, w / 2), cw, ch);
    for (const d of res.dots) { const r1 = V.rasterize([[[d[0], d[1]]]], Math.max(1, d[2] / 2), cw, ch); for (let i = 0; i < ras.length; i++) if (r1[i]) ras[i] = 1; }
    let inter = 0, uni = 0; for (let i = 0; i < target.length; i++) { const a = target[i], b = ras[i]; if (a && b) inter++; if (a || b) uni++; }
    res.iou = inter / Math.max(1, uni);
    res.minR = minR; res.mask = target;
    let outside = 0, tot = 0; for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) if (target[y * cw + x]) { tot++; if (x < cx0 || x >= cx1 || y < cy0 || y >= cy1) outside++; }
    if (tot && outside / tot > 0.06) res.flags.push('outside');
    if (minR > th.high + 0.08) res.flags.push('faint');
    if (!res.strokes.length && !res.dots.length) res.status = 'empty';
    else if (res.iou < 0.45) res.status = 'bad';
    else if (res.iou < 0.6 || res.flags.length) res.status = 'weak';
    return res;
  }

  // ------------------------------------------------------------------ assemblage des glyphes
  const FLAT_BOTTOM = 'abcdefhiklmnorstuvwxzABCDEFGHIKLMNOPRSTUVWXYZ0123456789';
  const DESC_TOP = 'gjpqy';

  function orient(pts, closed, xh) {
    let p = pts.map((q) => q.slice());
    if (closed) {
      p.pop();                                                  // retire le point répété
      let k = 0; for (let i = 1; i < p.length; i++) if (p[i][1] < p[k][1]) k = i;
      p = p.slice(k).concat(p.slice(0, k));
      let a = 0; for (let i = 0; i < p.length; i++) { const q = p[(i + 1) % p.length]; a += p[i][0] * q[1] - q[0] * p[i][1]; }
      if (a > 0) { p = [p[0]].concat(p.slice(1).reverse()); }   // sens trigonométrique à l'écran (écriture usuelle du « o »)
      p.push(p[0].slice());
      return p;
    }
    const a = p[0], b = p[p.length - 1];
    const startFirst = Math.abs(a[1] - b[1]) > 0.35 * xh ? a[1] < b[1] : a[0] <= b[0];
    return startFirst ? p : p.reverse();
  }

  // groupes dont les glyphes doivent avoir la même hauteur (la taille propre à chaque case est du bruit d'écriture)
  const GROUPS = { flat: FLAT, tall: 'bdhkl', upper: 'ABCDEFGHIKLMNOPRSTUVWXYZ', digit: '0123456789' };
  const groupOf = (ch) => { for (const g of Object.keys(GROUPS)) if (GROUPS[g].includes(ch)) return g; return null; };

  function assemble(cellsRes, cal) {
    const { xh, vb } = cal, BEAR = 0.07;
    const rr = (v) => Math.round(v * 1000) / 1000;
    const perCell = [], items = [];
    // passe 1 : unités de hauteur de x, alignement sur la ligne de base
    for (const r of cellsRes) {
      const info = { i: r.i, ch: r.ch, variant: r.variant, status: r.status, iou: r.iou, flags: r.flags };
      if (r.status === 'empty' || r.status === 'bad') { perCell.push(info); continue; }
      const ch = r.ch;
      const S = r.strokes.map((s) => ({ pts: orient(s.pts, s.closed, xh), closed: s.closed }));
      let xmin = 1e9, xmax = -1e9, ymin = 1e9, ymax = -1e9;
      const upd = (x, y) => { if (x < xmin) xmin = x; if (x > xmax) xmax = x; if (y < ymin) ymin = y; if (y > ymax) ymax = y; };
      for (const s of S) for (const q of s.pts) upd(q[0], q[1]);
      const hasMain = S.length > 0;
      const mb = [xmin, xmax, ymin, ymax];
      for (const d of r.dots) if (!hasMain) upd(d[0], d[1]);
      if (xmin > xmax) { info.status = 'empty'; perCell.push(info); continue; }
      let dy = 0;
      if (hasMain) {
        const bottom = (vb - mb[3]) / xh, top = (vb - mb[2]) / xh;
        if (FLAT_BOTTOM.includes(ch) && Math.abs(bottom) < 0.3) dy = bottom;
        else if (DESC_TOP.includes(ch)) { const t0 = ch === 'j' ? (vb - Math.min(...S.map((s) => Math.min(...s.pts.map((q) => q[1]))))) / xh : top; if (Math.abs(t0 - 1) < 0.3) dy = t0 - 1; }
      }
      const X = (px) => (px - xmin) / xh, Y = (py) => (vb - py) / xh - dy;
      const strokes = S.map((s) => ({ p: s.pts.map((q) => [X(q[0]), Y(q[1])]), closed: s.closed }));
      const dots = r.dots.map((d) => [X(d[0]), Y(d[1])]);
      const ys = []; for (const s of strokes) for (const q of s.p) ys.push(q[1]);
      const h = ys.length ? Math.max(...ys) - Math.min(...ys) : 0, top = ys.length ? Math.max(...ys) : 0;
      items.push({ info, ch, strokes, dots, hasMain, h, top, w: (xmax - xmin) / xh });
    }
    // passe 2 : hauteur commune par groupe (facteur borné : on corrige le bruit, pas le style de l'utilisateur)
    const med = {};
    for (const g of Object.keys(GROUPS)) { const hs = items.filter((it) => groupOf(it.ch) === g && it.hasMain && it.h > 0.3).map((it) => (g === 'flat' ? it.h : it.top)); med[g] = hs.length >= 3 ? median(hs) : 0; }
    for (const it of items) {
      const g = groupOf(it.ch); let f = 1;
      if (g && med[g] && it.hasMain) f = clamp(med[g] / (g === 'flat' ? it.h : it.top), 0.82, 1.22);
      it.f = f;
    }
    // passe 3 : mise à l'échelle, drapeaux de traits, tri, arrondis
    const glyphs = {};
    for (const it of items) {
      const f = it.f, ch = it.ch;
      let xmin = 1e9, xmax = -1e9;
      for (const s of it.strokes) for (const q of s.p) { q[0] *= f; q[1] *= f; if (q[0] < xmin) xmin = q[0]; if (q[0] > xmax) xmax = q[0]; }
      for (const d of it.dots) { d[0] *= f; d[1] *= f; if (!it.hasMain) { if (d[0] < xmin) xmin = d[0]; if (d[0] > xmax) xmax = d[0]; } }
      const shift = BEAR - xmin;
      for (const s of it.strokes) for (const q of s.p) q[0] += shift;
      for (const d of it.dots) d[0] += shift;
      const out = [];
      for (const s of it.strokes) {
        const xs = s.p.map((q) => q[0]), ys = s.p.map((q) => q[1]);
        const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys), cy = (Math.max(...ys) + Math.min(...ys)) / 2;
        let late = false;
        if ((ch === 't' || ch === 'f') && bw >= 1.6 * bh && cy > 0.55 && cy < 1.4) late = true;   // barre : tracée après le mot
        if ((ch === 'i' || ch === 'j') && Math.min(...ys) > 1.1) late = true;                      // point en forme de trait
        const o = { p: s.p.map((q) => [rr(q[0]), rr(q[1])]) }; if (late) o.late = 1;
        out.push({ o, late, x0: o.p[0][0], y0: o.p[0][1] });
      }
      out.sort((a, b) => (a.late - b.late) || (a.x0 - b.x0) || (a.y0 - b.y0));
      const sOut = out.map((e) => e.o);
      for (const d of it.dots) sOut.push({ p: [[rr(d[0]), rr(d[1])]], dot: 1, late: 1 });
      const g = { w: rr(Math.max(0.3, (xmax - xmin) + 2 * BEAR)), noJoin: 1, s: sOut };
      (glyphs[ch] = glyphs[ch] || []).push({ v: it.info.variant, g });
      it.info.scale = Math.round(f * 100) / 100;
      perCell.push(it.info);
    }
    const set = {};
    for (const ch of Object.keys(glyphs)) set[ch] = glyphs[ch].sort((a, b) => a.v - b.v).map((e) => e.g);
    return { glyphs: set, perCell: perCell.sort((a, b) => a.i - b.i) };
  }

  // ------------------------------------------------------------------ validation (client ET serveur)
  const LIMITS = { chars: 160, variants: 4, strokes: 14, points: 480, totalPoints: 70000, bytes: 450000, x: [-1, 5], y: [-2.5, 4.5], w: [0.1, 4] };

  /**
   * Valide et nettoie un jeu de glyphes : liste blanche stricte des champs, bornes sur tout (tailles, nombres, coordonnées).
   * Le serveur ne stocke et ne rend QUE la copie nettoyée `set`. Renvoie { ok, errors, set, stats }.
   */
  function validateGlyphSet(input) {
    const errors = [], out = {};
    const r3 = (v) => Math.round(v * 1000) / 1000;
    if (!input || typeof input !== 'object' || Array.isArray(input)) return { ok: false, errors: ['jeu de glyphes invalide'], set: {}, stats: {} };
    let nChars = 0, total = 0;
    const fail = (m) => { if (errors.length < 12) errors.push(m); };
    for (const key of Object.keys(input)) {
      if (Array.from(key).length !== 1) { fail('clé invalide'); continue; }
      if (++nChars > LIMITS.chars) { fail('trop de caractères'); break; }
      const arr = input[key];
      if (!Array.isArray(arr) || arr.length < 1 || arr.length > LIMITS.variants) { fail('« ' + key + ' » : nombre de variantes'); continue; }
      const vs = [];
      for (const g of arr) {
        if (!g || typeof g !== 'object' || Array.isArray(g)) { fail('« ' + key + ' » : glyphe invalide'); continue; }
        const w = Number(g.w);
        if (!(w >= LIMITS.w[0] && w <= LIMITS.w[1])) { fail('« ' + key + ' » : largeur'); continue; }
        if (!Array.isArray(g.s) || g.s.length < 1 || g.s.length > LIMITS.strokes) { fail('« ' + key + ' » : nombre de traits'); continue; }
        const S = []; let bad = false;
        for (const st of g.s) {
          if (!st || typeof st !== 'object' || !Array.isArray(st.p) || st.p.length < 1 || st.p.length > LIMITS.points) { bad = true; break; }
          const P = [];
          for (const q of st.p) {
            if (!Array.isArray(q) || q.length !== 2) { bad = true; break; }
            const x = Number(q[0]), y = Number(q[1]);
            if (!Number.isFinite(x) || !Number.isFinite(y) || x < LIMITS.x[0] || x > LIMITS.x[1] || y < LIMITS.y[0] || y > LIMITS.y[1]) { bad = true; break; }
            P.push([r3(x), r3(y)]);
          }
          if (bad) break;
          total += P.length;
          const o2 = { p: P }; if (st.late) o2.late = 1; if (st.dot) o2.dot = 1;
          S.push(o2);
        }
        if (bad) { fail('« ' + key + ' » : trait invalide'); continue; }
        vs.push({ w: r3(w), noJoin: 1, s: S });
      }
      if (vs.length) out[key] = vs;
    }
    if (total > LIMITS.totalPoints) fail('jeu trop volumineux (points)');
    const bytes = JSON.stringify(out).length;
    if (bytes > LIMITS.bytes) fail('jeu trop volumineux (octets)');
    return { ok: errors.length === 0 && Object.keys(out).length > 0, errors, set: out, stats: { chars: Object.keys(out).length, points: total, bytes } };
  }

  // ------------------------------------------------------------------ analyse complète
  function analyze(img, opts) {
    const o = Object.assign({ ppm: 12, debug: false }, opts);
    const W = img.width, H = img.height, gray = toGray(img);
    const mk = findMarkers(gray, W, H);
    if (!mk.ok) return { ok: false, error: mk.error };
    const mm = SHEET.MARK.centers, tpl = [mm.tl, mm.tr, mm.br, mm.bl];
    const Hm = solveH(tpl, mk.pts);
    if (!Hm) return { ok: false, error: 'homography' };
    const scale = Math.hypot(mk.pts[1][0] - mk.pts[0][0], mk.pts[1][1] - mk.pts[0][1]) / (mm.tr[0] - mm.tl[0]);   // px photo / mm
    if (scale < 4) return { ok: false, error: 'resolution', scale };
    const ss = clamp(Math.floor(scale / o.ppm), 1, 3);
    const cells = SHEET.cells(), pad = SHEET.CELL.pad;
    // 1) redressement + normalisation (reflectance = gris / blanc du papier de la case)
    const crops = [], hist = new Float64Array(131); let nHist = 0;
    for (const cell of cells) {
      if (o.onProgress) o.onProgress(0.02 + 0.13 * crops.length / cells.length, 'rectify');
      const r = rectify(gray, W, H, Hm, cell, o.ppm, ss), sorted = Float32Array.from(r.data).sort();
      const bg = Math.max(30, sorted[Math.floor(sorted.length * 0.88)]);
      const Rn = new Float32Array(r.data.length);
      for (let i = 0; i < Rn.length; i++) Rn[i] = clamp(r.data[i] / bg, 0, 1.3);
      crops.push({ Rn, w: r.w, h: r.h, bg });
      const x0 = Math.round((pad + 0.8) * o.ppm), x1 = Math.round((pad + cell.w - 0.8) * o.ppm), y0 = Math.round((pad + 0.8) * o.ppm), y1 = Math.round((pad + cell.h - 0.8) * o.ppm);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { hist[Math.min(130, (Rn[y * r.w + x] * 100) | 0)]++; nHist++; }
    }
    // 2) seuils d'encre : niveau des 1 % de pixels les plus sombres de la feuille
    let acc = 0, ink = 0, cnt = 0;
    for (let b = 0; b <= 130; b++) { if (acc >= nHist * 0.01) break; const take = Math.min(hist[b], nHist * 0.01 - acc); ink += (b / 100 + 0.005) * take; cnt += take; acc += take; }
    const inkLevel = cnt ? ink / cnt : 1;
    if (inkLevel > 0.72) return { ok: false, error: 'blank', inkLevel };
    const th = { low: Math.min(0.66, inkLevel + 0.55 * (1 - inkLevel)), high: Math.min(0.5, inkLevel + 0.3 * (1 - inkLevel)) };
    // 3) vectorisation des cases
    const res = cells.map((cell, k) => { const r = processCell(crops[k].Rn, crops[k].w, crops[k].h, cell, th, o.ppm); if (o.onProgress) o.onProgress(0.15 + 0.8 * (k + 1) / cells.length, 'cells'); return r; });
    if (!o.debug) for (const r of res) delete r.mask;
    // 4) étalonnage : hauteur de x et ligne de base (lettres sans hampe ni jambage)
    const vb0 = (SHEET.CELL.base + pad) * o.ppm, hs = [], bs = [];
    for (const r of res) {
      if (!FLAT.includes(r.ch) || r.status !== 'ok' || !r.strokes.length) continue;
      let lo = 1e9, hi = -1e9; for (const s of r.strokes) for (const q of s.pts) { if (q[1] < lo) lo = q[1]; if (q[1] > hi) hi = q[1]; }
      hs.push(hi - lo); bs.push(hi - vb0);
    }
    if (hs.length < 8) return { ok: false, error: 'few', usable: hs.length };
    const xh = median(hs), vb = vb0 + median(bs);
    const asm = assemble(res, { xh, vb });
    const wMed = median(res.filter((r) => r.wpx > 0).map((r) => r.wpx));
    const present = new Set(Object.keys(asm.glyphs)), want = Array.from(new Set(cells.map((c) => c.ch)));
    const missing = want.filter((c) => !present.has(c));
    const count = (s) => res.filter((r) => r.status === s).length;
    const out = {
      ok: true, glyphs: asm.glyphs, perCell: asm.perCell, missing,
      stats: { cells: res.length, ok: count('ok'), weak: count('weak'), bad: count('bad'), empty: count('empty'), scale: Math.round(scale * 10) / 10, inkLevel: Math.round(inkLevel * 1000) / 1000, xHeightMm: Math.round((xh / o.ppm) * 100) / 100, penWidthMm: Math.round((wMed / o.ppm) * 100) / 100, markerScore: Math.round(mk.score * 100) / 100 },
    };
    if (o.debug) out.debug = { crops, res, th, Hm, markers: mk.pts, xh, vb };
    return out;
  }

  HW.capture = { analyze, validateGlyphSet, LIMITS, findMarkers, solveH, applyH, rectify, processCell, assemble };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.capture;
})(typeof window !== 'undefined' ? window : globalThis);
