'use client';

import { useTranslations } from 'next-intl';
import { BitmapCanvas } from './Gallery';
import { Icon } from './icons';
import styles from './Studio.module.css';

export type Zoom = 'fit' | 1 | 2;
export interface SceneInfo { pages: number; page: number; integrity: boolean; tokens: number; unsupported: string[]; math: { formulas: number; errors: number } | null; locked: { type: string; arg?: string }[] }

/** Scène d'aperçu : page à l'échelle (ajustée, 100 %, 200 %), pagination, bande de vignettes, « une autre main ». */
export function Stage({ bitmap, dpi, info, busy, zoom, onZoom, page, onPage, thumbs, onVariation, seed, advanced, error, lockedMessage, watermarked }: {
  bitmap: ImageBitmap | null; dpi: number; info: SceneInfo | null; busy: boolean; zoom: Zoom; onZoom: (z: Zoom) => void; page: number; onPage: (p: number) => void;
  thumbs: (ImageBitmap | null)[]; onVariation: () => void; seed: string; advanced: boolean; error: string | null; lockedMessage: string | null; watermarked: boolean;
}) {
  const t = useTranslations('Studio.stage');
  const pages = info?.pages ?? 1;
  // largeur affichée : « ajusté » = 100 % du cadre ; 100 % = 96 px CSS par pouce ; 200 % = le double
  const width = zoom === 'fit' || !bitmap ? '100%' : `${(bitmap.width / dpi) * 96 * zoom}px`;
  return (
    <div className={styles.stage}>
      <div className={styles.stageBar} role="toolbar" aria-label={t('toolbar')}>
        <div className={styles.group}>
          <button type="button" className={styles.iconBtn} onClick={() => onPage(page - 1)} disabled={page <= 0} aria-label={t('prev')} title={t('prev')}><Icon name="left" /></button>
          <span className={styles.pageNo} aria-live="polite" data-testid="page-no">{t('pageOf', { page: page + 1, pages })}</span>
          <button type="button" className={styles.iconBtn} onClick={() => onPage(page + 1)} disabled={page >= pages - 1} aria-label={t('next')} title={t('next')}><Icon name="right" /></button>
        </div>
        <div className={styles.group} role="group" aria-label={t('zoom')}>
          {(['fit', 1, 2] as const).map((z) => (
            <button key={String(z)} type="button" className={styles.segBtn} data-active={zoom === z} aria-pressed={zoom === z} onClick={() => onZoom(z)}>
              {z === 'fit' ? <Icon name="fit" size={16} /> : `${z * 100}%`}
              {z === 'fit' && <span className={styles.srOnly}>{t('fit')}</span>}
            </button>
          ))}
        </div>
        <button type="button" className={styles.ghostBtn} onClick={onVariation} title={t('variationHint')} data-testid="variation">
          <Icon name="shuffle" size={16} /> {t('variation')}
        </button>
        {advanced && <span className={styles.seed} title={t('seedHint')}>{t('seed')} <code>{seed === 'preview' ? '—' : seed}</code></span>}
      </div>

      <div className={styles.stageBody}>
        {pages > 1 && (
          <ol className={styles.rail} aria-label={t('pagesRail')}>
            {Array.from({ length: Math.min(pages, 30) }, (_, i) => (
              <li key={i}>
                <button type="button" className={styles.railItem} data-active={i === page} aria-current={i === page ? 'page' : undefined} aria-label={t('goTo', { n: i + 1 })} onClick={() => onPage(i)}>
                  {thumbs[i] ? <BitmapCanvas bitmap={thumbs[i] ?? null} className={styles.railCanvas} /> : <span className={styles.skeleton} style={{ aspectRatio: '0.71' }} />}
                  <span className={styles.railNo}>{i + 1}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
        <div className={styles.desk} data-zoom={String(zoom)} role="region" aria-label={t('title')} tabIndex={0}>
          <div className={styles.sheet} data-busy={busy} style={{ width }}>
            <BitmapCanvas bitmap={bitmap} className={styles.pageCanvas} label={t('page')} />
            {!bitmap && <p className={styles.sheetMsg}>{t('loading')}</p>}
            {busy && bitmap && <span className={styles.busyDot} aria-hidden="true" />}
          </div>
        </div>
      </div>

      <div className={styles.status}>
        {error && <p role="alert" data-testid="alert" className={styles.bad}>{t('error', { message: error })}</p>}
        {info && !error && (info.integrity
          ? <p className={styles.ok} data-testid="verified"><Icon name="check" size={14} /> {t('verified', { n: info.tokens })}</p>
          : <p role="alert" data-testid="alert" className={styles.bad}>{t('notVerified')}</p>)}
        {lockedMessage && <p role="alert" data-testid="alert" className={styles.warn}>{lockedMessage}</p>}
        {info?.math && info.math.errors > 0 && <p className={styles.warn}>{t('mathErrors', { n: info.math.errors })}</p>}
        {info && info.unsupported.length > 0 && <p className={styles.warn}>{t('unsupported', { chars: info.unsupported.join(' ') })}</p>}
        {watermarked && <p className={styles.hintLine}>{t('watermarkNote')}</p>}
      </div>
    </div>
  );
}
