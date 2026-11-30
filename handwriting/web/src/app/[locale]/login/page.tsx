import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { AuthForm } from '@/components/AuthForm';
import { redirect } from '@/i18n/navigation';
import { getSessionUser } from '@/lib/auth';
import styles from '@/components/Auth.module.css';
import type { Metadata } from 'next';

/** Pages de compte : jamais indexées (voir aussi robots.ts). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';   // dépend de la session : un utilisateur déjà connecté est renvoyé vers son compte

export default async function LoginPage({ params }: PageProps<'/[locale]/login'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  if (await getSessionUser().catch(() => null)) return redirect({ href: '/account', locale });
  const t = await getTranslations('Auth');
  return (
    <main className={`container ${styles.wrap}`}>
      <h1>{t('loginTitle')}</h1>
      <p className="muted">{t('loginLead')}</p>
      <AuthForm mode="login" />
    </main>
  );
}
