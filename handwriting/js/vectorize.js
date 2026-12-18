/* vectorize.js — traitements d'image purs (tableaux typés, aucune API navigateur) : flou, composantes connexes,
 * distance, amincissement, graphe de squelette et reconstitution de traits continus.
 * Sert à transformer la photo d'une lettre manuscrite en polylignes « ligne centrale » comme celles du moteur. */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // voisinage 8 dans l'ordre circulaire : N, NE, E, SE, S, SW, W, NW
  const DX = [0, 1, 1, 1, 0, -1, -1, -1], DY = [-1, -1, 0, 1, 1, 1, 0, -1];

  // ------------------------------------------------------------------ flou gaussien séparable
  function gaussBlur(src, w, h, sigma) {
    const r = Math.max(1, Math.ceil(sigma * 3)), k = new Float32Array(2 * r + 1);
    let s = 0;
    for (let i = -r; i <= r; i++) { const v = Math.exp(-(i * i) / (2 * sigma * sigma)); k[i + r] = v; s += v; }
    for (let i = 0; i < k.length; i++) k[i] /= s;
    const tmp = new Float32Array(w * h), out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      const row = y * w;
      for (let x = 0; x < w; x++) {
        let a = 0;
        for (let i = -r; i <= r; i++) { let xx = x + i; xx = xx < 0 ? 0 : xx >= w ? w - 1 : xx; a += src[row + xx] * k[i + r]; }
        tmp[row + x] = a;
      }
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let a = 0;
        for (let i = -r; i <= r; i++) { let yy = y + i; yy = yy < 0 ? 0 : yy >= h ? h - 1 : yy; a += tmp[yy * w + x] * k[i + r]; }
        out[y * w + x] = a;
      }
    }
    return out;
  }

  function percentile(arr, q) {
    const a = Float32Array.from(arr).sort();
    return a[Math.min(a.length - 1, Math.max(0, Math.floor(q * (a.length - 1))))];
  }

  // ------------------------------------------------------------------ composantes connexes (8-voisinage)
  function label(mask, w, h) {
    const lab = new Int32Array(w * h), stack = new Int32Array(w * h), stats = [];
    let n = 0;
    for (let i0 = 0; i0 < w * h; i0++) {
      if (!mask[i0] || lab[i0]) continue;
      n++;
      let sp = 0; stack[sp++] = i0; lab[i0] = n;
      const st = { id: n, area: 0, x0: 1e9, y0: 1e9, x1: -1, y1: -1, sx: 0, sy: 0 };
      while (sp) {
        const p = stack[--sp], x = p % w, y = (p / w) | 0;
        st.area++; st.sx += x; st.sy += y;
        if (x < st.x0) st.x0 = x; if (x > st.x1) st.x1 = x; if (y < st.y0) st.y0 = y; if (y > st.y1) st.y1 = y;
        for (let k = 0; k < 8; k++) {
          const nx = x + DX[k], ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (mask[q] && !lab[q]) { lab[q] = n; stack[sp++] = q; }
        }
      }
      stats.push(st);
    }
    return { lab, n, stats };
  }

  // ------------------------------------------------------------------ distance au fond (chanfrein 3-4)
  function distance(mask, w, h) {
    const INF = 1e6, d = new Float32Array(w * h);
    for (let i = 0; i < d.length; i++) d[i] = mask[i] ? INF : 0;
    const A = 1, B = Math.SQRT2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!d[i]) continue;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + A);
      if (y > 0) { v = Math.min(v, d[i - w] + A); if (x > 0) v = Math.min(v, d[i - w - 1] + B); if (x < w - 1) v = Math.min(v, d[i - w + 1] + B); }
      d[i] = v;
    }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x; if (!d[i]) continue;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + A);
      if (y < h - 1) { v = Math.min(v, d[i + w] + A); if (x < w - 1) v = Math.min(v, d[i + w + 1] + B); if (x > 0) v = Math.min(v, d[i + w - 1] + B); }
      d[i] = v;
    }
    return d;
  }

  // ------------------------------------------------------------------ amincissement de Zhang–Suen
  function thin(mask, w, h) {
    const s = Uint8Array.from(mask), del = [];
    let changed = true;
    while (changed) {
      changed = false;
      for (let pass = 0; pass < 2; pass++) {
        del.length = 0;
        for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
          const i = y * w + x; if (!s[i]) continue;
          const p2 = s[i - w], p3 = s[i - w + 1], p4 = s[i + 1], p5 = s[i + w + 1], p6 = s[i + w], p7 = s[i + w - 1], p8 = s[i - 1], p9 = s[i - w - 1];
          const B = p2 + p3 + p4 + p5 + p6 + p7 + p8 + p9;
          if (B < 2 || B > 6) continue;
          const A = (p2 === 0 && p3 === 1 ? 1 : 0) + (p3 === 0 && p4 === 1 ? 1 : 0) + (p4 === 0 && p5 === 1 ? 1 : 0) + (p5 === 0 && p6 === 1 ? 1 : 0)
            + (p6 === 0 && p7 === 1 ? 1 : 0) + (p7 === 0 && p8 === 1 ? 1 : 0) + (p8 === 0 && p9 === 1 ? 1 : 0) + (p9 === 0 && p2 === 1 ? 1 : 0);
          if (A !== 1) continue;
          if (pass === 0) { if (p2 * p4 * p6 !== 0 || p4 * p6 * p8 !== 0) continue; } else if (p2 * p4 * p8 !== 0 || p2 * p6 * p8 !== 0) continue;
          del.push(i);
        }
        if (del.length) { changed = true; for (let j = 0; j < del.length; j++) s[del[j]] = 0; }
      }
    }
    return s;
  }

  // degré (nb de voisins) et nombre de composantes 8-connexes parmi ces voisins.
  // Deux voisins en diagonale (N et E) sont connectés entre eux : le pixel central est alors redondant (« simple »).
  // Voisins d'indice pair (N, E, S, W) : adjacents à k±1 et k±2 ; voisins d'angle (impairs) : adjacents à k±1 seulement.
  let _deg = 0, _cn = 0;
  const _v = new Uint8Array(8), _par = new Uint8Array(8);
  const _find = (a) => { while (_par[a] !== a) a = _par[a] = _par[_par[a]]; return a; };
  const _uni = (a, b) => { a = _find(a); b = _find(b); if (a !== b) _par[a] = b; };
  function degCn(sk, w, h, i) {
    const x = i % w, y = (i / w) | 0;
    let deg = 0;
    for (let k = 0; k < 8; k++) {
      const nx = x + DX[k], ny = y + DY[k];
      _v[k] = nx >= 0 && ny >= 0 && nx < w && ny < h ? sk[ny * w + nx] : 0;
      deg += _v[k]; _par[k] = k;
    }
    for (let k = 0; k < 8; k++) {
      if (!_v[k]) continue;
      const k1 = (k + 1) & 7; if (_v[k1]) _uni(k, k1);
      if ((k & 1) === 0) { const k2 = (k + 2) & 7; if (_v[k2]) _uni(k, k2); }
    }
    let cn = 0;
    for (let k = 0; k < 8; k++) if (_v[k] && _find(k) === k) cn++;
    _deg = deg; _cn = cn;
  }

  /** Retire les pixels « simples » (leur suppression ne change pas la topologie) qui ne sont pas des extrémités. */
  function cleanSimple(sk, w, h) {
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < w * h; i++) {
        if (!sk[i]) continue;
        degCn(sk, w, h, i);
        if (_cn === 1 && _deg >= 2) { sk[i] = 0; changed = true; }
      }
    }
  }

  // ------------------------------------------------------------------ squelette → traits
  const lenOf = (pts) => { let s = 0; for (let i = 1; i < pts.length; i++) s += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return s; };

  /**
   * @param skeleton  Uint8Array 0/1 (1 px d'épaisseur)
   * @param opts      { spur: longueur max d'un parasite (px), tang: longueur de calcul des tangentes (px) }
   * @returns [{ pts:[[x,y]...], closed:bool }]
   */
  function trace(skeleton, w, h, opts) {
    const o = Object.assign({ spur: 6, tang: 8, merge: 10 }, opts);
    const sk = Uint8Array.from(skeleton);
    cleanSimple(sk, w, h);
    const n = w * h;
    const type = new Uint8Array(n);          // 1 chemin · 2 extrémité · 3 jonction · 4 isolé
    for (let i = 0; i < n; i++) {
      if (!sk[i]) continue;
      degCn(sk, w, h, i);
      // squelette minimal (après nettoyage) : un pixel de chemin a exactement 2 voisins ; au-delà, c'est une jonction
      // (au centre d'une croix, deux pixels voisins ont chacun 3 voisins mais seulement 2 composantes : le degré les voit)
      type[i] = _deg === 0 ? 4 : _deg === 1 ? 2 : (_deg >= 3 ? 3 : 1);
    }
    const jm = new Uint8Array(n);
    for (let i = 0; i < n; i++) if (type[i] === 3) jm[i] = 1;
    const jl = label(jm, w, h);
    const nodes = [], nodeOf = new Int32Array(n).fill(-1);
    for (const st of jl.stats) nodes.push({ x: st.sx / st.area, y: st.sy / st.area, half: [] });
    for (let i = 0; i < n; i++) if (type[i] === 3) nodeOf[i] = jl.lab[i] - 1;
    for (let i = 0; i < n; i++) if (type[i] === 2) { nodeOf[i] = nodes.length; nodes.push({ x: i % w, y: (i / w) | 0, half: [] }); }

    const visited = new Uint8Array(n), edges = [], tmp = [];
    const nbrs = (i) => {
      tmp.length = 0;
      const x = i % w, y = (i / w) | 0;
      for (let k = 0; k < 8; k++) { const nx = x + DX[k], ny = y + DY[k]; if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue; const j = ny * w + nx; if (sk[j]) tmp.push(j); }
      return tmp;
    };
    const walk = (startPix, q) => {
      const a = nodeOf[startPix], pts = [];
      if (type[startPix] === 3) pts.push([nodes[a].x, nodes[a].y]);
      let prev = startPix, cur = q, b = -1;
      for (let guard = 0; guard < n; guard++) {
        const t = type[cur];
        if (t === 3) { b = nodeOf[cur]; pts.push([nodes[b].x, nodes[b].y]); break; }
        visited[cur] = 1;
        pts.push([cur % w, (cur / w) | 0]);
        if (t === 2) { b = nodeOf[cur]; break; }
        const list = nbrs(cur).slice();
        let nxt = -1, best = -1;
        for (const j of list) {
          if (j === prev) continue;
          if (type[j] !== 3 && visited[j]) continue;
          const d = Math.abs((j % w) - (prev % w)) + Math.abs(((j / w) | 0) - ((prev / w) | 0));
          if (d > best) { best = d; nxt = j; }
        }
        if (nxt < 0) { b = nodes.length; nodes.push({ x: cur % w, y: (cur / w) | 0, half: [] }); break; }
        prev = cur; cur = nxt;
      }
      return { a, b, pts };
    };
    for (let i = 0; i < n; i++) {
      if (type[i] !== 2 && type[i] !== 3) continue;
      for (const q of nbrs(i).slice()) {
        if (type[q] === 3) continue;                       // pixel de la même jonction (ou extrémité collée : créée côté jonction)
        if (visited[q]) continue;
        if (type[i] === 2 && type[q] === 2) { visited[i] = visited[q] = 1; edges.push({ a: nodeOf[i], b: nodeOf[q], pts: [[i % w, (i / w) | 0], [q % w, (q / w) | 0]] }); continue; }
        edges.push(walk(i, q));
      }
    }
    // extrémité collée à une jonction, vue depuis l'extrémité (le pixel voisin est de type 3) : arête de longueur ~1
    for (let i = 0; i < n; i++) {
      if (type[i] !== 2 || visited[i]) continue;
      for (const q of nbrs(i).slice()) if (type[q] === 3) { visited[i] = 1; edges.push({ a: nodeOf[i], b: nodeOf[q], pts: [[i % w, (i / w) | 0], [nodes[nodeOf[q]].x, nodes[nodeOf[q]].y]] }); }
    }
    edges.forEach((e, k) => { nodes[e.a].half.push({ e: k, end: 0 }); if (e.b >= 0) nodes[e.b].half.push({ e: k, end: 1 }); });

    // élagage des parasites (branche libre courte accrochée à une jonction). Seuil borné par la taille du glyphe :
    // dans une petite croix (+, *) les bras sont courts mais légitimes.
    const alive = edges.map(() => true);
    const spurMax = Math.min(o.spur, 0.2 * edges.reduce((t, e) => t + lenOf(e.pts), 0));
    const liveDeg = (id) => nodes[id].half.reduce((s, hf) => s + (alive[hf.e] ? 1 : 0), 0);
    for (let changed = true; changed;) {
      changed = false;
      for (let k = 0; k < edges.length; k++) {
        if (!alive[k]) continue;
        const e = edges[k], dA = liveDeg(e.a), dB = liveDeg(e.b);
        if ((dA === 1) === (dB === 1)) continue;
        if ((dA === 1 ? dB : dA) < 3) continue;
        if (lenOf(e.pts) < spurMax) { alive[k] = false; changed = true; }
      }
    }

    // fusion des jonctions proches : une croix amincie donne deux « T » collés, reliés par un court segment
    for (let changed = true; changed;) {
      changed = false;
      for (let k = 0; k < edges.length; k++) {
        if (!alive[k]) continue;
        const e = edges[k];
        if (e.a === e.b || e.b < 0 || liveDeg(e.a) < 3 || liveDeg(e.b) < 3 || lenOf(e.pts) > o.merge) continue;
        const A = nodes[e.a], B = nodes[e.b];
        A.x = (A.x + B.x) / 2; A.y = (A.y + B.y) / 2;
        alive[k] = false;
        for (const hf of B.half) { if (!alive[hf.e]) continue; const ee = edges[hf.e]; if (hf.end === 0) ee.a = e.a; else ee.b = e.a; A.half.push(hf); }
        B.half = [];
        for (const hf of A.half) { if (!alive[hf.e]) continue; const ee = edges[hf.e], q = hf.end === 0 ? ee.pts[0] : ee.pts[ee.pts.length - 1]; q[0] = A.x; q[1] = A.y; }
        changed = true;
      }
    }

    // appariement des demi-arêtes à chaque nœud (prolongement le plus droit) → chaînes continues
    const tangent = (e, end, nd) => {
      const p = e.pts, m = p.length;
      let acc = 0, j = end === 0 ? 0 : m - 1;
      const step = end === 0 ? 1 : -1, ax = p[j][0], ay = p[j][1];
      let qx = ax, qy = ay;
      for (let t = j + step; t >= 0 && t < m; t += step) { acc += Math.hypot(p[t][0] - p[t - step][0], p[t][1] - p[t - step][1]); qx = p[t][0]; qy = p[t][1]; if (acc >= o.tang) break; }
      const dx = qx - ax, dy = qy - ay, L = Math.hypot(dx, dy) || 1;
      return [dx / L, dy / L];
    };
    const link = edges.map(() => [null, null]);
    const pair = (h1, h2) => { link[h1.e][h1.end] = { e: h2.e, end: h2.end }; link[h2.e][h2.end] = { e: h1.e, end: h1.end }; };
    for (const nd of nodes) {
      const hs = nd.half.filter((hf) => alive[hf.e]);
      if (hs.length < 2) continue;
      if (hs.length === 2) { pair(hs[0], hs[1]); continue; }
      const tg = hs.map((hf) => tangent(edges[hf.e], hf.end, nd)), cand = [];
      for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) cand.push({ i, j, d: tg[i][0] * tg[j][0] + tg[i][1] * tg[j][1] });
      cand.sort((p, q) => p.d - q.d);
      const used = new Set();
      for (const c of cand) { if (c.d > -0.35) break; if (used.has(c.i) || used.has(c.j)) continue; used.add(c.i); used.add(c.j); pair(hs[c.i], hs[c.j]); }
    }
    const seen = new Set(), strokes = [];
    const chain = (e0) => {
      const items = [{ e: e0, rev: false }];
      seen.add(e0);
      let closed = false, cur = { e: e0, out: 1 };
      for (;;) {
        const l = link[cur.e][cur.out]; if (!l) break;
        if (seen.has(l.e)) { closed = true; break; }
        seen.add(l.e); items.push({ e: l.e, rev: l.end === 1 }); cur = { e: l.e, out: l.end === 1 ? 0 : 1 };
      }
      cur = { e: e0, out: 0 };
      for (;;) {
        const l = link[cur.e][cur.out]; if (!l) break;
        if (seen.has(l.e)) { closed = true; break; }
        seen.add(l.e); items.unshift({ e: l.e, rev: l.end === 0 }); cur = { e: l.e, out: l.end === 1 ? 0 : 1 };
      }
      const pts = [];
      for (const it of items) {
        const p = it.rev ? edges[it.e].pts.slice().reverse() : edges[it.e].pts;
        for (let t = 0; t < p.length; t++) {
          const last = pts[pts.length - 1];
          if (t === 0 && last && Math.hypot(last[0] - p[0][0], last[1] - p[0][1]) < 0.75) continue;
          pts.push(p[t].slice());
        }
      }
      if (closed && pts.length > 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) > 0.75) pts.push(pts[0].slice());
      return { pts, closed };
    };
    for (let k = 0; k < edges.length; k++) { if (!alive[k] || seen.has(k)) continue; const c = chain(k); if (c.pts.length >= 2) strokes.push(c); }
    if (o.debug) o.debug.graph = { nodes, edges, alive, link };

    // boucles pures (sans extrémité ni jonction)
    for (let i = 0; i < n; i++) {
      if (!sk[i] || type[i] !== 1 || visited[i]) continue;
      const pts = []; let prev = -1, cur = i;
      for (let guard = 0; guard < n; guard++) {
        visited[cur] = 1; pts.push([cur % w, (cur / w) | 0]);
        const list = nbrs(cur).slice(); let nxt = -1;
        for (const j of list) if (j !== prev && !visited[j]) { nxt = j; break; }
        if (nxt < 0) break;
        prev = cur; cur = nxt;
      }
      if (pts.length > 6) { pts.push(pts[0].slice()); strokes.push({ pts, closed: true }); }
    }
    return strokes;
  }

  // ------------------------------------------------------------------ polylignes : lissage, simplification
  function smooth(pts, win, closed) {
    const n = pts.length;
    if (n < 4 || win < 3) return pts.map((p) => p.slice());
    const r0 = (win - 1) >> 1, out = new Array(n);
    const m = closed ? n - 1 : n;                              // un tracé fermé répète son 1er point à la fin
    for (let i = 0; i < n; i++) {
      if (closed) {
        const ii = i % m; let sx = 0, sy = 0;
        for (let d = -r0; d <= r0; d++) { const j = (((ii + d) % m) + m) % m; sx += pts[j][0]; sy += pts[j][1]; }
        out[i] = [sx / (2 * r0 + 1), sy / (2 * r0 + 1)];
      } else {
        const r = Math.min(r0, i, n - 1 - i); let sx = 0, sy = 0;
        for (let d = -r; d <= r; d++) { sx += pts[i + d][0]; sy += pts[i + d][1]; }
        out[i] = [sx / (2 * r + 1), sy / (2 * r + 1)];
      }
    }
    if (closed) out[n - 1] = out[0].slice(); else { out[0] = pts[0].slice(); out[n - 1] = pts[n - 1].slice(); }
    return out;
  }

  function rdp(pts, tol) {
    const n = pts.length;
    if (n < 3) return pts.map((p) => p.slice());
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
    const st = [[0, n - 1]];
    while (st.length) {
      const [a, b] = st.pop();
      let dmax = 0, im = -1;
      const ax = pts[a][0], ay = pts[a][1], bx = pts[b][0], by = pts[b][1], dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy);
      for (let i = a + 1; i < b; i++) {
        const d = L < 1e-9 ? Math.hypot(pts[i][0] - ax, pts[i][1] - ay) : Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / L;
        if (d > dmax) { dmax = d; im = i; }
      }
      if (dmax > tol && im > 0) { keep[im] = 1; st.push([a, im], [im, b]); }
    }
    const out = [];
    for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[i].slice());
    return out;
  }

  /** Prolonge les deux extrémités libres d'une polyligne ouverte (l'amincissement raccourcit chaque bout d'environ 0,3 × épaisseur). */
  function extendEnds(pts, ext, span) {
    const n = pts.length;
    if (n < 2 || ext <= 0) return pts.map((p) => p.slice());
    const out = pts.map((p) => p.slice());
    const dirFrom = (fromEnd) => {
      const e = fromEnd ? n - 1 : 0, step = fromEnd ? -1 : 1;
      let acc = 0, j = e;
      for (let t = e + step; t >= 0 && t < n; t += step) { acc += Math.hypot(pts[t][0] - pts[t - step][0], pts[t][1] - pts[t - step][1]); j = t; if (acc >= span) break; }
      const dx = pts[e][0] - pts[j][0], dy = pts[e][1] - pts[j][1], L = Math.hypot(dx, dy);
      return L < 1e-6 ? null : [dx / L, dy / L];
    };
    const d0 = dirFrom(false), d1 = dirFrom(true);
    if (d0) { out[0][0] += d0[0] * ext; out[0][1] += d0[1] * ext; }
    if (d1) { out[n - 1][0] += d1[0] * ext; out[n - 1][1] += d1[1] * ext; }
    return out;
  }

  /** Trace épais (disques le long des polylignes) → masque, pour mesurer la fidélité (IoU). */
  function rasterize(polys, radius, w, h) {
    const m = new Uint8Array(w * h), r = Math.max(0.5, radius), R = Math.ceil(r);
    const stamp = (cx, cy) => {
      const x0 = Math.max(0, Math.floor(cx - R)), x1 = Math.min(w - 1, Math.ceil(cx + R)), y0 = Math.max(0, Math.floor(cy - R)), y1 = Math.min(h - 1, Math.ceil(cy + R));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if ((x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r) m[y * w + x] = 1;
    };
    for (const p of polys) {
      if (p.length === 1) { stamp(p[0][0], p[0][1]); continue; }
      for (let i = 1; i < p.length; i++) {
        const dx = p[i][0] - p[i - 1][0], dy = p[i][1] - p[i - 1][1], L = Math.hypot(dx, dy), s = Math.max(1, Math.ceil(L / 0.5));
        for (let t = 0; t <= s; t++) stamp(p[i - 1][0] + (dx * t) / s, p[i - 1][1] + (dy * t) / s);
      }
    }
    return m;
  }

  HW.vectorize = { extendEnds, gaussBlur, percentile, label, distance, thin, trace, smooth, rdp, rasterize, lenOf, cleanSimple };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.vectorize;
})(typeof window !== 'undefined' ? window : globalThis);
