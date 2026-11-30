import { describe, expect, it } from 'vitest';
import { decodeEntities, htmlToMarkup, tidy } from '../src/lib/paste/html';

const ALL = { hl: true, ul: true, st: true };
const NONE = { hl: false, ul: false, st: false };
const conv = (h: string, m = ALL) => htmlToMarkup(h, m);

describe('collage intelligent : HTML → texte balisé', () => {
  it('titres, paragraphes et listes (réponse type ChatGPT)', () => {
    const html = `<h2>La Révolution</h2><p>Un <strong>texte</strong> d'introduction.</p><ul><li>Premier point</li><li>Second <em>point</em></li></ul><ol><li><p>Un</p></li><li><p>Deux</p></li></ol><p>Fin.</p>`;
    const r = conv(html);
    expect(r.text).toBe('## La Révolution\n\nUn texte d\'introduction.\n\n- Premier point\n- Second point\n\n1. Un\n2. Deux\n\nFin.');
    expect(r.markdown).toBe(true);
  });

  it('listes imbriquées : deux espaces par niveau, numérotation qui repart à 1', () => {
    const r = conv('<ul><li>A<ul><li>A1</li><li>A2<ol><li>x</li><li>y</li></ol></li></ul></li><li>B</li></ul>');
    expect(r.text).toBe('- A\n  - A1\n  - A2\n    1. x\n    2. y\n- B');
  });

  it('liste ordonnée avec start, et <li> non fermés', () => {
    expect(conv('<ol start="4"><li>quatre<li>cinq</ol>').text).toBe('4. quatre\n5. cinq');
  });

  it('pas de titre ⇒ markdown faux (le mode Markdown n\'est pas forcé)', () => {
    expect(conv('<p>Juste un texte</p><ul><li>a</li></ul>').markdown).toBe(false);
  });

  it('tableaux : une ligne par rangée, cellules sur une ligne', () => {
    const r = conv('<table><thead><tr><th>Date</th><th>Événement</th></tr></thead><tbody><tr><td>1789</td><td>Prise de la <b>Bastille</b></td></tr><tr><td>1792</td><td><p>Première</p><p>République</p></td></tr></tbody></table>');
    expect(r.text).toBe('| Date | Événement |\n| --- | --- |\n| 1789 | Prise de la Bastille |\n| 1792 | Première République |');          // <th> en tête ⇒ ligne de séparation
  });

  it('tableaux : ligne de séparation seulement si la première rangée est faite d\'en-têtes', () => {
    expect(conv('<table><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></table>').text).toBe('| A | B |\n| --- | --- |\n| 1 | 2 |');
    expect(conv('<table><tr><td>A</td><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>').text).toBe('| A | B |\n| 1 | 2 |');
    expect(conv('<table><tr><td>A</td><td>B</td></tr><tr><th>1</th><th>2</th></tr></table>').text).toBe('| A | B |\n| 1 | 2 |');       // en-têtes en 2e rangée : pas un en-tête
    expect(conv('<table><tr><th>A</th><td>B</td></tr><tr><td>1</td><td>2</td></tr></table>').text).toBe('| A | B |\n| 1 | 2 |');         // rangée mixte : pas un en-tête
    // tableaux imbriqués et successifs : le compte de rangées est par tableau
    expect(conv('<table><tr><th>X</th></tr></table><table><tr><td>Y</td></tr><tr><td>Z</td></tr></table>').text).toBe('| X |\n| --- |\n\n| Y |\n| Z |');
  });

  it('formules KaTeX : on garde le LaTeX source, pas le doublon visuel', () => {
    const k = (tex: string, vis: string) => `<span class="katex"><span class="katex-mathml"><math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><mi>x</mi><mo>=</mo><mn>2</mn></mrow><annotation encoding="application/x-tex">${tex}</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">${vis}</span></span>`;
    expect(conv(`<p>On a ${k('x^2 + 1', '<span>x2+1</span>')} donc.</p>`).text).toBe('On a $x^2 + 1$ donc.');
    const d = conv(`<p>Avant</p><span class="katex-display">${k('\\frac{a}{b}', '<span>ab</span>')}</span><p>Après</p>`).text;
    expect(d).toBe('Avant\n\n$$\\frac{a}{b}$$\n\nAprès');
    expect(conv(`<p>${k('a&lt;b', 'a&lt;b')}</p>`).text).toBe('$a<b$');
  });

  it('formules MathJax (script math/tex)', () => {
    expect(conv('<p>Soit <script type="math/tex">y=2x</script> ok</p>').text).toBe('Soit $y=2x$ ok');
    expect(conv('<script type="math/tex; mode=display">\\sum_i i</script>').text).toBe('$$\\sum_i i$$');
  });

  it('annotations : seulement si l\'offre les permet', () => {
    const h = '<p>Un <mark>mot clé</mark>, un <u>terme</u> et un <del>oubli</del>.</p>';
    expect(conv(h).text).toBe('Un ==mot clé==, un ++terme++ et un ~~oubli~~.');
    expect(conv(h, { hl: true, ul: false, st: false }).text).toBe('Un ==mot clé==, un terme et un oubli.');
    expect(conv(h, NONE).text).toBe('Un mot clé, un terme et un oubli.');
  });

  it('annotation : espaces en dehors des marqueurs, une paire par ligne, jamais imbriquée', () => {
    expect(conv('<mark> a </mark>b').text).toBe('==a== b');
    expect(conv('<p><mark>ligne un<br>ligne deux</mark></p>').text).toBe('==ligne un==\n==ligne deux==');
    expect(conv('<mark>a <mark>b</mark> c</mark>').text).toBe('==a b c==');
    expect(conv('<mark>   </mark>x').text).toBe('x');
  });

  it('Word : commentaires conditionnels, o:p, espaces insécables, puces', () => {
    const html = `<html><head><style>p.MsoNormal{margin:0}</style></head><body><!--[if gte mso 9]><xml><o:OfficeDocumentSettings/></xml><![endif]--><p class=MsoNormal>Bonjour&nbsp;<o:p></o:p></p><p class=MsoListParagraph><span style='mso-list:Ignore'>·&nbsp;&nbsp;</span>Premier</p><p class=MsoListParagraph><span style='mso-list:Ignore'>·&nbsp;&nbsp;</span>Second</p></body></html>`;
    expect(conv(html).text).toBe('Bonjour\n\n· Premier\n\n· Second');
  });

  it('scripts, styles, balises de formulaire et images sont ignorés, y compris leur contenu', () => {
    const r = conv('<p>Avant</p><script>alert(1)</script><style>.x{}</style><button>Copier</button><img src="x" alt="logo"><svg><text>zzz</text></svg><noscript>n</noscript><p>Après</p>');
    expect(r.text).toBe('Avant\n\nAprès');
    expect(r.text).not.toMatch(/alert|zzz|logo|Copier/);
  });

  it('le HTML n\'est jamais réinséré : les balises dans du texte échappé restent du texte', () => {
    expect(conv('<p>a &lt;script&gt;alert(1)&lt;/script&gt; b</p>').text).toBe('a <script>alert(1)</script> b');
  });

  it('entités nommées et numériques ; invalides laissées telles quelles', () => {
    expect(decodeEntities('&amp; &lt; &eacute; &#233; &#x1F600; &#0; &#xD800; &bogus; &#99999999;')).toBe('& < &eacute; é 😀 &#0; &#xD800; &bogus; &#99999999;');
    expect(conv('<p>5&nbsp;&euro; &mdash; &laquo;&nbsp;ok&nbsp;&raquo;</p>').text).toBe('5 € — « ok »');
  });

  it('<br>, <pre> (retours à la ligne et espaces conservés), <hr>', () => {
    expect(conv('<p>a<br>b<br/>c</p>').text).toBe('a\nb\nc');
    expect(conv('<pre>x = 1\n  y = 2</pre>').text).toBe('x = 1\n  y = 2');
    expect(conv('<p>a</p><hr><p>b</p>').text).toBe('a\n\nb');
    expect(conv('<p>a<br><br><br>b</p>').text).toBe('a\n\nb');
  });

  it('espaces du source HTML ramenés à un seul, sans espace en tête de ligne', () => {
    expect(conv('<div>\n   un   mot\n  \t autre </div>\n<div> suivant</div>').text).toBe('un mot autre\nsuivant');
    expect(conv('<p>a <b>b</b> <i>c</i></p>').text).toBe('a b c');
  });

  it('HTML mal formé : fermetures orphelines, balises non fermées, chevron isolé, attribut non terminé', () => {
    expect(conv('</div></b><p>ok</p></li>').text).toBe('ok');
    expect(conv('<div><p>un<div>deux').text).toBe('un\n\ndeux');
    expect(conv('<p>1 < 2 et 3 > 2</p>').text).toBe('1 < 2 et 3 > 2');
    expect(conv('<p title="oups>texte</p>').text).toContain('texte');
    expect(conv('<p>a</p><p>b<p>c').text).toBe('a\n\nb\n\nc');
  });

  it('un paragraphe dans un élément de liste ne casse pas la liste (ni ligne vide, ni puce orpheline)', () => {
    expect(conv('<ul><li><p>un</p></li><li><p>deux</p><p>suite</p></li></ul>').text).toBe('- un\n- deux\nsuite');
    expect(conv('<ul><li><h3>Titre</h3></li></ul>').text).toBe('- ### Titre');
  });

  it('tidy : une seule ligne vide, pas d\'espaces de fin, pas de vide aux extrémités', () => {
    expect(tidy('\n\n a  \r\n\r\n\r\n\r\nb \n\n')).toBe(' a\n\nb');
  });

  it('hostile : imbrication très profonde et fermetures orphelines en temps raisonnable', () => {
    const deep = '<div>'.repeat(150_000) + 'x' + '</div>'.repeat(150_000);
    const t0 = Date.now();
    expect(conv(deep).text).toBe('x');
    expect(conv('</i>'.repeat(300_000) + 'ok').text).toBe('ok');
    expect(conv('<ul>'.repeat(20_000) + '<li>a</li>'.repeat(5_000)).text).toContain('- a');
    expect(Date.now() - t0).toBeLessThan(8_000);
  });

  it('contenu « texte brut » de <script>/<style> : les balises qu\'il contient n\'en sont pas', () => {
    expect(conv('<p>a</p><script>var s = "<p>faux</p><h1>x</h1>";</script><p>b</p>').text).toBe('a\n\nb');
    expect(conv('<style>p > a { content: "<b>" }</style><p>ok</p>').text).toBe('ok');
    expect(conv('<p>a</p><script>sans fermeture <h1>x</h1>').text).toBe('a');
    // une fermeture qui APPARTIENT au script ne ferme pas la balise du document
    expect(conv('<div>a<script>var s = "</div>";</script>b</div>').text).toBe('ab');
  });

  it('enfants d\'un élément ignoré : aucun effet (pas de saut de ligne ni de puce)', () => {
    expect(conv('<p>a</p><svg><g><ul><li>x</li></ul><h1>t</h1></g></svg><p>b</p>').text).toBe('a\n\nb');
    expect(conv('<p>a</p><span class="katex-html"><ul><li>x</li></ul></span><p>b</p>').text).toBe('a\n\nb');
  });

  it('un titre ferme le paragraphe ouvert ; cellules vides conservées', () => {
    expect(conv('<p>texte<h2>Titre</h2>suite').text).toBe('texte\n\n## Titre\n\nsuite');
    expect(conv('<table><tr><td></td><td>b</td></tr></table>').text).toBe('|  | b |');
  });

  it('un gros collage légitime se convertit vite (temps linéaire)', () => {
    const para = Array.from({ length: 8_000 }, (_, i) => `<p>Paragraphe numéro ${i} avec un peu de <b>texte</b> pour faire du volume.</p>`).join('');
    const list = '<ul>' + Array.from({ length: 4_000 }, (_, i) => `<li>point ${i}</li>`).join('') + '</ul>';
    const t0 = Date.now();
    const r = conv(para + list);
    expect(Date.now() - t0).toBeLessThan(1_500);
    expect(r.text.split('\n').length).toBeGreaterThan(12_000);
    expect(r.text).toContain('- point 3999');
  });

  it('entrée vide ou sans texte', () => {
    expect(conv('').text).toBe('');
    expect(conv('<div><p></p></div>').text).toBe('');
    expect(conv('<img src="a">').text).toBe('');
  });
});
