import { getStatus, removeConversion } from '@/lib/converter/service';
import { guard, json } from '@/lib/http';
import { getStore } from '@/lib/storage';

export const runtime = 'nodejs';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, ctx: RouteContext<'/api/convert/[id]'>) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return json({ error: 'not_found' }, 404);
  const g = await guard(req);
  if (!g.ok) return g.res;
  const st = await getStatus(g.userId, id);
  return st ? json(st) : json({ error: 'not_found' }, 404);
}

export async function DELETE(req: Request, ctx: RouteContext<'/api/convert/[id]'>) {
  const { id } = await ctx.params;
  if (!UUID.test(id)) return json({ error: 'not_found' }, 404);
  const g = await guard(req, { write: true });
  if (!g.ok) return g.res;
  return (await removeConversion(g.userId, id, getStore())) ? json({ ok: true }) : json({ error: 'not_found' }, 404);
}
