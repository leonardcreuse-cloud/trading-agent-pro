'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { BRAND } from '@/config/brand';
import { PLANS, getPlan } from '@/config/plans';
import { capabilities } from '@/lib/converter/policy';
import { EngineContext } from './context';
import { Editor } from './Editor';
import { ExportPanel, type Account } from './ExportPanel';
import { Icon } from './icons';
import { Inspector, type Tab } from './Inspector';
import { clampToCaps, countWords, defaultState, loadDraft, newSeed, saveDraft, toRequest, type StudioState } from './model';
import { Stage, type SceneInfo, type Zoom } from './Stage';
import { Welcome } from './Welcome';
import { TEMPLATES, localized, type applyTemplate } from './templates';
import { unlockedBy } from './plans-util';
import { useEngine, type Allow } from './useEngine';
import styles from './Studio.module.css';

export type { Account };
type Pane = 'edit' | 'preview' | 'options';
const UI_KEY = 'manuscrit.studio.ui.v1';
const PREVIEW_DPI: Record<string, number> = { fit: 100, '1': 150, '2': 220 };

function loadUi(): { advanced: boolean; tab: Tab; welcome: boolean } {
  try {
    const u = JSON.parse(window.localStorage.getItem(UI_KEY) ?? '{}') as { advanced?: unknown; tab?: unknown; welcome?: unknown };
    const tabs: Tab[] = ['style', 'paper', 'pen', 'look', 'adjust', 'export'];
    return { advanced: u.advanced === true, tab: tabs.includes(u.tab as Tab) ? (u.tab as Tab) : 'style', welcome: u.welcome !== false };
  } catch { return { advanced: false, tab: 'style', welcome: true }; }
}

/**
 * L'Atelier : éditeur à gauche, scène d'aperçu au centre, inspecteur à droite. Tout l'aperçu et toutes les vignettes sont calculés dans le
 * navigateur (Web Workers) ; l'export passe par le serveur, qui revalide les droits et le quota.
 */
export function Studio({ account }: { account: Account | null }) {
  const t = useTranslations('Studio');
  const locale = useLocale();
  const plan = getPlan(account?.plan ?? 'free') ?? PLANS.free;
  const engine = useEngine();
  const { meta, renderScene, renderThumb } = engine;
  const styleIds = useMemo(() => meta?.styles.map((s) => s.id) ?? [], [meta]);
  const caps = useMemo(() => capabilities(plan, styleIds), [plan, styleIds]);
  const allow = useMemo<Allow>(() => ({ kinds: [...caps.annotations], colors: [...caps.highlighterColors] }), [caps]);

  const [state, setState] = useState<StudioState | null>(null);
  const [advanced, setAdvanced] = useState(false);
  const [tab, setTab] = useState<Tab>('style');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [page, setPage] = useState(0);
  const [pane, setPane] = useState<Pane>('edit');
  const [welcome, setWelcome] = useState(false);          // visible à la première visite seulement (lu après l'hydratation)
  const [uiLoaded, setUiLoaded] = useState(false);         // les préférences d'affichage ne sont réécrites qu'APRÈS avoir été lues
  const [draftSaved, setDraftSaved] = useState(false);
  const [undoText, setUndoText] = useState<{ text: string; markdown: boolean } | null>(null);
  const areaRef = useRef<HTMLTextAreaElement | null>(null);

  // brouillon et préférences d'affichage : lus APRÈS l'hydratation (le serveur ne les connaît pas)
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const d = loadDraft();
      const first = TEMPLATES[0]!;
      setState({ ...defaultState(localized(first.text, locale)), markdown: true, ...(d ?? {}) });
      const ui = loadUi();
      setAdvanced(ui.advanced);
      setTab(ui.tab);
      setWelcome(ui.welcome);
      setUiLoaded(true);
    });
    return () => cancelAnimationFrame(id);
  }, [locale]);

  const eff = useMemo(() => (state ? clampToCaps(state, caps) : null), [state, caps]);

  // enregistrement du brouillon (temporisé)
  useEffect(() => {
    if (!state) return;
    const h = setTimeout(() => setDraftSaved(saveDraft(state)), 600);
    return () => clearTimeout(h);
  }, [state]);
  useEffect(() => {
    if (!uiLoaded) return;
    try { window.localStorage.setItem(UI_KEY, JSON.stringify({ advanced, tab, welcome })); } catch { /* sans effet */ }
  }, [advanced, tab, welcome, uiLoaded]);

  const set = useCallback((p: Partial<StudioState>) => setState((s) => (s ? { ...s, ...p } : s)), []);
  const previewDpi = PREVIEW_DPI[String(zoom)] ?? 100;
  const req = useMemo(() => (eff ? toRequest(eff, caps, previewDpi) : null), [eff, caps, previewDpi]);
  const baseReq = useMemo(() => (eff ? toRequest(eff, caps, 100) : null), [eff, caps]);

  // ---- scène : page affichée
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [bitmapDpi, setBitmapDpi] = useState(100);         // résolution du bitmap AFFICHÉ (celle de la demande qui l'a produit, pas la demande en cours)
  const [info, setInfo] = useState<SceneInfo | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [doneKey, setDoneKey] = useState('');
  const seq = useRef(0);
  const bitmapRef = useRef<ImageBitmap | null>(null);
  const sceneKey = useMemo(() => JSON.stringify([req, page, plan.features.watermark]), [req, page, plan.features.watermark]);

  useEffect(() => {
    if (!req || !meta) return;
    const id = ++seq.current;
    const h = setTimeout(() => {
      renderScene({ ...req, watermark: plan.features.watermark ? BRAND.watermark : false }, page, allow).then((out) => {
        if (id !== seq.current) { out.bitmap.close(); return; }
        const prev = bitmapRef.current;
        bitmapRef.current = out.bitmap;
        setBitmap(out.bitmap);
        setBitmapDpi(req.dpi);
        if (prev) setTimeout(() => prev.close(), 200);
        setInfo({ pages: out.pages, page: out.page, integrity: out.integrity, tokens: out.tokens, unsupported: out.unsupported, math: out.math, locked: out.locked });
        if (out.page !== page) setPage(out.page);
        setError(null);
        setDoneKey(sceneKey);
      }).catch((e: Error) => { if (id === seq.current) { setError(e.message); setDoneKey(sceneKey); } });
    }, 280);
    return () => clearTimeout(h);
  }, [req, page, meta, plan.features.watermark, allow, renderScene, sceneKey]);

  const busy = !meta || doneKey !== sceneKey;
  const pages = info?.pages ?? null;

  // ---- bande de vignettes (pages 2…)
  const [thumbs, setThumbs] = useState<(ImageBitmap | null)[]>([]);
  const layoutKey = useMemo(() => JSON.stringify(baseReq ? { ...baseReq, dpi: 0 } : null), [baseReq]);
  useEffect(() => {
    if (!baseReq || !pages || pages < 2) return;
    let cancelled = false;
    const h = setTimeout(async () => {
      for (let i = 0; i < Math.min(pages, 30); i++) {
        if (cancelled) return;
        const out = await renderThumb({ ...baseReq, dpi: 28, watermark: false }, i, undefined, allow).catch(() => null);
        if (!out) return;
        if (cancelled) { out.bitmap.close(); return; }
        setThumbs((old) => { const n = old.slice(); n[i] = out.bitmap; return n; });
      }
    }, 900);
    return () => { cancelled = true; clearTimeout(h); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey, pages, allow, renderThumb]);

  // ---- actions
  const onText = useCallback((text: string, opts?: { markdown?: boolean; undoable?: boolean }) => {
    setState((s) => {
      if (!s) return s;
      if (opts?.undoable) setUndoText({ text: s.text, markdown: s.markdown });
      return { ...s, text, markdown: opts?.markdown ?? s.markdown };
    });
    if (opts?.undoable) { setPage(0); setTimeout(() => setUndoText(null), 12000); }
  }, []);
  const onTemplate = useCallback((a: ReturnType<typeof applyTemplate>) => {
    setState((s) => {
      if (!s) return s;
      setUndoText({ text: s.text, markdown: s.markdown });
      return { ...s, text: a.text, markdown: a.markdown, ...(a.paper ? { paper: a.paper } : {}), ...(a.style ? { style: a.style } : {}), ...(a.pen ? { pen: a.pen } : {}), ...(a.ink ? { ink: a.ink } : {}) };
    });
    setPage(0);
    setTimeout(() => setUndoText(null), 12000);
  }, []);

  const lockedMessage = info && info.locked.length > 0
    ? t('stage.markLocked', { marks: info.locked.map((m) => (m.type === 'hl' && m.arg ? `${t(`editor.ann.hl`)} ${m.arg}` : t(`editor.ann.${m.type}` as never))).join(', '), plan: unlockedBy((c) => info.locked.every((m) => c.annotations.includes(m.type as never) && (m.type !== 'hl' || !m.arg || c.highlighterColors.includes(m.arg))), styleIds) ?? '' })
    : null;

  if (!eff || !state) {
    return <div className={styles.studio} aria-busy="true"><p className={styles.boot}>{t('stage.loading')}</p></div>;
  }

  const exportPanel = (
    <ExportPanel
      account={account} plan={plan} request={baseReq ? (({ dpi, ...rest }) => { void dpi; return rest; })(baseReq) : { ...toRequest(eff, caps, 100) }}
      ready={pages ? { pages } : null} dpi={eff.exportDpi} onDpi={(d) => set({ exportDpi: d })} styleIds={styleIds}
    />
  );

  return (
    <EngineContext.Provider value={{ renderThumb }}>
      <div className={styles.studio} data-pane={pane} data-testid="studio">
        <aside className={styles.paneEditor} aria-label={t('editor.title')}>
          <Editor
            text={state.text} onText={onText} caps={caps} styleIds={styleIds} words={countWords(state.text)} pages={pages} draftSaved={draftSaved}
            areaRef={areaRef} onTemplate={onTemplate}
          />
          {undoText && (
            <div className={styles.toast} role="status" data-testid="undo-toast">
              {t('editor.replaced')}
              <button type="button" onClick={() => { set({ text: undoText.text, markdown: undoText.markdown }); setUndoText(null); }}>{t('editor.undoReplace')}</button>
            </div>
          )}
        </aside>
        <section className={styles.paneStage} aria-label={t('stage.title')}>
          {welcome && <Welcome onClose={() => setWelcome(false)} />}
          <Stage
            bitmap={bitmap} dpi={bitmapDpi} info={info} busy={busy} zoom={zoom} onZoom={setZoom} page={page} onPage={(p) => setPage(Math.max(0, Math.min((pages ?? 1) - 1, p)))}
            thumbs={thumbs} onVariation={() => set({ seed: newSeed() })} seed={state.seed} advanced={advanced} error={error} lockedMessage={lockedMessage} watermarked={plan.features.watermark}
          />
        </section>
        <aside className={styles.paneInspector} aria-label={t('inspector.title')}>
          <Inspector state={eff} caps={caps} styleIds={styleIds} set={set} meta={meta} text={state.text} tab={tab} onTab={setTab} advanced={advanced} onAdvanced={setAdvanced} exportPanel={exportPanel} />
        </aside>
        <nav className={styles.bottomNav} aria-label={t('nav.label')}>
          {([['edit', 'text', t('nav.edit')], ['preview', 'eye', t('nav.preview')], ['options', 'sliders', t('nav.options')]] as const).map(([id, icon, label]) => (
            <button key={id} type="button" data-active={pane === id} aria-pressed={pane === id} onClick={() => setPane(id)}><Icon name={icon} size={20} /><span>{label}</span></button>
          ))}
        </nav>
      </div>
    </EngineContext.Provider>
  );
}
