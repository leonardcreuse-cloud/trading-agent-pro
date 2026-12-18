import { timingSafeEqual } from 'node:crypto';
import { renderDigest, SELFTEST_CASES, type SelftestCase } from '@/lib/engine/selftest';
import { engineVersion } from '@/lib/engine';

export const runtime = 'nodejs';
export const maxDuration = 60;

const notFound = () => new Response('Not Found', { status: 404 });

/**
 * Auto-test de déploiement : rend la page de référence avec le moteur et le canvas natif DANS la fonction serverless, et
 * renvoie l'empreinte des pixels. Désactivé (404) tant que ENGINE_SELFTEST_TOKEN n'est pas défini ; jeton comparé en
 * temps constant. Aucune donnée utilisateur, aucun effet de bord.
 */
export async function GET(req: Request) {
  const expected = process.env.ENGINE_SELFTEST_TOKEN;
  if (!expected || expected.length < 16) return notFound();
  const got = Buffer.from(req.headers.get('x-selftest-token') ?? '');
  const want = Buffer.from(expected);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return notFound();

  const asked = new URL(req.url).searchParams.get('case') ?? '';
  const which: SelftestCase = Object.hasOwn(SELFTEST_CASES, asked) ? (asked as SelftestCase) : 'scan150';
  const t0 = performance.now();
  const digest = await renderDigest(which);
  return Response.json(
    { engine: engineVersion(), case: which, ms: Math.round(performance.now() - t0), rssMb: Math.round(process.memoryUsage().rss / 1048576), ...digest },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
