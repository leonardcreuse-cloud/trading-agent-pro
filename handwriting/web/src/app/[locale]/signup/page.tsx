import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import { AuthForm } from '@/components/AuthForm';
import { signupOpen } from '@/lib/auth/mailer';
import { getSessionUser } from '@/lib/auth';
import { redirect } from '@/i18n/navigation';
import { PLANS, quotaPages } from '@/config/plans';
import styles from '@/components/Auth.module.css';
import type { Metadata } from 'next';

/** Pages de compte : jamais indexées (voir aussi robots.ts). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';   // dépend de la configuration d'envoi d'e-mails du serveur

export default async function SignupPage({ params }: PageProps<'/[locale]/signup'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  if (await getSessionUser().catch(() => null)) return redirect({ href: '/account', locale });       // déjà connecté : « Me prévenir » mène au compte (préférences)
  const t = await getTranslations('Auth');
  const open = signupOpen();
  return (
    <main className={`container ${styles.wrap}`}>
      <h1>{open ? t('signupTitle') : t('signupClosedTitle')}</h1>
      <p className="muted">{open ? t('signupLead', { n: quotaPages(PLANS.free) }) : t('signupClosedBody')}</p>
      {open && <AuthForm mode="signup" />}
    </main>
  );
}
