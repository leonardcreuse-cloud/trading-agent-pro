'use client';

import { useTranslations } from 'next-intl';
import { Icon } from './icons';
import styles from './Studio.module.css';

/** Parcours d'accueil en 3 étapes, affiché à la première visite puis masqué (choix retenu sur l'appareil). */
export function Welcome({ onClose }: { onClose: () => void }) {
  const t = useTranslations('Studio.welcome');
  const steps = [['s1', 's1d'], ['s2', 's2d'], ['s3', 's3d']] as const;
  return (
    <section className={styles.welcome} aria-label={t('title')} data-testid="welcome">
      <ol>
        {steps.map(([title, desc], i) => (
          <li key={title}><span className={styles.stepNo} aria-hidden="true">{i + 1}</span><span><strong>{t(title)}</strong><em>{t(desc)}</em></span></li>
        ))}
      </ol>
      <button type="button" className={styles.iconBtn} onClick={onClose} aria-label={t('close')} title={t('close')} data-testid="welcome-close"><Icon name="x" /></button>
    </section>
  );
}
