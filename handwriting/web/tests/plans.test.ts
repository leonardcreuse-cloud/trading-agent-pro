import { describe, expect, it } from 'vitest';
import { ANNOTATION_KINDS, PAGE_PACKS, annualDiscountPercent, annualPriceCents, INK_IDS, PAPER_IDS, PEN_IDS, PLAN_IDS, PLAN_LIST, PLANS, getPlan, plansForSync, quotaPages, quotaWindow } from '@/config/plans';
import { loadEngine } from '@/lib/engine';

describe('offres : conformité au cahier des charges', () => {
  it('quatre offres, aux prix et quotas demandés', () => {
    expect(PLAN_IDS).toEqual(['free', 'starter', 'pro', 'premium']);
    expect(PLAN_LIST.map((p) => p.priceCents)).toEqual([0, 499, 899, 1799]);
    expect(PLANS.free.quota).toEqual({ pagesTotal: 3 });                       // 3 pages de bienvenue, une seule fois
    expect(PLANS.starter.quota).toEqual({ pagesPerMonth: 150 });
    expect(PLANS.pro.quota).toEqual({ pagesPerMonth: 600 });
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
      // les fenêtres de quota diffèrent (total offert / mois) : une offre supérieure ne donne jamais moins de pages
      expect(quotaPages(hi), where).toBeGreaterThanOrEqual(quotaPages(lo));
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

  it('annuel : montants explicites, remise de 30 à 33 %, rien pour FREE', () => {
    expect(PLAN_IDS.map((id) => annualPriceCents(id))).toEqual([null, 4190, 7190, 14390]);
    expect(PLAN_IDS.map((id) => annualDiscountPercent(id))).toEqual([null, 30, 33, 33]);
    for (const id of ['starter', 'pro', 'premium'] as const) {
      const yearly = annualPriceCents(id)!;
      expect(yearly, id).toBeLessThan(PLANS[id].priceCents * 12);
      expect(yearly, id).toBeGreaterThan(PLANS[id].priceCents * 6);                // jamais une remise absurde (> 50 %)
      expect(yearly % 10, `${id} : prix psychologique en x,x0 €`).toBe(0);
    }
  });

  it('positionnement : juste sous la concurrence (HandtextAI : 150 / 600 / 2000 pages à 3,99 / 6,49 / 12,99 $ par mois en annuel)', () => {
    expect(PLAN_LIST.slice(1).map(quotaPages)).toEqual([150, 600, 2000]);        // mêmes volumes que la concurrence
    const monthlyInAnnual = PLAN_LIST.slice(1).map((p) => p.annualPriceCents! / 12 / 100);
    [3.99, 6.49, 12.99].forEach((rival, i) => expect(monthlyInAnnual[i], PLAN_LIST[i + 1]!.id).toBeLessThan(rival));
  });

  it('pack de 50 pages à 2,99 € : jamais moins cher par page que le plus petit abonnement (sinon on ne s\'abonne plus)', () => {
    expect(PAGE_PACKS).toEqual([{ id: 'pack50', pages: 50, priceCents: 299, validMonths: 12 }]);
    const perPage = (cents: number, pages: number) => cents / pages;
    expect(perPage(PAGE_PACKS[0].priceCents, PAGE_PACKS[0].pages)).toBeGreaterThan(perPage(PLANS.starter.priceCents, quotaPages(PLANS.starter)));
  });

  it('quota : l\'offre gratuite est un total offert une seule fois ; les payantes sont mensuelles (période de facturation)', () => {
    expect('pagesTotal' in PLANS.free.quota).toBe(true);
    expect(quotaWindow(PLANS.free)).toBe('lifetime');
    for (const id of ['starter', 'pro', 'premium'] as const) { expect('pagesPerMonth' in PLANS[id].quota).toBe(true); expect(quotaWindow(PLANS[id])).toBe('period'); }
    for (const p of PLAN_LIST) expect(quotaPages(p)).toBeGreaterThan(0);
    // le total offert se dépense en un seul document, sinon la limite par document le rendrait inutilisable
    expect(PLANS.free.maxPagesPerDocument).toBe(quotaPages(PLANS.free));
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
      expect([r.pages_per_day, r.pages_per_month, r.pages_total].filter((v) => v !== null)).toHaveLength(1);
      expect(r.pages_per_day).toBeNull();                                         // aucune offre n'a de quota au jour
      expect(Number.isInteger(r.price_cents)).toBe(true);
      expect(JSON.stringify(r.features).length).toBeLessThan(2000);
    }
    expect(rows.map((r) => r.sort)).toEqual([0, 1, 2, 3]);
  });
});
