/**
 * Extraction du texte d'un fichier Word (.docx), 100 % dans le navigateur, sans dépendance : un .docx est une archive ZIP dont
 * `word/document.xml` contient le texte. On lit l'annuaire central du ZIP, on décompresse (deflate) avec DecompressionStream, puis on
 * en tire les paragraphes. Titres → « # », listes → « - ». Rien n'est envoyé au serveur.
 */
const MAX_BYTES = 8 * 1024 * 1024;
const MAX_XML = 20 * 1024 * 1024;

const u16 = (b: Uint8Array, o: number) => b[o]! | (b[o + 1]! << 8);
const u32 = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > MAX_XML) { await reader.cancel(); throw new Error('docx_too_large'); }       // bombe de décompression
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let o = 0;
  for (const c of chunks) { out.set(c, o); o += c.length; }
  return out;
}

/** Contenu d'une entrée du ZIP, ou null si absente. */
export async function zipEntry(zip: Uint8Array, name: string): Promise<Uint8Array | null> {
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65557); i--) if (u32(zip, i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('not_a_zip');
  const count = u16(zip, eocd + 10);
  let p = u32(zip, eocd + 16);
  const dec = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (p + 46 > zip.length || u32(zip, p) !== 0x02014b50) throw new Error('corrupt_zip');
    const method = u16(zip, p + 10), csize = u32(zip, p + 20), nlen = u16(zip, p + 28), elen = u16(zip, p + 30), clen = u16(zip, p + 32), lho = u32(zip, p + 42);
    const entryName = dec.decode(zip.subarray(p + 46, p + 46 + nlen));
    if (entryName === name) {
      if (lho + 30 > zip.length || u32(zip, lho) !== 0x04034b50) throw new Error('corrupt_zip');
      const start = lho + 30 + u16(zip, lho + 26) + u16(zip, lho + 28);
      if (start + csize > zip.length) throw new Error('corrupt_zip');
      const raw = zip.subarray(start, start + csize);
      if (method === 0) return raw;
      if (method === 8) return inflateRaw(raw);
      throw new Error('unsupported_compression');
    }
    p += 46 + nlen + elen + clen;
  }
  return null;
}

const ENT: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decodeXml = (s: string) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''; }
  return ENT[e.toLowerCase()] ?? '';
});

export interface Extracted { text: string; hasHeadings: boolean }

/** Texte d'un `word/document.xml`. */
export function extractParagraphs(xml: string): Extracted {
  const out: string[] = [];
  let hasHeadings = false;
  let prevList = false;
  for (const m of xml.matchAll(/<w:p[ >][\s\S]*?<\/w:p>/g)) {
    const p = m[0];
    const style = /<w:pStyle w:val="([^"]*)"/.exec(p)?.[1] ?? '';
    const heading = /^(Heading|Titre|Title)/i.test(style);
    const list = /<w:numPr[ >/]/.test(p);
    let line = '';
    for (const t of p.matchAll(/<w:t(?: [^>]*)?>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
      if (t[0].startsWith('<w:tab')) line += '    ';
      else if (t[0].startsWith('<w:br')) line += '\n';
      else line += decodeXml(t[1] ?? '');
    }
    line = line.replace(/[ \t]+$/gm, '');
    if (!line.trim()) { if (out.length && out[out.length - 1] !== '') out.push(''); prevList = false; continue; }
    if (heading) { hasHeadings = true; line = '# ' + line.trim(); }
    else if (list) line = '- ' + line.trim();
    // une ligne vide sépare les paragraphes, pas les éléments d'une même liste
    if (out.length && out[out.length - 1] !== '' && !(list && prevList)) out.push('');
    out.push(line);
    prevList = list;
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return { text: out.join('\n'), hasHeadings };
}

export async function extractDocx(bytes: Uint8Array): Promise<Extracted> {
  if (bytes.length > MAX_BYTES) throw new Error('file_too_large');
  const xml = await zipEntry(bytes, 'word/document.xml');
  if (!xml) throw new Error('not_a_docx');
  return extractParagraphs(new TextDecoder('utf-8').decode(xml));
}
