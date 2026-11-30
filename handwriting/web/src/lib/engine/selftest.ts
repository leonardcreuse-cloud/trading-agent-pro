import 'server-only';
import { createHash } from 'node:crypto';
import { loadEngine } from './index';
import type { RenderOptions } from './types';

/**
 * Cas de référence du rendu serveur : même texte, mêmes réglages, même graine. Sert (1) aux tests « golden » de
 * non-régression du moteur et (2) à l'auto-test de déploiement (route protégée) qui prouve que le moteur et le canvas
 * natif fonctionnent dans la vraie fonction serverless.
 */
export const SELFTEST_TEXT = `La Révolution industrielle

La Révolution industrielle débute en Angleterre vers 1760. Elle transforme profondément l’économie, la société et les paysages : usines, chemins de fer et villes tentaculaires apparaissent en moins d’un siècle.

1. Les causes
- Une agriculture plus productive (« révolution agricole »)
- Des capitaux disponibles et du charbon en abondance
- Une population en forte croissance

2. Les conséquences
Le monde du travail change durablement : l’ouvrier quitte l’atelier pour l’usine, où les journées de douze heures sont fréquentes. Quelle place reste-t-il alors à la vie de famille ?

En conclusion, ce mouvement d’abord britannique gagne l’Europe au XIXe siècle. Il pose les bases de notre société moderne !`;

/** Texte annoté : surligneurs de plusieurs couleurs, souligné simple/double/ondulé, barré, entouré, encadré. */
export const MARKS_TEXT = `Les ==causes== de la Révolution

1. Les ==pink:grandes inventions== du XVIIIe siècle
- La ++machine à vapeur++ de Watt (1769)
- Le ++double:métier à tisser++ mécanique
- ++wavy:Le charbon++ devient l’énergie du siècle
- ~~Le canal~~ le chemin de fer ==green:remplace le canal==

En conclusion, ==blue:l’Angleterre== prend de l’avance, {{la France}} la suit et ==orange:l’Allemagne== rattrape son retard : [[à retenir]].`;

export const SELFTEST_CASES = {
  scan150: { mode: 'scan', marks: false, pen: 'ballpoint', ink: 'bleu', watermark: false },
  photo150: { mode: 'photo', marks: false, pen: 'ballpoint', ink: 'bleu', watermark: false },
  marks150: { mode: 'scan', marks: true, pen: 'ballpoint', ink: 'bleu', watermark: false },
  gel150: { mode: 'scan', marks: false, pen: 'gel', ink: 'bleu', watermark: false },
  felt150: { mode: 'scan', marks: false, pen: 'felt', ink: 'noir', watermark: false },
  fountain150: { mode: 'scan', marks: false, pen: 'fountain', ink: 'bleu', watermark: false },
  pencil150: { mode: 'scan', marks: false, pen: 'pencil', ink: 'noir', watermark: false },
  wm150: { mode: 'scan', marks: false, pen: 'ballpoint', ink: 'bleu', watermark: true },
} as const;

export type SelftestCase = keyof typeof SELFTEST_CASES;

export function selftestRenderOptions(c: SelftestCase): RenderOptions {
  return {
    pxPerMm: 150 / 25.4,
    inkColor: SELFTEST_CASES[c].ink,
    pen: SELFTEST_CASES[c].pen,
    watermark: SELFTEST_CASES[c].watermark,
    seed: 'golden-1',
    age: 0,
    mode: SELFTEST_CASES[c].mode,
    strength: 0.7,
    desk: 'wood',
    lid: 'white',
    showThrough: 0.4,
    manip: 0.3,
  };
}

export const THUMB_W = 200;
export const THUMB_H = 280;

export interface PixelDigest {
  sha256: string;
  width: number;
  height: number;
  /**
   * Vignette 200×280 en luminance (base64, 1 octet par case). Sert à une comparaison tolérante par PSNR quand l'empreinte
   * exacte diffère entre plateformes (version de Skia, architecture) : sensible à un déplacement de trait de quelques
   * dixièmes de degré, insensible à un bruit numérique de ±1 niveau.
   */
  thumb: string;
}

/** PSNR (dB) entre deux vignettes ; +∞ si identiques. */
export function thumbPsnr(a: string, b: string): number {
  const x = Buffer.from(a, 'base64'), y = Buffer.from(b, 'base64');
  if (x.length !== y.length) return 0;
  let mse = 0;
  for (let i = 0; i < x.length; i++) { const d = (x[i] ?? 0) - (y[i] ?? 0); mse += d * d; }
  mse /= x.length;
  return mse === 0 ? Infinity : 10 * Math.log10((255 * 255) / mse);
}

/** Mise en page du cas de référence (sans rendu) : sert à l'empreinte et aux tests qui inspectent la page. */
export function buildCaseDoc(c: SelftestCase) {
  const { engine } = loadEngine();
  const S = engine.styles.resolve('semi');
  const paper = engine.papers.PAPERS['seyes'];
  if (!paper) throw new Error('papier « seyes » introuvable');
  const withMarks = SELFTEST_CASES[c].marks;
  const doc = engine.layout.buildDocument(withMarks ? MARKS_TEXT : SELFTEST_TEXT, {
    paper, S, seed: 'golden-1', paragraphMode: 'both', keepBreaks: true, markdown: false, detectTitles: true,
    underlineTitles: true, titleAlign: 'left', pages: 'auto', pageNumbers: false, header: {}, cache: new Map(),
    ...(withMarks ? { marks: true } : {}),
  });
  if (!doc.integrity.ok) throw new Error('intégrité du texte rompue sur le cas de référence');
  return { engine, doc };
}

/** Rend la page 0 du cas de référence. */
export async function renderCaseCanvas(c: SelftestCase) {
  const { engine, doc } = buildCaseDoc(c);
  return engine.render.renderPage(doc, 0, selftestRenderOptions(c));
}

/** Rend la page 0 du cas de référence et en calcule l'empreinte (pixels bruts) et une vignette. */
export async function renderDigest(c: SelftestCase): Promise<PixelDigest> {
  const cv = await renderCaseCanvas(c);
  const { data } = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
  const sha256 = createHash('sha256').update(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)).digest('hex');
  const sum = new Float64Array(THUMB_W * THUMB_H), cnt = new Float64Array(THUMB_W * THUMB_H);
  for (let y = 0; y < cv.height; y++) {
    const gy = Math.min(THUMB_H - 1, Math.floor((y * THUMB_H) / cv.height));
    for (let x = 0; x < cv.width; x++) {
      const i = (y * cv.width + x) * 4;
      const k = gy * THUMB_W + Math.min(THUMB_W - 1, Math.floor((x * THUMB_W) / cv.width));
      sum[k] = (sum[k] ?? 0) + 0.299 * (data[i] ?? 0) + 0.587 * (data[i + 1] ?? 0) + 0.114 * (data[i + 2] ?? 0);
      cnt[k] = (cnt[k] ?? 0) + 1;
    }
  }
  const thumb = Buffer.from(Uint8Array.from(sum, (s, k) => Math.round(s / Math.max(1, cnt[k] ?? 1)))).toString('base64');
  return { sha256, width: cv.width, height: cv.height, thumb };
}
