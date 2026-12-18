import { MAX_TEXT_CHARS } from '@/lib/converter/policy';
import { extractDocx } from './docx';

export type ImportErrorCode = 'unsupported' | 'file_too_large' | 'not_a_docx' | 'corrupt_zip' | 'not_a_zip' | 'docx_too_large' | 'unsupported_compression' | 'empty' | 'read';
export interface Imported { text: string; markdown: boolean; truncated: boolean; name: string }
export class ImportError extends Error { constructor(readonly code: ImportErrorCode) { super(code); } }

const MAX_PLAIN = 2 * 1024 * 1024;

/** Importe un fichier .txt, .md ou .docx (traitement local, rien n'est envoyé). Le contenu est un TEXTE : il n'est jamais interprété autrement. */
export async function importFile(file: File): Promise<Imported> {
  const name = file.name.slice(0, 120);
  const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? '';
  let text = '';
  let markdown = false;
  try {
    if (ext === 'txt' || ext === 'md' || ext === 'markdown') {
      if (file.size > MAX_PLAIN) throw new ImportError('file_too_large');
      text = await file.text();
      markdown = ext !== 'txt';
    } else if (ext === 'docx') {
      const r = await extractDocx(new Uint8Array(await file.arrayBuffer()));
      text = r.text;
      markdown = r.hasHeadings;
    } else throw new ImportError('unsupported');
  } catch (e) {
    if (e instanceof ImportError) throw e;
    const code = (e as Error).message as ImportErrorCode;
    throw new ImportError(['file_too_large', 'not_a_docx', 'corrupt_zip', 'not_a_zip', 'docx_too_large', 'unsupported_compression'].includes(code) ? code : 'read');
  }
  text = text.replace(/\r\n?/g, '\n').replace(/\u0000/g, '');
  if (!text.trim()) throw new ImportError('empty');
  const truncated = text.length > MAX_TEXT_CHARS;
  return { text: truncated ? text.slice(0, MAX_TEXT_CHARS) : text, markdown, truncated, name };
}
