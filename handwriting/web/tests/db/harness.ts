/**
 * Banc de test SQL : crée une base jetable, y applique le prélude (privilèges par défaut permissifs) puis les VRAIES migrations,
 * et permet d'exécuter des requêtes sous le rôle voulu avec l'identité `app.user_id` que le serveur positionne (src/lib/db.ts).
 *
 * Source de Postgres : PG_TEST_URL (service externe, ex. CI) sinon le serveur local éphémère de scripts/pg-local.mjs
 * (dossier du socket dans PG_TEST_HOST, posé par global-setup.ts).
 */
import { Pool, type PoolClient, type PoolConfig } from 'pg';
import { readFileSync, readdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { plansForSync } from '@/config/plans';

const ROOT = path.resolve(__dirname, '..', '..');
const MIGRATIONS = process.env.MIGRATIONS_DIR ?? path.join(ROOT, 'db', 'migrations');

export type Json = Record<string, unknown>;
export type Role = 'service_role' | 'authenticated' | 'anon';

function connConfig(database: string): PoolConfig {
  if (process.env.PG_TEST_URL) {
    const u = new URL(process.env.PG_TEST_URL);
    u.pathname = '/' + database;
    return { connectionString: u.toString() };
  }
  const host = process.env.PG_TEST_HOST;
  if (!host) throw new Error('Postgres de test introuvable : définissez PG_TEST_URL, ou lancez `npm run test:db`.');
  return { host, user: 'postgres', database };
}

export function dbUrl(database: string): string {
  if (process.env.PG_TEST_URL) { const u = new URL(process.env.PG_TEST_URL); u.pathname = '/' + database; return u.toString(); }
  return `postgresql://postgres@localhost/${database}?host=${encodeURIComponent(process.env.PG_TEST_HOST ?? '')}`;
}

let rolesReady: Promise<void> | null = null;
function ensureRoles(): Promise<void> {
  rolesReady ??= (async () => {
    const pool = new Pool({ ...connConfig('postgres'), max: 1 });
    try {
      // idempotent ; verrou consultatif : plusieurs fichiers de test peuvent démarrer en même temps
      await pool.query(`select pg_advisory_lock(727001)`);
      await pool.query(`do $$ begin
        if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
        if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
        if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
      end $$`);
      await pool.query(`select pg_advisory_unlock(727001)`);
    } finally {
      await pool.end();
    }
  })();
  return rolesReady;
}

export class TestDb {
  constructor(readonly name: string, readonly pool: Pool) {}

  /** Une transaction sous le rôle (et l'identité JWT) voulus. `commit:false` annule tout à la fin. */
  async tx<T>(role: Role | null, uid: string | null, fn: (c: PoolClient) => Promise<T>, opts: { commit?: boolean } = {}): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query('begin');
      if (role) await c.query(`set local role ${role}`);
      if (uid) await c.query(`select set_config('app.user_id', $1, true)`, [uid]);
      const out = await fn(c);
      await c.query(opts.commit === false ? 'rollback' : 'commit');
      return out;
    } catch (e) {
      try { await c.query('rollback'); } catch { /* connexion déjà fermée */ }
      throw e;
    } finally {
      c.release();
    }
  }

  service<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> { return this.tx('service_role', null, fn); }
  asUser<T>(uid: string, fn: (c: PoolClient) => Promise<T>, opts?: { commit?: boolean }): Promise<T> { return this.tx('authenticated', uid, fn, opts); }
  anon<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> { return this.tx('anon', null, fn); }
  /** Propriétaire de la base (équivalent du rôle `postgres`) : préparation et inspection uniquement. */
  owner<T>(fn: (c: PoolClient) => Promise<T>): Promise<T> { return this.tx(null, null, fn); }

  /** Appelle une fonction de `public` en tant que service_role ; renvoie sa valeur (jsonb décodé). */
  async rpc<T = Json>(fn: string, args: unknown[] = []): Promise<T> {
    return this.service(async (c) => {
      const ph = args.map((_, i) => `$${i + 1}`).join(', ');
      const r = await c.query(`select public.${fn}(${ph}) as r`, args);
      return r.rows[0].r as T;
    });
  }

  async newUser(email = `u${randomUUID().slice(0, 8)}@example.test`): Promise<string> {
    return this.owner(async (c) => (await c.query(`insert into auth.users (email) values ($1) returning id`, [email])).rows[0].id as string);
  }

  /** Abonnement payant « vivant » pour un utilisateur (ce que le webhook Stripe écrirait). */
  async subscribe(userId: string, planId: string, o: { status?: string; start?: string; end?: string; pastDueSince?: string | null } = {}): Promise<void> {
    await this.owner((c) => c.query(
      `insert into public.subscriptions (user_id, plan_id, status, stripe_customer_id, stripe_subscription_id, current_period_start, current_period_end, past_due_since)
       values ($1, $2, $3, $4, $5, $6::timestamptz, $7::timestamptz, $8)`,
      [userId, planId, o.status ?? 'active', 'cus_' + userId.slice(0, 8), 'sub_' + randomUUID().slice(0, 12),
        o.start ?? new Date(Date.now() - 5 * 86400_000).toISOString(), o.end ?? new Date(Date.now() + 25 * 86400_000).toISOString(), o.pastDueSince ?? null],
    ));
  }

  /** URL de connexion à CETTE base (pour lancer les scripts réels : db-migrate, db-sync-plans). */
  url(): string { return dbUrl(this.name); }

  async destroy(): Promise<void> {
    await this.pool.end();
    const admin = new Pool({ ...connConfig('postgres'), max: 1 });
    try { await admin.query(`drop database if exists ${this.name} with (force)`); } finally { await admin.end(); }
  }
}

/** Base neuve : prélude + toutes les migrations + offres synchronisées depuis src/config/plans.ts. */
export async function createTestDb(opts: { plans?: boolean; empty?: boolean } = {}): Promise<TestDb> {
  await ensureRoles();
  const name = 'test_' + randomUUID().replace(/-/g, '').slice(0, 12);
  const admin = new Pool({ ...connConfig('postgres'), max: 1 });
  try { await admin.query(`create database ${name}`); } finally { await admin.end(); }
  const pool = new Pool({ ...connConfig(name), max: 30 });
  // 57P01 = connexion coupée par `drop database … with (force)` au démontage : attendu, ne doit pas faire échouer l'exécution
  pool.on('error', (e: Error & { code?: string }) => { if (e.code !== '57P01') throw e; });
  if (opts.empty) return new TestDb(name, pool);                       // base vierge : pour tester les scripts de migration eux-mêmes
  await pool.query(readFileSync(path.join(__dirname, 'prelude.sql'), 'utf8'));
  for (const f of readdirSync(MIGRATIONS).filter((n) => n.endsWith('.sql')).sort()) await pool.query(readFileSync(path.join(MIGRATIONS, f), 'utf8'));
  const db = new TestDb(name, pool);
  if (opts.plans !== false) await db.rpc('sync_plans', [JSON.stringify(plansForSync())]);
  return db;
}

export const uuid = (): string => randomUUID();
