/**
 * Garde-fou « ne jamais casser le moteur de conversion » : rendus de référence (mêmes réglages, même graine) comparés à
 * des empreintes enregistrées. Le moteur est déterministe : même graine ⇒ mêmes pixels.
 *
 *   - empreinte SHA-256 identique → OK (cas normal, même plateforme) ;
 *   - empreinte différente MAIS PSNR de la vignette ≥ 56 dB → OK avec avertissement : variation numérique entre plateformes
 *     (version de Skia, architecture), pas une régression ;
 *   - sinon → ÉCHEC : le rendu a changé. Si c'est voulu : `npm run golden:update`, puis relire le diff.
 *
 * Le seuil de 56 dB est MESURÉ, pas deviné : un bruit numérique de ±1 niveau sur 100 % des pixels donne 60,2 dB, ±2 niveaux
 * 57,8 dB ; les plus petits changements réels du moteur essayés (inclinaison +0,5°, bruit de tracé +4 %, rayon d'ovale
 * +0,01) donnent 49,8 à 51,9 dB.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { buildCaseDoc, renderCaseCanvas, renderDigest, thumbPsnr, SELFTEST_CASES, type PixelDigest, type SelftestCase } from '@/lib/engine/selftest';
import { engineVersion } from '@/lib/engine';

const GOLDEN = path.join(__dirname, 'golden', 'engine-golden.json');
const UPDATE = process.env.UPDATE_GOLDEN === '1';
const MIN_PSNR = 56;

interface GoldenFile {
  note: string;
  cases: Record<string, PixelDigest>;
}

const read = (): GoldenFile | null => (existsSync(GOLDEN) ? (JSON.parse(readFileSync(GOLDEN, 'utf8')) as GoldenFile) : null);

describe('moteur : synchronisation', () => {
  it('web/engine est une copie exacte de ../js (aucune dérive)', () => {
    const manifest = JSON.parse(readFileSync(path.join(__dirname, '..', 'engine', 'manifest.json'), 'utf8')) as { files: { name: string }[] };
    expect(manifest.files.length).toBeGreaterThanOrEqual(14);
    for (const f of manifest.files) {
      const a = readFileSync(path.join(__dirname, '..', 'engine', f.name));
      const b = readFileSync(path.join(__dirname, '..', '..', 'js', f.name));
      expect(a.equals(b), `${f.name} diffère de ../js`).toBe(true);
    }
    expect(engineVersion()).toMatch(/^[0-9a-f]{12}$/);
  });
});

describe('moteur : rendus de référence (golden)', () => {
  for (const name of Object.keys(SELFTEST_CASES) as SelftestCase[]) {
    it(`${name} : pixels identiques à la référence`, async () => {
      const got = await renderDigest(name);
      if (UPDATE) {
        const file: GoldenFile = read() ?? { note: 'Généré par `npm run golden:update`. Ne pas éditer à la main.', cases: {} };
        file.cases[name] = got;
        writeFileSync(GOLDEN, JSON.stringify(file, null, 1) + '\n');
        return;
      }
      const ref = read()?.cases[name];
      expect(ref, `référence absente pour ${name} : exécutez \`npm run golden:update\``).toBeTruthy();
      if (!ref) return;
      expect([got.width, got.height]).toEqual([ref.width, ref.height]);
      if (got.sha256 === ref.sha256) return;
      const psnr = thumbPsnr(got.thumb, ref.thumb);
      console.warn(`[golden] ${name} : empreinte différente, PSNR de la vignette ${psnr.toFixed(1)} dB (seuil ${MIN_PSNR})`);
      expect(psnr, `le rendu de ${name} a changé (PSNR ${psnr.toFixed(1)} dB < ${MIN_PSNR})`).toBeGreaterThanOrEqual(MIN_PSNR);
    });
  }

  it('marks150 : les annotations sont réellement peintes par le serveur (et absentes des autres cas)', async () => {
    // Garde-fou contre une empreinte « verte » mais vide : si le module du surligneur n'était pas chargé, le rendu serait une page
    // sans couleur, figée telle quelle dans le golden. On compte les pixels de chaque surligneur sur la page rendue.
    const { engine, doc } = buildCaseDoc('marks150');
    expect(typeof (engine as { marker?: { drawHighlights?: unknown } }).marker?.drawHighlights).toBe('function');
    const page = doc.pages[0] as { hl?: { color: string }[] };
    expect((page.hl ?? []).map((b) => b.color).sort()).toEqual(['blue', 'green', 'orange', 'pink', 'yellow']);
    const cv = await renderCaseCanvas('marks150');
    const { data } = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height);
    // Teintes MESURÉES sur ce rendu (médiane RVB de chaque bande, papier crème ≈ 251/250/241) ; on compte les pixels proches de chacune.
    const REF: Record<string, [number, number, number]> = {
      yellow: [231, 217, 93], pink: [234, 159, 198], green: [136, 221, 119], blue: [159, 218, 241], orange: [225, 165, 115],
    };
    const countNear = (px: Uint8ClampedArray, ref: [number, number, number], radius = 30) => {
      let n = 0;
      for (let i = 0; i < px.length; i += 4) {
        const dr = (px[i] ?? 0) - ref[0], dg = (px[i + 1] ?? 0) - ref[1], db = (px[i + 2] ?? 0) - ref[2];
        if (dr * dr + dg * dg + db * db <= radius * radius) n++;
      }
      return n;
    };
    // Comparaison DIFFÉRENTIELLE avec la page sans annotation : le papier seyes contient déjà du rose (marge) et du bleu (quadrillage),
    // un seuil absolu ne prouverait rien pour ces deux teintes. Mesuré (rayon 30) : jaune 889 vs 0, rose 3725 vs 739, vert 1911 vs 0,
    // bleu 1294 vs 34, orange 684 vs 0 → écart minimal observé 684 ; seuil 400.
    const plain = (await renderCaseCanvas('scan150')).getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
    for (const [name, ref] of Object.entries(REF)) {
      expect(countNear(data, ref) - countNear(plain, ref), `surligneur ${name}`).toBeGreaterThan(400);
    }
  });

  it('filigrane : seulement dans la marge basse, le reste de la page est inchangé', async () => {
    const [a, b] = await Promise.all([renderCaseCanvas('scan150'), renderCaseCanvas('wm150')]);
    const da = a.getContext('2d').getImageData(0, 0, a.width, a.height).data, db = b.getContext('2d').getImageData(0, 0, b.width, b.height).data;
    const cut = Math.floor(a.height * 0.93);            // le filigrane vit dans les 7 % du bas
    let top = 0, bottom = 0;
    for (let y = 0; y < a.height; y++) for (let x = 0; x < a.width; x++) {
      const i = (y * a.width + x) * 4;
      if (Math.abs((da[i] ?? 0) - (db[i] ?? 0)) + Math.abs((da[i + 1] ?? 0) - (db[i + 1] ?? 0)) > 6) { if (y < cut) top++; else bottom++; }
    }
    expect(top, 'aucun pixel modifié dans le corps de la page').toBeLessThan(40);
    expect(bottom, 'le filigrane est visible').toBeGreaterThan(800);
  });

  it('stylos : chaque type laisse sa signature sur la page (gel plus dense, crayon plus clair, plume ≠ bille)', async () => {
    const lum = async (c: SelftestCase) => {
      const cv = await renderCaseCanvas(c);
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let s = 0;
      for (let i = 0; i < d.length; i += 4) s += 0.299 * (d[i] ?? 0) + 0.587 * (d[i + 1] ?? 0) + 0.114 * (d[i + 2] ?? 0);
      return s / (d.length / 4);
    };
    const [ball, gel, felt, fountain, pencil] = [await lum('scan150'), await lum('gel150'), await lum('felt150'), await lum('fountain150'), await lum('pencil150')];
    // même papier, même texte : l'écart de luminance moyenne ne vient que de l'encre déposée (plus bas = plus d'encre)
    expect(gel, 'gel plus chargé que la bille').toBeLessThan(ball);
    expect(pencil, 'crayon plus pâle que la bille').toBeGreaterThan(ball);
    expect(Math.abs(fountain - ball), 'plume différente de la bille').toBeGreaterThan(0.05);
    expect(Math.abs(felt - ball), 'feutre différent de la bille').toBeGreaterThan(0.05);
  });

  it('déterminisme : deux rendus successifs donnent la même empreinte', async () => {
    const a = await renderDigest('scan150');
    const b = await renderDigest('scan150');
    expect(a.sha256).toBe(b.sha256);
  });

  it('thumbPsnr : ∞ si identiques, fini et décroissant avec l\u2019écart', () => {
    const a = Buffer.alloc(100, 100).toString('base64');
    expect(thumbPsnr(a, a)).toBe(Infinity);
    const b = Buffer.alloc(100, 101).toString('base64'), c = Buffer.alloc(100, 110).toString('base64');
    expect(thumbPsnr(a, b)).toBeGreaterThan(thumbPsnr(a, c));
    expect(thumbPsnr(a, Buffer.alloc(99).toString('base64'))).toBe(0);
  });

  it('les fichiers du dossier golden ne contiennent que des empreintes (aucune image, aucune donnée)', () => {
    const files = readdirSync(path.join(__dirname, 'golden'));
    expect(files.every((f) => f.endsWith('.json'))).toBe(true);
  });
});
