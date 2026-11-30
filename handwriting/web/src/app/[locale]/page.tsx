import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import styles from './page.module.css';
import { BRAND } from '@/config/brand';

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Home');
  const c = await getTranslations('Common');
  return (
    <main className={`container ${styles.main}`}>
      <p className={styles.eyebrow}>{t('eyebrow')}</p>
      <h1 className={styles.title}>{t('title')}</h1>
      <p className={styles.lead}>{t('lead', { brand: BRAND.name })}</p>
      <p className={`muted ${styles.soon}`}>{t('soon')}</p>
      <p>
        <Link href="/convert" className={styles.cta}>
          {t('cta')}
        </Link>
      </p>
      <nav aria-label={c('language')} className={styles.lang}>
        <Link href="/" locale="en" hrefLang="en" aria-current={locale === 'en' ? 'true' : undefined}>
          {c('english')}
        </Link>
        <Link href="/" locale="fr" hrefLang="fr" aria-current={locale === 'fr' ? 'true' : undefined}>
          {c('french')}
        </Link>
      </nav>
    </main>
  );
}
