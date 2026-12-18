import 'server-only';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas, ImageData, loadImage } from '@napi-rs/canvas';
import type { Engine, LayoutDoc, RenderOptions } from './types';

/**
 * Adaptateur Node du moteur d'écriture.
 *
 * Le moteur est du JavaScript « navigateur » (modules UMD qui s'accrochent à `globalThis.HW`). Il tourne dans Node SANS
 * modification, avec un canvas natif (Skia) et quatre points d'accroche : OffscreenCanvas, ImageData, toBlob et
 * createImageBitmap (l'aller-retour JPEG des rendus scan/photo). Rendu vérifié identique au pixel près à celui de Chromium.
 */

const ENGINE_DIR = path.join(process.cwd(), 'engine');

interface Manifest {
  version: string;
  files: { name: string; sha256: string }[];
}

interface Loaded {
  engine: Engine;
  version: string;
}

let loaded: Loaded | null = null;

function readManifest(): Manifest {
  try {
    return JSON.parse(readFileSync(path.join(ENGINE_DIR, 'manifest.json'), 'utf8')) as Manifest;
  } catch {
    throw new Error("Moteur introuvable : exécutez `npm run sync-engine` (copie de ../js dans web/engine).");
  }
}

/** Version du moteur (empreinte du contenu) : stockée avec chaque conversion pour savoir avec quel code elle a été rendue. */
export function engineVersion(): string {
  return readManifest().version;
}

function installShims(): void {
  const g = globalThis as unknown as Record<string, unknown>;
  if (!g.ImageData) g.ImageData = ImageData;
  if (!g.OffscreenCanvas) {
    // `paper.makeCanvas` retombe sur OffscreenCanvas quand `document` n'existe pas : on évite ainsi de définir un `document`
    // global, qui ferait croire à d'autres bibliothèques qu'elles tournent dans un navigateur.
    g.OffscreenCanvas = class {
      constructor(w: number, h: number) {
        return createCanvas(w, h) as never;
      }
    };
  }
  if (!g.createImageBitmap) {
    g.createImageBitmap = async (blob: Blob) => loadImage(Buffer.from(await blob.arrayBuffer()));
  }
  const proto = Object.getPrototypeOf(createCanvas(1, 1)) as { toBlob?: unknown; encode: (f: string, q?: number) => Promise<Buffer> };
  if (!proto.toBlob) {
    proto.toBlob = function (this: typeof proto, cb: (b: Blob | null) => void, type = 'image/png', quality?: number) {
      const fmt = String(type).split('/')[1] ?? 'png';
      this.encode(fmt, quality == null ? undefined : Math.round(quality * 100)).then(
        (buf) => cb(new Blob([new Uint8Array(buf)], { type })),
        () => cb(null),
      );
    };
  }
}

/** Charge le moteur une seule fois par processus. */
export function loadEngine(): Loaded {
  if (loaded) return loaded;
  installShims();
  const manifest = readManifest();
  const g = globalThis as unknown as { HW?: unknown };
  g.HW = g.HW ?? {};
  const req = createRequire(path.join(ENGINE_DIR, 'manifest.json'));
  for (const f of manifest.files) req(path.join(ENGINE_DIR, f.name));
  loaded = { engine: g.HW as Engine, version: manifest.version };
  return loaded;
}

export interface RenderedPage {
  jpeg: Buffer;
  width: number;
  height: number;
}

/** Rend une page et l'encode en JPEG (maître stocké pour l'historique ; le PDF est assemblé à partir de ces JPEG). */
export async function renderPageToJpeg(doc: LayoutDoc, pageIdx: number, opts: RenderOptions, quality = 93): Promise<RenderedPage> {
  const { engine } = loadEngine();
  const cv = await engine.render.renderPage(doc, pageIdx, opts);
  const jpeg = await cv.encode('jpeg', quality);
  return { jpeg, width: cv.width, height: cv.height };
}

/** Rend une page et l'encode en PNG avec la résolution (pHYs) correspondante. */
export async function renderPageToPng(doc: LayoutDoc, pageIdx: number, opts: RenderOptions, dpi: number): Promise<Buffer> {
  const { engine } = loadEngine();
  const cv = await engine.render.renderPage(doc, pageIdx, opts);
  const png = await cv.encode('png');
  return Buffer.from(engine.pdf.pngWithDpi(new Uint8Array(png), dpi));
}
