import { toNextJsHandler } from 'better-auth/next-js';
import { getAuth } from '@/lib/auth';
import { withService } from '@/lib/db';

export const runtime = 'nodejs';

import { createHash } from 'node:crypto';

/**
 * API d'authentification (Better Auth) précédée d'une LIMITATION DE DÉBIT comptée en base (partagée entre instances serverless) :
 *   - par adresse IP : 60 requêtes d'écriture / 10 min (large : un campus ou un bureau partagent une IP) ;
 *   - par COMPTE VISÉ (empreinte de l'e-mail, jamais l'adresse) : 8 tentatives de connexion ou de demande de réinitialisation / 10 min,
 *     ce qui bloque les essais de mots de passe sans pénaliser les autres utilisateurs d'une même IP.
 * Base injoignable ⇒ refus (503) : on ne laisse jamais passer sans compteur.
 */
const PER_ACCOUNT = /\/(sign-in\/email|request-password-reset|forget-password|send-verification-email)$/;

async function hit(key: string, limit: number): Promise<boolean> {
  return withService(async (c) => (await c.query('select public.rate_limit_hit($1, $2, $3) as ok', [key.slice(0, 190), limit, 600])).rows[0]?.ok as boolean);
}

async function limited(req: Request): Promise<Response | null> {
  if (req.method === 'GET' || req.method === 'HEAD') return null;
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip') || 'inconnue';
  const tooMany = () => Response.json({ message: 'Trop de tentatives. Réessayez dans quelques minutes.' }, { status: 429, headers: { 'Retry-After': '600' } });
  try {
    if (!(await hit(`auth:ip:${ip}`, 60))) return tooMany();
    if (PER_ACCOUNT.test(new URL(req.url).pathname)) {
      const body = (await req.clone().json().catch(() => null)) as { email?: unknown } | null;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
      if (email && !(await hit(`auth:acct:${createHash('sha256').update(email).digest('hex').slice(0, 32)}`, 8))) return tooMany();
    }
    return null;
  } catch {
    return Response.json({ message: 'Service momentanément indisponible.' }, { status: 503 });
  }
}

/** Service non configuré (secret ou base absents) : 503 propre plutôt qu'une erreur interne ; le détail reste dans les journaux du serveur. */
function unavailable(e: unknown): Response {
  console.error('[auth] indisponible :', e instanceof Error ? e.message : e);
  return Response.json({ message: 'Service momentanément indisponible.' }, { status: 503 });
}

export async function GET(req: Request) {
  try {
    return await toNextJsHandler(getAuth()).GET(req);
  } catch (e) {
    return unavailable(e);
  }
}

export async function POST(req: Request) {
  const refused = await limited(req);
  if (refused) return refused;
  try {
    return await toNextJsHandler(getAuth()).POST(req);
  } catch (e) {
    return unavailable(e);
  }
}
