import { execFileSync } from 'node:child_process';
import path from 'node:path';

/** Démarre le Postgres local éphémère (sauf si PG_TEST_URL fournit déjà un serveur) et l'arrête à la fin. */
export default function setup() {
  if (process.env.PG_TEST_URL) return undefined;
  const script = path.resolve(__dirname, '..', '..', 'scripts', 'pg-local.mjs');
  const dir = execFileSync(process.execPath, [script, 'start'], { encoding: 'utf8' }).trim();
  process.env.PG_TEST_HOST = dir;
  return () => {
    try { execFileSync(process.execPath, [script, 'stop'], { stdio: 'ignore' }); } catch { /* déjà arrêté */ }
  };
}
