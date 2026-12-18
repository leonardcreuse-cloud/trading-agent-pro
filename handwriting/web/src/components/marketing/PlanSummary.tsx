import { getLocale, getTranslations } from 'next-intl/server';
import { planLabel } from '@/lib/planFacts';
import { Link } from '@/i18n/navigation';
import { PLAN_LIST } from '@/config/plans';
import { quotaLabel } from './quota';
import styles from './Plans.module.css';

/** Résumé compact des offres (accueil) : nom, prix, quota. Le détail est sur la page des tarifs. */
export async function PlanSummary() {
  const t = await getTranslations('Pricing');
  const loc = (await getLocale()) === 'fr' ? 'fr' : 'en';
  return (
    <ul className={styles.summary}>
      {PLAN_LIST.map((p) => (
        <li key={p.id} data-popular={p.id === 'pro'}>
          <h3>{planLabel(p, loc)}</h3>
          <p className={styles.sumPrice}><Price cents={p.priceCents} suffix={t('perMonth')} /></p>
          <p className={styles.sumQuota}>{quotaLabel(p, t)}</p>
        </li>
      ))}
      <li className={styles.sumLink}><Link href="/pricing">{t('title')} →</Link></li>
    </ul>
  );
}

async function Price({ cents, suffix }: { cents: number; suffix: string }) {
  const locale = await getLocale();
  return <>{new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: cents % 100 === 0 ? 0 : 2 }).format(cents / 100)} <small>{suffix}</small></>;
}
