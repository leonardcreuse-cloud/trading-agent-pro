import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export default function NotFound() {
  const t = useTranslations('NotFound');
  return (
    <main className="container" style={{ minHeight: '100dvh', display: 'grid', placeContent: 'center', gap: '0.75rem', maxWidth: '40rem' }}>
      <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: '2.25rem' }}>{t('title')}</h1>
      <p className="muted" style={{ margin: 0 }}>{t('body')}</p>
      <p style={{ margin: 0 }}>
        <Link href="/">{t('home')}</Link>
      </p>
    </main>
  );
}
