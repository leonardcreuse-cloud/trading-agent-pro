/**
 * OFFRES — source UNIQUE de vérité (prix, quotas, droits). Tout le reste en dérive :
 *   - la base de données (table `plans`) est synchronisée depuis ce fichier par `public.sync_plans` (`npm run db:sync-plans`) ;
 *   - le serveur applique les restrictions depuis ce fichier (jamais depuis le navigateur) ;
 *   - la page des tarifs et le convertisseur les affichent depuis ce fichier.
 *
 * Modifier une offre = modifier CE fichier, puis synchroniser. Un test (tests/plans.test.ts) vérifie la cohérence interne
 * (une offre supérieure n'a jamais moins de droits qu'une offre inférieure) et la correspondance avec la base.
 *
 * Prix : par mois, TTC, en centimes d'euro. Les identifiants de prix Stripe sont dans l'environnement (jamais ici).
 */

export const PLAN_IDS = ['free', 'starter', 'pro', 'premium'] as const;
export type PlanId = (typeof PLAN_IDS)[number];

/** Identifiants du moteur (voir engine/papers.js, engine/ink.js). */
export const PAPER_IDS = ['blank', 'seyes', 'grid', 'ruled', 'exam', 'aged'] as const;
export type PaperId = (typeof PAPER_IDS)[number];
export const INK_IDS = ['noir', 'bleu', 'rouge'] as const;
export type InkId = (typeof INK_IDS)[number];
/** Types de stylo (engine/ink.js, PEN_IDS) et annotations en ligne (engine/layout.js : hl surligneur, ul souligné, st barré, ci entouré, bx encadré). */
export const PEN_IDS = ['ballpoint', 'gel', 'felt', 'fountain', 'pencil'] as const;
export type PenId = (typeof PEN_IDS)[number];
/** Formats de page (engine/papers.js FORMATS), marges (MARGINS), alignement du texte et champs de l'en-tête de copie d'examen (headerFields). */
export const PAGE_SIZE_IDS = ['a4', 'a5', 'letter'] as const;
export type PageSizeId = (typeof PAGE_SIZE_IDS)[number];
export const MARGIN_IDS = ['narrow', 'normal', 'wide'] as const;
export type MarginId = (typeof MARGIN_IDS)[number];
export const ALIGN_IDS = ['left', 'center', 'right'] as const;
export type AlignId = (typeof ALIGN_IDS)[number];
/** Décor et intensité de la photo (mode photo). */
export const SCENE_IDS = ['wood', 'white', 'dark'] as const;
export type SceneId = (typeof SCENE_IDS)[number];
export const HEADER_KEYS = ['nom', 'prenom', 'numero', 'date', 'epreuve'] as const;
export const ANNOTATION_KINDS = ['hl', 'ul', 'st', 'ci', 'bx'] as const;
export type AnnotationKind = (typeof ANNOTATION_KINDS)[number];
/** Couleurs de surligneur, dans l'ordre d'octroi (engine/marker.js COLORS) : une offre « N couleurs » donne les N premières. */
export const HIGHLIGHTER_COLORS = ['yellow', 'pink', 'green', 'blue', 'orange'] as const;

export type RenderMode = 'scan' | 'photo';
export type ExportFormat = 'pdf' | 'png' | 'zip';
export const EXPORT_FORMATS = ['pdf', 'png', 'zip'] as const;
export type Dpi = 100 | 150 | 200 | 300;
/** Niveau de réglages exposés : basic = taille, inclinaison, pression ; extended = + espacement ; advanced = tous les curseurs, graine, en-tête d'examen. */
export type SettingsLevel = 'basic' | 'extended' | 'advanced';

export interface PlanFeatures {
  /** Nombre de styles d'écriture accessibles = les N premiers de la liste du moteur (null = tous). */
  styleLimit: number | null;
  papers: readonly PaperId[];
  inks: readonly InkId[];
  modes: readonly RenderMode[];
  formats: readonly ExportFormat[];
  maxDpi: Dpi;
  settings: SettingsLevel;
  /** Filigrane discret en pied de page (offre gratuite) : levier de conversion n°1, retiré dès STARTER. */
  watermark: boolean;
  /** Usage commercial des rendus autorisé (vente, clients, supports publiés). */
  commercialUse: boolean;
  /** Aperçu filigrané de « Mon écriture » (calculé dans le navigateur, sans coût serveur) ; l'enregistrement et l'export exigent un profil (maxCustomHandwritings). */
  customHandwritingPreview: boolean;
  /** Stylos disponibles. */
  pens: readonly PenId[];
  /** Niveau maximal d'imperfections (0 = écriture propre ; 1–3 : mots ratés puis barrés, taches d'encre). */
  maxImperfections: 0 | 1 | 2 | 3;
  /** Formats de page (A4 pour tous ; A5 et US Letter à partir de STARTER). */
  pageSizes: readonly PageSizeId[];
  /** Annotations autorisées (le serveur refuse, avant tout rendu et sans consommer de quota, un texte qui en emploie d'autres). */
  annotations: readonly AnnotationKind[];
  /** Nombre de couleurs de surligneur = les N premières de `marker.COLORS` (jaune, rose, vert, bleu, orange). */
  highlighterColors: number;
}

export interface PlanConfig {
  id: PlanId;
  name: string;
  priceCents: number;
  currency: 'eur';
  quota: { pagesPerDay: number } | { pagesPerMonth: number };
  maxPagesPerDocument: number;
  historyDays: number;
  /** Priorité de traitement dans la file de rendu (plus grand = servi d'abord). */
  priority: number;
  /** Nombre d'écritures personnalisées (« Mon écriture »). */
  maxCustomHandwritings: number;
  features: PlanFeatures;
}

export const PLANS: Readonly<Record<PlanId, PlanConfig>> = {
  free: {
    id: 'free', name: 'Free', priceCents: 0, currency: 'eur',
    quota: { pagesPerDay: 2 },
    maxPagesPerDocument: 2, historyDays: 7, priority: 0, maxCustomHandwritings: 0,
    features: {
      styleLimit: 3, papers: ['blank', 'ruled', 'grid'], inks: ['noir', 'bleu'], modes: ['scan'], formats: ['pdf'],
      maxDpi: 150, settings: 'basic', watermark: true, commercialUse: false, customHandwritingPreview: true, pens: ['ballpoint'], pageSizes: ['a4'], maxImperfections: 0, annotations: ['hl'], highlighterColors: 1,
    },
  },
  starter: {
    id: 'starter', name: 'Starter', priceCents: 499, currency: 'eur',
    quota: { pagesPerMonth: 100 },
    maxPagesPerDocument: 20, historyDays: 30, priority: 0, maxCustomHandwritings: 0,
    features: {
      styleLimit: 10, papers: ['blank', 'seyes', 'grid', 'ruled', 'exam', 'aged'], inks: ['noir', 'bleu', 'rouge'], modes: ['scan'],
      formats: ['pdf', 'png'], maxDpi: 200, settings: 'extended', watermark: false, commercialUse: false, customHandwritingPreview: true, pens: ['ballpoint', 'gel', 'felt'], pageSizes: ['a4', 'a5', 'letter'], maxImperfections: 2, annotations: ['hl', 'ul', 'st'], highlighterColors: 3,
    },
  },
  pro: {
    id: 'pro', name: 'Pro', priceCents: 999, currency: 'eur',
    quota: { pagesPerMonth: 500 },
    maxPagesPerDocument: 60, historyDays: 365, priority: 0, maxCustomHandwritings: 1,
    features: {
      styleLimit: null, papers: ['blank', 'seyes', 'grid', 'ruled', 'exam', 'aged'], inks: ['noir', 'bleu', 'rouge'], modes: ['scan', 'photo'],
      formats: ['pdf', 'png', 'zip'], maxDpi: 300, settings: 'advanced', watermark: false, commercialUse: true, customHandwritingPreview: true, pens: ['ballpoint', 'gel', 'felt', 'fountain', 'pencil'], pageSizes: ['a4', 'a5', 'letter'], maxImperfections: 3, annotations: ['hl', 'ul', 'st', 'ci', 'bx'], highlighterColors: 5,
    },
  },
  premium: {
    id: 'premium', name: 'Premium', priceCents: 1999, currency: 'eur',
    quota: { pagesPerMonth: 2000 },
    maxPagesPerDocument: 120, historyDays: 365, priority: 10, maxCustomHandwritings: 5,
    features: {
      styleLimit: null, papers: ['blank', 'seyes', 'grid', 'ruled', 'exam', 'aged'], inks: ['noir', 'bleu', 'rouge'], modes: ['scan', 'photo'],
      formats: ['pdf', 'png', 'zip'], maxDpi: 300, settings: 'advanced', watermark: false, commercialUse: true, customHandwritingPreview: true, pens: ['ballpoint', 'gel', 'felt', 'fountain', 'pencil'], pageSizes: ['a4', 'a5', 'letter'], maxImperfections: 3, annotations: ['hl', 'ul', 'st', 'ci', 'bx'], highlighterColors: 5,
    },
  },
};

/**
 * Facturation annuelle : 2 mois offerts (−17 %). Seuls les montants vivent ici ; les identifiants de prix Stripe sont dans
 * l'environnement. Pas d'annuel pour FREE.
 */
export const ANNUAL_MONTHS_CHARGED = 10;
export function annualPriceCents(id: PlanId): number | null {
  const p = PLANS[id];
  return p.priceCents > 0 ? p.priceCents * ANNUAL_MONTHS_CHARGED : null;
}

/**
 * Packs de pages ponctuels (paiement unique, hors abonnement) : pour les pics d'usage sans changer d'offre. Réservés aux abonnés
 * payants ; crédités sur un solde qui expire au bout de `validMonths`, consommé APRÈS le quota de l'offre.
 */
export const PAGE_PACKS = [{ id: 'pack50', pages: 50, priceCents: 299, validMonths: 12 }] as const;

export const PLAN_LIST: readonly PlanConfig[] = PLAN_IDS.map((id) => PLANS[id]);

/** Recherche sur les clés PROPRES uniquement : `getPlan('constructor')` ou `getPlan('__proto__')` ne renvoient jamais rien d'hérité. */
export function getPlan(id: string): PlanConfig | undefined {
  return Object.hasOwn(PLANS, id) ? PLANS[id as PlanId] : undefined;
}

/** Ligne attendue par `public.sync_plans` (noms de colonnes SQL). */
export function planToDbRow(p: PlanConfig, sort: number) {
  return {
    id: p.id,
    name: p.name,
    price_cents: p.priceCents,
    currency: p.currency,
    pages_per_day: 'pagesPerDay' in p.quota ? p.quota.pagesPerDay : null,
    pages_per_month: 'pagesPerMonth' in p.quota ? p.quota.pagesPerMonth : null,
    max_pages_per_document: p.maxPagesPerDocument,
    history_days: p.historyDays,
    priority: p.priority,
    max_custom_handwritings: p.maxCustomHandwritings,
    sort,
    features: p.features,
  };
}

export function plansForSync() {
  return PLAN_LIST.map((p, i) => planToDbRow(p, i));
}

/** Nombre total d'écritures du moteur (le test tests/policy.test.ts vérifie qu'il correspond à engine.styles.STYLES). */
export const TOTAL_STYLES = 12;
