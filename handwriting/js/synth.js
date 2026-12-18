/* synth.js — synthèse d'occurrences de lettres et de mots.
 *
 * Un mot synthétisé = traits denses [x, y, pression] en unités de x-height, ligne de base y=0 (y vers le haut).
 * Chaque lettre est tirée d'une distribution : transformation affine propre, champ de déformation
 * basse fréquence, bruit corrélé le long du trait, dérives lentes (pente, taille, pression, ligne de base).
 * Deux occurrences d'une même lettre ne sont donc jamais identiques.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const prng = HW.prng || (typeof require !== 'undefined' ? require('./prng.js') : null);
  const glyphsMod = HW.glyphs || (typeof require !== 'undefined' ? require('./glyphs.js') : null);

  const D2R = Math.PI / 180;
  const STEP = 0.075; // pas d'échantillonnage (unités de x-height) ≈ 0,2 mm

  /** Crée un « écrivain » : style résolu + graine + dérives lentes. */
  function createWriter(S, seed) {
    const noise = (k) => prng.makeNoise1D(seed + '/' + k);
    return {
      S, seed: String(seed),
      G: glyphsMod.forStyle(S),
      rng: prng.makeRng(seed),
      drift: { slant: noise('sl'), size: noise('sz'), base: noise('bs'), press: noise('pr'), wid: noise('wd') },
      wob: [noise('w1'), noise('w2')],
    };
  }

  // ---------- Catmull-Rom centripète ----------
  function crSample(p0, p1, p2, p3, t) {
    // Barry–Goldman, alpha = 0.5
    const d01 = Math.pow(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) + 1e-6, 0.5);
    const d12 = Math.pow(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) + 1e-6, 0.5);
    const d23 = Math.pow(Math.hypot(p3[0] - p2[0], p3[1] - p2[1]) + 1e-6, 0.5);
    const t0 = 0, t1 = d01, t2 = d01 + d12, t3 = d01 + d12 + d23;
    const tt = t1 + (t2 - t1) * t;
    const out = [0, 0, 0];
    for (let k = 0; k < 3; k++) {
      const a0 = p0[k], a1 = p1[k], a2 = p2[k], a3 = p3[k];
      const A1 = ((t1 - tt) * a0 + (tt - t0) * a1) / (t1 - t0);
      const A2 = ((t2 - tt) * a1 + (tt - t1) * a2) / (t2 - t1);
      const A3 = ((t3 - tt) * a2 + (tt - t2) * a3) / (t3 - t2);
      const B1 = ((t2 - tt) * A1 + (tt - t0) * A2) / (t2 - t0);
      const B2 = ((t3 - tt) * A2 + (tt - t1) * A3) / (t3 - t1);
      out[k] = ((t2 - tt) * B1 + (tt - t1) * B2) / (t2 - t1);
    }
    return out;
  }

  /** Points de contrôle [x,y,pr] → polyligne dense (spline lissée, mélangée au polygone selon `smooth`). */
  function densify(ctrl, smooth) {
    const n = ctrl.length;
    if (n === 1) return [ctrl[0].slice()];
    const out = [];
    for (let i = 0; i < n - 1; i++) {
      const p1 = ctrl[i], p2 = ctrl[i + 1];
      const p0 = i > 0 ? ctrl[i - 1] : [2 * p1[0] - p2[0], 2 * p1[1] - p2[1], p1[2]];
      const p3 = i + 2 < n ? ctrl[i + 2] : [2 * p2[0] - p1[0], 2 * p2[1] - p1[1], p2[2]];
      const len = Math.hypot(p2[0] - p1[0], p2[1] - p1[1]);
      const m = Math.max(1, Math.ceil(len / STEP));
      for (let j = 0; j < m; j++) {
        const t = j / m;
        const q = n === 2 ? null : crSample(p0, p1, p2, p3, t);
        const lx = p1[0] + (p2[0] - p1[0]) * t, ly = p1[1] + (p2[1] - p1[1]) * t, lp = p1[2] + (p2[2] - p1[2]) * t;
        if (!q) out.push([lx, ly, lp]);
        else out.push([lx + (q[0] - lx) * smooth, ly + (q[1] - ly) * smooth, lp + (q[2] - lp) * 1]);
      }
    }
    out.push(ctrl[n - 1].slice());
    return out;
  }

  const hashStr = (str) => prng.cyrb128(str)[0];

  /** Paramètres d'une occurrence de lettre. */
  function makeInstance(W, R, t, ox, digit) {
    const S = W.S, j = S.jitter * (digit ? 0.55 : 1);   // chiffres : jamais bâclés (dates, nombres)
    const d = W.drift;
    const slantDeg = S.slant + d.slant.at(t, 48, 2) * S.driftSlant + R.tgauss() * S.slantVar;
    const sizeF = (1 + d.size.at(t, 34, 2) * S.driftSize + R.tgauss() * S.sizeVar);
    const widF = Math.max(digit ? 0.98 : 0, S.wid * (1 + d.wid.at(t, 60, 1) * S.driftWid + R.tgauss() * S.widVar));
    const wa = 0.028 * j;
    return {
      ox,
      sx: sizeF * widF, sy: sizeF,
      lean: Math.tan(slantDeg * D2R),
      ascLean: R.tgauss() * 0.06 * j,
      by: d.base.at(t, 20, 2) * S.driftBase + R.tgauss() * S.baseVar,
      wx1: R.tgauss() * wa, wf1: R.range(2.2, 5.2), wp1: R.range(0, 6.28),
      wx2: R.tgauss() * wa * 0.7, wf2: R.range(2.0, 4.5), wp2: R.range(0, 6.28),
      wy1: R.tgauss() * wa * 0.8, wf3: R.range(2.0, 5.0), wp3: R.range(0, 6.28),
      wy2: R.tgauss() * wa * 0.6, wf4: R.range(2.2, 4.8), wp4: R.range(0, 6.28),
      press: S.pressure * (1 + d.press.at(t, 130, 2) * S.driftPress + R.tgauss() * 0.06),
      endJit: 0.03 * j,
    };
  }

  function xf(q, I, pr) {
    let x = q[0], y = q[1];
    const x1 = x + I.wx1 * Math.sin(I.wf1 * y + I.wp1) + I.wx2 * Math.sin(I.wf2 * x + I.wp2);
    const y1 = y + I.wy1 * Math.sin(I.wf3 * x + I.wp3) + I.wy2 * Math.sin(I.wf4 * y + I.wp4);
    const asc = y1 > 1.25 ? (y1 - 1.25) * I.ascLean : 0;
    return [I.ox + x1 * I.sx + (y1 * I.lean + asc) * I.sy, y1 * I.sy + I.by, pr];
  }

  /** Synthétise un mot (sans espaces). `wordKey` = index stable ; `tBase` = index global du 1er caractère. */
  function synthWord(W, text, wordKey, tBase) {
    const S = W.S;
    const R = W.rng.fork('w' + wordKey);
    const chars = Array.from(text.normalize('NFC'));
    const VR = R.fork('var');
    const pickVariant = () => { const u = VR.next(); return u < 0.4 ? 0 : u < 0.6 ? 1 : u < 0.8 ? 2 : 3; };
    const toks = chars.map((ch) => ({ ch, gi: W.G.get(ch, pickVariant()) }));
    const nT = toks.length;

    // 1) décisions de liaison (paire k → k+1)
    const joinFlag = new Array(nT).fill(false);
    let prevJoined = false;
    for (let k = 0; k + 1 < nT; k++) {
      const a = toks[k].gi.g, b = toks[k + 1].gi.g;
      if (!a || !b || !a.out || !b.in) { prevJoined = false; continue; }
      if (a.noJoinTo && a.noJoinTo.indexOf(toks[k + 1].ch) >= 0) { joinFlag[k] = false; prevJoined = false; continue; }
      const mul = (a.joinOut == null ? 1 : a.joinOut) * (b.joinIn == null ? 1 : b.joinIn);
      const p = Math.min(0.995, S.join * mul * (prevJoined ? 1.06 : 0.92));
      joinFlag[k] = R.chance(p);
      prevJoined = joinFlag[k];
    }

    const strokes = [];       // traits principaux : {c:[[x,y,pr]], cont, dot}
    const lates = [];         // traits différés
    const fallbacks = [];
    let ox = 0, last = null;  // `last` = dernier trait principal (extensible pour la liaison)
    let inst = null, prevInst = null;
    const LITE = 0.72;

    for (let k = 0; k < nT; k++) {
      const { ch, gi } = toks[k];
      const t = tBase + k;
      if (gi.fallback) {
        const sc = 1 + R.tgauss() * S.sizeVar;
        fallbacks.push({ ch, x: ox, w: gi.w * sc });
        ox += gi.w * sc + S.gap * 2;
        last = null;
        continue;
      }
      const g = gi.g;
      inst = makeInstance(W, R, t, ox, /[0-9]/.test(ch));
      const joinedIn = k > 0 && joinFlag[k - 1] && last;
      const joinOut = joinFlag[k];
      const prevG = k > 0 ? toks[k - 1].gi.g : null;

      // position horizontale : en liaison, distance minimale entre le pied précédent et le point d'approche
      if (joinedIn) {
        const E = last.c[last.c.length - 1];
        let anchor;                                   // où arrive le trait de liaison dans la lettre suivante
        if (prevG.exitHigh) {
          anchor = xf(g.s.filter((q) => !q.late)[0].p[0], Object.assign({}, inst, { ox: 0 }), 1);
          const o0 = xf(prevG.out[0], prevInst, LITE);
          const need = o0[0] + 0.12 * inst.sx - anchor[0];
          if (inst.ox < need) inst.ox = need;
        } else {
          anchor = xf(g.in[0], Object.assign({}, inst, { ox: 0 }), LITE);
          const need = E[0] + 0.15 * inst.sx - anchor[0];
          if (inst.ox < need) inst.ox = need;
        }
      }
      const I = inst;

      const mains = g.s.filter((s) => !s.late);
      const lateS = g.s.filter((s) => s.late);
      let prevStrokeEnd = null;

      for (let m = 0; m < mains.length; m++) {
        const st = mains[m];
        const pts = st.p.map((q) => xf(q, I, 1));
        // extrémités un peu aléatoires (boucles qui ne ferment pas exactement)
        if (pts.length > 2 && !st.cont) {
          pts[0][0] += R.tgauss() * I.endJit; pts[0][1] += R.tgauss() * I.endJit * 0.7;
        }
        if (pts.length > 2) {
          const e = pts[pts.length - 1];
          e[0] += R.tgauss() * I.endJit * 1.6; e[1] += R.tgauss() * I.endJit;
        }
        let isCont = !!st.cont && S.join >= 0.3;
        if (m > 0 && st.cont && S.join >= 0.3 && prevStrokeEnd) {
          // retrace explicite depuis le point d'arrivée du trait précédent
          const d0 = Math.hypot(pts[0][0] - prevStrokeEnd[0], pts[0][1] - prevStrokeEnd[1]);
          if (d0 > 0.02) pts.unshift([prevStrokeEnd[0], prevStrokeEnd[1], 1]);
        }
        if (m === 0 && joinedIn) {
          // liaison : on prolonge le trait précédent
          const E = last.c[last.c.length - 1];
          if (prevG.exitHigh) {
            const o0 = xf(prevG.out[0], prevInst, LITE);
            last.c.push(o0);
          } else if (g.in) {
            last.c.push(xf(g.in[0], I, LITE));
          }
          // pression douce sur les premiers points d'arrivée
          for (const q of pts) last.c.push(q);
          last.endPt = pts[pts.length - 1];
          prevStrokeEnd = pts[pts.length - 1];
          continue;
        }
        const obj = { c: pts, cont: isCont };
        strokes.push(obj);
        last = obj;
        prevStrokeEnd = pts[pts.length - 1];
      }
      // `last` = dernier trait de cette lettre (celui que la liaison suivante prolongera)
      if (!strokes.length) last = null;
      else if (!(mains.length === 1 && joinedIn)) last = strokes[strokes.length - 1];

      // queue de sortie : si on ne lie pas, petit crochet final (échelle S.tail)
      if (!joinOut && g.out && S.tail > 0.05 && last) {
        const E = last.c[last.c.length - 1];
        const k2 = S.tail * (0.75 + R.range(0, 0.5));
        const out = g.out.map((q) => {
          const e0 = mains[mains.length - 1].p; const E0 = e0[e0.length - 1];
          return xf([E0[0] + (q[0] - E0[0]) * k2, E0[1] + (q[1] - E0[1]) * k2], I, LITE * 0.8);
        });
        for (const q of out) last.c.push(q);
      }

      // traits différés (points, barres, accents)
      for (const st of lateS) {
        const dotLike = !!st.dot;
        const accent = !!st.accent;
        const pts = st.p.map((q) => xf(q, I, 0.9));
        const isDig = /[0-9]/.test(ch);   // la barre d'un 7 ne dérive pas : sinon il se lit « Z »
        // Un point de ponctuation (. : ; ! ? …) n'est PAS le point d'un « i » : il reste un point, à sa place. Seuls les points
        // de i/j dérivent (avance/retard selon la main) et peuvent devenir un petit trait. Sinon, avec lateShift < 0
        // (main penchée à gauche), le point final passait sous la lettre précédente et « disparaissait ».
        const punct = dotLike && !accent && ch !== 'i' && ch !== 'j';
        const shiftX = punct ? R.tgauss() * 0.025 * I.sx
          : S.lateShift * (dotLike ? R.range(0.0, 0.22) : accent ? R.range(0.0, 0.16) : R.range(-0.02, 0.14)) * I.sx * (isDig ? 0.15 : 1);
        const shiftY = punct ? R.tgauss() * 0.03 : (dotLike ? 0.03 : 0) + R.tgauss() * (dotLike ? 0.07 : 0.05);
        if (dotLike) {
          const q = pts[0];
          if (!punct && R.chance(S.dotTick)) {
            const a = R.range(-0.5, 0.2);
            const L = R.range(0.07, 0.16);
            lates.push({ c: [[q[0] + shiftX - L * Math.cos(a), q[1] + shiftY - L * Math.sin(a), 0.85], [q[0] + shiftX + L * Math.cos(a), q[1] + shiftY + L * Math.sin(a) + 0.04, 0.85]], late: true });
          } else {
            lates.push({ c: [[q[0] + shiftX, q[1] + shiftY, 1]], dot: true, late: true, dotR: punct ? R.range(0.95, 1.3) : R.range(0.85, 1.3) });
          }
        } else {
          // barre de t, accent : décalage + légère pente + échelle
          const cx = pts.reduce((a, p) => a + p[0], 0) / pts.length, cy = pts.reduce((a, p) => a + p[1], 0) / pts.length;
          const ang = (R.tgauss() * 0.06 + (accent ? 0 : 0.03)) * (isDig ? 0.3 : 1), sc = accent ? R.range(0.9, 1.15) : (isDig ? R.range(0.9, 1.05) : R.range(0.88, 1.28));
          const ca = Math.cos(ang), sa = Math.sin(ang);
          const c2 = pts.map((p, i) => {
            const dx = (p[0] - cx) * sc, dy = (p[1] - cy) * sc;
            return [cx + shiftX + dx * ca - dy * sa, cy + shiftY + dx * sa + dy * ca, i === 0 ? 0.75 : 0.9];
          });
          lates.push({ c: c2, late: true });
        }
      }
      prevInst = I;
      // chiffres, capitales et ponctuation ne se chevauchent jamais, même avec un écart négatif (style serré)
      ox = I.ox + g.w * I.sx + (g.noJoin ? Math.max(S.gap, 0.08) : S.gap) * (1 + R.tgauss() * 0.5);
    }

    // 2) densification + bruit corrélé + pression
    const wid = Math.max(0.2, (ox - S.gap) );
    const outStrokes = [];
    const offBase = (hashStr(W.seed + ':' + wordKey) % 100000) * 0.37;
    const j = S.jitter;
    const all = strokes.concat(lates);
    for (const st of all) {
      const pressG = 1;
      let dense;
      if (st.dot) dense = [st.c[0]];
      else dense = densify(st.c, S.smooth);
      const n = dense.length;
      const pts = new Float32Array(n * 3);
      let s = 0;
      for (let i = 0; i < n; i++) {
        const q = dense[i];
        if (i > 0) s += Math.hypot(q[0] - dense[i - 1][0], q[1] - dense[i - 1][1]);
        const nx = W.wob[0].at(offBase + s, 0.55, 2) * 0.016 * j + W.wob[0].at(offBase * 1.3 + s, 0.16, 1) * 0.005 * j;
        const ny = W.wob[1].at(offBase + s, 0.5, 2) * 0.016 * j + W.wob[1].at(offBase * 1.7 + s, 0.14, 1) * 0.005 * j;
        pts[i * 3] = q[0] + nx;
        pts[i * 3 + 1] = q[1] + ny;
        pts[i * 3 + 2] = q[2] * pressG;
      }
      outStrokes.push({ pts, cont: !!st.cont, dot: !!st.dot, late: !!st.late, dotR: st.dotR || 1, press: 1 });
    }
    // pression par lettre : appliquée via le facteur de la dernière instance par trait (approximé par moyenne locale)
    const pavg = W.drift.press.at(tBase, 130, 2) * S.driftPress;
    const pw = S.pressure * (1 + pavg);
    for (const st of outStrokes) st.press = pw * (1 + R.tgauss() * 0.05);

    return { text, w: wid, strokes: outStrokes, fallbacks, nChars: nT };
  }
  /** Largeur nominale d'un mot (sans synthèse) — pour découper les mots trop longs. */
  function nominalWidth(W, text) {
    let w = 0;
    for (const ch of Array.from(text.normalize('NFC'))) {
      const gi = W.G.get(ch);
      w += (gi.fallback ? gi.w : gi.g ? gi.g.w : 0.4) * W.S.wid + W.S.gap;
    }
    return w;
  }

  /** Trait de soulignement fait à la main (unités de x-height). */
  function synthUnderline(W, widthUnits, key) {
    const R = W.rng.fork('u' + key);
    const S = W.S;
    const n = Math.max(3, Math.round(widthUnits / 1.2));
    const ctrl = [];
    // pente faible : sur un titre long (~25 unités) la dérive totale reste < 0,2 x-height, sinon le trait coupe le texte
    const slope = R.tgauss() * 0.004 + 0.002;
    const x0 = -R.range(0, 0.25), x1 = widthUnits + R.range(0, 0.5);
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * (i / n);
      ctrl.push([x, -0.8 + slope * x + R.tgauss() * 0.035 * S.jitter, i === 0 ? 0.8 : i === n ? 0.7 : 1]);
    }
    const dense = densify(ctrl, 1);
    const pts = new Float32Array(dense.length * 3);
    dense.forEach((q, i) => { pts[i * 3] = q[0]; pts[i * 3 + 1] = q[1]; pts[i * 3 + 2] = q[2]; });
    return { text: '', w: widthUnits, strokes: [{ pts, cont: false, dot: false, late: false, dotR: 1, press: S.pressure }], fallbacks: [], nChars: 0, underline: true };
  }

  /**
   * Annotation à main levée d'un passage (unités de x-height, ligne de base y = 0, y vers le haut). Même format qu'un mot :
   * elle est tracée par ink.drawItems avec le stylo de la page.
   *   ul : souligné (arg 'double' | 'wavy')   st : barré   ci : entouré (boucle qui ne se referme jamais exactement)   bx : encadré
   */
  function synthMark(W, type, arg, widthUnits, key) {
    const R = W.rng.fork('mk' + type + '_' + key);
    const S = W.S, J = S.jitter;
    const strokes = [];
    const wob = (amp) => R.tgauss() * amp * J;
    const add = (ctrl, smooth) => {
      const dense = densify(ctrl, smooth == null ? 1 : smooth);
      const pts = new Float32Array(dense.length * 3);
      dense.forEach((q, i) => { pts[i * 3] = q[0]; pts[i * 3 + 1] = q[1]; pts[i * 3 + 2] = q[2]; });
      strokes.push({ pts, cont: false, dot: false, late: false, dotR: 1, press: S.pressure });
    };
    const line = (x0, x1, y0, slope, amp) => {
      const n = Math.max(3, Math.round((x1 - x0) / 1.2)), c = [];
      for (let i = 0; i <= n; i++) {
        const x = x0 + (x1 - x0) * (i / n);
        c.push([x, y0 + slope * (x - x0) + wob(amp), i === 0 ? 0.8 : i === n ? 0.7 : 1]);
      }
      return c;
    };
    const w = Math.max(0.5, widthUnits);
    if (type === 'ul') {
      const x0 = -R.range(0.05, 0.3), x1 = w + R.range(0.05, 0.4), slope = R.tgauss() * 0.004;
      if (arg === 'wavy') {
        const n = Math.max(6, Math.ceil((x1 - x0) / 0.38)), ph = R.range(0, 6.28), c = [];
        for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * (i / n); c.push([x, -0.64 + 0.11 * Math.sin((2 * Math.PI * (x - x0)) / 1.25 + ph) + wob(0.012), i === 0 ? 0.8 : i === n ? 0.7 : 1]); }
        add(c, 1);
      } else if (arg === 'double') {
        add(line(x0, x1, -0.5, slope, 0.03));
        add(line(x0 + R.range(-0.2, 0.2), x1 + R.range(-0.25, 0.2), -1.0, slope * 0.8, 0.03));
      } else add(line(x0, x1, -0.62, slope, 0.035));
    } else if (type === 'st') {
      const x0 = -R.range(0.0, 0.25), x1 = w + R.range(0.0, 0.3);
      add(line(x0, x1, 0.44, R.tgauss() * 0.006 + 0.004, 0.03));
    } else if (type === 'ci') {
      // super-ellipse (plus « rectangulaire » pour un long passage), sens trigonométrique, un peu plus d'un tour
      const cx = w / 2, cy = 0.62, rx = w / 2 + 0.75, ry = 1.42, p = 2 + Math.min(1.2, w / 18);
      const th0 = Math.PI * (0.55 + R.range(-0.08, 0.08)), turn = 2 * Math.PI * (1.07 + R.range(0, 0.06));
      const n = Math.max(14, Math.round(turn / 0.36)), drift = R.tgauss() * 0.05, ph = R.range(0, 6.28), c = [];
      for (let i = 0; i <= n; i++) {
        const u = i / n, th = th0 + turn * u, co = Math.cos(th), si = Math.sin(th);
        const k = 1 + drift * u + 0.03 * Math.sin(3 * th + ph) * J;
        c.push([cx + rx * k * Math.sign(co) * Math.pow(Math.abs(co), 2 / p), cy + ry * k * Math.sign(si) * Math.pow(Math.abs(si), 2 / p), 0.78 + 0.22 * Math.sin(Math.PI * u)]);
      }
      add(c, 1);
    } else if (type === 'bx') {
      const xl = -0.5 + wob(0.05), xr = w + 0.5 + wob(0.05), yb = -1.05 + wob(0.05), yt = 2.3 + wob(0.06), c = [];
      const side = (a, b, steps) => { for (let i = 1; i <= steps; i++) { const t = i / steps; c.push([a[0] + (b[0] - a[0]) * t + wob(0.025), a[1] + (b[1] - a[1]) * t + wob(0.025), 1]); } };
      const ns = Math.max(2, Math.round(w / 1.4));
      c.push([xl + 0.25, yt, 0.75]);
      side([xl + 0.25, yt], [xr, yt + wob(0.04)], ns);
      side([xr, yt], [xr + wob(0.04), yb], 3);
      side([xr, yb], [xl, yb + wob(0.04)], ns);
      side([xl, yb], [xl + wob(0.04), yt + 0.15], 3);                 // le trait dépasse son point de départ
      add(c, 0.85);
    }
    return { text: '', w, strokes, fallbacks: [], nChars: 0, underline: true, mark: type };
  }

  HW.synth = { createWriter, synthWord, nominalWidth, synthUnderline, synthMark, densify };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.synth;
})(typeof window !== 'undefined' ? window : globalThis);
