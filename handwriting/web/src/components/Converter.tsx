'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import { ANNOTATION_KINDS, HIGHLIGHTER_COLORS, PAPER_IDS, PEN_IDS, PLAN_LIST, PLANS, getPlan, type AnnotationKind, type ExportFormat, type PlanConfig } from '@/config/plans';
import { capabilities, checkRequest, type ConvertRequest } from '@/lib/converter/policy';
import styles from './Converter.module.css';

/** Un visiteur non connecté a les droits de l'offre gratuite ; la logique de droits est celle du serveur (src/lib/converter/policy.ts), qui fait foi. */
export interface Account { plan: string; used: number; limit: number; windowKind: 'day' | 'period' }
const DPIS = [100, 150, 200, 300] as const;
const INKS = ['noir', 'bleu', 'rouge'] as const;
const MARKS: Record<AnnotationKind, [string, string]> = { hl: ['==', '=='], ul: ['++', '++'], st: ['~~', '~~'], ci: ['{{', '}}'], bx: ['[[', ']]'] };
const COLOR_CSS: Record<string, string> = { yellow: '#ffe814', pink: '#ff69b9', green: '#73ec4b', blue: '#46c0ff', orange: '#ff9e26' };

const SAMPLE_FR = `La Révolution industrielle

La ==machine à vapeur== de Watt (1769) transforme profondément l'économie : usines, chemins de fer et villes tentaculaires apparaissent en moins d'un siècle.

1. Les causes
- Une agriculture plus productive
- Des capitaux et du charbon en abondance
- Une population en forte croissance

À retenir : ==le monde du travail change durablement==.`;
const SAMPLE_EN = `The Industrial Revolution

Watt's ==steam engine== (1769) profoundly transforms the economy: factories, railways and sprawling cities appear in less than a century.

1. The causes
- More productive farming
- Plentiful capital and coal
- A fast-growing population

Remember: ==the world of work changes for good==.`;

interface Meta { styles: { id: string; name: string; sub: string }[]; papers: { id: string }[] }
type Locked = { type: AnnotationKind; arg?: string };
type Gen = { state: 'idle' } | { state: 'creating' } | { state: 'rendering'; id: string; pages: number; done: number } | { state: 'done'; id: string; pages: number } | { state: 'error'; code: string };
type Result = { pages: number; page: number; integrity: boolean; tokens: number; unsupported: string[]; locked: Locked[] };

/** Offre la plus basse qui accorde une capacité (pour l'afficher sur ce qui est verrouillé). */
function unlockedBy(test: (caps: ReturnType<typeof capabilities>, plan: PlanConfig) => boolean, styleIds: string[]): string | null {
  const p = PLAN_LIST.find((pl) => test(capabilities(pl, styleIds), pl));
  return p ? p.name : null;
}

export function Converter({ account }: { account: Account | null }) {
  const t = useTranslations('Converter');
  const locale = useLocale();
  const [text, setText] = useState(locale === 'fr' ? SAMPLE_FR : SAMPLE_EN);
  const [style, setStyle] = useState('semi');
  const [paper, setPaper] = useState<(typeof PAPER_IDS)[number]>('ruled');
  const [pen, setPen] = useState<(typeof PEN_IDS)[number]>('ballpoint');
  const [ink, setInk] = useState<(typeof INKS)[number]>('bleu');
  const [mode, setMode] = useState<'scan' | 'photo'>('scan');
  const [settings, setSettings] = useState({ size: 1, slantOffset: 0, pressure: 1 });
  const [meta, setMeta] = useState<Meta | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [doneKey, setDoneKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [exportDpi, setExportDpi] = useState<number>(Math.min(150, getPlan(account?.plan ?? 'free')?.features.maxDpi ?? 150));
  const [gen, setGen] = useState<Gen>({ state: 'idle' });
  const [pngPage, setPngPage] = useState(1);
  const canvas = useRef<HTMLCanvasElement>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const worker = useRef<Worker | null>(null);
  const seq = useRef(0);

  const styleIds = useMemo(() => meta?.styles.map((s) => s.id) ?? [], [meta]);
  const plan = getPlan(account?.plan ?? 'free') ?? PLANS.free;
  const caps = useMemo(() => capabilities(plan, styleIds), [plan, styleIds]);

  // Worker : une instance pour la vie de la page
  useEffect(() => {
    const w = new Worker('/preview-worker.js');
    worker.current = w;
    w.onmessage = (e: MessageEvent) => {
      const m = e.data as { id: number; key: string; type: string; meta?: Meta; message?: string; bitmap?: ImageBitmap } & Result;
      if (m.type === 'meta') { setMeta(m.meta!); return; }
      if (m.id !== seq.current) { m.bitmap?.close(); return; }          // résultat périmé : une saisie plus récente est en cours
      if (m.type === 'error') { setError(m.message ?? ''); setDoneKey(m.key); return; }
      const c = canvas.current;
      if (c && m.bitmap) { c.width = m.bitmap.width; c.height = m.bitmap.height; c.getContext('2d')?.drawImage(m.bitmap, 0, 0); m.bitmap.close(); }
      setResult({ pages: m.pages, page: m.page, integrity: m.integrity, tokens: m.tokens, unsupported: m.unsupported, locked: m.locked });
      setError(null);
      setDoneKey(m.key);
    };
    w.onerror = () => { setError('worker'); };
    w.postMessage({ id: 0, type: 'meta' });
    return () => { w.terminate(); worker.current = null; };
  }, []);

  const request = useMemo<ConvertRequest>(() => ({
    text: text.length ? text : ' ', style, paper, pen, ink, mode, dpi: 100, marks: true, markdown: false, settings,
  }), [text, style, paper, pen, ink, mode, settings]);

  // Droits : mêmes règles que le serveur. Les options sont contrôlées ici ; les annotations par le Worker (listMarks vit dans le moteur).
  const key = useMemo(() => JSON.stringify(request), [request]);
  const violations = useMemo(() => {
    if (!meta) return [];
    const c = checkRequest(plan.id, request, { engineStyleIds: styleIds, listMarks: () => [] });
    return c.ok ? [] : c.violations;
  }, [request, meta, styleIds, plan.id]);
  const busy = !meta || (violations.length === 0 && doneKey !== key);

  // Aperçu : rendu dans le Worker, avec temporisation ; seul le résultat de la dernière saisie est affiché
  useEffect(() => {
    if (!meta || !worker.current || violations.length) return;
    const id = ++seq.current;
    const allow = { kinds: [...caps.annotations], colors: [...caps.highlighterColors] };
    const h = setTimeout(() => worker.current?.postMessage({ id, key, type: 'render', req: { ...request, watermark: plan.features.watermark }, page: 0, allow }), 350);
    return () => clearTimeout(h);
  }, [request, meta, violations, key, caps, plan.features.watermark]);


  const router = useRouter();
  async function generate() {
    setGen({ state: 'creating' });
    try {
      const res = await fetch('/api/convert', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...request, dpi: exportDpi }) });
      const data = (await res.json().catch(() => ({}))) as { id?: string; pages?: number; error?: string };
      if (!res.ok || !data.id) { setGen({ state: 'error', code: data.error ?? 'generic' }); return; }
      const id = data.id, pages = data.pages ?? 1;
      setGen({ state: 'rendering', id, pages, done: 0 });
      let stop = false;
      const pump = async () => { while (!stop) { const r = await fetch('/api/convert/work', { method: 'POST' }).then((x) => x.json()).catch(() => ({ worked: 0 })) as { worked?: number }; if (!r.worked) await new Promise((ok) => setTimeout(ok, 1000)); } };
      const pumps = [pump(), pump()];                         // 2 pages en parallèle
      for (let i = 0; i < 600; i++) {
        const st = await fetch(`/api/convert/${id}`).then((x) => (x.ok ? x.json() : null)).catch(() => null) as { status: string; done: number; error?: string } | null;
        if (st?.status === 'done') { stop = true; setGen({ state: 'done', id, pages }); router.refresh(); break; }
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

  const wrap = useCallback((kind: AnnotationKind, color?: string) => {
    const el = area.current;
    if (!el) return;
    const [o, c] = MARKS[kind];
    const open = kind === 'hl' && color && color !== 'yellow' ? `${o}${color}:` : o;
    const a = el.selectionStart, b = el.selectionEnd;
    const next = text.slice(0, a) + open + text.slice(a, b) + c + text.slice(b);
    setText(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + open.length, b + open.length); });
  }, [text]);

  const lockLabel = (name: string | null) => (name ? ` · ${t('lockedBy', { plan: name })}` : '');
  const nameOf = (list: Meta['styles'], id: string) => list.find((s) => s.id === id)?.name ?? id;
  const styleName = (id: string) => { try { return t(`styles.${id}.name` as never); } catch { return nameOf(meta?.styles ?? [], id); } };
  const slider = (key: 'size' | 'slantOffset' | 'pressure', min: number, max: number, step: number, label: string) => (
    <label className={styles.slider}>
      <span>{label}</span>
      <input type="range" min={min} max={max} step={step} value={settings[key]} onChange={(e) => setSettings((s) => ({ ...s, [key]: Number(e.target.value) }))} />
    </label>
  );

  return (
    <main className={`container ${styles.page}`}>
      <header className={styles.head}>
        <Link href="/" className={styles.back}>← Manuscrit</Link>
        <h1>{t('title')}</h1>
        <p className="muted">{t('lead')}</p>
      </header>
      <noscript><p>{t('needsJs')}</p></noscript>

      <div className={styles.grid}>
        <section className={styles.panel} aria-label={t('textLabel')}>
          <div className={styles.row}>
            <label htmlFor="text" className={styles.label}>{t('textLabel')}</label>
            <span className={styles.actions}>
              <button type="button" className={styles.link} onClick={() => setText(locale === 'fr' ? SAMPLE_FR : SAMPLE_EN)}>{t('loadSample')}</button>
              <button type="button" className={styles.link} onClick={() => setText('')}>{t('clear')}</button>
            </span>
          </div>
          <div className={styles.tools} role="toolbar" aria-label={t('annotationsTitle')}>
            {ANNOTATION_KINDS.map((k) => {
              const allowed = caps.annotations.includes(k);
              return (
                <button key={k} type="button" className={styles.tool} disabled={!allowed} onClick={() => wrap(k)}
                  title={allowed ? t(`ann.${k}`) : t(`ann.${k}`) + lockLabel(unlockedBy((c) => c.annotations.includes(k), styleIds))}>
                  {t(`ann.${k}`)}
                </button>
              );
            })}
            <span className={styles.dots} aria-hidden={false}>
              {HIGHLIGHTER_COLORS.map((c) => {
                const allowed = caps.highlighterColors.includes(c);
                return (
                  <button key={c} type="button" className={styles.dot} style={{ background: COLOR_CSS[c] }} disabled={!allowed} onClick={() => wrap('hl', c)}
                    aria-label={`${t('ann.hl')} ${c}`} title={allowed ? `${t('ann.hl')} · ${c}` : `${t('ann.hl')} · ${c}${lockLabel(unlockedBy((cp) => cp.highlighterColors.includes(c), styleIds))}`} />
                );
              })}
            </span>
          </div>
          <textarea id="text" ref={area} className={styles.text} value={text} onChange={(e) => setText(e.target.value)} placeholder={t('textPlaceholder')} rows={14} spellCheck={false} />
          <p className={`muted ${styles.hint}`}>{t('annotationsHint')}</p>

          <div className={styles.options}>
            <label className={styles.field}>
              <span>{t('styleLabel')}</span>
              <select value={style} onChange={(e) => setStyle(e.target.value)} disabled={!meta}>
                {(meta?.styles ?? []).map((s) => {
                  const ok = caps.styles.includes(s.id);
                  return <option key={s.id} value={s.id} disabled={!ok}>{styleName(s.id)}{ok ? '' : lockLabel(unlockedBy((c) => c.styles.includes(s.id), styleIds))}</option>;
                })}
              </select>
            </label>
            <label className={styles.field}>
              <span>{t('paperLabel')}</span>
              <select value={paper} onChange={(e) => setPaper(e.target.value as typeof paper)}>
                {PAPER_IDS.map((p) => <option key={p} value={p} disabled={!caps.papers.includes(p)}>{t(`papers.${p}`)}{caps.papers.includes(p) ? '' : lockLabel(unlockedBy((c) => c.papers.includes(p), styleIds))}</option>)}
              </select>
            </label>
            <label className={styles.field}>
              <span>{t('penLabel')}</span>
              <select value={pen} onChange={(e) => setPen(e.target.value as typeof pen)}>
                {PEN_IDS.map((p) => <option key={p} value={p} disabled={!caps.pens.includes(p)}>{t(`pens.${p}`)}{caps.pens.includes(p) ? '' : lockLabel(unlockedBy((c) => c.pens.includes(p), styleIds))}</option>)}
              </select>
            </label>
            <fieldset className={styles.field}>
              <legend>{t('inkLabel')}</legend>
              <span className={styles.inks}>
                {INKS.map((i) => (
                  <label key={i} className={styles.ink} title={t(`inks.${i}`) + (caps.inks.includes(i) ? '' : lockLabel(unlockedBy((c) => c.inks.includes(i), styleIds)))}>
                    <input type="radio" name="ink" value={i} checked={ink === i} disabled={!caps.inks.includes(i)} onChange={() => setInk(i)} />
                    <span>{t(`inks.${i}`)}</span>
                  </label>
                ))}
              </span>
            </fieldset>
            <fieldset className={styles.field}>
              <legend>{t('modeLabel')}</legend>
              <span className={styles.inks}>
                {(['scan', 'photo'] as const).map((m) => (
                  <label key={m} className={styles.ink} title={caps.modes.includes(m) ? undefined : lockLabel(unlockedBy((c) => c.modes.includes(m), styleIds))}>
                    <input type="radio" name="mode" value={m} checked={mode === m} disabled={!caps.modes.includes(m)} onChange={() => setMode(m)} />
                    <span>{m === 'scan' ? t('modeScan') : t('modePhoto')}{caps.modes.includes(m) ? '' : lockLabel(unlockedBy((c) => c.modes.includes(m), styleIds))}</span>
                  </label>
                ))}
              </span>
            </fieldset>
          </div>
          <details className={styles.settings}>
            <summary>{t('settingsTitle')}</summary>
            {slider('size', 0.7, 1.4, 0.05, t('size'))}
            {slider('slantOffset', -15, 15, 1, t('slant'))}
            {slider('pressure', 0.6, 1.4, 0.05, t('pressure'))}
          </details>
        </section>

        <section className={styles.panel} aria-label={t('previewTitle')} aria-live="polite">
          <div className={styles.row}>
            <h2 className={styles.label}>{t('previewTitle')}</h2>
            {result && <span className="muted">{t('pageOf', { page: result.page + 1, pages: result.pages })}</span>}
          </div>
          <div className={styles.sheet} data-busy={busy}>
            <canvas ref={canvas} className={styles.canvas} aria-label={t('previewTitle')} />
            {(busy || !meta) && <p className={styles.overlay}>{meta ? t('rendering') : t('loading')}</p>}
          </div>
          {error && <p role="alert" data-testid="alert" className={styles.bad}>{t('error', { message: error })}</p>}
          {violations.length > 0 && <p role="alert" data-testid="alert" className={styles.bad}>{t('optionLocked')}</p>}
          {result && result.locked.length > 0 && (
            <p role="alert" data-testid="alert" className={styles.warn}>
              {t('markLocked', { marks: result.locked.map((m) => (m.type === 'hl' && m.arg ? `${t('ann.hl')} ${m.arg}` : t(`ann.${m.type}`))).join(', '), plan: unlockedBy((c) => result.locked.every((m) => c.annotations.includes(m.type) && (m.type !== 'hl' || !m.arg || c.highlighterColors.includes(m.arg))), styleIds) ?? '' })}
            </p>
          )}
          {result && !error && (result.integrity
            ? <p className={styles.ok} data-testid="verified">{t('verified', { n: result.tokens })}</p>
            : <p role="alert" data-testid="alert" className={styles.bad}>{t('notVerified')}</p>)}
          {result && result.unsupported.length > 0 && <p className={styles.warn}>{t('unsupported', { chars: result.unsupported.join(' ') })}</p>}
          {!account && <p className={`muted ${styles.hint}`}>{t('previewOnly')}</p>}
          {account ? (
            <div className={styles.export} data-testid="export-panel">
              <h3>{t('export.title')}</h3>
              <p className="muted">{t(account.windowKind === 'day' ? 'export.usageDay' : 'export.usageMonth', { used: account.used, limit: account.limit })}</p>
              <label className={styles.field}>
                <span>{t('export.quality')}</span>
                <select value={exportDpi} onChange={(e) => setExportDpi(Number(e.target.value))}>
                  {DPIS.map((d) => <option key={d} value={d} disabled={d > plan.features.maxDpi}>{d} dpi{d > plan.features.maxDpi ? lockLabel(unlockedBy((c, pl) => pl.features.maxDpi >= d, styleIds)) : ''}</option>)}
                </select>
              </label>
              <button type="button" className={styles.primary} onClick={generate} disabled={!result || busy || violations.length > 0 || gen.state === 'creating' || gen.state === 'rendering'}>
                {gen.state === 'creating' || gen.state === 'rendering' ? t('export.working') : t('export.generate', { pages: result?.pages ?? 1 })}
              </button>
              {gen.state === 'rendering' && <p role="status" data-testid="gen-progress">{t('export.progress', { done: gen.done, pages: gen.pages })}</p>}
              {gen.state === 'error' && <p role="alert" data-testid="alert" className={styles.bad}>{t.has(`export.errors.${gen.code}` as never) ? t(`export.errors.${gen.code}` as never) : t('export.errors.generic')}</p>}
              {gen.state === 'done' && (
                <div data-testid="downloads" className={styles.downloads}>
                  <p className={styles.ok}>{t('export.ready', { pages: gen.pages })}</p>
                  {plan.features.formats.includes('pdf' as ExportFormat) && <a className={styles.primary} href={`/api/convert/${gen.id}/download?format=pdf`} download>PDF</a>}
                  {plan.features.formats.includes('png' as ExportFormat) && (
                    <span className={styles.pngrow}>
                      {gen.pages > 1 && <select aria-label={t('export.pngPage')} value={pngPage} onChange={(e) => setPngPage(Number(e.target.value))}>{Array.from({ length: gen.pages }, (_, i) => <option key={i} value={i + 1}>{t('export.pageN', { n: i + 1 })}</option>)}</select>}
                      <a className={styles.secondary} href={`/api/convert/${gen.id}/download?format=png&page=${gen.pages > 1 ? pngPage : 1}`} download>PNG</a>
                    </span>
                  )}
                  {plan.features.formats.includes('zip' as ExportFormat) && <a className={styles.secondary} href={`/api/convert/${gen.id}/download?format=zip`} download>ZIP</a>}
                </div>
              )}
            </div>
          ) : (
            <div className={styles.export}>
              <p>{t('export.visitor')}</p>
              <p><Link href="/signup" className={styles.primary}>{t('export.signup')}</Link> <Link href="/login">{t('export.login')}</Link></p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}
