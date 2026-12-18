import { describe, expect, it } from 'vitest';
import { PLANS } from '@/config/plans';
import { capabilities, checkRequest } from '@/lib/converter/policy';
import { clampToCaps, countWords, defaultState, newSeed, sanitizeDraft, toRequest } from '@/components/studio/model';
import { TEMPLATES, applyTemplate, localized } from '@/components/studio/templates';
import { loadEngine } from '@/lib/engine';

const { engine } = loadEngine();
const STYLE_IDS = engine.styles.STYLES.map((s) => s.id);
const ctx = { engineStyleIds: STYLE_IDS, listMarks: (t: string, o?: { markdown?: boolean; math?: boolean }) => engine.layout.listMarks(t, o) };
const capsOf = (id: keyof typeof PLANS) => capabilities(PLANS[id], STYLE_IDS);

describe('brouillon', () => {
  it('une graine est toujours valide pour le serveur', () => { for (let i = 0; i < 200; i++) expect(newSeed()).toMatch(/^[a-z0-9]{8}$/); });
  it('mise en page : valeurs valides conservées, valeurs altérées ignorées, en-tête limité aux champs connus', () => {
    const d = sanitizeDraft({ format: 'a5', margins: 'wide', align: 'center', pageNumbers: true, imperfections: 2, header: { nom: 'Dupont', prenom: '  ', date: 'x'.repeat(100), zzz: 'pirate', epreuve: 3 } });
    expect(d).toEqual({ format: 'a5', margins: 'wide', align: 'center', pageNumbers: true, imperfections: 2, header: { nom: 'Dupont', date: 'x'.repeat(60) } });
    expect(sanitizeDraft({ format: 'a3', margins: 'xl', align: 'justify', pageNumbers: 'oui', imperfections: 7, header: 'nom' })).toEqual({});
    expect(sanitizeDraft({ imperfections: 1.5 })).toEqual({});
    expect(sanitizeDraft({ scene: 'dark', photoStrength: 9, photoManip: -3 })).toEqual({ scene: 'dark', photoStrength: 1, photoManip: 0 });
    expect(sanitizeDraft({ scene: 'plage', photoStrength: 'x', photoManip: NaN })).toEqual({});
  });
  it('un brouillon altéré ne garde que des valeurs valides', () => {
    const d = sanitizeDraft({ text: 'ok', style: '../x', paper: 'inconnu', pen: 'constructor', ink: 5, mode: 'cinema', seed: 'A', exportDpi: 175, settings: { size: 99, slantOffset: 'x', pressure: -4, zzz: 1 }, markdown: 'oui' });
    expect(d).toEqual({ text: 'ok', settings: { size: 1.4, pressure: 0.6 } });
    expect(sanitizeDraft({ text: 'x'.repeat(200_000) }).text!.length).toBe(150_000);
  });
});

describe('adaptation aux droits', () => {
  it('un état hors offre est ramené à des choix accordés, et accepté par le serveur', () => {
    const wild = { ...defaultState('Texte'), style: 'elegante', paper: 'exam' as const, pen: 'fountain' as const, ink: 'rouge' as const, mode: 'photo' as const, exportDpi: 300, settings: { size: 1.2, irregularity: 1.5, wordSpacing: 1.1 } };
    for (const id of ['free', 'starter', 'pro'] as const) {
      const caps = capsOf(id);
      const s = clampToCaps(wild, caps);
      expect(caps.styles).toContain(s.style); expect(caps.papers).toContain(s.paper); expect(caps.pens).toContain(s.pen); expect(caps.inks).toContain(s.ink); expect(caps.modes).toContain(s.mode);
      expect(s.exportDpi).toBeLessThanOrEqual(caps.maxDpi);
      const r = checkRequest(id, toRequest(s, caps, 100), ctx);
      expect(r.ok, id + ' ' + JSON.stringify(r)).toBe(true);
    }
  });
  it('format de page : A4 seulement en FREE ; l\'en-tête n\'est transmis que pour la feuille d\'examen', () => {
    expect(clampToCaps({ ...defaultState('x'), format: 'a5' }, capsOf('free')).format).toBe('a4');
    expect([capsOf('free'), capsOf('starter'), capsOf('pro')].map((c) => clampToCaps({ ...defaultState('x'), imperfections: 3 }, c).imperfections)).toEqual([0, 2, 3]);
    expect(clampToCaps({ ...defaultState('x'), format: 'letter' }, capsOf('starter')).format).toBe('letter');
    const withHeader = { ...defaultState('x'), header: { nom: 'Dupont' } };
    expect(toRequest({ ...withHeader, paper: 'ruled' }, capsOf('starter'), 100).header).toEqual({});
    expect(toRequest({ ...withHeader, paper: 'exam' }, capsOf('starter'), 100).header).toEqual({ nom: 'Dupont' });
    const r = checkRequest('starter', toRequest({ ...withHeader, paper: 'exam', format: 'a4', margins: 'narrow', align: 'right', pageNumbers: true }, capsOf('starter'), 100), ctx);
    expect(r.ok).toBe(true);
  });
  it('FREE ne transmet que les réglages qu’elle expose', () => {
    const req = toRequest({ ...defaultState('x'), settings: { size: 1.1, irregularity: 1.5, wordSpacing: 1.2 } }, capsOf('free'), 100);
    expect(Object.keys(req.settings).sort()).toEqual(['size']);
  });
  it('compteur de mots', () => { expect([countWords(''), countWords('  '), countWords('un deux\ntrois')]).toEqual([0, 0, 3]); });
});

describe('modèles de départ', () => {
  it('chaque modèle : deux langues, texte non vide, aucune annotation hors de l’offre gratuite, accepté par le serveur pour FREE et PRO', () => {
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(9);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
    for (const t of TEMPLATES) {
      for (const loc of ['en', 'fr']) {
        expect(localized(t.title, loc).length, t.id).toBeGreaterThan(3);
        expect(localized(t.description, loc).length, t.id).toBeGreaterThan(5);
        const text = localized(t.text, loc);
        expect(text.length, t.id).toBeGreaterThan(80);
        for (const id of ['free', 'pro'] as const) {
          const caps = capsOf(id);
          const a = applyTemplate(t, loc, { papers: caps.papers, styles: caps.styles, pens: caps.pens, inks: caps.inks });
          const s = clampToCaps({ ...defaultState(a.text), markdown: a.markdown, paper: a.paper ?? 'ruled', style: a.style ?? 'semi' }, caps);
          const r = checkRequest(id, toRequest(s, caps, 100), ctx);
          expect(r.ok, `${t.id}/${loc}/${id} ${JSON.stringify(r)}`).toBe(true);
          const doc = engine.layout.buildDocument(a.text, { paper: engine.papers.PAPERS[s.paper]!, S: engine.styles.resolve(s.style), seed: 't', paragraphMode: 'both', keepBreaks: true, markdown: a.markdown, detectTitles: true, underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(), marks: true });
          expect(doc.integrity.ok, `${t.id}/${loc}`).toBe(true);
          expect(doc.pages.length, `${t.id}/${loc} tient en ${doc.pages.length} pages`).toBeLessThanOrEqual(2);
        }
      }
    }
  });
  it('applyTemplate : papier de repli si le papier suggéré n’est pas accordé', () => {
    const exam = TEMPLATES.find((t) => t.id === 'exam')!;
    expect(applyTemplate(exam, 'fr', { papers: ['blank', 'ruled', 'grid'], styles: ['semi'], pens: [], inks: [] }).paper).toBeUndefined();   // ni exam ni seyes : on garde le choix actuel
    expect(applyTemplate(exam, 'fr', { papers: ['blank', 'seyes'], styles: ['semi'], pens: [], inks: [] }).paper).toBe('seyes');
    expect(applyTemplate(exam, 'fr', { papers: ['exam'], styles: ['rapide'], pens: [], inks: [] })).toMatchObject({ paper: 'exam', style: 'rapide' });
  });
});
