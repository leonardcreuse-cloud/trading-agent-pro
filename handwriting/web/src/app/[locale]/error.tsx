'use client';

import { useEffect } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

/** Erreur imprévue dans une page : message sobre dans la langue du visiteur, nouvel essai, référence à communiquer au support (jamais de détail technique). */
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('Errors');
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="container" style={{ minHeight: '70dvh', display: 'grid', placeContent: 'center', gap: '0.75rem', maxWidth: '40rem' }}>
      <h1 style={{ margin: 0, fontFamily: 'var(--font-serif)', fontSize: '2.25rem' }}>{t('title')}</h1>
      <p className="muted" style={{ margin: 0 }} role="alert">{t('body')}</p>
      {error.digest && <p className="muted" style={{ margin: 0, fontSize: '0.85rem' }}>{t('reference', { code: error.digest })}</p>}
      <p style={{ margin: 0, display: 'flex', gap: '1rem', alignItems: 'center' }}>
        <button type="button" onClick={reset} style={{ background: 'var(--accent)', color: 'var(--accent-ink)', border: 0, borderRadius: 10, padding: '10px 16px', font: 'inherit', cursor: 'pointer' }}>{t('retry')}</button>
        <Link href="/">{t('home')}</Link>
      </p>
    </main>
  );
}
