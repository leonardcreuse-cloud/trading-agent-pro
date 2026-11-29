/**
 * Quotas : droits effectifs, consommation atomique et idempotente, remboursements, fenêtres, CONCURRENCE réelle.
 * Scénarios du cahier des charges : (5) quotas décrémentés correctement ; (6) un utilisateur gratuit ne peut pas contourner ses limites.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, uuid, type Json, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db?.destroy(); });

const NOW = '2026-03-15T12:00:00Z';
const DAY = 86400_000;
const at = (offsetMs: number) => new Date(Date.parse(NOW) + offsetMs).toISOString();

const consume = (u: string, pages: number, conv: string = uuid(), now: string = NOW) => db.rpc('consume_pages', [u, pages, conv, now]);
const refund = (conv: string) => db.rpc('refund_pages', [conv]);
const used = async (u: string) => db.owner(async (c) => Number((await c.query(`select coalesce(sum(used), 0) as n from public.usage_tracking where user_id = $1`, [u])).rows[0].n));
const events = async (u: string, kind?: string) => db.owner(async (c) => Number((await c.query(`select count(*) as n from public.usage_events where user_id = $1 and ($2::text is null or kind = $2)`, [u, kind ?? null])).rows[0].n));
const ent = (u: string, now: string = NOW) => db.service(async (c) => (await c.query('select * from public.current_entitlement($1, $2::timestamptz)', [u, now])).rows[0] as Json);
const epoch = (iso: string) => String(Date.parse(iso) / 1000);

describe('droits effectifs (entitlement)', () => {
  it('sans abonnement : offre FREE, quota 2 pages par jour UTC', async () => {
    const u = await db.newUser();
    const e = await ent(u);
    expect(e).toMatchObject({ plan_id: 'free', sub_status: null, window_kind: 'day', window_key: '2026-03-15', page_limit: 2, max_pages_per_document: 2, history_days: 7, priority: 0, max_custom_handwritings: 0 });
    expect(new Date(e.window_start as string).toISOString()).toBe('2026-03-15T00:00:00.000Z');
    expect(new Date(e.window_end as string).toISOString()).toBe('2026-03-16T00:00:00.000Z');
  });

  it('abonnement actif : offre payante, fenêtre = période de facturation (clé = début de période)', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect(await ent(u)).toMatchObject({ plan_id: 'starter', sub_status: 'active', window_kind: 'period', window_key: epoch('2026-03-01T00:00:00Z'), page_limit: 100, max_pages_per_document: 20, history_days: 30 });
    const p = await db.newUser();
    await db.subscribe(p, 'premium', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect(await ent(p)).toMatchObject({ plan_id: 'premium', page_limit: 2000, priority: 10, max_custom_handwritings: 5 });
  });

  it('tolérance du webhook de renouvellement : 2 jours après la fin de période, puis retour à FREE', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'pro', { start: '2026-02-13T00:00:00Z', end: at(-1 * DAY) });
    expect((await ent(u)).plan_id).toBe('pro');
    const v = await db.newUser();
    await db.subscribe(v, 'pro', { start: '2026-02-10T00:00:00Z', end: at(-3 * DAY) });
    expect((await ent(v)).plan_id).toBe('free');
  });

  it('paiement échoué : accès conservé 7 jours pendant les relances Stripe, puis FREE', async () => {
    const a = await db.newUser();
    await db.subscribe(a, 'starter', { status: 'past_due', start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z', pastDueSince: at(-3 * DAY) });
    expect(await ent(a)).toMatchObject({ plan_id: 'starter', sub_status: 'past_due' });
    const b = await db.newUser();
    await db.subscribe(b, 'starter', { status: 'past_due', start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z', pastDueSince: at(-8 * DAY) });
    expect((await ent(b)).plan_id).toBe('free');
  });

  it.each(['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused'])('abonnement « %s » : retour à FREE', async (status) => {
    const u = await db.newUser();
    await db.subscribe(u, 'pro', { status, start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect((await ent(u)).plan_id).toBe('free');
  });

  it('plan « free » manquant : erreur explicite (jamais d’offre par défaut silencieuse)', async () => {
    const empty = await createTestDb({ plans: false });
    try {
      const u = await empty.newUser();
      await expect(empty.rpc('consume_pages', [u, 1, uuid()])).rejects.toThrow(/plan « free » manquant/);
    } finally { await empty.destroy(); }
  });
});

describe('scénario 5 — les quotas sont décrémentés correctement', () => {
  it('chaque conversion décrémente ; le dépassement est refusé sans rien consommer', async () => {
    const u = await db.newUser();
    expect(await consume(u, 1)).toMatchObject({ ok: true, plan: 'free', used: 1, limit: 2, remaining: 1 });
    expect(await consume(u, 1)).toMatchObject({ ok: true, used: 2, remaining: 0 });
    expect(await consume(u, 1)).toMatchObject({ ok: false, reason: 'quota_exceeded', used: 2, limit: 2, remaining: 0 });
    expect(await used(u)).toBe(2);
    expect(await events(u, 'consume')).toBe(2);               // le refus n'a laissé aucune trace de consommation
  });

  it('document trop long pour l’offre : refusé, rien consommé', async () => {
    const u = await db.newUser();
    expect(await consume(u, 3)).toMatchObject({ ok: false, reason: 'document_too_long', max_pages_per_document: 2 });
    expect(await used(u)).toBe(0);
  });

  it('demande partiellement possible : tout ou rien (2 pages restantes, 3 demandées → refus, quota intact)', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    for (let i = 0; i < 4; i++) expect((await consume(u, 20)).ok).toBe(true);   // 80 pages
    expect((await consume(u, 19)).ok).toBe(true);                               // 99
    expect(await consume(u, 2)).toMatchObject({ ok: false, reason: 'quota_exceeded', used: 99, remaining: 1 });
    expect(await consume(u, 1)).toMatchObject({ ok: true, used: 100, remaining: 0 });
  });

  it('FREE : le compteur repart le lendemain (jour UTC) ; la veille reste enregistrée', async () => {
    const u = await db.newUser();
    expect((await consume(u, 2)).ok).toBe(true);
    expect((await consume(u, 1)).ok).toBe(false);
    expect(await consume(u, 1, uuid(), at(DAY))).toMatchObject({ ok: true, used: 1 });
    const rows = await db.owner(async (c) => (await c.query(`select window_key, used from public.usage_tracking where user_id = $1 order by window_key`, [u])).rows);
    expect(rows).toEqual([{ window_key: '2026-03-15', used: 2 }, { window_key: '2026-03-16', used: 1 }]);
  });

  it('payant : nouvelle période de facturation = compteur remis à zéro', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect((await consume(u, 20)).used).toBe(20);
    await db.owner((c) => c.query(`update public.subscriptions set current_period_start = '2026-03-31T00:00:00Z', current_period_end = '2026-04-30T00:00:00Z' where user_id = $1`, [u]));
    expect(await consume(u, 5, uuid(), '2026-04-02T00:00:00Z')).toMatchObject({ ok: true, used: 5, limit: 100 });
  });

  it('changement d’offre en cours de période : l’usage est conservé, la nouvelle limite s’applique', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect((await consume(u, 20)).used).toBe(20);
    await db.owner((c) => c.query(`update public.subscriptions set plan_id = 'pro' where user_id = $1`, [u]));
    expect(await consume(u, 10)).toMatchObject({ ok: true, plan: 'pro', used: 30, limit: 500 });
  });

  it('les compteurs de deux utilisateurs sont indépendants', async () => {
    const a = await db.newUser(), b = await db.newUser();
    expect((await consume(a, 2)).ok).toBe(true);
    expect((await consume(a, 1)).ok).toBe(false);
    expect(await consume(b, 2)).toMatchObject({ ok: true, used: 2 });
  });

  it('abonnement annulé : retour au quota gratuit (2 pages/jour), pas de page offerte', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'pro', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    expect((await consume(u, 40)).ok).toBe(true);
    await db.owner((c) => c.query(`update public.subscriptions set status = 'canceled' where user_id = $1`, [u]));
    expect(await consume(u, 3)).toMatchObject({ ok: false, reason: 'document_too_long' });
    expect(await consume(u, 2)).toMatchObject({ ok: true, plan: 'free', used: 2, limit: 2 });
  });

  it('entrées invalides : refusées proprement', async () => {
    const u = await db.newUser();
    for (const args of [[u, 0], [u, -3]]) expect(await consume(args[0] as string, args[1] as number)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await db.rpc('consume_pages', [u, 1, null, NOW])).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await db.rpc('consume_pages', [null, 1, uuid(), NOW])).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await used(u)).toBe(0);
  });

  it('my_usage (vu par l’utilisateur) reflète la consommation', async () => {
    const u = await db.newUser();
    await consume(u, 1, uuid(), new Date().toISOString());
    const r = await db.asUser(u, async (c) => (await c.query('select public.my_usage() as r')).rows[0].r as Json);
    expect(r).toMatchObject({ plan: 'free', used: 1, remaining: 1, limit: 2 });
  });
});

describe('scénario 6 — un utilisateur gratuit ne peut pas contourner ses limites (concurrence réelle)', () => {
  it('16 demandes SIMULTANÉES d’1 page avec 2 pages de quota : exactement 2 réussissent', async () => {
    const u = await db.newUser();
    const results = await Promise.all(Array.from({ length: 16 }, () => consume(u, 1)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok && r.reason === 'quota_exceeded')).toHaveLength(14);
    expect(await used(u)).toBe(2);
    expect(await events(u, 'consume')).toBe(2);
  });

  it('80 demandes simultanées de 3 pages sur un quota de 100 : exactement 33 réussissent (99 pages), jamais plus', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    const results = await Promise.all(Array.from({ length: 80 }, () => consume(u, 3)));
    expect(results.filter((r) => r.ok)).toHaveLength(33);
    expect(await used(u)).toBe(99);
    expect(await consume(u, 1)).toMatchObject({ ok: true, used: 100 });
    expect(await consume(u, 1)).toMatchObject({ ok: false, reason: 'quota_exceeded' });
  });

  it('tailles variées en parallèle : le compteur égale toujours la somme des pages acceptées, sans dépasser la limite', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter', { start: '2026-03-01T00:00:00Z', end: '2026-03-31T00:00:00Z' });
    const sizes = Array.from({ length: 60 }, (_, i) => 1 + ((i * 7) % 5));        // 1..5, mélangé
    const results = await Promise.all(sizes.map((n) => consume(u, n)));
    const accepted = results.map((r, i) => (r.ok ? sizes[i]! : 0)).reduce((a, b) => a + b, 0);
    expect(accepted).toBeLessThanOrEqual(100);
    expect(await used(u)).toBe(accepted);
    const ledger = await db.owner(async (c) => Number((await c.query(`select coalesce(sum(pages), 0) as n from public.usage_events where user_id = $1 and kind = 'consume'`, [u])).rows[0].n));
    expect(ledger).toBe(accepted);
    expect(accepted).toBeGreaterThanOrEqual(95);                                  // la file se remplit réellement (pas de refus injustifié)
  });

  it('plusieurs utilisateurs en même temps : aucune fuite de quota de l’un vers l’autre', async () => {
    const users = await Promise.all(Array.from({ length: 6 }, () => db.newUser()));
    const results = await Promise.all(users.flatMap((u) => Array.from({ length: 5 }, () => consume(u, 1).then((r) => ({ u, r })))));
    for (const u of users) {
      expect(results.filter((x) => x.u === u && x.r.ok)).toHaveLength(2);
      expect(await used(u)).toBe(2);
    }
  });
});

describe('idempotence (aucune double facturation)', () => {
  it('rejouer la même conversion ne compte qu’une fois', async () => {
    const u = await db.newUser(), conv = uuid();
    expect(await consume(u, 1, conv)).toMatchObject({ ok: true, used: 1 });
    expect(await consume(u, 1, conv)).toMatchObject({ ok: true, idempotent: true });
    expect(await consume(u, 1, conv)).toMatchObject({ ok: true, idempotent: true });
    expect(await used(u)).toBe(1);
  });

  it('10 rejeux SIMULTANÉS de la même conversion : un seul compte, les autres sont idempotents', async () => {
    const u = await db.newUser(), conv = uuid();
    const results = await Promise.all(Array.from({ length: 10 }, () => consume(u, 2, conv)));
    expect(results.filter((r) => r.ok && !r.idempotent)).toHaveLength(1);
    expect(results.filter((r) => r.ok && r.idempotent)).toHaveLength(9);
    expect(await used(u)).toBe(2);
    expect(await events(u)).toBe(1);
  });

  it('un identifiant de conversion ne peut pas être utilisé par un autre utilisateur', async () => {
    const a = await db.newUser(), b = await db.newUser(), conv = uuid();
    expect((await consume(a, 1, conv)).ok).toBe(true);
    expect(await consume(b, 1, conv)).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await used(b)).toBe(0);
  });

  it('un refus de quota ne « brûle » pas l’identifiant : la même conversion peut réussir plus tard', async () => {
    const u = await db.newUser(), conv = uuid();
    await consume(u, 2);
    expect((await consume(u, 1, conv)).ok).toBe(false);
    expect(await consume(u, 1, conv, at(DAY))).toMatchObject({ ok: true, used: 1 });
  });
});

describe('remboursement (échec de rendu)', () => {
  it('rend les pages, une seule fois, et ne descend jamais sous zéro', async () => {
    const u = await db.newUser(), conv = uuid();
    await consume(u, 2, conv);
    expect(await used(u)).toBe(2);
    expect(await refund(conv)).toMatchObject({ ok: true, refunded: 2, used: 0 });
    expect(await refund(conv)).toMatchObject({ ok: true, idempotent: true });
    expect(await refund(conv)).toMatchObject({ ok: true, idempotent: true });
    expect(await used(u)).toBe(0);
    expect(await refund(uuid())).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('un identifiant remboursé ne peut pas être rejoué gratuitement ; le crédit rendu est réutilisable', async () => {
    const u = await db.newUser(), conv = uuid();
    await consume(u, 2, conv);
    await refund(conv);
    expect(await consume(u, 2, conv)).toMatchObject({ ok: false, reason: 'refunded' });
    expect(await consume(u, 2)).toMatchObject({ ok: true, used: 2 });
  });

  it('compteur remis à zéro à la main (admin) puis remboursement : reste à 0, sans erreur ni solde négatif', async () => {
    const u = await db.newUser(), conv = uuid();
    await consume(u, 2, conv);
    await db.owner((c) => c.query(`update public.usage_tracking set used = 0 where user_id = $1`, [u]));
    expect(await refund(conv)).toMatchObject({ ok: true, used: 0 });
    expect(await used(u)).toBe(0);
  });

  it('20 remboursements simultanés de la même conversion : rendu une seule fois', async () => {
    const u = await db.newUser(), conv = uuid();
    await consume(u, 2, conv);
    await Promise.all(Array.from({ length: 20 }, () => refund(conv)));
    expect(await used(u)).toBe(0);
    expect(await events(u, 'refund')).toBe(1);
  });
});
