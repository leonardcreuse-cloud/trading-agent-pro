/**
 * Offres synchronisées depuis le code, « Mon écriture », limitation de débit, abonnements, suppression de compte (RGPD).
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PLAN_LIST, plansForSync } from '@/config/plans';
import { createTestDb, uuid, type Json, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db?.destroy(); });

const glyph = JSON.stringify({ a: [{ w: 0.5, noJoin: 1, s: [{ p: [[0, 0], [1, 1]] }] }] });
const createHw = (u: string, name = 'Mon écriture', consent = true, g = glyph) => db.rpc('create_custom_handwriting', [u, name, g, 0.5, 'v', consent]);

describe('offres : la base reflète EXACTEMENT src/config/plans.ts', () => {
  it('chaque champ de chaque offre correspond au code', async () => {
    const rows = await db.owner(async (c) => (await c.query(`select * from public.plans order by sort`)).rows as Json[]);
    expect(rows).toHaveLength(PLAN_LIST.length);
    plansForSync().forEach((want, i) => {
      const got = rows[i]!;
      expect({ id: got.id, name: got.name, price_cents: got.price_cents, currency: got.currency, pages_per_day: got.pages_per_day, pages_per_month: got.pages_per_month, pages_total: got.pages_total,
        max_pages_per_document: got.max_pages_per_document, history_days: got.history_days, priority: got.priority, max_custom_handwritings: got.max_custom_handwritings, features: got.features })
        .toEqual({ id: want.id, name: want.name, price_cents: want.price_cents, currency: want.currency, pages_per_day: want.pages_per_day, pages_per_month: want.pages_per_month, pages_total: want.pages_total,
          max_pages_per_document: want.max_pages_per_document, history_days: want.history_days, priority: want.priority, max_custom_handwritings: want.max_custom_handwritings, features: JSON.parse(JSON.stringify(want.features)) });
    });
  });

  it('sync_plans est idempotent et met à jour (un changement de prix dans le code se propage)', async () => {
    const rows = plansForSync();
    expect(await db.rpc('sync_plans', [JSON.stringify(rows)])).toBe(4);
    expect(await db.rpc('sync_plans', [JSON.stringify(rows)])).toBe(4);
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.plans`)).rows[0].n))).toBe(4);
    const changed = rows.map((r) => (r.id === 'pro' ? { ...r, price_cents: 1099 } : r));
    await db.rpc('sync_plans', [JSON.stringify(changed)]);
    expect(await db.owner(async (c) => Number((await c.query(`select price_cents from public.plans where id = 'pro'`)).rows[0].price_cents))).toBe(1099);
    await db.rpc('sync_plans', [JSON.stringify(rows)]);                      // retour à la valeur du code
  });

  it('une offre incohérente est refusée par la base (une seule fenêtre de quota, valeurs bornées)', async () => {
    const base = plansForSync()[1]!;
    const bad: [string, Json][] = [
      ['deux fenêtres (mois + jour)', { ...base, id: 'x1', pages_per_day: 5 }],
      ['deux fenêtres (mois + total offert)', { ...base, id: 'x1b', pages_total: 3 }],
      ['aucune fenêtre', { ...base, id: 'x2', pages_per_month: null, pages_per_day: null, pages_total: null }],
      ['total offert nul', { ...base, id: 'x2b', pages_per_month: null, pages_total: 0 }],
      ['identifiant invalide', { ...base, id: 'Bad Id!' }],
      ['prix négatif', { ...base, id: 'x3', price_cents: -1 }],
      ['document de 9999 pages', { ...base, id: 'x4', max_pages_per_document: 9999 }],
    ];
    for (const [label, plan] of bad) await expect(db.rpc('sync_plans', [JSON.stringify([plan])]), label).rejects.toThrow(/violates check constraint|plans_/);
    await expect(db.rpc('sync_plans', ['{"id":"x"}'])).rejects.toThrow(/tableau JSON attendu/);
  });
});

describe('« Mon écriture » : limites par offre et consentement', () => {
  it('offre FREE : non incluse ; consentement obligatoire', async () => {
    const free = await db.newUser();
    expect(await createHw(free)).toMatchObject({ ok: false, reason: 'not_in_plan', plan: 'free' });
    const pro = await db.newUser();
    await db.subscribe(pro, 'pro');
    expect(await createHw(pro, 'x', false)).toMatchObject({ ok: false, reason: 'consent_required' });
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.custom_handwritings where user_id = $1`, [pro])).rows[0].n))).toBe(0);
  });

  it('PRO : 1 écriture, la 2e est refusée ; PREMIUM : 5, la 6e est refusée', async () => {
    const pro = await db.newUser();
    await db.subscribe(pro, 'pro');
    expect(await createHw(pro)).toMatchObject({ ok: true });
    expect(await createHw(pro)).toMatchObject({ ok: false, reason: 'limit_reached', limit: 1 });
    const prem = await db.newUser();
    await db.subscribe(prem, 'premium');
    for (let i = 0; i < 5; i++) expect((await createHw(prem, `E${i}`)).ok).toBe(true);
    expect(await createHw(prem)).toMatchObject({ ok: false, reason: 'limit_reached', limit: 5 });
  });

  it('même un INSERT direct (code serveur défaillant) est bloqué par le déclencheur', async () => {
    const pro = await db.newUser();
    await db.subscribe(pro, 'pro');
    await createHw(pro);
    await expect(db.service((c) => c.query(`insert into public.custom_handwritings (user_id, name, glyphs, engine_version, consent_at) values ($1, 'x', $2, 'v', now())`, [pro, glyph]))).rejects.toThrow(/limite atteinte/);
  });

  it('10 créations SIMULTANÉES avec une offre PRO : exactement 1 réussit', async () => {
    const pro = await db.newUser();
    await db.subscribe(pro, 'pro');
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => createHw(pro, `E${i}`)));
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.custom_handwritings where user_id = $1`, [pro])).rows[0].n))).toBe(1);
  });

  it('abonnement annulé : plus de création, mais les écritures existantes restent', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'pro');
    await createHw(u);
    await db.owner((c) => c.query(`update public.subscriptions set status = 'canceled' where user_id = $1`, [u]));
    expect(await createHw(u)).toMatchObject({ ok: false, reason: 'not_in_plan' });
    expect(await db.owner(async (c) => Number((await c.query(`select count(*) as n from public.custom_handwritings where user_id = $1`, [u])).rows[0].n))).toBe(1);
  });

  it('un jeu de glyphes démesuré est refusé par la base (limite de 450 Ko)', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'premium');
    const huge = JSON.stringify({ a: [{ w: 0.5, s: [{ p: Array.from({ length: 30000 }, (_, i) => [i / 1000, 0.123456789]) }] }] });
    await expect(createHw(u, 'énorme', true, huge)).rejects.toThrow(/custom_handwritings_glyphs_check|check constraint/);
  });
});

describe('limitation de débit (fenêtre fixe, atomique)', () => {
  it('20 requêtes simultanées avec une limite de 5 : exactement 5 acceptées', async () => {
    const key = 'ip:' + uuid();
    const results = await Promise.all(Array.from({ length: 20 }, () => db.rpc<boolean>('rate_limit_hit', [key, 5, 60])));
    expect(results.filter(Boolean)).toHaveLength(5);
  });

  it('des clés différentes sont indépendantes ; la fenêtre suivante repart de zéro', async () => {
    const a = 'k:' + uuid(), b = 'k:' + uuid();
    for (let i = 0; i < 3; i++) await db.rpc('rate_limit_hit', [a, 3, 60, '2026-03-15T12:00:00Z']);
    expect(await db.rpc('rate_limit_hit', [a, 3, 60, '2026-03-15T12:00:10Z'])).toBe(false);
    expect(await db.rpc('rate_limit_hit', [b, 3, 60, '2026-03-15T12:00:10Z'])).toBe(true);
    expect(await db.rpc('rate_limit_hit', [a, 3, 60, '2026-03-15T12:01:00Z'])).toBe(true);
  });

  it('paramètres invalides refusés', async () => {
    await expect(db.rpc('rate_limit_hit', ['', 5, 60])).rejects.toThrow(/paramètres invalides/);
    await expect(db.rpc('rate_limit_hit', ['k', 0, 60])).rejects.toThrow(/paramètres invalides/);
    await expect(db.rpc('rate_limit_hit', ['k', 5, 0])).rejects.toThrow(/paramètres invalides/);
    await expect(db.rpc('rate_limit_hit', ['x'.repeat(201), 5, 60])).rejects.toThrow(/paramètres invalides/);
  });
});

describe('abonnements et événements Stripe : contraintes d’intégrité', () => {
  it('au plus un abonnement « vivant » par utilisateur ; un abonnement annulé peut coexister', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'starter');
    await expect(db.subscribe(u, 'pro')).rejects.toThrow(/subscriptions_one_live_per_user/);
    await db.owner((c) => c.query(`update public.subscriptions set status = 'canceled' where user_id = $1`, [u]));
    await db.subscribe(u, 'pro');                                          // le nouvel abonnement est accepté
  });

  it('un abonnement ne peut pas référencer une offre inexistante', async () => {
    const u = await db.newUser();
    await expect(db.subscribe(u, 'platinum')).rejects.toThrow(/foreign key|violates/);
  });

  it('un événement Stripe n’est enregistré qu’une fois (clé d’idempotence)', async () => {
    const id = 'evt_' + uuid().slice(0, 12);
    const ins = () => db.service(async (c) => (await c.query(`insert into public.stripe_events (id, type, stripe_created) values ($1, 'invoice.paid', 1) on conflict (id) do nothing returning id`, [id])).rowCount);
    expect(await ins()).toBe(1);
    expect(await ins()).toBe(0);
  });
});

describe('purges', () => {
  it('documents expirés supprimés, autres conservés ; données opérationnelles anciennes purgées', async () => {
    const u = await db.newUser();
    await db.owner(async (c) => {
      await c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'vieux', 'x', '2026-01-01'), ($1, 'récent', 'x', '2027-01-01')`, [u]);
      await c.query(`insert into public.app_errors (source, message, created_at) values ('t', 'ancienne', '2025-01-01'), ('t', 'récente', now())`);
      await c.query(`insert into public.rate_limits (key, window_start, hits) values ('old', '2025-01-01', 1), ('new', now(), 1)`);
    });
    expect(await db.rpc('purge_expired_documents', ['2026-06-01'])).toBe(1);
    expect(await db.owner(async (c) => (await c.query(`select title from public.documents where user_id = $1`, [u])).rows.map((r) => r.title))).toEqual(['récent']);
    const r = await db.rpc<{ rate_limits: number; app_errors: number }>('purge_operational_data', [new Date().toISOString()]);
    expect(r.rate_limits).toBeGreaterThanOrEqual(1);
    expect(r.app_errors).toBeGreaterThanOrEqual(1);
    expect(await db.owner(async (c) => (await c.query(`select message from public.app_errors where message = 'récente'`)).rowCount)).toBe(1);
  });
});

describe('suppression de compte (RGPD) : tout part, sauf les factures, détachées de la personne', () => {
  it('supprimer l’utilisateur efface ses données et anonymise ses factures', async () => {
    const u = await db.newUser();
    await db.subscribe(u, 'premium');
    const conv = uuid();
    await db.rpc('begin_conversion', [u, conv, 't', '{}', 2, 's', 'v', 5]);
    await createHw(u);
    await db.owner(async (c) => {
      await c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 't', 'b', now() + interval '1 day')`, [u]);
      await c.query(`insert into public.billing_customers (user_id, stripe_customer_id) values ($1, $2)`, [u, 'cus_' + uuid().slice(0, 8)]);
      await c.query(`insert into public.payments (user_id, stripe_invoice_id, amount_cents, currency, status) values ($1, 'in_keep_' || $2, 1999, 'eur', 'paid')`, [u, u.slice(0, 6)]);
      await c.query(`insert into public.app_errors (source, message, user_id) values ('t', 'erreur', $1)`, [u]);
      await c.query(`insert into public.audit_log (actor, action, target_user) values ($1, 'x', $1)`, [u]);
    });
    await db.owner((c) => c.query(`delete from auth.users where id = $1`, [u]));
    const left = await db.owner(async (c) => (await c.query(
      `select (select count(*) from public.profiles where id = $1)::int as profiles, (select count(*) from public.subscriptions where user_id = $1)::int as subs,
              (select count(*) from public.conversions where user_id = $1)::int as convs, (select count(*) from public.conversion_pages where conversion_id = $2)::int as pages,
              (select count(*) from public.documents where user_id = $1)::int as docs, (select count(*) from public.custom_handwritings where user_id = $1)::int as hws,
              (select count(*) from public.usage_tracking where user_id = $1)::int as usage, (select count(*) from public.billing_customers where user_id = $1)::int as cust,
              (select count(*) from public.usage_events where user_id = $1)::int as events`, [u, conv])).rows[0] as Json);
    expect(left).toEqual({ profiles: 0, subs: 0, convs: 0, pages: 0, docs: 0, hws: 0, usage: 0, cust: 0, events: 0 });
    const invoice = await db.owner(async (c) => (await c.query(`select user_id, amount_cents from public.payments where stripe_invoice_id = 'in_keep_' || $1`, [u.slice(0, 6)])).rows[0] as Json);
    expect(invoice).toEqual({ user_id: null, amount_cents: 1999 });         // facture conservée (obligation comptable), plus rattachée à une personne
    expect(await db.owner(async (c) => (await c.query(`select user_id from public.app_errors where message = 'erreur'`)).rows[0]!.user_id)).toBeNull();
    expect(await db.owner(async (c) => (await c.query(`select actor, target_user from public.audit_log where action = 'x' order by id desc limit 1`)).rows[0] as Json)).toEqual({ actor: null, target_user: null });
  });
});

describe('contraintes de contenu', () => {
  it('documents : titre et corps bornés', async () => {
    const u = await db.newUser();
    const ins = (title: string, body: string) => db.asUser(u, (c) => c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, $2, $3, now() + interval '1 day')`, [u, title, body]));
    await ins('ok', 'x'.repeat(200000));
    await expect(ins('', 'x')).rejects.toThrow(/check/);
    await expect(ins('t'.repeat(121), 'x')).rejects.toThrow(/check/);
    await expect(ins('t', 'x'.repeat(200001))).rejects.toThrow(/check/);
  });
});
