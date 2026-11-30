/* glyphs.js — squelettes de traits pour chaque caractère.
 *
 * Repère : x vers la droite, y vers le haut, ligne de base y = 0, hauteur de x (x-height) = 1.
 * Un glyphe = fonction(S) → { w, s:[traits], exitHigh?, noJoin?, noOut?, in?, out? }
 *   trait : { p:[[x,y],...], cont?:1 (sans lever le stylo), late?:1 (tracé après le mot), dot?:1 }
 *   S (style) : loop, round, asc, desc, cap, smooth...
 * Les amorces `in` (arrivée depuis la ligne de base) et `out` (queue de sortie) sont
 * calculées automatiquement si elles ne sont pas fournies.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // ---------- helpers de dessin ----------
  function P() { const a = arguments, r = []; for (let i = 0; i < a.length; i += 2) r.push([a[i], a[i + 1]]); return r; }
  function E(cx, cy, rx, ry, a0, a1, step) {
    step = step || 26;
    const n = Math.max(2, Math.ceil(Math.abs(a1 - a0) / step)), r = [];
    for (let i = 0; i <= n; i++) {
      const a = ((a0 + (a1 - a0) * i / n) * Math.PI) / 180;
      r.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
    }
    return r;
  }
  const s = (p) => ({ p });
  const c = (p) => ({ p, cont: 1 });
  const late = (p) => ({ p, late: 1 });
  const dot = (x, y) => ({ p: [[x, y]], dot: 1, late: 1 });
  /** polyligne à coins vifs → suite de segments sans lever le stylo */
  function chain(pts, lateFlag) {
    const out = [];
    for (let i = 0; i + 1 < pts.length; i++) {
      const o = { p: [pts[i], pts[i + 1]] };
      if (i > 0) o.cont = 1;
      if (lateFlag) o.late = 1;
      out.push(o);
    }
    return out;
  }
  const lerp = (a, b, t) => a + (b - a) * t;

  // ---------- lettres minuscules ----------
  const LOWER = {};

  // boucle de hampe montante (l, h, k, b, d) : retourne la polyligne montée + boucle + descente
  function ascLoop(S, xb, top, tail) {
    const l = 0.05 + 0.26 * S.loop;
    if (S.loop < 0.16) return P(xb + 0.1, top, xb + 0.12, 1.2, xb + 0.13, 0.5, xb + 0.14, 0.04);
    return P(
      xb - 0.1, 0.1, xb + 0.0, 0.6, xb + l * 0.5, 1.3, xb + l * 0.9, top - 0.3,
      xb + l * 0.85, top - 0.02, xb + l * 0.35, top + 0.05, xb - 0.02, top - 0.25,
      xb + 0.05, 1.5, xb + 0.1, 0.9, xb + 0.13, 0.4, xb + 0.14, 0.04
    );
  }
  const oval = (S, x0, a0, a1) => E(x0 + 0.4, 0.5, 0.36, 0.5, a0, a1);

  LOWER.i = () => ({ w: 0.42, s: [s(P(0.1, 0.95, 0.1, 0.5, 0.12, 0.04)), dot(0.13, 1.45)] });
  LOWER.j = (S) => {
    const D = S.desc;
    if (S.loop < 0.3) return { w: 0.4, s: [s(P(0.14, 0.95, 0.14, 0.2, 0.1, -0.45, -0.02, -D * 0.95, -0.2, -D * 0.82)), dot(0.15, 1.45)], noOut: 1 };
    return { w: 0.4, s: [s(P(0.14, 0.95, 0.14, 0.3, 0.09, -0.4, -0.04, -D * 0.92, -0.3, -D * 0.9, -0.34, -D * 0.5, -0.1, -0.14, 0.12, 0.02)), dot(0.15, 1.45)] };
  };
  LOWER.u = () => ({ w: 0.92, s: [s(P(0.1, 0.95, 0.1, 0.5, 0.2, 0.12, 0.4, 0.03, 0.58, 0.2, 0.68, 0.6, 0.72, 0.95)), c(P(0.72, 0.95, 0.74, 0.5, 0.76, 0.04))] });
  LOWER.n = (S) => ({ w: 0.96, s: [s(P(0.1, 0.95, 0.1, 0.5, 0.09, 0.03)), c(P(0.1, 0.34, 0.13, 0.68, 0.3, 0.95, 0.52, 0.98, 0.7, 0.78, 0.74, 0.4, 0.76, 0.05))] });
  LOWER.m = () => ({
    w: 1.44, s: [
      s(P(0.1, 0.95, 0.1, 0.5, 0.09, 0.03)),
      c(P(0.1, 0.34, 0.13, 0.68, 0.28, 0.95, 0.44, 0.97, 0.56, 0.78, 0.58, 0.4, 0.59, 0.05)),
      c(P(0.59, 0.38, 0.62, 0.7, 0.78, 0.95, 0.95, 0.97, 1.07, 0.76, 1.1, 0.4, 1.12, 0.05)),
    ],
  });
  LOWER.r = () => ({ w: 0.76, exitHigh: 1, s: [s(P(0.1, 0.95, 0.1, 0.5, 0.09, 0.03)), c(P(0.1, 0.38, 0.14, 0.72, 0.3, 0.93, 0.5, 0.97, 0.64, 0.88))] });
  LOWER.v = () => ({ w: 0.9, exitHigh: 1, s: [s(P(0.07, 0.95, 0.2, 0.5, 0.36, 0.04, 0.52, 0.5, 0.7, 0.96))] });
  LOWER.w = () => ({ w: 1.3, exitHigh: 1, s: [s(P(0.07, 0.95, 0.2, 0.45, 0.33, 0.03, 0.47, 0.5, 0.58, 0.95)), c(P(0.58, 0.95, 0.66, 0.5, 0.8, 0.03, 0.95, 0.5, 1.1, 0.96))] });
  LOWER.o = () => ({ w: 0.9, exitHigh: 1, s: [s(E(0.42, 0.5, 0.38, 0.5, 78, 450))] });
  // « c » : une liaison entrante traverse sa panse et le fait ressembler à un « e » → rarement lié
  LOWER.c = () => ({ w: 0.8, joinIn: 0.3, joinOut: 0.55, noJoinTo: 'lhkbtf', s: [s(E(0.45, 0.5, 0.38, 0.5, 42, 322))] });
  LOWER.a = () => ({ w: 0.92, s: [s(oval(null, 0, 62, 392)), c(P(0.77, 0.96, 0.78, 0.5, 0.8, 0.04))] });
  LOWER.d = (S) => {
    const A = 2.05 * S.asc;
    const stem = S.loop < 0.3
      ? P(0.77, A, 0.78, 1.2, 0.79, 0.5, 0.8, 0.04)
      : P(0.74, 1.0, 0.8, 1.45, 0.88, A * 0.92, 0.8, A + 0.02, 0.66, A * 0.93, 0.7, 1.7, 0.77, 1.1, 0.79, 0.5, 0.8, 0.04);
    return { w: 0.95, s: [s(oval(null, 0, 62, 392)), c(stem)] };
  };
  LOWER.e = (S) => ({ w: 0.8, s: [s(P(0.1, 0.5, 0.35, 0.53, 0.62, 0.58, 0.68, 0.8, 0.5, 0.98, 0.24, 0.95, 0.09, 0.7, 0.1, 0.3, 0.25, 0.08, 0.46, 0.02, 0.66, 0.13))] });
  // « s » : forme en S lisible dans tous les styles ; le stylo se lève ici (très fréquent en semi-liée)
  LOWER.s = () => ({ w: 0.74, noJoin: 1, s: [s(P(0.64, 0.86, 0.43, 1.0, 0.2, 0.91, 0.19, 0.69, 0.42, 0.52, 0.63, 0.36, 0.62, 0.13, 0.4, 0.02, 0.13, 0.12))] });
  LOWER.l = (S) => ({ w: 0.56, s: [s(ascLoop(S, 0, 2.05 * S.asc))] });
  LOWER.h = (S) => {
    const A = 2.05 * S.asc;
    return { w: 1.0, s: [s(ascLoop(S, 0, A)), c(P(0.14, 0.42, 0.2, 0.75, 0.4, 0.95, 0.6, 0.9, 0.72, 0.6, 0.76, 0.05))] };
  };
  LOWER.k = (S) => {
    const A = 2.05 * S.asc;
    const leg = S.loop > 0.35
      ? c(P(0.14, 0.5, 0.32, 0.64, 0.55, 0.95, 0.5, 1.03, 0.34, 0.88, 0.3, 0.64, 0.46, 0.52, 0.6, 0.3, 0.76, 0.05))
      : null;
    if (leg) return { w: 0.92, s: [s(ascLoop(S, 0, A)), leg] };
    return { w: 0.9, s: [s(ascLoop(S, 0, A)), s(P(0.66, 0.98, 0.14, 0.42)), c(P(0.3, 0.6, 0.72, 0.03))] };
  };
  LOWER.b = (S) => {
    const A = 2.05 * S.asc;
    return { w: 0.96, noOut: 1, s: [s(ascLoop(S, 0, A)), c(P(0.14, 0.42, 0.32, 0.95, 0.6, 0.98, 0.78, 0.66, 0.7, 0.2, 0.46, 0.02, 0.2, 0.1))] };
  };
  LOWER.f = (S) => {
    const A = 2.05 * S.asc, D = S.desc;
    if (S.loop < 0.2)
      return { w: 0.5, noJoinOut: 1, s: [s(P(0.55, A - 0.12, 0.38, A, 0.22, A - 0.22, 0.17, A * 0.6, 0.13, 0.0)), late(P(-0.1, 1.02, 0.5, 1.05))] };
    const l = 0.05 + 0.26 * S.loop;
    return {
      w: 0.5, s: [
        s(P(-0.1, 0.1, 0.0, 0.6, l * 0.5, 1.3, l * 0.9, A - 0.3, l * 0.85, A - 0.02, l * 0.35, A + 0.05, -0.02, A - 0.25,
          0.05, 1.5, 0.1, 0.9, 0.11, 0.3, 0.08, -0.4, -0.06, -D * 0.85, -0.3, -D, -0.4, -D * 0.6, -0.18, -0.22, 0.1, -0.02)),
        late(P(-0.14, 1.02, 0.55, 1.06)),
      ],
    };
  };
  LOWER.t = () => ({ w: 0.58, s: [s(P(0.2, 1.55, 0.17, 1.0, 0.15, 0.45, 0.2, 0.1, 0.38, 0.03)), late(P(-0.14, 1.03, 0.2, 1.06, 0.55, 1.1))] });
  LOWER.x = () => ({ w: 0.86, noJoin: 1, s: [s(P(0.08, 0.92, 0.35, 0.5, 0.72, 0.02)), s(P(0.72, 0.92, 0.4, 0.5, 0.08, 0.04))] });
  LOWER.z = () => ({ w: 0.86, s: chain(P(0.1, 0.94, 0.7, 0.96, 0.12, 0.06, 0.7, 0.02)) });
  LOWER.p = (S) => {
    const D = S.desc;
    return { w: 0.95, noOut: 1, s: [s(P(0.1, 0.95, 0.1, 0.3, 0.09, -0.5, 0.08, -D)), s(P(0.1, 0.45, 0.28, 0.93, 0.56, 0.98, 0.76, 0.7, 0.72, 0.28, 0.5, 0.04, 0.26, 0.04, 0.1, 0.18))] };
  };
  LOWER.q = (S) => {
    const D = S.desc;
    return { w: 0.98, s: [s(oval(null, 0, 62, 392)), c(P(0.77, 0.96, 0.78, 0.3, 0.76, -0.5, 0.78, -D * 0.95, 0.95, -D * 0.8))] };
  };
  LOWER.g = (S) => {
    const D = S.desc;
    const tail = S.loop < 0.3
      ? P(0.77, 0.96, 0.78, 0.3, 0.74, -0.4, 0.55, -D * 0.92, 0.3, -D, 0.06, -D * 0.78)
      : P(0.77, 0.96, 0.78, 0.3, 0.74, -0.4, 0.55, -D * 0.92, 0.28, -D, 0.04, -D * 0.72, 0.15, -0.35, 0.4, -0.1, 0.7, 0.03);
    return { w: 0.95, noOut: S.loop < 0.3 ? 1 : 0, s: [s(oval(null, 0, 62, 392)), c(tail)] };
  };
  LOWER.y = (S) => {
    const D = S.desc;
    const tail = S.loop < 0.3
      ? P(0.72, 0.95, 0.68, 0.3, 0.52, -0.4, 0.3, -D * 0.95, 0.06, -D * 0.82)
      : P(0.72, 0.95, 0.7, 0.3, 0.52, -0.4, 0.28, -D * 0.98, 0.0, -D * 0.82, 0.04, -D * 0.4, 0.3, -0.12, 0.6, 0.0);
    return { w: 0.92, noOut: S.loop < 0.3 ? 1 : 0, s: [s(P(0.1, 0.95, 0.1, 0.5, 0.2, 0.12, 0.4, 0.03, 0.58, 0.2, 0.68, 0.6, 0.72, 0.95)), c(tail)] };
  };

  // ---------- capitales ----------
  const UPPER = {};
  const widen = (g, k) => { // élargit horizontalement un glyphe (x * k)
    g.w *= k;
    for (const t of g.s) for (const q of t.p) q[0] *= k;
    return g;
  };
  const U = (fn) => (S) => widen(fn(1.95 * S.cap, S), 1.22);
  UPPER.A = U((C) => ({ w: 1.0, noJoin: 1, s: [s(P(0.02, 0.0, 0.5, C)), c(P(0.5, C, 0.96, 0.0)), late(P(0.2, C * 0.34, 0.8, C * 0.33))] }));
  UPPER.B = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.1, C, 0.55, C - 0.02, 0.8, C * 0.78, 0.6, C * 0.54, 0.1, C * 0.52)), c(P(0.1, C * 0.52, 0.65, C * 0.5, 0.9, C * 0.27, 0.64, 0.03, 0.1, 0.0))] }));
  UPPER.C = U((C) => ({ w: 0.95, noJoin: 1, s: [s(E(0.52, C / 2, 0.45, C / 2, 42, 322))] }));
  UPPER.D = U((C) => ({ w: 1.0, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.1, C, 0.55, C - 0.03, 0.88, C * 0.62, 0.86, C * 0.3, 0.55, 0.03, 0.1, 0.0))] }));
  UPPER.E = U((C) => ({ w: 0.88, noJoin: 1, s: [s(P(0.85, C, 0.1, C)), c(P(0.1, C, 0.1, 0.0)), c(P(0.1, 0.0, 0.85, 0.0)), s(P(0.1, C * 0.52, 0.65, C * 0.52))] }));
  UPPER.F = U((C) => ({ w: 0.85, noJoin: 1, s: [s(P(0.85, C, 0.1, C)), c(P(0.1, C, 0.1, 0.0)), s(P(0.1, C * 0.52, 0.65, C * 0.52))] }));
  UPPER.G = U((C) => ({ w: 1.0, noJoin: 1, s: [s(E(0.52, C / 2, 0.45, C / 2, 42, 340)), c(P(0.55, C * 0.42, 0.95, C * 0.42, 0.95, 0.12))] }));
  UPPER.H = U((C) => ({ w: 1.0, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.85, C, 0.85, 0.0)), s(P(0.1, C * 0.52, 0.85, C * 0.5))] }));
  UPPER.I = U((C) => ({ w: 0.6, noJoin: 1, s: [s(P(0.3, C, 0.3, 0.0)), s(P(0.1, C, 0.5, C)), s(P(0.1, 0.0, 0.5, 0.0))] }));
  UPPER.J = U((C) => ({ w: 0.7, noJoin: 1, s: [s(P(0.55, C, 0.55, 0.35, 0.4, 0.04, 0.2, 0.04, 0.06, 0.3))] }));
  UPPER.K = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.85, C, 0.1, C * 0.42)), c(P(0.35, C * 0.62, 0.9, 0.0))] }));
  UPPER.L = U((C) => ({ w: 0.85, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), c(P(0.1, 0.0, 0.8, 0.0))] }));
  UPPER.M = U((C) => ({ w: 1.25, noJoin: 1, s: [s(P(0.08, 0.0, 0.1, C)), c(P(0.1, C, 0.55, 0.3)), c(P(0.55, 0.3, 1.0, C)), c(P(1.0, C, 1.02, 0.0))] }));
  UPPER.N = U((C) => ({ w: 1.0, noJoin: 1, s: chain(P(0.1, 0.0, 0.1, C, 0.85, 0.0, 0.85, C)) }));
  UPPER.O = U((C) => ({ w: 1.05, noJoin: 1, s: [s(E(0.52, C / 2, 0.46, C / 2, 88, 460))] }));
  UPPER.P = U((C) => ({ w: 0.9, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.1, C, 0.58, C, 0.84, C * 0.78, 0.62, C * 0.52, 0.1, C * 0.5))] }));
  UPPER.Q = U((C) => ({ w: 1.05, noJoin: 1, s: [s(E(0.52, C / 2, 0.46, C / 2, 88, 460)), s(P(0.55, 0.42, 0.98, -0.15))] }));
  UPPER.R = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.0)), s(P(0.1, C, 0.58, C, 0.84, C * 0.78, 0.62, C * 0.52, 0.1, C * 0.5)), c(P(0.4, C * 0.5, 0.9, 0.0))] }));
  UPPER.S = U((C) => ({ w: 0.8, noJoin: 1, s: [s(P(0.78, C * 0.86, 0.52, C, 0.2, C * 0.9, 0.16, C * 0.7, 0.42, C * 0.53, 0.74, C * 0.36, 0.76, C * 0.14, 0.5, 0.0, 0.14, 0.1))] }));
  UPPER.T = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.05, C, 0.95, C)), s(P(0.5, C, 0.5, 0.0))] }));
  UPPER.U = U((C) => ({ w: 1.0, noJoin: 1, s: [s(P(0.1, C, 0.1, 0.5, 0.2, 0.1, 0.5, 0.0, 0.76, 0.12, 0.86, 0.5, 0.86, C))] }));
  UPPER.V = U((C) => ({ w: 1.0, noJoin: 1, s: [s(P(0.04, C, 0.5, 0.0)), c(P(0.5, 0.0, 0.96, C))] }));
  UPPER.W = U((C) => ({ w: 1.16, noJoin: 1, s: [s(P(0.02, C, 0.28, 0.0)), c(P(0.28, 0.0, 0.52, C * 0.7)), c(P(0.52, C * 0.7, 0.76, 0.0)), c(P(0.76, 0.0, 1.02, C))] }));
  UPPER.X = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.08, C, 0.88, 0.0)), s(P(0.88, C, 0.08, 0.0))] }));
  UPPER.Y = U((C) => ({ w: 0.95, noJoin: 1, s: [s(P(0.05, C, 0.5, C * 0.52)), s(P(0.95, C, 0.5, C * 0.52)), c(P(0.5, C * 0.52, 0.5, 0.0))] }));
  UPPER.Z = U((C) => ({ w: 0.95, noJoin: 1, s: chain(P(0.1, C, 0.88, C, 0.1, 0.0, 0.9, 0.0)) }));

  // ---------- chiffres ----------
  const DIG = {};
  const Dg = (fn) => (S) => widen(fn(1.85 * S.cap), 1.14);
  DIG['0'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(E(0.4, D / 2, 0.33, D / 2, 92, 462))] }));
  DIG['1'] = Dg((D) => ({ w: 0.55, noJoin: 1, s: [s(P(0.08, D * 0.74, 0.3, D)), c(P(0.3, D, 0.3, 0.0))] }));
  DIG['2'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(P(0.1, D * 0.76, 0.2, D * 0.94, 0.44, D, 0.66, D * 0.9, 0.68, D * 0.7, 0.5, D * 0.46, 0.1, 0.02)), c(P(0.1, 0.02, 0.74, 0.0))] }));
  DIG['3'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(P(0.1, D * 0.9, 0.38, D, 0.62, D * 0.88, 0.54, D * 0.64, 0.3, D * 0.55)), c(P(0.3, D * 0.55, 0.64, D * 0.46, 0.7, D * 0.2, 0.46, 0.0, 0.1, 0.1))] }));
  DIG['4'] = Dg((D) => ({ w: 0.85, noJoin: 1, s: [s(P(0.58, D, 0.06, D * 0.3)), c(P(0.06, D * 0.3, 0.8, D * 0.3)), s(P(0.58, D * 0.78, 0.58, 0.0))] }));
  DIG['5'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(P(0.7, D, 0.2, D)), c(P(0.2, D, 0.13, D * 0.56)), c(P(0.13, D * 0.58, 0.44, D * 0.62, 0.68, D * 0.45, 0.66, D * 0.16, 0.42, 0.0, 0.08, 0.1))] }));
  DIG['6'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(P(0.62, D * 0.96, 0.3, D * 0.72, 0.12, D * 0.36, 0.2, 0.06, 0.44, 0.0, 0.66, 0.2, 0.62, D * 0.42, 0.36, D * 0.5, 0.15, D * 0.36))] }));
  DIG['7'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: chain(P(0.08, D, 0.72, D, 0.3, 0.0)).concat([late(P(0.25, D * 0.5, 0.58, D * 0.5))]) }));
  DIG['8'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(P(0.5, D, 0.28, D * 0.9, 0.28, D * 0.72, 0.5, D * 0.56, 0.68, D * 0.4, 0.62, D * 0.1, 0.38, 0.0, 0.14, 0.1, 0.12, D * 0.34, 0.3, D * 0.54, 0.52, D * 0.7, 0.55, D * 0.88, 0.5, D))] }));
  DIG['9'] = Dg((D) => ({ w: 0.8, noJoin: 1, s: [s(E(0.4, D * 0.7, 0.3, D * 0.3, 20, 380)), c(P(0.7, D * 0.7, 0.68, D * 0.3, 0.5, 0.02, 0.28, 0.06))] }));

  // ---------- ponctuation et symboles ----------
  const SYM = {};
  const J = (o) => Object.assign({ noJoin: 1 }, o);
  SYM['.'] = () => J({ w: 0.32, s: [dot(0.1, 0.06)] });
  SYM[','] = () => J({ w: 0.32, s: [s(P(0.12, 0.1, 0.1, -0.12, 0.0, -0.32))] });
  SYM[';'] = () => J({ w: 0.36, s: [dot(0.12, 0.7), s(P(0.12, 0.1, 0.1, -0.12, 0.0, -0.32))] });
  SYM[':'] = () => J({ w: 0.32, s: [dot(0.1, 0.7), dot(0.1, 0.06)] });
  SYM['!'] = () => J({ w: 0.34, s: [s(P(0.1, 1.95, 0.11, 0.6)), dot(0.1, 0.06)] });
  SYM['?'] = () => J({ w: 0.7, s: [s(P(0.0, 1.5, 0.12, 1.85, 0.4, 1.95, 0.6, 1.7, 0.5, 1.35, 0.28, 1.05, 0.22, 0.65)), dot(0.22, 0.06)] });
  SYM["'"] = () => J({ w: 0.26, s: [s(P(0.1, 1.95, 0.07, 1.45))] });
  SYM['"'] = () => J({ w: 0.5, s: [s(P(0.1, 1.95, 0.07, 1.5)), s(P(0.34, 1.95, 0.31, 1.5))] });
  SYM['-'] = () => J({ w: 0.5, s: [s(P(0.02, 0.52, 0.46, 0.55))] });
  SYM['–'] = () => J({ w: 0.75, s: [s(P(0.02, 0.52, 0.7, 0.56))] });
  SYM['—'] = () => J({ w: 1.1, s: [s(P(0.02, 0.52, 1.05, 0.56))] });
  SYM['_'] = () => J({ w: 0.8, s: [s(P(0.0, -0.1, 0.76, -0.08))] });
  SYM['('] = () => J({ w: 0.5, s: [s(P(0.36, 1.95, 0.12, 1.4, 0.05, 0.6, 0.12, -0.15, 0.36, -0.6))] });
  SYM[')'] = () => J({ w: 0.5, s: [s(P(0.06, 1.95, 0.3, 1.4, 0.37, 0.6, 0.3, -0.15, 0.06, -0.6))] });
  SYM['['] = () => J({ w: 0.46, s: chain(P(0.34, 1.95, 0.1, 1.95, 0.1, -0.5, 0.34, -0.5)) });
  SYM[']'] = () => J({ w: 0.46, s: chain(P(0.06, 1.95, 0.3, 1.95, 0.3, -0.5, 0.06, -0.5)) });
  SYM['{'] = () => J({ w: 0.5, s: [s(P(0.4, 1.95, 0.2, 1.8, 0.18, 1.1, 0.06, 0.7, 0.18, 0.4, 0.2, -0.15, 0.4, -0.5))] });
  SYM['}'] = () => J({ w: 0.5, s: [s(P(0.06, 1.95, 0.26, 1.8, 0.28, 1.1, 0.4, 0.7, 0.28, 0.4, 0.26, -0.15, 0.06, -0.5))] });
  SYM['/'] = () => J({ w: 0.62, s: [s(P(0.55, 1.95, 0.32, 0.9, 0.06, -0.4))] });
  SYM['\\'] = () => J({ w: 0.62, s: [s(P(0.06, 1.95, 0.3, 0.9, 0.55, -0.4))] });
  SYM['*'] = () => J({ w: 0.55, s: [s(P(0.27, 1.9, 0.27, 1.25)), s(P(0.0, 1.7, 0.54, 1.45)), s(P(0.54, 1.7, 0.0, 1.45))] });
  SYM['+'] = () => J({ w: 0.78, s: [s(P(0.06, 0.78, 0.66, 0.8)), s(P(0.36, 0.45, 0.37, 1.12))] });
  SYM['='] = () => J({ w: 0.78, s: [s(P(0.06, 0.95, 0.66, 0.97)), s(P(0.06, 0.55, 0.66, 0.58))] });
  SYM['≠'] = () => J({ w: 0.78, s: [s(P(0.06, 0.95, 0.66, 0.97)), s(P(0.06, 0.55, 0.66, 0.58)), s(P(0.5, 1.2, 0.24, 0.3))] });
  SYM['<'] = () => J({ w: 0.7, s: chain(P(0.6, 1.1, 0.1, 0.65, 0.6, 0.2)) });
  SYM['>'] = () => J({ w: 0.7, s: chain(P(0.1, 1.1, 0.6, 0.65, 0.1, 0.2)) });
  SYM['≤'] = () => J({ w: 0.7, s: chain(P(0.6, 1.2, 0.1, 0.78, 0.6, 0.36)).concat([s(P(0.1, 0.1, 0.6, 0.12))]) });
  SYM['≥'] = () => J({ w: 0.7, s: chain(P(0.1, 1.2, 0.6, 0.78, 0.1, 0.36)).concat([s(P(0.1, 0.1, 0.6, 0.12))]) });
  SYM['%'] = () => J({ w: 1.2, s: [s(E(0.2, 1.6, 0.16, 0.2, 90, 450)), s(P(0.95, 1.9, 0.2, 0.0)), s(E(0.9, 0.3, 0.16, 0.2, 90, 450))] });
  SYM['&'] = () => J({ w: 1.0, s: [s(P(0.9, 0.1, 0.6, 0.55, 0.3, 1.0, 0.25, 1.5, 0.45, 1.85, 0.66, 1.62, 0.5, 1.2, 0.12, 0.68, 0.06, 0.3, 0.26, 0.02, 0.56, 0.06, 0.88, 0.55))] });
  SYM['@'] = () => J({ w: 1.25, s: [s(E(0.62, 0.55, 0.2, 0.28, 0, 360)), s(P(0.82, 0.8, 0.82, 0.3, 0.98, 0.3, 1.1, 0.55, 0.98, 1.1, 0.62, 1.3, 0.2, 1.05, 0.06, 0.55, 0.22, -0.05, 0.62, -0.2, 0.95, -0.05))] });
  SYM['#'] = () => J({ w: 0.9, s: [s(P(0.3, 1.8, 0.2, 0.0)), s(P(0.7, 1.8, 0.6, 0.0)), s(P(0.05, 1.15, 0.85, 1.18)), s(P(0.0, 0.6, 0.8, 0.63))] });
  SYM['$'] = () => J({ w: 0.8, s: [s(P(0.68, 1.5, 0.45, 1.65, 0.2, 1.5, 0.22, 1.2, 0.45, 1.02, 0.68, 0.8, 0.66, 0.5, 0.4, 0.38, 0.12, 0.5)), s(P(0.42, 1.95, 0.42, 0.1))] });
  SYM['€'] = () => J({ w: 0.9, s: [s(E(0.55, 0.95, 0.45, 0.8, 40, 320)), s(P(0.0, 1.2, 0.6, 1.2)), s(P(0.0, 0.72, 0.55, 0.72))] });
  SYM['£'] = () => J({ w: 0.8, s: [s(P(0.7, 1.7, 0.5, 1.9, 0.3, 1.75, 0.28, 1.2, 0.28, 0.5, 0.1, 0.0)), c(P(0.1, 0.0, 0.72, 0.0)), s(P(0.06, 1.0, 0.55, 1.0))] });
  SYM['°'] = () => J({ w: 0.5, s: [s(E(0.22, 1.7, 0.15, 0.17, 90, 450))] });
  SYM['«'] = () => J({ w: 0.8, s: chain(P(0.38, 1.0, 0.08, 0.7, 0.38, 0.4)).concat(chain(P(0.7, 1.0, 0.4, 0.7, 0.7, 0.4)).map((o) => { o.cont = 0; return o; })) });
  SYM['»'] = () => J({ w: 0.8, s: chain(P(0.08, 1.0, 0.38, 0.7, 0.08, 0.4)).concat(chain(P(0.4, 1.0, 0.7, 0.7, 0.4, 0.4)).map((o) => { o.cont = 0; return o; })) });
  SYM['…'] = () => J({ w: 1.0, s: [dot(0.1, 0.06), dot(0.45, 0.06), dot(0.8, 0.06)] });
  SYM['~'] = () => J({ w: 0.8, s: [s(P(0.02, 0.6, 0.18, 0.85, 0.4, 0.62, 0.6, 0.45, 0.76, 0.72))] });
  SYM['^'] = () => J({ w: 0.7, s: chain(P(0.06, 1.3, 0.35, 1.9, 0.64, 1.3)) });
  SYM['|'] = () => J({ w: 0.3, s: [s(P(0.12, 2.0, 0.12, -0.5))] });
  // puce pleine : deux petites boucles concentriques (un simple point de stylo est trop discret à côté d'un tiret)
  SYM['•'] = () => J({ w: 0.55, s: [s(E(0.22, 0.62, 0.12, 0.12, 0, 700, 45)), c(E(0.22, 0.62, 0.05, 0.05, 0, 400, 60))] });
  SYM['·'] = () => J({ w: 0.32, s: [dot(0.1, 0.7)] });
  SYM['×'] = () => J({ w: 0.7, s: [s(P(0.08, 1.05, 0.62, 0.3)), s(P(0.62, 1.05, 0.08, 0.3))] });
  SYM['÷'] = () => J({ w: 0.78, s: [s(P(0.06, 0.78, 0.66, 0.8)), dot(0.36, 1.2), dot(0.36, 0.4)] });
  SYM['±'] = () => J({ w: 0.78, s: [s(P(0.06, 1.0, 0.66, 1.02)), s(P(0.36, 0.7, 0.37, 1.32)), s(P(0.06, 0.3, 0.66, 0.32))] });
  SYM['√'] = () => J({ w: 0.9, s: chain(P(0.0, 0.8, 0.15, 0.6, 0.35, 0.0, 0.6, 1.9, 1.0, 1.9)) });
  SYM['∞'] = () => J({ w: 1.1, s: [s(P(0.55, 0.75, 0.75, 1.0, 1.0, 0.8, 0.95, 0.5, 0.7, 0.5, 0.4, 1.0, 0.15, 1.0, 0.05, 0.7, 0.15, 0.45, 0.4, 0.5, 0.55, 0.75))] });
  SYM['→'] = () => J({ w: 1.0, s: [s(P(0.0, 0.8, 0.95, 0.82)), s(P(0.65, 1.15, 0.97, 0.82, 0.65, 0.5))] });
  SYM['←'] = () => J({ w: 1.0, s: [s(P(0.95, 0.8, 0.0, 0.82)), s(P(0.3, 1.15, 0.0, 0.82, 0.3, 0.5))] });
  SYM['§'] = () => J({ w: 0.7, s: [s(P(0.55, 1.8, 0.3, 1.95, 0.1, 1.75, 0.3, 1.45, 0.52, 1.2, 0.5, 0.85, 0.2, 0.7)), s(P(0.5, 0.85, 0.28, 0.6, 0.55, 0.4, 0.4, 0.15, 0.1, 0.25))] });
  SYM['№'] = () => J({ w: 1.2, s: [s(P(0.1, 1.9, 0.1, 0.0)), c(P(0.1, 1.9, 0.6, 0.0)), c(P(0.6, 0.0, 0.6, 1.9)), s(E(0.95, 1.55, 0.2, 0.3, 90, 450)), s(P(0.75, 0.4, 1.15, 0.4))] });

  // ß : hampe, arche, puis panse ouverte
  LOWER['ß'] = (S) => {
    const A = 2.05 * S.asc;
    return { w: 0.95, noOut: 1, s: [s(P(0.12, 0.0, 0.1, 0.9, 0.17, 1.7, 0.42, A, 0.68, A - 0.2, 0.62, 1.45, 0.3, 1.16, 0.7, 1.02, 0.88, 0.6, 0.74, 0.18, 0.44, -0.02, 0.16, 0.1))] };
  };

  // ---------- marques diacritiques (ancrées au-dessus ou sous la lettre) ----------
  const MARKS = {
    '́': { above: 1, s: () => [late(P(-0.1, 0.12, 0.14, 0.42))] },                       // aigu
    '̀': { above: 1, s: () => [late(P(-0.1, 0.44, 0.13, 0.14))] },                       // grave
    '̂': { above: 1, s: () => [late(P(-0.18, 0.15, 0.0, 0.5, 0.18, 0.15))] },            // circonflexe
    '̈': { above: 1, s: () => [dot(-0.12, 0.34), dot(0.14, 0.34)] },                     // tréma
    '̃': { above: 1, s: () => [late(P(-0.2, 0.22, -0.06, 0.42, 0.08, 0.24, 0.22, 0.42))] }, // tilde
    '̌': { above: 1, s: () => [late(P(-0.18, 0.5, 0.0, 0.16, 0.18, 0.5))] },             // caron
    '̧': { above: 0, s: () => [late(P(0.06, 0.0, 0.1, -0.14, 0.2, -0.26, 0.1, -0.4, -0.06, -0.34))] }, // cédille
    '\u030A': { above: 1, s: () => [late(E(0, 0.26, 0.11, 0.11, 90, 450))] },                     // rond en chef (å ů)
    '\u0307': { above: 1, s: () => [dot(0, 0.34)] },                                              // point en chef (ż İ ė)
    '\u0328': { above: 0, s: () => [late(P(0.2, 0.02, 0.1, -0.1, 0.2, -0.26, 0.38, -0.24))] },    // ogonek (ą ę į ų)
    '\u0306': { above: 1, s: () => [late(P(-0.18, 0.42, -0.02, 0.2, 0.18, 0.42))] },              // brève (ğ ă ŭ)
    '\u0304': { above: 1, s: () => [late(P(-0.18, 0.3, 0.18, 0.33))] },                           // macron (ā ē ō)
    '\u030B': { above: 1, s: () => [late(P(-0.22, 0.12, -0.06, 0.42)), late(P(0.04, 0.12, 0.2, 0.42))] }, // double aigu (ő ű)
    '\u0326': { above: 0, s: () => [late(P(0.04, -0.02, 0.08, -0.14, -0.02, -0.3))] },            // virgule souscrite (ș ț)
  };

  // alias typographiques
  const ALIAS = {
    '’': "'", '‘': "'", '`': "'", 'ʼ': "'",
    '“': '"', '”': '"', '„': '"',
    'ẞ': 'ß',
    '‐': '-', '‑': '-', '−': '-', '­': '-',
    ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ', ' ': ' ',
  };

  const COMBINING = new RegExp('[̀-ͯ]', 'g');

  /** Lettres barrées : lettre de base + trait ajouté (ø Ø ł Ł). */
  const SLASHED = { 'ø': ['o', 'o'], 'Ø': ['O', 'o'], 'ł': ['l', 'l'], 'Ł': ['L', 'L'] };

  /** Ligatures œ æ composées de deux glyphes. */
  const LIGS = { 'œ': ['o', 'e'], 'æ': ['a', 'e'], 'Œ': ['O', 'E'], 'Æ': ['A', 'E'] };

  function xRange(strokes) {
    let a = 1e9, b = -1e9;
    for (const st of strokes) { if (st.late) continue; for (const q of st.p) { if (q[0] < a) a = q[0]; if (q[0] > b) b = q[0]; } }
    return [a, b];
  }

  // point d'approche : là où le trait de liaison, venu de la ligne de base, rejoint la lettre
  function autoLeadIn(g, S0, dx) {
    return [[S0[0] - dx * 0.5, Math.min(S0[1] * 0.42, 0.34)]];
  }
  function autoLeadOut(g, E0, prev) {
    if (g.exitHigh) return [[E0[0] + 0.2, E0[1] + 0.02], [E0[0] + 0.46, E0[1] - 0.01]];
    return [[E0[0] + 0.16, E0[1] + 0.0], [E0[0] + 0.4, E0[1] + 0.15]];
  }

  /**
   * Variantes de forme : une même lettre existe en plusieurs « architectures » (boucle plus ou moins ouverte,
   * hampe plus ou moins haute). Chaque occurrence en tire une au hasard : l'écriture n'a plus un seul gabarit par lettre.
   */
  const VARIANTS = [
    { dl: 0, da: 0, dd: 0 }, { dl: -0.14, da: -0.05, dd: -0.06 }, { dl: 0.12, da: 0.05, dd: 0.07 }, { dl: 0.24, da: -0.02, dd: 0.12 },
  ];
  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

  /** Fabrique un accesseur de glyphes pour un style donné (avec cache par lettre et par variante). */
  function forStyle(S) {
    const cache = new Map();
    const base = Object.assign({ loop: 0.4, round: 0.5, asc: 1, desc: 1, cap: 1 }, S);
    // « Mon écriture » : jeu de glyphes de l'utilisateur (propriété non énumérable de S, voir styles.customStyle). Sans lui, rien ne change.
    const custom = (S && S.custom && S.custom.glyphs) || null;
    let curV = 0;
    const styles = VARIANTS.map((v) => Object.assign({}, base, {
      loop: base.loop > 0.25 ? clamp01(base.loop + v.dl) : base.loop,   // les styles « bâton » gardent leurs fûts droits
      asc: base.asc * (1 + v.da), desc: base.desc * (1 + v.dd),
    }));
    let style = styles[0];

    function raw(ch) {
      if (custom) { const c = custom[ch]; if (c && c.length) return c[curV % c.length]; }
      let f = LOWER[ch] || UPPER[ch] || DIG[ch] || SYM[ch];
      return f ? f(style) : null;
    }
    function prep(g) {
      g = Object.assign({}, g);
      g.s = g.s.map((t) => Object.assign({}, t, { p: t.p.map((q) => q.slice()) }));
      if (!g.noJoin) {
        const main = g.s.filter((t) => !t.late);
        const first = main[0].p[0], lastS = main[main.length - 1].p;
        const last = lastS[lastS.length - 1];
        if (!g.in) g.in = autoLeadIn(g, first, g.inDx || 0.42);
        if (!g.out && !g.noOut) g.out = autoLeadOut(g, last);
        if (g.noOut) g.out = null;
      } else { g.in = null; g.out = null; }
      const xr = xRange(g.s);
      g.cx = (xr[0] + xr[1]) / 2;
      return g;
    }
    function get(ch, variant) {
      const v = variant | 0, key = ch + '|' + v;
      if (cache.has(key)) return cache.get(key);
      curV = v;
      style = styles[v] || styles[0];
      const r = build(ch);
      cache.set(key, r);
      return r;
    }
    function build(chIn) {
      let ch = ALIAS[chIn] || chIn;
      if (ch === ' ') return { space: true, w: 0 };
      let g = raw(ch);
      if (g) return { g: prep(g), ch: chIn };
      if (LIGS[ch]) {
        const a = raw(LIGS[ch][0]), b = raw(LIGS[ch][1]);
        const dx = a.w - 0.16;
        const shifted = b.s.map((t) => Object.assign({}, t, { p: t.p.map((q) => [q[0] + dx, q[1]]), cont: t === b.s[0] ? 0 : t.cont }));
        const g2 = { w: dx + b.w, noJoin: 1, s: a.s.map((t) => Object.assign({}, t)).concat(shifted) };
        return { g: prep(g2), ch: chIn };
      }
      // ı (i sans point)
      if (ch === 'ı') {
        const i = raw('i');
        if (i) return { g: prep(Object.assign({}, i, { s: i.s.filter((t) => !t.dot) })), ch: chIn };
      }
      // ø Ø ł Ł : lettre de base + barre
      if (SLASHED[ch]) {
        const b = raw(SLASHED[ch][0]);
        if (b) {
          const xr = xRange(b.s), w = xr[1] - xr[0], kind = SLASHED[ch][1];
          const H = SLASHED[ch][0] === 'O' ? 1.95 * style.cap : 1;
          const bar = kind === 'o' ? P(xr[0] + 0.08 * w, -0.04, xr[1] - 0.08 * w, H + 0.04)
            : ch === 'Ł' ? P(-0.08, 0.62, 0.44, 1.05)
              : P(xr[0] - 0.12, 1.05, xr[0] + 0.44, 1.4);
          return { g: prep(Object.assign({}, b, { noJoin: 1, s: b.s.map((t) => Object.assign({}, t)).concat([late(bar)]) })), ch: chIn };
        }
      }
      // ¿ ¡ : « ? » et « ! » retournés d'un demi-tour (le tracé commence côté point)
      if (ch === '¿' || ch === '¡') {
        const q = raw(ch === '¿' ? '?' : '!');
        if (q) {
          const H = 1.95;
          const g2 = Object.assign({}, q, { s: q.s.map((t) => Object.assign({}, t, { p: t.p.map((pt) => [q.w - pt[0], H - pt[1]]).reverse() })) });
          return { g: prep(g2), ch: chIn };
        }
      }
      // décomposition NFD : lettre de base + marques
      const d = ch.normalize('NFD');
      if (d !== ch) {
        const base = d[0] === 'ı' ? 'i' : d[0];
        const marks = d.slice(1).match(COMBINING) || [];
        const bg = raw(base);
        if (bg && marks.every((m) => MARKS[m])) {
          const g2 = prep(bg);
          g2.s = g2.s.slice();
          const isUpper = !!UPPER[base];
          let top = isUpper ? 1.95 * style.cap : (/[bdfhkl]/.test(base) ? 2.05 * style.asc : (base === 't' ? 1.5 : 1.0));
          if (base === 'i' || base === 'j') { g2.s = g2.s.filter((t) => !t.dot); top = 1.12; }
          let extraY = isUpper ? 0.12 : 0.1;
          for (const m of marks) {
            const M = MARKS[m];
            const ax = base === 'i' ? g2.cx + 0.04 : g2.cx, ay = M.above ? top + extraY : 0;
            for (const t of M.s()) {
              g2.s.push(Object.assign({}, t, { p: t.p.map((q) => [q[0] + ax, q[1] + ay]), accent: 1 }));
            }
          }
          return { g: g2, ch: chIn };
        }
      }
      return { fallback: true, w: 0.9, ch: chIn };
    }
    return { get, style: base, nVariants: VARIANTS.length };
  }

  function supports(ch) {
    if (/\s/.test(ch)) return true;
    const f = forStyle({}).get(ch);
    return !f.fallback;
  }

  HW.glyphs = { forStyle, supports, LOWER, UPPER, DIG, SYM, MARKS, ALIAS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.glyphs;
})(typeof window !== 'undefined' ? window : globalThis);
