import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { routing } from '@/i18n/routing';
import { Converter } from '@/components/Converter';

export async function generateMetadata({ params }: PageProps<'/[locale]/convert'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Converter' });
  return { title: t('title'), description: t('lead') };
}

export default async function ConvertPage({ params }: PageProps<'/[locale]/convert'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  return <Converter />;
}
