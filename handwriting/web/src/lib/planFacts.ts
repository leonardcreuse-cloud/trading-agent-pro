import { HIGHLIGHTER_COLORS, INK_IDS, PAPER_IDS, PEN_IDS, PLAN_LIST, TOTAL_STYLES, type PlanConfig } from '@/config/plans';
import { BRAND } from '@/config/brand';

export type Loc = 'en' | 'fr';

/**
 * Faits sur les offres, calculés depuis `plans.ts`, pour les textes du site (accueil, FAQ, mentions, CGU).
 * Un texte écrit « à partir de {commercialFrom} » ne peut donc jamais contredire la configuration réelle des offres.
 */
const INK_NAME: Record<Loc, Record<string, string>> = { en: { noir: 'black', bleu: 'blue', rouge: 'red' }, fr: { noir: 'noir', bleu: 'bleu', rouge: 'rouge' } };
const OR: Record<Loc, string> = { en: 'or', fr: 'ou' };
const AND: Record<Loc, string> = { en: 'and', fr: 'et' };

/** Nom affiché d'une offre : « Gratuite » / « Free » pour l'offre sans prix, le nom de l'offre sinon. */
export const planLabel = (p: PlanConfig, loc: Loc): string => (p.id === 'free' ? (loc === 'fr' ? 'Gratuite' : 'Free') : p.name);

const join = (items: string[], word: string): string => (items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} ${word} ${items[items.length - 1]}`);

/** « 7 jours (Gratuite), 30 jours (Starter), 365 jours (Pro, Premium) » : les offres de même valeur sont regroupées. */
function grouped<T>(plans: readonly PlanConfig[], loc: Loc, value: (p: PlanConfig) => T, fmt: (v: T) => string): string {
  const groups = new Map<string, string[]>();
  for (const p of plans) { const k = fmt(value(p)); groups.set(k, [...(groups.get(k) ?? []), planLabel(p, loc)]); }
  return [...groups].map(([v, names]) => `${v} (${names.join(', ')})`).join(', ');
}

const firstWith = (plans: readonly PlanConfig[], test: (p: PlanConfig) => boolean, loc: Loc): string => { const p = plans.find(test); return p ? planLabel(p, loc) : '—'; };

function quotaText(p: PlanConfig, loc: Loc): string {
  if ('pagesTotal' in p.quota) {          // pages de bienvenue : offertes une seule fois, sans renouvellement
    const n = p.quota.pagesTotal;
    return loc === 'fr' ? `${n} page${n > 1 ? 's' : ''} de bienvenue (offertes une seule fois, sans renouvellement)` : `${n} welcome page${n === 1 ? '' : 's'} (one-time, no renewal)`;
  }
  const n = p.quota.pagesPerMonth;
  return loc === 'fr' ? `${n} page${n > 1 ? 's' : ''} par mois` : `${n} page${n === 1 ? '' : 's'} per month`;
}

export function planFacts(loc: Loc, plans: readonly PlanConfig[] = PLAN_LIST): Record<string, string> {
  const free = plans.find((p) => p.priceCents === 0) ?? plans[0]!;
  const unit = (days: number) => (loc === 'fr' ? `${days} jour${days > 1 ? 's' : ''}` : `${days} day${days === 1 ? '' : 's'}`);
  return {
    brand: BRAND.name,
    styleCount: String(TOTAL_STYLES), paperCount: String(PAPER_IDS.length), penCount: String(PEN_IDS.length), inkCount: String(INK_IDS.length), highlighterCount: String(HIGHLIGHTER_COLORS.length),
    commercialFrom: firstWith(plans, (p) => p.features.commercialUse, loc),
    noncommercial: join(plans.filter((p) => !p.features.commercialUse).map((p) => planLabel(p, loc)), AND[loc]),
    pngFrom: firstWith(plans, (p) => p.features.formats.includes('png'), loc),
    zipFrom: firstWith(plans, (p) => p.features.formats.includes('zip'), loc),
    sizesFrom: firstWith(plans, (p) => p.features.pageSizes.length > 1, loc),
    freeQuota: quotaText(free, loc),
    freeStyles: String(free.features.styleLimit ?? TOTAL_STYLES),
    freePapers: String(free.features.papers.length),
    freeInks: join(free.features.inks.map((i) => INK_NAME[loc][i] ?? i), OR[loc]),
    dpiList: grouped(plans, loc, (p) => p.features.maxDpi, (v) => `${v} dpi`),
    retention: grouped(plans, loc, (p) => p.historyDays, unit),
  };
}

/** Remplace {nom} par sa valeur ; un nom inconnu est laissé tel quel (et repéré par le test des messages). */
export function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => vars[k] ?? m);
}
export const fillAll = <T extends Record<string, unknown>>(items: T[], vars: Record<string, string>): T[] =>
  items.map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, typeof v === 'string' ? fill(v, vars) : Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? fill(x, vars) : x)) : v])) as T);
