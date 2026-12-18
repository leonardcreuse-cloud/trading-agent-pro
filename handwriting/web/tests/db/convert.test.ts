// Conversions côté serveur, de bout en bout : vraie base Postgres, VRAI moteur de rendu (canvas natif), stockage dans un dossier temporaire.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createTestDb, type TestDb } from './harness';
import type { ConvertRequest } from '@/lib/converter/policy';

let db: TestDb;
let svc: typeof import('@/lib/converter/service');
let lib: typeof import('@/lib/db');
let store: import('@/lib/storage').PageStore;
let dir: string;
let FREE: string, PRO: string, STARTER: string;

const req = (o: Partial<ConvertRequest> = {}): ConvertRequest => ({
  text: 'Un court texte à convertir.', style: 'semi', paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', dpi: 100, marks: true, markdown: false, settings: {}, ...o,
});
const long = (n: number) => Array.from({ length: n }, (_, i) => `Paragraphe ${i + 1} : ` + 'le texte se répète pour remplir la page. '.repeat(14)).join('\n\n');
const drain = async (max = 60) => { let n = 0; for (let i = 0; i < max; i++) { const r = await svc.workOnce(store); if (!r.worked) break; n++; } return n; };
const used = async (u: string) => (await db.pool.query(`select coalesce(sum(used), 0)::int as n from public.usage_tracking where user_id = $1`, [u])).rows[0].n as number;

beforeAll(async () => {
  db = await createTestDb();
  FREE = await db.newUser('free@x.test'); PRO = await db.newUser('pro@x.test'); STARTER = await db.newUser('starter@x.test');
  await db.subscribe(PRO, 'pro'); await db.subscribe(STARTER, 'starter');
  process.env.DATABASE_URL = db.url();
  dir = mkdtempSync(path.join(os.tmpdir(), 'pages-'));
  const st = await import('@/lib/storage');
  store = st.fileStore(dir);
  lib = await import('@/lib/db');
  svc = await import('@/lib/converter/service');
}, 120_000);
afterAll(async () => { await lib?.closeDb(); await db.destroy(); });

describe('création : droits, pagination, quota', () => {
  it('une demande valide consomme exactement ses pages et ne conserve le texte que le temps du rendu', async () => {
    const r = await svc.createConversion(FREE, req());
    expect(r).toMatchObject({ ok: true, pages: 1, plan: 'free' });
    if (!r.ok) return;
    expect(await used(FREE)).toBe(1);
    expect((await db.pool.query(`select count(*)::int as n from public.conversion_texts where conversion_id = $1`, [r.id])).rows[0].n).toBe(1);
    expect(await drain()).toBe(1);
    const st = await svc.getStatus(FREE, r.id);
    expect(st).toMatchObject({ status: 'done', pages: 1, done: 1 });
    expect((await db.pool.query(`select count(*)::int as n from public.conversion_texts where conversion_id = $1`, [r.id])).rows[0].n).toBe(0);   // texte supprimé à la fin
  }, 120_000);

  it('la graine de l\u2019aperçu est conservée (l\u2019export est exactement ce qui a été validé à l\u2019écran) ; sinon une graine aléatoire est tirée', async () => {
    const u = await db.newUser('seed@x.test');
    const a = await svc.createConversion(u, req({ seed: 'abc123xyz' } as Partial<ConvertRequest>));
    if (!a.ok) throw new Error('création');
    expect((await db.pool.query(`select seed from public.conversions where id = $1`, [a.id])).rows[0].seed).toBe('abc123xyz');
    const b = await svc.createConversion(u, req());
    if (!b.ok) throw new Error('création');
    expect((await db.pool.query(`select seed from public.conversions where id = $1`, [b.id])).rows[0].seed).toMatch(/^[0-9a-f]{16}$/);
    expect(await svc.createConversion(u, { ...req(), seed: '../../x' })).toMatchObject({ ok: false, status: 400 });
    await drain();
  }, 120_000);

  it('une option hors offre est refusée AVANT toute consommation de quota', async () => {
    const before = await used(FREE);
    const r = await svc.createConversion(FREE, req({ pen: 'fountain', mode: 'photo', style: 'elegante' }));
    expect(r).toMatchObject({ ok: false, status: 403, code: 'not_in_plan' });
    const codes = !r.ok ? (r.violations ?? []).map((v) => v.code).sort() : [];
    expect(codes).toEqual(['mode_locked', 'pen_locked', 'style_locked']);
    expect(await used(FREE)).toBe(before);
    expect((await svc.createConversion(FREE, { n: 'importe quoi' })).ok).toBe(false);
  });

  it('une annotation hors offre dans le texte est refusée (vérifiée sur le texte réel, côté serveur)', async () => {
    const r = await svc.createConversion(FREE, req({ text: 'Un mot ++souligné++.' }));
    expect(r).toMatchObject({ ok: false, status: 403 });
  });

  it('pages de bienvenue : 3 pages pour FREE, une seule fois ; au-delà, 402 et rien n’est consommé ni créé', async () => {
    const u = await db.newUser('quota@x.test');
    for (let i = 0; i < 3; i++) { expect((await svc.createConversion(u, req())).ok).toBe(true); await drain(); }     // rendues une à une : au plus 3 conversions actives à la fois
    const n0 = (await db.pool.query(`select count(*)::int as n from public.conversions where user_id = $1`, [u])).rows[0].n;
    const fourth = await svc.createConversion(u, req());
    expect(fourth).toMatchObject({ ok: false, status: 402, code: 'quota_exceeded', details: { window_kind: 'lifetime', used: 3, limit: 3, remaining: 0 } });
    expect(await used(u)).toBe(3);
    expect((await db.pool.query(`select count(*)::int as n from public.conversions where user_id = $1`, [u])).rows[0].n).toBe(n0);
  });

  it('plafond de pages par document de l’offre : FREE 3 pages max', async () => {
    const u = await db.newUser('doc@x.test');
    const r = await svc.createConversion(u, req({ text: long(12) }));
    expect(r).toMatchObject({ ok: false, status: 403, code: 'document_too_long' });
    expect(await used(u)).toBe(0);
  });

  it('PRO : un document de plusieurs pages consomme autant de pages que rendues', async () => {
    const before = await used(PRO);
    const r = await svc.createConversion(PRO, req({ text: long(8), paper: 'seyes', pen: 'gel' }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.pages).toBeGreaterThanOrEqual(2);
    expect(await used(PRO)).toBe(before + r.pages);
    await drain();                                          // la file est partagée : d'autres conversions de ce fichier peuvent s'y trouver
    expect(await svc.getStatus(PRO, r.id)).toMatchObject({ status: 'done', pages: r.pages, done: r.pages });
  }, 240_000);
});

describe('rendu, échec et remboursement', () => {
  it('un rendu qui échoue est retenté puis REMBOURSÉ ; aucune page n’est facturée pour rien', async () => {
    const u = await db.newUser('fail@x.test');
    const r = await svc.createConversion(u, req());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await used(u)).toBe(1);
    await db.owner((c) => c.query(`delete from public.conversion_texts where conversion_id = $1`, [r.id]));   // le rendu ne pourra pas lire le texte
    await drain();
    expect(await svc.getStatus(u, r.id)).toMatchObject({ status: 'failed', error: 'text_missing' });
    expect(await used(u)).toBe(0);
  }, 120_000);

  it('la pagination est recalculée au rendu : si elle diffère de celle facturée, échec et remboursement', async () => {
    const u = await db.newUser('pagin@x.test');
    const r = await svc.createConversion(u, req());
    if (!r.ok) throw new Error('création');
    await db.owner((c) => c.query(`update public.conversion_texts set body = $2 where conversion_id = $1`, [r.id, long(6)]));
    await drain();
    expect(await svc.getStatus(u, r.id)).toMatchObject({ status: 'failed', error: 'pagination_changed' });
    expect(await used(u)).toBe(0);
  }, 120_000);

  it('le filigrane est décidé par l\u2019offre au moment de la demande : oui pour FREE, non pour les offres payantes', async () => {
    const mark = async (u: string) => {
      const r = await svc.createConversion(u, req({ text: 'Filigrane ' + u.slice(0, 4) }));
      if (!r.ok) throw new Error('création');
      return (await db.pool.query(`select (params ->> 'watermark')::boolean as w from public.conversions where id = $1`, [r.id])).rows[0].w as boolean;
    };
    const f = await db.newUser('wm@x.test');
    expect(await mark(f)).toBe(true);
    expect(await mark(PRO)).toBe(false);
    expect(await mark(STARTER)).toBe(false);
    await drain();
  }, 120_000);

  it('file vide : rien à faire', async () => { expect(await svc.workOnce(store)).toEqual({ worked: false }); });
});

describe('mise en page : formats, marges, alignement, en-tête', () => {
  it('A5 : refusé en FREE (sans rien consommer), accepté en STARTER ; PDF aux dimensions A5 ; l\u2019aperçu et le rendu serveur donnent le même nombre de pages', async () => {
    const u = await db.newUser('a5free@x.test');
    const before = await used(u);
    expect(await svc.createConversion(u, { ...req(), format: 'a5' })).toMatchObject({ ok: false, status: 403, code: 'not_in_plan' });
    expect(await used(u)).toBe(before);
    const a5 = await svc.createConversion(STARTER, { ...req({ text: 'Une page A5. '.repeat(8), dpi: 100 }), format: 'a5', margins: 'narrow', align: 'center', pageNumbers: true });
    const a4 = await svc.createConversion(STARTER, { ...req({ text: 'Une page A4. '.repeat(8), dpi: 100 }) });
    if (!a5.ok || !a4.ok) throw new Error('création');
    await drain();
    const pdf = await svc.buildExport(STARTER, a5.id, 'pdf', store);
    const pdf4 = await svc.buildExport(STARTER, a4.id, 'pdf', store);
    if (!pdf.ok || !pdf4.ok) throw new Error('export');
    const box = (d: Uint8Array) => /\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/.exec(Buffer.from(d).toString('latin1'))!.slice(1).map(Number);
    const [w5, h5] = box(pdf.data), [w4, h4] = box(pdf4.data);
    expect([Math.round(w5!), Math.round(h5!)]).toEqual([Math.round(148 * 72 / 25.4), Math.round(210 * 72 / 25.4)]);
    expect([Math.round(w4!), Math.round(h4!)]).toEqual([595, 842]);
    expect(svc.pageSizePt(undefined)).toEqual(svc.pageSizePt('a4'));
    expect(Math.round(svc.pageSizePt('letter').w)).toBe(612);
  }, 300_000);

  it('imperfections : refusées en FREE avant tout quota, acceptées en STARTER jusqu\u2019au niveau 2, rendu intègre', async () => {
    const u = await db.newUser('imp@x.test');
    const before = await used(u);
    expect(await svc.createConversion(u, { ...req(), imperfections: 1 })).toMatchObject({ ok: false, status: 403, code: 'not_in_plan' });
    expect(await used(u)).toBe(before);
    expect(await svc.createConversion(STARTER, { ...req({ dpi: 100 }), imperfections: 3 })).toMatchObject({ ok: false, status: 403 });
    const r = await svc.createConversion(STARTER, { ...req({ text: 'Il y avait autrefois dans la maison un petit jardin entouré de grands arbres fruitiers. '.repeat(6), dpi: 100 }), imperfections: 2 });
    expect(r.ok).toBe(true);
    await drain();
    if (r.ok) expect(await svc.getStatus(STARTER, r.id)).toMatchObject({ status: 'done' });
  }, 300_000);

  it('en-tête de copie d\u2019examen : accepté avec la feuille d\u2019examen, valeurs trop longues refusées', async () => {
    const r = await svc.createConversion(STARTER, { ...req({ paper: 'exam', text: 'Réponse.', dpi: 100 }), header: { nom: 'Dupont', prenom: 'Marie' } });
    expect(r.ok).toBe(true);
    await drain();
    expect(await svc.createConversion(STARTER, { ...req({ paper: 'exam' }), header: { nom: 'x'.repeat(61) } })).toMatchObject({ ok: false, status: 400 });
  }, 300_000);
});


describe('exports', () => {
  let proConv: string; let freeConv: string; let starterConv: string;
  beforeAll(async () => {
    const a = await svc.createConversion(PRO, req({ text: long(26), paper: 'grid', mode: 'photo', dpi: 100 }));
    const b = await svc.createConversion(STARTER, req({ text: 'Starter.', dpi: 100 }));
    const u = await db.newUser('exp@x.test'); const c = await svc.createConversion(u, req());
    if (!a.ok || !b.ok || !c.ok) throw new Error('création');
    if (a.pages < 3) throw new Error('le document d\u2019essai doit faire au moins 3 pages (' + a.pages + ')');
    proConv = a.id; starterConv = b.id; freeConv = c.id; FREE_EXP = u;
    await drain();
  }, 300_000);
  let FREE_EXP = '';

  it('PDF : un vrai PDF avec une page par page rendue', async () => {
    const r = await svc.buildExport(PRO, proConv, 'pdf', store);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const head = Buffer.from(r.data.slice(0, 5)).toString('latin1');
    const text = Buffer.from(r.data).toString('latin1');
    const pages = (await svc.getStatus(PRO, proConv))!.pages;
    expect(head).toBe('%PDF-');
    expect(text).toContain('%%EOF');
    expect((text.match(/\/Type \/Page /g) ?? []).length).toBe(pages);
    expect(r.contentType).toBe('application/pdf');
  });

  it('PNG : une page, signature PNG, résolution (pHYs) conforme ; ZIP : toutes les pages', async () => {
    const png = await svc.buildExport(PRO, proConv, 'png', store, 1);
    expect(png.ok).toBe(true);
    if (png.ok) { expect(Buffer.from(png.data.slice(1, 4)).toString()).toBe('PNG'); expect(Buffer.from(png.data).includes(Buffer.from('pHYs'))).toBe(true); }
    expect(await svc.buildExport(PRO, proConv, 'png', store)).toMatchObject({ ok: false, code: 'page_required' });         // plusieurs pages : il faut choisir
    expect(await svc.buildExport(PRO, proConv, 'png', store, 99)).toMatchObject({ ok: false, code: 'page_required' });
    const zip = await svc.buildExport(PRO, proConv, 'zip', store);
    expect(zip.ok).toBe(true);
    if (zip.ok) { expect(Buffer.from(zip.data.slice(0, 2)).toString()).toBe('PK'); expect((Buffer.from(zip.data).toString('latin1').match(/page-\d\d\.png/g) ?? []).length).toBeGreaterThanOrEqual(3); }
  }, 120_000);

  it('formats soumis à l’offre : FREE PDF seulement, STARTER PDF + PNG sans ZIP, PRO tout', async () => {
    expect((await svc.buildExport(FREE_EXP, freeConv, 'pdf', store)).ok).toBe(true);
    expect(await svc.buildExport(FREE_EXP, freeConv, 'png', store)).toMatchObject({ ok: false, status: 403, code: 'format_not_in_plan' });
    expect((await svc.buildExport(STARTER, starterConv, 'png', store)).ok).toBe(true);
    expect(await svc.buildExport(STARTER, starterConv, 'zip', store)).toMatchObject({ ok: false, status: 403, code: 'format_not_in_plan' });
  });

  it('isolation : la conversion d’autrui est introuvable (statut, export, suppression)', async () => {
    expect(await svc.getStatus(FREE, proConv)).toBeNull();
    expect(await svc.buildExport(FREE, proConv, 'pdf', store)).toMatchObject({ ok: false, status: 404 });
    expect(await svc.removeConversion(FREE, proConv, store)).toBe(false);
    expect((await svc.listConversions(FREE)).every((c) => c.id !== proConv)).toBe(true);
    expect(await svc.getStatus(PRO, proConv)).not.toBeNull();
  });

  it('suppression par le propriétaire : fichiers puis ligne ; le quota consommé n’est pas rendu', async () => {
    const before = await used(PRO);
    const files = () => readdirSync(path.join(dir, PRO, proConv)).length;
    expect(files()).toBeGreaterThanOrEqual(3);
    expect(await svc.removeConversion(PRO, proConv, store)).toBe(true);
    expect(await svc.getStatus(PRO, proConv)).toBeNull();
    let left = 0;
    try { left = files(); } catch { /* dossier absent */ }
    expect(left).toBe(0);                                                                   // plus aucun fichier
    expect(await used(PRO)).toBe(before);
  });

  it('une conversion non terminée ne s’exporte pas (409)', async () => {
    const u = await db.newUser('nr@x.test');
    const r = await svc.createConversion(u, req());
    if (!r.ok) throw new Error('création');
    expect(await svc.buildExport(u, r.id, 'pdf', store)).toMatchObject({ ok: false, status: 409, code: 'not_ready' });
    await drain();
  }, 120_000);
});

describe('stockage', () => {
  it('refuse tout chemin hors du format <uuid>/<uuid>/<n>.jpg (aucune traversée de dossier)', async () => {
    for (const bad of ['../etc/passwd', '/abs/path.jpg', 'a/b/c.jpg', `${'1'.repeat(36)}/${'2'.repeat(36)}/../../x.jpg`, `${'1'.repeat(36)}/${'2'.repeat(36)}/0.png`]) {
      await expect(store.put(bad, new Uint8Array([1])), bad).rejects.toThrow('chemin de stockage invalide');
      await expect(store.get(bad), bad).rejects.toThrow('chemin de stockage invalide');
    }
  });
});
