import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { routing } from '@/i18n/routing';
import { planFacts, fillAll } from '@/lib/planFacts';
import { buildMetadata } from '@/lib/seo';
import styles from '../content.module.css';

type QA = { q: string; a: string };

export async function generateMetadata({ params }: PageProps<'/[locale]/faq'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Faq' });
  return buildMetadata({ locale, path: '/faq', title: t('metaTitle'), description: t('metaDescription') });
}

export default async function FaqPage({ params }: PageProps<'/[locale]/faq'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Faq');
  const items = fillAll(t.raw('items') as QA[], planFacts(locale === 'fr' ? 'fr' : 'en'));
  return (
    <main className={`container ${styles.page}`}>
      <JsonLd data={{ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map((x) => ({ '@type': 'Question', name: x.q, acceptedAnswer: { '@type': 'Answer', text: x.a } })) }} />
      <h1 className={styles.h1}>{t('title')}</h1>
      <p className={styles.lead}>{t('lead')}</p>
      <div className={styles.qa}>
        {items.map((x) => (<details key={x.q}><summary>{x.q}</summary><p>{x.a}</p></details>))}
      </div>
    </main>
  );
}
