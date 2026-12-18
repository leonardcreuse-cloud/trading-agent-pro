import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { LegalDoc } from '@/components/marketing/LegalDoc';
import { legalComplete } from '@/config/legal';
import { routing } from '@/i18n/routing';
import { buildMetadata } from '@/lib/seo';
import styles from '../../content.module.css';

export async function generateMetadata({ params }: PageProps<'/[locale]/legal/privacy'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Legal.privacy' });
  return buildMetadata({ locale, path: '/legal/privacy', title: t('metaTitle'), description: t('metaDescription'), noindex: !legalComplete() });
}

export default async function PrivacyPage({ params }: PageProps<'/[locale]/legal/privacy'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Legal.privacy');
  return (
    <main className={`container ${styles.page}`}>
      <h1 className={styles.h1}>{t('title')}</h1>
      <LegalDoc doc="privacy" />
    </main>
  );
}
