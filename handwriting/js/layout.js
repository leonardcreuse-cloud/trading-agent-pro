/* layout.js — du texte aux pages : parsing, retours à la ligne, pagination, intégrité.
 *
 * Étapes : parse → atomes (mots synthétisés) → grappes insécables → passes de mise en page (échelle f) →
 *          finalisation (pente, bruit de ligne) → items placés en mm + contrôle d'intégrité.
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const req = (n, f) => HW[n] || (typeof require !== 'undefined' ? require(f) : null);
  const prng = req('prng', './prng.js');
  const synth = req('synth', './synth.js');
  const papersMod = req('papers', './papers.js');
  const tableMod = req('table', './table.js');        // tableaux (| a | b |) : facultatif, inactif sans cfg.tables
  const mathMod = req('math', './math.js');          // formules ($…$) : facultatif, inactif sans cfg.math

  // ---------------------------------------------------------------- parsing
  const MD_HEAD = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
  const LIST_RE = /^(\s*)([-–—•·▪◦*+]|\d{1,3}[.)]|[a-z][.)]|[A-Z]\)|[IVX]{1,4}[.)]|\(\d{1,3}\)|\([a-zA-Z]\))\s+(\S.*)$/;
  const BULLET_RE = /^(\s*)([*+])\s+(\S.*)$/;
  const NUM_TITLE = /^\d{1,2}[.)]\s+\S/;
  const CLOSE_PUNCT = /^[»)\]}”’!?:;,.…%‰°]+$/;
  const OPEN_PUNCT = /^[«(\[{“‘]+$/;
  const WS_SPLIT = /[ \t\f\v\r]+/;   // NBSP / NNBSP volontairement exclues : insécables

  function mdStrip(s) {
    return s
      .replace(/\*\*(.+?)\*\*/g, '$1').replace(/__(.+?)__/g, '$1')
      .replace(/(^|[^\w*])\*([^\s*](?:[^*]*[^\s*])?)\*(?=[^\w*]|$)/g, '$1$2')   // sans lookbehind (Safari < 16.4)
      .replace(/`([^`]+)`/g, '$1');
  }

  // ---------------------------------------------------------------- annotations (OPT-IN : cfg.marks)
  //   ==surligné==   ==pink:surligné rose==   ++souligné++   ++double:…++   ++wavy:…++   ~~barré~~   {{entouré}}   [[encadré]]
  // Un délimiteur est « accolé » au texte (comme l'emphase Markdown) : « a == b », « c++ », « ==== » restent du texte littéral.
  // Une paire doit tenir sur UNE ligne source ; un délimiteur sans pair reste littéral (le texte n'est jamais altéré).
  const MARK_DEFS = [
    { type: 'hl', open: '==', close: '==', args: { yellow: 'yellow', jaune: 'yellow', pink: 'pink', rose: 'pink', green: 'green', vert: 'green', blue: 'blue', bleu: 'blue', orange: 'orange' } },
    { type: 'ul', open: '++', close: '++', args: { double: 'double', wavy: 'wavy', ondule: 'wavy', 'ondulé': 'wavy' } },
    { type: 'st', open: '~~', close: '~~', args: {} },
    { type: 'ci', open: '{{', close: '}}', args: {} },
    { type: 'bx', open: '[[', close: ']]', args: {} },
  ];
  const isWs = (c) => c === undefined || /\s/.test(c);
  const WORD_CH = /[\p{L}\p{N}]/u;

  /** @returns { text: ligne sans marqueurs, spans: [{ s, e, type, arg }] } (s/e = décalages dans `text`) */
  function parseMarks(line) {
    const n = line.length;
    const cands = [];
    for (let i = 0; i + 1 < n; i++) {
      const c = line[i];
      for (const d of MARK_DEFS) {
        if (c !== d.open[0] && c !== d.close[0]) continue;
        const two = c + line[i + 1];
        if (two !== d.open && two !== d.close) continue;
        let run = 2;
        while (line[i + run] === c) run++;
        if (run !== 2 || line[i - 1] === c) { i += run - 1; break; }                 // suite de 3+ : littéral
        // « accolé » au texte ET en bordure de mot : x==y et z==w (comparaisons collées) ne forment pas un surlignage
        cands.push({
          i, d,
          canOpen: two === d.open && i + 2 < n && !isWs(line[i + 2]) && (i === 0 || !WORD_CH.test(line[i - 1])),
          canClose: two === d.close && i > 0 && !isWs(line[i - 1]) && (i + 2 >= n || !WORD_CH.test(line[i + 2])),
        });
        i += 1;
        break;
      }
    }
    if (!cands.length) return { text: line, spans: [] };
    const stack = [], pairs = [];
    for (const c of cands) {
      if (c.canClose) {
        let k = stack.length - 1;
        while (k >= 0 && stack[k].d !== c.d) k--;
        if (k >= 0) {
          const o = stack[k];
          stack.length = k;                                                          // les ouvrants au-dessus restent littéraux
          if (c.i > o.i + 2) { pairs.push({ o, c }); continue; }
        }
      }
      if (c.canOpen) stack.push(c);
    }
    if (!pairs.length) return { text: line, spans: [] };
    const removed = new Uint8Array(n);
    const info = pairs.map(({ o, c }) => {
      let arg, argLen = 0;
      if (Object.keys(o.d.args).length) {
        const am = /^([A-Za-zÀ-ÿ]{2,8}):(?=\S)/.exec(line.slice(o.i + 2, c.i));
        if (am && Object.prototype.hasOwnProperty.call(o.d.args, am[1].toLowerCase())) { arg = o.d.args[am[1].toLowerCase()]; argLen = am[0].length; }
      }
      removed[o.i] = removed[o.i + 1] = removed[c.i] = removed[c.i + 1] = 1;
      for (let k = 0; k < argLen; k++) removed[o.i + 2 + k] = 1;
      return { o, c, arg, argLen };
    });
    const kept = new Int32Array(n + 1);
    let text = '';
    for (let i = 0; i < n; i++) { kept[i] = text.length; if (!removed[i]) text += line[i]; }
    kept[n] = text.length;
    const spans = info.map(({ o, c, arg, argLen }) => ({ s: kept[o.i + 2 + argLen], e: kept[c.i], type: o.d.type, arg }))
      .filter((sp) => sp.e > sp.s)
      .sort((a, b) => a.s - b.s || b.e - a.e);
    return { text, spans };
  }

  /**
   * Annotations employées par un texte, analysées EXACTEMENT comme `buildDocument` le fait (Markdown retiré d'abord, puis marqueurs,
   * ligne par ligne). Sert au serveur à refuser, avant tout rendu et sans consommer de quota, ce que l'offre n'inclut pas.
   * @returns [{ type: 'hl'|'ul'|'st'|'ci'|'bx', arg }]  (arg : couleur du surligneur — 'yellow' par défaut —, 'double'/'wavy' du souligné)
   */
  function listMarks(text, opt) {
    opt = opt || {};
    const out = [];
    if (opt.math && mathMod) text = mathMod.extractMath(text).text;
    for (const raw of String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n')) {
      let t = raw;
      if (opt.markdown) { const mh = MD_HEAD.exec(raw); t = mh ? mdStrip(mh[2]) : mdStrip(raw); }
      for (const sp of parseMarks(t).spans) out.push({ type: sp.type, arg: sp.arg || (sp.type === 'hl' ? 'yellow' : undefined) });
    }
    return out;
  }

  /** Spans d'une sous-chaîne [a, a+len) d'une ligne : décalés et rognés (objets neufs, identité propre à l'unité). */
  function subSpans(spans, a, len) {
    if (!spans || !spans.length) return undefined;
    const out = [];
    for (const sp of spans) if (sp.s < a + len && sp.e > a) out.push({ s: Math.max(sp.s, a) - a, e: Math.min(sp.e, a + len) - a, type: sp.type, arg: sp.arg });
    return out.length ? out : undefined;
  }
  const shiftSpans = (spans, d) => (spans ? spans.map((sp) => ({ s: sp.s + d, e: sp.e + d, type: sp.type, arg: sp.arg })) : []);

  /** Découpe le texte en unités : { kind:'p'|'h'|'li'|'gap', text, level, marker, paraStart } */
  function parseUnits(text, opt) {
    let lines = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
    // Annotations (opt.marks) : le Markdown éventuel puis les marqueurs sont retirés AVANT toute heuristique, qui voit donc le
    // texte nu. Sans `marks`, ce bloc n'est pas exécuté et le chemin d'origine est inchangé.
    let spansOf = null, headOf = null;
    if (opt.marks) {
      spansOf = []; headOf = [];
      lines = lines.map((raw, i) => {
        let t = raw, lvl = 0, mh = null;
        if (opt.markdown && (mh = MD_HEAD.exec(raw))) { t = mdStrip(mh[2]); lvl = mh[1].length; }
        else if (opt.markdown) t = mdStrip(raw);
        const pm = parseMarks(t);
        spansOf[i] = pm.spans; headOf[i] = lvl;
        return pm.text;
      });
    }
    const units = [];
    let paraStart = true;
    const isBlank = (l) => l === undefined || /^\s*$/.test(l);
    for (let i = 0; i < lines.length; i++) {
      let line = lines[i];
      if (isBlank(line)) {
        if (!units.length || units[units.length - 1].kind !== 'gap') units.push({ kind: 'gap', n: 1 });
        else units[units.length - 1].n++;
        paraStart = true;
        continue;
      }
      // spans d'une sous-chaîne de la ligne (annotations) ; l'ajout est conditionnel : sans `marks`, les unités sont identiques
      const withSp = (u, a, len) => { const x = spansOf ? subSpans(spansOf[i], a, len) : undefined; if (x) u.spans = x; return u; };
      let m;
      if (opt.marks && headOf[i]) {
        units.push(withSp({ kind: 'h', text: line, level: headOf[i], paraStart: true }, 0, line.length));
        paraStart = true;
        continue;
      }
      if (!opt.marks && opt.markdown && (m = MD_HEAD.exec(line))) {
        units.push({ kind: 'h', text: mdStrip(m[2]), level: m[1].length, paraStart: true });
        paraStart = true;
        continue;
      }
      if (opt.markdown && !opt.marks) line = mdStrip(line);
      const lead0 = line.length - line.trimStart().length;
      // « 1. Introduction » isolé entre deux blancs = titre de section (et non un élément de liste)
      const tl = line.trim();
      if (opt.detectTitles !== false && isBlank(lines[i - 1]) && isBlank(lines[i + 1]) && NUM_TITLE.test(tl) && tl.length <= 70 && tl.split(/\s+/).length <= 10 && !/[.,;…!?]$/.test(tl)) {
        units.push(withSp({ kind: 'h', text: tl, level: 2, paraStart: true }, lead0, tl.length));
        paraStart = true;
        continue;
      }
      // puces « * » et « + » : marqueurs de liste, tracés comme une puce manuscrite (ce ne sont pas des mots du texte)
      const bm = BULLET_RE.exec(line);
      if (bm) {
        const level = Math.min(3, Math.floor(bm[1].length / 2));
        units.push(withSp({ kind: 'li', marker: level === 0 ? '\u2022' : '\u2013', markerDeco: true, text: bm[3], level, paraStart: true }, line.length - bm[3].length, bm[3].length));
        paraStart = false;
        continue;
      }
      const lm = LIST_RE.exec(line);
      if (lm) {
        units.push(withSp({ kind: 'li', marker: lm[2], text: lm[3], level: Math.min(3, Math.floor(lm[1].length / 2)), paraStart: true }, line.length - lm[3].length, lm[3].length));
        paraStart = false;
        continue;
      }
      const trimmed = line.trim();
      const words = trimmed.split(/\s+/);
      const alone = isBlank(lines[i - 1]) && isBlank(lines[i + 1]);
      const noEnd = !/[.,;:…!?]$/.test(trimmed);              // « : » = amorce de liste, jamais un titre
      const isUpper = trimmed.length >= 3 && trimmed.length <= 60 && /[A-ZÀ-Ý]/.test(trimmed) && trimmed === trimmed.toUpperCase() && !/\d{3,}/.test(trimmed) && noEnd;
      // Sous-titre : une ligne courte sans ponctuation finale, suivie d'un blanc. Elle peut suivre un blanc OU directement
      // une phrase terminée (notes copiées d'un traitement de texte), mais pas le milieu d'un paragraphe.
      const prevLine = (lines[i - 1] || '').trim();
      const prevOk = isBlank(lines[i - 1]) || /[.!?:;…]$/.test(prevLine);
      // Tableau collé d'un traitement de texte : chaque cellule est séparée par une ligne vide → suite de lignes courtes
      // isolées. À partir de 3, ce sont des cellules (pas des titres) ; la première, si elle a ≥ 2 mots, est la légende.
      const isoShort = (j) => j >= 0 && j < lines.length && !isBlank(lines[j]) && isBlank(lines[j - 1]) && isBlank(lines[j + 1]) && lines[j].trim().length <= 45;
      let chainLen = 1, chainFirst = true;
      if (isoShort(i)) {
        let c0 = i, c1 = i;
        while (isoShort(c0 - 2)) c0 -= 2;
        while (isoShort(c1 + 2)) c1 += 2;
        chainLen = (c1 - c0) / 2 + 1; chainFirst = c0 === i;
      }
      const isCell = chainLen >= 3 && !(chainFirst && words.length >= 2);
      const looksTitle = isBlank(lines[i + 1]) && prevOk && !isCell && !/ = /.test(trimmed) && trimmed.length <= 60 && words.length <= 10 && noEnd && /^[A-ZÀ-Ý0-9«"]/.test(trimmed);
      if (opt.detectTitles !== false && (looksTitle || (isUpper && !isCell))) {
        units.push(withSp({ kind: 'h', text: trimmed, level: 2, paraStart: true }, lead0, trimmed.length));
        paraStart = true;
        continue;
      }
      const lead = /^ */.exec(line)[0].length;
      units.push(withSp({ kind: 'p', text: trimmed, level: lead >= 4 ? Math.min(3, Math.floor(lead / 4)) : 0, paraStart }, lead0, trimmed.length));
      paraStart = false;
    }
    if (!opt.keepBreaks) { // reflow : fusionne les lignes consécutives d'un même paragraphe
      const out = [];
      for (const u of units) {
        const p = out[out.length - 1];
        const tbl = (x) => opt.tables && opt.tables.length && tableMod.isTableToken(x.text) >= 0;
        if (u.kind === 'p' && p && p.kind === 'p' && !u.paraStart && !tbl(u) && !tbl(p)) {
          const off = p.text.length + 1;
          p.text += ' ' + u.text;
          if (u.spans) p.spans = (p.spans || []).concat(shiftSpans(u.spans, off));
        } else out.push(Object.assign({}, u));
      }
      return out;
    }
    return units;
  }

  /** Tokens attendus pour le contrôle d'intégrité (indépendant du moteur de placement). */
  function expectedTokens(text, opt) {
    const t = String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => {
      // tableau : ses mots, cellule par cellule (ligne par ligne), exactement comme la mise en page les écrit
      const ti = opt.tables && opt.tables.length ? tableMod.isTableToken(l) : -1;
      if (ti >= 0 && opt.tables[ti]) {
        return opt.tables[ti].rows.map((r) => r.map((c) => {
          let x = opt.markdown ? mdStrip(c) : c;
          if (opt.marks) x = parseMarks(x).text;
          return x;
        }).join(' ')).join(' ');
      }
      if (opt.markdown) {
        const m = MD_HEAD.exec(l);
        if (m) return opt.marks ? parseMarks(mdStrip(m[2])).text : mdStrip(m[2]);   // titre Markdown : le texte du titre reste intact
        l = mdStrip(l);
      }
      if (opt.marks) l = parseMarks(l).text;
      return l.replace(/^(\s*)[*+]\s+(?=\S)/, '$1');      // puce « * » / « + » : marqueur de liste, pas un mot
    }).join('\n');
    return t.split(/[\s\u00A0\u202F]+/).filter(Boolean);
  }

  // ---------------------------------------------------------------- atomes & grappes
  /** Transforme le texte d'une unité en grappes insécables d'atomes (mots synthétisés). */
  function makeClusters(textStr, ctx, spans) {
    // morceaux = suites maximales de non-blancs (équivalent à split(WS_SPLIT) sans vides), avec leur décalage dans le texte
    const pieces = [];
    const re = /[^ \t\f\v\r]+/g;
    for (let mm; (mm = re.exec(textStr));) pieces.push({ t: mm[0], off: mm.index });
    // annotations qui recouvrent un jeton (même objet pour tous les jetons d'une même annotation : sert à regrouper en passages)
    const marksOf = (off, len) => {
      if (!spans) return undefined;
      const r = spans.filter((sp) => sp.s < off + len && sp.e > off);
      return r.length ? r : undefined;
    };
    const groups = []; // [{toks:[{t, how, marks}]}] : un groupe = suite insécable de tokens, chacun conservé tel quel
    let pendingOpen = [];
    for (const { t: pc, off } of pieces) {
      if (OPEN_PUNCT.test(pc)) { pendingOpen.push({ t: pc, off, marks: marksOf(off, pc.length) }); continue; }
      const prev = groups[groups.length - 1];
      if (CLOSE_PUNCT.test(pc) && prev && !pendingOpen.length) { prev.toks.push({ t: pc, how: 'glue', off, marks: marksOf(off, pc.length) }); continue; }
      const g = { toks: [] };
      pendingOpen.forEach((o, i) => g.toks.push({ t: o.t, off: o.off, how: i === 0 ? 'first' : 'glue', marks: o.marks }));
      let cur = off;
      pc.split(/[\u00A0\u202F]+/).filter(Boolean).forEach((sub, i) => {
        const at = textStr.indexOf(sub, cur);
        cur = at + sub.length;
        g.toks.push({ t: sub, off: at, how: i > 0 ? 'nb' : pendingOpen.length ? 'glue' : 'first', marks: marksOf(at, sub.length) });
      });
      pendingOpen = [];
      groups.push(g);
    }
    if (pendingOpen.length) groups.push({ toks: pendingOpen.map((o, i) => ({ t: o.t, off: o.off, how: i === 0 ? 'first' : 'glue', marks: o.marks })) });
    return groups.map((g) => {
      const atoms = [];
      for (const tk of g.toks) {
        let o = tk.off;                                   // un jeton long peut être coupé en atomes consécutifs : on suit le décalage
        for (const a of ctx.makeAtoms(tk.t, tk.how)) {
          const m = tk.marks && tk.marks.filter((sp) => sp.s < o + a.tok.length && sp.e > o);
          if (m && m.length) { a.marks = m; a.mo = o; }
          o += a.tok.length;
          atoms.push(a);
        }
      }
      return atoms;
    }).flatMap((atoms) => {
      // morceaux d'une formule trop large : chacun est sa propre grappe (la ligne peut être coupée entre deux) ; ils héritent des annotations du premier
      const cls = [];
      for (const a of atoms) {
        const prev = cls.length ? cls[cls.length - 1].atoms : null;
        if (a.brk && prev) { const f = prev[prev.length - 1]; if (f.marks && !a.marks) { a.marks = f.marks; a.mo = f.mo; } cls.push({ atoms: [a] }); }
        else if (prev) prev.push(a);
        else cls.push({ atoms: [a] });
      }
      return cls;
    });
  }

  // ---------------------------------------------------------------- document
  /**
   * @param text  texte source
   * @param cfg   { paper, S, seed, paragraphMode, keepBreaks, markdown, underlineTitles, titleAlign,
   *                pages:'auto'|N, pageNumbers, header, cache }
   */
  function buildDocument(text, cfg) {
    const P = cfg.paper, S = cfg.S;
    const rng = prng.makeRng(cfg.seed + '/layout');
    const W = synth.createWriter(S, cfg.seed);
    const cache = cfg.cache || new Map();
    const sig = JSON.stringify(S) + '|' + cfg.seed;
    if (cache.sig !== sig) { cache.clear(); cache.sig = sig; }
    const xh1 = P.xh * S.size * S.sizeUser;
    const maxLine = P.w - P.left - P.right;
    const maxUnits = maxLine / xh1;
    const fallback = new Set();

    let wordIdx = 0, tBase = 0, nChars = 0, nWords = 0;
    function getWord(tok) {
      const key = wordIdx + '|' + tBase + '|' + tok;
      let w = cache.get(key);
      if (!w) { w = synth.synthWord(W, tok, wordIdx, tBase); cache.set(key, w); }
      wordIdx++; tBase += tok.length + 1; nChars += tok.length; nWords++;
      for (const f of w.fallbacks) fallback.add(f.ch);
      return w;
    }
    function getMathWords(idx) {
      const f = ex.table[idx];
      const maxW = maxUnits * (f.display ? 0.98 : 0.92);
      const key = 'm|' + idx + '|' + f.src + '|' + (f.display ? 'D' : 'I') + '|' + maxW.toFixed(2);
      let ws = cache.get(key);
      if (!ws) { ws = mathMod.synthMathRuns(W, f.src, idx, { display: f.display, maxW }); cache.set(key, ws); }
      nChars += f.src.length; nWords++; mathCount++; mathErrors += ws[0].errors ? 1 : 0;
      for (const w of ws) for (const fb of w.fallbacks) fallback.add(fb.ch);
      return ws;
    }
    /** token contenant des formules → atomes : texte avant / formule / texte après (collés : jamais d'espace entre eux).
     *  Une formule coupée en plusieurs morceaux (trop large pour la ligne) donne un atome par morceau : les suivants ont `tok` vide et `brk`
     *  (nouvelle grappe : la ligne peut y être coupée) ; l'intégrité du texte voit toujours la formule entière. */
    function mathAtoms(tok, how) {
      const out = [];
      for (const part of mathMod.splitToken(tok)) {
        const h = out.length ? 'cont' : how;
        if (part.text !== undefined) {
          for (const a of ctx.makeAtoms(part.text, h)) out.push(a);
        } else {
          const f = ex.table[part.math];
          if (!f) { for (const a of ctx.makeAtoms(part.tok, h)) out.push(a); continue; }
          const spRng = rng.fork('spm' + part.math);
          const ws = getMathWords(part.math);
          ws.forEach((w, k) => out.push({ word: w, tok: k === 0 ? part.tok : '', how: k === 0 ? h : 'cont', space: k === ws.length - 1 ? Math.max(0.62, 1 + spRng.tgauss(1.8) * 0.26) : 0.12, math: true, display: f.display && ws.length === 1, brk: k > 0 }));
        }
      }
      return out;
    }
    // ---- imperfections (cfg.imperfections 0–3) : mot raté puis barré avant le bon mot ; taches d'encre. Rien n'est ajouté au texte : le mot barré est un décor
    const impL = Math.max(0, Math.min(3, cfg.imperfections | 0));
    const impSeen = new Map();
    const IMP_RATE = [0, 0.012, 0.03, 0.06];
    /** Faute de frappe plausible : lettres échangées, lettre doublée, oubliée ou voisine (jamais le mot lui-même). */
    function typoOf(tok, R) {
      const L = Array.from(tok), n = L.length;
      const kind = Math.floor(R.range(0, 4));
      let out = L.slice();
      const i = 1 + Math.floor(R.range(0, n - 2));            // jamais la première ni la dernière lettre
      if (kind === 0 && L[i] !== L[i + 1]) { out[i] = L[i + 1]; out[i + 1] = L[i]; }
      else if (kind === 1) out.splice(i, 0, L[i]);
      else if (kind === 2) out.splice(i, 1);
      else { const near = { a: 'q', e: 'r', i: 'o', o: 'p', u: 'y', s: 'd', n: 'm', t: 'r', l: 'k', r: 't', c: 'v', d: 's' }[L[i].toLowerCase()]; out[i] = near || (L[i].toLowerCase() === 'z' ? 'x' : 'z'); }
      return out.join('');                                     // toujours différent du mot : chaque branche change au moins une lettre (échange de lettres identiques → substitution)
    }
    function struckAtom(tok, occ, how) {
      const R = rng.fork('imp/' + tok + '/' + occ);
      const typo = typoOf(tok, R);
      const key = 'imp|' + typo + '|' + occ;
      let w = cache.get(key);
      if (!w) {
        const base = synth.synthWord(W, typo, 'imp' + typo + occ, 9000 + occ);
        const mk = synth.synthMark(W, 'st', undefined, base.w, 'imp' + typo + occ);
        w = { text: '', w: base.w, strokes: base.strokes.concat(mk.strokes), fallbacks: base.fallbacks, nChars: 0, struck: true, typo };
        cache.set(key, w);
      }
      return { word: w, tok: '', how, space: 0.5, deco: true, imp: true };
    }
    const ctx = {
      /** crée 1+ atomes pour un token (découpe les tokens plus longs qu'une ligne, sans rien ajouter) */
      makeAtoms(tok, how) {
        if (ex.table.length && /[\uE000\uE002]/.test(tok)) return mathAtoms(tok, how);
        const nominal = synth.nominalWidth(W, tok);
        const out = [];
        if (nominal > maxUnits * 0.85) {
          const chars = Array.from(tok);
          let cur = '';
          for (const ch of chars) {
            if (cur && synth.nominalWidth(W, cur + ch) > maxUnits * 0.6) { out.push(cur); cur = ''; }
            cur += ch;
          }
          if (cur) out.push(cur);
        } else out.push(tok);
        const atoms = out.map((s, i) => {
          const spRng = rng.fork('sp' + wordIdx);
          return { word: getWord(s), tok: s, how: i > 0 ? 'cont' : how, space: Math.max(0.62, 1 + spRng.tgauss(1.8) * 0.26) };   // jamais un espace écrasé (« Weuse »)
        });
        // mot raté, barré, puis réécrit : décision liée au MOT et à son rang d'apparition (modifier le texte ailleurs ne déplace pas les ratures)
        if (impL > 0 && how === 'first' && atoms.length === 1 && /^[a-zà-ÿ]{4,18}$/i.test(tok)) {
          const occ = (impSeen.get(tok) || 0) + 1;
          impSeen.set(tok, occ);
          if (prng.cyrb128(cfg.seed + '/imp?/' + tok + '/' + occ)[0] / 4294967296 < IMP_RATE[impL]) {
            const first = atoms[0];
            first.how = 'nb';
            first.gap = 0.95;                                  // un vrai espace entre le mot barré et le bon mot
            return [struckAtom(tok, occ, how), first];
          }
        }
        return atoms;
      },
    };

    // 1) parse + atomes
    const opt = { markdown: !!cfg.markdown, keepBreaks: cfg.keepBreaks !== false, detectTitles: cfg.detectTitles, marks: !!cfg.marks };
    // formules : remplacées par des jetons opaques AVANT toute heuristique (Markdown, annotations, titres) : rien ne peut les altérer
    const ex = cfg.math && mathMod ? mathMod.extractMath(text) : { text, table: [] };
    const tx = cfg.tables && tableMod ? tableMod.extractTables(ex.text) : { text: ex.text, tables: [] };
    const srcText = tx.text;
    opt.tables = tx.tables;
    let mathCount = 0, mathErrors = 0;
    const units = parseUnits(srcText, opt);
    for (const u of units) {
      if (u.kind === 'gap') continue;
      const ti = u.kind === 'p' && opt.tables.length ? tableMod.isTableToken(u.text.trim()) : -1;
      if (ti >= 0 && opt.tables[ti]) {
        const nc = opt.tables[ti].align.length;
        u.tbl = ti;
        u.tcells = opt.tables[ti].rows.map((row, r) => row.map((cell, c) => {
          let t = opt.markdown ? mdStrip(cell) : cell, spans;
          if (opt.marks) { const pm = parseMarks(t); t = pm.text; spans = pm.spans; }
          const cls = makeClusters(t, ctx, spans);
          for (const cl of cls) for (const a of cl.atoms) a.tcell = ti + ':' + (r * nc + c);
          return cls;
        }));
        u.clusters = [];
        continue;
      }
      u.clusters = makeClusters(u.text, ctx, u.spans);
      if (u.kind === 'li') {
        const mk = ctx.makeAtoms(u.marker, 'first');
        if (u.markerDeco) mk.forEach((a) => { a.deco = true; });
        u.markerAtoms = mk;
      }
    }

    // 2) en-tête / numéros de page (mots séparés, hors texte source)
    const extraWords = (str) => {
      const arr = [];
      for (const piece of String(str).split(/\s+/).filter(Boolean)) arr.push(getWordExtra(piece));
      return arr;
    };
    let extraIdx = 0;
    function getWordExtra(tok) {
      const key = 'x' + (extraIdx) + '|' + tok;
      let w = cache.get(key);
      if (!w) { w = synth.synthWord(W, tok, 'x' + extraIdx, 100000 + extraIdx * 7); cache.set(key, w); }
      extraIdx++;
      return w;
    }

    // 3) passes de mise en page
    const mode = cfg.paragraphMode || 'indent';
    const doIndent = mode === 'indent' || mode === 'both';
    const doSkip = mode === 'skip' || mode === 'both';

    function pass(f) {
      const xh = xh1 * f;
      const sp = (u) => xh * S.wordGap; // base d'une espace (mm)
      let step = 1, leading = 0;
      const needed = xh * 3.05 * S.leading / S.density;
      if (P.rule) step = Math.max(1, Math.ceil(needed / P.rule.pitch - 0.3));
      else leading = xh * P.leading * S.leading / S.density;

      const pages = [];
      let st = null;
      const newPage = () => {
        const p = pages.length;
        const pg = { index: p, lines: [] };
        pages.push(pg);
        if (P.free) st = { page: pg, y: P.top + 2.1 * xh, rows: null };
        else {
          const rows = papersMod.ruledRows(P, p).filter((_, i) => i % step === 0);
          st = { page: pg, i: 0, rows };
        }
        return pg;
      };
      const remaining = () => (P.free ? Math.floor((P.h - P.bottom - st.y) / leading) + 1 : st.rows.length - st.i);
      const take = () => {
        if (P.free) { if (st.y > P.h - P.bottom) return null; const y = st.y; st.y += leading; return y; }
        if (st.i >= st.rows.length) return null; return st.rows[st.i++];
      };
      const atTop = () => (P.free ? Math.abs(st.y - (P.top + 2.1 * xh)) < 1e-6 : st.i === 0);
      const skip = (kind, key) => { // 'row' = ligne entière sautée ; 'small' = espace de paragraphe (aléa indexé sur l'unité)
        if (atTop()) return;
        const r = rng.fork('skip' + key);
        if (P.free) st.y += kind === 'row' ? leading * (0.9 + r.range(0, 0.45)) : leading * r.range(0.15, 0.5);
        else if (kind === 'row') st.i += 1;
      };
      const ensure = () => {
        let y = st && take();
        while (y === null || y === undefined) { newPage(); y = take(); }
        return y;
      };
      newPage();

      const limitFromPage = () => P.w - P.right;
      let prevKind = null;
      for (let ui = 0; ui < units.length; ui++) {
        const u = units[ui];
        if (u.kind === 'gap') {
          if (doSkip) for (let g = 0; g < Math.min(u.n, 2); g++) skip('row', ui + '_' + g);
          else if (P.free) skip('small', ui); // réglé sans saut : l'alinéa suffit
          prevKind = 'gap';
          continue;
        }
        const isHead = u.kind === 'h';
        const scU = xh * (isHead ? (u.level === 1 ? 1.2 : 1.12) : 1);
        if (isHead && prevKind !== null && !(prevKind === 'gap' && doSkip) && !atTop()) skip('row', 'h' + ui);
        if (isHead && remaining() < 4) newPage();   // titre + ligne laissée + au moins 2 lignes de texte : jamais de titre orphelin en bas de page
        // amorce de liste (« Information to collect: ») : jamais seule en bas de page, sa liste sur la suivante
        // (aussi une question suivie d'une ligne vide puis d'une liste : « Why involve them? »)
        const leadIn = u.kind === 'p' && (/:\s*$/.test(u.text) || (/\?\s*$/.test(u.text) && units[ui + 1] && units[ui + 1].kind === 'gap'));
        if (leadIn && !atTop()) {
          let nj = ui + 1;
          while (nj < units.length && units[nj].kind === 'gap') nj++;
          if (nj < units.length && remaining() < (doSkip ? 4 : 3)) newPage();
        }

        // formule isolée « $$…$$ » : ligne centrée, réserve autant de lignes que sa hauteur l'exige (une fraction chevauche volontiers deux lignes)
        const dm = u.kind === 'p' && u.clusters.length === 1 && u.clusters[0].atoms.length === 1 && u.clusters[0].atoms[0].math && u.clusters[0].atoms[0].display ? u.clusters[0].atoms[0] : null;
        if (dm) {
          const lineH = P.rule ? step * P.rule.pitch : leading;
          const rows = Math.max(1, Math.min(4, Math.ceil(((dm.word.asc + dm.word.desc) * scU) / lineH - 0.3)));       // scU : mm par hauteur de x
          let yy = null;
          for (let r = 0; r < rows; r++) yy = ensure();
          const pg = pages[pages.length - 1];
          const wmm = dm.word.w * scU;
          const ln = { y: yy, items: [{ atom: dm, dx: 0, sc: scU }], x: 0, head: false, sc: scU, kind: 'm', page: pg.index };
          ln.x0 = P.left + Math.max(0, (P.w - P.left - P.right - wmm) / 2);
          ln.cursor = wmm; ln.w = wmm; ln.limit = limitFromPage(); ln.hasWord = true;
          pg.lines.push(ln);
          prevKind = 'm';
          continue;
        }
        // tableau : colonnes ajustées au contenu, texte de chaque cellule renvoyé à la ligne, une ligne de papier par ligne de texte ; la grille est tracée à la finalisation
        if (u.tbl !== undefined) {
          const tb = opt.tables[u.tbl], ncol = tb.align.length, avail = P.w - P.left - P.right, padX = 0.9 * scU, spw = sp();
          const lineH = P.rule ? step * P.rule.pitch : leading, per = Math.max(1, Math.ceil((3.3 * scU) / lineH - 0.1));      // lignes de papier par ligne de cellule : la grille ne doit pas écraser le texte
          const clW = (cl, k) => {                                   // largeur d'une grappe (mm) à l'échelle k, et décalage de chaque atome
            let w = 0; const offs = [];
            cl.atoms.forEach((a, ai) => { if (ai > 0) w += (a.gap !== undefined ? spw * a.gap : a.how === 'cont' ? 0 : a.how === 'glue' ? spw * 0.28 : spw * 0.5) * k; offs.push(w); w += a.word.w * scU * k; });
            return { w, offs };
          };
          const nat = new Array(ncol).fill(0), minw = new Array(ncol).fill(0);
          u.tcells.forEach((row) => row.forEach((cls, j) => {
            let w = 0, widest = 0;
            cls.forEach((cl, k) => { const cw = clW(cl, 1).w; w += cw + (k ? spw * 0.9 : 0); widest = Math.max(widest, cw); });
            nat[j] = Math.max(nat[j], w); minw[j] = Math.max(minw[j], widest);
          }));
          const sum = (a) => a.reduce((x, y) => x + y, 0), minCol = 4 * scU;
          const natW = nat.map((w) => Math.max(minCol, w + 2 * padX)), minW = minw.map((w) => Math.max(minCol, w + 2 * padX));
          let colW;
          if (sum(natW) <= avail) colW = natW;
          else if (sum(minW) >= avail) colW = minW.map((w) => (w * avail) / sum(minW));
          else { const extra = avail - sum(minW), want = sum(natW) - sum(minW); colW = minW.map((w, j) => w + (extra * (natW[j] - minW[j])) / want); }
          const kCol = colW.map((w, j) => (minw[j] > 0 ? Math.max(0.55, Math.min(1, (w - 2 * padX) / minw[j])) : 1));   // mot plus large que sa cellule : écrit plus petit
          const colX = [P.left]; colW.forEach((w) => colX.push(colX[colX.length - 1] + w));
          u.tcells.forEach((row, r) => {
            // renvoi à la ligne dans chaque cellule
            const cells = row.map((cls, j) => {
              const k = kCol[j], room = colW[j] - 2 * padX, lines = [];
              let cur = null;
              for (const cl of cls) {
                const { w, offs } = clW(cl, k);
                if (!cur || (cur.items.length && cur.end + spw * 0.9 * k + w > room)) { cur = { items: [], end: 0 }; lines.push(cur); }
                const x0 = cur.items.length ? cur.end + spw * 0.9 * k : 0;
                cl.atoms.forEach((a, ai) => cur.items.push({ atom: a, dx: x0 + offs[ai], sc: scU * k }));
                cur.end = x0 + w;
              }
              return { lines, k };
            });
            const need = Math.max(1, ...cells.map((c) => c.lines.length));
            if (!atTop() && remaining() < need * per) newPage();
            const ys = [];
            for (let l = 0; l < need; l++) { let y = null; for (let q = 0; q < per; q++) y = ensure(); ys.push(y); }
            const pg = pages[pages.length - 1];
            let rec = pg.tbs && pg.tbs[pg.tbs.length - 1];
            if (!rec || rec.id !== u.tbl) { rec = { id: u.tbl, colX, rows: [], header: tb.header, first: r === 0 }; (pg.tbs = pg.tbs || []).push(rec); }
            rec.rows.push({ yTop: ys[0] - (per - 0.25) * lineH, yBot: ys[need - 1] + 0.28 * lineH, hdr: tb.header && r === 0 });
            cells.forEach((c, j) => c.lines.forEach((ln, l) => {
              const x0 = colX[j] + (tb.align[j] === 'r' ? colW[j] - padX - ln.end : tb.align[j] === 'c' ? (colW[j] - ln.end) / 2 : padX);
              pg.lines.push({ y: ys[l], items: ln.items, x: 0, head: false, sc: scU * c.k, kind: 't', page: pg.index, x0, cursor: ln.end, w: ln.end, limit: colX[j + 1], hasWord: true });
            }));
          });
          prevKind = 't';
          continue;
        }
        const leftBase = P.left + (u.kind === 'li' ? 6 * u.level : u.kind === 'p' ? 4 * u.level : 0);
        let hang = 0;
        const clusters = u.clusters.slice();
        let marker = null;
        if (u.kind === 'li') {
          marker = u.markerAtoms;
          hang = marker.reduce((a, m) => a + m.word.w * scU, 0) + sp() * 0.9;
        }
        const firstIndent = (u.kind === 'p' && u.paraStart && doIndent) ? P.indent * S.indent : 0;

        let line = null;
        let first = true;
        const limitFor = () => P.w - P.right;
        const startLine = () => {
          const y = ensure();
          const pg = pages[pages.length - 1];
          const ln = { y, items: [], x: 0, head: isHead, sc: scU, kind: u.kind, page: pg.index };
          pg.lines.push(ln);
          const ind = first ? (u.kind === 'li' ? 0 : firstIndent) : 0;
          ln.x0 = leftBase + ind + (first ? 0 : hang);
          ln.cursor = 0;
          if (first && marker) {
            for (const m of marker) { ln.items.push({ atom: m, dx: ln.cursor, sc: scU }); ln.cursor += m.word.w * scU; }
            ln.cursor = hang;
          }
          ln.limit = limitFor();
          ln.hasWord = false;
          first = false;
          return ln;
        };
        for (const cl of clusters) {
          // largeur de la grappe (mm)
          let wcl = 0;
          const offs = [];
          for (let ai = 0; ai < cl.atoms.length; ai++) {
            const a = cl.atoms[ai];
            if (ai > 0) wcl += a.gap !== undefined ? sp() * a.gap : a.how === 'cont' ? 0 : a.how === 'glue' ? sp() * 0.28 : sp() * 0.5;
            offs.push(wcl);
            wcl += a.word.w * scU;
          }
          if (!line) line = startLine();
          let over = line.x0 + line.cursor + wcl - line.limit;
          if (over > xh * 0.45 && line.hasWord) { line = startLine(); }
          for (let ai = 0; ai < cl.atoms.length; ai++) {
            line.items.push({ atom: cl.atoms[ai], dx: line.cursor + offs[ai], sc: scU });
          }
          line.w = line.cursor + wcl;
          line.cursor += wcl + sp() * cl.atoms[cl.atoms.length - 1].space;
          line.hasWord = true;
        }
        prevKind = u.kind;
        // après un titre : on laisse une ligne (papier réglé) ou un petit blanc (papier libre)
        if (isHead) { const nx = units[ui + 1]; if (nx && nx.kind !== 'gap') skip('row', 'ah' + ui); }
      }
      return { pages, xh, step, leading };
    }

    // 4) « tenir en N pages »
    let f = 1, overflow = false, fitNote = '';
    const target = cfg.pages === 'auto' || !cfg.pages ? null : Math.max(1, parseInt(cfg.pages, 10));
    let res;
    if (target) {
      const n = (ff) => pass(ff).pages.length;
      const p1 = n(1);
      if (p1 > target) {
        const lo = 0.6;
        if (n(lo) > target) { f = lo; overflow = true; }
        else { let a = lo, b = 1; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (n(m) <= target) a = m; else b = m; } f = a; }
      } else {
        const hi = 1.45;
        if (n(hi) <= target) f = hi;
        else { let a = 1, b = hi; for (let i = 0; i < 12; i++) { const m = (a + b) / 2; if (n(m) <= target) a = m; else b = m; } f = a; }
      }
    }
    res = pass(f);
    if (target && res.pages.length > target) overflow = true;

    // 5) finalisation : pente, courbure, bruit → items en mm
    const pageCount = res.pages.length;
    const pagesOut = [];
    const fr = rng.fork('fin');
    for (const pg of res.pages) {
      const items = [], decor = [], hl = [];
      const pr = fr.fork('p' + pg.index);
      const bias = P.free ? pr.tgauss() * 0.7 : pr.tgauss() * 0.12; // dérive de pente de la page (deg)
      pg.lines.forEach((ln, li) => {
        const R = pr.fork('l' + li);
        const slopeSd = S.lineSlope * (P.free ? 1.2 : 0.3);
        const a = (bias + R.tgauss() * slopeSd) * Math.PI / 180;
        const bow = P.free ? R.tgauss() * 0.5 : R.tgauss() * 0.1;
        const yB = ln.y + R.tgauss() * S.lineJit * (P.free ? 1 : 0.45);
        let x0 = ln.x0 + R.tgauss() * (ln.kind === 't' ? 0.35 : 1.3);
        if (ln.head && cfg.titleAlign === 'center') x0 += Math.max(0, (P.w - P.right - P.left - (ln.w || 0)) / 2);
        else if ((cfg.align === 'center' || cfg.align === 'right') && (ln.kind === 'p' || ln.kind === 'h')) {      // alignement du texte : titres et paragraphes (listes, formules et tableaux gardent leur place)
          const room = Math.max(0, (P.w - P.right) - (x0 + (ln.w || 0)));
          x0 += cfg.align === 'center' ? room / 2 : room;
        }
        const total = Math.max(1, ln.cursor);
        const ca = Math.cos(a), sa = Math.sin(a);
        let firstX = null, lastEnd = 0;
        for (const it of ln.items) {
          const w = it.atom.word;
          const t = it.dx / total;
          const dy = R.tgauss() * S.baseVar * it.sc * 0.7;
          const x = x0 + it.dx * ca;
          const y = yB - it.dx * sa - bow * 4 * t * (1 - t) + dy;
          items.push({ word: w, tok: it.atom.tok, deco: !!it.atom.deco, cont: it.atom.how === 'cont', x, y, ang: a + R.tgauss() * 0.004, sc: it.sc, penMul: ln.head ? 1.08 : 1, line: li, tcell: it.atom.tcell });
          if (firstX === null) firstX = it.dx;
          lastEnd = it.dx + w.w * it.sc;
        }
        if (ln.head && cfg.underlineTitles !== false && ln.items.length) {
          const wU = (lastEnd - firstX) / ln.sc;
          const uw = synth.synthUnderline(W, wU, pg.index + '_' + li);
          decor.push({ word: uw, tok: '', x: x0 + firstX * ca, y: yB - firstX * sa, ang: a, sc: ln.sc, penMul: 1.0, decor: 1 });
        }
        // annotations : un passage = suite d'éléments consécutifs de la ligne recouverts par la MÊME annotation
        if (cfg.marks) {
          const runs = new Map();
          ln.items.forEach((it, k) => {
            if (it.atom.deco || !it.atom.marks) return;
            for (const sp of it.atom.marks) {
              const r = runs.get(sp);
              if (!r) runs.set(sp, { sp, i0: k, i1: k });
              else if (k > r.i1) r.i1 = k;
            }
          });
          for (const r of runs.values()) {
            const it0 = ln.items[r.i0], it1 = ln.items[r.i1];
            // L'unité de mesure est l'atome (mot + ponctuation collée). Surligneur, souligné et barré s'arrêtent exactement au marquage :
            // « ==mot==, » ne surligne pas la virgule. On rogne au prorata de la largeur nominale des caractères situés hors du marquage
            // (début : « (==mot==) »). Cadre et cercle, eux, gardent l'atome entier : un point ou une virgule collés tombent dans leur
            // marge, au lieu d'être coupés par le trait.
            const trims = r.sp.type === 'hl' || r.sp.type === 'ul' || r.sp.type === 'st';
            const a0 = it0.atom, a1 = it1.atom;
            const share = (a, from, to) => {                       // part de la largeur de l'atome occupée par tok[from, to)
              if (to <= from) return 0;
              const whole = synth.nominalWidth(W, a.tok);
              return whole > 0 ? Math.min(0.4, synth.nominalWidth(W, a.tok.slice(from, to)) / whole) : 0;
            };
            const lead = !trims || a0.mo === undefined ? 0 : share(a0, 0, Math.min(a0.tok.length - 1, r.sp.s - a0.mo));
            const outAfter = !trims || a1.mo === undefined ? 0 : a1.mo + a1.tok.length - r.sp.e;      // caractères de l'atome situés après la fin du marquage
            const tail = outAfter > 0 ? share(a1, Math.max(1, a1.tok.length - outAfter), a1.tok.length) : 0;
            const dx0 = it0.dx + lead * a0.word.w * it0.sc;
            const dx1 = it1.dx + (1 - tail) * a1.word.w * it1.sc, sc = it0.sc;
            const t0 = dx0 / total;
            const xs = x0 + dx0 * ca, ys = yB - dx0 * sa - bow * 4 * t0 * (1 - t0);
            if (r.sp.type === 'hl') hl.push({ color: r.sp.arg || 'yellow', x: xs, y: ys, w: dx1 - dx0, ang: a, xh: sc });
            else decor.push({ word: synth.synthMark(W, r.sp.type, r.sp.arg, (dx1 - dx0) / sc, pg.index + '_' + li + '_' + r.i0), tok: '', x: xs, y: ys, ang: a, sc, penMul: 1, decor: 1 });
          }
        }
      });
      // taches d'encre : petites gouttes irrégulières près d'un mot (quelques-unes par page selon le niveau)
      if (items.length) {                                       // (niveau 0 : l'espérance est nulle, rien n'est ajouté)
        const BR = pr.fork('blots');
        const expect = [0, 0.5, 1.3, 2.6][impL];
        let nb = Math.floor(expect) + (BR.chance(expect - Math.floor(expect)) ? 1 : 0);
        while (nb-- > 0) {
          const it = items[Math.floor(BR.range(0, items.length))];
          if (!it || it.deco || it.word.w <= 0) continue;
          const bx = it.x + BR.range(0.1, 0.9) * it.word.w * it.sc, by = it.y + BR.range(0.6, 1.5) * it.sc;                 // sous la ligne d'écriture : la goutte tombe entre deux lignes
          const st = [];
          const nd = 1 + Math.floor(BR.range(0, 3));
          for (let d = 0; d < nd; d++) st.push({ pts: new Float32Array([BR.tgauss() * 0.25, BR.tgauss() * 0.25, 1]), cont: false, dot: true, late: true, dotR: BR.range(1.8, 4.2), press: 1 });
          decor.push({ word: { text: '', w: 0, strokes: st, fallbacks: [], nChars: 0, blot: true }, tok: '', x: bx, y: by, ang: 0, sc: it.sc, penMul: 1, decor: 1 });
        }
      }
      // grilles de tableaux : traits à main levée (débordements aux angles), double trait sous la ligne d'en-tête
      (pg.tbs || []).forEach((rec, ti) => {
        const R = pr.fork('tb' + rec.id + '_' + ti), sc = res.xh;
        const x0 = rec.colX[0], x1 = rec.colX[rec.colX.length - 1], top = rec.rows[0].yTop, bot = rec.rows[rec.rows.length - 1].yBot;
        const ys = [top];
        for (let k = 0; k + 1 < rec.rows.length; k++) ys.push((rec.rows[k].yBot + rec.rows[k + 1].yTop) / 2);
        ys.push(bot);
        const key = pg.index + '_' + rec.id + '_' + ti;
        ys.forEach((y, k) => {
          decor.push({ word: tableMod.synthLine(W, (x1 - x0) / sc, key + 'h' + k), tok: '', x: x0, y: y + R.tgauss() * 0.15, ang: R.tgauss() * 0.003, sc, penMul: 1, decor: 1 });
          if (rec.header && rec.first && k === 1 && rec.rows[0].hdr) decor.push({ word: tableMod.synthLine(W, (x1 - x0) / sc, key + 'H'), tok: '', x: x0, y: y + 0.9 + R.tgauss() * 0.1, ang: R.tgauss() * 0.003, sc, penMul: 1, decor: 1 });
        });
        rec.colX.forEach((x, k) => decor.push({ word: tableMod.synthLine(W, (bot - top) / sc, key + 'v' + k), tok: '', x: x + R.tgauss() * 0.15, y: top, ang: Math.PI / 2 * -1 + R.tgauss() * 0.003, sc, penMul: 1, decor: 1 }));
      });
      // numéro de page
      if (cfg.pageNumbers) {
        const label = pageCount > 1 ? (pg.index + 1) + '/' + pageCount : String(pg.index + 1);
        const ww = extraWords(label);
        let x = P.w / 2 - 3, y = P.h - 7;
        if (P.id === 'exam') { x = P.w - 30; y = P.h - 8; }
        for (const w of ww) { decor.push({ word: w, tok: '', x: x + pr.tgauss() * 0.8, y: y + pr.tgauss() * 0.4, ang: pr.tgauss() * 0.02, sc: res.xh * 0.95, penMul: 1, decor: 1 }); x += w.w * res.xh; }
      }
      // en-tête d'examen (valeurs saisies par l'utilisateur)
      if (P.header && pg.index === 0 && cfg.header) {
        for (const fld of papersMod.headerFields || []) {
          const v = cfg.header[fld.key];
          if (!v) continue;
          const parts = String(v).split(/\s+/).filter(Boolean);
          let x = fld.x;
          for (const part of parts) {
            const w = getWordExtra(part);
            if (x + w.w * res.xh > fld.x + fld.w + 4) break;
            decor.push({ word: w, tok: '', x: x + pr.tgauss() * 0.5, y: fld.y - 1 + pr.tgauss() * 0.4, ang: pr.tgauss() * 0.012, sc: res.xh * 1.02, penMul: 1, decor: 1 });
            x += w.w * res.xh * 1 + res.xh * S.wordGap;
          }
        }
      }
      const pageOut = { index: pg.index, items, decor, lineCount: pg.lines.length };
      if (hl.length) pageOut.hl = hl;                       // bandes de surlignage (absent sans annotation)
      pagesOut.push(pageOut);
    }

    // 6) intégrité : texte reconstruit à partir des mots PLACÉS vs texte source
    const got = [];
    const tcells = new Map();                                 // tableaux : mots regroupés par cellule (ordre de lecture : ligne par ligne, cellule par cellule)
    for (const pg of pagesOut) for (const it of pg.items) {
      if (!it.tcell || it.deco) continue;                     // le mot raté puis barré (imperfections) est un décor : jamais un mot du texte
      let arr = tcells.get(it.tcell);
      if (!arr) tcells.set(it.tcell, (arr = []));
      if (it.cont && arr.length) arr[arr.length - 1] += it.tok; else arr.push(it.tok);
    }
    const doneTables = new Set();
    for (const pg of pagesOut) for (const it of pg.items) {
      if (it.deco) continue;                                  // puce tracée à la place d'un « * » : pas un mot du texte
      if (it.tcell) {
        const t = it.tcell.split(':')[0];
        if (!doneTables.has(t)) {
          doneTables.add(t);
          const keys = Array.from(tcells.keys()).filter((k) => k.split(':')[0] === t).sort((a, b) => Number(a.split(':')[1]) - Number(b.split(':')[1]));
          for (const k of keys) for (const tk of tcells.get(k)) got.push(tk);
        }
        continue;
      }
      if (it.cont && got.length) got[got.length - 1] += it.tok; else got.push(it.tok);
    }
    const exp = expectedTokens(srcText, opt);
    let ok = exp.length === got.length, firstDiff = -1;
    for (let i = 0; i < Math.max(exp.length, got.length); i++) {
      if (exp[i] !== got[i]) { ok = false; firstDiff = i; break; }
    }
    return {
      paper: P, S, xh: res.xh, fit: f, step: res.step, overflow,
      pages: pagesOut,
      stats: { words: nWords, chars: nChars, pages: pagesOut.length, lines: pagesOut.reduce((a, p) => a + p.lineCount, 0), tokens: exp.length },
      tables: tx.tables.length ? { count: tx.tables.length } : undefined,
      math: ex.table.length ? { formulas: mathCount, errors: mathErrors } : undefined,      // formules dessinées ; `errors` : formules dont une commande était inconnue ou mal formée (écrites au mieux)
      fallback: Array.from(fallback),
      integrity: { ok, expected: exp.length, got: got.length, firstDiff, expectedTok: ex.table.length && exp[firstDiff] !== undefined ? mathMod.unextract(exp[firstDiff], ex.table) : exp[firstDiff], gotTok: ex.table.length && got[firstDiff] !== undefined ? mathMod.unextract(got[firstDiff], ex.table) : got[firstDiff] },
      cache,
    };
  }

  HW.layout = { buildDocument, parseUnits, expectedTokens, mdStrip, parseMarks, listMarks };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.layout;
})(typeof window !== 'undefined' ? window : globalThis);
