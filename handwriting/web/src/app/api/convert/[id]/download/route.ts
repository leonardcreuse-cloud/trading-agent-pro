import { buildExport } from '@/lib/converter/service';
import { EXPORT_FORMATS } from '@/config/plans';
import { guard, json } from '@/lib/http';
import { getStore } from '@/lib/storage';

export const runtime = 'nodejs';
export const maxDuration = 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Export d'une conversion terminée : ?format=pdf|png|zip[&page=N pour png]. Propriété vérifiée sous RLS, format vérifié contre l'offre. */
export async function GET(req: Request, ctx: RouteContext<'/api/convert/[id]/download'>) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return json({ error: 'not_found' }, 404);
  const g = await guard(req, { rate: { key: 'download', limit: 60, window: 600 } });
  if (!g.ok) return g.res;
  const q = new URL(req.url).searchParams;
  const format = q.get('format') ?? 'pdf';
  if (!(EXPORT_FORMATS as readonly string[]).includes(format)) return json({ error: 'invalid_format' }, 400);
  const pageRaw = q.get('page');
  const page = pageRaw === null ? undefined : Number(pageRaw) - 1;               // l'interface parle en pages 1..N
  const r = await buildExport(g.userId, id, format as (typeof EXPORT_FORMATS)[number], getStore(), page);
  if (!r.ok) return json({ error: r.code }, r.status);
  return new Response(Buffer.from(r.data), {
    headers: { 'Content-Type': r.contentType, 'Content-Disposition': `attachment; filename="${r.filename}"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' },
  });
}
