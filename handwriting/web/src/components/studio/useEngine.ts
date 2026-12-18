'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { AnnotationKind } from '@/config/plans';

/**
 * Pont vers le moteur d'écriture, exécuté dans des Web Workers (le texte ne quitte jamais le navigateur).
 *   - un Worker « scène » pour la page affichée (jamais ralenti par les vignettes) ;
 *   - un Worker « vignettes » pour les galeries (styles, papiers, stylos) et la bande de pages, avec file d'attente annulable.
 * Chaque appel renvoie une promesse ; l'appelant ignore les résultats périmés (jeton de génération).
 */
export interface Meta { styles: { id: string; name: string; sub: string }[]; papers: { id: string; name: string; short: string }[] }
export interface RenderReq {
  text: string; style: string; paper: string; pen: string; ink: string; mode: 'scan' | 'photo'; dpi: number; marks: boolean; markdown: boolean;
  settings: Record<string, number | undefined>; seed?: string; watermark?: boolean | string;
  format?: string; margins?: string; align?: string; pageNumbers?: boolean; imperfections?: number; scene?: string; photoStrength?: number; photoManip?: number; header?: Record<string, string>;
}
export interface RenderOut { pages: number; page: number; integrity: boolean; tokens: number; unsupported: string[]; math: { formulas: number; errors: number } | null; locked: { type: AnnotationKind; arg?: string }[]; bitmap: ImageBitmap }
export interface Allow { kinds: AnnotationKind[]; colors: string[] }

type Pending = { resolve: (r: RenderOut) => void; reject: (e: Error) => void };

class Channel {
  private w: Worker;
  private seq = 0;
  private pending = new Map<number, Pending>();
  meta: Promise<Meta>;
  constructor() {
    this.w = new Worker('/preview-worker.js');
    let metaResolve!: (m: Meta) => void;
    this.meta = new Promise<Meta>((r) => { metaResolve = r; });
    this.w.onmessage = (e: MessageEvent) => {
      const m = e.data as { id: number; type: string; meta?: Meta; message?: string } & Partial<RenderOut>;
      if (m.type === 'meta') { metaResolve(m.meta!); return; }
      const p = this.pending.get(m.id);
      if (!p) { m.bitmap?.close(); return; }
      this.pending.delete(m.id);
      if (m.type === 'error') p.reject(new Error(m.message ?? 'erreur'));
      else p.resolve(m as RenderOut);
    };
    this.w.onerror = () => { for (const p of this.pending.values()) p.reject(new Error('worker')); this.pending.clear(); };
    this.w.postMessage({ id: 0, type: 'meta' });
  }
  render(req: RenderReq, page: number, allow?: Allow, crop?: { x: number; y: number; w: number; h: number }): Promise<RenderOut> {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.w.postMessage({ id, type: 'render', req, page, allow, crop });
    });
  }
  terminate() { this.w.terminate(); this.pending.clear(); }
}

export function useEngine() {
  const scene = useRef<Channel | null>(null);
  const thumbs = useRef<Channel | null>(null);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const a = new Channel(), b = new Channel();
    scene.current = a; thumbs.current = b;
    a.meta.then(setMeta).catch(() => setFailed(true));
    return () => { a.terminate(); b.terminate(); scene.current = null; thumbs.current = null; };
  }, []);

  const renderScene = useCallback((req: RenderReq, page: number, allow: Allow) => {
    if (!scene.current) return Promise.reject(new Error('moteur indisponible'));
    return scene.current.render(req, page, allow);
  }, []);

  /** Vignette (zone rognée d'une page, basse résolution). Les appels sont exécutés l'un après l'autre. */
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const renderThumb = useCallback((req: RenderReq, page: number, crop?: { x: number; y: number; w: number; h: number }, allow?: Allow) => {
    const run = () => (thumbs.current ? thumbs.current.render(req, page, allow, crop) : Promise.reject(new Error('moteur indisponible')));
    const p = queue.current.then(run, run);
    queue.current = p.catch(() => undefined);
    return p;
  }, []);

  return { meta, failed, renderScene, renderThumb };
}
