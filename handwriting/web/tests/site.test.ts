import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PLAN_LIST, PLANS, TOTAL_STYLES } from '@/config/plans';
import { LEGAL, legalComplete, missingLegalFields } from '@/config/legal';
import { PRIVATE_PATHS, PUBLIC_PATHS, siteUrl } from '@/config/site';
import { planRows, annualEuros, monthlyEuros } from '@/components/marketing/planData';
import { fill, planFacts, planLabel } from '@/lib/planFacts';
import { buildMetadata, pageUrl } from '@/lib/seo';
import sitemap from '@/app/sitemap';
import robots from '@/app/robots';
import { loadEngine } from '@/lib/engine';

const { engine } = loadEngine();
const SAVED = { ...process.env };
beforeEach(() => { process.env.NEXT_PUBLIC_SITE_URL = 'https://calamo.example/'; delete process.env.VERCEL_URL; delete process.env.VERCEL_PROJECT_PRODUCTION_URL; });
afterEach(() => { process.env = { ...SAVED }; });

describe('offres affichées : tout vient de plans.ts', () => {
  it('le tableau comparatif reflète exactement les droits (aucune valeur saisie à la main)', () => {
    const rows = Object.fromEntries(planRows().map((r) => [r.id, r.cells]));
    expect(rows.watermark!.map((c) => (c.kind === 'bool' ? c.value : null))).toEqual(PLAN_LIST.map((p) => !p.features.watermark));
    expect(rows.commercial!.map((c) => (c.kind === 'bool' ? c.value : null))).toEqual(PLAN_LIST.map((p) => p.features.commercialUse));
    expect(rows.photo!.map((c) => (c.kind === 'bool' ? c.value : null))).toEqual(PLAN_LIST.map((p) => p.features.modes.includes('photo')));
    expect(rows.priority!.map((c) => (c.kind === 'bool' ? c.value : null))).toEqual(PLAN_LIST.map((p) => p.priority > 0));
    expect(rows.perDocument!.map((c) => (c.kind === 'text' ? Number(c.text) : null))).toEqual(PLAN_LIST.map((p) => p.maxPagesPerDocument));
    expect(rows.resolution!.map((c) => (c.kind === 'count' ? c.n : null))).toEqual(PLAN_LIST.map((p) => p.features.maxDpi));
    expect(rows.history!.map((c) => (c.kind === 'count' ? c.n : null))).toEqual(PLAN_LIST.map((p) => p.historyDays));
    expect(rows.styles!.map((c) => (c.kind === 'all' ? 'all' : c.kind === 'text' ? c.text : null))).toEqual(PLAN_LIST.map((p) => (p.features.styleLimit === null ? 'all' : `${p.features.styleLimit} / ${TOTAL_STYLES}`)));
    expect(rows.natural!.map((c) => (c.kind === 'count' ? c.n : c.kind === 'bool' ? c.value : null))).toEqual(PLAN_LIST.map((p) => (p.features.maxImperfections > 0 ? p.features.maxImperfections : false)));
    for (const r of Object.values(rows)) expect(r.length).toBe(PLAN_LIST.length);
  });

  it('prix : mensuel et annuel dérivés de la configuration ; pas d\'annuel pour l\'offre gratuite', () => {
    expect(monthlyEuros(PLANS.starter)).toBeCloseTo(PLANS.starter.priceCents / 100);
    expect(annualEuros(PLANS.free)).toBeNull();
    for (const p of PLAN_LIST.filter((x) => x.priceCents > 0)) expect(annualEuros(p)!).toBeLessThan(monthlyEuros(p) * 12);
  });

  it('les affirmations des textes sont vraies : PDF partout, nombre total d\'écritures, grec dessiné, cyrillique pas encore', () => {
    for (const p of PLAN_LIST) expect(p.features.formats, p.id).toContain('pdf');
    expect(engine.styles.STYLES.length).toBe(TOTAL_STYLES);
    expect(PLAN_LIST.every((p) => p.features.pageSizes.includes('a4'))).toBe(true);
    const ok = (ch: string) => (engine as unknown as { glyphs?: { supports(c: string): boolean } }).glyphs?.supports(ch);
    if (ok('a') !== undefined) { expect(ok('α')).toBe(true); expect(ok('Ж')).toBe(false); }
  });

  it('faits calculés pour les textes (EN et FR)', () => {
    const e = planFacts('en'), f = planFacts('fr');
    expect([e.commercialFrom, f.commercialFrom]).toEqual(['Pro', 'Pro']);
    expect([e.noncommercial, f.noncommercial]).toEqual(['Free and Starter', 'Gratuite et Starter']);
    expect([e.pngFrom, e.zipFrom, e.sizesFrom]).toEqual(['Starter', 'Pro', 'Starter']);
    expect(e.dpiList).toBe('150 dpi (Free), 200 dpi (Starter), 300 dpi (Pro, Premium)');
    expect(f.retention).toBe('7 jours (Gratuite), 30 jours (Starter), 365 jours (Pro, Premium)');
    expect(e.freeQuota).toBe('3 welcome pages (one-time, no renewal)');
    expect(f.freeQuota).toBe('3 pages de bienvenue (offertes une seule fois, sans renouvellement)');
    expect(e.freeInks).toBe('black or blue');
    expect(f.freeInks).toBe('noir ou bleu');
    expect([e.styleCount, e.paperCount, e.penCount, e.inkCount, e.highlighterCount]).toEqual(['12', '6', '5', '3', '5']);
    expect(planLabel(PLANS.free, 'fr')).toBe('Gratuite');
    expect(planLabel(PLANS.pro, 'fr')).toBe('Pro');
  });

  it('fill : remplace les repères connus, laisse les inconnus', () => {
    expect(fill('à partir de {commercialFrom} et {inconnu}', { commercialFrom: 'Pro' })).toBe('à partir de Pro et {inconnu}');
  });
});

describe('référencement', () => {
  it('siteUrl : variable d\'environnement, sinon hébergeur, sinon local ; jamais de barre finale', () => {
    expect(siteUrl()).toBe('https://calamo.example');
    delete process.env.NEXT_PUBLIC_SITE_URL;
    expect(siteUrl()).toBe('http://localhost:3000');
    process.env.VERCEL_URL = 'abc.vercel.app';
    expect(siteUrl()).toBe('https://abc.vercel.app');
    process.env.VERCEL_PROJECT_PRODUCTION_URL = 'calamo.app';
    expect(siteUrl()).toBe('https://calamo.app');
  });

  it('métadonnées : canonique dans la langue, hreflang pour chaque langue + x-default, Open Graph, robots', () => {
    const m = buildMetadata({ locale: 'fr', path: '/pricing', title: 'Tarifs', description: 'D' });
    expect(m.alternates!.canonical).toBe('https://calamo.example/fr/pricing');
    expect(m.alternates!.languages).toEqual({ en: 'https://calamo.example/en/pricing', fr: 'https://calamo.example/fr/pricing', 'x-default': 'https://calamo.example/en/pricing' });
    expect((m.openGraph as { images: { url: string }[] }).images[0]!.url).toBe('https://calamo.example/og-fr.jpg');
    expect((m.openGraph as { locale: string }).locale).toBe('fr_FR');
    expect(m.robots).toEqual({ index: true, follow: true });
    expect(buildMetadata({ locale: 'en', path: '', title: 'T', description: 'D', noindex: true }).robots).toEqual({ index: false, follow: false });
    expect(pageUrl('en', '')).toBe('https://calamo.example/en');
  });

  it('plan du site : chaque page publique dans chaque langue avec ses alternates ; les pages légales seulement une fois complétées', () => {
    expect(legalComplete()).toBe(true);                                                    // informations de l'éditeur renseignées : pages légales indexables
    const s = sitemap();
    const urls = s.map((e) => e.url);
    expect(new Set(urls).size).toBe(urls.length);
    for (const u of urls) expect(u.startsWith('https://calamo.example/')).toBe(true);
    for (const path of PUBLIC_PATHS.filter((p) => !p.startsWith('/legal'))) for (const l of ['en', 'fr']) expect(urls).toContain(`https://calamo.example/${l}${path}`);
    for (const p of ['terms', 'privacy', 'notice']) for (const l of ['en', 'fr']) expect(urls).toContain(`https://calamo.example/${l}/legal/${p}`);
    for (const e of s) { expect(Object.keys(e.alternates!.languages!).sort()).toEqual(['en', 'fr']); }
    for (const p of PRIVATE_PATHS) expect(urls.some((u) => u.endsWith(p)), p).toBe(false);
  });

  it('robots : API et pages de compte interdites dans chaque langue, plan du site indiqué', () => {
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0]! : r.rules;
    const dis = ([] as string[]).concat(rule.disallow ?? []);
    expect(dis).toContain('/api/');
    for (const l of ['en', 'fr']) for (const p of PRIVATE_PATHS) expect(dis).toContain(`/${l}${p}`);
    expect(r.sitemap).toBe('https://calamo.example/sitemap.xml');
    expect(dis).not.toContain('/en/pricing');
  });
});

describe('informations légales', () => {
  const filled = { publisher: 'X', address: 'Y', registration: 'Z', director: 'W', email: 'a@b.c' };

  it('rien n\'est inventé : tant que l\'éditeur n\'a rien renseigné, tout est signalé comme manquant', () => {
    expect(missingLegalFields(LEGAL)).toEqual([]);
    expect(missingLegalFields({ vatRegime: 'franchise' }).sort()).toEqual(['address', 'director', 'email', 'publisher', 'registration']);
    expect(legalComplete({ ...filled, vatRegime: 'franchise' })).toBe(true);
    expect(legalComplete({ ...filled, address: ' ', vatRegime: 'franchise' })).toBe(false);
  });

  it('micro-entreprise : franchise en base de TVA par défaut (aucun numéro de TVA exigé) ; assujetti : numéro de TVA obligatoire', () => {
    expect(LEGAL.vatRegime).toBe('franchise');
    expect(missingLegalFields({ ...filled, vatRegime: 'franchise' })).toEqual([]);
    expect(missingLegalFields({ ...filled, vatRegime: 'standard' })).toEqual(['vat']);
    expect(legalComplete({ ...filled, vatRegime: 'standard', vat: 'FR00123456789' })).toBe(true);
  });
});
