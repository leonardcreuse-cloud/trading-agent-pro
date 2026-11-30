'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { BRAND } from '@/config/brand';
import { authClient } from '@/lib/auth/client';
import styles from './Auth.module.css';

/** En-tête commun. L'état de connexion est lu côté navigateur (les pages restent statiques et rapides). */
export function SiteHeader() {
  const t = useTranslations('Auth.nav');
  const { data, isPending } = authClient.useSession();
  return (
    <header className={styles.header}>
      <nav className={`container ${styles.nav}`} aria-label="Principal">
        <Link href="/" className={styles.brand}>{BRAND.name}</Link>
        <Link href="/convert">{t('converter')}</Link>
        {isPending ? null : data ? (
          <Link href="/account">{t('account')}</Link>
        ) : (
          <>
            <Link href="/login">{t('login')}</Link>
            <Link href="/signup">{t('signup')}</Link>
          </>
        )}
      </nav>
    </header>
  );
}
