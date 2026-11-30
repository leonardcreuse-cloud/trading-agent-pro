import type { PlanConfig } from '@/config/plans';

type T = (key: 'quotaDay' | 'quotaMonth', values: { n: number }) => string;

/** « 2 pages par jour » / « 100 pages par mois », depuis la configuration de l'offre. */
export function quotaLabel(p: PlanConfig, t: T): string {
  return 'pagesPerDay' in p.quota ? t('quotaDay', { n: p.quota.pagesPerDay }) : t('quotaMonth', { n: p.quota.pagesPerMonth });
}
