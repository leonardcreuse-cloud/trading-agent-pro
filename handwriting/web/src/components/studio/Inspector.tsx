'use client';

import { useMemo, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ALIGN_IDS, HEADER_KEYS, INK_IDS, MARGIN_IDS, PAGE_SIZE_IDS, PAPER_IDS, PEN_IDS, SCENE_IDS, type InkId, type PaperId, type PenId, type SceneId } from '@/config/plans';
import type { Capabilities, SettingKey } from '@/lib/converter/policy';
import { ChoiceCard, Section, useThumb } from './Gallery';
import { Icon, type IconName } from './icons';
import { SETTING_DEFAULTS, SETTING_RANGES, type StudioState } from './model';
import { unlockedBy } from './plans-util';
import type { Meta, RenderReq } from './useEngine';
import styles from './Studio.module.css';

export type Tab = 'style' | 'paper' | 'pen' | 'look' | 'adjust' | 'export';
export const SIMPLE_TABS: Tab[] = ['style', 'paper', 'pen', 'export'];
export const ADVANCED_TABS: Tab[] = ['style', 'paper', 'pen', 'look', 'adjust', 'export'];
const TAB_ICON: Record<Tab, IconName> = { style: 'type', paper: 'paper', pen: 'pen', look: 'camera', adjust: 'sliders', export: 'download' };
const INK_CSS: Record<InkId, string> = { noir: '#1b1b1f', bleu: '#1f3a9e', rouge: '#c4202a' };

/** Texte des vignettes : le début du texte de l'utilisateur, débarrassé de ses marqueurs ; à défaut, un échantillon. */
export function sampleOf(text: string, fallback: string): string {
  const line = text.split('\n').map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+)/, '').replace(/(==|\+\+|~~|\{\{|\}\}|\[\[|\]\])/g, '').replace(/^(pink|green|blue|orange|yellow|double|wavy):/g, '').trim()).find((l) => l.length > 1);
  return (line ?? fallback).slice(0, 64);
}

type Patch = (p: Partial<StudioState>) => void;
interface BaseProps { state: StudioState; caps: Capabilities; styleIds: string[]; set: Patch; sample: string; active: boolean; }

function baseReq(s: StudioState, sample: string, o: Partial<RenderReq>, dpi: number): RenderReq {
  return { text: sample, style: s.style, paper: s.paper, pen: s.pen, ink: s.ink, mode: 'scan', dpi, marks: false, markdown: false, settings: {}, seed: s.seed === 'preview' ? undefined : s.seed, ...o };
}

function StyleCard({ id, name, sub, p }: { id: string; name: string; sub: string; p: BaseProps }) {
  const ok = p.caps.styles.includes(id);
  const bmp = useThumb(p.active, baseReq(p.state, p.sample, { style: id, paper: p.state.paper === 'exam' ? 'ruled' : p.state.paper }, 60), { x: 0.08, y: 0.045, w: 0.6, h: 0.14 }, 60);
  const plan = ok ? null : unlockedBy((c) => c.styles.includes(id), p.styleIds);
  return <ChoiceCard selected={p.state.style === id} locked={!ok} lockLabel={plan ?? undefined} onSelect={() => p.set({ style: id })} title={name} subtitle={sub} bitmap={bmp} enabled={p.active} ratio="3.4 / 1" />;
}

function PaperCard({ id, name, p }: { id: PaperId; name: string; p: BaseProps }) {
  const ok = p.caps.papers.includes(id);
  const bmp = useThumb(p.active, baseReq(p.state, p.sample, { paper: id }, 26), undefined, 60);
  const plan = ok ? null : unlockedBy((c) => c.papers.includes(id), p.styleIds);
  return <ChoiceCard selected={p.state.paper === id} locked={!ok} lockLabel={plan ?? undefined} onSelect={() => p.set({ paper: id })} title={name} bitmap={bmp} enabled={p.active} ratio="0.71" />;
}

function PenCard({ id, name, p }: { id: PenId; name: string; p: BaseProps }) {
  const ok = p.caps.pens.includes(id);
  const bmp = useThumb(p.active, baseReq(p.state, 'Aa Bb Cc — 123', { pen: id, paper: 'blank' }, 90), { x: 0.06, y: 0.07, w: 0.62, h: 0.075 }, 60);
  const plan = ok ? null : unlockedBy((c) => c.pens.includes(id), p.styleIds);
  return <ChoiceCard selected={p.state.pen === id} locked={!ok} lockLabel={plan ?? undefined} onSelect={() => p.set({ pen: id })} title={name} bitmap={bmp} enabled={p.active} ratio="4.6 / 1" />;
}

function ModeCard({ id, name, p }: { id: 'scan' | 'photo'; name: string; p: BaseProps }) {
  const ok = p.caps.modes.includes(id);
  const bmp = useThumb(p.active, baseReq(p.state, p.sample, { mode: id }, 30), undefined, 60);
  const plan = ok ? null : unlockedBy((c) => c.modes.includes(id), p.styleIds);
  return <ChoiceCard selected={p.state.mode === id} locked={!ok} lockLabel={plan ?? undefined} onSelect={() => p.set({ mode: id })} title={name} bitmap={bmp} enabled={p.active} ratio="0.71" />;
}

function SceneCard({ id, name, p }: { id: SceneId; name: string; p: BaseProps }) {
  const bmp = useThumb(p.active, baseReq(p.state, p.sample, { mode: 'photo', scene: id }, 30), undefined, 60);
  return <ChoiceCard selected={p.state.scene === id} locked={false} onSelect={() => p.set({ scene: id })} title={name} bitmap={bmp} enabled={p.active} ratio="0.71" />;
}

/** Format, marges, alignement, numéros de page — et, sur la feuille d'examen, l'en-tête à remplir. */
function PageSection({ state, caps, styleIds, set }: { state: StudioState; caps: Capabilities; styleIds: string[]; set: Patch }) {
  const t = useTranslations('Studio.inspector.page');
  const tc = useTranslations('Converter');
  const exam = state.paper === 'exam';
  const seg = (label: string, children: React.ReactNode) => <div className={styles.pageRow}><span className={styles.pageLabel}>{label}</span><div className={styles.group} role="group" aria-label={label}>{children}</div></div>;
  return (
    <Section title={t('title')} hint={exam ? t('examNote') : t('hint')}>
      <div className={styles.pageRows}>
        {seg(t('format'), PAGE_SIZE_IDS.map((id) => {
          const ok = caps.pageSizes.includes(id) && (!exam || id === 'a4');
          const plan = caps.pageSizes.includes(id) ? null : unlockedBy((c) => c.pageSizes.includes(id), styleIds);
          return <button key={id} type="button" className={styles.segBtn} data-active={state.format === id} aria-pressed={state.format === id} disabled={!ok} onClick={() => set({ format: id })} title={plan ? tc('lockedBy', { plan }) : undefined} data-testid={`format-${id}`}>{t(`formats.${id}`)}{plan && <Icon name="lock" size={12} />}</button>;
        }))}
        {seg(t('margins'), MARGIN_IDS.map((id) => <button key={id} type="button" className={styles.segBtn} data-active={state.margins === id} aria-pressed={state.margins === id} disabled={exam} onClick={() => set({ margins: id })} data-testid={`margins-${id}`}>{t(`marginsOpts.${id}`)}</button>))}
        {seg(t('align'), ALIGN_IDS.map((id) => <button key={id} type="button" className={styles.segBtn} data-active={state.align === id} aria-pressed={state.align === id} onClick={() => set({ align: id })} aria-label={t(`alignOpts.${id}`)} title={t(`alignOpts.${id}`)} data-testid={`align-${id}`}><Icon name={id === 'left' ? 'alignLeft' : id === 'center' ? 'alignCenter' : 'alignRight'} size={16} /></button>))}
        <label className={styles.check}><input type="checkbox" checked={state.pageNumbers} onChange={(e) => set({ pageNumbers: e.target.checked })} data-testid="page-numbers" /> {t('numbers')}</label>
      </div>
      {exam && (
        <div className={styles.headerForm} data-testid="exam-header">
          <h4>{t('header.title')}</h4>
          {HEADER_KEYS.map((k) => (
            <label key={k} className={styles.field}>
              <span>{t(`header.${k}`)}</span>
              <input type="text" maxLength={60} value={state.header[k] ?? ''} onChange={(e) => set({ header: { ...state.header, [k]: e.target.value } })} data-testid={`header-${k}`} autoComplete="off" />
            </label>
          ))}
        </div>
      )}
    </Section>
  );
}

export function Inspector({ state, caps, styleIds, set, meta, text, tab, onTab, advanced, onAdvanced, exportPanel }: {
  state: StudioState; caps: Capabilities; styleIds: string[]; set: Patch; meta: Meta | null; text: string; tab: Tab; onTab: (t: Tab) => void; advanced: boolean; onAdvanced: (a: boolean) => void; exportPanel: React.ReactNode;
}) {
  const t = useTranslations('Studio.inspector');
  const tc = useTranslations('Converter');
  const locale = useLocale();
  const tabs = advanced ? ADVANCED_TABS : SIMPLE_TABS;
  const sample = useMemo(() => sampleOf(text, locale === 'fr' ? 'Bonjour, voici mon écriture' : 'Hello, this is my handwriting'), [text, locale]);
  const base = (active: boolean): BaseProps => ({ state, caps, styleIds, set, sample, active });
  const currentTab = tabs.includes(tab) ? tab : 'style';

  function onKey(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const i = tabs.indexOf(currentTab), n = (i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length;
    onTab(tabs[n]!);
    requestAnimationFrame(() => document.getElementById(`tab-${tabs[n]}`)?.focus());
  }

  return (
    <div className={styles.inspector}>
      <div className={styles.paneHead}>
        <h2>{t('title')}</h2>
        <div className={styles.group} role="group" aria-label={t('level')}>
          <button type="button" className={styles.segBtn} data-active={!advanced} aria-pressed={!advanced} onClick={() => onAdvanced(false)}>{t('simple')}</button>
          <button type="button" className={styles.segBtn} data-active={advanced} aria-pressed={advanced} onClick={() => onAdvanced(true)} data-testid="advanced">{t('advanced')}</button>
        </div>
      </div>
      <div className={styles.tabs} role="tablist" aria-label={t('title')} onKeyDown={onKey}>
        {tabs.map((id) => (
          <button key={id} id={`tab-${id}`} type="button" role="tab" className={styles.tab} aria-selected={currentTab === id} aria-controls={`panel-${id}`} tabIndex={currentTab === id ? 0 : -1} onClick={() => onTab(id)} data-testid={`tab-${id}`}>
            <Icon name={TAB_ICON[id]} size={16} /> <span>{t(`tabs.${id}`)}</span>
          </button>
        ))}
      </div>

      <div className={styles.panel} role="tabpanel" id={`panel-${currentTab}`} aria-labelledby={`tab-${currentTab}`}>
        {currentTab === 'style' && (
          <Section title={t('style.title')} hint={t('style.hint')}>
            <div className={styles.cards}>
              {(meta?.styles ?? []).map((s) => (
                <StyleCard key={s.id} id={s.id} name={tc.has(`styles.${s.id}.name` as never) ? tc(`styles.${s.id}.name` as never) : s.name} sub={tc.has(`styles.${s.id}.sub` as never) ? tc(`styles.${s.id}.sub` as never) : s.sub} p={base(true)} />
              ))}
            </div>
          </Section>
        )}
        {currentTab === 'paper' && (
          <>
          <Section title={t('paper.title')} hint={t('paper.hint')}>
            <div className={`${styles.cards} ${styles.cards3}`}>
              {PAPER_IDS.map((id) => <PaperCard key={id} id={id} name={tc(`papers.${id}`)} p={base(true)} />)}
            </div>
          </Section>
          <PageSection state={state} caps={caps} styleIds={styleIds} set={set} />
          </>
        )}
        {currentTab === 'pen' && (
          <>
            <Section title={t('pen.title')} hint={t('pen.hint')}>
              <div className={styles.cards} data-single="true">
                {PEN_IDS.map((id) => <PenCard key={id} id={id} name={tc(`pens.${id}`)} p={base(true)} />)}
              </div>
            </Section>
            <Section title={t('natural.title')} hint={t('natural.hint')}>
              <div className={styles.group} role="radiogroup" aria-label={t('natural.title')}>
                {[0, 1, 2, 3].map((lv) => {
                  const ok = lv <= caps.maxImperfections;
                  const plan = ok ? null : unlockedBy((c) => c.maxImperfections >= lv, styleIds);
                  return <button key={lv} type="button" role="radio" aria-checked={state.imperfections === lv} className={styles.segBtn} data-active={state.imperfections === lv} disabled={!ok} onClick={() => set({ imperfections: lv })} title={plan ? tc('lockedBy', { plan }) : t(`natural.levels.${lv}` as never)} data-testid={`natural-${lv}`}>{t(`natural.levels.${lv}` as never)}{plan && <Icon name="lock" size={12} />}</button>;
                })}
              </div>
            </Section>
            <Section title={t('ink.title')}>
              <div className={styles.inkRow} role="radiogroup" aria-label={t('ink.title')}>
                {INK_IDS.map((id) => {
                  const ok = caps.inks.includes(id);
                  const plan = ok ? null : unlockedBy((c) => c.inks.includes(id), styleIds);
                  return (
                    <button key={id} type="button" role="radio" aria-checked={state.ink === id} className={styles.ink} data-selected={state.ink === id} disabled={!ok} onClick={() => set({ ink: id })} title={ok ? tc(`inks.${id}`) : `${tc(`inks.${id}`)} · ${tc('lockedBy', { plan: plan ?? '' })}`}>
                      <span className={styles.inkDot} style={{ background: INK_CSS[id] }} /> {tc(`inks.${id}`)}
                      {!ok && <Icon name="lock" size={12} />}
                    </button>
                  );
                })}
              </div>
            </Section>
          </>
        )}
        {currentTab === 'look' && (
          <>
            <Section title={t('look.title')} hint={t('look.hint')}>
              <div className={`${styles.cards} ${styles.cards3}`}>
                <ModeCard id="scan" name={tc('modeScan')} p={base(true)} />
                <ModeCard id="photo" name={tc('modePhoto')} p={base(true)} />
              </div>
            </Section>
            {state.mode === 'photo' && (
              <Section title={t('scene.title')} hint={t('scene.hint')}>
                <div className={`${styles.cards} ${styles.cards3}`}>
                  {SCENE_IDS.map((id) => <SceneCard key={id} id={id} name={t(`scene.options.${id}`)} p={base(true)} />)}
                </div>
                <div className={styles.sliders}>
                  <label className={styles.slider}><span>{t('scene.strength')}</span><input type="range" min={0.3} max={1} step={0.05} value={state.photoStrength} onChange={(e) => set({ photoStrength: Number(e.target.value) })} data-testid="photo-strength" /><output>{state.photoStrength.toFixed(2)}</output></label>
                  <label className={styles.slider}><span>{t('scene.folds')}</span><input type="range" min={0} max={1} step={0.05} value={state.photoManip} onChange={(e) => set({ photoManip: Number(e.target.value) })} data-testid="photo-folds" /><output>{state.photoManip.toFixed(2)}</output></label>
                </div>
              </Section>
            )}
          </>
        )}
        {currentTab === 'adjust' && (
          <Section title={t('adjust.title')} hint={t('adjust.hint')}>
            <div className={styles.sliders}>
              {(Object.keys(SETTING_RANGES) as SettingKey[]).map((k) => {
                const ok = caps.settings.includes(k);
                const [min, max, step] = SETTING_RANGES[k];
                const val = state.settings[k] ?? SETTING_DEFAULTS[k];
                const plan = ok ? null : unlockedBy((c) => c.settings.includes(k), styleIds);
                return (
                  <label key={k} className={styles.slider} data-locked={!ok}>
                    <span>{t(`adjust.${k}`)}{!ok && <em> · {tc('lockedBy', { plan: plan ?? '' })}</em>}</span>
                    <input type="range" min={min} max={max} step={step} value={val} disabled={!ok} onChange={(e) => set({ settings: { ...state.settings, [k]: Number(e.target.value) } })} />
                    <output>{Number.isInteger(step) ? val : val.toFixed(2)}</output>
                  </label>
                );
              })}
              <button type="button" className={styles.ghostBtn} onClick={() => set({ settings: {} })}>{t('adjust.reset')}</button>
            </div>
          </Section>
        )}
        {/* toujours monté (masqué hors de l'onglet) : changer d'onglet pendant une génération ne perd ni la progression ni le lien de téléchargement */}
        <div hidden={currentTab !== 'export'}>{exportPanel}</div>
      </div>
    </div>
  );
}
