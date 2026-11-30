import 'server-only';
import { randomBytes, randomUUID } from 'node:crypto';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { getPlan, type ExportFormat } from '@/config/plans';
import { withService, withUser } from '@/lib/db';
import { engineVersion, loadEngine, renderPageToJpeg } from '@/lib/engine';
import type { LayoutConfig, LayoutDoc, RenderOptions } from '@/lib/engine/types';
import type { PageStore } from '@/lib/storage';
import { checkRequest, type ConvertRequest, type Violation } from './policy';
import { BRAND } from '@/config/brand';

/**
 * Conversions côté serveur : le serveur ne fait JAMAIS confiance au navigateur. Il revalide la demande contre l'offre RÉELLE de l'utilisateur,
 * recalcule la pagination, consomme le quota (atomique, idempotent) AVANT de rendre, rend page par page via la file en base, et rembourse
 * automatiquement en cas d'échec. Le texte n'est gardé que le temps du rendu.
 */

export type CreateResult =
  | { ok: true; id: string; pages: number; plan: string }
  | { ok: false; status: 400 | 402 | 403 | 409 | 422 | 429 | 500; code: string; violations?: Violation[]; details?: Record<string, unknown> };

interface StoredParams { style: string; paper: string; pen: string; ink: string; mode: 'scan' | 'photo'; dpi: number; marks: boolean; markdown: boolean; settings: ConvertRequest['settings']; watermark: boolean; format?: string; margins?: string; align?: string; pageNumbers?: boolean; header?: Record<string, string>; imperfections?: number; scene?: string; photoStrength?: number; photoManip?: number }

function layoutConfig(engine: ReturnType<typeof loadEngine>['engine'], p: StoredParams, seed: string): LayoutConfig {
  const paper = engine.papers.PAPERS[p.paper];
  if (!paper) throw new Error('papier inconnu');
  return {
    paper: engine.papers.withFormat(paper, p.format, p.margins), S: engine.styles.resolve(p.style, p.settings), seed, paragraphMode: 'both', keepBreaks: true, markdown: p.markdown, detectTitles: true,
    underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: !!p.pageNumbers, header: p.header ?? {}, cache: new Map(), marks: p.marks, math: true, tables: true,
    align: p.align === 'center' || p.align === 'right' ? p.align : 'left', imperfections: p.imperfections ?? 0,
  };
}

function renderOptions(p: StoredParams, seed: string): RenderOptions {
  return {
    pxPerMm: p.dpi / 25.4, inkColor: p.ink as RenderOptions['inkColor'], pen: p.pen as RenderOptions['pen'], seed, age: 0, mode: p.mode, strength: p.photoStrength ?? 0.7,
    desk: p.scene === 'white' || p.scene === 'dark' ? p.scene : 'wood', lid: 'white', showThrough: 0.4, manip: p.photoManip ?? 0.3, watermark: p.watermark ? BRAND.watermark : false,
  };
}

export async function createConversion(userId: string, input: unknown): Promise<CreateResult> {
  const { engine } = loadEngine();
  const ent = await withService(async (c) => (await c.query('select (public.current_entitlement($1)).*', [userId])).rows[0] as { plan_id: string; max_pages_per_document: number });
  const plan = getPlan(ent.plan_id);
  if (!plan) return { ok: false, status: 500, code: 'plan_unknown' };
  const checked = checkRequest(plan.id, input, { engineStyleIds: engine.styles.STYLES.map((s) => s.id), listMarks: (t, o) => engine.layout.listMarks(t, o) });
  if (!checked.ok) {
    const invalid = checked.violations.some((v) => v.code === 'invalid');
    return { ok: false, status: invalid ? 400 : 403, code: invalid ? 'invalid' : 'not_in_plan', violations: checked.violations };
  }
  const r = checked.request;
  const params: StoredParams = { style: r.style, paper: r.paper, pen: r.pen, ink: r.ink, mode: r.mode, dpi: r.dpi, marks: r.marks, markdown: r.markdown, settings: r.settings, watermark: plan.features.watermark,
    format: r.format, margins: r.margins, align: r.align, pageNumbers: r.pageNumbers, header: r.header, imperfections: r.imperfections, scene: r.scene, photoStrength: r.photoStrength, photoManip: r.photoManip };
  const seed = r.seed ?? randomBytes(8).toString('hex');
  let doc: LayoutDoc;
  try { doc = engine.layout.buildDocument(r.text, layoutConfig(engine, params, seed)); } catch { return { ok: false, status: 422, code: 'layout_failed' }; }
  if (!doc.integrity.ok) return { ok: false, status: 500, code: 'integrity' };          // jamais de page qui ne contient pas tout le texte
  const pages = doc.pages.length;
  const id = randomUUID();
  const title = (r.text.split('\n').find((l) => l.trim()) ?? '').replace(/[=+~{}[\]]{2}/g, '').trim().slice(0, 120) || null;
  const res = await withService(async (c) => {
    const out = (await c.query('select public.begin_conversion($1, $2, $3, $4::jsonb, $5, $6, $7, $8) as r', [userId, id, title, JSON.stringify(params), pages, seed, engineVersion(), r.text.length])).rows[0]!.r as Record<string, unknown>;
    if (out.ok) await c.query('insert into public.conversion_texts (conversion_id, body) values ($1, $2)', [id, r.text]);   // même transaction : tout ou rien
    return out;
  });
  if (res.ok) return { ok: true, id, pages, plan: plan.id };
  switch (res.reason) {
    case 'quota_exceeded': return { ok: false, status: 402, code: 'quota_exceeded', details: res };
    case 'document_too_long': return { ok: false, status: 403, code: 'document_too_long', details: res };
    case 'too_many_active': return { ok: false, status: 429, code: 'too_many_active', details: res };
    default: return { ok: false, status: 400, code: String(res.reason ?? 'invalid') };
  }
}

export type WorkResult = { worked: false } | { worked: true; conversionId: string; page: number; ok: boolean; done?: boolean };

/** Traite UNE page de la file (la plus prioritaire). Appelable en parallèle par n'importe quel nombre d'invocations. */
export async function workOnce(store: PageStore): Promise<WorkResult> {
  const claim = await withService(async (c) => (await c.query('select public.claim_render_task() as t')).rows[0]!.t as null | { conversion_id: string; idx: number; user_id: string; pages: number; params: StoredParams; seed: string });
  if (!claim) return { worked: false };
  const fail = async (why: string): Promise<WorkResult> => {
    await withService((c) => c.query('select public.fail_render_task($1, $2, $3)', [claim.conversion_id, claim.idx, why.slice(0, 80)]));
    return { worked: true, conversionId: claim.conversion_id, page: claim.idx, ok: false };
  };
  try {
    const { engine } = loadEngine();
    const text = await withService(async (c) => (await c.query('select body from public.conversion_texts where conversion_id = $1', [claim.conversion_id])).rows[0]?.body as string | undefined);
    if (!text) return await fail('text_missing');
    const doc = engine.layout.buildDocument(text, layoutConfig(engine, claim.params, claim.seed));
    if (!doc.integrity.ok) return await fail('integrity');
    if (doc.pages.length !== claim.pages) return await fail('pagination_changed');       // le moteur a changé entre la demande et le rendu : on rembourse
    const page = await renderPageToJpeg(doc, claim.idx, renderOptions(claim.params, claim.seed));
    const path = `${claim.user_id}/${claim.conversion_id}/${claim.idx}.jpg`;
    await store.put(path, page.jpeg);
    const r = await withService(async (c) => (await c.query('select public.complete_render_task($1, $2, $3, $4, $5, $6) as r', [claim.conversion_id, claim.idx, path, page.width, page.height, page.jpeg.length])).rows[0]!.r as { ok: boolean; conversion_done?: boolean });
    return { worked: true, conversionId: claim.conversion_id, page: claim.idx, ok: r.ok, done: !!r.conversion_done };
  } catch (e) {
    return fail(e instanceof Error ? e.message : 'render_error');
  }
}

export interface Status { id: string; status: string; pages: number; done: number; title: string | null; error: string | null; createdAt: string; expiresAt: string }

const STATUS_SQL = `select c.id, c.status, c.pages, c.title, c.error_code, c.created_at, c.expires_at,
  (select count(*)::int from public.conversion_pages p where p.conversion_id = c.id and p.status = 'done') as done
  from public.conversions c`;
const toStatus = (r: Record<string, unknown>): Status => ({ id: r.id as string, status: r.status as string, pages: r.pages as number, done: r.done as number, title: r.title as string | null, error: r.error_code as string | null, createdAt: String(r.created_at), expiresAt: String(r.expires_at) });

/** État d'une conversion — LU SOUS RLS : une conversion d'autrui est simplement introuvable. */
export async function getStatus(userId: string, id: string): Promise<Status | null> {
  const row = await withUser(userId, async (c) => (await c.query(`${STATUS_SQL} where c.id = $1`, [id])).rows[0]);
  return row ? toStatus(row) : null;
}

export async function listConversions(userId: string, limit = 50): Promise<Status[]> {
  const rows = await withUser(userId, async (c) => (await c.query(`${STATUS_SQL} order by c.created_at desc limit $1`, [Math.min(Math.max(1, limit), 100)])).rows);
  return rows.map(toStatus);
}

/** Dimensions de page (points PDF) d'un format ; A4 par défaut (conversions enregistrées avant l'existence des formats). */
export function pageSizePt(format: string | undefined): { w: number; h: number } {
  const mm = format === 'a5' ? [148, 210] : format === 'letter' ? [215.9, 279.4] : [210, 297];
  return { w: (mm[0]! * 72) / 25.4, h: (mm[1]! * 72) / 25.4 };
}

async function jpegToPng(jpeg: Uint8Array): Promise<Uint8Array> {
  const img = await loadImage(Buffer.from(jpeg));
  const cv = createCanvas(img.width, img.height);
  cv.getContext('2d').drawImage(img, 0, 0);
  return new Uint8Array(await cv.encode('png'));
}

export type ExportResult = { ok: true; data: Uint8Array; contentType: string; filename: string } | { ok: false; status: 403 | 404 | 409 | 500; code: string };

/** Assemble un export à partir des pages stockées (aucun nouveau rendu, aucun quota). Format soumis aux droits de l'offre ACTUELLE. */
export async function buildExport(userId: string, id: string, format: ExportFormat, store: PageStore, page?: number): Promise<ExportResult> {
  const found = await withUser(userId, async (c) => {
    const conv = (await c.query('select id, status, pages, params from public.conversions where id = $1', [id])).rows[0] as undefined | { status: string; pages: number; params: StoredParams };
    if (!conv) return null;
    const pages = (await c.query('select idx, storage_path, width, height from public.conversion_pages where conversion_id = $1 order by idx', [id])).rows as { idx: number; storage_path: string | null; width: number; height: number }[];
    return { conv, pages };
  });
  if (!found) return { ok: false, status: 404, code: 'not_found' };
  if (found.conv.status !== 'done') return { ok: false, status: 409, code: 'not_ready' };
  const plan = getPlan((await withService(async (c) => (await c.query('select (public.current_entitlement($1)).plan_id as p', [userId])).rows[0]!.p as string)));
  if (!plan || !plan.features.formats.includes(format)) return { ok: false, status: 403, code: 'format_not_in_plan' };

  const jpegs: { jpeg: Uint8Array; w: number; h: number }[] = [];
  for (const p of found.pages) {
    const jpeg = p.storage_path ? await store.get(p.storage_path) : null;
    if (!jpeg) return { ok: false, status: 500, code: 'page_missing' };
    jpegs.push({ jpeg, w: p.width, h: p.height });
  }
  const { engine } = loadEngine();
  const stamp = new Date().toISOString().slice(0, 10);
  if (format === 'pdf') {
    const { w: W_PT, h: A4H } = pageSizePt(found.conv.params.format);
    const pdfPages = jpegs.map((p) => {
      const imgH = (W_PT * p.h) / p.w;
      return found.conv.params.mode === 'scan'
        ? { jpeg: p.jpeg, w: p.w, h: p.h, wPt: W_PT, hPt: A4H, imgW: W_PT, imgH, x: 0, y: (A4H - imgH) / 2, bg: [255, 255, 255] as [number, number, number] }
        : { jpeg: p.jpeg, w: p.w, h: p.h, wPt: W_PT, hPt: imgH };
    });
    return { ok: true, data: engine.pdf.buildPdf(pdfPages, { title: 'Document manuscrit' }), contentType: 'application/pdf', filename: `${BRAND.slug}-${stamp}.pdf` };
  }
  if (format === 'png') {
    // PNG = UNE page à la fois (le ZIP regroupe toutes les pages) : jamais une page silencieusement omise
    const idx = page ?? (jpegs.length === 1 ? 0 : -1);
    if (!Number.isInteger(idx) || idx < 0 || idx >= jpegs.length) return { ok: false, status: 403, code: 'page_required' };
    const png = engine.pdf.pngWithDpi(await jpegToPng(jpegs[idx]!.jpeg), found.conv.params.dpi);
    return { ok: true, data: png, contentType: 'image/png', filename: `${BRAND.slug}-${stamp}-page-${String(idx + 1).padStart(2, '0')}.png` };
  }
  const pngs: Uint8Array[] = [];
  for (const p of jpegs) pngs.push(engine.pdf.pngWithDpi(await jpegToPng(p.jpeg), found.conv.params.dpi));
  const files = pngs.map((data, i) => ({ name: `page-${String(i + 1).padStart(2, '0')}.png`, data }));
  return { ok: true, data: engine.pdf.buildZip(files), contentType: 'application/zip', filename: `${BRAND.slug}-${stamp}.zip` };
}

/** Suppression volontaire d'une conversion par son propriétaire : fichiers d'abord, ligne ensuite (jamais de fichier orphelin). Le quota n'est pas rendu. */
export async function removeConversion(userId: string, id: string, store: PageStore): Promise<boolean> {
  const st = await getStatus(userId, id);
  if (!st) return false;
  const paths = await withService(async (c) => (await c.query('select storage_path from public.conversion_pages where conversion_id = $1 and storage_path is not null', [id])).rows.map((r) => r.storage_path as string));
  await store.remove(paths);
  await withService((c) => c.query('delete from public.conversions where id = $1 and user_id = $2', [id, userId]));
  return true;
}
