/**
 * Conversions, historique et file de rendu.
 * Scénario 11 : l'historique est enregistré. Garanties : démarrage atomique (quota + ligne + tâches), file prioritaire sans
 * double attribution, échec = remboursement, expiration sans fichier orphelin.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, uuid, type Json, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db?.destroy(); });

const NOW = '2026-03-15T12:00:00Z';
type Opts = { id?: string; title?: string; pages?: number; maxActive?: number; now?: string; params?: Json };
const begin = (u: string, o: Opts = {}) => db.rpc('begin_conversion', [u, o.id ?? uuid(), o.title ?? 'Doc', JSON.stringify(o.params ?? { style: 'semi' }), o.pages ?? 1, 'seed', 'engine-test', 100, o.maxActive ?? 3, o.now ?? NOW]);
const claim = () => db.rpc<Json | null>('claim_render_task');
const complete = (conv: string, idx: number, bytes = 1000) => db.rpc('complete_render_task', [conv, idx, `u/${conv}/${idx}.jpg`, 1654, 2339, bytes]);
const usedOf = async (u: string) => db.owner(async (c) => Number((await c.query(`select coalesce(sum(used), 0) as n from public.usage_tracking where user_id = $1`, [u])).rows[0].n));
const row = async (id: string) => db.owner(async (c) => (await c.query(`select * from public.conversions where id = $1`, [id])).rows[0] as Json);
const pagesOf = async (id: string) => db.owner(async (c) => (await c.query(`select idx, status, attempts, storage_path from public.conversion_pages where conversion_id = $1 order by idx`, [id])).rows as Json[]);
const resetQueue = () => db.owner((c) => c.query(`update public.conversions set status = 'canceled' where status in ('queued', 'rendering')`));
const starter = async () => { const u = await db.newUser(); await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' }); return u; };

describe('démarrage d’une conversion : atomique (quota + historique + tâches)', () => {
  it('scénario 11 — crée la conversion et ses pages, décompte le quota, et l’historique est visible de l’utilisateur', async () => {
    const u = await starter(), id = uuid();
    const r = await begin(u, { id, pages: 3, title: 'Cours de droit' });
    expect(r).toMatchObject({ ok: true, conversion_id: id, status: 'queued', used: 3, limit: 150 });
    const c = await row(id);
    expect(c).toMatchObject({ user_id: u, status: 'queued', pages: 3, title: 'Cours de droit', engine_version: 'engine-test', priority: 0 });
    expect(new Date(c.expires_at as string).toISOString()).toBe('2026-04-14T12:00:00.000Z');     // + 30 jours (STARTER)
    expect((await pagesOf(id)).map((p) => [p.idx, p.status])).toEqual([[0, 'queued'], [1, 'queued'], [2, 'queued']]);
    // vu par l'utilisateur lui-même (RLS)
    const mine = await db.asUser(u, async (cl) => (await cl.query(`select id, title, pages, status from public.conversions order by created_at`)).rows);
    expect(mine).toEqual([{ id, title: 'Cours de droit', pages: 3, status: 'queued' }]);
    const mypages = await db.asUser(u, async (cl) => (await cl.query(`select count(*)::int as n from public.conversion_pages`)).rows[0].n);
    expect(mypages).toBe(3);
  });

  it('priorité et durée de conservation viennent de l’offre (PREMIUM : priorité 10, 12 mois)', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'premium', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    const id = uuid();
    await begin(u, { id, pages: 2 });
    expect(await row(id)).toMatchObject({ priority: 10 });
    expect(new Date((await row(id)).expires_at as string).toISOString()).toBe('2027-03-15T12:00:00.000Z');
  });

  it('quota dépassé : AUCUNE conversion, AUCUNE tâche, quota intact (tout ou rien)', async () => {
    const u = await db.newUser();
    await begin(u, { pages: 3 });                                       // les 3 pages de bienvenue de l'offre gratuite
    const id = uuid();
    expect(await begin(u, { id, pages: 1 })).toMatchObject({ ok: false, reason: 'quota_exceeded', window_kind: 'lifetime' });
    expect(await row(id)).toBeUndefined();
    expect(await pagesOf(id)).toEqual([]);
    expect(await usedOf(u)).toBe(3);
  });

  it('document trop long : refusé sans trace', async () => {
    const u = await db.newUser(), id = uuid();
    expect(await begin(u, { id, pages: 4 })).toMatchObject({ ok: false, reason: 'document_too_long' });
    expect(await row(id)).toBeUndefined();
  });

  it('rejeu idempotent : même conversion, un seul enregistrement, quota compté une fois', async () => {
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 2 });
    expect(await begin(u, { id, pages: 2 })).toMatchObject({ ok: true, idempotent: true, conversion_id: id });
    expect(await usedOf(u)).toBe(2);
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.conversions where id = $1`, [id])).rows[0].n))).toBe(1);
  });

  it('rejeux SIMULTANÉS de la même conversion (25 manches × 8) : une seule ligne, un seul décompte, aucune erreur', async () => {
    const u = await starter();
    await db.owner((c) => c.query(`update public.usage_tracking set used = 0 where user_id = $1`, [u]));
    for (let round = 0; round < 25; round++) {
      const id = uuid();
      const results = await Promise.all(Array.from({ length: 8 }, () => begin(u, { id, pages: 1, maxActive: 100 })));
      expect(results.every((r) => r.ok === true), `manche ${round} : ${JSON.stringify(results.filter((r) => r.ok !== true))}`).toBe(true);
      expect(results.filter((r) => !r.idempotent)).toHaveLength(1);
      expect(await pagesOf(id)).toHaveLength(1);
    }
    expect(await usedOf(u)).toBe(25);                                   // 25 conversions d'une page, chacune comptée UNE fois
  });

  it('10 démarrages SIMULTANÉS de conversions DIFFÉRENTES : le plafond de 3 actives n\u2019est jamais dépassé', async () => {
    const u = await starter();
    const results = await Promise.all(Array.from({ length: 10 }, () => begin(u, { pages: 1 })));
    expect(results.filter((r) => r.ok)).toHaveLength(3);
    expect(results.filter((r) => r.reason === 'too_many_active')).toHaveLength(7);
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.conversions where user_id = $1`, [u])).rows[0].n))).toBe(3);
    expect(await usedOf(u)).toBe(3);                                    // les refusés n'ont rien consommé
  });

  it('l’identifiant d’une conversion ne peut pas être revendiqué par un autre utilisateur', async () => {
    const a = await starter(), b = await starter(), id = uuid();
    await begin(a, { id });
    expect(await begin(b, { id })).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('au plus 3 conversions actives par utilisateur ; une place se libère quand l’une se termine', async () => {
    await resetQueue();                                                  // claim() sert toute la file : elle ne doit contenir que les tâches de cet utilisateur
    const u = await starter();
    const ids = [uuid(), uuid(), uuid()];
    for (const id of ids) expect((await begin(u, { id })).ok).toBe(true);
    expect(await begin(u, {})).toMatchObject({ ok: false, reason: 'too_many_active', max_active: 3 });
    const t = await claim();
    expect(t).not.toBeNull();
    await complete(t!.conversion_id as string, t!.idx as number);
    const again = await begin(u, {});
    expect(again.ok, JSON.stringify(again)).toBe(true);
  });

  it('paramètres invalides : refusés', async () => {
    const u = await db.newUser();
    expect(await db.rpc('begin_conversion', [u, uuid(), 't', '[1,2]', 1, 's', 'v', 10])).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await db.rpc('begin_conversion', [u, uuid(), 't', '"x"', 1, 's', 'v', 10])).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await db.rpc('begin_conversion', [u, uuid(), 't', '{}', 0, 's', 'v', 10])).toMatchObject({ ok: false, reason: 'invalid' });
  });
});

describe('file de rendu : priorité, absence de double attribution', () => {
  it('ordre : priorité de l’offre d’abord (PREMIUM), puis ancienneté, puis numéro de page', async () => {
    // file vide : on purge les conversions actives laissées par les tests précédents
    await resetQueue();
    const free1 = await db.newUser(), free2 = await db.newUser();
    const prem = await db.newUser();
    await db.subscribe(prem, 'premium', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    const a = uuid(), b = uuid(), p = uuid();
    await begin(free1, { id: a, pages: 2 });          // ancienne, gratuite
    await begin(free2, { id: b, pages: 1 });          // plus récente, gratuite
    await begin(prem, { id: p, pages: 2 });           // la plus récente, PREMIUM
    const order: string[] = [];
    for (;;) { const t = await claim(); if (!t) break; order.push(`${t.conversion_id === p ? 'P' : t.conversion_id === a ? 'A' : 'B'}${t.idx}`); }
    expect(order).toEqual(['P0', 'P1', 'A0', 'A1', 'B0']);
  });

  it('la tâche attribuée contient tout ce qu’il faut pour rendre, et la page passe « en cours »', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 2, params: { style: 'cursive', paper: 'seyes' } });
    const t = (await claim())!;
    expect(t).toMatchObject({ conversion_id: id, idx: 0, user_id: u, pages: 2, seed: 'seed', engine_version: 'engine-test', attempt: 1, params: { style: 'cursive', paper: 'seyes' } });
    expect((await pagesOf(id))[0]).toMatchObject({ status: 'rendering', attempts: 1 });
    expect(await row(id)).toMatchObject({ status: 'rendering' });
  });

  it('8 workers simultanés sur 20 pages : chaque page est attribuée EXACTEMENT une fois', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 20 });
    const worker = async () => { const got: number[] = []; for (;;) { const t = await claim(); if (!t) return got; got.push(t.idx as number); } };
    const all = (await Promise.all(Array.from({ length: 8 }, worker))).flat();
    expect(all).toHaveLength(20);
    expect([...new Set(all)].sort((x, y) => x - y)).toEqual(Array.from({ length: 20 }, (_, i) => i));
    expect((await pagesOf(id)).every((p) => p.status === 'rendering' && p.attempts === 1)).toBe(true);
  });

  it('terminer toutes les pages termine la conversion (octets cumulés) ; terminer deux fois est sans effet', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 3 });
    for (let i = 0; i < 3; i++) { const t = (await claim())!; expect(await complete(id, t.idx as number, 1000 * (i + 1))).toMatchObject({ ok: true }); }
    expect(await row(id)).toMatchObject({ status: 'done' });
    expect(Number((await row(id)).bytes)).toBe(6000);
    expect((await row(id)).finished_at).not.toBeNull();
    expect(await complete(id, 0)).toMatchObject({ ok: true, idempotent: true });
    expect(await db.rpc('complete_render_task', [id, 1, 'x', 1, 1, 1])).toMatchObject({ ok: true, idempotent: true });
  });

  it('terminer une page qui n’est pas en cours : refusé', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 2 });
    expect(await complete(id, 1)).toMatchObject({ ok: false, reason: 'not_rendering' });
  });
});

describe('échecs : nouvel essai, puis échec définitif avec remboursement', () => {
  it('3 échecs d’une page → conversion échouée, pages restituées au quota', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 2 });
    expect(await usedOf(u)).toBe(2);
    let t = (await claim())!;
    expect(await db.rpc('fail_render_task', [id, t.idx, 'boom'])).toMatchObject({ ok: true, retry: true });
    t = (await claim())!;                                              // la même page revient (tentative 2)
    expect(t).toMatchObject({ idx: 0, attempt: 2 });
    expect(await db.rpc('fail_render_task', [id, 0, 'boom'])).toMatchObject({ ok: true, retry: true });
    t = (await claim())!;
    expect(t).toMatchObject({ idx: 0, attempt: 3 });
    expect(await db.rpc('fail_render_task', [id, 0, 'boom'])).toMatchObject({ ok: true, final: true });
    expect(await row(id)).toMatchObject({ status: 'failed', error_code: 'boom' });
    expect(await usedOf(u)).toBe(0);                                   // remboursé
    expect(await db.rpc('fail_conversion', [id, 'again'])).toMatchObject({ ok: false, reason: 'not_active' });   // idempotent
    expect(await usedOf(u)).toBe(0);
    expect(await claim()).toBeNull();                                  // plus rien à rendre pour cette conversion
  });

  it('bail expiré (worker disparu) : la page est réattribuée ; tentatives épuisées → échec + remboursement', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 1 });
    const expire = () => db.owner((c) => c.query(`update public.conversion_pages set claimed_at = now() - interval '10 minutes' where conversion_id = $1`, [id]));
    expect(await claim()).toMatchObject({ attempt: 1 });
    expect(await claim()).toBeNull();                                  // bail encore valide : personne d'autre ne la prend
    await expire();
    expect(await claim()).toMatchObject({ idx: 0, attempt: 2 });
    await expire();
    expect(await claim()).toMatchObject({ idx: 0, attempt: 3 });
    await expire();
    expect(await claim()).toBeNull();                                  // 3 tentatives épuisées : le balayage fait échouer la conversion
    expect(await row(id)).toMatchObject({ status: 'failed', error_code: 'render_timeout' });
    expect(await usedOf(u)).toBe(0);
  });

  it('les pages déjà terminées restent « done » quand la conversion échoue', async () => {
    await resetQueue();
    const u = await starter(), id = uuid();
    await begin(u, { id, pages: 2 });
    const t = (await claim())!;
    await complete(id, t.idx as number);
    await db.rpc('fail_conversion', [id, 'x']);
    expect((await pagesOf(id)).map((p) => p.status)).toEqual(['done', 'failed']);
  });
});

describe('historique : expiration sans fichier orphelin, suppression sans remise de crédit', () => {
  it('liste les conversions expirées avec leurs fichiers, puis les marque ; le quota consommé n’est pas rendu', async () => {
    await resetQueue();
    const u = await starter(), done = uuid(), active = uuid();
    await begin(u, { id: done, pages: 2 });
    for (let i = 0; i < 2; i++) { const t = (await claim())!; await complete(done, t.idx as number); }
    await begin(u, { id: active, pages: 1 });
    await db.owner((c) => c.query(`update public.conversions set expires_at = '2026-01-01T00:00:00Z' where id in ($1, $2)`, [done, active]));
    const list = await db.service(async (c) => (await c.query(`select * from public.list_expired_conversions('2026-03-15T12:00:00Z', 100) where user_id = $1`, [u])).rows as Json[]);
    expect(list).toHaveLength(1);                                       // la conversion encore active n'expire jamais
    expect(list[0]).toMatchObject({ conversion_id: done });
    expect((list[0]!.paths as string[]).sort()).toEqual([`u/${done}/0.jpg`, `u/${done}/1.jpg`]);
    expect(await db.rpc('mark_conversions_expired', [`{${done}}`])).toBe(1);
    expect(await row(done)).toMatchObject({ status: 'expired' });
    expect((await pagesOf(done)).every((p) => p.storage_path === null)).toBe(true);
    expect(await db.service(async (c) => (await c.query(`select count(*)::int as n from public.list_expired_conversions('2026-03-15T12:00:00Z', 100) where user_id = $1`, [u])).rows[0].n)).toBe(0);
    expect(await usedOf(u)).toBe(3);                                    // 2 + 1 : aucune remise de crédit
  });

  it('supprimer une conversion de son historique ne rend JAMAIS de crédit', async () => {
    const u = await db.newUser(), id = uuid();
    await begin(u, { id, pages: 3 });
    await db.service((c) => c.query(`delete from public.conversions where id = $1`, [id]));
    expect(await row(id)).toBeUndefined();
    expect(await usedOf(u)).toBe(3);
    expect(await db.rpc('consume_pages', [u, 1, uuid(), NOW])).toMatchObject({ ok: false, reason: 'quota_exceeded' });
  });
});
