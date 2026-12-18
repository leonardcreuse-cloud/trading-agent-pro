'use client';

import { useRef } from 'react';
import { useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { BRAND } from '@/config/brand';
import { authClient } from '@/lib/auth/client';
import styles from './Auth.module.css';

/** En-tête commun. L'état de connexion est lu côté navigateur (les pages restent statiques et rapides). Sur téléphone, un menu déroulant porte les liens secondaires. */
export function SiteHeader({ locale }: { locale: string }) {
  const t = useTranslations('Auth.nav');
  const n = useTranslations('Nav');
  const path = usePathname();
  const menu = useRef<HTMLDetailsElement>(null);
  const { data, isPending } = authClient.useSession();
  const other = locale === 'fr' ? 'en' : 'fr';
  const otherName = other === 'fr' ? 'Français' : 'English';
  return (
    <header className={styles.header}>
      <nav className={`container ${styles.nav}`} aria-label={n('main')}>
        <Link href="/" className={styles.brand}>{BRAND.name}</Link>
        <Link href="/convert" className={styles.navLink}>{t('converter')}</Link>
        <Link href="/pricing" className={`${styles.navLink} ${styles.hideSm}`}>{n('pricing')}</Link>
        <Link href="/faq" className={`${styles.navLink} ${styles.hideSm}`}>{n('faq')}</Link>
        {isPending ? null : data ? (
          <Link href="/account" className={styles.navLink}>{t('account')}</Link>
        ) : (
          <>
            <Link href="/login" className={`${styles.navLink} ${styles.hideSm}`}>{t('login')}</Link>
            <Link href="/signup" className={styles.signup}>{t('signup')}</Link>
          </>
        )}
        <Link href={path} locale={other} hrefLang={other} className={`${styles.lang} ${styles.hideSm}`} aria-label={n('switchTo', { language: otherName })} lang={other}>{other.toUpperCase()}</Link>
        <details className={styles.menu} ref={menu} data-testid="mobile-menu">
          <summary aria-label={n('menu')}><span aria-hidden="true">☰</span><span className="sr-only">{n('menu')}</span></summary>
          <div className={styles.menuPanel} onClick={(e) => { if ((e.target as HTMLElement).closest('a')) menu.current?.removeAttribute('open'); }}>
            <Link href="/pricing">{n('pricing')}</Link>
            <Link href="/faq">{n('faq')}</Link>
            {!isPending && !data && <Link href="/login">{t('login')}</Link>}
            <Link href={path} locale={other} hrefLang={other} lang={other}>{otherName}</Link>
          </div>
        </details>
      </nav>
    </header>
  );
}
