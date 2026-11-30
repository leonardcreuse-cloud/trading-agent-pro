/**
 * Informations légales de l'éditeur — à COMPLÉTER par le titulaire (rien n'est inventé ici).
 * Tant qu'un champ obligatoire manque, les pages légales affichent un bandeau « version provisoire » et sont exclues des moteurs de recherche.
 * Les textes (messages `Legal.*`) sont un PROJET de rédaction à faire relire par un juriste avant l'ouverture publique.
 */
export interface LegalInfo {
  /** Raison sociale, ou nom et prénom pour un entrepreneur individuel. */
  publisher?: string;
  /** Forme juridique (SAS, SARL, EI, micro-entreprise…). */
  legalForm?: string;
  address?: string;
  /** SIREN / SIRET. */
  registration?: string;
  /** Numéro de TVA intracommunautaire (ou mention « TVA non applicable »). */
  vat?: string;
  /** Directeur de la publication. */
  director?: string;
  /** Adresse e-mail de contact (et de la protection des données). */
  email?: string;
  /** Juridiction compétente / droit applicable, si différent de la France. */
  law?: string;
}

export const LEGAL: LegalInfo = {
  publisher: undefined,
  legalForm: undefined,
  address: undefined,
  registration: undefined,
  vat: undefined,
  director: undefined,
  email: undefined,
  law: undefined,
};

/** Hébergeur : fait technique (Vercel). L'adresse postale est à reprendre de https://vercel.com/legal avant publication : elle n'est pas écrite ici faute de pouvoir la vérifier. */
export const HOST = { name: 'Vercel Inc.', url: 'https://vercel.com' } as const;

const REQUIRED: (keyof LegalInfo)[] = ['publisher', 'address', 'registration', 'director', 'email'];
export const missingLegalFields = (info: LegalInfo = LEGAL): (keyof LegalInfo)[] => REQUIRED.filter((k) => !info[k]?.trim());
export const legalComplete = (info: LegalInfo = LEGAL): boolean => missingLegalFields(info).length === 0;
