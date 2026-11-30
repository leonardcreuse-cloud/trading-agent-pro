/**
 * Identité de la marque — source UNIQUE du nom affiché (en-tête, titres, e-mails, noms de fichiers, filigrane, PDF).
 * Renommer le produit = modifier ce fichier (+ les textes de `messages/*.json` qui s'écrivent avec `{brand}`).
 * Les identifiants TECHNIQUES (clés de stockage local, noms de paquets, projet d'hébergement) restent inchangés exprès :
 * les renommer effacerait les brouillons des utilisateurs sans rien apporter.
 */
export const BRAND = {
  name: 'Calamo',
  /** Pour les noms de fichiers : minuscules, sans espace ni accent. */
  slug: 'calamo',
  /** Filigrane des rendus de l'offre gratuite (60 caractères max, imposé par le moteur). */
  watermark: 'Fait avec Calamo · version gratuite',
} as const;
