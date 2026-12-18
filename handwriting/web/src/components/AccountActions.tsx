'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { authClient, errorKey } from '@/lib/auth/client';
import styles from './Auth.module.css';

export function AccountActions() {
  const t = useTranslations('Auth.account');
  const te = useTranslations('Auth.errors');
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function logout() {
    await authClient.signOut();
    router.push('/');
    router.refresh();
  }

  async function remove(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get('password') ?? '');
    setBusy(true);
    setError(null);
    try {
      const r = await authClient.deleteUser({ password });
      if (r.error) { setError(te(errorKey(r.error), { min: 10 })); return; }
      router.push('/');
      router.refresh();
    } catch {
      setError(te('generic'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <p style={{ marginTop: '1rem' }}><button type="button" className={styles.button} onClick={logout}>{t('logout')}</button></p>
      <form method="post" onSubmit={remove} className={styles.card} style={{ marginTop: '2rem' }}>
        <h2>{t('dangerTitle')}</h2>
        <p className="muted">{t('dangerBody')}</p>
        <label className={styles.field}><span>{t('dangerPassword')}</span><input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p role="alert" data-testid="auth-error" className={styles.error}>{error}</p>}
        <button type="submit" className={`${styles.button} ${styles.danger}`} disabled={busy}>{t('dangerButton')}</button>
      </form>
    </>
  );
}
