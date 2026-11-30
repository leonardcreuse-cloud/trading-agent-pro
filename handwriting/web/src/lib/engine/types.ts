import type { Canvas } from '@napi-rs/canvas';

/** Surface typée du moteur (JavaScript historique, non modifié). Seules les parties utilisées côté serveur sont décrites. */

export interface StyleParams {
  size?: number;
  slantOffset?: number;
  wordSpacing?: number;
  density?: number;
  irregularity?: number;
  pressure?: number;
  penWidth?: number;
}

/** Style résolu (paramètres numériques du moteur). Opaque pour l'application. */
export type ResolvedStyle = { readonly id: string } & Record<string, unknown>;

export interface StyleDef {
  id: string;
  name: string;
  sub: string;
}

export interface PaperDef {
  id: string;
  name: string;
  short: string;
  [k: string]: unknown;
}

export type ParagraphMode = 'both' | 'indent' | 'skip' | 'none';

export interface LayoutConfig {
  paper: PaperDef;
  S: ResolvedStyle;
  seed: string;
  paragraphMode: ParagraphMode;
  keepBreaks: boolean;
  markdown: boolean;
  detectTitles: boolean;
  underlineTitles: boolean;
  titleAlign: 'left' | 'center';
  pages: 'auto' | number;
  pageNumbers: boolean;
  header: Record<string, string>;
  /** Active les annotations en ligne (==surligné==, ++souligné++, ~~barré~~, {{entouré}}, [[encadré]]). Désactivé par défaut. */
  marks?: boolean;
  /** Active les formules (`$…$` en ligne, `$$…$$` isolée) : LaTeX usuel écrit à la main. Désactivé par défaut. */
  math?: boolean;
  /** Alignement du texte (titres et paragraphes) : défaut « left ». */
  align?: 'left' | 'center' | 'right';
  /** Imperfections 0–3 : mots ratés puis barrés (décor), taches d'encre. Défaut 0. */
  imperfections?: number;
  /** Active les tableaux (lignes `| a | b |`) : texte par cellule, grille tracée au stylo. Désactivé par défaut. */
  tables?: boolean;
  cache?: Map<unknown, unknown>;
}

export interface LayoutDoc {
  pages: unknown[];
  paper: PaperDef;
  S: ResolvedStyle;
  integrity: { ok: boolean; expected: number; got: number; firstDiff?: unknown };
  /** Présent si le texte contient des formules : nombre dessiné et nombre dont une commande était inconnue ou mal formée. */
  math?: { formulas: number; errors: number };
  /** Présent si le texte contient des tableaux. */
  tables?: { count: number };
}

export type InkColor = 'bleu' | 'noir' | 'rouge';

export type PenId = 'ballpoint' | 'gel' | 'felt' | 'fountain' | 'pencil';

export interface RenderOptions {
  pxPerMm: number;
  inkColor: InkColor;
  /** Type de stylo (défaut : stylo à bille, comportement d'origine inchangé). */
  pen?: PenId;
  /** Filigrane en pied de page : `true` = texte par défaut, ou texte libre (60 caractères max). */
  watermark?: boolean | string;
  seed: string;
  age: number;
  mode: 'scan' | 'photo';
  strength: number;
  desk: 'wood' | 'white' | 'dark';
  lid: 'white' | 'black';
  showThrough: number;
  manip: number;
}

export interface PdfPageInput {
  jpeg: Uint8Array;
  w: number;
  h: number;
  wPt: number;
  hPt: number;
  imgW?: number;
  imgH?: number;
  x?: number;
  y?: number;
  bg?: [number, number, number];
}

export interface GlyphSetValidation {
  ok: boolean;
  errors: string[];
  set: Record<string, unknown>;
  stats: { chars?: number; points?: number; bytes?: number };
}

export interface ImageDataLike {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface Engine {
  styles: {
    STYLES: StyleDef[];
    USER_DEFAULTS: Required<StyleParams>;
    resolve(styleId: string, user?: StyleParams): ResolvedStyle;
    customStyle(glyphSet: Record<string, unknown>, user: StyleParams | undefined, meta: { id: string; penWidthMm?: number }): ResolvedStyle;
  };
  papers: { PAPERS: Record<string, PaperDef>; FORMATS: Record<string, { w: number; h: number; name: string }>; withFormat(p: PaperDef, format?: string, margins?: string): PaperDef };
  layout: {
    buildDocument(text: string, cfg: LayoutConfig): LayoutDoc;
    /** Annotations employées par un texte (même analyse que le rendu) : sert à appliquer les droits de l'offre avant tout rendu. */
    listMarks(text: string, opt?: { markdown?: boolean; math?: boolean }): { type: 'hl' | 'ul' | 'st' | 'ci' | 'bx'; arg?: string }[];
  };
  render: { renderPage(doc: LayoutDoc, pageIdx: number, o: RenderOptions): Promise<Canvas> };
  pdf: {
    buildPdf(pages: PdfPageInput[], info?: { title?: string }): Uint8Array;
    buildZip(files: { name: string; data: Uint8Array }[]): Uint8Array;
    pngWithDpi(png: Uint8Array, dpi: number): Uint8Array;
  };
  capture: {
    analyze(img: ImageDataLike, opts?: Record<string, unknown>): Record<string, unknown> & { ok: boolean };
    validateGlyphSet(input: unknown): GlyphSetValidation;
  };
  glyphs: { supports(ch: string): boolean };
}
