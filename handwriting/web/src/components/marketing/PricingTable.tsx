'use client';

import { useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { PAGE_PACKS, PLAN_LIST, annualDiscountPercent } from '@/config/plans';
import { planLabel } from '@/lib/planFacts';
import { BILLING_OPEN } from '@/config/site';
import { LEGAL } from '@/config/legal';
import { CellView } from './PlanCells';
import { CARD_ROWS, annualEuros, monthlyEuros, planRows } from './planData';
import { quotaLabel } from './quota';
import styles from './Plans.module.css';

/** Cartes d'offres (mensuel / annuel) puis tableau comparatif. Tout vient de `plans.ts`. */
export function PricingTable() {
  const t = useTranslations('Pricing');
  const locale = useLocale();
  const loc = locale === 'fr' ? 'fr' : 'en';
  const [annual, setAnnual] = useState(false);
  const money = (n: number) => new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', minimumFractionDigits: Number.isInteger(n) ? 0 : 2 }).format(n);
  const rows = planRows();
  const pack = PAGE_PACKS[0];
  const maxDiscount = Math.max(0, ...PLAN_LIST.map((p) => annualDiscountPercent(p.id) ?? 0));      // « jusqu'à −33 % » : calculé, jamais saisi
  return (
    <div>
      <div className={styles.toggle} role="group" aria-label={t('title')}>
        <button type="button" aria-pressed={!annual} onClick={() => setAnnual(false)} data-testid="billing-monthly">{t('monthly')}</button>
        <button type="button" aria-pressed={annual} onClick={() => setAnnual(true)} data-testid="billing-annual">{t('annual')} <span className={styles.badge}>{t('annualHint', { n: maxDiscount })}</span></button>
      </div>

      <ul className={styles.cards}>
        {PLAN_LIST.map((p, i) => {
          const a = annualEuros(p);
          const shown = annual && a !== null ? a / 12 : monthlyEuros(p);
          return (
            <li key={p.id} className={styles.plan} data-popular={p.id === 'pro'} data-testid={`plan-${p.id}`}>
              {p.id === 'pro' && <p className={styles.popular}>{t('popular')}</p>}
              <h2>{planLabel(p, loc)}</h2>
              <p className={styles.price}>
                {money(shown)} <small>{t('perMonth')}</small>
              </p>
              <p className={styles.billed}>{annual && a !== null ? t('billedAnnually', { price: money(a) }) : ' '}</p>
              <p className={styles.quota}>{quotaLabel(p, t)}</p>
              <dl className={styles.facts}>
                {CARD_ROWS.map((id) => {
                  const row = rows.find((r) => r.id === id)!;
                  return <div key={id}><dt>{t(`rows.${id}`)}</dt><dd><CellView cell={row.cells[i]!} /></dd></div>;
                })}
              </dl>
              {p.priceCents === 0
                ? <Link href="/convert" className={styles.cta}>{t('ctaFree')}</Link>
                : BILLING_OPEN
                  ? <Link href={{ pathname: '/signup', query: { plan: p.id } }} className={styles.cta}>{t('ctaPaid', { plan: p.name })}</Link>
                  : <Link href="/signup" className={styles.ctaGhost}>{t('ctaSoon')}</Link>}
            </li>
          );
        })}
      </ul>
      {!BILLING_OPEN && <p className={styles.soon} role="note">{t('billingSoon')}</p>}
      <p className={styles.tax}>{t(LEGAL.vatRegime === 'franchise' ? 'taxNoteFranchise' : 'taxNoteStandard')}</p>

      <h2 className={styles.h2}>{t('compareTitle')}</h2>
      <div className={styles.tableWrap} role="region" aria-label={t('compareTitle')} tabIndex={0}>
        <table className={styles.table}>
          <caption className="sr-only">{t('compareTitle')}</caption>
          <thead>
            <tr><th scope="col">{t('feature')}</th>{PLAN_LIST.map((p) => <th scope="col" key={p.id}>{planLabel(p, loc)}</th>)}</tr>
          </thead>
          <tbody>
            <tr><th scope="row">{t('rows.pages')}</th>{PLAN_LIST.map((p) => <td key={p.id}>{quotaLabel(p, t)}</td>)}</tr>
            {rows.map((r) => (
              <tr key={r.id}><th scope="row">{t(`rows.${r.id as 'perDocument'}`)}</th>{r.cells.map((c, i) => <td key={PLAN_LIST[i]!.id}><CellView cell={c} /></td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      {pack && BILLING_OPEN && (                              /* les packs de pages ne sont annoncés que lorsqu'ils existent (paiement ouvert) */
        <aside className={styles.packs}>
          <h2>{t('packsTitle')}</h2>
          <p>{t('packsBody', { pages: pack.pages, price: money(pack.priceCents / 100), months: pack.validMonths })}</p>
        </aside>
      )}
    </div>
  );
}
