import { z } from 'zod';
import {
  ALIGN_IDS, ANNOTATION_KINDS, HEADER_KEYS, HIGHLIGHTER_COLORS, INK_IDS, MARGIN_IDS, PAGE_SIZE_IDS, PAPER_IDS, PEN_IDS, SCENE_IDS, getPlan,
  type AnnotationKind, type PlanConfig,
} from '@/config/plans';

/**
 * Contrôle d'une demande de conversion : forme (zod) PUIS droits de l'offre. Pur (aucun accès réseau ni base), utilisé
 * à l'identique par l'interface (pour griser ce qui est verrouillé) et par le serveur (qui, lui, fait foi : jamais confiance au navigateur).
 */

/** Plafond de texte accepté (≈ 60 pages manuscrites de texte dense) ; le plafond par offre en PAGES est vérifié après mise en page. */
export const MAX_TEXT_CHARS = 150_000;

const SETTING = {
  size: [0.7, 1.4], slantOffset: [-15, 15], wordSpacing: [0.6, 1.6], density: [0.6, 1.4], irregularity: [0, 2], pressure: [0.6, 1.4], penWidth: [0.7, 1.5],
} as const;
export type SettingKey = keyof typeof SETTING;

/** Réglages exposés selon le niveau de l'offre (basic ⊂ extended ⊂ advanced). */
const SETTINGS_BY_LEVEL: Record<'basic' | 'extended' | 'advanced', readonly SettingKey[]> = {
  basic: ['size', 'slantOffset', 'pressure'],
  extended: ['size', 'slantOffset', 'pressure', 'wordSpacing', 'density', 'penWidth'],
  advanced: ['size', 'slantOffset', 'pressure', 'wordSpacing', 'density', 'penWidth', 'irregularity'],
};

const range = (k: SettingKey) => z.number().min(SETTING[k][0]).max(SETTING[k][1]);

export const requestSchema = z.strictObject({
  text: z.string().min(1).max(MAX_TEXT_CHARS),
  style: z.string().regex(/^[a-z][a-z0-9_-]{1,31}$/),
  paper: z.enum(PAPER_IDS),
  pen: z.enum(PEN_IDS),
  ink: z.enum(INK_IDS),
  mode: z.enum(['scan', 'photo']),
  dpi: z.union([z.literal(100), z.literal(150), z.literal(200), z.literal(300)]),
  /** Active la syntaxe d'annotations (==surligné==, ++souligné++, …). */
  marks: z.boolean(),
  /** Graine de la « main » : même graine ⇒ même écriture. L'aperçu l'envoie pour que l'export soit EXACTEMENT ce qui a été validé à l'écran. */
  seed: z.string().regex(/^[a-z0-9]{4,16}$/).optional(),
  markdown: z.boolean(),
  /** Mise en page (tous optionnels : valeurs par défaut = A4, marges normales, texte à gauche, sans numéros, sans en-tête). */
  format: z.enum(PAGE_SIZE_IDS).optional(),
  margins: z.enum(MARGIN_IDS).optional(),
  align: z.enum(ALIGN_IDS).optional(),
  pageNumbers: z.boolean().optional(),
  /** Imperfections 0–3 : mots ratés puis barrés, taches d'encre (plafond selon l'offre). */
  imperfections: z.number().int().min(0).max(3).optional(),
  /** Mode photo : décor (bureau), intensité de la prise de vue, pliures de la feuille. Sans effet en mode scan. */
  scene: z.enum(SCENE_IDS).optional(),
  photoStrength: z.number().min(0.3).max(1).optional(),
  photoManip: z.number().min(0).max(1).optional(),
  header: z.strictObject(Object.fromEntries(HEADER_KEYS.map((k) => [k, z.string().max(60).optional()])) as Record<(typeof HEADER_KEYS)[number], z.ZodOptional<z.ZodString>>).optional(),
  settings: z.strictObject({
    size: range('size').optional(), slantOffset: range('slantOffset').optional(), wordSpacing: range('wordSpacing').optional(),
    density: range('density').optional(), irregularity: range('irregularity').optional(), pressure: range('pressure').optional(), penWidth: range('penWidth').optional(),
  }),
});
export type ConvertRequest = z.infer<typeof requestSchema>;

export type Violation =
  | { code: 'invalid'; issues: string[] }
  | { code: 'unknown_plan' }
  | { code: 'style_locked' | 'style_unknown' | 'paper_locked' | 'page_size_locked' | 'imperfections_locked' | 'pen_locked' | 'ink_locked' | 'mode_locked' | 'dpi_too_high' | 'setting_locked'; value?: string }
  | { code: 'annotation_locked'; kind: AnnotationKind }
  | { code: 'highlighter_color_locked'; color: string };

export interface Capabilities {
  styles: string[];
  papers: readonly string[];
  inks: readonly string[];
  pens: readonly string[];
  modes: readonly string[];
  pageSizes: readonly string[];
  maxImperfections: number;
  maxDpi: number;
  annotations: readonly AnnotationKind[];
  highlighterColors: readonly string[];
  settings: readonly SettingKey[];
  watermark: boolean;
}

/** Ce que l'offre permet, en listes concrètes. `engineStyleIds` = styles du moteur DANS L'ORDRE (les N premiers sont accordés). */
export function capabilities(plan: PlanConfig, engineStyleIds: readonly string[]): Capabilities {
  const f = plan.features;
  return {
    styles: engineStyleIds.slice(0, f.styleLimit ?? engineStyleIds.length),
    papers: f.papers, inks: f.inks, pens: f.pens, modes: f.modes, pageSizes: f.pageSizes, maxImperfections: f.maxImperfections, maxDpi: f.maxDpi,
    annotations: f.annotations,
    highlighterColors: HIGHLIGHTER_COLORS.slice(0, f.highlighterColors),
    settings: SETTINGS_BY_LEVEL[f.settings],
    watermark: f.watermark,
  };
}

export interface PolicyContext {
  engineStyleIds: readonly string[];
  /** engine.layout.listMarks — même analyse que le rendu. */
  listMarks: (text: string, opt?: { markdown?: boolean; math?: boolean }) => { type: AnnotationKind; arg?: string }[];
}

export type Checked = { ok: true; request: ConvertRequest; caps: Capabilities } | { ok: false; violations: Violation[] };

/** Valide la forme puis les droits. Toute violation est rapportée (l'interface peut tout expliquer d'un coup). */
export function checkRequest(planId: string, input: unknown, ctx: PolicyContext): Checked {
  const plan = getPlan(planId);
  if (!plan) return { ok: false, violations: [{ code: 'unknown_plan' }] };
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, violations: [{ code: 'invalid', issues: parsed.error.issues.slice(0, 10).map((i) => `${i.path.join('.') || '(racine)'} : ${i.message}`) }] };
  const r = parsed.data;
  const caps = capabilities(plan, ctx.engineStyleIds);
  const v: Violation[] = [];
  if (!ctx.engineStyleIds.includes(r.style)) v.push({ code: 'style_unknown', value: r.style });
  else if (!caps.styles.includes(r.style)) v.push({ code: 'style_locked', value: r.style });
  if (!caps.papers.includes(r.paper)) v.push({ code: 'paper_locked', value: r.paper });
  if (!caps.pens.includes(r.pen)) v.push({ code: 'pen_locked', value: r.pen });
  if (!caps.inks.includes(r.ink)) v.push({ code: 'ink_locked', value: r.ink });
  if (!caps.modes.includes(r.mode)) v.push({ code: 'mode_locked', value: r.mode });
  if (r.format && !caps.pageSizes.includes(r.format)) v.push({ code: 'page_size_locked', value: r.format });
  if ((r.imperfections ?? 0) > caps.maxImperfections) v.push({ code: 'imperfections_locked', value: String(r.imperfections) });
  if (r.dpi > caps.maxDpi) v.push({ code: 'dpi_too_high', value: String(r.dpi) });
  for (const k of Object.keys(r.settings) as SettingKey[]) if (!caps.settings.includes(k)) v.push({ code: 'setting_locked', value: k });
  if (r.marks) {
    const seen = new Set<string>();
    for (const m of ctx.listMarks(r.text, { markdown: r.markdown, math: true })) {
      if (!ANNOTATION_KINDS.includes(m.type)) continue;
      if (!caps.annotations.includes(m.type) && !seen.has(m.type)) { seen.add(m.type); v.push({ code: 'annotation_locked', kind: m.type }); }
      if (m.type === 'hl' && m.arg && !caps.highlighterColors.includes(m.arg) && !seen.has('c:' + m.arg)) { seen.add('c:' + m.arg); v.push({ code: 'highlighter_color_locked', color: m.arg }); }
    }
  }
  return v.length ? { ok: false, violations: v } : { ok: true, request: r, caps };
}
