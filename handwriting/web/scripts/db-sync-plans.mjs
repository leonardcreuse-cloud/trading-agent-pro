#!/usr/bin/env node
/**
 * Synchronise les offres de src/config/plans.ts (source de vérité) vers la table `plans` de Supabase, via la fonction
 * `public.sync_plans`. À exécuter à CHAQUE déploiement, après l'application des migrations.
 *
 *   NEXT_PUBLIC_SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… npm run db:sync-plans
 *
 * La clé « service role » n'est lue que depuis l'environnement (jamais écrite, jamais journalisée). Le script refuse de
 * tourner si elle ressemble à une clé publique de navigateur.
 */
const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis.');
  process.exit(2);
}
if (!/^https?:\/\//.test(url)) {
  console.error('NEXT_PUBLIC_SUPABASE_URL invalide.');
  process.exit(2);
}

// Node ≥ 22.18 exécute le TypeScript « effaçable » directement.
const { plansForSync } = await import('../src/config/plans.ts');
const rows = plansForSync();

const res = await fetch(new URL('/rest/v1/rpc/sync_plans', url), {
  method: 'POST',
  headers: { apikey: key, authorization: `Bearer ${key}`, 'content-type': 'application/json', prefer: 'return=representation' },
  body: JSON.stringify({ p_plans: rows }),
});
const text = await res.text();
if (!res.ok) {
  console.error(`sync_plans a échoué (${res.status}) : ${text.slice(0, 500)}`);
  process.exit(1);
}
console.log(`offres synchronisées : ${text.trim()} (${rows.map((r) => `${r.id} ${(r.price_cents / 100).toFixed(2)} €`).join(', ')})`);
