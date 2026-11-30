import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { PricingTable } from '@/components/marketing/PricingTable';
import { routing } from '@/i18n/routing';
import { BRAND } from '@/config/brand';
import { PLAN_LIST } from '@/config/plans';
import { planFacts, fillAll } from '@/lib/planFacts';
import { buildMetadata, pageUrl } from '@/lib/seo';
import styles from '../content.module.css';

type QA = { q: string; a: string };

export async function generateMetadata({ params }: PageProps<'/[locale]/pricing'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Pricing' });
  return buildMetadata({ locale, path: '/pricing', title: t('metaTitle'), description: t('metaDescription') });
}

export default async function PricingPage({ params }: PageProps<'/[locale]/pricing'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Pricing');
  const faq = fillAll(t.raw('faq') as QA[], planFacts(locale === 'fr' ? 'fr' : 'en'));
  return (
    <main className={`container ${styles.page} ${styles.wide}`}>
      <JsonLd data={{
        '@context': 'https://schema.org', '@type': 'Product', name: BRAND.name, description: t('metaDescription'), url: pageUrl(locale, '/pricing'),
        offers: PLAN_LIST.map((p) => ({ '@type': 'Offer', name: p.name, price: (p.priceCents / 100).toFixed(2), priceCurrency: 'EUR', url: pageUrl(locale, '/pricing') })),
      }} />
      <h1 className={styles.h1}>{t('title')}</h1>
      <p className={styles.lead}>{t('lead')}</p>
      <PricingTable />
      <section aria-labelledby="billing-faq">
        <h2 id="billing-faq" className={styles.h2}>{t('faqTitle')}</h2>
        <div className={styles.qa}>
          {faq.map((x) => (<details key={x.q}><summary>{x.q}</summary><p>{x.a}</p></details>))}
        </div>
      </section>
    </main>
  );
}
