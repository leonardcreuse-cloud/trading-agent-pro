import 'server-only';
import { getSessionUser } from '@/lib/auth';
import { withService } from '@/lib/db';

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

/** Défense CSRF : une requête qui modifie l'état doit venir de NOTRE origine (en plus du cookie SameSite). */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get('origin');
  if (!origin) return true;                                  // appels serveur à serveur, outils : pas de navigateur donc pas de CSRF
  try { return new URL(origin).host === (req.headers.get('x-forwarded-host') ?? new URL(req.url).host); } catch { return false; }
}

/** Limitation de débit par utilisateur, comptée en base. Base injoignable ⇒ refus. */
export async function allow(key: string, limit: number, windowSeconds: number): Promise<boolean> {
  try {
    return await withService(async (c) => (await c.query('select public.rate_limit_hit($1, $2, $3) as ok', [key.slice(0, 190), limit, windowSeconds])).rows[0]?.ok as boolean);
  } catch {
    return false;
  }
}

export type Guard = { ok: true; userId: string } | { ok: false; res: Response };

/** Utilisateur connecté, origine saine (pour les écritures), débit respecté. */
export async function guard(req: Request, opts: { write?: boolean; rate?: { key: string; limit: number; window: number } } = {}): Promise<Guard> {
  if (opts.write && !sameOrigin(req)) return { ok: false, res: json({ error: 'forbidden_origin' }, 403) };
  const user = await getSessionUser().catch(() => null);
  if (!user) return { ok: false, res: json({ error: 'unauthenticated' }, 401) };
  if (opts.rate && !(await allow(`${opts.rate.key}:${user.id}`, opts.rate.limit, opts.rate.window))) return { ok: false, res: json({ error: 'rate_limited' }, 429, { 'Retry-After': String(opts.rate.window) }) };
  return { ok: true, userId: user.id };
}
