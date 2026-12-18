/* math.js — formules mathématiques écrites à la main.
 *
 * Syntaxe : $…$ (dans une ligne) et $$…$$ (formule isolée, centrée) contenant du LaTeX usuel :
 *   fractions \frac{a}{b}, exposants/indices x^2 x_i, racines \sqrt{x} \sqrt[3]{x}, \left( … \right), grands opérateurs \sum \prod \int \lim avec bornes,
 *   fonctions \sin \log…, lettres grecques, symboles (\leq \to \infty \partial…), accents \vec \bar \hat, \text{…}, matrices et systèmes (pmatrix, bmatrix, cases).
 *
 * Principe : le LaTeX est analysé en arbre, chaque feuille (chiffre, lettre, opérateur) est écrite par le MÊME moteur de tracé que le texte
 * (variation propre à chaque occurrence), puis des « boîtes » (largeur, hauteur au-dessus de la ligne de base, profondeur dessous) sont assemblées à la
 * façon de TeX : fraction = numérateur / trait tracé à la main / dénominateur, exposant plus petit et relevé, racine = signe tracé + trait de dessus…
 * Le résultat a le format d'un mot (traits denses en unités de hauteur de x, ligne de base y = 0) : toute la chaîne de rendu le traite comme du texte.
 *
 * Le texte source n'est jamais altéré : une formule illisible (commande inconnue, accolade manquante) est dessinée au mieux et signalée, jamais perdue.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const synth = HW.synth || (typeof require !== 'undefined' ? require('./synth.js') : null);

  const MAX_SRC = 1500;       // longueur maximale d'une formule (au-delà : texte ordinaire)
  const MAX_FORMULAS = 400;   // formules par document
  const MAX_NODES = 2500;
  const MAX_RUNS = 40;        // morceaux d'une formule coupée
  const MAX_DEPTH = 18;
  const AXIS = 0.72;          // hauteur de l'axe des opérateurs (centre du « = »), en hauteurs de x
  const PH_IN = '\uE000', PH_DISP = '\uE002', PH_END = '\uE001';

  // ------------------------------------------------------------------ extraction des formules du texte
  const isWs = (c) => c === undefined || /\s/.test(c);

  /** Fin d'une formule en ligne « $…$ » commençant en `from` (après le « $ » ouvrant) ; -1 si aucune. Règles de Pandoc : « $5 et $6 » reste du texte. */
  function inlineEnd(s, from) {
    for (let j = from; j < s.length; j++) {
      const c = s[j];
      if (c === '\n') return -1;
      if (c === '\\') { j++; continue; }
      if (c === '$') {
        if (j > from && !isWs(s[j - 1]) && !/\d/.test(s[j + 1] || '')) return j;
        if (s[j + 1] === '$') return -1;
      }
    }
    return -1;
  }
  function displayEnd(s, from) {
    for (let j = from; j + 1 < s.length; j++) {
      if (s[j] === '\\') { j++; continue; }
      if (s[j] === '$' && s[j + 1] === '$') return j;
    }
    return -1;
  }

  /**
   * Remplace chaque formule par un jeton opaque sans espace (PUA + numéro) : toutes les heuristiques du texte (Markdown, annotations, titres, listes)
   * voient donc un « mot » ordinaire et ne peuvent rien altérer dans la formule. @returns { text, table:[{ src, display }] }
   */
  function extractMath(text) {
    const s = String(text), table = [];
    if (s.indexOf('$') < 0 || /[\uE000-\uE003]/.test(s)) return { text: s, table };
    let out = '', i = 0;
    const take = (raw, display) => {
      const src = raw.replace(/\s+/g, ' ').trim();
      if (!src || src.length > MAX_SRC || table.length >= MAX_FORMULAS) return null;
      table.push({ src, display });
      return (display ? PH_DISP : PH_IN) + (table.length - 1) + PH_END;
    };
    while (i < s.length) {
      const c = s[i];
      if (c === '\\' && s[i + 1] === '$') { out += '\\$'; i += 2; continue; }
      if (c !== '$') { out += c; i++; continue; }
      if (s[i + 1] === '$') {
        const e = displayEnd(s, i + 2);
        const ph = e >= 0 ? take(s.slice(i + 2, e), true) : null;
        if (ph) { out += ph; i = e + 2; continue; }
        out += '$$'; i += 2; continue;
      }
      if (!isWs(s[i + 1])) {
        const e = inlineEnd(s, i + 1);
        const ph = e >= 0 ? take(s.slice(i + 1, e), false) : null;
        if (ph) { out += ph; i = e + 1; continue; }
      }
      out += c; i++;
    }
    return { text: out, table };
  }
  const PH_RE = /([\uE000\uE002])(\d+)\uE001/g;
  /** Jeton(s) → formule source « $…$ » / « $$…$$ » (pour les messages et le contrôle d'intégrité). */
  function unextract(tok, table) {
    return String(tok).replace(PH_RE, (m, k, n) => { const f = table[Number(n)]; return f ? (f.display ? '$$' + f.src + '$$' : '$' + f.src + '$') : m; });
  }
  /** Découpe un token en morceaux [{ text }|{ math: index }] dans l'ordre. */
  function splitToken(tok) {
    const out = []; let last = 0;
    PH_RE.lastIndex = 0;
    for (let m; (m = PH_RE.exec(tok));) {
      if (m.index > last) out.push({ text: tok.slice(last, m.index) });
      out.push({ math: Number(m[2]), tok: m[0] });
      last = m.index + m[0].length;
    }
    if (last < tok.length) out.push({ text: tok.slice(last) });
    return out;
  }
  const isDisplayToken = (s) => /^\uE002\d+\uE001$/.test(s);

  // ------------------------------------------------------------------ analyse LaTeX
  const GREEK = {
    alpha: 'α', beta: 'β', gamma: 'γ', delta: 'δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ', eta: 'η', theta: 'θ', vartheta: 'θ', iota: 'ι', kappa: 'κ', lambda: 'λ', mu: 'μ', nu: 'ν', xi: 'ξ',
    pi: 'π', varpi: 'π', rho: 'ρ', varrho: 'ρ', sigma: 'σ', varsigma: 'σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', chi: 'χ', psi: 'ψ', omega: 'ω',
    Gamma: 'Γ', Delta: 'Δ', Theta: 'Θ', Lambda: 'Λ', Xi: 'Ξ', Pi: 'Π', Sigma: 'Σ', Phi: 'Φ', Psi: 'Ψ', Omega: 'Ω',
  };
  const SYMS = {
    cdot: ['·', 'bin'], times: ['×', 'bin'], div: ['÷', 'bin'], pm: ['±', 'bin'], ast: ['*', 'bin'], cup: ['∪', 'bin'], cap: ['∩', 'bin'],
    leq: ['≤', 'rel'], le: ['≤', 'rel'], geq: ['≥', 'rel'], ge: ['≥', 'rel'], neq: ['≠', 'rel'], ne: ['≠', 'rel'], approx: ['≈', 'rel'], equiv: ['≡', 'rel'], sim: ['~', 'rel'],
    propto: ['∝', 'rel'], to: ['→', 'rel'], rightarrow: ['→', 'rel'], leftarrow: ['←', 'rel'], gets: ['←', 'rel'], Rightarrow: ['⇒', 'rel'], implies: ['⇒', 'rel'],
    Leftrightarrow: ['⇔', 'rel'], iff: ['⇔', 'rel'], in: ['∈', 'rel'], notin: ['∉', 'rel'], subset: ['⊂', 'rel'], subseteq: ['⊆', 'rel'], perp: ['⊥', 'rel'], parallel: ['∥', 'rel'],
    lt: ['<', 'rel'], gt: ['>', 'rel'],
    infty: ['∞', 'ord'], partial: ['∂', 'ord'], nabla: ['∇', 'ord'], forall: ['∀', 'ord'], exists: ['∃', 'ord'], emptyset: ['∅', 'ord'], varnothing: ['∅', 'ord'], angle: ['∠', 'ord'],
    prime: ['′', 'ord'], ldots: ['…', 'ord'], dots: ['…', 'ord'], cdots: ['···', 'ord'], degree: ['°', 'ord'], circ: ['°', 'ord'], ell: ['l', 'ord'],
  };
  const FNS = ['sin', 'cos', 'tan', 'cot', 'sec', 'csc', 'arcsin', 'arccos', 'arctan', 'sinh', 'cosh', 'tanh', 'coth', 'log', 'ln', 'lg', 'exp', 'det', 'gcd', 'deg', 'dim', 'ker', 'arg', 'max', 'min', 'sup', 'inf', 'lim', 'liminf', 'limsup', 'Pr'];
  const FN_LIMITS = new Set(['lim', 'liminf', 'limsup', 'max', 'min', 'sup', 'inf', 'det', 'gcd', 'Pr']);
  const OPS = { sum: ['∑', true], prod: ['∏', true], int: ['∫', false], oint: ['∫', false], bigcup: ['∪', true], bigcap: ['∩', true] };
  const ACCENTS = new Set(['vec', 'hat', 'bar', 'overline', 'underline', 'dot', 'ddot', 'tilde', 'widehat', 'widetilde', 'overrightarrow']);
  const SPACES = { ',': 0.18, ';': 0.36, ':': 0.26, '!': -0.08, ' ': 0.4, quad: 1.0, qquad: 2.0 };
  const MATS = { matrix: ['', ''], pmatrix: ['(', ')'], bmatrix: ['[', ']'], vmatrix: ['|', '|'], Vmatrix: ['|', '|'], cases: ['{', ''], aligned: ['', ''], align: ['', ''], split: ['', ''], array: ['', ''] };
  const BIN = new Set(['+', '-', '−', '×', '÷', '±', '·', '⋅', '*']);
  const REL = new Set(['=', '<', '>', '≤', '≥', '≠', '≈', '≡', '∈', '→', '←', '⇒', '⇔', '∝']);

  function tokenize(src) {
    const toks = [];
    let sp = false;
    const chars = Array.from(src);
    for (let i = 0; i < chars.length; i++) {
      const c = chars[i];
      if (/\s/.test(c)) { sp = true; continue; }
      if (c === '\\') {
        let j = i + 1, name = '';
        while (j < chars.length && /[A-Za-z]/.test(chars[j])) name += chars[j++];
        if (name) { toks.push({ t: 'cmd', v: name, sp }); i = j - 1; }
        else if (j < chars.length) { toks.push({ t: 'cmd', v: chars[j], sp }); i = j; }
      } else if (c === '{' || c === '}' || c === '^' || c === '_' || c === '&') toks.push({ t: c, sp });
      else toks.push({ t: 'ch', v: c, sp });
      sp = false;
    }
    return toks;
  }

  /** @returns { ast, errors } — indulgent : un défaut devient une erreur comptée, jamais une exception. */
  function parse(src) {
    const toks = tokenize(src);
    let i = 0, errors = 0, nodes = 0, depth = 0;
    const next = () => toks[i++];
    const peek = () => toks[i];

    function group() {                                  // « {…} » ou un seul atome
      const t = peek();
      if (!t) { errors++; return { k: 'seq', c: [] }; }
      if (t.t === '{') {
        i++;
        const s = seq('}');
        if (peek() && peek().t === '}') i++; else errors++;
        return s;
      }
      if (t.t === 'ch' && /\d/.test(t.v)) { i++; return { k: 'seq', c: [{ k: 'ch', s: t.v, cls: 'ord' }] }; }      // « \frac13 » : UN chiffre par argument
      const a = atom();
      return { k: 'seq', c: a ? [a] : [] };
    }
    function rawText() {                                // contenu de \text{…} : caractères et espaces tels quels
      let s = '';
      if (!peek() || peek().t !== '{') { const t = next(); return t && t.t === 'ch' ? t.v : ''; }
      i++;
      let lvl = 1, first = true;
      while (i < toks.length) {
        const t = next();
        if (t.t === '{') { lvl++; continue; }
        if (t.t === '}') { if (--lvl === 0) { if (t.sp && s) s += ' '; break; } continue; }          // espace avant « } » : « \text{si } »
        if (first && t.sp) s = ' ';                                                                      // espace après « { »
        first = false;
        const piece = t.t === 'ch' ? t.v : t.t === 'cmd' ? (SYMS[t.v] ? SYMS[t.v][0] : GREEK[t.v] || (t.v.length === 1 ? t.v : '')) : t.t;
        s += (t.sp && s ? ' ' : '') + piece;
      }
      if (lvl > 0) errors++;                                // accolade fermante manquante
      return s;
    }
    function delim() {                                  // délimiteur après \left / \right
      const t = next();
      if (!t) { errors++; return '.'; }
      if (t.t === 'ch') return t.v;
      if (t.t === 'cmd') return { '{': '{', '}': '}', '|': '|', langle: '⟨', rangle: '⟩', lbrace: '{', rbrace: '}', vert: '|', lvert: '|', rvert: '|' }[t.v] || '.';
      errors++;
      return '.';
    }
    function number() {                                 // 12.5 : un seul bloc de chiffres
      let s = '';
      while (peek() && peek().t === 'ch' && /\d/.test(peek().v)) s += next().v;
      if (peek() && peek().t === 'ch' && peek().v === '.' && toks[i + 1] && toks[i + 1].t === 'ch' && /\d/.test(toks[i + 1].v)) { s += next().v; while (peek() && peek().t === 'ch' && /\d/.test(peek().v)) s += next().v; }
      return s;
    }
    function environment() {
      const name = rawText().trim();
      const cfg = MATS[name];
      if (!cfg) errors++;
      const rows = [[]];
      let cell = [];
      const endCell = () => { rows[rows.length - 1].push({ k: 'seq', c: cell }); cell = []; };
      for (;;) {
        const s = seq('env');
        cell = s.c;
        const t = peek();
        if (!t) { errors++; endCell(); break; }
        if (t.t === '&') { i++; endCell(); continue; }
        if (t.t === 'cmd' && t.v === '\\') { i++; endCell(); rows.push([]); continue; }
        if (t.t === 'cmd' && t.v === 'end') { i++; rawText(); endCell(); break; }
        i++; endCell();
      }
      if (rows.length > 1 && rows[rows.length - 1].length === 1 && !rows[rows.length - 1][0].c.length) rows.pop();      // « \\ » final
      return { k: 'mat', env: name, delims: cfg || ['', ''], rows };
    }

    function atom() {
      if (++nodes > MAX_NODES || depth > MAX_DEPTH) { errors++; i = toks.length; return null; }
      const t = next();
      if (!t) return null;
      depth++;
      try {
        if (t.t === '{') { i--; return group(); }
        if (t.t === '}' || t.t === '&') { errors++; return null; }
        if (t.t === '^' || t.t === '_') { errors++; return { k: 'seq', c: [] }; }          // exposant sans base
        if (t.t === 'ch') {
          const c = t.v;
          if (/\d/.test(c)) { i--; return { k: 'ch', s: number(), cls: 'ord' }; }
          if (c === '~') return { k: 'sp', w: 0.4 };
          if (c === "'") return { k: 'ch', s: '′', cls: 'ord', prime: true };
          return { k: 'ch', s: c, cls: BIN.has(c) ? 'bin' : REL.has(c) ? 'rel' : c === ',' || c === ';' ? 'punct' : c === '(' || c === '[' ? 'open' : c === ')' || c === ']' ? 'close' : 'ord' };
        }
        const v = t.v;
        if (GREEK[v]) return { k: 'ch', s: GREEK[v], cls: 'ord' };
        if (SYMS[v]) return { k: 'ch', s: SYMS[v][0], cls: SYMS[v][1] };
        if (v === 'frac' || v === 'dfrac' || v === 'tfrac') { const n = group(); const d = group(); return { k: 'frac', n, d, big: v === 'dfrac' }; }
        if (v === 'binom') { const n = group(); const d = group(); return { k: 'lr', open: '(', close: ')', body: { k: 'seq', c: [{ k: 'frac', n, d, nobar: true }] } }; }
        if (v === 'sqrt') {
          let idx = null;
          if (peek() && peek().t === 'ch' && peek().v === '[') { i++; const c = []; while (peek() && !(peek().t === 'ch' && peek().v === ']')) { const a = atom(); if (a) c.push(a); } if (peek()) i++; else errors++; idx = { k: 'seq', c }; }
          return { k: 'sqrt', body: group(), idx };
        }
        if (v === 'left') {
          const open = delim();
          const body = seq('right');
          let close = '.';
          if (peek() && peek().t === 'cmd' && peek().v === 'right') { i++; close = delim(); } else errors++;
          return { k: 'lr', open, close, body };
        }
        if (v === 'right') { errors++; return null; }
        if (v === 'text' || v === 'mathrm' || v === 'textrm' || v === 'mathbf' || v === 'textbf' || v === 'mathit' || v === 'textit' || v === 'operatorname' || v === 'mbox' || v === 'mathsf' || v === 'mathcal' || v === 'mathbb') return { k: 'text', s: rawText() };
        if (ACCENTS.has(v)) return { k: 'acc', kind: v, body: group() };
        if (OPS[v]) return { k: 'op', name: v, glyph: OPS[v][0], lim: OPS[v][1] };
        if (v === 'iint' || v === 'iiint') return { k: 'op', name: 'int', glyph: v === 'iint' ? '∫∫' : '∫∫∫', lim: false };
        if (FNS.includes(v)) return { k: 'fn', name: v, lim: FN_LIMITS.has(v) };
        if (Object.prototype.hasOwnProperty.call(SPACES, v)) return { k: 'sp', w: SPACES[v] };
        if (v === 'begin') return environment();
        if (v === 'end') { errors++; return null; }
        if (v === '\\' || v === 'newline') return { k: 'sp', w: 0.6 };
        if (['displaystyle', 'textstyle', 'scriptstyle', 'limits', 'nolimits', 'big', 'Big', 'bigg', 'Bigg', 'mathop', 'boldsymbol', 'bm'].includes(v)) return null;
        if (v === '{' || v === '}' || v === '%' || v === '$' || v === '&' || v === '_' || v === '#') return { k: 'ch', s: v, cls: v === '{' ? 'open' : v === '}' ? 'close' : 'ord' };
        if (v === '|') return { k: 'ch', s: '|', cls: 'ord' };
        if (v === 'langle' || v === 'rangle' || v === 'lbrace' || v === 'rbrace') return { k: 'ch', s: v === 'lbrace' ? '{' : v === 'rbrace' ? '}' : v === 'langle' ? '<' : '>', cls: v === 'rbrace' || v === 'rangle' ? 'close' : 'open' };
        errors++;
        return { k: 'text', s: v, err: true };                                              // commande inconnue : son nom est écrit tel quel
      } finally { depth--; }
    }

    function seq(until) {
      const c = [];
      while (i < toks.length) {
        const t = peek();
        if (t.t === '}') { if (until === '}') break; errors++; i++; continue; }
        if (until === 'right' && t.t === 'cmd' && t.v === 'right') break;
        if (until === 'env' && (t.t === '&' || (t.t === 'cmd' && (t.v === '\\' || t.v === 'end')))) break;
        let a = atom();
        if (!a) continue;
        // exposants / indices (et apostrophes) attachés à l'atome précédent
        for (;;) {
          const n = peek();
          if (!n || (n.t !== '^' && n.t !== '_')) break;
          i++;
          const arg = group();
          if (a.k === 'scr') { if (n.t === '^') a.sup = a.sup ? { k: 'seq', c: [a.sup, arg] } : arg; else a.sub = a.sub ? { k: 'seq', c: [a.sub, arg] } : arg; }
          else a = n.t === '^' ? { k: 'scr', base: a, sup: arg } : { k: 'scr', base: a, sub: arg };
        }
        if (a.prime && c.length) { const b = c.pop(); c.push(b.k === 'scr' && !b.sup ? Object.assign(b, { sup: { k: 'seq', c: [a] } }) : { k: 'scr', base: b, sup: { k: 'seq', c: [a] } }); continue; }
        c.push(a);
      }
      return { k: 'seq', c };
    }
    const ast = seq('end');
    return { ast, errors };
  }

  // ------------------------------------------------------------------ boîtes
  const emptyBox = () => ({ w: 0, h: 0, d: 0, st: [], fb: [], cls: 'ord' });

  /** Met l'enfant à l'échelle `f` puis à (x, y) : il garde son format de traits et rejoint le parent. */
  function place(parent, child, x, y, f) {
    f = f || 1;
    for (const st of child.st) {
      const p = st.pts;
      for (let i = 0; i < p.length; i += 3) { p[i] = p[i] * f + x; p[i + 1] = p[i + 1] * f + y; }
      parent.st.push(st);
    }
    for (const b of child.fb) { b.x = b.x * f + x; parent.fb.push(b); }
    const top = child.h * f + y, bot = -child.d * f + y;
    parent.h = Math.max(parent.h, top);
    parent.d = Math.max(parent.d, -bot);
    parent.w = Math.max(parent.w, x + child.w * f);
  }

  function strokeOf(pts, press, extra) {
    const f = new Float32Array(pts.length * 3);
    pts.forEach((q, i) => { f[i * 3] = q[0]; f[i * 3 + 1] = q[1]; f[i * 3 + 2] = q[2]; });
    return Object.assign({ pts: f, cont: false, dot: false, late: false, dotR: 1, press }, extra || {});
  }

  function Ctx(W, key, tb) {
    this.W = W; this.key = key; this.tb = tb; this.n = 0;
    this.R = W.rng.fork('math' + key);
  }

  /** Trait fait à la main : points de contrôle [x, y] → spline lissée avec un léger tremblé. `smooth` bas = coins vifs. */
  function path(cx, ctrl, smooth, o) {
    o = o || {};
    const S = cx.W.S, J = S.jitter * (o.jit === undefined ? 1 : o.jit);
    const pts = ctrl.map((q, i) => [q[0] + cx.R.tgauss() * 0.02 * J, q[1] + cx.R.tgauss() * 0.02 * J, i === 0 ? 0.85 : i === ctrl.length - 1 ? 0.75 : 1]);
    const dense = synth.densify(pts, smooth === undefined ? 0.85 : smooth);
    return strokeOf(dense, S.pressure, o.cont ? { cont: true } : null);
  }
  /** Trait horizontal (fraction, trait de racine, souligné) : légère pente et bosse, jamais une règle. */
  function hline(cx, x0, x1, y) {
    const n = Math.max(2, Math.round((x1 - x0) / 1.1)), slope = cx.R.tgauss() * 0.012, ctrl = [];
    for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * (i / n); ctrl.push([x, y + slope * (x - x0) + Math.sin((i / n) * Math.PI) * cx.R.tgauss() * 0.02]); }
    return path(cx, ctrl, 1, { jit: 0.6 });
  }

  function leaf(cx, text, cls) {
    const word = synth.synthWord(cx.W, text, cx.key + '_' + cx.n, cx.tb + cx.n * 7 + 3);
    cx.n++;
    let top = -Infinity, bot = Infinity;
    for (const st of word.strokes) { const p = st.pts; for (let i = 1; i < p.length; i += 3) { if (p[i] > top) top = p[i]; if (p[i] < bot) bot = p[i]; } }
    if (!isFinite(top)) { top = 0; bot = 0; }
    const b = { w: word.w, h: Math.max(0, top), d: Math.max(0, -bot), st: word.strokes.slice(), fb: (word.fallbacks || []).map((f) => Object.assign({}, f)), cls: cls || 'ord' };
    return b;
  }

  /** Délimiteur étiré sur [bot, top] (unités de x). `side` : 'l' ou 'r'. */
  function stretchy(cx, ch, top, bot, side) {
    const H = top - bot, mid = (top + bot) / 2, wd = 0.3 + Math.min(0.22, H * 0.05);
    const b = emptyBox();
    const L = side === 'l', X = (u) => (L ? u : wd - u);                  // u : 0 = bord extérieur, wd = côté du contenu
    const add = (ctrl, sm) => b.st.push(path(cx, ctrl.map(([u, y]) => [X(u), y]), sm));
    if (ch === '.' || ch === '') return b;
    if (ch === '(' || ch === ')') add([[wd * 0.95, top], [wd * 0.3, top - H * 0.18], [0.0, mid], [wd * 0.3, bot + H * 0.18], [wd * 0.95, bot]]);
    else if (ch === '[' || ch === ']') add([[wd * 0.9, top], [0.04, top], [0.02, bot], [wd * 0.9, bot]], 0.2);
    else if (ch === '{' || ch === '}') add([[wd * 0.95, top], [wd * 0.5, top - 0.12], [wd * 0.45, mid + H * 0.16], [0.02, mid], [wd * 0.45, mid - H * 0.16], [wd * 0.5, bot + 0.12], [wd * 0.95, bot]], 0.6);
    else if (ch === '|') { b.st.push(path(cx, [[wd / 2, top], [wd / 2 + cx.R.tgauss() * 0.02, bot]], 1)); }
    else if (ch === '⟨' || ch === '<') add([[wd * 0.9, top], [0.04, mid], [wd * 0.9, bot]], 0.15);
    else if (ch === '⟩' || ch === '>') add([[wd * 0.9, top], [0.04, mid], [wd * 0.9, bot]], 0.15);
    else return b;
    b.w = wd; b.h = top; b.d = -bot;
    return b;
  }

  // ------------------------------------------------------------------ mise en page
  function seqBox(cx, node, env) {
    const box = emptyBox();
    let x = 0, prev = null;
    for (const child of node.c) {
      const cb = layout(cx, child, env);
      if (cb.empty) continue;
      let cls = cb.cls;
      if (cls === 'bin' && (prev === null || prev === 'bin' || prev === 'rel' || prev === 'open' || prev === 'punct')) cls = 'ord';       // opérateur unaire : -x
      let gap = 0;
      if (prev !== null) {
        if (cls === 'rel' || prev === 'rel') gap = 0.5;
        else if (cls === 'bin' || prev === 'bin') gap = 0.32;
        else if (prev === 'punct') gap = 0.24;
        else if (prev === 'open' || cls === 'close') gap = 0.02;
        else if (prev === 'fn' || cls === 'fn' || prev === 'op' || cls === 'op') gap = 0.18;
        else gap = 0.08;
      }
      if (child.k === 'sp') gap = Math.max(0, cb.w ? 0 : 0);
      x += gap;
      place(box, cb, x, 0, 1);
      x += cb.w;
      prev = child.k === 'sp' ? prev : cls;
    }
    box.w = x;
    return box;
  }

  function layout(cx, node, env) {
    const sub = (e) => Object.assign({}, env, e);
    switch (node.k) {
      case 'seq': return seqBox(cx, node, env);
      case 'sp': { const b = emptyBox(); b.w = Math.max(0, node.w); b.empty = node.w <= 0; b.cls = 'sp'; return b; }
      case 'ch': return leaf(cx, node.s, node.cls);
      case 'text': {
        const words = node.s.split(/\s+/).filter(Boolean);
        const b = emptyBox();
        let x = /^\s/.test(node.s) ? 0.34 : 0;
        words.forEach((w, k) => { const lb = leaf(cx, w, 'ord'); place(b, lb, x, 0, 1); x += lb.w + (k < words.length - 1 ? 0.34 : 0); });
        if (words.length && /\s$/.test(node.s)) x += 0.34;
        b.w = x; b.cls = 'ord';
        if (!words.length) b.empty = true;
        return b;
      }
      case 'fn': { const b = leaf(cx, node.name, 'fn'); b.cls = 'fn'; return b; }
      case 'op': {
        const b = leaf(cx, node.glyph, 'op');
        const f = node.name === 'int' ? (env.display ? 1.5 : 1.2) : (env.display ? 1.25 : 1.0);
        const centre = ((b.h - b.d) / 2) * f;
        const out = emptyBox();
        place(out, b, 0.04, AXIS - centre, f);
        out.w += 0.08; out.cls = 'op'; out.k = 'op';
        return out;
      }
      case 'frac': {
        const f = env.display || node.big ? 0.9 : 0.74;
        const e2 = sub({ display: false, level: env.level + 1 });
        const n = layout(cx, node.n, e2), d = layout(cx, node.d, e2);
        const nw = n.w * f, dw = d.w * f, Wd = Math.max(nw, dw, 0.3) + 0.4;
        const gap = 0.42;
        const box = emptyBox();
        place(box, n, (Wd - nw) / 2, AXIS + gap + n.d * f, f);
        if (!node.nobar) box.st.push(hline(cx, 0.02, Wd - 0.02, AXIS));
        place(box, d, (Wd - dw) / 2, AXIS - gap * 0.9 - d.h * f, f);
        box.w = Wd; box.cls = 'ord';
        return box;
      }
      case 'scr': return scripts(cx, node, env);
      case 'sqrt': {
        const body = layout(cx, node.body, sub({ display: false }));
        const top = Math.max(body.h, 1.0) + 0.3, bot = -Math.max(body.d, 0) - 0.06, H = top - bot;
        const rw = 0.6 + H * 0.1, bw = body.w + 0.18;
        let ix = 0, idx = null;
        if (node.idx) { idx = layout(cx, node.idx, sub({ display: false, level: env.level + 1 })); ix = Math.max(0, idx.w * 0.5 - 0.3); }
        const box = emptyBox();
        const y0 = bot + H * 0.42;
        const rad = path(cx, [[ix + 0.0, y0 - 0.02], [ix + rw * 0.2, y0 + 0.14], [ix + rw * 0.55, bot], [ix + rw, top], [ix + rw + bw, top + cx.R.tgauss() * 0.015]], 0.18);
        box.st.push(rad);
        place(box, body, ix + rw + 0.08, 0, 1);
        if (idx) place(box, idx, 0, y0 + 0.22 + idx.d * 0.5, 0.5);
        box.h = Math.max(box.h, top); box.d = Math.max(box.d, -bot);
        box.w = ix + rw + bw; box.cls = 'ord';
        return box;
      }
      case 'lr': {
        const body = layout(cx, node.body, env);
        const top = Math.max(body.h, 1.9) + 0.1, bot = -Math.max(body.d, 0.55) - 0.1;
        const l = stretchy(cx, node.open, top, bot, 'l'), r = stretchy(cx, node.close, top, bot, 'r');
        const box = emptyBox();
        place(box, l, 0, 0, 1);
        place(box, body, l.w + 0.04, 0, 1);
        place(box, r, l.w + 0.08 + body.w, 0, 1);
        box.w = l.w + r.w + body.w + 0.12; box.cls = 'ord';
        return box;
      }
      case 'acc': {
        const body = layout(cx, node.body, env);
        const box = emptyBox();
        place(box, body, 0, 0, 1);
        const k = node.kind, x0 = 0.08, x1 = Math.max(body.w - 0.04, 0.3), y = Math.max(body.h, 1.0) + 0.24, cxm = (x0 + x1) / 2;
        if (k === 'vec' || k === 'overrightarrow') {
          box.st.push(path(cx, [[x0, y], [x1, y + 0.02]], 1));
          box.st.push(path(cx, [[x1 - 0.2, y + 0.16], [x1 + 0.02, y + 0.03], [x1 - 0.2, y - 0.12]], 0.2, { cont: false }));
        } else if (k === 'bar' || k === 'overline') box.st.push(hline(cx, x0, x1, y - 0.04));
        else if (k === 'underline') box.st.push(hline(cx, x0, x1, -Math.max(body.d, 0) - 0.2));
        else if (k === 'hat' || k === 'widehat') box.st.push(path(cx, [[cxm - 0.22, y - 0.1], [cxm, y + 0.14], [cxm + 0.22, y - 0.1]], 0.2));
        else if (k === 'tilde' || k === 'widetilde') box.st.push(path(cx, [[cxm - 0.26, y - 0.02], [cxm - 0.1, y + 0.14], [cxm + 0.08, y - 0.06], [cxm + 0.26, y + 0.12]], 0.9));
        else if (k === 'dot' || k === 'ddot') { const ds = (xx) => Object.assign(strokeOf([[xx, y + 0.02, 1]], cx.W.S.pressure), { dot: true, late: true }); box.st.push(ds(k === 'dot' ? cxm : cxm - 0.14)); if (k === 'ddot') box.st.push(ds(cxm + 0.14)); }
        box.h = Math.max(box.h, y + 0.2); box.cls = 'ord';
        return box;
      }
      case 'mat': return matrix(cx, node, env);
      default: return emptyBox();
    }
  }

  function scripts(cx, node, env) {
    const e2 = Object.assign({}, env, { display: false, level: env.level + 1 });
    const baseNode = node.base;
    const base = layout(cx, baseNode, env);
    const supB = node.sup ? layout(cx, node.sup, e2) : null, subB = node.sub ? layout(cx, node.sub, e2) : null;
    const f = env.level >= 1 ? 0.78 : 0.7;
    const box = emptyBox();
    const lim = env.display && ((baseNode.k === 'op' && baseNode.lim) || (baseNode.k === 'fn' && baseNode.lim));
    if (lim) {
      const sw = supB ? supB.w * f : 0, bw = subB ? subB.w * f : 0, Wd = Math.max(base.w, sw, bw);
      place(box, base, (Wd - base.w) / 2, 0, 1);
      if (supB) place(box, supB, (Wd - sw) / 2, base.h + 0.16 + supB.d * f, f);
      if (subB) place(box, subB, (Wd - bw) / 2, -base.d - 0.16 - subB.h * f, f);
      box.w = Wd; box.cls = base.cls;
      return box;
    }
    place(box, base, 0, 0, 1);
    const isOp = baseNode.k === 'op';
    let up = isOp ? Math.max(0.9, base.h - 0.7) : Math.max(0.82, base.h * 0.62 - 0.1);
    let down = isOp ? Math.max(0.5, base.d + 0.35) : Math.max(0.3, base.d + 0.25);
    if (supB && subB) {
      const gapNow = (up - supB.d * f) - (-down + subB.h * f);
      if (gapNow < 0.22) { const k = (0.22 - gapNow) / 2; up += k; down += k; }
    }
    const x = base.w + 0.05;
    let w = base.w;
    if (supB) { place(box, supB, x, up, f); w = Math.max(w, x + supB.w * f); }
    if (subB) { place(box, subB, x - (isOp ? 0.15 : 0), -down, f); w = Math.max(w, x + subB.w * f); }
    box.w = w + 0.04; box.cls = base.cls === 'ord' ? 'ord' : base.cls;
    return box;
  }

  function matrix(cx, node, env) {
    const e2 = Object.assign({}, env, { display: false });
    const rows = node.rows.map((r) => r.map((c) => layout(cx, c, e2)));
    const ncol = Math.max(1, ...rows.map((r) => r.length));
    const colW = new Array(ncol).fill(0);
    const rowH = rows.map((r) => Math.max(1.0, ...r.map((c) => c.h))), rowD = rows.map((r) => Math.max(0.2, ...r.map((c) => c.d)));
    rows.forEach((r) => r.forEach((c, j) => { colW[j] = Math.max(colW[j], c.w); }));
    const align = node.env === 'cases' ? 'l' : /align|split/.test(node.env) ? 'rl' : 'c';
    const colGap = /align|split/.test(node.env) ? 0.15 : 0.95, rowGap = 0.5;
    let y = 0;
    const base = [];
    rows.forEach((_, i) => { y = i === 0 ? rowH[0] : base[i - 1] - rowD[i - 1] - rowGap - rowH[i]; base.push(y); });
    const top = base[0] + rowH[0], bot = base[base.length - 1] - rowD[base.length - 1];
    const shift = AXIS - (top + bot) / 2;
    const body = emptyBox();
    const colX = []; let x = 0;
    colW.forEach((w, j) => { colX.push(x); x += w + colGap; });
    const totalW = Math.max(0, x - colGap);
    rows.forEach((r, i) => r.forEach((c, j) => {
      const a = align === 'rl' ? (j % 2 === 0 ? 'r' : 'l') : align;
      const dx = a === 'l' ? 0 : a === 'r' ? colW[j] - c.w : (colW[j] - c.w) / 2;
      place(body, c, colX[j] + dx, base[i] + shift, 1);
    }));
    body.w = totalW;
    const [lo, ro] = node.delims;
    const T = top + shift + 0.15, B = bot + shift - 0.15;
    const l = stretchy(cx, lo, T, B, 'l'), r = stretchy(cx, ro, T, B, 'r');
    const box = emptyBox();
    place(box, l, 0, 0, 1);
    place(box, body, l.w + (lo ? 0.1 : 0), 0, 1);
    place(box, r, l.w + (lo ? 0.1 : 0) + totalW + (ro ? 0.1 : 0), 0, 1);
    box.w = l.w + r.w + totalW + (lo ? 0.1 : 0) + (ro ? 0.1 : 0); box.cls = 'ord';
    return box;
  }

  // ------------------------------------------------------------------ mot de formule
  /** Réduction uniforme (plancher 0,5) pour tenir dans `maxW`, puis mot au format du moteur. */
  function finish(box, text, errors, maxW) {
    let { w, h, d } = box;
    if (maxW && w > maxW) {
      const f = Math.max(0.5, maxW / w);
      for (const st of box.st) { const pp = st.pts; for (let i = 0; i < pp.length; i += 3) { pp[i] *= f; pp[i + 1] *= f; } }
      for (const b of box.fb) b.x *= f;
      w *= f; h *= f; d *= f;
    }
    return { text, w: Math.max(0.3, w), strokes: box.st, fallbacks: box.fb, nChars: String(text).length, math: true, asc: h, desc: d, errors };
  }
  const contextFor = (W, key, r) => new Ctx(W, 'M' + key + (r ? '_' + r : ''), 5000 + (String(key).length * 13) + (r || 0) * 101);

  /**
   * @param W    écrivain (synth.createWriter)
   * @param src  LaTeX source (sans les « $ »)
   * @param key  clé de variation (stable pour un document donné)
   * @param opt  { display, maxW (unités de x : réduit uniformément une formule trop large) }
   * @returns mot : { text, w, strokes, fallbacks, nChars, math:true, asc, desc, errors }
   */
  function synthMath(W, src, key, opt) {
    opt = opt || {};
    const cx = contextFor(W, key, 0);
    let box, errors = 0;
    try {
      const p = parse(src);
      errors = p.errors;
      box = layout(cx, p.ast, { display: !!opt.display, level: 0 });
    } catch (e) {
      errors++;                                        // jamais perdre le texte : la source est écrite telle quelle
      box = leaf(cx, String(src).slice(0, 60), 'ord');
    }
    return finish(box, String(src), errors, opt.maxW);
  }

  /**
   * Comme synthMath, mais une formule plus large que `maxW` est coupée, au niveau supérieur, APRÈS un opérateur ou une relation (+, −, =, ≤…) :
   * on obtient plusieurs mots que la mise en page répartit sur les lignes. Sans point de coupure (un seul gros groupe), réduction uniforme.
   * @returns [mot, …] — le premier porte le texte source et le comptage d'erreurs.
   */
  function synthMathRuns(W, src, key, opt) {
    opt = opt || {};
    const cx = contextFor(W, key, 0), env = { display: !!opt.display, level: 0 };
    let p, full, errors = 0;
    try {
      p = parse(src); errors = p.errors;
      full = layout(cx, p.ast, env);
    } catch (e) {
      return [synthMath(W, src, key, opt)];
    }
    if (!opt.maxW || full.w <= opt.maxW) return [finish(full, String(src), errors, opt.maxW)];
    const runs = [[]];
    let prev = null;
    p.ast.c.forEach((n, k) => {
      runs[runs.length - 1].push(n);
      const cls = n.k === 'ch' ? n.cls : null;
      const unary = cls === 'bin' && (prev === null || prev === 'bin' || prev === 'rel' || prev === 'open' || prev === 'punct');
      if ((cls === 'rel' || (cls === 'bin' && !unary)) && k < p.ast.c.length - 1) runs.push([]);
      prev = unary ? 'ord' : cls || 'ord';
    });
    if (runs.length < 2) return [finish(full, String(src), errors, opt.maxW)];
    try {
      // regroupement : on remplit chaque morceau jusqu'à ~90 % de la largeur (les largeurs sont mesurées sur une mise en page d'essai)
      const sizes = runs.map((c, r) => layout(contextFor(W, key, 100 + r), { k: 'seq', c }, env).w);
      const chunks = [];
      let cur = [], curW = 0;
      runs.forEach((c, r) => {
        if (cur.length && curW + sizes[r] > opt.maxW * 0.9) { chunks.push(cur); cur = []; curW = 0; }
        for (const n of c) cur.push(n);
        curW += sizes[r];
      });
      chunks.push(cur);
      if (chunks.length < 2 || chunks.length > MAX_RUNS) return [finish(full, String(src), errors, opt.maxW)];
      return chunks.map((c, r) => finish(layout(contextFor(W, key, r + 1), { k: 'seq', c }, env), r === 0 ? String(src) : '', r === 0 ? errors : 0, opt.maxW));
    } catch (e) {
      return [finish(full, String(src), errors, opt.maxW)];
    }
  }

  HW.math = { extractMath, unextract, splitToken, isDisplayToken, parse, synthMath, synthMathRuns, MAX_SRC, MAX_FORMULAS, AXIS };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.math;
})(typeof window !== 'undefined' ? window : globalThis);
