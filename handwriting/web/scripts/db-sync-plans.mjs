#!/usr/bin/env node
/**
 * Synchronise les offres de src/config/plans.ts (source de vérité) vers la table `plans`, via la fonction `public.sync_plans`.
 * À exécuter à CHAQUE déploiement, après `npm run db:migrate`.
 *
 *   DATABASE_URL=postgres://… npm run db:sync-plans
 *
 * L'URL (qui contient le mot de passe) n'est lue que depuis l'environnement, jamais écrite ni journalisée.
 */
import pg from 'pg';

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url) {
  console.error('DATABASE_URL (ou POSTGRES_URL) est requis.');
  process.exit(2);
}
if (!/^postgres(ql)?:\/\//.test(url)) {
  console.error('DATABASE_URL invalide (attendu : postgres://…).');
  process.exit(2);
}

// Node ≥ 22.18 exécute le TypeScript « effaçable » directement.
const { plansForSync } = await import('../src/config/plans.ts');
const rows = plansForSync();

const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
  const r = await client.query('select public.sync_plans($1::jsonb) as n', [JSON.stringify(rows)]);
  console.log(`offres synchronisées : ${r.rows[0].n} (${rows.map((p) => `${p.id} ${(p.price_cents / 100).toFixed(2)} €`).join(', ')})`);
} catch (e) {
  console.error(`sync_plans a échoué : ${(e instanceof Error ? e.message : String(e)).split(url)[0].slice(0, 300)}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
