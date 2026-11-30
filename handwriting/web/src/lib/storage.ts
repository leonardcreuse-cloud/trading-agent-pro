import 'server-only';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';

/**
 * Stockage des pages rendues (JPEG). Chemin : <user_id>/<conversion_id>/<page>.jpg.
 * Production : Vercel Blob, store PRIVÉ (aucune URL publique ; le serveur relit les fichiers après avoir vérifié en base, sous RLS, que
 * la conversion appartient à l'utilisateur). Développement et tests : dossier local (STORAGE_DIR), JAMAIS en production.
 */
export interface PageStore {
  put(pathname: string, data: Uint8Array): Promise<void>;
  get(pathname: string): Promise<Uint8Array | null>;
  remove(pathnames: string[]): Promise<void>;
}

const SAFE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\/\d{1,4}\.jpg$/;
const assertSafe = (p: string) => { if (!SAFE.test(p)) throw new Error('chemin de stockage invalide'); };

export function fileStore(dir: string): PageStore {
  const full = (p: string) => { assertSafe(p); return path.join(dir, p); };
  return {
    async put(p, data) { const f = full(p); await mkdir(path.dirname(f), { recursive: true }); await writeFile(f, data); },
    async get(p) { try { return new Uint8Array(await readFile(full(p))); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null; throw e; } },
    async remove(ps) { for (const p of ps) await rm(full(p), { force: true }); },
  };
}

export function blobStore(): PageStore {
  return {
    async put(p, data) {
      assertSafe(p);
      const { put } = await import('@vercel/blob');
      await put(p, Buffer.from(data), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'image/jpeg' });
    },
    async get(p) {
      assertSafe(p);
      const { get } = await import('@vercel/blob');
      const r = await get(p, { access: 'private' });
      if (!r || !r.stream) return null;
      return new Uint8Array(await new Response(r.stream).arrayBuffer());
    },
    async remove(ps) {
      ps.forEach(assertSafe);
      const { del } = await import('@vercel/blob');
      if (ps.length) await del(ps);
    },
  };
}

let cached: PageStore | null = null;
/** Le bon stockage selon l'environnement. En production, l'absence de jeton Blob est une ERREUR (jamais de repli silencieux sur un dossier local). */
export function getStore(env: NodeJS.ProcessEnv = process.env): PageStore {
  if (cached) return cached;
  if (env.BLOB_READ_WRITE_TOKEN) cached = blobStore();
  else if (env.NODE_ENV !== 'production') cached = fileStore(env.STORAGE_DIR ?? path.join(process.cwd(), '.data', 'pages'));
  else throw new Error('Stockage non configuré (BLOB_READ_WRITE_TOKEN).');
  return cached;
}
