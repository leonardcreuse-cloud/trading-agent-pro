/* pdf.js — exports sans dépendance : PDF (JPEG DCT embarqué), PNG avec résolution (pHYs), ZIP (stockage). */
(function (root) {
  'use strict';
  const HW = (root.HW = root.HW || {});

  // ---------------------------------------------------------------- CRC32
  let CRC_TABLE = null;
  function crc32(buf, start, end, crc) {
    if (!CRC_TABLE) {
      CRC_TABLE = new Uint32Array(256);
      for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
    }
    let c = (crc === undefined ? 0xffffffff : crc ^ 0xffffffff) >>> 0;
    for (let i = start || 0; i < (end === undefined ? buf.length : end); i++) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const enc = (s) => (typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(s) : Uint8Array.from(Buffer.from(s, 'utf8')));
  const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];

  // ---------------------------------------------------------------- PDF
  /**
   * @param pages [{ jpeg:Uint8Array, w:px, h:px, wPt, hPt, imgW?, imgH?, x?, y?, bg?:[r,g,b] }]
   * @returns Uint8Array (PDF 1.4)
   */
  function buildPdf(pages, info) {
    const chunks = [];
    let len = 0;
    const offsets = [];
    const push = (x) => { const b = typeof x === 'string' ? enc(x) : x; chunks.push(b); len += b.length; };
    const obj = (n, body) => { offsets[n] = len; push(n + ' 0 obj\n'); push(body); push('\nendobj\n'); };
    push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
    const nPages = pages.length;
    // numérotation : 1 catalogue, 2 pages, 3 info, puis (page, contenu, image) × n
    obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
    const kids = pages.map((_, i) => (4 + i * 3) + ' 0 R').join(' ');
    obj(2, `<< /Type /Pages /Kids [${kids}] /Count ${nPages} >>`);
    const now = new Date();
    const pd = 'D:' + now.getUTCFullYear() + String(now.getUTCMonth() + 1).padStart(2, '0') + String(now.getUTCDate()).padStart(2, '0') + String(now.getUTCHours()).padStart(2, '0') + String(now.getUTCMinutes()).padStart(2, '0') + String(now.getUTCSeconds()).padStart(2, '0') + 'Z';
    obj(3, `<< /Title (${esc((info && info.title) || 'Document manuscrit')}) /Producer (Manuscrit) /Creator (Manuscrit) /CreationDate (${pd}) >>`);
    pages.forEach((p, i) => {
      const pn = 4 + i * 3, cn = pn + 1, im = pn + 2;
      obj(pn, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${p.wPt.toFixed(2)} ${p.hPt.toFixed(2)}] /Resources << /XObject << /Im0 ${im} 0 R >> /ProcSet [/PDF /ImageC] >> /Contents ${cn} 0 R >>`);
      // image « contain » : par défaut elle remplit la page ; sinon placée à (x,y) en pt, sur un fond uni (pages A4 exactes)
      const iw = p.imgW || p.wPt, ih = p.imgH || p.hPt, ix = p.x || 0, iy = p.y || 0;
      const bgOp = p.bg ? `${(p.bg[0] / 255).toFixed(3)} ${(p.bg[1] / 255).toFixed(3)} ${(p.bg[2] / 255).toFixed(3)} rg 0 0 ${p.wPt.toFixed(2)} ${p.hPt.toFixed(2)} re f ` : '';
      const content = `${bgOp}q ${iw.toFixed(2)} 0 0 ${ih.toFixed(2)} ${ix.toFixed(2)} ${iy.toFixed(2)} cm /Im0 Do Q`;
      obj(cn, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
      offsets[im] = len;
      push(`${im} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpeg.length} >>\nstream\n`);
      push(p.jpeg);
      push('\nendstream\nendobj\n');
    });
    const total = 4 + nPages * 3;
    const xrefPos = len;
    let x = `xref\n0 ${total}\n0000000000 65535 f \n`;
    for (let n = 1; n < total; n++) x += String(offsets[n]).padStart(10, '0') + ' 00000 n \n';
    push(x);
    push(`trailer\n<< /Size ${total} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);
    const out = new Uint8Array(len);
    let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  function esc(s) { return s.replace(/[\\()]/g, '\\$&').replace(/[^\x20-\x7e]/g, '?'); }

  // ---------------------------------------------------------------- PNG + résolution
  /** Insère un chunk pHYs (densité de pixels) juste après IHDR. */
  function pngWithDpi(png, dpi) {
    const ppm = Math.round(dpi / 0.0254);
    const data = new Uint8Array([...u32(ppm), ...u32(ppm), 1]);
    const type = enc('pHYs');
    const crcBuf = new Uint8Array(4 + 9); crcBuf.set(type, 0); crcBuf.set(data, 4);
    const chunk = new Uint8Array([...u32(9), ...type, ...data, ...u32(crc32(crcBuf))]);
    const cut = 8 + 25; // signature + IHDR (4+4+13+4)
    const out = new Uint8Array(png.length + chunk.length);
    out.set(png.subarray(0, cut), 0); out.set(chunk, cut); out.set(png.subarray(cut), cut + chunk.length);
    return out;
  }

  // ---------------------------------------------------------------- ZIP (méthode « store »)
  function buildZip(files) {
    const chunks = [], central = [];
    let off = 0;
    const d = new Date();
    const dosTime = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const dosDate = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const le16 = (v) => [v & 255, (v >>> 8) & 255], le32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
    for (const f of files) {
      const name = enc(f.name), crc = crc32(f.data), size = f.data.length;
      const local = new Uint8Array([0x50, 0x4b, 3, 4, 20, 0, 0, 8, 0, 0, ...le16(dosTime), ...le16(dosDate), ...le32(crc), ...le32(size), ...le32(size), ...le16(name.length), 0, 0]);
      chunks.push(local, name, f.data);
      central.push({ name, crc, size, off });
      off += local.length + name.length + size;
    }
    const cdStart = off;
    for (const c of central) {
      const h = new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, 20, 0, 0, 8, 0, 0, ...le16(dosTime), ...le16(dosDate), ...le32(c.crc), ...le32(c.size), ...le32(c.size), ...le16(c.name.length), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...le32(c.off)]);
      chunks.push(h, c.name);
      off += h.length + c.name.length;
    }
    const cdSize = off - cdStart;
    chunks.push(new Uint8Array([0x50, 0x4b, 5, 6, 0, 0, 0, 0, ...le16(central.length), ...le16(central.length), ...le32(cdSize), ...le32(cdStart), 0, 0]));
    let total = 0; for (const c of chunks) total += c.length;
    const out = new Uint8Array(total); let o = 0;
    for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }

  HW.pdf = { buildPdf, buildZip, pngWithDpi, crc32 };
  if (typeof module !== 'undefined' && module.exports) module.exports = HW.pdf;
})(typeof window !== 'undefined' ? window : globalThis);
