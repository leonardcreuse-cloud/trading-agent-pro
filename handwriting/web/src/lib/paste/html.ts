/**
 * Collage intelligent : convertit le HTML du presse-papiers (ChatGPT, Word, pages web…) en TEXTE balisé pour l'Atelier.
 *
 *   titres h1–h6 → « # … »        listes → « - … » / « 1. … » (imbriquées : 2 espaces par niveau)   tableaux → lignes « | a | b | »
 *   <mark> → ==…==   <u> → ++…++   <s>/<del> → ~~…~~   (seulement si l'offre les permet : sinon le texte reste simple)
 *   formules (KaTeX, MathJax) → $…$ / $$…$$ à partir du LaTeX source (le moteur les dessinera plus tard ; d'ici là elles restent du texte : rien n'est perdu)
 *   gras / italique : retirés (le moteur écrit au même stylo) ; liens : seul le texte est gardé.
 *
 * Sécurité : aucun DOM n'est construit et aucun HTML n'est jamais réinséré. Un petit analyseur lexical ne produit que du TEXTE ;
 * scripts, styles, commentaires (dont les balises conditionnelles de Word) et contenus décoratifs sont ignorés. Compteurs et liste de
 * morceaux gardent chaque étape en temps linéaire, même sur un HTML hostile (imbrication profonde, balises fermantes orphelines).
 */

export interface PasteMarks { hl: boolean; ul: boolean; st: boolean }
export interface PasteResult { text: string; /** vrai si le texte contient des titres (il faut alors activer le mode Markdown) */ markdown: boolean }

/** Au-delà, on laisse le navigateur coller le texte brut (protège contre un collage démesuré). */
export const MAX_PASTE_HTML = 2_000_000;

const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00A0', hellip: '…', mdash: '—', ndash: '–', laquo: '«', raquo: '»',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', bull: '•', middot: '·', euro: '€', copy: '©', reg: '®', deg: '°', times: '×', divide: '÷', minus: '−', le: '≤', ge: '≥', ne: '≠',
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] === '#') {
      const cp = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff) && cp !== 0xfffe && cp !== 0xffff ? String.fromCodePoint(cp) : m;
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

const SKIP = new Set(['script', 'style', 'head', 'title', 'template', 'noscript', 'svg', 'iframe', 'object', 'embed', 'canvas', 'button', 'select', 'textarea', 'img']);
const VOID = new Set(['br', 'hr', 'img', 'input', 'meta', 'link', 'col', 'wbr', 'area', 'base', 'source', 'track']);
const BLOCK = new Set(['div', 'section', 'article', 'header', 'footer', 'main', 'aside', 'nav', 'figure', 'figcaption', 'address', 'details', 'summary', 'dl', 'dt', 'dd', 'form', 'fieldset']);
const PARA = new Set(['p', 'ul', 'ol', 'table', 'pre', 'blockquote']);
const RAW_TEXT = new Set(['script', 'style', 'textarea', 'title']);
const WRAP: Record<string, { kind: 'hl' | 'ul' | 'st'; mark: string }> = {
  mark: { kind: 'hl', mark: '==' }, u: { kind: 'ul', mark: '++' }, ins: { kind: 'ul', mark: '++' }, s: { kind: 'st', mark: '~~' }, del: { kind: 'st', mark: '~~' }, strike: { kind: 'st', mark: '~~' },
};

interface Frame {
  tag: string;
  cls: string;
  start: number;                 // indice du premier morceau de sortie appartenant à la balise
  skip?: boolean;
  math?: boolean;
  tex?: 'inline' | 'display';
  display?: boolean;             // porte la classe « katex-display »
  list?: { ordered: boolean; n: number };
  li?: boolean;
  pre?: boolean;
  cell?: boolean;
  head?: number;
  rows?: number;                 // <table> : rangées ouvertes jusqu'ici
  idx?: number;                  // <tr> : rang dans son tableau
  cells?: number;                // <tr> : cellules / cellules d'en-tête
  ths?: number;
  outer?: Frame | null;          // <table> / <tr> : élément de même nature qui l'englobe
  wrap?: { kind: 'hl' | 'ul' | 'st'; mark: string; active: boolean };
}

const ATTR_CACHE = new Map<string, RegExp>();
const attr = (attrs: string, name: string): string => {
  let re = ATTR_CACHE.get(name);
  if (!re) { re = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i'); ATTR_CACHE.set(name, re); }
  const m = re.exec(attrs);
  return decodeEntities(m ? (m[1] ?? m[2] ?? m[3] ?? '') : '');
};

/** Enveloppe chaque ligne non vide d'un marqueur « accolé » (une paire doit tenir sur UNE ligne source). */
function wrapLines(s: string, mark: string): string {
  return s.split('\n').map((line) => {
    const t = line.trim();
    if (!t) return line;
    return /^\s*/.exec(line)![0] + mark + t + mark + /\s*$/.exec(line)![0];
  }).join('\n');
}

export function htmlToMarkup(html: string, marks: PasteMarks): PasteResult {
  // La sortie est une LISTE de morceaux : relire la fin d'une chaîne en construction obligerait V8 à l'aplatir à chaque lecture
  // (temps quadratique). Chaque balise garde l'indice de son premier morceau.
  const parts: string[] = [];
  let markdown = false;
  let noBreakAt = -1;                                  // = parts.length juste après un préfixe (« - », « ## », « | ») : aucun saut de ligne ne doit s'y glisser
  const stack: Frame[] = [];
  const lists: Frame[] = [];                           // listes ouvertes (la plus interne en dernier)
  const open = new Map<string, number>();              // nombre de balises ouvertes par nom (fermetures orphelines en O(1))
  let skipN = 0, mathN = 0, texN = 0, listN = 0, liN = 0, preN = 0;
  let curTable: Frame | null = null, curRow: Frame | null = null;
  const wrapN = { hl: 0, ul: 0, st: 0 };

  const live = () => skipN === 0 && (mathN === 0 || texN > 0);
  const floor = () => (stack.length ? stack[stack.length - 1]!.start : 0);
  const tailChar = (): string => { for (let k = parts.length - 1; k >= 0; k--) { const c = parts[k]!; if (c) return c[c.length - 1]!; } return ''; };
  /** Retire les espaces/tabulations de fin (sans jamais supprimer un morceau appartenant déjà à une balise ouverte). */
  const trimTail = () => {
    const fl = floor();
    let k = parts.length - 1;
    while (k >= 0) {
      const c = parts[k]!;
      const t = c.replace(/[ \t]+$/, '');
      if (t === c && c !== '') return;
      if (t === '') { if (k === parts.length - 1 && k >= fl) parts.pop(); else parts[k] = ''; k--; continue; }
      parts[k] = t;
      return;
    }
  };
  const newlines = (max: number): number => {
    let have = 0;
    for (let k = parts.length - 1; k >= 0 && have < max; k--) {
      const c = parts[k]!;
      let j = c.length;
      while (j > 0 && have < max && c.charCodeAt(j - 1) === 10) { have++; j--; }
      if (j > 0) break;
    }
    return have;
  };
  const ensureBreak = (n: 1 | 2) => {
    if (parts.length === 0 || parts.length === noBreakAt) return;
    trimTail();
    if (parts.length === 0) return;
    const have = newlines(n);
    if (have < n) parts.push('\n'.repeat(n - have));
  };
  const paraBreak = () => ensureBreak(liN > 0 ? 1 : 2);   // dans une liste, pas de ligne vide entre les paragraphes d'un élément
  const prefix = (p: string) => { parts.push(p); noBreakAt = parts.length; };
  const truncate = (to: number) => { if (parts.length > to) parts.length = to; };

  const emit = (raw: string) => {
    if (!raw || !live()) return;
    const text = decodeEntities(raw);
    if (preN > 0) { if (text) parts.push(text); return; }
    let t = text.replace(/\u00A0/g, ' ').replace(/[ \t\r\n\f\v]+/g, ' ');
    if (!t) return;
    const tc = tailChar();
    if (tc === '' || tc === '\n' || (t[0] === ' ' && tc === ' ')) t = t.replace(/^ /, '');
    if (t) parts.push(t);
  };

  const push = (f: Frame) => {
    stack.push(f);
    open.set(f.tag, (open.get(f.tag) ?? 0) + 1);
    if (f.skip) skipN++;
    if (f.math) mathN++;
    if (f.tex) texN++;
    if (f.list) { listN++; lists.push(f); }
    if (f.li) liN++;
    if (f.pre) preN++;
    if (f.wrap?.active) wrapN[f.wrap.kind]++;
    if (f.tag === 'table') { f.outer = curTable; curTable = f; f.rows = 0; }
    else if (f.tag === 'tr') { f.outer = curRow; curRow = f; f.cells = 0; f.ths = 0; if (curTable) { curTable.rows = (curTable.rows ?? 0) + 1; f.idx = curTable.rows; } }
    else if (f.cell && curRow) { curRow.cells = (curRow.cells ?? 0) + 1; if (f.tag === 'th') curRow.ths = (curRow.ths ?? 0) + 1; }
  };
  const pop = () => {
    const f = stack.pop()!;
    open.set(f.tag, (open.get(f.tag) ?? 1) - 1);
    if (f.skip) skipN--;
    if (f.math) mathN--;
    if (f.tex) texN--;
    if (f.list) { listN--; lists.pop(); }
    if (f.li) liN--;
    if (f.pre) preN--;
    if (f.wrap?.active) wrapN[f.wrap.kind]--;
    if (f.tag === 'table') curTable = f.outer ?? null;
    else if (f.tag === 'tr') curRow = f.outer ?? null;

    if (f.skip) { truncate(f.start); return; }
    if (skipN > 0) return;                              // enfant d'un élément ignoré : aucun effet
    if (f.tex) {
      const inner = parts.slice(f.start).join('').replace(/\s+/g, ' ').trim();
      truncate(f.start);
      if (inner) {
        if (f.tex === 'display') { ensureBreak(2); parts.push(`$$${inner}$$`); ensureBreak(2); } else parts.push(`$${inner}$`);
      }
      return;
    }
    if (f.wrap?.active) {
      const inner = parts.slice(f.start).join('');
      if (inner.trim()) { truncate(f.start); parts.push(wrapLines(inner, f.wrap.mark)); }
      return;
    }
    if (f.cell) {
      const inner = parts.slice(f.start).join('').replace(/\s*\n\s*/g, ' ').trim();
      truncate(f.start);
      parts.push(inner + ' | ');
      noBreakAt = -1;
      return;
    }
    if (f.tag === 'tr') {
      ensureBreak(1);
      // première rangée faite d'en-têtes (<th>) : ligne de séparation Markdown, qui désigne l'en-tête du tableau manuscrit
      if (f.idx === 1 && f.cells && f.ths === f.cells) { parts.push('| ' + Array.from({ length: f.cells }, () => '---').join(' | ') + ' |'); ensureBreak(1); }
      return;
    }
    if (f.head) { ensureBreak(2); return; }
    if (f.li) { ensureBreak(1); return; }
    if (f.list) { ensureBreak(listN > 0 ? 1 : 2); return; }
    if (PARA.has(f.tag)) { paraBreak(); return; }
    if (BLOCK.has(f.tag)) ensureBreak(1);
  };
  const closeTo = (tag: string) => {
    if (!open.get(tag)) return;                         // fermeture orpheline : ignorée
    for (;;) { const f = stack[stack.length - 1]!; pop(); if (f.tag === tag) break; }
  };

  const TAG = /<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/y;
  const n = html.length;
  let i = 0;
  while (i < n) {
    const lt = html.indexOf('<', i);
    if (lt === -1) { emit(html.slice(i)); break; }
    if (lt > i) emit(html.slice(i, lt));
    i = lt;
    if (html.startsWith('<!--', i)) { const e = html.indexOf('-->', i + 4); i = e === -1 ? n : e + 3; continue; }
    if (html[i + 1] === '!' || html[i + 1] === '?') { const e = html.indexOf('>', i); i = e === -1 ? n : e + 1; continue; }
    TAG.lastIndex = i;
    const m = TAG.exec(html);
    if (!m) { emit('<'); i++; continue; }
    i = TAG.lastIndex;
    const tag = m[2]!.toLowerCase().replace(/^[a-z]+:/, '');        // « o:p » (Word) → « p »
    const attrs = m[3] ?? '';

    if (m[1] === '/') { if (!VOID.has(tag)) closeTo(tag); continue; }

    if (tag === 'br') { if (live()) { if (preN === 0) trimTail(); parts.push('\n'); noBreakAt = -1; } continue; }
    if (tag === 'hr') { if (live()) ensureBreak(2); continue; }
    if (VOID.has(tag) && tag !== 'img') continue;

    // un paragraphe ouvert est fermé implicitement par un bloc qui suit
    if (stack.length && stack[stack.length - 1]!.tag === 'p' && (BLOCK.has(tag) || PARA.has(tag) || /^h[1-6]$/.test(tag))) pop();
    const cls = attr(attrs, 'class');
    const f: Frame = { tag, cls, start: parts.length };
    f.display = /(^|\s)katex-display(\s|$)/.test(cls);
    const texScript = tag === 'script' && /math\/tex/i.test(attr(attrs, 'type'));

    if (skipN > 0) { /* déjà ignoré par un ancêtre : rien à faire de plus */ }
    else if (texScript) f.tex = /mode\s*=\s*display/i.test(attr(attrs, 'type')) ? 'display' : 'inline';
    else if (SKIP.has(tag) || /(^|\s)(katex-html|MathJax_Preview)(\s|$)/.test(cls)) f.skip = true;
    else if (tag === 'math') f.math = true;
    else if (tag === 'annotation' && mathN > 0 && /tex/i.test(attr(attrs, 'encoding'))) f.tex = stack.some((x) => x.display) ? 'display' : 'inline';
    else if (mathN > 0) { /* contenu MathML visuel : ignoré, seul le LaTeX compte */ }
    else if (/^h[1-6]$/.test(tag)) { f.head = Number(tag[1]); markdown = true; ensureBreak(liN > 0 ? 1 : 2); prefix('#'.repeat(f.head) + ' '); }
    else if (tag === 'ul' || tag === 'ol') { f.list = { ordered: tag === 'ol', n: Math.max(1, Math.min(9999, Number(attr(attrs, 'start')) || 1)) }; ensureBreak(listN > 0 ? 1 : 2); }
    else if (tag === 'li') {
      // « <li> » sans « </li> » : le précédent est fermé implicitement (dans la même liste seulement)
      for (let k = stack.length - 1; k >= 0; k--) { const s = stack[k]!; if (s.list) break; if (s.li) { closeTo('li'); break; } }
      f.li = true;
      ensureBreak(1);
      const lst = lists[lists.length - 1];
      const indent = '  '.repeat(Math.min(6, Math.max(0, listN - 1)));
      prefix(indent + (lst?.list?.ordered ? `${lst.list.n++}. ` : '- '));
      f.start = parts.length;
    }
    else if (WRAP[tag]) { const w = WRAP[tag]!; f.wrap = { ...w, active: marks[w.kind] && wrapN[w.kind] === 0 }; }
    else if (tag === 'table') { ensureBreak(liN > 0 ? 1 : 2); }
    else if (tag === 'tr') { ensureBreak(1); prefix('| '); }
    else if (tag === 'td' || tag === 'th') { f.cell = true; f.start = parts.length; noBreakAt = parts.length; }
    else if (tag === 'pre') { f.pre = true; paraBreak(); }
    else if (PARA.has(tag)) { paraBreak(); f.start = parts.length; }
    else if (BLOCK.has(tag)) ensureBreak(1);

    push(f);
    if (/\/\s*$/.test(attrs) || VOID.has(tag)) { pop(); continue; }
    if (RAW_TEXT.has(tag)) {
      // contenu « texte brut » : on saute jusqu'à la fermeture (les balises qu'il contient n'en sont pas)
      const close = new RegExp(`</${tag}\\b`, 'ig');
      close.lastIndex = i;
      const c = close.exec(html);
      const end = c ? c.index : n;
      if (f.tex) emit(html.slice(i, end));
      i = end;
    }
  }
  while (stack.length > 0) pop();

  return { text: tidy(parts.join('')), markdown };
}

/** Nettoyage final : fins de ligne propres, pas plus d'une ligne vide, ni espaces de fin, ni vide aux extrémités. */
export function tidy(s: string): string {
  return s.replace(/\r\n?/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '');
}
