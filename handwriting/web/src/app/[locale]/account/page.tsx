import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { redirect } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { getSessionUser } from '@/lib/auth';
import { withUser } from '@/lib/db';
import { getPlan, type QuotaWindow } from '@/config/plans';
import { planLabel } from '@/lib/planFacts';
import { Link } from '@/i18n/navigation';
import { AccountActions } from '@/components/AccountActions';
import { setMarketing } from './actions';
import styles from '@/components/Auth.module.css';
import type { Metadata } from 'next';

/** Pages de compte : jamais indexées (voir aussi robots.ts). */
export const metadata: Metadata = { robots: { index: false, follow: false } };

export const dynamic = 'force-dynamic';

interface Usage { plan: string; window_kind: QuotaWindow; used: number; limit: number }

export default async function AccountPage({ params }: PageProps<'/[locale]/account'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const user = await getSessionUser();
  if (!user) return redirect({ href: '/login', locale });
  const t = await getTranslations('Auth.account');
  const { usage, marketing } = await withUser(user.id, async (c) => ({
    usage: (await c.query('select public.my_usage() as u')).rows[0]!.u as Usage,
    marketing: (await c.query('select marketing_opt_in from public.profiles where id = $1', [user.id])).rows[0]?.marketing_opt_in as boolean,
  }));
  const plan = getPlan(usage.plan);
  return (
    <main className={`container ${styles.wrap}`}>
      <h1>{t('title')}</h1>
      <div className={styles.card}>
        <div className={styles.row}><span>{t('emailLabel')}</span><strong>{user.email} {user.emailVerified ? `(${t('verifiedYes')})` : ''}</strong></div>
        <div className={styles.row}><span>{t('plan')}</span><strong data-testid="plan">{plan ? planLabel(plan, locale === 'fr' ? 'fr' : 'en') : usage.plan}</strong></div>
        <p data-testid="usage">{t(usage.window_kind === 'lifetime' ? 'usageTotal' : 'usageMonth', { used: usage.used, limit: usage.limit })}</p>
        {usage.window_kind === 'lifetime' && <p><Link href="/pricing" data-testid="see-plans">{t('seePlans')}</Link></p>}
      </div>
      <form action={setMarketing} className={styles.card} style={{ marginTop: '1rem' }}>
        <h2>{t('preferences')}</h2>
        <label className={styles.check}><input type="checkbox" name="marketing" defaultChecked={marketing} /><span>{t('marketing')}</span></label>
        <button type="submit" className={styles.button}>{t('save')}</button>
      </form>
      <AccountActions />
    </main>
  );
}
