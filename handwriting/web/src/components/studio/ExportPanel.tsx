'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { PLANS, quotaPages, type PlanConfig, type QuotaWindow } from '@/config/plans';
import { BILLING_OPEN } from '@/config/site';
import { unlockedBy } from './plans-util';
import { Icon } from './icons';
import { Section } from './Gallery';
import type { RenderReq } from './useEngine';
import styles from './Studio.module.css';

export interface Account { plan: string; used: number; limit: number; windowKind: QuotaWindow }
type Gen = { state: 'idle' } | { state: 'creating' } | { state: 'rendering'; id: string; pages: number; done: number } | { state: 'done'; id: string; pages: number } | { state: 'error'; code: string; remaining?: number };
interface Hist { id: string; status: string; pages: number; title: string | null; createdAt: string; expiresAt: string }
const DPIS = [100, 150, 200, 300] as const;

export function ExportPanel({ account, plan, request, ready, dpi, onDpi, styleIds }: {
  account: Account | null; plan: PlanConfig; request: Omit<RenderReq, 'dpi'>; ready: { pages: number } | null; dpi: number; onDpi: (d: number) => void; styleIds: string[];
}) {
  const t = useTranslations('Studio.export');
  const router = useRouter();
  const [gen, setGen] = useState<Gen>({ state: 'idle' });
  const [pngPage, setPngPage] = useState(1);
  const [history, setHistory] = useState<Hist[] | null>(null);

  const loadHistory = useCallback(async () => {
    const r = await fetch('/api/convert').then((x) => (x.ok ? x.json() : null)).catch(() => null) as { conversions: Hist[] } | null;
    setHistory(r ? r.conversions.slice(0, 8) : []);
  }, []);
  useEffect(() => { if (account) { const h = setTimeout(() => { void loadHistory(); }, 0); return () => clearTimeout(h); } }, [account, loadHistory]);

  async function generate() {
    setGen({ state: 'creating' });
    try {
      const res = await fetch('/api/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...request, dpi }) });
      const data = (await res.json().catch(() => ({}))) as { id?: string; pages?: number; error?: string; details?: { window_kind?: string; remaining?: number } };
      if (!res.ok || !data.id) {
        // quota des pages de bienvenue : message dédié (toutes utilisées / pas assez pour ce document), jamais « cette période »
        const welcome = data.error === 'quota_exceeded' && data.details?.window_kind === 'lifetime';
        const remaining = data.details?.remaining ?? 0;
        setGen({ state: 'error', code: welcome ? (remaining > 0 ? 'welcome_short' : 'welcome_used') : (data.error ?? 'generic'), remaining });
        return;
      }
      const id = data.id, pages = data.pages ?? 1;
      setGen({ state: 'rendering', id, pages, done: 0 });
      let stop = false;
      const pump = async () => { while (!stop) { const r = await fetch('/api/convert/work', { method: 'POST' }).then((x) => x.json()).catch(() => ({ worked: 0 })) as { worked?: number }; if (!r.worked) await new Promise((ok) => setTimeout(ok, 1000)); } };
      const pumps = [pump(), pump()];
      for (let i = 0; i < 600; i++) {
        const st = await fetch(`/api/convert/${id}`).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { status: string; done: number; error?: string } | null;
        if (st?.status === 'done') { stop = true; setGen({ state: 'done', id, pages }); router.refresh(); void loadHistory(); break; }
        if (st?.status === 'failed') { stop = true; setGen({ state: 'error', code: st.error ?? 'failed' }); router.refresh(); break; }
        if (st) setGen({ state: 'rendering', id, pages, done: st.done });
        await new Promise((ok) => setTimeout(ok, 1200));
      }
      stop = true;
      await Promise.all(pumps);
    } catch {
      setGen({ state: 'error', code: 'generic' });
    }
  }

  async function remove(id: string) {
    if (!window.confirm(t('confirmDelete'))) return;
    await fetch(`/api/convert/${id}`, { method: 'DELETE' }).catch(() => null);
    void loadHistory();
  }

  if (!account) {
    return (
      <Section title={t('title')}>
        <div className={styles.cta}>
          <p>{t('visitor', { n: quotaPages(PLANS.free) })}</p>
          <p><Link href="/signup" className={styles.primary}>{t('signup')}</Link> <Link href="/login" className={styles.linkBtn}>{t('login')}</Link></p>
        </div>
      </Section>
    );
  }
  const busy = gen.state === 'creating' || gen.state === 'rendering';
  const fmts = plan.features.formats;
  // pages de bienvenue épuisées : on le dit avant que l'utilisateur ne clique, avec le chemin vers les offres
  const welcomeLeft = account.windowKind === 'lifetime' ? Math.max(0, account.limit - account.used) : null;
  const welcomeSpent = welcomeLeft === 0;
  return (
    <div data-testid="export-panel">
      <Section title={t('title')}>
        <p className={styles.usage} data-testid="usage">{t(account.windowKind === 'lifetime' ? 'usageTotal' : 'usageMonth', { used: account.used, limit: account.limit })}</p>
        {welcomeSpent && (
          <div className={styles.cta} data-testid="welcome-spent">
            <p><strong>{t('welcomeDone', { n: account.limit })}</strong> {BILLING_OPEN ? t('welcomeChoose') : t('welcomeSoon')}</p>
            <p><Link href="/pricing" className={styles.primary}>{t('seePlans')}</Link></p>
          </div>
        )}
        <label className={styles.field}>
          <span>{t('quality')}</span>
          <select value={dpi} onChange={(e) => onDpi(Number(e.target.value))}>
            {DPIS.map((d) => <option key={d} value={d} disabled={d > plan.features.maxDpi}>{d} dpi{d > plan.features.maxDpi ? ` · ${t('lockedBy', { plan: unlockedBy((c) => c.maxDpi >= d, styleIds) ?? '' })}` : ''}</option>)}
          </select>
        </label>
        <button type="button" className={styles.primary} onClick={generate} disabled={!ready || busy || welcomeSpent} data-testid="generate">
          {busy ? t('working') : t('generate', { pages: ready?.pages ?? 1 })}
        </button>
        {gen.state === 'rendering' && <p role="status" data-testid="gen-progress">{t('progress', { done: gen.done, pages: gen.pages })}</p>}
        {gen.state === 'error' && <p role="alert" data-testid="alert" className={styles.bad}>{gen.code === 'welcome_used' ? t('errors.welcome_used', { n: account.limit }) : gen.code === 'welcome_short' ? t('errors.welcome_short', { remaining: gen.remaining ?? 0 }) : t.has(`errors.${gen.code}` as never) ? t(`errors.${gen.code}` as never) : t('errors.generic')}</p>}
        {gen.state === 'done' && (
          <div data-testid="downloads" className={styles.downloads}>
            <p className={styles.ok}><Icon name="check" size={14} /> {t('ready', { pages: gen.pages })}</p>
            {fmts.includes('pdf') && <a className={styles.primary} href={`/api/convert/${gen.id}/download?format=pdf`} download>PDF</a>}
            {fmts.includes('png') && (
              <span className={styles.pngrow}>
                {gen.pages > 1 && <select aria-label={t('pngPage')} value={pngPage} onChange={(e) => setPngPage(Number(e.target.value))}>{Array.from({ length: gen.pages }, (_, i) => <option key={i} value={i + 1}>{t('pageN', { n: i + 1 })}</option>)}</select>}
                <a className={styles.secondary} href={`/api/convert/${gen.id}/download?format=png&page=${gen.pages > 1 ? pngPage : 1}`} download>PNG</a>
              </span>
            )}
            {fmts.includes('zip') && <a className={styles.secondary} href={`/api/convert/${gen.id}/download?format=zip`} download>ZIP</a>}
          </div>
        )}
      </Section>
      <Section title={t('history')} hint={t('historyHint', { days: plan.historyDays })}>
        {history === null ? <p className={styles.hintLine}>{t('loading')}</p> : history.length === 0 ? <p className={styles.hintLine}>{t('historyEmpty')}</p> : (
          <ul className={styles.history} data-testid="history">
            {history.map((h) => (
              <li key={h.id}>
                <span className={styles.histTitle}>{h.title ?? t('untitled')}</span>
                <span className={styles.histMeta}>{t('pagesN', { n: h.pages })} · {new Date(h.createdAt).toLocaleDateString()} · {t(`status.${h.status}` as never)}</span>
                <span className={styles.histActions}>
                  {h.status === 'done' && fmts.includes('pdf') && <a href={`/api/convert/${h.id}/download?format=pdf`} download aria-label={t('downloadPdf')} title={t('downloadPdf')}><Icon name="download" size={16} /></a>}
                  <button type="button" onClick={() => remove(h.id)} aria-label={t('delete')} title={t('delete')}><Icon name="trash" size={16} /></button>
                </span>
              </li>
            ))}
          </ul>
        )}
      </Section>
    </div>
  );
}
