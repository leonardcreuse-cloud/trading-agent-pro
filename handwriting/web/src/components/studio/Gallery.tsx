'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useEngineApi } from './context';
import { Icon } from './icons';
import type { RenderReq } from './useEngine';
import styles from './Studio.module.css';

export type Crop = { x: number; y: number; w: number; h: number };

/** Dessine un ImageBitmap dans un canvas (taille intrinsèque = celle du bitmap ; la taille affichée vient du CSS). */
export function BitmapCanvas({ bitmap, className, label }: { bitmap: ImageBitmap | null; className?: string; label?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !bitmap) return;
    c.width = bitmap.width;
    c.height = bitmap.height;
    c.getContext('2d')?.drawImage(bitmap, 0, 0);
  }, [bitmap]);
  return <canvas ref={ref} className={className} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}

/**
 * Vignette vivante : rend `req` (rognée) dans le Worker de vignettes, avec temporisation, et libère le bitmap précédent.
 * Désactivée (`enabled=false`) quand l'onglet n'est pas visible : on ne calcule que ce qu'on montre.
 */
export function useThumb(enabled: boolean, req: RenderReq, crop?: Crop, delay = 120): ImageBitmap | null {
  const { renderThumb } = useEngineApi();
  const [bmp, setBmp] = useState<ImageBitmap | null>(null);
  const key = JSON.stringify([req, crop ?? null]);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const [r, c] = JSON.parse(key) as [RenderReq, Crop | null];
    const h = setTimeout(() => {
      renderThumb(r, 0, c ?? undefined).then((out) => {
        if (cancelled) { out.bitmap.close(); return; }
        setBmp((old) => { old?.close(); return out.bitmap; });
      }).catch(() => { /* vignette absente : la carte reste lisible grâce à son libellé */ });
    }, delay);
    return () => { cancelled = true; clearTimeout(h); };
  }, [key, enabled, delay, renderThumb]);
  return bmp;
}

/** Carte de choix avec vignette. `locked` : visible mais non sélectionnable, avec l'offre qui la débloque. */
export function ChoiceCard({ selected, locked, lockLabel, onSelect, title, subtitle, bitmap, ratio = '3 / 1', enabled }: {
  selected: boolean; locked: boolean; lockLabel?: string; onSelect: () => void; title: string; subtitle?: string; bitmap: ImageBitmap | null; ratio?: string; enabled: boolean;
}) {
  void enabled;
  return (
    <button type="button" className={styles.card} data-selected={selected} data-locked={locked} aria-pressed={selected} disabled={locked} onClick={onSelect} title={locked ? lockLabel : undefined}>
      <span className={styles.cardThumb} style={{ aspectRatio: ratio }}>
        {bitmap ? <BitmapCanvas bitmap={bitmap} className={styles.cardCanvas} /> : <span className={styles.skeleton} />}
        {locked && <span className={styles.lockBadge}><Icon name="lock" size={12} /> {lockLabel}</span>}
        {selected && <span className={styles.checkBadge}><Icon name="check" size={12} /></span>}
      </span>
      <span className={styles.cardTitle}>{title}</span>
      {subtitle && <span className={styles.cardSub}>{subtitle}</span>}
    </button>
  );
}

export function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className={styles.section}>
      <h3>{title}</h3>
      {hint && <p className={styles.sectionHint}>{hint}</p>}
      {children}
    </section>
  );
}
