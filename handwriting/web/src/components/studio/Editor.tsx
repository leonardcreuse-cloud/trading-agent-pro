'use client';

import { useRef, useState, type ClipboardEvent, type DragEvent, type RefObject } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { ANNOTATION_KINDS, HIGHLIGHTER_COLORS, type AnnotationKind } from '@/config/plans';
import type { Capabilities } from '@/lib/converter/policy';
import { importFile, ImportError } from '@/lib/import';
import { MAX_PASTE_HTML, htmlToMarkup } from '@/lib/paste/html';
import { FormulaMenu } from './FormulaMenu';
import { Icon, type IconName } from './icons';
import { insertKeepingUndo } from './insert';
import { TEMPLATES, applyTemplate, localized, type Template } from './templates';
import { unlockedBy } from './plans-util';
import styles from './Studio.module.css';

const MARKS: Record<AnnotationKind, [string, string]> = { hl: ['==', '=='], ul: ['++', '++'], st: ['~~', '~~'], ci: ['{{', '}}'], bx: ['[[', ']]'] };
const ICON: Record<AnnotationKind, IconName> = { hl: 'highlight', ul: 'underline', st: 'strike', ci: 'circle', bx: 'box' };
const COLOR_CSS: Record<string, string> = { yellow: '#ffe814', pink: '#ff69b9', green: '#73ec4b', blue: '#46c0ff', orange: '#ff9e26' };

export interface EditorProps {
  text: string; onText: (t: string, opts?: { markdown?: boolean; undoable?: boolean }) => void; caps: Capabilities; styleIds: string[];
  words: number; pages: number | null; draftSaved: boolean; areaRef: RefObject<HTMLTextAreaElement | null>;
  onTemplate: (patch: ReturnType<typeof applyTemplate>) => void; disabled?: boolean;
}

export function Editor({ text, onText, caps, styleIds, words, pages, draftSaved, areaRef, onTemplate, disabled }: EditorProps) {
  const t = useTranslations('Studio.editor');
  const locale = useLocale();
  const [drag, setDrag] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; msg: string } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  function wrap(kind: AnnotationKind, color?: string, variant?: string) {
    const el = areaRef.current;
    if (!el) return;
    const [o, c] = MARKS[kind];
    const arg = kind === 'hl' && color && color !== 'yellow' ? color + ':' : kind === 'ul' && variant ? variant + ':' : '';
    const a = el.selectionStart, b = el.selectionEnd;
    insertKeepingUndo(el, a, b, o + arg + el.value.slice(a, b) + c);
    const start = a + o.length + arg.length;
    el.setSelectionRange(start, start + (b - a));
    document.querySelectorAll('details[data-menu][open]').forEach((d) => d.removeAttribute('open'));
  }

  /** Insère un tableau Markdown (en-tête + 2 rangées) sur sa propre ligne ; le moteur le dessine avec sa grille. */
  function insertTable() {
    const el = areaRef.current;
    if (!el) return;
    const a = el.selectionStart;
    const lead = a === 0 || el.value[a - 1] === '\n' ? '' : '\n';
    const cols = [1, 2, 3].map((n) => `${t('tableCol')} ${n}`);
    const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
    const text = lead + [row(cols), `|${cols.map((c) => '-'.repeat(c.length + 2)).join('|')}|`, row(cols.map(() => '    ')), row(cols.map(() => '    '))].join('\n') + '\n';
    insertKeepingUndo(el, a, el.selectionEnd, text);
  }

  async function doImport(f: File) {
    try {
      const r = await importFile(f);
      onText(r.text, { markdown: r.markdown, undoable: true });
      setNotice({ kind: 'ok', msg: r.truncated ? t('importTruncated', { name: r.name }) : t('imported', { name: r.name }) });
    } catch (e) {
      const code = e instanceof ImportError ? e.code : 'read';
      setNotice({ kind: 'error', msg: t.has(`importErrors.${code}` as never) ? t(`importErrors.${code}` as never) : t('importErrors.read') });
    }
  }

  /** Collage intelligent : le HTML du presse-papiers (ChatGPT, Word, web) garde ses titres, listes, tableaux et formules. Sinon, collage normal. */
  function onPaste(e: ClipboardEvent<HTMLTextAreaElement>) {
    const html = e.clipboardData.getData('text/html');
    if (!html || html.length > MAX_PASTE_HTML) return;
    const r = htmlToMarkup(html, { hl: caps.annotations.includes('hl'), ul: caps.annotations.includes('ul'), st: caps.annotations.includes('st') });
    const norm = (x: string) => x.replace(/\s+/g, ' ').trim();
    if (!r.text || (!r.markdown && norm(r.text) === norm(e.clipboardData.getData('text/plain')))) return;       // rien de plus riche à garder
    e.preventDefault();
    const el = e.currentTarget;
    insertKeepingUndo(el, el.selectionStart, el.selectionEnd, r.text);
    if (r.markdown) onText(el.value, { markdown: true });
    setNotice({ kind: 'ok', msg: /\$[^$\n]+\$/.test(r.text) ? t('pastedFormulas') : t('pasted') });
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files[0];
    if (f) void doImport(f);
  }

  const lock = (name: string | null) => (name ? ` · ${t('lockedBy', { plan: name })}` : '');
  const tmplList: Template[] = TEMPLATES;

  return (
    <div className={styles.editor} data-drag={drag} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}>
      <div className={styles.paneHead}>
        <h2>{t('title')}</h2>
        <div className={styles.group}>
          <details className={styles.menu} data-menu>
            <summary className={styles.ghostBtn}><Icon name="templates" size={16} /> {t('templates')}</summary>
            <div className={styles.popover} role="menu">
              <p className={styles.popHint}>{t('templatesHint')}</p>
              {tmplList.map((tp) => (
                <button key={tp.id} type="button" role="menuitem" className={styles.tmpl} data-testid={`tpl-${tp.id}`} onClick={() => {
                  onTemplate(applyTemplate(tp, locale, caps));
                  document.querySelectorAll('details[data-menu][open]').forEach((d) => d.removeAttribute('open'));
                }}>
                  <strong>{localized(tp.title, locale)}</strong>
                  <span>{localized(tp.description, locale)}</span>
                  <em>{t(`audience.${tp.audience}`)}</em>
                </button>
              ))}
            </div>
          </details>
          <button type="button" className={styles.ghostBtn} onClick={() => file.current?.click()}><Icon name="upload" size={16} /> {t('import')}</button>
          <input ref={file} type="file" accept=".txt,.md,.markdown,.docx" hidden data-testid="import-input" onChange={(e) => { const f = e.target.files?.[0]; if (f) void doImport(f); e.target.value = ''; }} />
        </div>
      </div>

      <div className={styles.tools} role="toolbar" aria-label={t('annotate')}>
        <button type="button" className={styles.iconBtn} aria-label={t('undo')} title={t('undo')} onClick={() => { areaRef.current?.focus(); document.execCommand('undo'); }}><Icon name="undo" /></button>
        <button type="button" className={styles.iconBtn} aria-label={t('redo')} title={t('redo')} onClick={() => { areaRef.current?.focus(); document.execCommand('redo'); }}><Icon name="redo" /></button>
        <span className={styles.sep} />
        <FormulaMenu areaRef={areaRef} />
        <button type="button" className={styles.iconBtn} aria-label={t('table')} title={t('table')} onClick={insertTable} data-testid="insert-table"><Icon name="table" /></button>
        <span className={styles.sep} />
        {ANNOTATION_KINDS.map((k) => {
          const ok = caps.annotations.includes(k);
          const label = t(`ann.${k}`);
          if (k === 'hl') {
            return (
              <details key={k} className={styles.menu} data-menu>
                <summary className={styles.iconBtn} aria-label={label} title={ok ? label : label + lock(unlockedBy((c) => c.annotations.includes(k), styleIds))} data-disabled={!ok}><Icon name="highlight" /></summary>
                <div className={styles.popover}>
                  <p className={styles.popHint}>{t('colorHint')}</p>
                  <div className={styles.dots}>
                    {HIGHLIGHTER_COLORS.map((c) => {
                      const cok = ok && caps.highlighterColors.includes(c);
                      const cname = t(`colors.${c}`);
                      return <button key={c} type="button" className={styles.dot} style={{ background: COLOR_CSS[c] }} disabled={!cok} onClick={() => wrap('hl', c)} aria-label={`${label} ${cname}`}
                        title={cok ? cname : `${cname}${lock(unlockedBy((cp) => cp.highlighterColors.includes(c), styleIds))}`} />;
                    })}
                  </div>
                </div>
              </details>
            );
          }
          if (k === 'ul') {
            return (
              <details key={k} className={styles.menu} data-menu>
                <summary className={styles.iconBtn} aria-label={label} title={ok ? label : label + lock(unlockedBy((c) => c.annotations.includes(k), styleIds))} data-disabled={!ok}><Icon name="underline" /></summary>
                <div className={styles.popover}>
                  {([['', t('ulSingle')], ['double', t('ulDouble')], ['wavy', t('ulWavy')]] as const).map(([v, l]) => (
                    <button key={v} type="button" className={styles.menuItem} disabled={!ok} onClick={() => wrap('ul', undefined, v || undefined)}>{l}</button>
                  ))}
                </div>
              </details>
            );
          }
          return (
            <button key={k} type="button" className={styles.iconBtn} disabled={!ok} aria-label={label} onClick={() => wrap(k)} title={ok ? label : label + lock(unlockedBy((c) => c.annotations.includes(k), styleIds))}>
              <Icon name={ICON[k]} />
            </button>
          );
        })}
      </div>

      <textarea id="studio-text" ref={areaRef} className={styles.textarea} value={text} onChange={(e) => onText(e.target.value)} onPaste={onPaste} placeholder={t('placeholder')} spellCheck={false} disabled={disabled} aria-label={t('title')} />
      {drag && <div className={styles.dropHint}><Icon name="upload" size={28} /> {t('drop')}</div>}

      <div className={styles.editorFoot}>
        <span data-testid="counts">{t('counts', { words, chars: text.length })}{pages !== null && ` · ${t('pagesEst', { pages })}`}</span>
        <span className={styles.draft} data-saved={draftSaved}>{draftSaved ? t('draftSaved') : t('draftOff')}</span>
      </div>
      {notice && <p role={notice.kind === 'error' ? 'alert' : 'status'} data-testid={notice.kind === 'error' ? 'alert' : 'notice'} className={notice.kind === 'error' ? styles.bad : styles.ok}>{notice.msg}</p>}
      <p className={styles.hintLine}>{t('hint')}</p>
    </div>
  );
}
