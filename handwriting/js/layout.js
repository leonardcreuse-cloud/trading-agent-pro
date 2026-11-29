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

  /** Découpe le texte en unités : { kind:'p'|'h'|'li'|'gap', text, level, marker, paraStart } */
  function parseUnits(text, opt) {
    const lines = String(text).replace(/\r\n?/g, '\n').replace(/\t/g, '    ').split('\n');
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
      let m;
      if (opt.markdown && (m = MD_HEAD.exec(line))) {
        units.push({ kind: 'h', text: mdStrip(m[2]), level: m[1].length, paraStart: true });
        paraStart = true;
        continue;
      }
      if (opt.markdown) line = mdStrip(line);
      // « 1. Introduction » isolé entre deux blancs = titre de section (et non un élément de liste)
      const tl = line.trim();
      if (opt.detectTitles !== false && isBlank(lines[i - 1]) && isBlank(lines[i + 1]) && NUM_TITLE.test(tl) && tl.length <= 70 && tl.split(/\s+/).length <= 10 && !/[.,;…!?]$/.test(tl)) {
        units.push({ kind: 'h', text: tl, level: 2, paraStart: true });
        paraStart = true;
        continue;
      }
      // puces « * » et « + » : marqueurs de liste, tracés comme une puce manuscrite (ce ne sont pas des mots du texte)
      const bm = BULLET_RE.exec(line);
      if (bm) {
        const level = Math.min(3, Math.floor(bm[1].length / 2));
        units.push({ kind: 'li', marker: level === 0 ? '\u2022' : '\u2013', markerDeco: true, text: bm[3], level, paraStart: true });
        paraStart = false;
        continue;
      }
      const lm = LIST_RE.exec(line);
      if (lm) {
        units.push({ kind: 'li', marker: lm[2], text: lm[3], level: Math.min(3, Math.floor(lm[1].length / 2)), paraStart: true });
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
        units.push({ kind: 'h', text: trimmed, level: 2, paraStart: true });
        paraStart = true;
        continue;
      }
      const lead = /^ */.exec(line)[0].length;
      units.push({ kind: 'p', text: trimmed, level: lead >= 4 ? Math.min(3, Math.floor(lead / 4)) : 0, paraStart });
      paraStart = false;
    }
    if (!opt.keepBreaks) { // reflow : fusionne les lignes consécutives d'un même paragraphe
      const out = [];
      for (const u of units) {
        const p = out[out.length - 1];
        if (u.kind === 'p' && p && p.kind === 'p' && !u.paraStart) p.text += ' ' + u.text;
        else out.push(Object.assign({}, u));
      }
      return out;
    }
    return units;
  }

  /** Tokens attendus pour le contrôle d'intégrité (indépendant du moteur de placement). */
  function expectedTokens(text, opt) {
    const t = String(text).replace(/\r\n?/g, '\n').split('\n').map((l) => {
      if (opt.markdown) {
        const m = MD_HEAD.exec(l);
        if (m) return mdStrip(m[2]);                      // titre Markdown : le texte du titre reste intact
        l = mdStrip(l);
      }
      return l.replace(/^(\s*)[*+]\s+(?=\S)/, '$1');      // puce « * » / « + » : marqueur de liste, pas un mot
    }).join('\n');
    return t.split(/[\s\u00A0\u202F]+/).filter(Boolean);
  }

  // ---------------------------------------------------------------- atomes & grappes
  /** Transforme le texte d'une unité en grappes insécables d'atomes (mots synthétisés). */
  function makeClusters(textStr, ctx) {
    const pieces = textStr.split(WS_SPLIT).filter(Boolean);
    const groups = []; // [{toks:[{t, how}]}] : un groupe = suite insécable de tokens, chacun conservé tel quel
    let pendingOpen = [];
    for (const pc of pieces) {
      if (OPEN_PUNCT.test(pc)) { pendingOpen.push(pc); continue; }
      const prev = groups[groups.length - 1];
      if (CLOSE_PUNCT.test(pc) && prev && !pendingOpen.length) { prev.toks.push({ t: pc, how: 'glue' }); continue; }
      const g = { toks: [] };
      pendingOpen.forEach((o, i) => g.toks.push({ t: o, how: i === 0 ? 'first' : 'glue' }));
      pc.split(/[\u00A0\u202F]+/).filter(Boolean).forEach((sub, i) => {
        g.toks.push({ t: sub, how: i > 0 ? 'nb' : pendingOpen.length ? 'glue' : 'first' });
      });
      pendingOpen = [];
      groups.push(g);
    }
    if (pendingOpen.length) groups.push({ toks: pendingOpen.map((o, i) => ({ t: o, how: i === 0 ? 'first' : 'glue' })) });
    return groups.map((g) => {
      const atoms = [];
      for (const tk of g.toks) for (const a of ctx.makeAtoms(tk.t, tk.how)) atoms.push(a);
      return { atoms };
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
    const ctx = {
      /** crée 1+ atomes pour un token (découpe les tokens plus longs qu'une ligne, sans rien ajouter) */
      makeAtoms(tok, how) {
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
        return out.map((s, i) => {
          const spRng = rng.fork('sp' + wordIdx);
          return { word: getWord(s), tok: s, how: i > 0 ? 'cont' : how, space: Math.max(0.62, 1 + spRng.tgauss(1.8) * 0.26) };   // jamais un espace écrasé (« Weuse »)
        });
      },
    };

    // 1) parse + atomes
    const opt = { markdown: !!cfg.markdown, keepBreaks: cfg.keepBreaks !== false, detectTitles: cfg.detectTitles };
    const units = parseUnits(text, opt);
    for (const u of units) {
      if (u.kind === 'gap') continue;
      u.clusters = makeClusters(u.text, ctx);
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
            if (ai > 0) wcl += a.how === 'cont' ? 0 : a.how === 'glue' ? sp() * 0.28 : sp() * 0.5;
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
      const items = [], decor = [];
      const pr = fr.fork('p' + pg.index);
      const bias = P.free ? pr.tgauss() * 0.7 : pr.tgauss() * 0.12; // dérive de pente de la page (deg)
      pg.lines.forEach((ln, li) => {
        const R = pr.fork('l' + li);
        const slopeSd = S.lineSlope * (P.free ? 1.2 : 0.3);
        const a = (bias + R.tgauss() * slopeSd) * Math.PI / 180;
        const bow = P.free ? R.tgauss() * 0.5 : R.tgauss() * 0.1;
        const yB = ln.y + R.tgauss() * S.lineJit * (P.free ? 1 : 0.45);
        let x0 = ln.x0 + R.tgauss() * 1.3;
        if (ln.head && cfg.titleAlign === 'center') x0 += Math.max(0, (P.w - P.right - P.left - (ln.w || 0)) / 2);
        const total = Math.max(1, ln.cursor);
        const ca = Math.cos(a), sa = Math.sin(a);
        let firstX = null, lastEnd = 0;
        for (const it of ln.items) {
          const w = it.atom.word;
          const t = it.dx / total;
          const dy = R.tgauss() * S.baseVar * it.sc * 0.7;
          const x = x0 + it.dx * ca;
          const y = yB - it.dx * sa - bow * 4 * t * (1 - t) + dy;
          items.push({ word: w, tok: it.atom.tok, deco: !!it.atom.deco, cont: it.atom.how === 'cont', x, y, ang: a + R.tgauss() * 0.004, sc: it.sc, penMul: ln.head ? 1.08 : 1, line: li });
          if (firstX === null) firstX = it.dx;
          lastEnd = it.dx + w.w * it.sc;
        }
        if (ln.head && cfg.underlineTitles !== false && ln.items.length) {
          const wU = (lastEnd - firstX) / ln.sc;
          const uw = synth.synthUnderline(W, wU, pg.index + '_' + li);
          decor.push({ word: uw, tok: '', x: x0 + firstX * ca, y: yB - firstX * sa, ang: a, sc: ln.sc, penMul: 1.0, decor: 1 });
        }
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
      pagesOut.push({ index: pg.index, items, decor, lineCount: pg.lines.length });
    }

    // 6) intégrité : texte reconstruit à partir des mots PLACÉS vs texte source
    const got = [];
    for (const pg of pagesOut) for (const it of pg.items) {
      if (it.deco) continue;                                  // puce tracée à la place d'un « * » : pas un mot du texte
      if (it.cont && got.length) got[got.length - 1] += it.tok; else got.push(it.tok);
    }
    const exp = expectedTokens(text, opt);
    let ok = exp.length === got.length, firstDiff = -1;
    for (let i = 0; i < Math.max(exp.length, got.length); i++) {
      if (exp[i] !== got[i]) { ok = false; firstDiff = i; break; }
    }
    return {
      paper: P, S, xh: res.xh, fit: f, step: res.step, overflow,
      pages: pagesOut,
      stats: { words: nWords, chars: nChars, pages: pagesOut.length, lines: pagesOut.reduce((a, p) => a + p.lineCount, 0), tokens: exp.length },
      fallback: Array.from(fallback),
      integrity: { ok, expected: exp.length, got: got.length, firstDiff, expectedTok: exp[firstDiff], gotTok: got[firstDiff] },
      cache,
    };
  }

  HW.layout = { buildDocument, parseUnits, expectedTokens, mdStrip };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.layout;
})(typeof window !== 'undefined' ? window : globalThis);
