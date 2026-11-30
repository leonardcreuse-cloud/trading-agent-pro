import { describe, expect, it } from 'vitest';
import { checkRequest, type ConvertRequest } from '@/lib/converter/policy';
import { loadEngine, renderPageToJpeg } from '@/lib/engine';
import type { LayoutConfig } from '@/lib/engine/types';

const { engine } = loadEngine();
const STYLE_IDS = engine.styles.STYLES.map((s) => s.id);
const ctx = { engineStyleIds: STYLE_IDS, listMarks: (t: string, o?: { markdown?: boolean; math?: boolean }) => engine.layout.listMarks(t, o) };
const req = (o: Partial<ConvertRequest> = {}): ConvertRequest => ({ text: 'Bonjour', style: STYLE_IDS[0]!, paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 100, marks: true, markdown: false, settings: {}, ...o });
const cfg = (o: Partial<LayoutConfig> = {}): LayoutConfig => ({
  paper: engine.papers.PAPERS.ruled!, S: engine.styles.resolve(STYLE_IDS[0]!, {}), seed: 'f', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true,
  underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), marks: true, math: true, ...o,
});

describe('formules : moteur dans Node (même chemin que le rendu serveur)', () => {
  const text = 'Soit $f(x) = x^2 + \\frac{a}{b}$ une fonction.\n\n$$\\sum_{i=1}^{n} i = \\frac{n(n+1)}{2}$$\n\nFin.';

  it('mise en page : intégrité du texte, formules comptées, rien d\'illisible', () => {
    const doc = engine.layout.buildDocument(text, cfg());
    expect(doc.integrity.ok).toBe(true);
    expect(doc.math).toEqual({ formulas: 2, errors: 0 });
  });

  it('rendu d\'une page contenant des formules : image non vide, avec de l\'encre', async () => {
    const doc = engine.layout.buildDocument(text, cfg());
    const withMath = await renderPageToJpeg(doc, 0, { pxPerMm: 100 / 25.4, inkColor: 'bleu', seed: 'f', age: 0, mode: 'scan', strength: 0.7, desk: 'wood', lid: 'white', showThrough: 0.4, manip: 0.3 }, 90);
    const plainDoc = engine.layout.buildDocument('Fin.', cfg());
    const plain = await renderPageToJpeg(plainDoc, 0, { pxPerMm: 100 / 25.4, inkColor: 'bleu', seed: 'f', age: 0, mode: 'scan', strength: 0.7, desk: 'wood', lid: 'white', showThrough: 0.4, manip: 0.3 }, 90);
    expect(withMath.width).toBe(plain.width);
    expect(withMath.jpeg.length).toBeGreaterThan(plain.jpeg.length);                       // plus d'écriture ⇒ plus de détail à encoder
    expect(withMath.jpeg.subarray(0, 3).toString('hex')).toBe('ffd8ff');
  });

  it('sans l\'option math, « $…$ » reste un texte ordinaire (comportement d\'origine)', () => {
    const doc = engine.layout.buildDocument(text, cfg({ math: false }));
    expect(doc.integrity.ok).toBe(true);
    expect(doc.math).toBeUndefined();
  });
});

describe('formules : droits de l\'offre', () => {
  const ok = (plan: string, r: unknown) => checkRequest(plan, r, ctx).ok;
  it('les formules sont incluses dans toutes les offres (cœur du besoin des étudiants)', () => {
    for (const plan of ['free', 'starter', 'pro', 'premium']) expect(ok(plan, req({ text: 'Soit $x^2$ et $$\\frac{a}{b}$$' })), plan).toBe(true);
  });
  it('les accolades d\'une formule ne sont jamais prises pour une annotation « entouré » (non incluse en FREE)', () => {
    expect(ok('free', req({ text: '$\\frac{{x}}{y}$' }))).toBe(true);
    expect(ok('free', req({ text: '{{entouré}}' }))).toBe(false);                            // hors formule, l'annotation reste refusée
    expect(ok('free', req({ text: '$a$ {{entouré}}' }))).toBe(false);
  });
});
