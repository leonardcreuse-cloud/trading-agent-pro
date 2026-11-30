import { describe, expect, it } from 'vitest';
import { ANNOTATION_KINDS, ANNUAL_MONTHS_CHARGED, PAGE_PACKS, annualPriceCents, INK_IDS, PAPER_IDS, PEN_IDS, PLAN_IDS, PLAN_LIST, PLANS, getPlan, plansForSync, type PlanConfig } from '@/config/plans';
import { loadEngine } from '@/lib/engine';

const pages = (p: PlanConfig) => ('pagesPerDay' in p.quota ? p.quota.pagesPerDay : p.quota.pagesPerMonth);

describe('offres : conformité au cahier des charges', () => {
  it('quatre offres, aux prix et quotas demandés', () => {
    expect(PLAN_IDS).toEqual(['free', 'starter', 'pro', 'premium']);
    expect(PLAN_LIST.map((p) => p.priceCents)).toEqual([0, 499, 999, 1999]);
    expect(PLANS.free.quota).toEqual({ pagesPerDay: 2 });
    expect(PLANS.starter.quota).toEqual({ pagesPerMonth: 100 });
    expect(PLANS.pro.quota).toEqual({ pagesPerMonth: 500 });
    expect(PLANS.premium.quota).toEqual({ pagesPerMonth: 2000 });
    expect(PLANS.free.features.styleLimit).toBe(3);
    expect(PLANS.starter.features.styleLimit).toBe(10);
    expect(PLANS.pro.features.styleLimit).toBeNull();
    expect(PLANS.premium.features.styleLimit).toBeNull();
  });

  it('PDF et PNG dès STARTER ; PREMIUM seul à avoir la priorité de traitement', () => {
    expect(PLANS.free.features.formats).toEqual(['pdf']);
    expect(PLANS.starter.features.formats).toContain('png');
    expect(PLANS.starter.features.formats).toContain('pdf');
    expect(PLANS.premium.priority).toBeGreaterThan(Math.max(PLANS.free.priority, PLANS.starter.priority, PLANS.pro.priority));
  });

  it('une offre supérieure n’a jamais moins de droits qu’une offre inférieure', () => {
    for (let i = 1; i < PLAN_LIST.length; i++) {
      const lo = PLAN_LIST[i - 1]!, hi = PLAN_LIST[i]!;
      const where = `${hi.id} vs ${lo.id}`;
      expect(hi.priceCents, where).toBeGreaterThan(lo.priceCents);
      // les fenêtres de quota diffèrent (jour / mois) : on compare en pages par mois de 30 jours
      const monthly = (p: PlanConfig) => ('pagesPerDay' in p.quota ? p.quota.pagesPerDay * 30 : p.quota.pagesPerMonth);
      expect(monthly(hi), where).toBeGreaterThanOrEqual(monthly(lo));
      expect(hi.maxPagesPerDocument, where).toBeGreaterThanOrEqual(lo.maxPagesPerDocument);
      expect(hi.historyDays, where).toBeGreaterThanOrEqual(lo.historyDays);
      expect(hi.priority, where).toBeGreaterThanOrEqual(lo.priority);
      expect(hi.maxCustomHandwritings, where).toBeGreaterThanOrEqual(lo.maxCustomHandwritings);
      expect(hi.features.maxDpi, where).toBeGreaterThanOrEqual(lo.features.maxDpi);
      expect(hi.features.highlighterColors, where).toBeGreaterThanOrEqual(lo.features.highlighterColors);
      expect(hi.features.maxImperfections, where).toBeGreaterThanOrEqual(lo.features.maxImperfections);
      for (const k of ['papers', 'inks', 'modes', 'formats', 'pens', 'pageSizes', 'annotations'] as const) {
        for (const v of lo.features[k]) expect(hi.features[k] as readonly string[], `${where} : ${k} « ${v} »`).toContain(v);
      }
      const ls = lo.features.styleLimit ?? Infinity, hs = hi.features.styleLimit ?? Infinity;
      expect(hs, where).toBeGreaterThanOrEqual(ls);
    }
  });

  it('filigrane : FREE seule ; usage commercial dès PRO ; aperçu « Mon écriture » partout', () => {
    expect(PLAN_LIST.map((p) => p.features.watermark)).toEqual([true, false, false, false]);
    expect(PLAN_LIST.map((p) => p.features.commercialUse)).toEqual([false, false, true, true]);
    for (const p of PLAN_LIST) expect(p.features.customHandwritingPreview, p.id).toBe(true);
    // une offre supérieure n'a jamais un filigrane que l'inférieure n'a pas, ni moins de droits commerciaux
    for (let i = 1; i < PLAN_LIST.length; i++) {
      expect(Number(PLAN_LIST[i]!.features.watermark)).toBeLessThanOrEqual(Number(PLAN_LIST[i - 1]!.features.watermark));
      expect(Number(PLAN_LIST[i]!.features.commercialUse)).toBeGreaterThanOrEqual(Number(PLAN_LIST[i - 1]!.features.commercialUse));
    }
  });

  it('annuel : 2 mois offerts (−17 %), rien pour FREE ; pack de 50 pages à 2,99 €', () => {
    expect(ANNUAL_MONTHS_CHARGED).toBe(10);
    expect(PLAN_IDS.map((id) => annualPriceCents(id))).toEqual([null, 4990, 9990, 19990]);
    for (const id of ['starter', 'pro', 'premium'] as const) {
      const yearly = annualPriceCents(id)!;
      expect(yearly).toBeLessThan(PLANS[id].priceCents * 12);
      expect(1 - yearly / (PLANS[id].priceCents * 12)).toBeCloseTo(1 / 6, 2);
    }
    expect(PAGE_PACKS).toEqual([{ id: 'pack50', pages: 50, priceCents: 299, validMonths: 12 }]);
    // un pack ne doit jamais coûter moins cher par page que l'abonnement le moins cher (sinon on s'abonne pour rien… ou on ne s'abonne plus)
    expect(PAGE_PACKS[0].priceCents / PAGE_PACKS[0].pages).toBeGreaterThan(PLANS.starter.priceCents / 100);
  });

  it('seule l’offre gratuite a un quota journalier ; les payantes sont mensuelles (période de facturation)', () => {
    expect('pagesPerDay' in PLANS.free.quota).toBe(true);
    for (const id of ['starter', 'pro', 'premium'] as const) expect('pagesPerMonth' in PLANS[id].quota).toBe(true);
    for (const p of PLAN_LIST) expect(pages(p)).toBeGreaterThan(0);
  });

  it('« Mon écriture » : 1 profil en PRO, 5 en PREMIUM, aucun avant', () => {
    expect(PLAN_LIST.map((p) => p.maxCustomHandwritings)).toEqual([0, 0, 1, 5]);
  });

  it('getPlan : ignore les identifiants inconnus (jamais d’offre par défaut implicite)', () => {
    expect(getPlan('pro')?.id).toBe('pro');
    expect(getPlan('platinum')).toBeUndefined();
    expect(getPlan('__proto__')).toBeUndefined();
    expect(getPlan('constructor')).toBeUndefined();
  });
});

describe('offres : cohérence avec le moteur', () => {
  it('papiers et encres cités par les offres existent dans le moteur', () => {
    const { engine } = loadEngine();
    expect(Object.keys(engine.papers.PAPERS).sort()).toEqual([...PAPER_IDS].sort());
    for (const p of PLAN_LIST) for (const paper of p.features.papers) expect(engine.papers.PAPERS[paper], paper).toBeTruthy();
    expect(new Set(INK_IDS).size).toBe(3);
  });

  it('stylos, annotations et couleurs de surligneur cités par les offres existent dans le moteur', () => {
    const { engine } = loadEngine();
    const eng = engine as unknown as { ink: { PEN_IDS: string[] }; marker: { COLORS: Record<string, number[]> } };
    expect([...eng.ink.PEN_IDS]).toEqual([...PEN_IDS]);
    expect(Object.keys(eng.marker.COLORS).length).toBe(5);
    for (const p of PLAN_LIST) {
      expect(p.features.highlighterColors, p.id).toBeLessThanOrEqual(Object.keys(eng.marker.COLORS).length);
      for (const k of p.features.annotations) expect(ANNOTATION_KINDS).toContain(k);
      // le surligneur est la première annotation proposée : sans lui, un nombre de couleurs n'aurait aucun sens
      expect(p.features.annotations.includes('hl') || p.features.highlighterColors === 0, p.id).toBe(true);
      expect(p.features.pens[0], p.id).toBe('ballpoint');
    }
  });

  it('FREE : les 3 styles promis existent dans le moteur', () => {
    const { engine } = loadEngine();
    expect(engine.styles.STYLES.length).toBeGreaterThanOrEqual(PLANS.free.features.styleLimit ?? 0);
  });

  // Promesse tenue depuis J3 (12 styles). Si quelqu'un réduit la liste du moteur, ce test échoue avant toute page de tarifs fausse.
  it('STARTER : le moteur sait dessiner les 10 styles annoncés', () => {
    const { engine } = loadEngine();
    expect(engine.styles.STYLES.length).toBeGreaterThanOrEqual(PLANS.starter.features.styleLimit ?? 0);
  });
});

describe('offres : synchronisation vers la base', () => {
  it('lignes bien formées pour sync_plans (une seule fenêtre de quota par offre)', () => {
    const rows = plansForSync();
    expect(rows).toHaveLength(4);
    for (const r of rows) {
      expect(r.id).toMatch(/^[a-z][a-z0-9_]{1,31}$/);
      expect((r.pages_per_day === null) !== (r.pages_per_month === null)).toBe(true);
      expect(Number.isInteger(r.price_cents)).toBe(true);
      expect(JSON.stringify(r.features).length).toBeLessThan(2000);
    }
    expect(rows.map((r) => r.sort)).toEqual([0, 1, 2, 3]);
  });
});
