'use client';

import { useTranslations } from 'next-intl';
import type { Cell } from './planData';

/** Rend une cellule du tableau : texte, oui/non accessible (jamais une icône seule), ou valeur avec unité traduite. */
export function CellView({ cell }: { cell: Cell }) {
  const t = useTranslations('Pricing');
  switch (cell.kind) {
    case 'text': return <>{cell.text}</>;
    case 'all': return <>{t('values.all')}</>;
    case 'bool': return cell.value ? <><span aria-hidden="true">✓</span><span className="sr-only">{t('yes')}</span></> : <><span aria-hidden="true">—</span><span className="sr-only">{t('no')}</span></>;
    case 'count': return <>{t(`values.${cell.key}`, { n: cell.n })}</>;
  }
}
