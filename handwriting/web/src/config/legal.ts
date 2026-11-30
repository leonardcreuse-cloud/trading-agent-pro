/**
 * Informations légales de l'éditeur — à COMPLÉTER par le titulaire (rien n'est inventé ici).
 * Tant qu'un champ obligatoire manque, les pages légales affichent un bandeau « version provisoire » et sont exclues des moteurs de recherche.
 * Les textes (messages `Legal.*`) sont un PROJET de rédaction à faire relire par un juriste avant l'ouverture publique.
 *
 * Édité en entreprise individuelle (micro-entreprise) : `publisher` = nom et prénom de l'entrepreneur, `legalForm` = « Entrepreneur
 * individuel (micro-entreprise) », `registration` = numéro SIRET, `address` = adresse de l'entreprise (une adresse de domiciliation est
 * possible), `director` = le même nom.
 */
/** Régime de TVA : franchise en base (micro-entreprise sous les seuils : « TVA non applicable, art. 293 B du CGI », aucun numéro de TVA) ou assujetti (prix TTC, numéro de TVA affiché). */
export type VatRegime = 'franchise' | 'standard';

export interface LegalInfo {
  /** Raison sociale, ou nom et prénom pour un entrepreneur individuel. */
  publisher?: string;
  /** Forme juridique (SAS, SARL, EI, micro-entreprise…). */
  legalForm?: string;
  address?: string;
  /** SIREN / SIRET. */
  registration?: string;
  /** Numéro de TVA intracommunautaire — seulement si l'éditeur est assujetti à la TVA (`vatRegime: 'standard'`). */
  vat?: string;
  /** Régime de TVA de l'éditeur : il détermine la mention de TVA affichée près des prix, dans les CGU et dans les mentions légales. */
  vatRegime: VatRegime;
  /** Directeur de la publication. */
  director?: string;
  /** Adresse e-mail de contact (et de la protection des données). */
  email?: string;
  /** Juridiction compétente / droit applicable, si différent de la France. */
  law?: string;
}

export const LEGAL: LegalInfo = {
  publisher: 'Leonard Creuse',
  legalForm: 'Entrepreneur individuel (micro-entreprise)',
  address: '2 bis rue Dambourney, 76100 Rouen, France',
  registration: '132312810 (SIREN)',
  vat: undefined,
  // Franchise en base de TVA (micro-entrepreneur, confirmé par le titulaire le 2026-11-30) ; passer à 'standard' dès l'assujettissement (et renseigner `vat`).
  vatRegime: 'franchise',
  director: 'Leonard Creuse',
  email: 'leonard.creuse@gmail.com',
  law: undefined,
};

/** Hébergeur : fait technique (Vercel). L'adresse postale est à reprendre de https://vercel.com/legal avant publication : elle n'est pas écrite ici faute de pouvoir la vérifier. */
export const HOST = { name: 'Vercel Inc.', url: 'https://vercel.com' } as const;

const REQUIRED: (keyof LegalInfo)[] = ['publisher', 'address', 'registration', 'director', 'email'];
/** Champs obligatoires encore vides ; le numéro de TVA n'est exigé que d'un éditeur assujetti. */
export const missingLegalFields = (info: LegalInfo = LEGAL): (keyof LegalInfo)[] =>
  [...REQUIRED, ...(info.vatRegime === 'standard' ? (['vat'] as const) : [])].filter((k) => !String(info[k] ?? '').trim());
export const legalComplete = (info: LegalInfo = LEGAL): boolean => missingLegalFields(info).length === 0;
