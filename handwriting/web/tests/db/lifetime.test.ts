/**
 * Passage de l'ancien quota gratuit (2 pages PAR JOUR) au quota « à vie » (3 pages de bienvenue, une seule fois), sur une base qui contient
 * déjà des utilisateurs : on applique les migrations jusqu'à l'avant-dernière, on fabrique de l'usage à l'ancienne, puis on applique la
 * migration « quota à vie » et on vérifie ce que voient les utilisateurs.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { plansForSync } from '@/config/plans';
import { createTestDb, uuid, type Json, type TestDb } from './harness';

const MIGRATIONS = path.resolve(__dirname, '..', '..', 'db', 'migrations');
const LIFETIME = '20261130120000_lifetime_quota.sql';
const D1 = '2026-03-10T12:00:00Z', D2 = '2026-03-11T12:00:00Z', NOW = '2026-03-15T12:00:00Z';

let db: TestDb;
let heavy: string, light: string, fresh: string, paying: string;
const consume = (u: string, pages: number, now: string = NOW) => db.rpc('consume_pages', [u, pages, uuid(), now]);
const ent = (u: string) => db.service(async (c) => (await c.query('select * from public.current_entitlement($1, $2::timestamptz)', [u, NOW])).rows[0] as Json);
const tracking = async (u: string) => db.owner(async (c) => (await c.query(`select window_kind, window_key, used from public.usage_tracking where user_id = $1 order by window_kind, window_key`, [u])).rows);

beforeAll(async () => {
  db = await createTestDb({ empty: true });
  await db.pool.query(readFileSync(path.join(__dirname, 'prelude.sql'), 'utf8'));
  const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith('.sql')).sort();
  expect(files).toContain(LIFETIME);
  // seules les migrations ANTÉRIEURES sont appliquées avant la mise en situation : les suivantes (futures) ne regardent pas ce passage
  for (const f of files.filter((n) => n < LIFETIME)) await db.pool.query(readFileSync(path.join(MIGRATIONS, f), 'utf8'));

  // l'ancien régime : l'offre gratuite a 2 pages PAR JOUR (la fonction sync_plans d'alors ne connaît pas « pages_total »)
  const old = plansForSync().map((r) => (r.id === 'free' ? { ...r, pages_per_day: 2, pages_per_month: null, max_pages_per_document: 2 } : r));
  await db.rpc('sync_plans', [JSON.stringify(old)]);

  [heavy, light, fresh, paying] = await Promise.all([db.newUser(), db.newUser(), db.newUser(), db.newUser()]);
  expect((await consume(heavy, 2, D1)).ok).toBe(true);        // 2 pages un jour…
  expect((await consume(heavy, 1, D2)).ok).toBe(true);        // …puis 1 page le lendemain : 3 au total
  expect((await consume(light, 1, D1)).ok).toBe(true);
  await db.subscribe(paying, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
  expect((await consume(paying, 20)).ok).toBe(true);
}, 120_000);
afterAll(async () => { await db?.destroy(); });

describe('migration « quota à vie »', () => {
  it('avant la synchronisation des offres : rien ne casse, l’offre gratuite garde son quota au jour', async () => {
    await db.pool.query(readFileSync(path.join(MIGRATIONS, LIFETIME), 'utf8'));
    expect(await ent(fresh)).toMatchObject({ plan_id: 'free', window_kind: 'day', page_limit: 2 });
  });

  it('après la synchronisation : l’offre gratuite devient « 3 pages de bienvenue », une seule fenêtre par offre', async () => {
    await db.rpc('sync_plans', [JSON.stringify(plansForSync())]);
    expect(await ent(fresh)).toMatchObject({ plan_id: 'free', window_kind: 'lifetime', window_key: 'lifetime', page_limit: 3, max_pages_per_document: 3 });
    const rows = await db.owner(async (c) => (await c.query(`select id, pages_per_day, pages_per_month, pages_total from public.plans order by sort`)).rows);
    expect(rows).toEqual([
      { id: 'free', pages_per_day: null, pages_per_month: null, pages_total: 3 },
      { id: 'starter', pages_per_day: null, pages_per_month: 150, pages_total: null },
      { id: 'pro', pages_per_day: null, pages_per_month: 600, pages_total: null },
      { id: 'premium', pages_per_day: null, pages_per_month: 2000, pages_total: null },
    ]);
  });

  it('les pages déjà utilisées au jour comptent dans le total « à vie » : personne ne regagne des pages de bienvenue', async () => {
    expect(await tracking(heavy)).toEqual([
      { window_kind: 'day', window_key: '2026-03-10', used: 2 }, { window_kind: 'day', window_key: '2026-03-11', used: 1 },
      { window_kind: 'lifetime', window_key: 'lifetime', used: 3 },
    ]);
    expect(await consume(heavy, 1)).toMatchObject({ ok: false, reason: 'quota_exceeded', window_kind: 'lifetime', used: 3, limit: 3, remaining: 0 });
    expect(await consume(light, 3)).toMatchObject({ ok: false, reason: 'quota_exceeded', used: 1, remaining: 2 });      // 1 page déjà utilisée : il en reste 2
    expect(await consume(light, 2)).toMatchObject({ ok: true, used: 3, remaining: 0 });
  });

  it('un utilisateur sans historique reçoit exactement 3 pages, pas une de plus', async () => {
    expect(await tracking(fresh)).toEqual([]);
    expect(await consume(fresh, 3)).toMatchObject({ ok: true, used: 3, limit: 3, remaining: 0 });
    expect(await consume(fresh, 1, '2027-03-15T12:00:00Z')).toMatchObject({ ok: false, reason: 'quota_exceeded' });      // un an plus tard : toujours rien
  });

  it('un abonné payant n’est pas touché : son compteur de période est intact', async () => {
    expect(await tracking(paying)).toEqual([{ window_kind: 'period', window_key: String(Date.parse('2026-03-01T00:00:00Z') / 1000), used: 20 }]);
    expect(await ent(paying)).toMatchObject({ plan_id: 'starter', window_kind: 'period', page_limit: 150 });
  });

  it('les fonctions restent réservées au serveur (les privilèges survivent au « create or replace »)', async () => {
    await expect(db.anon((c) => c.query(`select public.current_entitlement($1)`, [fresh]))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(fresh, (c) => c.query(`select public.sync_plans('[]'::jsonb)`))).rejects.toThrow(/permission denied/);
    expect((await db.asUser(fresh, async (c) => (await c.query('select public.my_usage() as r')).rows[0].r as Json))).toMatchObject({ window_kind: 'lifetime' });
  });
});
