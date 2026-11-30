import type { PlanConfig } from '@/config/plans';

type T = (key: 'quotaTotal' | 'quotaMonth', values: { n: number }) => string;

/** « 3 pages de bienvenue, une seule fois » / « 150 pages par mois », depuis la configuration de l'offre. */
export function quotaLabel(p: PlanConfig, t: T): string {
  return 'pagesTotal' in p.quota ? t('quotaTotal', { n: p.quota.pagesTotal }) : t('quotaMonth', { n: p.quota.pagesPerMonth });
}
