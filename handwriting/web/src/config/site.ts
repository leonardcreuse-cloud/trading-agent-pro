/** Adresse publique du site (liens canoniques, plan du site, données structurées). Jamais d'URL en dur dans les pages. */
export function siteUrl(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '') || (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : '') || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

/** Pages publiques indexables (chemin sans préfixe de langue). L'ordre est celui du plan du site. */
export const PUBLIC_PATHS = ['', '/convert', '/pricing', '/faq', '/legal/terms', '/legal/privacy', '/legal/notice'] as const;

/** Pages qui ne doivent jamais être indexées (comptes, réinitialisation) — voir robots.ts. */
export const PRIVATE_PATHS = ['/account', '/reset-password', '/forgot-password', '/login', '/signup'] as const;

/**
 * Paiement en ligne ouvert ? Tant que Stripe n'est pas branché (jalon J6), les offres payantes affichent « Me prévenir » au lieu d'un
 * bouton d'achat : on ne promet jamais un achat qui n'existe pas. À passer à `true` avec le jalon J6.
 */
export const BILLING_OPEN = false;
