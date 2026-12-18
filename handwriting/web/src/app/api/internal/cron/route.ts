import { timingSafeEqual } from 'node:crypto';
import { workOnce } from '@/lib/converter/service';
import { withService } from '@/lib/db';
import { json } from '@/lib/http';
import { getStore } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 300;

/**
 * Tâche planifiée (Vercel Cron, chaque minute, production seulement) : vide la file de rendu si aucun onglet ne le fait, balaie les tâches
 * bloquées (rendues en échec + remboursées après 3 essais), et applique la rétention (fichiers d'abord, ligne ensuite).
 * Protégée par CRON_SECRET (Vercel l'envoie en `Authorization: Bearer`) ; sans secret configuré : 404.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.length < 16) return new Response('Not Found', { status: 404 });
  const got = Buffer.from(req.headers.get('authorization') ?? '');
  const want = Buffer.from(`Bearer ${secret}`);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return new Response('Not Found', { status: 404 });

  const store = getStore();
  const t0 = Date.now();
  let worked = 0;
  while (Date.now() - t0 < 240_000) { const r = await workOnce(store); if (!r.worked) break; worked++; }
  const swept = await withService(async (c) => (await c.query('select public.sweep_render_tasks() as n')).rows[0]!.n as number);
  // rétention : conversions expirées — suppression des fichiers AVANT de marquer la ligne
  const expired = await withService(async (c) => (await c.query('select conversion_id, paths from public.list_expired_conversions(now(), 100)')).rows as { conversion_id: string; paths: string[] }[]);
  let purged = 0;
  for (const e of expired) {
    await store.remove(e.paths);
    purged += await withService(async (c) => (await c.query('select public.mark_conversions_expired($1::uuid[]) as n', [[e.conversion_id]])).rows[0]!.n as number);
  }
  const maintenance = await withService(async (c) => (await c.query('select public.purge_operational_data() as r')).rows[0]!.r);
  return json({ worked, swept, purged, maintenance });
}
