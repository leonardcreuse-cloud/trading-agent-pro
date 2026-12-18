import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { BRAND } from '@/config/brand';
import { LEGAL } from '@/config/legal';
import styles from './SiteFooter.module.css';

export async function SiteFooter({ locale }: { locale: string }) {
  const t = await getTranslations('Footer');
  const other = locale === 'fr' ? 'en' : 'fr';
  return (
    <footer className={styles.footer}>
      <div className={`container ${styles.grid}`}>
        <div>
          <p className={styles.brand}>{BRAND.name}</p>
          <p className={styles.tag}>{t('tagline')}</p>
        </div>
        <nav aria-label={t('product')}>
          <h2>{t('product')}</h2>
          <ul>
            <li><Link href="/convert">{t('converter')}</Link></li>
            <li><Link href="/pricing">{t('pricing')}</Link></li>
            <li><Link href="/faq">{t('faq')}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t('legal')}>
          <h2>{t('legal')}</h2>
          <ul>
            <li><Link href="/legal/terms">{t('terms')}</Link></li>
            <li><Link href="/legal/privacy">{t('privacy')}</Link></li>
            <li><Link href="/legal/notice">{t('notice')}</Link></li>
          </ul>
        </nav>
        <nav aria-label={t('language')}>
          <h2>{t('language')}</h2>
          <ul>
            <li><Link href="/" locale={other} hrefLang={other} lang={other}>{other === 'fr' ? 'Français' : 'English'}</Link></li>
          </ul>
        </nav>
      </div>
      <p className={`container ${styles.copy}`}>© {new Date().getFullYear()} {LEGAL.publisher ?? BRAND.name}. {t('rights')}</p>
    </footer>
  );
}
