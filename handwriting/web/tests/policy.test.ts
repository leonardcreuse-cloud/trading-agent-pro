import { describe, expect, it } from 'vitest';
import { PLAN_IDS, PLANS } from '@/config/plans';
import { MAX_TEXT_CHARS, capabilities, checkRequest, type ConvertRequest } from '@/lib/converter/policy';
import { loadEngine } from '@/lib/engine';

const { engine } = loadEngine();
const STYLE_IDS = engine.styles.STYLES.map((s) => s.id);
const ctx = { engineStyleIds: STYLE_IDS, listMarks: (t: string, o?: { markdown?: boolean; math?: boolean }) => engine.layout.listMarks(t, o) };

const base = (o: Partial<ConvertRequest> = {}): ConvertRequest => ({
  text: 'Bonjour', style: STYLE_IDS[0]!, paper: 'blank', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 150, marks: true, markdown: false, settings: {}, ...o,
});
const codes = (plan: string, req: unknown) => {
  const r = checkRequest(plan, req, ctx);
  return r.ok ? [] : r.violations.map((v) => (v.code === 'annotation_locked' ? `annotation:${v.kind}` : v.code === 'highlighter_color_locked' ? `color:${v.color}` : v.code));
};

describe('mise en page : format, marges, alignement, en-tête', () => {
  it('A4 partout ; A5 et US Letter à partir de STARTER ; valeurs par défaut quand le champ est absent', () => {
    expect(codes('free', base())).toEqual([]);
    expect(codes('free', base({ format: 'a4' }))).toEqual([]);
    expect(codes('free', base({ format: 'a5' }))).toEqual(['page_size_locked']);
    expect(codes('free', base({ format: 'letter' }))).toEqual(['page_size_locked']);
    for (const id of ['starter', 'pro', 'premium']) for (const f of ['a4', 'a5', 'letter'] as const) expect(codes(id, base({ format: f })), `${id} ${f}`).toEqual([]);
    for (const id of PLAN_IDS) expect(codes(id, base({ margins: 'narrow', align: 'center', pageNumbers: true })), id).toEqual([]);
  });
  it('imperfections : plafond par offre (FREE 0, STARTER 2, PRO/PREMIUM 3), refusé avant tout rendu', () => {
    expect(codes('free', base({ imperfections: 0 }))).toEqual([]);
    expect(codes('free', base({ imperfections: 1 }))).toEqual(['imperfections_locked']);
    expect(codes('starter', base({ imperfections: 2 }))).toEqual([]);
    expect(codes('starter', base({ imperfections: 3 }))).toEqual(['imperfections_locked']);
    for (const id of ['pro', 'premium']) expect(codes(id, base({ imperfections: 3 })), id).toEqual([]);
    for (const bad of [4, -1, 1.5, '2']) expect(codes('premium', { ...base(), imperfections: bad }), String(bad)).toEqual(['invalid']);
  });
  it('mode photo : décor et intensité validés (bornes), acceptés dès que le rendu photo l\'est', () => {
    expect(codes('pro', base({ mode: 'photo', scene: 'dark', photoStrength: 0.5, photoManip: 1 }))).toEqual([]);
    expect(codes('free', base({ mode: 'photo', scene: 'dark' }))).toEqual(['mode_locked']);
    for (const bad of [{ scene: 'plage' }, { photoStrength: 0.1 }, { photoStrength: 1.5 }, { photoManip: -0.1 }, { photoManip: 2 }]) expect(codes('premium', { ...base({ mode: 'photo' }), ...bad }), JSON.stringify(bad)).toEqual(['invalid']);
  });
  it('formes invalides refusées : format inconnu, marges, alignement, en-tête trop long ou à clé inconnue', () => {
    for (const bad of [{ format: 'a3' }, { margins: 'xl' }, { align: 'justify' }, { pageNumbers: 'oui' }, { header: { nom: 'x'.repeat(61) } }, { header: { pirate: 'x' } }, { header: 'nom' }]) {
      expect(codes('premium', { ...base(), ...bad }), JSON.stringify(bad)).toEqual(['invalid']);
    }
    expect(codes('premium', base({ header: { nom: 'x'.repeat(60), epreuve: 'Maths' } }))).toEqual([]);
  });
});

describe('droits : ce que chaque offre permet', () => {
  it('une demande de base est acceptée partout', () => { for (const id of PLAN_IDS) expect(codes(id, base()), id).toEqual([]); });

  it('styles : les N premiers du moteur, dans l’ordre ; FREE 3, STARTER 10, PRO/PREMIUM 12', () => {
    expect(STYLE_IDS.length).toBe(12);
    for (const [id, n] of [['free', 3], ['starter', 10], ['pro', 12], ['premium', 12]] as const) {
      expect(capabilities(PLANS[id], STYLE_IDS).styles, id).toEqual(STYLE_IDS.slice(0, n));
      for (let i = 0; i < STYLE_IDS.length; i++) expect(codes(id, base({ style: STYLE_IDS[i]! })), `${id} style ${i}`).toEqual(i < n ? [] : ['style_locked']);
    }
    expect(codes('pro', base({ style: 'inconnu' }))).toEqual(['style_unknown']);
  });

  it('papiers, stylos, encres, rendu : chaque option hors offre est refusée, chaque option de l’offre acceptée', () => {
    for (const id of PLAN_IDS) {
      const f = PLANS[id].features;
      for (const paper of ['blank', 'seyes', 'grid', 'ruled', 'exam', 'aged'] as const) expect(codes(id, base({ paper })), `${id} ${paper}`).toEqual(f.papers.includes(paper) ? [] : ['paper_locked']);
      for (const pen of ['ballpoint', 'gel', 'felt', 'fountain', 'pencil'] as const) expect(codes(id, base({ pen })), `${id} ${pen}`).toEqual(f.pens.includes(pen) ? [] : ['pen_locked']);
      for (const ink of ['noir', 'bleu', 'rouge'] as const) expect(codes(id, base({ ink })), `${id} ${ink}`).toEqual(f.inks.includes(ink) ? [] : ['ink_locked']);
      for (const mode of ['scan', 'photo'] as const) expect(codes(id, base({ mode })), `${id} ${mode}`).toEqual(f.modes.includes(mode) ? [] : ['mode_locked']);
      for (const dpi of [100, 150, 200, 300] as const) expect(codes(id, base({ dpi })), `${id} ${dpi}`).toEqual(dpi <= f.maxDpi ? [] : ['dpi_too_high']);
    }
  });

  it('annotations : types et couleurs selon l’offre, sur le texte réellement analysé', () => {
    const all = 'a ==jaune== b ==pink:rose== c ==green:vert== d ==blue:bleu== e ==orange:orange== f ++souligné++ g ~~barré~~ h {{entouré}} i [[encadré]]';
    expect(codes('free', base({ text: all }))).toEqual(['color:pink', 'color:green', 'color:blue', 'color:orange', 'annotation:ul', 'annotation:st', 'annotation:ci', 'annotation:bx']);
    expect(codes('free', base({ text: '==jaune==' }))).toEqual([]);
    expect(codes('free', base({ text: '==pink:rose==' }))).toEqual(['color:pink']);
    expect(codes('free', base({ text: '++a++' }))).toEqual(['annotation:ul']);
    expect(codes('starter', base({ text: '==pink:a== ==green:b== ++x++ ~~y~~' }))).toEqual([]);
    expect(codes('starter', base({ text: '==blue:a==' }))).toEqual(['color:blue']);
    expect(codes('starter', base({ text: '{{a}}' }))).toEqual(['annotation:ci']);
    expect(codes('pro', base({ text: all }))).toEqual([]);
    // du texte qui ressemble à des marqueurs sans en être n'est PAS une annotation : jamais refusé
    expect(codes('free', base({ text: 'if a == b and c++ ; x==y ==== {{}}' }))).toEqual([]);
    // avec `marks:false`, les marqueurs sont du texte : aucun droit requis
    expect(codes('free', base({ text: all, marks: false }))).toEqual([]);
  });

  it('réglages : le niveau de l’offre limite les curseurs', () => {
    expect(codes('free', base({ settings: { size: 1.2, slantOffset: 3, pressure: 1.1 } }))).toEqual([]);
    expect(codes('free', base({ settings: { wordSpacing: 1.2 } }))).toEqual(['setting_locked']);
    expect(codes('starter', base({ settings: { wordSpacing: 1.2, density: 1.1, penWidth: 1.2 } }))).toEqual([]);
    expect(codes('starter', base({ settings: { irregularity: 1.5 } }))).toEqual(['setting_locked']);
    expect(codes('pro', base({ settings: { irregularity: 1.5 } }))).toEqual([]);
  });

  it('les valeurs par défaut de l\u2019interface sont accordées au visiteur (sinon l\u2019aperçu serait bloqué dès l\u2019arrivée)', () => {
    // mêmes défauts que src/components/studio/model.ts (SETTING_DEFAULTS)
    expect(codes('free', base({ style: 'semi', paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 100, settings: { size: 1, slantOffset: 0, pressure: 1 } }))).toEqual([]);
  });

  it('formes invalides : jamais d’exception, toujours refusées proprement', () => {
    const bad: unknown[] = [null, undefined, 42, 'x', [], {}, base({ text: '' }), base({ text: 'x'.repeat(MAX_TEXT_CHARS + 1) }),
      { ...base(), extra: 1 }, { ...base(), dpi: 175 }, { ...base(), paper: '__proto__' }, { ...base(), pen: 'constructor' },
      { ...base(), settings: { size: 99 } }, { ...base(), settings: { inconnu: 1 } }, { ...base(), style: '../etc' }, { ...base(), marks: 'oui' }];
    for (const input of bad) { const r = checkRequest('pro', input, ctx); expect(r.ok, JSON.stringify(input)?.slice(0, 60)).toBe(false); if (!r.ok) expect(r.violations[0]!.code).toBe('invalid'); }
    expect(checkRequest('x'.repeat(3), base(), ctx)).toEqual({ ok: false, violations: [{ code: 'unknown_plan' }] });
    for (const id of ['__proto__', 'constructor', 'toString', '', 'PRO']) expect(codes(id, base())).toEqual(['unknown_plan']);
  });

  it('toutes les violations sont rapportées d’un coup', () => {
    expect(codes('free', base({ style: STYLE_IDS[11]!, paper: 'exam', pen: 'pencil', ink: 'rouge', mode: 'photo', dpi: 300 })).sort())
      .toEqual(['dpi_too_high', 'ink_locked', 'mode_locked', 'paper_locked', 'pen_locked', 'style_locked']);
  });
});
