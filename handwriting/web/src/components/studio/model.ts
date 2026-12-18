import { ALIGN_IDS, HEADER_KEYS, INK_IDS, MARGIN_IDS, PAGE_SIZE_IDS, PAPER_IDS, PEN_IDS, SCENE_IDS, type AlignId, type InkId, type MarginId, type PageSizeId, type PaperId, type PenId, type SceneId } from '@/config/plans';
import type { Capabilities, SettingKey } from '@/lib/converter/policy';

/** État de l'Atelier : tout ce que l'utilisateur règle. Sérialisable (brouillon local) et adapté aux droits de l'offre. */
export interface StudioState {
  text: string;
  markdown: boolean;
  style: string;
  paper: PaperId;
  pen: PenId;
  ink: InkId;
  mode: 'scan' | 'photo';
  settings: Partial<Record<SettingKey, number>>;
  seed: string;
  exportDpi: number;
  format: PageSizeId;
  margins: MarginId;
  align: AlignId;
  pageNumbers: boolean;
  /** Imperfections : 0 = propre ; 1–3 = mots ratés puis barrés et taches d'encre. */
  imperfections: number;
  /** Mode photo : décor, intensité de la prise de vue (0,3–1), pliures de la feuille (0–1). */
  scene: SceneId;
  photoStrength: number;
  photoManip: number;
  /** En-tête de la feuille d'examen (nom, prénom, n° étudiant, date, épreuve). */
  header: Partial<Record<(typeof HEADER_KEYS)[number], string>>;
}

export const SETTING_DEFAULTS: Record<SettingKey, number> = { size: 1, slantOffset: 0, pressure: 1, wordSpacing: 1, density: 1, penWidth: 1, irregularity: 1 };
export const SETTING_RANGES: Record<SettingKey, [number, number, number]> = {
  size: [0.7, 1.4, 0.05], slantOffset: [-15, 15, 1], pressure: [0.6, 1.4, 0.05], wordSpacing: [0.6, 1.6, 0.05], density: [0.6, 1.4, 0.05], penWidth: [0.7, 1.5, 0.05], irregularity: [0, 2, 0.05],
};

const SEED_CHARS = 'abcdefghijklmnopqrstuvwxyz0123456789';
export function newSeed(): string {
  const a = new Uint8Array(8);
  crypto.getRandomValues(a);
  return Array.from(a, (b) => SEED_CHARS[b % SEED_CHARS.length]).join('');
}

export function defaultState(text: string): StudioState {
  return { text, markdown: false, style: 'semi', paper: 'ruled', pen: 'ballpoint', ink: 'bleu', mode: 'scan', settings: {}, seed: 'preview', exportDpi: 150, format: 'a4', margins: 'normal', align: 'left', pageNumbers: false, imperfections: 0, scene: 'wood', photoStrength: 0.7, photoManip: 0.3, header: {} };
}

const KEY = 'manuscrit.studio.v1';

/** Brouillon local. Toute lecture/écriture est protégée : navigation privée, stockage plein ou bloqué ⇒ l'Atelier fonctionne sans. */
export function loadDraft(): Partial<StudioState> | null {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw) as Record<string, unknown>;
    return sanitizeDraft(d);
  } catch {
    return null;
  }
}

export function saveDraft(s: StudioState): boolean {
  try { window.localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; }
}

export function clearDraft(): void {
  try { window.localStorage.removeItem(KEY); } catch { /* sans effet */ }
}

/** Ne garde que des valeurs de type et de domaine valides : un brouillon altéré (ou d'une ancienne version) ne peut rien casser. */
export function sanitizeDraft(d: Record<string, unknown>): Partial<StudioState> {
  const out: Partial<StudioState> = {};
  if (typeof d.text === 'string') out.text = d.text.slice(0, 150_000);
  if (typeof d.markdown === 'boolean') out.markdown = d.markdown;
  if (typeof d.style === 'string' && /^[a-z][a-z0-9_-]{1,31}$/.test(d.style)) out.style = d.style;
  if (typeof d.paper === 'string' && (PAPER_IDS as readonly string[]).includes(d.paper)) out.paper = d.paper as PaperId;
  if (typeof d.pen === 'string' && (PEN_IDS as readonly string[]).includes(d.pen)) out.pen = d.pen as PenId;
  if (typeof d.ink === 'string' && (INK_IDS as readonly string[]).includes(d.ink)) out.ink = d.ink as InkId;
  if (d.mode === 'scan' || d.mode === 'photo') out.mode = d.mode;
  if (typeof d.seed === 'string' && /^[a-z0-9]{4,16}$/.test(d.seed)) out.seed = d.seed;
  if (typeof d.exportDpi === 'number' && [100, 150, 200, 300].includes(d.exportDpi)) out.exportDpi = d.exportDpi;
  if (typeof d.format === 'string' && (PAGE_SIZE_IDS as readonly string[]).includes(d.format)) out.format = d.format as PageSizeId;
  if (typeof d.margins === 'string' && (MARGIN_IDS as readonly string[]).includes(d.margins)) out.margins = d.margins as MarginId;
  if (typeof d.align === 'string' && (ALIGN_IDS as readonly string[]).includes(d.align)) out.align = d.align as AlignId;
  if (typeof d.pageNumbers === 'boolean') out.pageNumbers = d.pageNumbers;
  if (typeof d.scene === 'string' && (SCENE_IDS as readonly string[]).includes(d.scene)) out.scene = d.scene as SceneId;
  if (typeof d.photoStrength === 'number' && Number.isFinite(d.photoStrength)) out.photoStrength = Math.min(1, Math.max(0.3, d.photoStrength));
  if (typeof d.photoManip === 'number' && Number.isFinite(d.photoManip)) out.photoManip = Math.min(1, Math.max(0, d.photoManip));
  if (typeof d.imperfections === 'number' && Number.isInteger(d.imperfections) && d.imperfections >= 0 && d.imperfections <= 3) out.imperfections = d.imperfections;
  if (d.header && typeof d.header === 'object') {
    const h: StudioState['header'] = {};
    for (const k of HEADER_KEYS) { const v = (d.header as Record<string, unknown>)[k]; if (typeof v === 'string' && v.trim()) h[k] = v.slice(0, 60); }
    out.header = h;
  }
  if (d.settings && typeof d.settings === 'object') {
    const s: Partial<Record<SettingKey, number>> = {};
    for (const k of Object.keys(SETTING_RANGES) as SettingKey[]) {
      const v = (d.settings as Record<string, unknown>)[k];
      if (typeof v === 'number' && Number.isFinite(v)) s[k] = Math.min(SETTING_RANGES[k][1], Math.max(SETTING_RANGES[k][0], v));
    }
    out.settings = s;
  }
  return out;
}

/** Ramène chaque choix dans ce que l'offre permet (changement d'offre, brouillon d'un autre compte…) : jamais d'état impossible. */
export function clampToCaps(s: StudioState, caps: Capabilities): StudioState {
  const first = <T,>(allowed: readonly T[], v: T, fallback: T): T => (allowed.includes(v) ? v : allowed[0] ?? fallback);
  const settings: Partial<Record<SettingKey, number>> = {};
  for (const k of caps.settings) if (s.settings[k] !== undefined) settings[k] = s.settings[k];
  return {
    ...s,
    style: caps.styles.length ? first(caps.styles, s.style, s.style) : s.style,
    paper: first(caps.papers as readonly PaperId[], s.paper, s.paper),
    pen: first(caps.pens as readonly PenId[], s.pen, s.pen),
    ink: first(caps.inks as readonly InkId[], s.ink, s.ink),
    mode: first(caps.modes as readonly ('scan' | 'photo')[], s.mode, 'scan'),
    exportDpi: Math.min(s.exportDpi, caps.maxDpi),
    format: first(caps.pageSizes as readonly PageSizeId[], s.format, 'a4'),
    imperfections: Math.min(s.imperfections, caps.maxImperfections),
    settings,
  };
}

/** Demande envoyée au moteur / au serveur. Seuls les réglages que l'offre expose sont transmis (le serveur refuse les autres). */
export function toRequest(s: StudioState, caps: Capabilities, dpi: number) {
  const settings: Record<string, number> = {};
  for (const k of caps.settings) { const v = s.settings[k]; if (v !== undefined) settings[k] = v; }
  return { text: s.text.length ? s.text : ' ', style: s.style, paper: s.paper, pen: s.pen, ink: s.ink, mode: s.mode, dpi, marks: true, markdown: s.markdown, settings,
    format: s.format, margins: s.margins, align: s.align, pageNumbers: s.pageNumbers, imperfections: s.imperfections, scene: s.scene, photoStrength: s.photoStrength, photoManip: s.photoManip, header: s.paper === 'exam' ? s.header : {}, seed: s.seed === 'preview' ? undefined : s.seed };
}

export const countWords = (t: string): number => (t.trim() ? t.trim().split(/\s+/).length : 0);
