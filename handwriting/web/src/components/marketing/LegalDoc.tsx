import { getLocale, getTranslations } from 'next-intl/server';
import { BRAND } from '@/config/brand';
import { HOST, LEGAL, legalComplete, missingLegalFields } from '@/config/legal';
import { planFacts } from '@/lib/planFacts';
import styles from '@/app/[locale]/content.module.css';

type Section = { title: string; body: string[] };

/** Remplace {publisher}, {email}… par la valeur de `legal.ts`, ou par un repère bien visible si elle manque : jamais d'information inventée. */
export async function LegalDoc({ doc }: { doc: 'terms' | 'privacy' | 'notice' }) {
  const t = await getTranslations('Legal');
  const locale = await getLocale();
  const placeholder = t('placeholder');
  const facts = planFacts(locale === 'fr' ? 'fr' : 'en');
  const franchise = LEGAL.vatRegime === 'franchise';
  const vars: Record<string, string | undefined> = {
    ...facts, brand: BRAND.name, publisher: LEGAL.publisher, legalForm: LEGAL.legalForm, address: LEGAL.address, registration: LEGAL.registration, vat: LEGAL.vat, director: LEGAL.director, email: LEGAL.email,
    law: LEGAL.law ?? (locale === 'fr' ? 'le droit français' : 'French law'), host: HOST.name, hostUrl: HOST.url,
    // mention de TVA selon le régime de l'éditeur (franchise en base : aucun numéro de TVA, prix sans TVA) ; vide → repère « à compléter »
    vatLine: franchise ? t('vatFranchise') : LEGAL.vat ? t('vatNumber', { vat: LEGAL.vat }) : undefined,
    priceTax: t(franchise ? 'priceTaxFranchise' : 'priceTaxStandard'),
  };
  const render = (text: string) => text.split(/(\{[a-zA-Z]+\})/g).map((part, i) => {
    const m = /^\{([a-zA-Z]+)\}$/.exec(part);
    if (!m) return part;
    const v = vars[m[1]!];
    return v ? v : <span key={i} className={styles.todo}>{placeholder}</span>;
  });
  const sections = t.raw(`${doc}.sections`) as Section[];
  const missing = missingLegalFields();
  return (
    <div className={styles.doc}>
      {!legalComplete() && (
        <div className={styles.banner} role="note">
          <p>{t('draftBanner')}</p>
          <p>{t('missing', { fields: missing.map((f) => (t.has(`fieldNames.${f}` as never) ? t(`fieldNames.${f}` as never) : f)).join(', ') })}</p>
        </div>
      )}
      {sections.map((s) => (
        <section key={s.title}>
          <h2>{s.title}</h2>
          {s.body.map((p, i) => <p key={i}>{render(p)}</p>)}
        </section>
      ))}
    </div>
  );
}
