import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { AuthForm } from '@/components/AuthForm';
import { PASSWORD_MIN } from '@/lib/auth/constants';
import styles from '@/components/Auth.module.css';
import type { Metadata } from 'next';

/** Pages de compte : jamais indexées (voir aussi robots.ts). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ResetPage({ params, searchParams }: PageProps<'/[locale]/reset-password'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Auth');
  const q = await searchParams;
  const token = typeof q.token === 'string' ? q.token : undefined;
  return (
    <main className={`container ${styles.wrap}`}>
      <h1>{t('resetTitle')}</h1>
      <p className="muted">{t('resetLead', { min: PASSWORD_MIN })}</p>
      <AuthForm mode="reset" token={token} />
    </main>
  );
}
