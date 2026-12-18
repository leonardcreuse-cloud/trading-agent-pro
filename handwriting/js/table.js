/* table.js — tableaux écrits à la main.
 *
 * Syntaxe (Markdown) : des lignes consécutives qui commencent et finissent par « | » ; une 2e ligne « |---|:--:|--:| » désigne la ligne d'en-tête et les alignements.
 *     | Date | Événement      |
 *     |------|----------------|
 *     | 1789 | Prise de la Bastille |
 * Chaque cellule est du texte ordinaire (annotations, formules, Markdown compris) écrit par le moteur ; la grille est tracée au stylo, avec les petits
 * débordements aux angles d'une vraie grille faite à la main. Le texte des cellules est vérifié mot à mot comme le reste du document.
 *
 * Comme pour les formules, un tableau est remplacé par un jeton opaque AVANT toute heuristique du texte (titres, listes, annotations).
 */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});
  const synth = HW.synth || (typeof require !== 'undefined' ? require('./synth.js') : null);

  const MAX_ROWS = 200, MAX_COLS = 12, MAX_CHARS = 30000, MAX_TABLES = 40;
  const PH_OPEN = '', PH_END = '';
  const PH_LINE = /^\s*(\d+)\s*$/;

  const ROW = /^\s*\|.*\|\s*$/;
  const SEP_CELL = /^:?-+:?$/;

  /** Découpe une ligne « | a | b \| c | » en cellules (« \| » = barre littérale). */
  function splitRow(line) {
    const t = line.trim().slice(1, -1);
    const cells = [];
    let cur = '';
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (c === '\\' && t[i + 1] === '|') { cur += '|'; i++; }
      else if (c === '|') { cells.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    cells.push(cur.trim());
    return cells;
  }

  /**
   * Remplace chaque tableau (≥ 2 lignes consécutives « |…| ») par une ligne-jeton.
   * @returns { text, tables:[{ rows:string[][], header:boolean, align:('l'|'c'|'r')[] }] }
   */
  function extractTables(text) {
    const s = String(text).replace(/\r\n?/g, '\n');
    const tables = [];
    if (s.indexOf('|') < 0 || /[]/.test(s)) return { text: s, tables };
    const lines = s.split('\n');
    const out = [];
    for (let i = 0; i < lines.length;) {
      if (!ROW.test(lines[i])) { out.push(lines[i]); i++; continue; }
      let j = i;
      while (j < lines.length && ROW.test(lines[j])) j++;
      const block = lines.slice(i, j);
      const tbl = block.length >= 2 && tables.length < MAX_TABLES ? build(block) : null;
      if (tbl) { tables.push(tbl); out.push(PH_OPEN + (tables.length - 1) + PH_END); }
      else for (const l of block) out.push(l);
      i = j;
    }
    return { text: out.join('\n'), tables };
  }

  function build(block) {
    let rows = block.map(splitRow);
    let header = false, align = [];
    if (rows.length >= 2 && rows[1].every((c) => SEP_CELL.test(c))) {
      header = true;
      align = rows[1].map((c) => (c.startsWith(':') && c.endsWith(':') ? 'c' : c.endsWith(':') ? 'r' : 'l'));
      rows = [rows[0]].concat(rows.slice(2));
    }
    const ncol = Math.max(...rows.map((r) => r.length));
    if (rows.length > MAX_ROWS || ncol > MAX_COLS || ncol < 1) return null;
    rows = rows.map((r) => { const x = r.slice(); while (x.length < ncol) x.push(''); return x; });
    if (rows.reduce((a, r) => a + r.join('').length, 0) > MAX_CHARS) return null;
    if (rows.every((r) => r.every((c) => c === ''))) return null;                      // grille vide : texte ordinaire
    while (align.length < ncol) align.push('l');
    return { rows, header, align: align.slice(0, ncol) };
  }

  const isTableToken = (line) => { const m = PH_LINE.exec(line); return m ? Number(m[1]) : -1; };

  /** Trait de grille fait à la main (unités de x, de (0,0) vers (L,0)) : légère pente et bosse, jamais une règle ; débordement possible aux deux bouts. */
  function synthLine(W, lengthUnits, key) {
    const R = W.rng.fork('tl' + key);
    const S = W.S;
    const n = Math.max(2, Math.round(lengthUnits / 1.4));
    const x0 = -R.range(0, 0.3), x1 = lengthUnits + R.range(0, 0.35);
    const slope = R.tgauss() * 0.006;
    const ctrl = [];
    for (let i = 0; i <= n; i++) {
      const x = x0 + (x1 - x0) * (i / n);
      ctrl.push([x, slope * x + Math.sin((i / n) * Math.PI) * R.tgauss() * 0.04 + R.tgauss() * 0.012 * S.jitter, i === 0 ? 0.8 : i === n ? 0.7 : 1]);
    }
    const dense = synth.densify(ctrl, 1);
    const pts = new Float32Array(dense.length * 3);
    dense.forEach((q, i) => { pts[i * 3] = q[0]; pts[i * 3 + 1] = q[1]; pts[i * 3 + 2] = q[2]; });
    return { text: '', w: lengthUnits, strokes: [{ pts, cont: false, dot: false, late: false, dotR: 1, press: S.pressure * 0.95 }], fallbacks: [], nChars: 0, rule: true };
  }

  /** Jetons de texte d'une cellule — doit rester identique à ce que la mise en page écrit (voir layout.js). */
  HW.table = { extractTables, isTableToken, synthLine, splitRow, PH_LINE, MAX_ROWS, MAX_COLS, MAX_TABLES };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.table;
})(typeof window !== 'undefined' ? window : globalThis);
