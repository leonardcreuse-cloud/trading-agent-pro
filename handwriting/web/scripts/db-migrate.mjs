#!/usr/bin/env node
/**
 * Applique les migrations SQL (db/migrations/*.sql, ordre alphabétique) sur la base DATABASE_URL (Neon / Vercel Postgres, local…).
 * Chaque fichier s'exécute dans UNE transaction et n'est appliqué qu'une fois (suivi dans migrations.applied, avec son empreinte).
 * Un fichier DÉJÀ appliqué puis modifié fait échouer le script : une migration appliquée ne se réécrit pas, on en ajoute une nouvelle.
 *
 *   DATABASE_URL=postgres://… npm run db:migrate            applique ce qui manque
 *   DATABASE_URL=postgres://… npm run db:migrate -- --status  affiche l'état sans rien modifier
 *
 * L'URL n'est jamais affichée.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

// Connexion DIRECTE (sans pooleur) de préférence : le verrou consultatif de session ne survit pas à un pooleur en mode transaction.
const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.POSTGRES_URL_NON_POOLING ?? process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
if (!url) {
  console.error('DATABASE_URL (ou POSTGRES_URL) est requis.');
  process.exit(2);
}
const dir = process.env.MIGRATIONS_DIR ?? path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'db', 'migrations');
const statusOnly = process.argv.includes('--status');
const files = readdirSync(dir).filter((n) => n.endsWith('.sql')).sort();
const sha = (s) => createHash('sha256').update(s).digest('hex');

const client = new pg.Client({ connectionString: url });
try {
  await client.connect();
} catch (e) {
  console.error(`connexion impossible : ${e instanceof Error ? e.message.replace(url, '***') : 'erreur'}`);
  process.exit(1);
}
let code = 0;
try {
  await client.query('select pg_advisory_lock(727002)');            // un seul exécutant à la fois (déploiements concurrents)
  await client.query(`create schema if not exists migrations`);
  await client.query(`create table if not exists migrations.applied (name text primary key, sha256 text not null, applied_at timestamptz not null default now())`);
  await client.query(`revoke all on schema migrations from public`);
  const done = new Map((await client.query('select name, sha256 from migrations.applied')).rows.map((r) => [r.name, r.sha256]));

  for (const name of done.keys()) if (!files.includes(name)) { console.error(`migration appliquée mais absente du dépôt : ${name}`); code = 1; }
  const todo = [];
  for (const f of files) {
    const sql = readFileSync(path.join(dir, f), 'utf8');
    if (done.has(f)) {
      if (done.get(f) !== sha(sql)) { console.error(`migration MODIFIÉE après application : ${f} (ajoutez une nouvelle migration au lieu de la réécrire)`); code = 1; }
    } else todo.push([f, sql]);
  }
  if (code === 0) {
    if (statusOnly) {
      console.log(`${done.size} appliquée(s), ${todo.length} en attente${todo.length ? ' : ' + todo.map((t) => t[0]).join(', ') : ''}`);
    } else {
      for (const [f, sql] of todo) {
        try {
          await client.query('begin');
          await client.query(sql);
          await client.query('insert into migrations.applied (name, sha256) values ($1, $2)', [f, sha(sql)]);
          await client.query('commit');
          console.log(`appliquée : ${f}`);
        } catch (e) {
          await client.query('rollback').catch(() => {});
          console.error(`ÉCHEC de ${f} (rien n'a été appliqué pour ce fichier) : ${e instanceof Error ? e.message : e}`);
          code = 1;
          break;
        }
      }
      if (code === 0) console.log(todo.length ? `${todo.length} migration(s) appliquée(s)` : 'base à jour');
    }
  }
} finally {
  await client.query('select pg_advisory_unlock(727002)').catch(() => {});
  await client.end();
}
process.exit(code);
