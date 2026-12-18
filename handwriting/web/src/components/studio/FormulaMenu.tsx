'use client';

import type { RefObject } from 'react';
import { useTranslations } from 'next-intl';
import { Icon } from './icons';
import { insertSnippet } from './insert';
import styles from './Studio.module.css';

/** « § » = place du curseur / de la sélection. */
const STRUCTURES = [
  ['frac', '\\frac{§}{}', 'a⁄b'], ['power', '^{§}', 'xⁿ'], ['sub', '_{§}', 'xᵢ'], ['root', '\\sqrt{§}', '√'],
  ['sum', '\\sum_{i=1}^{n} §', '∑'], ['int', '\\int_{a}^{b} § \\, dx', '∫'], ['lim', '\\lim_{x \\to 0} §', 'lim'], ['parens', '\\left( § \\right)', '( )'],
  ['matrix', '\\begin{pmatrix} § & b \\\\ c & d \\end{pmatrix}', '▦'], ['cases', '\\begin{cases} § & \\text{if } x > 0 \\\\ 0 & \\text{else} \\end{cases}', '{'],
] as const;
const GREEK: [string, string][] = [['α', 'alpha'], ['β', 'beta'], ['γ', 'gamma'], ['δ', 'delta'], ['ε', 'epsilon'], ['θ', 'theta'], ['λ', 'lambda'], ['μ', 'mu'], ['π', 'pi'], ['ρ', 'rho'], ['σ', 'sigma'], ['φ', 'phi'], ['ω', 'omega'], ['Δ', 'Delta'], ['Σ', 'Sigma'], ['Ω', 'Omega']];
const SYMBOLS: [string, string][] = [['≤', 'leq'], ['≥', 'geq'], ['≠', 'neq'], ['≈', 'approx'], ['±', 'pm'], ['×', 'times'], ['÷', 'div'], ['→', 'to'], ['⇒', 'Rightarrow'], ['∞', 'infty'], ['∂', 'partial'], ['∈', 'in']];

/** Palette de formules : insère du LaTeX à la position du curseur (les formules s'affichent aussitôt dans l'aperçu). */
export function FormulaMenu({ areaRef }: { areaRef: RefObject<HTMLTextAreaElement | null> }) {
  const t = useTranslations('Studio.editor.formula');
  const go = (snippet: string, wrap?: '$' | '$$') => {
    const el = areaRef.current;
    if (!el) return;
    insertSnippet(el, snippet, wrap);
    document.querySelectorAll('details[data-menu][open]').forEach((d) => d.removeAttribute('open'));
  };
  return (
    <details className={styles.menu} data-menu>
      <summary className={styles.iconBtn} aria-label={t('label')} title={t('label')} data-testid="formula-menu"><Icon name="sigma" /></summary>
      <div className={`${styles.popover} ${styles.formulaPop}`}>
        <p className={styles.popHint}>{t('hint')}</p>
        <div className={styles.fRow}>
          <button type="button" className={styles.menuItem} onClick={() => go('§', '$')} data-testid="formula-inline">{t('inline')}</button>
          <button type="button" className={styles.menuItem} onClick={() => go('§', '$$')} data-testid="formula-display">{t('display')}</button>
        </div>
        <div className={styles.fGrid} role="group" aria-label={t('structures')}>
          {STRUCTURES.map(([id, snippet, glyph]) => (
            <button key={id} type="button" className={styles.fKey} title={t(`s.${id}`)} aria-label={t(`s.${id}`)} data-testid={`formula-${id}`} onClick={() => go(snippet)}>{glyph}</button>
          ))}
        </div>
        <div className={styles.fGrid} role="group" aria-label={t('greek')}>
          {GREEK.map(([ch, cmd]) => <button key={cmd} type="button" className={styles.fKey} title={`\\${cmd}`} aria-label={`\\${cmd}`} onClick={() => go(`\\${cmd} `)}>{ch}</button>)}
        </div>
        <div className={styles.fGrid} role="group" aria-label={t('symbols')}>
          {SYMBOLS.map(([ch, cmd]) => <button key={cmd} type="button" className={styles.fKey} title={`\\${cmd}`} aria-label={`\\${cmd}`} onClick={() => go(`\\${cmd} `)}>{ch}</button>)}
        </div>
      </div>
    </details>
  );
}
