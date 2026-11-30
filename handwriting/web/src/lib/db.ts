import 'server-only';
import { Pool, type PoolClient } from 'pg';

/**
 * Accès à Postgres (Neon / Vercel Postgres). UNE connexion serveur, propriétaire des tables ; l'isolation entre utilisateurs repose sur
 * la RLS : pour lire « en tant que » un utilisateur, on ouvre une transaction, on bascule vers le rôle `authenticated` et on pose
 * `app.user_id` (lu par `auth.uid()`). `set local` s'efface à la fin de la transaction : compatible avec un pooleur en mode
 * transaction et sans fuite d'identité d'une requête à la suivante.
 *
 * - `withService` : opérations du serveur (webhooks, quotas, file de rendu…) — jamais déclenchées directement par un identifiant fourni
 *   par le navigateur sans vérification.
 * - `withUser`   : lectures/écritures permises à l'utilisateur, filtrées par la RLS.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const g = globalThis as unknown as { __manuscritPool?: Pool };

export function getPool(): Pool {
  const url = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (!url) throw new Error('DATABASE_URL (ou POSTGRES_URL) est requis.');
  // réutilisé entre les invocations d'une même instance serverless ; petit : le pooleur de l'hébergeur multiplexe
  g.__manuscritPool ??= new Pool({ connectionString: url, max: Number(process.env.DATABASE_POOL_MAX ?? 5), idleTimeoutMillis: 10_000 });
  return g.__manuscritPool;
}


async function tx<T>(setup: ((c: PoolClient) => Promise<void>) | null, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await getPool().connect();
  try {
    await c.query('begin');
    if (setup) await setup(c);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) {
    await c.query('rollback').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export function withService<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> {
  return tx(null, fn);
}

export function withUser<T>(userId: string, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  if (!UUID.test(userId)) throw new Error('identifiant utilisateur invalide');
  return tx(async (c) => {
    await c.query('set local role authenticated');
    await c.query(`select set_config('app.user_id', $1, true)`, [userId]);
  }, fn);
}

/** Ferme le pool (tests, scripts). */
export async function closeDb(): Promise<void> {
  const p = g.__manuscritPool;
  g.__manuscritPool = undefined;
  await p?.end();
}
