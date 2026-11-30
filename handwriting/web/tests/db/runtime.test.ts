// src/lib/db.ts sur un vrai Postgres : withUser applique la RLS, withService non, aucune identité ne fuit d'une transaction à l'autre.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, uuid, type TestDb } from './harness';

let db: TestDb;
let A: string, B: string;
let lib: typeof import('@/lib/db');

beforeAll(async () => {
  db = await createTestDb();
  A = await db.newUser('a@x.test'); B = await db.newUser('b@x.test');
  for (const u of [A, B]) {
    await db.subscribe(u, 'pro');
    await db.owner((c) => c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'doc', $2, now() + interval '1 day')`, [u, 'secret ' + u]));
  }
  process.env.DATABASE_URL = db.url();
  lib = await import('@/lib/db');
});
afterAll(async () => { await lib?.closeDb(); await db.destroy(); });

describe('src/lib/db.ts', () => {
  it('withUser : ne voit que ses lignes (RLS), withService voit tout', async () => {
    const mine = await lib.withUser(A, async (c) => (await c.query('select user_id from public.documents')).rows.map((r) => r.user_id));
    expect(mine).toEqual([A]);
    const all = await lib.withService(async (c) => (await c.query('select user_id from public.documents')).rows.length);
    expect(all).toBe(2);
  });

  it('withUser : ne peut ni lire les données d’autrui par identifiant, ni écrire à la place d’un autre', async () => {
    expect(await lib.withUser(A, async (c) => (await c.query('select 1 from public.documents where user_id = $1', [B])).rowCount)).toBe(0);
    await expect(lib.withUser(A, (c) => c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'x', 'x', now() + interval '1 day')`, [B]))).rejects.toThrow(/row-level security/);
    expect(await lib.withUser(A, async (c) => (await c.query(`update public.documents set title = 'pirate' where user_id = $1`, [B])).rowCount)).toBe(0);
  });

  it('withUser : droits d’un simple utilisateur (pas d’écriture sur les abonnements, pas d’appel de fonctions serveur)', async () => {
    await expect(lib.withUser(A, (c) => c.query(`update public.subscriptions set plan_id = 'premium'`))).rejects.toThrow(/permission denied/);
    await expect(lib.withUser(A, (c) => c.query(`select public.consume_pages($1, 1, $2, now())`, [A, uuid()]))).rejects.toThrow(/permission denied/);
    expect(await lib.withUser(A, async (c) => (await c.query('select public.is_admin() as r')).rows[0].r)).toBe(false);
  });

  it('aucune identité ne fuit : 40 transactions alternées sur le même pool restent étanches', async () => {
    for (let i = 0; i < 40; i++) {
      if (i % 3 === 0) expect(await lib.withService(async (c) => (await c.query('select count(*)::int as n from public.documents')).rows[0].n)).toBe(2);
      else {
        const u = i % 2 ? A : B;
        const rows = await lib.withUser(u, async (c) => (await c.query('select user_id from public.documents')).rows);
        expect(rows.map((r) => r.user_id)).toEqual([u]);
      }
    }
    // hors transaction applicative, la connexion n'a plus ni rôle ni identité
    const left = await lib.withService(async (c) => (await c.query(`select current_user as u, current_setting('app.user_id', true) as id`)).rows[0]);
    expect(left.id === '' || left.id === null).toBe(true);
    expect(left.u).not.toBe('authenticated');
  });

  it('withUser refuse un identifiant qui n’est pas un UUID (injection, vide)', () => {
    for (const bad of ["x'; drop table public.documents; --", '', 'a', A + ' ']) expect(() => lib.withUser(bad, async () => 1)).toThrow('identifiant utilisateur invalide');
  });

  it('une erreur annule la transaction', async () => {
    await expect(lib.withService(async (c) => { await c.query(`insert into public.rate_limits (key, window_start, hits) values ('x', now(), 1)`); throw new Error('boum'); })).rejects.toThrow('boum');
    expect(await lib.withService(async (c) => (await c.query(`select count(*)::int as n from public.rate_limits where key = 'x'`)).rows[0].n)).toBe(0);
  });
});
