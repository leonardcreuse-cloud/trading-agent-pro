import { workOnce } from '@/lib/converter/service';
import { guard, json } from '@/lib/http';
import { getStore } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * Fait avancer la file de rendu : traite des pages (les plus prioritaires d'abord, toutes conversions confondues) pendant au plus ~40 s.
 * Appelé en parallèle par le navigateur pendant qu'une conversion est en cours ; le cron (production) prend le relais si l'onglet est fermé.
 * Un utilisateur connecté ne peut rien en tirer d'autre que faire avancer la file (il n'obtient aucune donnée d'autrui).
 */
export async function POST(req: Request) {
  const g = await guard(req, { write: true, rate: { key: 'work', limit: 300, window: 600 } });
  if (!g.ok) return g.res;
  const store = getStore();
  const t0 = Date.now();
  let worked = 0, failed = 0;
  while (Date.now() - t0 < 40_000) {
    const r = await workOnce(store);
    if (!r.worked) break;
    worked++;
    if (!r.ok) failed++;
  }
  return json({ worked, failed });
}
