'use client';

import { useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { authClient, errorKey } from '@/lib/auth/client';
import { PASSWORD_MIN } from '@/lib/auth/constants';
import styles from './Auth.module.css';

type Mode = 'signup' | 'login' | 'forgot' | 'reset';

export function AuthForm({ mode, token }: { mode: Mode; token?: string }) {
  const t = useTranslations('Auth');
  const locale = useLocale();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<'signup' | 'forgot' | 'reset' | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email') ?? '').trim();
    const password = String(f.get('password') ?? '');
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signup') {
        const r = await authClient.signUp.email({ name: String(f.get('name') ?? '').trim() || email.split('@')[0]!, email, password, callbackURL: `/${locale}/account` });
        if (r.error) { setError(t(`errors.${errorKey(r.error)}`, { min: PASSWORD_MIN })); return; }
        setDone('signup');
      } else if (mode === 'login') {
        const r = await authClient.signIn.email({ email, password });
        if (r.error) { setError(t(`errors.${errorKey(r.error)}`, { min: PASSWORD_MIN })); return; }
        router.push('/account');
        router.refresh();
      } else if (mode === 'forgot') {
        const r = await authClient.requestPasswordReset({ email, redirectTo: `${window.location.origin}/${locale}/reset-password` });
        if (r.error && r.error.status === 429) { setError(t('errors.tooMany')); return; }
        setDone('forgot');                                    // même réponse que l'adresse existe ou non
      } else {
        const r = await authClient.resetPassword({ newPassword: password, token: token ?? '' });
        if (r.error) { setError(r.error.code === 'INVALID_TOKEN' ? t('resetInvalid') : t(`errors.${errorKey(r.error)}`, { min: PASSWORD_MIN })); return; }
        setDone('reset');
      }
    } catch {
      setError(t('errors.generic'));
    } finally {
      setBusy(false);
    }
  }

  if (done === 'signup' || done === 'forgot') {
    const k = done === 'signup' ? 'checkInbox' : 'resetSent';
    return (
      <div className={styles.card} role="status" data-testid="auth-done">
        <h2>{t(`${k}Title`)}</h2>
        <p>{t(`${k}Body`)}</p>
      </div>
    );
  }
  if (done === 'reset') {
    return (
      <div className={styles.card} role="status" data-testid="auth-done">
        <h2>{t('resetDoneTitle')}</h2>
        <p>{t('resetDoneBody')}</p>
        <Link href="/login" className={styles.button}>{t('login')}</Link>
      </div>
    );
  }
  if (mode === 'reset' && !token) return <div className={styles.card}><p className={styles.error}>{t('resetInvalid')}</p><Link href="/forgot-password">{t('forgotTitle')}</Link></div>;

  return (
    // method="post" : si le formulaire est soumis avant l'hydratation, le mot de passe ne doit JAMAIS finir dans l'URL (GET par défaut)
    <form method="post" onSubmit={submit} className={styles.card}>
      {mode === 'signup' && (
        <label className={styles.field}><span>{t('name')}</span><input name="name" type="text" autoComplete="name" required maxLength={80} /></label>
      )}
      {mode !== 'reset' && (
        <label className={styles.field}><span>{t('email')}</span><input name="email" type="email" autoComplete="email" required maxLength={254} /></label>
      )}
      {mode !== 'forgot' && (
        <label className={styles.field}>
          <span>{mode === 'reset' ? t('newPassword') : t('password')}</span>
          <input name="password" type="password" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required minLength={mode === 'login' ? undefined : PASSWORD_MIN} maxLength={128} />
        </label>
      )}
      {mode === 'signup' && <label className={styles.check}><input type="checkbox" required /><span>{t.rich('consent', { terms: (c) => <Link href="/legal/terms" target="_blank" rel="noopener">{c}</Link>, privacy: (c) => <Link href="/legal/privacy" target="_blank" rel="noopener">{c}</Link> })}</span></label>}
      {error && <p role="alert" data-testid="auth-error" className={styles.error}>{error}</p>}
      <button type="submit" className={styles.button} disabled={busy}>
        {busy ? t('working') : mode === 'signup' ? t('signup') : mode === 'login' ? t('login') : mode === 'forgot' ? t('sendLink') : t('savePassword')}
      </button>
      <p className={styles.links}>
        {mode === 'login' && <><Link href="/forgot-password">{t('forgot')}</Link><span>{t('noAccount')} <Link href="/signup">{t('signup')}</Link></span></>}
        {mode === 'signup' && <span>{t('haveAccount')} <Link href="/login">{t('login')}</Link></span>}
        {(mode === 'forgot' || mode === 'reset') && <Link href="/login">{t('backToLogin')}</Link>}
      </p>
    </form>
  );
}
