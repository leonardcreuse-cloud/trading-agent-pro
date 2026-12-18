import { PLAN_LIST, TOTAL_STYLES, annualPriceCents, type PlanConfig } from '@/config/plans';

export type Cell = { kind: 'text'; text: string } | { kind: 'bool'; value: boolean } | { kind: 'count'; key: 'days' | 'dpi' | 'levels'; n: number } | { kind: 'all' };

export interface Row { id: string; cells: Cell[] }

const txt = (text: string): Cell => ({ kind: 'text', text });
const bool = (value: boolean): Cell => ({ kind: 'bool', value });

/** Lignes de comparaison, calculées depuis `plans.ts` — jamais saisies à la main : le tableau ne peut pas diverger des droits réels. */
export function planRows(plans: readonly PlanConfig[] = PLAN_LIST): Row[] {
  const by = <T,>(f: (p: PlanConfig) => T) => plans.map(f);
  return [
    { id: 'perDocument', cells: by((p) => txt(String(p.maxPagesPerDocument))) },
    { id: 'styles', cells: by((p) => (p.features.styleLimit === null ? { kind: 'all' } : txt(`${p.features.styleLimit} / ${TOTAL_STYLES}`))) },
    { id: 'papers', cells: by((p) => txt(String(p.features.papers.length))) },
    { id: 'pens', cells: by((p) => txt(String(p.features.pens.length))) },
    { id: 'inks', cells: by((p) => txt(String(p.features.inks.length))) },
    { id: 'highlighter', cells: by((p) => txt(String(p.features.highlighterColors))) },
    { id: 'annotations', cells: by((p) => txt(String(p.features.annotations.length))) },
    { id: 'formats', cells: by((p) => txt(p.features.formats.map((f) => f.toUpperCase()).join(', '))) },
    { id: 'resolution', cells: by((p) => ({ kind: 'count', key: 'dpi', n: p.features.maxDpi })) },
    { id: 'sizes', cells: by((p) => txt(p.features.pageSizes.map((s) => (s === 'letter' ? 'US Letter' : s.toUpperCase())).join(', '))) },
    { id: 'photo', cells: by((p) => bool(p.features.modes.includes('photo'))) },
    { id: 'natural', cells: by((p) => (p.features.maxImperfections > 0 ? { kind: 'count', key: 'levels', n: p.features.maxImperfections } : bool(false))) },
    { id: 'watermark', cells: by((p) => bool(!p.features.watermark)) },
    { id: 'commercial', cells: by((p) => bool(p.features.commercialUse)) },
    { id: 'history', cells: by((p) => ({ kind: 'count', key: 'days', n: p.historyDays })) },
    { id: 'priority', cells: by((p) => bool(p.priority > 0)) },
  ];
}

export const monthlyEuros = (p: PlanConfig): number => p.priceCents / 100;
export const annualEuros = (p: PlanConfig): number | null => { const c = annualPriceCents(p.id); return c === null ? null : c / 100; };
/** Lignes mises en avant sur les cartes (les premières du tableau). */
export const CARD_ROWS = ['styles', 'papers', 'pens', 'formats', 'resolution', 'commercial'] as const;
