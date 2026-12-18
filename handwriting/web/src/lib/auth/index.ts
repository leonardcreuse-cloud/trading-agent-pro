import 'server-only';
import { headers } from 'next/headers';
import { createAuth, type Auth } from './config';
import { makeMailer } from './mailer';
import { getPool } from '../db';

const g = globalThis as unknown as { __manuscritAuth?: Auth };

function siteUrl(): string {
  if (process.env.BETTER_AUTH_URL) return process.env.BETTER_AUTH_URL;
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return 'http://localhost:3000';
}

/** Hôtes autorisés à appeler l'API d'authentification (alias de branche et de production Vercel compris). */
function trustedOrigins(): string[] {
  return [siteUrl(), process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
    .filter((x): x is string => !!x)
    .map((h) => (h.startsWith('http') ? h : `https://${h}`));
}

export function getAuth(): Auth {
  if (!g.__manuscritAuth) {
    const secret = process.env.BETTER_AUTH_SECRET;
    if (!secret) throw new Error('BETTER_AUTH_SECRET est requis (≥ 32 caractères).');
    g.__manuscritAuth = createAuth({ pool: getPool(), mailer: makeMailer(), baseURL: siteUrl(), secret, production: process.env.NODE_ENV === 'production', trustedOrigins: trustedOrigins() });
  }
  return g.__manuscritAuth;
}

/** Utilisateur connecté (ou null) pour un composant serveur / une route. */
export async function getSessionUser() {
  const s = await getAuth().api.getSession({ headers: await headers() });
  return s ? { id: s.user.id, email: s.user.email, name: s.user.name, emailVerified: s.user.emailVerified } : null;
}
