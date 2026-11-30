import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDb, type TestDb } from './harness';

let db: TestDb;
beforeAll(async () => { db = await createTestDb(); });
afterAll(async () => { await db?.destroy(); });

const SENSITIVE = ['admin_users', 'billing_customers', 'stripe_events', 'usage_events', 'rate_limits', 'app_errors', 'audit_log'];

describe('posture de sécurité de la base', () => {
  it('la RLS est activée sur TOUTES les tables de public', async () => {
    const rows = await db.owner(async (c) => (await c.query(`select tablename from pg_tables where schemaname = 'public' and not rowsecurity`)).rows);
    expect(rows).toEqual([]);
  });

  it('anon : seules les offres sont lisibles ; tout le reste est refusé', async () => {
    const plans = await db.anon(async (c) => (await c.query('select id from public.plans order by sort')).rows.map((r) => r.id));
    expect(plans).toEqual(['free', 'starter', 'pro', 'premium']);
    const all = await db.owner(async (c) => (await c.query(`select tablename from pg_tables where schemaname = 'public' and tablename <> 'plans'`)).rows.map((r) => r.tablename as string));
    expect(all.length).toBeGreaterThan(10);
    for (const t of all) {
      await expect(db.anon((c) => c.query(`select * from public.${t} limit 1`)), `anon lit ${t}`).rejects.toThrow(/permission denied/);
    }
  });

  it('un utilisateur connecté ne peut pas lire les tables sensibles (même vides)', async () => {
    const u = await db.newUser();
    for (const t of SENSITIVE) {
      await expect(db.asUser(u, (c) => c.query(`select * from public.${t} limit 1`)), t).rejects.toThrow(/permission denied/);
    }
  });

  it('LISTE BLANCHE : seules my_usage() et is_admin() sont appelables par un utilisateur connecté ; rien pour anon', async () => {
    const rows = await db.owner(async (c) => (await c.query(
      `select p.proname, has_function_privilege('authenticated', p.oid, 'execute') as auth, has_function_privilege('anon', p.oid, 'execute') as anon
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'`)).rows as { proname: string; auth: boolean; anon: boolean }[]);
    expect(rows.length).toBeGreaterThan(15);
    expect(rows.filter((r) => r.auth).map((r) => r.proname).sort()).toEqual(['is_admin', 'my_usage']);
    expect(rows.filter((r) => r.anon).map((r) => r.proname)).toEqual([]);
  });

  it('les fonctions privilégiées répondent « permission denied » à un utilisateur connecté', async () => {
    const u = await db.newUser();
    const calls = [
      `public.consume_pages('${u}', 1, gen_random_uuid())`,
      `public.refund_pages(gen_random_uuid())`,
      `public.begin_conversion('${u}', gen_random_uuid(), 't', '{}'::jsonb, 1, 's', 'v', 1)`,
      `public.sync_plans('[]'::jsonb)`,
      `public.claim_render_task()`,
      `public.rate_limit_hit('k', 1, 60)`,
      `public.current_entitlement('${u}')`,
      `public.create_custom_handwriting('${u}', 'x', '{}'::jsonb, 0.5, 'v', true)`,
      `public.purge_operational_data()`,
    ];
    for (const call of calls) {
      await expect(db.asUser(u, (c) => c.query(`select ${call}`)), call).rejects.toThrow(/permission denied/);
    }
  });

  it('toutes les fonctions SECURITY DEFINER ont un search_path figé (pas de détournement par schéma)', async () => {
    const rows = await db.owner(async (c) => (await c.query(
      `select p.proname, coalesce(array_to_string(p.proconfig, ','), '') as cfg
         from pg_proc p join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.prosecdef`)).rows as { proname: string; cfg: string }[]);
    expect(rows.length).toBeGreaterThan(15);
    for (const r of rows) expect(r.cfg, r.proname).toMatch(/search_path=public, pg_temp/);
  });

  it('créer un compte crée son profil, avec une langue validée', async () => {
    const a = await db.owner(async (c) => (await c.query(`insert into auth.users (email, raw_user_meta_data) values ('a@x.test', '{"locale":"fr","display_name":"Alice"}') returning id`)).rows[0].id as string);
    const b = await db.owner(async (c) => (await c.query(`insert into auth.users (email, raw_user_meta_data) values ('b@x.test', '{"locale":"klingon"}') returning id`)).rows[0].id as string);
    const rows = await db.owner(async (c) => (await c.query(`select id, locale, display_name from public.profiles where id in ($1, $2)`, [a, b])).rows as { id: string; locale: string; display_name: string | null }[]);
    expect(rows.find((r) => r.id === a)).toMatchObject({ locale: 'fr', display_name: 'Alice' });
    expect(rows.find((r) => r.id === b)).toMatchObject({ locale: 'en', display_name: null });
  });

  it('profil : l’utilisateur ne modifie que ses 3 colonnes autorisées, pas son identifiant ni celui des autres', async () => {
    const a = await db.newUser(), b = await db.newUser();
    await db.asUser(a, (c) => c.query(`update public.profiles set display_name = 'Moi', locale = 'fr', marketing_opt_in = true where id = $1`, [a]));
    await expect(db.asUser(a, (c) => c.query(`update public.profiles set id = gen_random_uuid() where id = $1`, [a]))).rejects.toThrow(/permission denied/);
    await expect(db.asUser(a, (c) => c.query(`update public.profiles set created_at = now() where id = $1`, [a]))).rejects.toThrow(/permission denied/);
    const touched = await db.asUser(a, (c) => c.query(`update public.profiles set display_name = 'Pirate' where id = $1`, [b]));
    expect(touched.rowCount).toBe(0);                          // RLS : la ligne de l'autre est invisible
    expect(await db.owner(async (c) => (await c.query(`select display_name from public.profiles where id = $1`, [b])).rows[0].display_name)).toBeNull();
    await expect(db.asUser(a, (c) => c.query(`update public.profiles set locale = 'de' where id = $1`, [a]))).rejects.toThrow(/check/);
  });

  it('my_usage : refuse un appel sans identité, renvoie l’usage de l’appelant seulement', async () => {
    await expect(db.anon((c) => c.query('select public.my_usage()'))).rejects.toThrow(/permission denied/);
    const u = await db.newUser();
    const r = await db.asUser(u, async (c) => (await c.query('select public.my_usage() as r')).rows[0].r as Record<string, unknown>);
    expect(r).toMatchObject({ plan: 'free', used: 0, limit: 3, remaining: 3, window_kind: 'lifetime', window_end: null });
  });
});
