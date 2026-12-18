// Scripts d'exploitation sur un VRAI Postgres : db-migrate (idempotence, empreinte, atomicité, état) et db-sync-plans.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, writeFileSync, appendFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, type TestDb } from './harness';
import { plansForSync } from '@/config/plans';

const ROOT = path.resolve(__dirname, '..', '..');
const MIGRATE = path.join(ROOT, 'scripts', 'db-migrate.mjs');
const SYNC = path.join(ROOT, 'scripts', 'db-sync-plans.mjs');

// ASYNCHRONE : voir la note de tests/db-sync-plans (un exécution synchrone gèlerait la boucle d'événements du test).
const run = (script: string, env: Record<string, string>, args: string[] = []) => new Promise<{ status: number; out: string }>((resolve) => {
  execFile(process.execPath, [script, ...args], { env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env }, encoding: 'utf8', timeout: 60_000 }, (err, stdout, stderr) => {
    resolve({ status: err ? Number((err as NodeJS.ErrnoException).code ?? 1) : 0, out: stdout + stderr });
  });
});

let empty: TestDb;
let full: TestDb;
beforeAll(async () => {
  empty = await createTestDb({ empty: true });
  full = await createTestDb({ plans: false });
});
afterAll(async () => { await empty.destroy(); await full.destroy(); });

describe('db-migrate', () => {
  it('applique toutes les migrations sur une base vierge, puis ne fait plus rien', async () => {
    const files = readdirSync(path.join(ROOT, 'db', 'migrations')).filter((f) => f.endsWith('.sql'));
    const a = await run(MIGRATE, { DATABASE_URL: empty.url() });
    expect(a.status, a.out).toBe(0);
    expect(a.out).toContain(`${files.length} migration(s) appliquée(s)`);
    const n = (await empty.pool.query('select count(*)::int as n from migrations.applied')).rows[0].n;
    expect(n).toBe(files.length);
    // la base obtenue est réellement utilisable : fonctions, RLS, schéma auth
    expect((await empty.pool.query(`select count(*)::int as n from pg_policies where schemaname = 'public'`)).rows[0].n).toBeGreaterThan(5);
    expect((await empty.pool.query(`select auth.uid() is null as r`)).rows[0].r).toBe(true);
    const b = await run(MIGRATE, { DATABASE_URL: empty.url() });
    expect(b.status, b.out).toBe(0);
    expect(b.out).toContain('base à jour');
    expect(b.out).not.toContain('appliquée :');
  });

  it('--status ne modifie rien', async () => {
    const r = await run(MIGRATE, { DATABASE_URL: empty.url() }, ['--status']);
    expect(r.status).toBe(0);
    expect(r.out).toMatch(/\d+ appliquée\(s\), 0 en attente/);
  });

  it('refuse une migration modifiée après application, et le dit', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    cpSync(path.join(ROOT, 'db', 'migrations'), dir, { recursive: true });
    const first = readdirSync(dir).sort()[0]!;
    appendFileSync(path.join(dir, first), '\n-- modification après coup\n');
    const r = await run(MIGRATE, { DATABASE_URL: empty.url(), MIGRATIONS_DIR: dir });
    expect(r.status).toBe(1);
    expect(r.out).toContain('MODIFIÉE après application');
    expect(r.out).toContain(first);
  });

  it('atomicité : une migration en erreur ne laisse rien derrière elle et bloque la suite', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    cpSync(path.join(ROOT, 'db', 'migrations'), dir, { recursive: true });
    writeFileSync(path.join(dir, '20270101000000_cassee.sql'), `create table public.moitie_ok (id int);\nselect 1/0;`);
    writeFileSync(path.join(dir, '20270101000100_apres.sql'), `create table public.ne_doit_pas_exister (id int);`);
    const r = await run(MIGRATE, { DATABASE_URL: empty.url(), MIGRATIONS_DIR: dir });
    expect(r.status).toBe(1);
    expect(r.out).toContain('ÉCHEC de 20270101000000_cassee.sql');
    const t = (await empty.pool.query(`select to_regclass('public.moitie_ok') as a, to_regclass('public.ne_doit_pas_exister') as b`)).rows[0];
    expect(t).toEqual({ a: null, b: null });
  });

  it('la trace « appliquée » et la migration sont atomiques : si l\u2019enregistrement échoue, la migration est annulée', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'mig-'));
    cpSync(path.join(ROOT, 'db', 'migrations'), dir, { recursive: true });
    // supprime la table de suivi : l'INSERT qui suit échoue ; avec une vraie transaction englobante, le DROP est annulé aussi
    writeFileSync(path.join(dir, '20270202000000_sabote_le_suivi.sql'), `drop table migrations.applied;`);
    const before = (await empty.pool.query('select count(*)::int as n from migrations.applied')).rows[0].n;
    const r = await run(MIGRATE, { DATABASE_URL: empty.url(), MIGRATIONS_DIR: dir });
    expect(r.status).toBe(1);
    expect((await empty.pool.query('select count(*)::int as n from migrations.applied')).rows[0].n).toBe(before);
  });

  it('préfère l\u2019URL directe (sans pooleur) à l\u2019URL poolée quand les deux existent', async () => {
    const r = await run(MIGRATE, { DATABASE_URL_UNPOOLED: empty.url(), DATABASE_URL: 'postgres://u:x@127.0.0.1:1/inexistant' }, ['--status']);
    expect(r.status, r.out).toBe(0);
    expect(r.out).toMatch(/appliquée\(s\)/);
  });

  it('refuse de démarrer sans URL (code 2) et ne divulgue pas l’URL en cas d’échec de connexion', async () => {
    expect((await run(MIGRATE, {})).status).toBe(2);
    const r = await run(MIGRATE, { DATABASE_URL: 'postgres://u:motdepasse-secret@127.0.0.1:1/x' });
    expect(r.status).toBe(1);
    expect(r.out).not.toContain('motdepasse-secret');
  });
});

describe('db-sync-plans', () => {
  it('écrit exactement les offres du code dans la table plans, et recommence sans doublon', async () => {
    const a = await run(SYNC, { DATABASE_URL: full.url() });
    expect(a.status, a.out).toBe(0);
    expect(a.out).toContain('offres synchronisées');
    const rows = (await full.pool.query('select id, price_cents, features from public.plans order by sort')).rows;
    const want = plansForSync();
    expect(rows.map((r) => r.id)).toEqual(want.map((p) => p.id));
    expect(rows.map((r) => r.price_cents)).toEqual(want.map((p) => p.price_cents));
    expect(rows.map((r) => r.features)).toEqual(JSON.parse(JSON.stringify(want.map((p) => p.features))));
    expect((await run(SYNC, { DATABASE_URL: full.url() })).status).toBe(0);
    expect((await full.pool.query('select count(*)::int as n from public.plans')).rows[0].n).toBe(want.length);
  });

  it('codes de sortie : 2 sans configuration ou URL invalide, 1 si la base refuse ; jamais le mot de passe', async () => {
    expect((await run(SYNC, {})).status).toBe(2);
    expect((await run(SYNC, { DATABASE_URL: 'pas-une-url' })).status).toBe(2);
    const r = await run(SYNC, { DATABASE_URL: 'postgres://u:motdepasse-secret@127.0.0.1:1/x' });
    expect(r.status).toBe(1);
    expect(r.out).not.toContain('motdepasse-secret');
  });
});

describe('predeploy (déploiement Vercel)', () => {
  const PRE = path.join(ROOT, 'scripts', 'predeploy.mjs');
  it('ne touche jamais à la base hors production, ni sans base configurée', async () => {
    const preview = await run(PRE, { VERCEL_ENV: 'preview', DATABASE_URL: full.url() });
    expect(preview.status).toBe(0);
    expect(preview.out).toContain('ignoré');
    expect((await run(PRE, { VERCEL_ENV: 'production' })).out).toContain('aucune base configurée');
    expect((await run(PRE, {})).status).toBe(0);
    expect((await full.pool.query(`select to_regclass('migrations.applied') as t`)).rows[0].t).toBeNull();   // `full` est migrée par le banc, pas par ce script
  });

  it('MIGRATE_ON_PREVIEW=1 autorise explicitement la migration depuis un aperçu (et seulement avec ce « 1 »)', async () => {
    const fresh = await createTestDb({ empty: true });
    try {
      for (const v of ['0', 'true', '']) {
        const r = await run(PRE, { VERCEL_ENV: 'preview', MIGRATE_ON_PREVIEW: v, DATABASE_URL: fresh.url() });
        expect(r.out, 'MIGRATE_ON_PREVIEW=' + v).toContain('ignoré');
      }
      const ok = await run(PRE, { VERCEL_ENV: 'preview', MIGRATE_ON_PREVIEW: '1', DATABASE_URL: fresh.url() });
      expect(ok.status, ok.out).toBe(0);
      expect(ok.out).toContain('migration(s) appliquée(s)');
    } finally { await fresh.destroy(); }
  });

  it('en production : migre puis synchronise ; une erreur interrompt le déploiement (code ≠ 0)', async () => {
    const fresh = await createTestDb({ empty: true });
    try {
      const ok = await run(PRE, { VERCEL_ENV: 'production', DATABASE_URL: fresh.url() });
      expect(ok.status, ok.out).toBe(0);
      expect(ok.out).toContain('migration(s) appliquée(s)');
      expect(ok.out).toContain('offres synchronisées');
      expect((await fresh.pool.query('select count(*)::int as n from public.plans')).rows[0].n).toBe(plansForSync().length);
      const bad = await run(PRE, { VERCEL_ENV: 'production', DATABASE_URL: 'postgres://u:motdepasse-secret@127.0.0.1:1/x' });
      expect(bad.status).not.toBe(0);
      expect(bad.out).not.toContain('motdepasse-secret');
    } finally { await fresh.destroy(); }
  });
});
