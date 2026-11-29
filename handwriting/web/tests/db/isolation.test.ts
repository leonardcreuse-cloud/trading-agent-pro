/**
 * Scénario 12 — un utilisateur ne peut JAMAIS voir ni modifier les données d'un autre.
 * Deux utilisateurs avec des données dans CHAQUE table ; A tente tout ce qu'un client malveillant pourrait essayer.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, uuid, type Json, type TestDb } from './harness';

let db: TestDb;
let A: string, B: string;
let docA: string, docB: string, convA: string, convB: string, hwA: string, hwB: string;

beforeAll(async () => {
  db = await createTestDb();
  A = await db.newUser('a@x.test');
  B = await db.newUser('b@x.test');
  // période de facturation autour de MAINTENANT : my_usage() et create_custom_handwriting() utilisent l'horloge réelle
  await db.subscribe(A, 'pro');
  await db.subscribe(B, 'premium');
  convA = uuid(); convB = uuid();
  for (const [u, id] of [[A, convA], [B, convB]] as const) {
    await db.rpc('begin_conversion', [u, id, 'Doc ' + u.slice(0, 4), '{"style":"semi"}', 2, 's', 'v', 10]);
    await db.rpc('complete_render_task', [id, 0, `${u}/${id}/0.jpg`, 100, 100, 100]);
  }
  await db.owner(async (c) => {
    for (const [u, id] of [[A, convA], [B, convB]]) await c.query(`insert into storage.objects (bucket_id, name) values ('conversions', $1)`, [`${u}/${id}/0.jpg`]);
    for (const u of [A, B]) {
      await c.query(`insert into public.payments (user_id, stripe_invoice_id, amount_cents, currency, status) values ($1, $2, 999, 'eur', 'paid')`, [u, 'in_' + uuid().slice(0, 10)]);
      await c.query(`insert into public.billing_customers (user_id, stripe_customer_id) values ($1, $2)`, [u, 'cus_' + uuid().slice(0, 10)]);
    }
  });
  docA = await db.asUser(A, async (c) => (await c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'a', 'secret A', now() + interval '1 day') returning id`, [A])).rows[0].id);
  docB = await db.asUser(B, async (c) => (await c.query(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'b', 'secret B', now() + interval '1 day') returning id`, [B])).rows[0].id);
  const glyphs = JSON.stringify({ a: [{ w: 0.5, noJoin: 1, s: [{ p: [[0, 0], [1, 1]] }] }] });
  const rA = await db.rpc('create_custom_handwriting', [A, 'Mon A', glyphs, 0.5, 'v', true]);
  const rB = await db.rpc('create_custom_handwriting', [B, 'Mon B', glyphs, 0.5, 'v', true]);
  if (rA.ok !== true || rB.ok !== true) throw new Error('préparation : création d\u2019écriture refusée ' + JSON.stringify({ rA, rB }));
  hwA = rA.id as string;
  hwB = rB.id as string;
});
afterAll(async () => { await db?.destroy(); });

const asA = <T>(fn: (q: (sql: string, p?: unknown[]) => Promise<{ rows: Json[]; rowCount: number | null }>) => Promise<T>) =>
  db.asUser(A, (c) => fn((sql, p) => c.query(sql, p) as never));

describe('lecture : A ne voit que ses propres lignes, dans CHAQUE table', () => {
  const OWN: [string, string][] = [
    ['profiles', 'id'], ['subscriptions', 'user_id'], ['payments', 'user_id'], ['usage_tracking', 'user_id'],
    ['conversions', 'user_id'], ['custom_handwritings', 'user_id'], ['documents', 'user_id'],
  ];
  it.each(OWN)('%s', async (table, col) => {
    const rows = await asA((q) => q(`select ${col} as owner from public.${table}`).then((r) => r.rows));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.owner === A)).toBe(true);
  });

  it('conversion_pages : seulement les pages de SES conversions', async () => {
    const rows = await asA((q) => q(`select conversion_id from public.conversion_pages`).then((r) => r.rows));
    expect(rows.length).toBe(2);
    expect(rows.every((r) => r.conversion_id === convA)).toBe(true);
  });

  it('Storage : A ne voit que son dossier', async () => {
    const rows = await asA((q) => q(`select name from storage.objects`).then((r) => r.rows.map((x) => x.name as string)));
    expect(rows).toEqual([`${A}/${convA}/0.jpg`]);
  });

  it('demander explicitement l’identifiant d’une ligne de B ne renvoie rien', async () => {
    expect(await asA((q) => q(`select 1 from public.documents where id = $1`, [docB]).then((r) => r.rowCount))).toBe(0);
    expect(await asA((q) => q(`select 1 from public.conversions where id = $1`, [convB]).then((r) => r.rowCount))).toBe(0);
    expect(await asA((q) => q(`select 1 from public.custom_handwritings where id = $1`, [hwB]).then((r) => r.rowCount))).toBe(0);
    expect(await asA((q) => q(`select 1 from public.profiles where id = $1`, [B]).then((r) => r.rowCount))).toBe(0);
    expect(await asA((q) => q(`select 1 from public.payments where user_id = $1`, [B]).then((r) => r.rowCount))).toBe(0);
  });

  it('usage : my_usage() ne renvoie que celui de l’appelant', async () => {
    const mine = await asA((q) => q(`select public.my_usage() as r`).then((r) => r.rows[0]!.r as Json));
    expect(mine).toMatchObject({ plan: 'pro', used: 2 });
    const theirs = await db.asUser(B, async (c) => (await c.query(`select public.my_usage() as r`)).rows[0].r as Json);
    expect(theirs).toMatchObject({ plan: 'premium', used: 2 });
  });

  it('les tables internes restent illisibles (même pour son propre identifiant)', async () => {
    for (const t of ['billing_customers', 'usage_events', 'admin_users', 'stripe_events']) {
      await expect(asA((q) => q(`select * from public.${t}`)), t).rejects.toThrow(/permission denied/);
    }
  });
});

describe('écriture : A ne peut rien modifier chez B, ni se donner des droits', () => {
  it('documents : modifier ou supprimer le document de B n’affecte aucune ligne ; en créer un POUR B est refusé', async () => {
    expect(await asA((q) => q(`update public.documents set body = 'piraté' where id = $1`, [docB]).then((r) => r.rowCount))).toBe(0);
    expect(await asA((q) => q(`delete from public.documents where id = $1`, [docB]).then((r) => r.rowCount))).toBe(0);
    await expect(asA((q) => q(`insert into public.documents (user_id, title, body, expires_at) values ($1, 'x', 'y', now())`, [B]))).rejects.toThrow(/row-level security/);
    await expect(asA((q) => q(`update public.documents set user_id = $1 where id = $2`, [B, docA]))).rejects.toThrow(/row-level security/);   // « donner » son document à B
    expect(await db.owner(async (c) => (await c.query(`select body from public.documents where id = $1`, [docB])).rows[0].body)).toBe('secret B');
  });

  it('A peut gérer ses propres documents', async () => {
    const id = await asA((q) => q(`insert into public.documents (user_id, title, body, expires_at) values ($1, 't', 'b', now() + interval '1 day') returning id`, [A]).then((r) => r.rows[0]!.id as string));
    expect(await asA((q) => q(`update public.documents set title = 'nouveau' where id = $1`, [id]).then((r) => r.rowCount))).toBe(1);
    expect(await asA((q) => q(`delete from public.documents where id = $1`, [id]).then((r) => r.rowCount))).toBe(1);
  });

  it.each([
    ['conversions', `insert into public.conversions (id, user_id, status, pages, params, seed, engine_version, text_chars, expires_at) values (gen_random_uuid(), $1, 'queued', 1, '{}', 's', 'v', 1, now())`],
    ['conversion_pages', `insert into public.conversion_pages (conversion_id, idx) values ($1, 99)`],
    ['subscriptions', `insert into public.subscriptions (user_id, plan_id, status, stripe_customer_id, stripe_subscription_id, current_period_start, current_period_end) values ($1, 'premium', 'active', 'c', 's', now(), now() + interval '30 days')`],
    ['payments', `insert into public.payments (user_id, stripe_invoice_id, amount_cents, currency, status) values ($1, 'in_fake', 0, 'eur', 'paid')`],
    ['usage_tracking', `insert into public.usage_tracking (user_id, window_kind, window_key, used) values ($1, 'day', 'x', 0)`],
    ['custom_handwritings', `insert into public.custom_handwritings (user_id, name, glyphs, engine_version, consent_at) values ($1, 'x', '{}', 'v', now())`],
    ['plans', `insert into public.plans (id, name, price_cents, max_pages_per_document, history_days, pages_per_day) values ('gratuit_gold', 'x', 0, 500, 3650, 99999)`],
    ['admin_users', `insert into public.admin_users (user_id) values ($1)`],
  ])('%s : insertion refusée (écrit par le serveur uniquement)', async (_t, sql) => {
    const used = Math.max(0, ...[...sql.matchAll(/\$(\d+)/g)].map((m) => Number(m[1])));      // seulement les paramètres référencés
    await expect(asA((q) => q(sql, [A, convA].slice(0, used)))).rejects.toThrow(/permission denied/);
  });

  it('A ne peut pas s’accorder une offre, remettre son compteur à zéro, ni modifier ses conversions', async () => {
    await expect(asA((q) => q(`update public.subscriptions set plan_id = 'premium'`))).rejects.toThrow(/permission denied/);
    await expect(asA((q) => q(`update public.usage_tracking set used = 0`))).rejects.toThrow(/permission denied/);
    await expect(asA((q) => q(`delete from public.usage_tracking`))).rejects.toThrow(/permission denied/);
    await expect(asA((q) => q(`update public.conversions set priority = 100, expires_at = now() + interval '100 years'`))).rejects.toThrow(/permission denied/);
    await expect(asA((q) => q(`update public.plans set price_cents = 0`))).rejects.toThrow(/permission denied/);
    await expect(asA((q) => q(`update public.payments set amount_cents = 0`))).rejects.toThrow(/permission denied/);
    expect(await db.owner(async (c) => (await c.query(`select plan_id from public.subscriptions where user_id = $1`, [A])).rows[0].plan_id)).toBe('pro');
    expect(await db.owner(async (c) => Number((await c.query(`select used from public.usage_tracking where user_id = $1`, [A])).rows[0].used))).toBe(2);
  });

  it('« Mon écriture » : A supprime la sienne, pas celle de B ; il ne peut ni la créer ni la modifier directement', async () => {
    expect(await asA((q) => q(`delete from public.custom_handwritings where id = $1`, [hwB]).then((r) => r.rowCount))).toBe(0);
    await expect(asA((q) => q(`update public.custom_handwritings set name = 'x'`))).rejects.toThrow(/permission denied/);
    expect(await asA((q) => q(`delete from public.custom_handwritings where id = $1`, [hwA]).then((r) => r.rowCount))).toBe(1);
    expect(await db.owner(async (c) => (await c.query(`select name from public.custom_handwritings where id = $1`, [hwB])).rows[0].name)).toBe('Mon B');
  });

  it('Storage : A ne peut ni envoyer, ni modifier, ni supprimer de fichier (le serveur seul écrit)', async () => {
    for (const sql of [
      `insert into storage.objects (bucket_id, name) values ('conversions', '${A}/x/0.jpg')`,
      `update storage.objects set name = 'pirate'`,
      `delete from storage.objects`,
    ]) await expect(asA((q) => q(sql)), sql).rejects.toThrow(/permission denied/);
  });

  it('élévation de privilèges : être administrateur exige une ligne que seul le serveur peut écrire', async () => {
    expect(await asA((q) => q(`select public.is_admin() as r`).then((r) => r.rows[0]!.r))).toBe(false);
    await db.owner((c) => c.query(`insert into public.admin_users (user_id) values ($1)`, [A]));
    expect(await asA((q) => q(`select public.is_admin() as r`).then((r) => r.rows[0]!.r))).toBe(true);
    expect(await db.asUser(B, async (c) => (await c.query(`select public.is_admin() as r`)).rows[0].r)).toBe(false);
    await db.owner((c) => c.query(`delete from public.admin_users where user_id = $1`, [A]));
  });

  it('les données de B sont intactes après toutes ces tentatives', async () => {
    const counts = await db.owner(async (c) => (await c.query(
      `select (select count(*) from public.documents where user_id = $1)::int as docs, (select count(*) from public.conversions where user_id = $1)::int as convs,
              (select count(*) from public.custom_handwritings where user_id = $1)::int as hws, (select plan_id from public.subscriptions where user_id = $1) as plan`, [B])).rows[0]);
    expect(counts).toEqual({ docs: 1, convs: 1, hws: 1, plan: 'premium' });
  });
});

describe('anonyme', () => {
  it('ne voit aucune donnée d’utilisateur, même par identifiant', async () => {
    for (const [t, id] of [['documents', docB], ['conversions', convB]]) {
      await expect(db.anon((c) => c.query(`select 1 from public.${t} where id = $1`, [id]))).rejects.toThrow(/permission denied/);
    }
    await expect(db.anon((c) => c.query(`select name from storage.objects`))).rejects.toThrow(/permission denied/);
  });
});
