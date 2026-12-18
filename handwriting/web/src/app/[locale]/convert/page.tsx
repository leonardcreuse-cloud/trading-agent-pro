import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { routing } from '@/i18n/routing';
import { Studio, type Account } from '@/components/studio/Studio';
import { getSessionUser } from '@/lib/auth';
import { withUser } from '@/lib/db';
import { buildMetadata } from '@/lib/seo';
import type { QuotaWindow } from '@/config/plans';

export const dynamic = 'force-dynamic';      // dépend de la session (offre, quota restant)

export async function generateMetadata({ params }: PageProps<'/[locale]/convert'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Converter' });
  return buildMetadata({ locale, path: '/convert', title: t('title'), description: t('lead') });
}

/** Offre et quota de l'utilisateur connecté ; visiteur (ou base indisponible) : droits de l'offre gratuite, sans export. */
async function loadAccount(): Promise<Account | null> {
  try {
    const user = await getSessionUser();
    if (!user) return null;
    const u = await withUser(user.id, async (c) => (await c.query('select public.my_usage() as u')).rows[0]!.u as { plan: string; used: number; limit: number; window_kind: QuotaWindow });
    return { plan: u.plan, used: u.used, limit: u.limit, windowKind: u.window_kind };
  } catch {
    return null;
  }
}

export default async function ConvertPage({ params }: PageProps<'/[locale]/convert'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Converter');
  return (
    <main>
      <h1 className="sr-only">{t('title')}</h1>
      <Studio account={await loadAccount()} />
    </main>
  );
}
