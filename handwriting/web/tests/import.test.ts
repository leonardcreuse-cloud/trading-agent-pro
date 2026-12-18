import { describe, expect, it } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { extractDocx, extractParagraphs, zipEntry } from '@/lib/import/docx';
import { importFile, ImportError } from '@/lib/import';

// ZIP minimal (une entrée), stocké ou compressé — construit à la main pour ne dépendre d'aucune bibliothèque.
function zip(name: string, data: Uint8Array, deflate = false, extra: { name: string; data: Uint8Array }[] = []): Uint8Array {
  const entries = [{ name, data }, ...extra];
  const parts: Buffer[] = [], central: Buffer[] = [];
  let offset = 0;
  for (const e of entries) {
    const raw = Buffer.from(e.data), comp = deflate ? deflateRawSync(raw) : raw, nm = Buffer.from(e.name);
    const lh = Buffer.alloc(30); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(deflate ? 8 : 0, 8); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(raw.length, 22); lh.writeUInt16LE(nm.length, 26);
    const ch = Buffer.alloc(46); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(deflate ? 8 : 0, 10); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(raw.length, 24); ch.writeUInt16LE(nm.length, 28); ch.writeUInt32LE(offset, 42);
    parts.push(lh, nm, comp); central.push(ch, nm);
    offset += 30 + nm.length + comp.length;
  }
  const cd = Buffer.concat(central);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, end]));
}
const W = (body: string) => `<?xml version="1.0"?><w:document xmlns:w="x"><w:body>${body}</w:body></w:document>`;
const P = (t: string, o = '') => `<w:p>${o}<w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p>`;

describe('import Word (.docx)', () => {
  const xml = W(P('Mon titre', '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>') + P('Un paragraphe avec &amp; esperluette &lt;b&gt; et é.') + P('Point un', '<w:pPr><w:numPr/></w:pPr>') + P('Point deux', '<w:pPr><w:numPr/></w:pPr>') + '<w:p/>' + P('Fin.'));

  it('extrait titres, paragraphes, listes et caractères échappés', () => {
    const r = extractParagraphs(xml);
    expect(r.hasHeadings).toBe(true);
    expect(r.text).toBe('# Mon titre\n\nUn paragraphe avec & esperluette <b> et é.\n\n- Point un\n- Point deux\n\nFin.');
  });

  it('lit un vrai .docx compressé (deflate) comme un .docx stocké', async () => {
    for (const deflate of [true, false]) {
      const z = zip('word/document.xml', new TextEncoder().encode(xml), deflate, [{ name: 'word/styles.xml', data: new TextEncoder().encode('<x/>') }]);
      expect((await extractDocx(z)).text).toContain('Un paragraphe avec & esperluette');
    }
  });

  it('tabulations et retours à la ligne', () => {
    expect(extractParagraphs(W('<w:p><w:r><w:t>a</w:t><w:tab/><w:t>b</w:t><w:br/><w:t>c</w:t></w:r></w:p>')).text).toBe('a    b\nc');
  });

  it('fichiers invalides : erreurs franches, jamais d’exception obscure', async () => {
    await expect(extractDocx(new Uint8Array([1, 2, 3]))).rejects.toThrow('not_a_zip');
    await expect(extractDocx(zip('autre.xml', new Uint8Array([1])))).rejects.toThrow('not_a_docx');
    const bad = zip('word/document.xml', new TextEncoder().encode(xml), true); for (let i = 48; i < 60; i++) bad[i] = (bad[i] ?? 0) ^ 0xff;   // données compressées corrompues
    await expect(extractDocx(bad)).rejects.toBeTruthy();
    const trunc = zip('word/document.xml', new TextEncoder().encode(xml), false).subarray(0, 60);                  // archive tronquée
    await expect(extractDocx(trunc)).rejects.toBeTruthy();
    await expect(zipEntry(new Uint8Array(0), 'x')).rejects.toThrow('not_a_zip');
  });

  it('bombe de décompression : refusée au-delà de la limite', async () => {
    const huge = new TextEncoder().encode(W(P('x'.repeat(1000)) .repeat(25_000)));      // ~25 Mo décompressés, très compressible
    await expect(extractDocx(zip('word/document.xml', huge, true))).rejects.toThrow('docx_too_large');
  });

  it('XML malveillant : aucune exécution ; références numériques invalides supprimées, entités inconnues laissées telles quelles', () => {
    const r = extractParagraphs(W(P('a &unknown; b &#x1F600; c &#0; d &#99999999;')));
    expect(r.text).toBe('a &unknown; b 😀 c  d');
  });
});

describe('importFile', () => {
  const file = (name: string, data: BlobPart) => new File([data], name);
  it('txt et md : texte brut, markdown seulement pour .md', async () => {
    expect(await importFile(file('a.txt', 'Bonjour\r\nle monde'))).toMatchObject({ text: 'Bonjour\nle monde', markdown: false, truncated: false });
    expect(await importFile(file('a.md', '# Titre'))).toMatchObject({ markdown: true });
  });
  it('refuse les formats inconnus, les fichiers vides et trop gros', async () => {
    for (const [f, code] of [[file('a.exe', 'x'), 'unsupported'], [file('a.txt', '  \n '), 'empty'], [file('a.txt', 'x'.repeat(2 * 1024 * 1024 + 1)), 'file_too_large'], [file('a', 'x'), 'unsupported'], [file('a.docx', 'pas un zip'), 'not_a_zip']] as const) {
      await expect(importFile(f), f.name).rejects.toMatchObject({ code });
      await expect(importFile(f)).rejects.toBeInstanceOf(ImportError);
    }
  });
  it('tronque proprement au plafond de texte et le signale', async () => {
    const r = await importFile(file('big.txt', 'a'.repeat(160_000)));
    expect(r.truncated).toBe(true);
    expect(r.text.length).toBe(150_000);
  });
  it('un .docx complet passe par importFile', async () => {
    const z = zip('word/document.xml', new TextEncoder().encode(W(P('Titre', '<w:pPr><w:pStyle w:val="Titre1"/></w:pPr>') + P('Corps.'))), true);
    expect(await importFile(file('cours.docx', z as BlobPart))).toMatchObject({ text: '# Titre\n\nCorps.', markdown: true });
  });
});
