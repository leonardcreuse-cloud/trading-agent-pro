import { createConversion, listConversions } from '@/lib/converter/service';
import { guard, json } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 30;

/** Historique de l'utilisateur (lu sous RLS). */
export async function GET(req: Request) {
  const g = await guard(req);
  if (!g.ok) return g.res;
  return json({ conversions: await listConversions(g.userId) });
}

/** Crée une conversion : droits de l'offre, pagination et quota vérifiés côté serveur AVANT tout rendu. Le rendu se fait ensuite via /api/convert/work. */
export async function POST(req: Request) {
  const g = await guard(req, { write: true, rate: { key: 'convert', limit: 20, window: 600 } });
  if (!g.ok) return g.res;
  const body = await req.json().catch(() => null);
  const r = await createConversion(g.userId, body);
  return r.ok ? json({ id: r.id, pages: r.pages }, 201) : json({ error: r.code, violations: r.violations, details: r.details }, r.status);
}
