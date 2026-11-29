import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type Server } from 'node:http';
import { execFile } from 'node:child_process';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { plansForSync } from '@/config/plans';

const SCRIPT = path.resolve(__dirname, '..', 'scripts', 'db-sync-plans.mjs');
let server: Server;
let seen: { url?: string; headers?: Record<string, string | string[] | undefined>; body?: unknown }[] = [];
let status = 200;
let base = '';

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      seen.push({ url: req.url, headers: req.headers, body: JSON.parse(Buffer.concat(chunks).toString() || 'null') });
      res.writeHead(status, { 'content-type': 'application/json' }).end(status === 200 ? '4' : '{"message":"boom"}');
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => { server.close(); });

// ASYNCHRONE obligatoirement : le faux serveur HTTP tourne dans CE processus ; une exécution synchrone bloquerait sa boucle
// d'événements pendant que le script attend sa réponse (interblocage).
const run = (env: Record<string, string>) => new Promise<{ status: number; stdout: string; stderr: string }>((resolve) => {
  execFile(process.execPath, [SCRIPT], { env: { PATH: process.env.PATH ?? '', NODE_ENV: 'test', ...env }, encoding: 'utf8', timeout: 20_000 }, (err, stdout, stderr) => {
    resolve({ status: err ? Number((err as NodeJS.ErrnoException).code ?? 1) : 0, stdout, stderr });
  });
});

describe('db-sync-plans', () => {
  it('envoie exactement les offres du code à la fonction sync_plans, avec la clé en en-têtes', async () => {
    seen = []; status = 200;
    const r = await run({ NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-test' });
    expect(r.status, r.stderr).toBe(0);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.url).toBe('/rest/v1/rpc/sync_plans');
    expect(seen[0]!.headers).toMatchObject({ apikey: 'service-key-for-test', authorization: 'Bearer service-key-for-test' });
    expect(seen[0]!.body).toEqual({ p_plans: JSON.parse(JSON.stringify(plansForSync())) });
    expect(r.stdout).toContain('offres synchronisées');
    expect(r.stdout).not.toContain('service-key-for-test');          // la clé n'est jamais affichée
    expect(r.stderr).not.toContain('service-key-for-test');
  });

  it('échoue clairement (code 1) si le serveur refuse, sans divulguer la clé', async () => {
    seen = []; status = 500;
    const r = await run({ NEXT_PUBLIC_SUPABASE_URL: base, SUPABASE_SERVICE_ROLE_KEY: 'service-key-for-test' });
    expect(r.status).toBe(1);
    expect(r.stderr).toContain('sync_plans a échoué (500)');
    expect(r.stderr + r.stdout).not.toContain('service-key-for-test');
  });

  it('refuse de démarrer sans configuration ou avec une URL invalide (code 2)', async () => {
    expect((await run({})).status).toBe(2);
    expect((await run({ NEXT_PUBLIC_SUPABASE_URL: 'pas-une-url', SUPABASE_SERVICE_ROLE_KEY: 'k' })).status).toBe(2);
    expect((await run({ NEXT_PUBLIC_SUPABASE_URL: base })).status).toBe(2);
  });
});
