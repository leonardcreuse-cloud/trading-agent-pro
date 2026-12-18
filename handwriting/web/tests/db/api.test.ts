// Routes /api/convert* et cron : session simulée, VRAIE base, VRAI rendu, stockage temporaire.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, type TestDb } from './harness';

let current: { id: string; email: string; name: string; emailVerified: boolean } | null = null;
vi.mock('@/lib/auth', () => ({ getSessionUser: async () => current }));

let db: TestDb;
let A: string, B: string;
let lib: typeof import('@/lib/db');
const BASE = 'http://localhost:3000';
const asUser = (id: string | null) => { current = id ? { id, email: id + '@x.test', name: 'T', emailVerified: true } : null; };
const body = (o: object = {}) => ({ text: 'Un texte de test.', style: 'semi', paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 100, marks: true, markdown: false, settings: {}, ...o });
const post = (url: string, data?: object, headers: Record<string, string> = {}) => new Request(BASE + url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: data ? JSON.stringify(data) : undefined });
const get = (url: string) => new Request(BASE + url);
const ctx = (params: Record<string, string>) => ({ params: Promise.resolve(params) }) as never;

beforeAll(async () => {
  db = await createTestDb();
  A = await db.newUser('a@x.test'); B = await db.newUser('b@x.test');
  await db.subscribe(B, 'pro');
  process.env.DATABASE_URL = db.url();
  process.env.STORAGE_DIR = mkdtempSync(path.join(os.tmpdir(), 'api-pages-'));
  process.env.CRON_SECRET = 'c'.repeat(24);
  lib = await import('@/lib/db');
}, 120_000);
afterAll(async () => { await lib?.closeDb(); await db.destroy(); });

describe('accès', () => {
  it('sans session : 401 partout', async () => {
    asUser(null);
    const list = await import('@/app/api/convert/route');
    const one = await import('@/app/api/convert/[id]/route');
    const work = await import('@/app/api/convert/work/route');
    const dl = await import('@/app/api/convert/[id]/download/route');
    const id = '11111111-1111-4111-8111-111111111111';
    expect((await list.GET(get('/api/convert'))).status).toBe(401);
    expect((await list.POST(post('/api/convert', body()))).status).toBe(401);
    expect((await one.GET(get('/api/convert/x'), ctx({ id }))).status).toBe(401);
    expect((await work.POST(post('/api/convert/work'))).status).toBe(401);
    expect((await dl.GET(get('/api/convert/x/download'), ctx({ id }))).status).toBe(401);
  });

  it('écriture depuis une autre origine : refusée (CSRF)', async () => {
    asUser(A);
    const route = await import('@/app/api/convert/route');
    const r = await route.POST(post('/api/convert', body(), { origin: 'https://pirate.example' }));
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe('forbidden_origin');
    expect((await route.POST(post('/api/convert', body(), { origin: BASE }))).status).toBe(201);
  }, 60_000);

  it('identifiant mal formé : 404, jamais une erreur SQL', async () => {
    asUser(A);
    const one = await import('@/app/api/convert/[id]/route');
    for (const id of ['x', '1; drop table conversions', '../../etc', '']) expect((await one.GET(get('/api/convert/x'), ctx({ id }))).status, id).toBe(404);
  });
});

describe('parcours complet via l’API', () => {
  it('créer → faire avancer la file → statut → télécharger (PDF), puis supprimer', async () => {
    asUser(B);
    const route = await import('@/app/api/convert/route');
    const one = await import('@/app/api/convert/[id]/route');
    const work = await import('@/app/api/convert/work/route');
    const dl = await import('@/app/api/convert/[id]/download/route');
    const created = await route.POST(post('/api/convert', body({ text: 'Document de test pour le parcours.', pen: 'gel' })));
    expect(created.status).toBe(201);
    const { id, pages } = (await created.json()) as { id: string; pages: number };
    expect(pages).toBe(1);
    expect((await (await one.GET(get('/api/convert/' + id), ctx({ id }))).json()).status).toBe('queued');
    expect((await dl.GET(get(`/api/convert/${id}/download`), ctx({ id }))).status).toBe(409);               // pas encore prêt
    const w = await (await work.POST(post('/api/convert/work'))).json();
    expect(w.worked).toBeGreaterThanOrEqual(1);
    const st = await (await one.GET(get('/api/convert/' + id), ctx({ id }))).json();
    expect(st).toMatchObject({ status: 'done', pages: 1, done: 1 });
    const pdf = await dl.GET(get(`/api/convert/${id}/download?format=pdf`), ctx({ id }));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get('content-type')).toBe('application/pdf');
    expect(pdf.headers.get('content-disposition')).toMatch(/attachment; filename="calamo-\d{4}-\d\d-\d\d\.pdf"/);
    expect(pdf.headers.get('cache-control')).toContain('no-store');
    expect(Buffer.from(await pdf.arrayBuffer()).subarray(0, 5).toString()).toBe('%PDF-');
    expect((await dl.GET(get(`/api/convert/${id}/download?format=exe`), ctx({ id }))).status).toBe(400);
    const png = await dl.GET(get(`/api/convert/${id}/download?format=png&page=1`), ctx({ id }));
    expect(png.status).toBe(200);
    expect((await route.GET(get('/api/convert'))).status).toBe(200);
    expect((await (await route.GET(get('/api/convert'))).json()).conversions.some((c: { id: string }) => c.id === id)).toBe(true);
    // un autre utilisateur ne voit rien
    asUser(A);
    expect((await one.GET(get('/api/convert/' + id), ctx({ id }))).status).toBe(404);
    expect((await dl.GET(get(`/api/convert/${id}/download`), ctx({ id }))).status).toBe(404);
    expect((await one.DELETE(new Request(BASE, { method: 'DELETE' }), ctx({ id }))).status).toBe(404);
    asUser(B);
    expect((await one.DELETE(new Request(BASE, { method: 'DELETE' }), ctx({ id }))).status).toBe(200);
    expect((await one.GET(get('/api/convert/' + id), ctx({ id }))).status).toBe(404);
  }, 120_000);

  it('erreurs métier : quota épuisé → 402, option hors offre → 403, corps invalide → 400', async () => {
    const u = await db.newUser('q@x.test');
    asUser(u);
    const route = await import('@/app/api/convert/route');
    const work = await import('@/app/api/convert/work/route');
    for (let i = 0; i < 3; i++) { expect((await route.POST(post('/api/convert', body()))).status).toBe(201); await work.POST(post('/api/convert/work')); }     // les 3 pages de bienvenue, rendues une à une
    const q = await route.POST(post('/api/convert', body()));
    expect(q.status).toBe(402);
    const refused = await q.json();
    expect(refused.error).toBe('quota_exceeded');
    expect(refused.details).toMatchObject({ window_kind: 'lifetime', used: 3, limit: 3, remaining: 0 });      // le client choisit le message « pages de bienvenue »
    const forbidden = await route.POST(post('/api/convert', body({ pen: 'fountain' })));
    expect(forbidden.status).toBe(403);
    expect((await forbidden.json()).violations[0].code).toBe('pen_locked');
    expect((await route.POST(post('/api/convert', { nimporte: 'quoi' }))).status).toBe(400);
    expect((await route.POST(new Request(BASE + '/api/convert', { method: 'POST', body: 'pas du json' }))).status).toBe(400);
  }, 60_000);
});

describe('cron', () => {
  it('sans le bon secret : 404 (la route n’existe pas pour les autres)', async () => {
    const cron = await import('@/app/api/internal/cron/route');
    expect((await cron.GET(get('/api/internal/cron'))).status).toBe(404);
    expect((await cron.GET(new Request(BASE, { headers: { authorization: 'Bearer faux' } }))).status).toBe(404);
    expect((await cron.GET(new Request(BASE, { headers: { authorization: `Bearer ${'c'.repeat(24)}` } }))).status).toBe(200);
  });

  it('applique la rétention : une conversion expirée perd ses fichiers PUIS passe en « expired »', async () => {
    asUser(B);
    const route = await import('@/app/api/convert/route');
    const work = await import('@/app/api/convert/work/route');
    const cron = await import('@/app/api/internal/cron/route');
    const { id } = (await (await route.POST(post('/api/convert', body({ text: 'À expirer.' })))).json()) as { id: string };
    await work.POST(post('/api/convert/work'));
    const files = async () => (await db.pool.query(`select storage_path from public.conversion_pages where conversion_id = $1`, [id])).rows[0].storage_path as string;
    const path1 = await files();
    const { fileStore } = await import('@/lib/storage');
    const store = fileStore(process.env.STORAGE_DIR!);
    expect(await store.get(path1)).not.toBeNull();
    await db.owner((c) => c.query(`update public.conversions set expires_at = now() - interval '1 day' where id = $1`, [id]));
    const r = await cron.GET(new Request(BASE, { headers: { authorization: `Bearer ${'c'.repeat(24)}` } }));
    expect((await r.json()).purged).toBeGreaterThanOrEqual(1);
    expect(await store.get(path1)).toBeNull();
    expect((await db.pool.query(`select status from public.conversions where id = $1`, [id])).rows[0].status).toBe('expired');
  }, 120_000);
});
