import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { AuthForm } from '@/components/AuthForm';
import styles from '@/components/Auth.module.css';
import type { Metadata } from 'next';

/** Pages de compte : jamais indexées (voir aussi robots.ts). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function ForgotPage({ params }: PageProps<'/[locale]/forgot-password'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Auth');
  return (
    <main className={`container ${styles.wrap}`}>
      <h1>{t('forgotTitle')}</h1>
      <p className="muted">{t('forgotLead')}</p>
      <AuthForm mode="forgot" />
    </main>
  );
}
