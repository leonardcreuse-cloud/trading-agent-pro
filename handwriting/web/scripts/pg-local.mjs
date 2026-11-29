#!/usr/bin/env node
/**
 * Postgres local ÉPHÉMÈRE pour les tests SQL (RLS, quotas atomiques, file de rendu).
 * Socket Unix uniquement : aucun port réseau n'est ouvert. Données dans un dossier temporaire jetable.
 *
 *   node scripts/pg-local.mjs start   → démarre (idempotent) et affiche le dossier du socket
 *   node scripts/pg-local.mjs stop    → arrête et supprime les données
 *
 * Postgres refuse de tourner en root : dans ce cas (conteneur de développement) un utilisateur système `pgtest` est créé.
 * En CI, utilisez plutôt un service Postgres et la variable PG_TEST_URL (ce script n'est alors pas utilisé).
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const DIR = process.env.PG_LOCAL_DIR ?? path.join(os.tmpdir(), 'manuscrit-pg');
const DATA = path.join(DIR, 'data');
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;
const RUN_AS = 'pgtest';

function findBin() {
  if (process.env.PG_BIN) return process.env.PG_BIN;
  const base = '/usr/lib/postgresql';
  if (existsSync(base)) {
    const versions = readdirSync(base).filter((v) => /^\d+$/.test(v)).sort((a, b) => Number(b) - Number(a));
    for (const v of versions) if (existsSync(path.join(base, v, 'bin', 'initdb'))) return path.join(base, v, 'bin');
  }
  const r = spawnSync('pg_config', ['--bindir'], { encoding: 'utf8' });
  if (r.status === 0) return r.stdout.trim();
  throw new Error('Binaires PostgreSQL introuvables (définissez PG_BIN).');
}

const BIN = findBin();
const run = (cmd, args, opts = {}) => {
  const full = isRoot ? ['runuser', ['-u', RUN_AS, '--', path.join(BIN, cmd), ...args]] : [path.join(BIN, cmd), args];
  return execFileSync(full[0], full[1], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...opts });
};

function ensureUser() {
  if (!isRoot) return;
  if (spawnSync('id', [RUN_AS]).status !== 0) execFileSync('useradd', ['-m', '-s', '/bin/bash', RUN_AS]);
}

function isRunning() {
  try {
    run('pg_ctl', ['-D', DATA, 'status']);
    return true;
  } catch {
    return false;
  }
}

function start() {
  ensureUser();
  mkdirSync(DIR, { recursive: true });
  if (isRoot) execFileSync('chown', ['-R', `${RUN_AS}:${RUN_AS}`, DIR]);
  if (!existsSync(path.join(DATA, 'PG_VERSION'))) run('initdb', ['-D', DATA, '-U', 'postgres', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8']);
  if (!isRunning()) {
    run('pg_ctl', [
      '-D', DATA, '-l', path.join(DIR, 'server.log'), '-w', '-t', '60',
      '-o', `-k ${DIR} -c listen_addresses= -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=100`,
      'start',
    ]);
  }
  process.stdout.write(DIR + '\n');
}

function stop() {
  if (existsSync(DATA) && isRunning()) {
    try { run('pg_ctl', ['-D', DATA, '-m', 'fast', '-w', 'stop']); } catch { /* déjà arrêté */ }
  }
  rmSync(DIR, { recursive: true, force: true });
}

const cmd = process.argv[2];
if (cmd === 'start') start();
else if (cmd === 'stop') stop();
else {
  console.error('usage : pg-local.mjs start|stop');
  process.exit(2);
}
