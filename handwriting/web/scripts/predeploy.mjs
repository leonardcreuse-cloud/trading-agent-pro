#!/usr/bin/env node
/**
 * Étape de déploiement (appelée par `vercel-build`) : applique les migrations puis synchronise les offres, UNIQUEMENT pour un
 * déploiement de PRODUCTION et si la base est configurée. Les aperçus (previews) ne touchent jamais à la base de production.
 * La chaîne de connexion est lue dans l'environnement du build Vercel : personne n'a besoin de la voir.
 * Un échec arrête le déploiement (la version précédente reste en ligne).
 */
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (process.env.VERCEL_ENV !== 'production') {
  console.log(`[predeploy] ignoré (VERCEL_ENV=${process.env.VERCEL_ENV ?? 'absent'} : seule la production migre la base)`);
  process.exit(0);
}
if (!url) {
  console.log('[predeploy] ignoré : aucune base configurée (DATABASE_URL absente).');
  process.exit(0);
}
for (const script of ['db-migrate.mjs', 'db-sync-plans.mjs']) {
  const r = spawnSync(process.execPath, [path.join(here, script)], { stdio: 'inherit', env: process.env });
  if (r.status !== 0) {
    console.error(`[predeploy] ${script} a échoué : déploiement interrompu.`);
    process.exit(r.status ?? 1);
  }
}
