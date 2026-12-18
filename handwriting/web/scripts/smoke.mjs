#!/usr/bin/env node
/**
 * Test de fumée de PRODUCTION : lance `next start` sur le build existant et vérifie, avec de vraies requêtes HTTP,
 *   - la redirection de langue et les pages /en et /fr ;
 *   - la sonde /api/health ;
 *   - que l'auto-test protégé rend la page de référence avec le moteur ET le canvas natif DANS le serveur Next, avec
 *     des pixels identiques à ceux des tests golden (donc : le paquet serverless embarque bien le moteur).
 * Usage : npm run build && npm run smoke
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.SMOKE_PORT ?? 3999);
const BASE = `http://127.0.0.1:${PORT}`;
const TOKEN = randomBytes(24).toString('hex');
let failures = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? '✓' : '✗'} ${label}${detail ? ' — ' + detail : ''}`);
  if (!ok) failures++;
};

const server = spawn(process.execPath, [path.join(root, 'node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT)], {
  cwd: root,
  env: { ...process.env, ENGINE_SELFTEST_TOKEN: TOKEN, NODE_ENV: 'production' },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let log = '';
server.stdout.on('data', (d) => (log += d));
server.stderr.on('data', (d) => (log += d));

async function waitUp() {
  for (let i = 0; i < 80; i++) {
    try { if ((await fetch(`${BASE}/api/health`)).status === 200) return true; } catch { /* pas encore prêt */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

try {
  check(await waitUp(), 'le serveur de production démarre');
  const health = await (await fetch(`${BASE}/api/health`)).json();
  check(health.ok === true && /^[0-9a-f]{12}$/.test(health.engine), 'sonde /api/health', JSON.stringify(health));

  const root302 = await fetch(`${BASE}/`, { redirect: 'manual', headers: { 'accept-language': 'fr-FR,fr;q=0.9' } });
  check([307, 308].includes(root302.status) && /\/fr\/?$/.test(root302.headers.get('location') ?? ''), 'GET / redirige selon Accept-Language', `${root302.status} → ${root302.headers.get('location')}`);
  for (const loc of ['en', 'fr']) {
    const r = await fetch(`${BASE}/${loc}`);
    const html = await r.text();
    check(r.status === 200 && html.includes(`<html lang="${loc}"`), `/${loc} : 200, lang="${loc}"`);
    if (loc === 'en') {
      check(r.headers.get('x-frame-options') === 'DENY' && r.headers.get('x-content-type-options') === 'nosniff' && !r.headers.has('x-powered-by'), 'en-têtes de sécurité de base présents, X-Powered-By absent');
    }
  }
  check((await fetch(`${BASE}/zz`)).status === 404, 'route inconnue : 404');

  const refused = await fetch(`${BASE}/api/internal/engine-selftest`);
  check(refused.status === 404, 'auto-test sans jeton : 404');
  const wrong = await fetch(`${BASE}/api/internal/engine-selftest`, { headers: { 'x-selftest-token': 'x'.repeat(TOKEN.length) } });
  check(wrong.status === 404, 'auto-test avec mauvais jeton : 404');

  const golden = JSON.parse(readFileSync(path.join(root, 'tests', 'golden', 'engine-golden.json'), 'utf8')).cases;
  for (const c of ['scan150', 'photo150', 'marks150']) {
    const r = await fetch(`${BASE}/api/internal/engine-selftest?case=${c}`, { headers: { 'x-selftest-token': TOKEN } });
    const body = await r.json();
    const same = body.sha256 === golden[c]?.sha256;
    const psnr = (() => {
      if (!body.thumb || !golden[c]) return 0;
      const x = Buffer.from(body.thumb, 'base64'), y = Buffer.from(golden[c].thumb, 'base64');
      if (x.length !== y.length) return 0;
      let mse = 0; for (let i = 0; i < x.length; i++) mse += (x[i] - y[i]) ** 2;
      mse /= x.length; return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
    })();
    check(r.status === 200 && (same || psnr >= 56), `rendu ${c} dans le serveur Next`, `${body.ms} ms, ${body.rssMb} Mo, ${same ? 'pixels identiques aux tests golden' : 'PSNR ' + psnr.toFixed(1) + ' dB'}`);
  }
} catch (e) {
  check(false, 'exception', String(e));
} finally {
  server.kill('SIGTERM');
  await new Promise((r) => setTimeout(r, 300));
  if (failures) console.log('\n--- journal du serveur ---\n' + log.slice(-3000));
  console.log(failures ? `\n${failures} échec(s)` : '\nTout est vert');
  process.exit(failures ? 1 : 0);
}
