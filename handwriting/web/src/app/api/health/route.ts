import { engineVersion } from '@/lib/engine';

/** Sonde de santé publique : ne révèle rien de sensible (pas de versions de plateforme, pas de variables d'environnement). */
export function GET() {
  let engine: string | null = null;
  try {
    engine = engineVersion();
  } catch {
    engine = null;
  }
  return Response.json({ ok: engine !== null, engine }, { status: engine ? 200 : 503, headers: { 'Cache-Control': 'no-store' } });
}
